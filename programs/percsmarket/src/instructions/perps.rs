//! Leveraged positions against the liquidity vault (BACKEND.md §7).

use anchor_lang::prelude::*;
use anchor_lang::{AccountsClose, AccountsExit};
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::errors::PercsmarketError;
use crate::events;
use crate::health::{compute_health, require_im};
use crate::instructions::admin::{COLLATERAL_USDC_SEED, INSURANCE_USDC_SEED, VAULT_USDC_SEED};
use crate::instructions::margin::ESCROW_SEED;
use crate::market_seeds;
use crate::math::fixed::{bps_to_scale, mul_div_ceil, mul_div_floor, side_price, to_u64, BPS, PRICE_SCALE};
use crate::math::margin::{borrow_fee, notional, pnl, shares_for};
use crate::math::amm;
use crate::state::*;
use crate::utils::{self, now, require_not_paused};

/// Money owed after realizing PnL: (vault → collateral, collateral → vault).
#[derive(Default)]
pub struct Flows {
    pub from_vault: u64,
    pub to_vault: u64,
}

/// Book a realized amount on the margin account. Gains repay debt first;
/// losses beyond the USDC balance become debt owed to the vault.
pub fn book(margin: &mut MarginAccount, realized: i128) -> Result<Flows> {
    let mut f = Flows::default();
    if realized >= 0 {
        let gain = u64::try_from(realized).map_err(|_| PercsmarketError::MathOverflow)?;
        let repay = gain.min(margin.debt);
        margin.debt -= repay;
        margin.usdc_balance = margin.usdc_balance.checked_add(gain - repay).ok_or(PercsmarketError::MathOverflow)?;
        f.from_vault = gain - repay;
    } else {
        let loss = u64::try_from(-realized).map_err(|_| PercsmarketError::MathOverflow)?;
        let paid = loss.min(margin.usdc_balance);
        margin.usdc_balance -= paid;
        margin.debt = margin.debt.checked_add(loss - paid).ok_or(PercsmarketError::MathOverflow)?;
        f.to_vault = paid;
    }
    Ok(f)
}

pub struct Reduced {
    pub realized: i128,
    pub pnl: i128,
    pub notional: u64,
}

/// Close `shares` of a position at `price_yes`: realize pnl − borrow fee,
/// release open interest and free the slot when the position is empty.
pub fn reduce(margin: &mut MarginAccount, market: &mut Market, pos: &mut PerpPosition, pos_key: Pubkey, shares: u64, price_yes: u64) -> Result<Reduced> {
    require!(shares > 0 && shares <= pos.shares, PercsmarketError::InsufficientMargin);
    let side_mark = side_price(pos.side.is_yes(), price_yes)?;
    let n = notional(shares, side_mark)?;
    let p = pnl(shares, side_mark, pos.entry_price)?;
    let fee = borrow_fee(n, market.borrow_index, pos.borrow_index_snapshot)?;
    let released = if shares == pos.shares {
        pos.open_notional
    } else {
        to_u64(mul_div_floor(pos.open_notional as u128, shares as u128, pos.shares as u128)?)?
    };
    if pos.side.is_yes() {
        market.oi_yes = market.oi_yes.saturating_sub(released);
    } else {
        market.oi_no = market.oi_no.saturating_sub(released);
    }
    pos.shares -= shares;
    pos.open_notional -= released;
    if pos.shares == 0 {
        if let Some(slot) = margin.positions.iter_mut().find(|k| **k == pos_key) {
            *slot = Pubkey::default();
        }
    }
    Ok(Reduced { realized: p - fee as i128, pnl: p, notional: n })
}

/// Move the USDC implied by `flows` between the vault and collateral accounts.
#[allow(clippy::too_many_arguments)]
pub fn settle_flows<'info>(
    flows: &Flows,
    token_program: &Program<'info, Token>,
    config: &Account<'info, Config>,
    vault: &Account<'info, LiquidityVault>,
    vault_usdc: &Account<'info, TokenAccount>,
    collateral_usdc: &Account<'info, TokenAccount>,
) -> Result<()> {
    require!(
        vault_usdc.amount.saturating_sub(vault.reserved_payouts) >= flows.from_vault,
        PercsmarketError::InsufficientLiquidity
    );
    utils::transfer(token_program, vault_usdc.to_account_info(), collateral_usdc.to_account_info(), vault.to_account_info(), &[&[LiquidityVault::SEED, &[vault.bump]]], flows.from_vault)?;
    utils::transfer(token_program, collateral_usdc.to_account_info(), vault_usdc.to_account_info(), config.to_account_info(), &[&[Config::SEED, &[config.bump]]], flows.to_vault)
}

pub fn open_position<'info>(ctx: Context<'_, '_, 'info, 'info, OpenPosition<'info>>, side: Side, notional_in: u64) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(notional_in > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let margin_key = ctx.accounts.margin.key();
    let pos_key = ctx.accounts.position.key();
    let market_key = ctx.accounts.market.key();

    let market = &mut ctx.accounts.market;
    require!(market.is_trading(now), PercsmarketError::MarketNotTrading);
    require!(market.mark_price >= risk.p_band_lo && market.mark_price <= risk.p_band_hi, PercsmarketError::PriceOutOfBand);
    utils::accrue_borrow(market, &risk, now)?;

    let entry = side_price(side.is_yes(), market.mark_price)?
        .checked_add(bps_to_scale(risk.open_spread_bps as u64)?)
        .ok_or(PercsmarketError::MathOverflow)?
        .min(PRICE_SCALE);
    let shares = shares_for(notional_in, entry)?;
    require!(shares > 0, PercsmarketError::ZeroAmount);

    // caps: oi_side ≤ oi_cap_mult · depth, |oi_yes − oi_no| ≤ skew_cap · depth
    if side.is_yes() {
        market.oi_yes = market.oi_yes.checked_add(notional_in).ok_or(PercsmarketError::MathOverflow)?;
    } else {
        market.oi_no = market.oi_no.checked_add(notional_in).ok_or(PercsmarketError::MathOverflow)?;
    }
    let depth = market.r_yes as u128 + market.r_no as u128;
    let oi_cap = mul_div_floor(depth, risk.oi_cap_mult_bps as u128, BPS as u128)?;
    require!((market.oi_yes.max(market.oi_no) as u128) <= oi_cap, PercsmarketError::OiCapExceeded);
    let skew_cap = mul_div_floor(depth, risk.skew_cap_bps as u128, BPS as u128)?;
    require!((market.oi_yes.abs_diff(market.oi_no) as u128) <= skew_cap, PercsmarketError::SkewCapExceeded);

    let margin = &mut ctx.accounts.margin;
    let pos = &mut ctx.accounts.position;
    let mut flows = Flows::default();
    if pos.shares == 0 {
        let slot = margin.positions.iter().position(|k| *k == Pubkey::default()).ok_or(PercsmarketError::NoPositionSlot)?;
        margin.positions[slot] = pos_key;
        pos.margin = margin_key;
        pos.market = market_key;
        pos.side = side;
        pos.entry_price = entry;
        pos.shares = shares;
        pos.opened_at = now;
        pos.bump = ctx.bumps.position;
    } else {
        // settle the borrow fee accrued so far, then average the entry (rounded up)
        let n = notional(pos.shares, side_price(side.is_yes(), market.mark_price)?)?;
        let fee = borrow_fee(n, market.borrow_index, pos.borrow_index_snapshot)?;
        flows = book(margin, -(fee as i128))?;
        let total = pos.shares.checked_add(shares).ok_or(PercsmarketError::MathOverflow)?;
        let cost = (pos.shares as u128) * (pos.entry_price as u128) + (shares as u128) * (entry as u128);
        pos.entry_price = to_u64(mul_div_ceil(cost, 1, total as u128)?)?;
        pos.shares = total;
    }
    pos.open_notional = pos.open_notional.checked_add(notional_in).ok_or(PercsmarketError::MathOverflow)?;
    pos.borrow_index_snapshot = market.borrow_index;

    // persist before the health check re-reads these accounts from remaining_accounts
    ctx.accounts.position.exit(&crate::ID)?;
    ctx.accounts.market.exit(&crate::ID)?;
    require_im(&margin_key, &mut ctx.accounts.margin, ctx.remaining_accounts, &risk, now)
        .map_err(|_| error!(PercsmarketError::ExceedsLeverageCap))?;
    let a = &ctx.accounts;
    settle_flows(&flows, &a.token_program, &a.config, &a.vault, &a.vault_usdc, &a.collateral_usdc)?;
    emit!(events::PositionOpened {
        owner: a.owner.key(),
        margin: margin_key,
        market: market_key,
        position: pos_key,
        side,
        shares: a.position.shares,
        entry_price: a.position.entry_price,
        opened_at: a.position.opened_at,
    });
    Ok(())
}

/// Reduce a position by `shares` at mark; closes the account when it hits zero.
/// Partial reductions must leave the account above initial margin.
pub fn modify_position<'info>(mut ctx: Context<'_, '_, 'info, 'info, ReducePosition<'info>>, shares: u64) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let a = &mut ctx.accounts;
    let pos_key = a.position.key();
    let margin_key = a.margin.key();
    require!(a.market.final_yes_price().is_none(), PercsmarketError::MarketNotTrading);
    utils::accrue_borrow(&mut a.market, &risk, now)?;
    let price = a.market.mark_price;
    let r = reduce(&mut a.margin, &mut a.market, &mut a.position, pos_key, shares, price)?;
    let flows = book(&mut a.margin, r.realized)?;
    settle_flows(&flows, &a.token_program, &a.config, &a.vault, &a.vault_usdc, &a.collateral_usdc)?;
    if a.position.shares == 0 {
        emit!(events::PositionClosed { owner: a.owner.key(), market: a.market.key(), position: pos_key, pnl: r.pnl as i64 });
        a.position.close(a.owner.to_account_info())?;
    } else {
        a.position.exit(&crate::ID)?;
        a.market.exit(&crate::ID)?;
        require_im(&margin_key, &mut a.margin, ctx.remaining_accounts, &risk, now)?;
        emit!(events::PositionModified { owner: a.owner.key(), market: a.market.key(), position: pos_key });
    }
    Ok(())
}

pub fn close_position<'info>(ctx: Context<'_, '_, 'info, 'info, ReducePosition<'info>>) -> Result<()> {
    let shares = ctx.accounts.position.shares;
    modify_position(ctx, shares)
}

/// Permissionless crank (keeper: hourly for markets with open interest).
pub fn accrue_borrow(ctx: Context<AccrueBorrow>) -> Result<()> {
    let now = now()?;
    utils::accrue_borrow(&mut ctx.accounts.market, &ctx.accounts.config.risk, now)
}

/// Over-levered accounts (MM ≤ equity < IM): the first call starts the grace
/// clock; after `delever_grace` the keeper closes the largest-IM position.
pub fn deleverage<'info>(mut ctx: Context<'_, '_, 'info, 'info, KeeperClose<'info>>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let a = &mut ctx.accounts;
    let margin_key = a.margin.key();
    let report = compute_health(&margin_key, &a.margin, ctx.remaining_accounts, &risk, now)?;
    require!(report.health.over_levered(), PercsmarketError::NotOverLevered);
    if a.margin.over_levered_since == 0 {
        a.margin.over_levered_since = now;
        return Ok(());
    }
    require!(now >= a.margin.over_levered_since + risk.delever_grace, PercsmarketError::WindowOpen);
    let largest = report.positions.iter().max_by_key(|v| v.health.im().unwrap_or(0)).ok_or(PercsmarketError::OpenPositionsRemain)?;
    let pos_key = a.position.key();
    require_keys_eq!(largest.key, pos_key, PercsmarketError::WrongTarget);

    utils::accrue_borrow(&mut a.market, &risk, now)?;
    let shares = a.position.shares;
    let price = a.market.mark_price;
    let r = reduce(&mut a.margin, &mut a.market, &mut a.position, pos_key, shares, price)?;
    let flows = book(&mut a.margin, r.realized)?;
    settle_flows(&flows, &a.token_program, &a.config, &a.vault, &a.vault_usdc, &a.collateral_usdc)?;
    a.margin.over_levered_since = 0;
    emit!(events::Deleveraged { owner: a.margin.owner, market: a.market.key(), position: pos_key, closed_shares: shares });
    emit!(events::PositionClosed { owner: a.margin.owner, market: a.market.key(), position: pos_key, pnl: r.pnl as i64 });
    a.position.close(a.owner.to_account_info())
}

/// equity < MM_req: close the position with the largest MM contribution at
/// mark and charge `liq_penalty` (keeper share to the keeper, rest to insurance).
pub fn liquidate<'info>(mut ctx: Context<'_, '_, 'info, 'info, Liquidate<'info>>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.close.config.risk;
    let a = &mut ctx.accounts;
    let k = &mut a.close;
    let margin_key = k.margin.key();
    let report = compute_health(&margin_key, &k.margin, ctx.remaining_accounts, &risk, now)?;
    require!(report.health.liquidatable(), PercsmarketError::AccountHealthy);
    let largest = report.positions.iter().max_by_key(|v| v.health.mm().unwrap_or(0)).ok_or(PercsmarketError::OpenPositionsRemain)?;
    let pos_key = k.position.key();
    require_keys_eq!(largest.key, pos_key, PercsmarketError::WrongTarget);

    utils::accrue_borrow(&mut k.market, &risk, now)?;
    let shares = k.position.shares;
    let price = k.market.mark_price;
    let r = reduce(&mut k.margin, &mut k.market, &mut k.position, pos_key, shares, price)?;
    let flows = book(&mut k.margin, r.realized)?;
    settle_flows(&flows, &k.token_program, &k.config, &k.vault, &k.vault_usdc, &k.collateral_usdc)?;

    let penalty = to_u64(mul_div_ceil(r.notional as u128, risk.liq_penalty_bps as u128, BPS as u128)?)?.min(k.margin.usdc_balance);
    k.margin.usdc_balance -= penalty;
    let keeper_cut = to_u64(mul_div_floor(penalty as u128, risk.keeper_share_bps as u128, BPS as u128)?)?;
    let signer: &[&[u8]] = &[Config::SEED, &[k.config.bump]];
    utils::transfer(&k.token_program, k.collateral_usdc.to_account_info(), a.keeper_usdc.to_account_info(), k.config.to_account_info(), &[signer], keeper_cut)?;
    utils::transfer(&k.token_program, k.collateral_usdc.to_account_info(), a.insurance_usdc.to_account_info(), k.config.to_account_info(), &[signer], penalty - keeper_cut)?;
    emit!(events::PositionClosed { owner: k.margin.owner, market: k.market.key(), position: pos_key, pnl: r.pnl as i64 });
    emit!(events::Liquidated { owner: k.margin.owner, keeper: a.keeper.key(), penalty });
    k.position.close(k.owner.to_account_info())
}

/// After resolution: close at the final price (1, 0 or ½). Any debt left on an
/// account with nothing else to seize is covered by insurance, then the vault.
pub fn settle_position<'info>(mut ctx: Context<'_, '_, 'info, 'info, KeeperClose<'info>>) -> Result<()> {
    let a = &mut ctx.accounts;
    let price = a.market.final_yes_price().ok_or(PercsmarketError::MarketNotResolved)?;
    let pos_key = a.position.key();
    let shares = a.position.shares;
    let r = reduce(&mut a.margin, &mut a.market, &mut a.position, pos_key, shares, price)?;
    let flows = book(&mut a.margin, r.realized)?;
    settle_flows(&flows, &a.token_program, &a.config, &a.vault, &a.vault_usdc, &a.collateral_usdc)?;
    emit!(events::PositionClosed { owner: a.margin.owner, market: a.market.key(), position: pos_key, pnl: r.pnl as i64 });
    a.position.close(a.owner.to_account_info())
}

/// Liquidation step 2 (§7.4): once positions are gone, sell a pledged token
/// into the AMM (or redeem it if resolved) and credit the proceeds.
pub fn liquidate_pledge_tokens<'info>(mut ctx: Context<'_, '_, 'info, 'info, SeizeTokens<'info>>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let a = &mut ctx.accounts;
    let margin_key = a.margin.key();
    require!(a.margin.position_count() == 0, PercsmarketError::OpenPositionsRemain);
    let report = compute_health(&margin_key, &a.margin, ctx.remaining_accounts, &risk, now)?;
    require!(report.health.liquidatable() || a.margin.debt > 0, PercsmarketError::AccountHealthy);

    let market_key = a.market.key();
    let mint_key = a.outcome_mint.key();
    let slot = a
        .margin
        .pledges
        .iter()
        .position(|p| matches!(p, Pledge::Token { market, side, .. } if *market == market_key && a.market.mint_for(*side) == mint_key))
        .ok_or(PercsmarketError::PledgeNotFound)?;
    let Pledge::Token { side, amount, .. } = a.margin.pledges[slot] else { return err!(PercsmarketError::PledgeNotFound) };
    a.margin.pledges[slot] = Pledge::None;

    let proceeds = match a.market.final_yes_price() {
        Some(p_yes) => to_u64(mul_div_floor(amount as u128, side_price(side.is_yes(), p_yes)? as u128, PRICE_SCALE as u128)?)?,
        None => {
            require!(a.market.is_trading(now), PercsmarketError::MarketNotTrading);
            utils::update_twap(&mut a.market, &mut a.twap, &risk, now)?;
            let fill = amm::sell(&a.market.pool(), side.is_yes(), amount, a.market.amm_fee_bps)?;
            a.market.r_yes = fill.pool.r_yes;
            a.market.r_no = fill.pool.r_no;
            if a.market.lp_shares > 0 && fill.fee > 0 {
                a.market.lp_fees += fill.fee;
                a.market.acc_fee_per_share += mul_div_floor(fill.fee as u128, FEE_SCALE, a.market.lp_shares as u128)?;
            }
            utils::record_spot(&a.market, &mut a.twap)?;
            fill.out
        }
    };
    let margin_seeds: &[&[u8]] = &[MarginAccount::SEED, a.margin.owner.as_ref(), &[a.margin.bump]];
    utils::burn(&a.token_program, a.outcome_mint.to_account_info(), a.escrow.to_account_info(), a.margin.to_account_info(), &[margin_seeds], amount)?;
    let m = &**a.market;
    utils::transfer(&a.token_program, a.market_usdc.to_account_info(), a.collateral_usdc.to_account_info(), a.market.to_account_info(), &[market_seeds!(m)], proceeds)?;
    // proceeds are new USDC in the collateral account: repay debt to the vault first
    let repay = proceeds.min(a.margin.debt);
    a.margin.debt -= repay;
    a.margin.usdc_balance += proceeds - repay;
    utils::transfer(&a.token_program, a.collateral_usdc.to_account_info(), a.vault_usdc.to_account_info(), a.config.to_account_info(), &[&[Config::SEED, &[a.config.bump]]], repay)?;
    emit!(events::Unpledged { owner: a.margin.owner, margin: margin_key, asset: market_key });
    emit!(events::Liquidated { owner: a.margin.owner, keeper: a.keeper.key(), penalty: 0 });
    Ok(())
}

/// Last resort: an account with no positions or pledges left but still in
/// debt has the shortfall covered by insurance (the vault absorbs the rest).
pub fn cover_shortfall(mut ctx: Context<CoverShortfall>) -> Result<()> {
    let a = &mut ctx.accounts;
    require!(a.margin.position_count() == 0 && a.margin.pledge_count() == 0, PercsmarketError::OpenPositionsRemain);
    let debt = a.margin.debt;
    require!(debt > 0, PercsmarketError::AccountHealthy);
    let covered = debt.min(a.insurance_usdc.amount);
    utils::transfer(&a.token_program, a.insurance_usdc.to_account_info(), a.vault_usdc.to_account_info(), a.insurance.to_account_info(), &[&[InsuranceFund::SEED, &[a.insurance.bump]]], covered)?;
    a.margin.debt = 0;
    emit!(events::Liquidated { owner: a.margin.owner, keeper: a.keeper.key(), penalty: 0 });
    Ok(())
}

#[derive(Accounts)]
#[instruction(side: Side)]
pub struct OpenPosition<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, owner.key().as_ref()], bump = margin.bump, has_one = owner)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(init_if_needed, payer = owner, space = PerpPosition::SPACE,
        seeds = [PerpPosition::SEED, margin.key().as_ref(), market.key().as_ref(), side.seed()], bump)]
    pub position: Box<Account<'info, PerpPosition>>,
    #[account(seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [COLLATERAL_USDC_SEED], bump)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ReducePosition<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, owner.key().as_ref()], bump = margin.bump, has_one = owner)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = margin, has_one = market)]
    pub position: Box<Account<'info, PerpPosition>>,
    #[account(seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [COLLATERAL_USDC_SEED], bump)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// Permissionless close (deleverage / settle): rent goes back to the owner.
#[derive(Accounts)]
pub struct KeeperClose<'info> {
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, margin.owner.as_ref()], bump = margin.bump)]
    pub margin: Box<Account<'info, MarginAccount>>,
    /// CHECK: rent destination; constrained to the margin account's owner.
    #[account(mut, address = margin.owner)]
    pub owner: UncheckedAccount<'info>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, has_one = margin, has_one = market)]
    pub position: Box<Account<'info, PerpPosition>>,
    #[account(seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [COLLATERAL_USDC_SEED], bump)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Liquidate<'info> {
    pub keeper: Signer<'info>,
    pub close: KeeperClose<'info>,
    #[account(mut, token::mint = close.config.usdc_mint)]
    pub keeper_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [INSURANCE_USDC_SEED], bump)]
    pub insurance_usdc: Box<Account<'info, TokenAccount>>,
}

#[derive(Accounts)]
pub struct AccrueBorrow<'info> {
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
}

#[derive(Accounts)]
pub struct SeizeTokens<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, margin.owner.as_ref()], bump = margin.bump)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [MarketTwap::SEED, market.key().as_ref()], bump = twap.bump)]
    pub twap: Box<Account<'info, MarketTwap>>,
    #[account(mut)]
    pub outcome_mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [ESCROW_SEED, margin.key().as_ref(), outcome_mint.key().as_ref()], bump)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(mut, address = market.usdc_vault)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [COLLATERAL_USDC_SEED], bump)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CoverShortfall<'info> {
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [MarginAccount::SEED, margin.owner.as_ref()], bump = margin.bump)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(seeds = [InsuranceFund::SEED], bump = insurance.bump)]
    pub insurance: Box<Account<'info, InsuranceFund>>,
    #[account(mut, seeds = [INSURANCE_USDC_SEED], bump)]
    pub insurance_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}
