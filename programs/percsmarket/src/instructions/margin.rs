//! Cross-margin accounts and collateral pledges (BACKEND.md §7.3, §8).

use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::errors::PercsmarketError;
use crate::events;
use crate::health::require_im;
use crate::instructions::admin::{COLLATERAL_USDC_SEED, VAULT_USDC_SEED};
use crate::state::*;
use crate::utils::{self, now, require_not_paused};

pub const ESCROW_SEED: &[u8] = b"escrow";

pub fn open_margin_account(ctx: Context<OpenMarginAccount>) -> Result<()> {
    let m = &mut ctx.accounts.margin;
    m.owner = ctx.accounts.owner.key();
    m.bump = ctx.bumps.margin;
    emit!(events::MarginAccountOpened { owner: m.owner, margin: m.key() });
    Ok(())
}

/// Deposits repay any outstanding debt to the vault first.
pub fn deposit(ctx: Context<MarginDepositCtx>, amount: u64) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let tp = &ctx.accounts.token_program;
    utils::transfer(tp, ctx.accounts.owner_usdc.to_account_info(), ctx.accounts.collateral_usdc.to_account_info(), ctx.accounts.owner.to_account_info(), &[], amount)?;
    let m = &mut ctx.accounts.margin;
    let repay = amount.min(m.debt);
    m.debt -= repay;
    m.usdc_balance = m.usdc_balance.checked_add(amount - repay).ok_or(PercsmarketError::MathOverflow)?;
    let config = &ctx.accounts.config;
    utils::transfer(tp, ctx.accounts.collateral_usdc.to_account_info(), ctx.accounts.vault_usdc.to_account_info(), config.to_account_info(), &[&[Config::SEED, &[config.bump]]], repay)?;
    emit!(events::MarginDeposit { owner: m.owner, margin: m.key(), amount });
    Ok(())
}

/// Withdraw USDC; the account must still meet initial margin afterwards.
pub fn withdraw<'info>(ctx: Context<'_, '_, 'info, 'info, MarginWithdraw<'info>>, amount: u64) -> Result<()> {
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let config = &ctx.accounts.config;
    let key = ctx.accounts.margin.key();
    let m = &mut ctx.accounts.margin;
    require!(amount <= m.usdc_balance, PercsmarketError::InsufficientMargin);
    m.usdc_balance -= amount;
    require_im(&key, m, ctx.remaining_accounts, &config.risk, now)?;
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.collateral_usdc.to_account_info(),
        ctx.accounts.owner_usdc.to_account_info(),
        config.to_account_info(),
        &[&[Config::SEED, &[config.bump]]],
        amount,
    )?;
    emit!(events::MarginWithdrawal { owner: m.owner, margin: key, amount });
    Ok(())
}

fn free_slot(m: &MarginAccount) -> Result<usize> {
    m.pledges.iter().position(|p| *p == Pledge::None).ok_or_else(|| error!(PercsmarketError::NoPledgeSlot))
}

pub fn pledge_tokens(ctx: Context<PledgeTokens>, side: Side, amount: u64) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let market_key = ctx.accounts.market.key();
    require!(ctx.accounts.market.final_yes_price().is_none(), PercsmarketError::MarketNotTrading);
    require_keys_eq!(ctx.accounts.outcome_mint.key(), ctx.accounts.market.mint_for(side), PercsmarketError::InvalidRemainingAccounts);
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.owner_tokens.to_account_info(),
        ctx.accounts.escrow.to_account_info(),
        ctx.accounts.owner.to_account_info(),
        &[],
        amount,
    )?;
    let m = &mut ctx.accounts.margin;
    let existing = m.pledges.iter().position(|p| matches!(p, Pledge::Token { market, side: s, .. } if *market == market_key && *s == side));
    match existing {
        Some(i) => {
            if let Pledge::Token { amount: a, .. } = &mut m.pledges[i] {
                *a = a.checked_add(amount).ok_or(PercsmarketError::MathOverflow)?;
            }
        }
        None => {
            let i = free_slot(m)?;
            m.pledges[i] = Pledge::Token { market: market_key, side, amount };
        }
    }
    emit!(events::Pledged { owner: m.owner, margin: m.key(), asset: market_key, pledge_kind: "token".into(), amount });
    Ok(())
}

pub fn unpledge_tokens<'info>(ctx: Context<'_, '_, 'info, 'info, PledgeTokens<'info>>, side: Side, amount: u64) -> Result<()> {
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let market_key = ctx.accounts.market.key();
    let key = ctx.accounts.margin.key();
    let m = &mut ctx.accounts.margin;
    let i = m
        .pledges
        .iter()
        .position(|p| matches!(p, Pledge::Token { market, side: s, .. } if *market == market_key && *s == side))
        .ok_or(PercsmarketError::PledgeNotFound)?;
    if let Pledge::Token { amount: a, .. } = &mut m.pledges[i] {
        require!(amount <= *a, PercsmarketError::InsufficientMargin);
        *a -= amount;
        if *a == 0 {
            m.pledges[i] = Pledge::None;
        }
    }
    require_im(&key, m, ctx.remaining_accounts, &ctx.accounts.config.risk, now)?;
    let seeds: &[&[u8]] = &[MarginAccount::SEED, m.owner.as_ref(), &[m.bump]];
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.escrow.to_account_info(),
        ctx.accounts.owner_tokens.to_account_info(),
        m.to_account_info(),
        &[seeds],
        amount,
    )?;
    emit!(events::Unpledged { owner: m.owner, margin: key, asset: market_key });
    Ok(())
}

pub fn pledge_parlay(ctx: Context<PledgeParlay>) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    let ticket = &mut ctx.accounts.ticket;
    require!(ticket.status == TicketStatus::Open, PercsmarketError::TicketNotOpen);
    require!(ticket.pledged_to.is_none(), PercsmarketError::TicketPledged);
    let m = &mut ctx.accounts.margin;
    let i = free_slot(m)?;
    m.pledges[i] = Pledge::Parlay { ticket: ticket.key() };
    ticket.pledged_to = Some(m.key());
    emit!(events::Pledged { owner: m.owner, margin: m.key(), asset: ticket.key(), pledge_kind: "parlay".into(), amount: ticket.stake });
    Ok(())
}

pub fn unpledge_parlay<'info>(ctx: Context<'_, '_, 'info, 'info, PledgeParlay<'info>>) -> Result<()> {
    let now = now()?;
    let ticket_key = ctx.accounts.ticket.key();
    let key = ctx.accounts.margin.key();
    let m = &mut ctx.accounts.margin;
    let i = m.pledges.iter().position(|p| *p == Pledge::Parlay { ticket: ticket_key }).ok_or(PercsmarketError::PledgeNotFound)?;
    m.pledges[i] = Pledge::None;
    require_im(&key, m, ctx.remaining_accounts, &ctx.accounts.config.risk, now)?;
    ctx.accounts.ticket.pledged_to = None;
    emit!(events::Unpledged { owner: m.owner, margin: key, asset: ticket_key });
    Ok(())
}

#[derive(Accounts)]
pub struct OpenMarginAccount<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(init, payer = owner, space = MarginAccount::SPACE, seeds = [MarginAccount::SEED, owner.key().as_ref()], bump)]
    pub margin: Box<Account<'info, MarginAccount>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct MarginDepositCtx<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, owner.key().as_ref()], bump = margin.bump, has_one = owner)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(mut, seeds = [COLLATERAL_USDC_SEED], bump)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct MarginWithdraw<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, owner.key().as_ref()], bump = margin.bump, has_one = owner)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(mut, seeds = [COLLATERAL_USDC_SEED], bump)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct PledgeTokens<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, owner.key().as_ref()], bump = margin.bump, has_one = owner)]
    pub margin: Box<Account<'info, MarginAccount>>,
    pub market: Box<Account<'info, Market>>,
    pub outcome_mint: Box<Account<'info, Mint>>,
    #[account(init_if_needed, payer = owner, seeds = [ESCROW_SEED, margin.key().as_ref(), outcome_mint.key().as_ref()], bump,
        token::mint = outcome_mint, token::authority = margin)]
    pub escrow: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = outcome_mint, token::authority = owner)]
    pub owner_tokens: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct PledgeParlay<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MarginAccount::SEED, owner.key().as_ref()], bump = margin.bump, has_one = owner)]
    pub margin: Box<Account<'info, MarginAccount>>,
    #[account(mut, has_one = owner)]
    pub ticket: Box<Account<'info, ParlayTicket>>,
}
