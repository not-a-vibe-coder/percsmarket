//! Parlays (BACKEND.md §10). Leg markets are passed in `remaining_accounts`
//! in leg order; every key is checked against the ticket.

use anchor_lang::prelude::*;
use anchor_lang::AccountsExit;
use anchor_spl::token::{Token, TokenAccount};

use crate::errors::PercsmarketError;
use crate::events;
use crate::health::{compute_health, ticket_value};
use crate::instructions::admin::{COLLATERAL_USDC_SEED, VAULT_USDC_SEED};
use crate::math::fixed::{mul_div_floor, to_u64, BPS};
use crate::math::parlay::{leg_entry, potential_payout};
use crate::state::*;
use crate::utils::{self, now, require_not_paused};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct LegInput {
    pub side: Side,
}

fn leg_markets(ticket: &ParlayTicket, infos: &[AccountInfo]) -> Result<Vec<Market>> {
    require!(infos.len() >= ticket.leg_count as usize, PercsmarketError::InvalidRemainingAccounts);
    ticket
        .legs()
        .iter()
        .zip(infos)
        .map(|(leg, info)| {
            require_keys_eq!(info.key(), leg.market, PercsmarketError::InvalidRemainingAccounts);
            require_keys_eq!(*info.owner, crate::ID, PercsmarketError::InvalidRemainingAccounts);
            let data = info.try_borrow_data()?;
            Market::try_deserialize(&mut &data[..])
        })
        .collect()
}

fn release(vault: &mut LiquidityVault, ticket: &mut ParlayTicket) {
    vault.reserved_payouts = vault.reserved_payouts.saturating_sub(ticket.reserved);
    ticket.reserved = 0;
}

fn pay_from_vault<'info>(tp: &Program<'info, Token>, vault: &Account<'info, LiquidityVault>, vault_usdc: &Account<'info, TokenAccount>, to: AccountInfo<'info>, amount: u64) -> Result<()> {
    utils::transfer(tp, vault_usdc.to_account_info(), to, vault.to_account_info(), &[&[LiquidityVault::SEED, &[vault.bump]]], amount)
}

pub fn place_parlay<'info>(ctx: Context<'_, '_, 'info, 'info, PlaceParlay<'info>>, nonce: u64, stake: u64, legs: Vec<LegInput>) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(stake > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let n = legs.len();
    require!(n >= 2, PercsmarketError::TooFewLegs);
    require!(n <= risk.max_legs as usize && n <= ParlayTicket::MAX_LEGS, PercsmarketError::TooManyLegs);
    require!(ctx.remaining_accounts.len() >= n, PercsmarketError::InvalidRemainingAccounts);

    let mut markets: Vec<Account<'info, Market>> = Vec::with_capacity(n);
    for info in &ctx.remaining_accounts[..n] {
        require!(info.is_writable, PercsmarketError::InvalidRemainingAccounts);
        markets.push(Account::try_from(info)?);
    }

    // correlation guard + entries
    let mut ticket_legs = [Leg::default(); ParlayTicket::MAX_LEGS];
    let mut entries = Vec::with_capacity(n);
    for (i, (input, m)) in legs.iter().zip(&markets).enumerate() {
        require!(m.is_trading(now) && m.tau(now) >= m.tau_cut, PercsmarketError::PastCutoff);
        for prev in &markets[..i] {
            require_keys_neq!(prev.key(), m.key(), PercsmarketError::DuplicateLeg);
            require!(m.correlation_tag == [0; 32] || prev.correlation_tag != m.correlation_tag, PercsmarketError::CorrelatedLegs);
        }
        let entry = leg_entry(input.side.is_yes(), m.mark_price, risk.open_spread_bps)?;
        require!(entry >= risk.leg_price_lo && entry <= risk.leg_price_hi, PercsmarketError::PriceOutOfBand);
        ticket_legs[i] = Leg { market: m.key(), side: input.side, entry_price: entry, state: LegState::Open };
        entries.push(entry);
    }
    let payout = potential_payout(stake, &entries, risk.parlay_edge_bps, risk.max_payout)?;
    let reserve = payout.saturating_sub(stake);

    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.owner_usdc.to_account_info(),
        ctx.accounts.vault_usdc.to_account_info(),
        ctx.accounts.owner.to_account_info(),
        &[],
        stake,
    )?;
    let balance = ctx.accounts.vault_usdc.amount.checked_add(stake).ok_or(PercsmarketError::MathOverflow)?;
    let vault = &mut ctx.accounts.vault;
    require!(balance.saturating_sub(vault.reserved_payouts) >= reserve, PercsmarketError::InsufficientLiquidity);
    let per_market_cap = to_u64(mul_div_floor(balance as u128, risk.max_exposure_bps as u128, BPS as u128)?)?;
    for m in markets.iter_mut() {
        m.parlay_exposure = m.parlay_exposure.checked_add(reserve).ok_or(PercsmarketError::MathOverflow)?;
        require!(m.parlay_exposure <= per_market_cap, PercsmarketError::ExposureCapExceeded);
        m.exit(&crate::ID)?;
    }
    vault.reserved_payouts = vault.reserved_payouts.checked_add(reserve).ok_or(PercsmarketError::MathOverflow)?;

    let t = &mut ctx.accounts.ticket;
    t.owner = ctx.accounts.owner.key();
    t.nonce = nonce;
    t.stake = stake;
    t.legs = ticket_legs;
    t.leg_count = n as u8;
    t.potential_payout = payout;
    t.reserved = reserve;
    t.exposure = reserve;
    t.status = TicketStatus::Open;
    t.pledged_to = None;
    t.bump = ctx.bumps.ticket;
    emit!(events::ParlayPlaced { ticket: t.key(), owner: t.owner, stake, potential_payout: payout, legs: t.legs().to_vec() });
    Ok(())
}

/// Sell the ticket back to the vault at the live cash-out value (§10.4).
/// Pledged tickets must be unpledged first.
pub fn cash_out_parlay<'info>(mut ctx: Context<'_, '_, 'info, 'info, ParlayPayout<'info>>, min_out: u64) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let a = &mut ctx.accounts;
    require!(a.ticket.status == TicketStatus::Open, PercsmarketError::TicketNotOpen);
    require!(a.ticket.pledged_to.is_none(), PercsmarketError::TicketPledged);
    let markets = leg_markets(&a.ticket, ctx.remaining_accounts)?;
    let (value, _) = ticket_value(&a.ticket, &markets, &risk, now)?;
    require!(value >= min_out, PercsmarketError::SlippageExceeded);
    release(&mut a.vault, &mut a.ticket);
    a.ticket.status = TicketStatus::CashedOut;
    pay_from_vault(&a.token_program, &a.vault, &a.vault_usdc, a.owner_usdc.to_account_info(), value)?;
    emit!(events::ParlayCashedOut { ticket: a.ticket.key(), owner: a.ticket.owner, amount: value });
    Ok(())
}

/// Crank after leg i's market resolves. Releases that market's exposure;
/// a lost leg kills the ticket and frees its vault reservation.
pub fn settle_parlay_leg(mut ctx: Context<SettleLeg>, leg_index: u8) -> Result<()> {
    let a = &mut ctx.accounts;
    let i = leg_index as usize;
    require!(i < a.ticket.leg_count as usize, PercsmarketError::InvalidRemainingAccounts);
    let leg = a.ticket.legs[i];
    require_keys_eq!(leg.market, a.market.key(), PercsmarketError::InvalidRemainingAccounts);
    require!(leg.state == LegState::Open, PercsmarketError::LegSettled);
    let outcome = match (a.market.status, a.market.outcome) {
        (MarketStatus::Resolved, Some(o)) => o,
        _ => return err!(PercsmarketError::MarketNotResolved),
    };
    let state = match (outcome, leg.side) {
        (Outcome::Invalid, _) => LegState::Void,
        (Outcome::Yes, Side::Yes) | (Outcome::No, Side::No) => LegState::Won,
        _ => LegState::Lost,
    };
    a.ticket.legs[i].state = state;
    a.market.parlay_exposure = a.market.parlay_exposure.saturating_sub(a.ticket.exposure);
    if state == LegState::Lost && a.ticket.status == TicketStatus::Open {
        a.ticket.status = TicketStatus::Lost;
        release(&mut a.vault, &mut a.ticket);
    }
    emit!(events::ParlayLegSettled { ticket: a.ticket.key(), leg_index, state });
    Ok(())
}

/// Every leg Won or Void: pay the payout, recomputed without void legs.
pub fn claim_parlay(mut ctx: Context<ParlayPayout>) -> Result<()> {
    let risk = ctx.accounts.config.risk;
    let a = &mut ctx.accounts;
    require!(a.ticket.status == TicketStatus::Open, PercsmarketError::TicketNotOpen);
    require!(a.ticket.pledged_to.is_none(), PercsmarketError::TicketPledged);
    require!(a.ticket.legs().iter().all(|l| matches!(l.state, LegState::Won | LegState::Void)), PercsmarketError::TicketNotClaimable);
    let entries: Vec<u64> = a.ticket.legs().iter().filter(|l| l.state == LegState::Won).map(|l| l.entry_price).collect();
    let payout = potential_payout(a.ticket.stake, &entries, risk.parlay_edge_bps, risk.max_payout)?.min(a.ticket.potential_payout);
    release(&mut a.vault, &mut a.ticket);
    a.ticket.status = TicketStatus::Claimed;
    pay_from_vault(&a.token_program, &a.vault, &a.vault_usdc, a.owner_usdc.to_account_info(), payout)?;
    emit!(events::ParlayClaimed { ticket: a.ticket.key(), owner: a.ticket.owner, amount: payout });
    Ok(())
}

/// Liquidation step 2 for a pledged ticket: force a cash-out into the margin
/// account. Remaining accounts: the health set, then this ticket's leg markets.
pub fn liquidate_pledge_parlay<'info>(mut ctx: Context<'_, '_, 'info, 'info, SeizeParlay<'info>>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let a = &mut ctx.accounts;
    let margin_key = a.margin.key();
    require!(a.margin.position_count() == 0, PercsmarketError::OpenPositionsRemain);
    let report = compute_health(&margin_key, &a.margin, ctx.remaining_accounts, &risk, now)?;
    require!(report.health.liquidatable() || a.margin.debt > 0, PercsmarketError::AccountHealthy);
    let ticket_key = a.ticket.key();
    let slot = a.margin.pledges.iter().position(|p| *p == Pledge::Parlay { ticket: ticket_key }).ok_or(PercsmarketError::PledgeNotFound)?;
    a.margin.pledges[slot] = Pledge::None;

    let markets = leg_markets(&a.ticket, &ctx.remaining_accounts[report.consumed..])?;
    let (value, _) = ticket_value(&a.ticket, &markets, &risk, now)?;
    release(&mut a.vault, &mut a.ticket);
    a.ticket.status = TicketStatus::CashedOut;
    a.ticket.pledged_to = None;

    // value goes to the margin account; whatever repays debt never leaves the vault
    let repay = value.min(a.margin.debt);
    a.margin.debt -= repay;
    a.margin.usdc_balance = a.margin.usdc_balance.checked_add(value - repay).ok_or(PercsmarketError::MathOverflow)?;
    pay_from_vault(&a.token_program, &a.vault, &a.vault_usdc, a.collateral_usdc.to_account_info(), value - repay)?;
    emit!(events::ParlayCashedOut { ticket: ticket_key, owner: a.ticket.owner, amount: value });
    emit!(events::Unpledged { owner: a.margin.owner, margin: margin_key, asset: ticket_key });
    emit!(events::Liquidated { owner: a.margin.owner, keeper: a.keeper.key(), penalty: 0 });
    Ok(())
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct PlaceParlay<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(init, payer = owner, space = ParlayTicket::SPACE, seeds = [ParlayTicket::SEED, owner.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub ticket: Box<Account<'info, ParlayTicket>>,
    #[account(mut, seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ParlayPayout<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, has_one = owner)]
    pub ticket: Box<Account<'info, ParlayTicket>>,
    #[account(mut, seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SettleLeg<'info> {
    #[account(mut)]
    pub ticket: Box<Account<'info, ParlayTicket>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
}

#[derive(Accounts)]
pub struct SeizeParlay<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, margin.owner.as_ref()], bump = margin.bump)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(mut, constraint = ticket.pledged_to == Some(margin.key()) @ PercsmarketError::PledgeNotFound)]
    pub ticket: Box<Account<'info, ParlayTicket>>,
    #[account(mut, seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [COLLATERAL_USDC_SEED], bump)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}
