//! Liquidity vault: the counterparty to leveraged positions and parlays (§7.5).
//! Deposits price shares off the full balance; withdrawals off the balance net
//! of reserved parlay payouts, so both directions favor the remaining LPs.

use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount};

use crate::errors::PercsmarketError;
use crate::events;
use crate::instructions::admin::VAULT_USDC_SEED;
use crate::math::fixed::{mul_div_floor, to_u64};
use crate::state::*;
use crate::utils::{self, now, require_not_paused};

pub fn vault_deposit(ctx: Context<VaultDepositCtx>, amount: u64) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let vault = &mut ctx.accounts.vault;
    let nav = ctx.accounts.vault_usdc.amount;
    let shares = if vault.total_shares == 0 || nav == 0 {
        amount
    } else {
        to_u64(mul_div_floor(amount as u128, vault.total_shares as u128, nav as u128)?)?
    };
    require!(shares > 0, PercsmarketError::ZeroAmount);
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.owner_usdc.to_account_info(),
        ctx.accounts.vault_usdc.to_account_info(),
        ctx.accounts.owner.to_account_info(),
        &[],
        amount,
    )?;
    vault.total_shares = vault.total_shares.checked_add(shares).ok_or(PercsmarketError::MathOverflow)?;
    let lp = &mut ctx.accounts.vault_lp;
    lp.owner = ctx.accounts.owner.key();
    lp.shares = lp.shares.checked_add(shares).ok_or(PercsmarketError::MathOverflow)?;
    lp.bump = ctx.bumps.vault_lp;
    emit!(events::VaultDeposit { owner: lp.owner, amount, shares });
    Ok(())
}

pub fn vault_request_withdraw(ctx: Context<VaultRequestWithdraw>) -> Result<()> {
    ctx.accounts.vault_lp.withdraw_requested_at = now()?;
    Ok(())
}

pub fn vault_withdraw(ctx: Context<VaultWithdrawCtx>, shares: u64) -> Result<()> {
    require!(shares > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let cooldown = ctx.accounts.config.risk.vault_withdraw_cooldown;
    let lp = &mut ctx.accounts.vault_lp;
    require!(lp.withdraw_requested_at > 0 && now >= lp.withdraw_requested_at + cooldown, PercsmarketError::CooldownActive);
    require!(shares <= lp.shares, PercsmarketError::InsufficientLiquidity);
    let vault = &mut ctx.accounts.vault;
    let free = ctx.accounts.vault_usdc.amount.saturating_sub(vault.reserved_payouts);
    let amount = to_u64(mul_div_floor(shares as u128, free as u128, vault.total_shares as u128)?)?;
    lp.shares -= shares;
    lp.withdraw_requested_at = 0;
    vault.total_shares -= shares;
    let seeds: &[&[u8]] = &[LiquidityVault::SEED, &[vault.bump]];
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.vault_usdc.to_account_info(),
        ctx.accounts.owner_usdc.to_account_info(),
        vault.to_account_info(),
        &[seeds],
        amount,
    )?;
    emit!(events::VaultWithdraw { owner: lp.owner, amount, shares });
    Ok(())
}

#[derive(Accounts)]
pub struct VaultDepositCtx<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = owner, space = VaultLp::SPACE, seeds = [VaultLp::SEED, owner.key().as_ref()], bump)]
    pub vault_lp: Box<Account<'info, VaultLp>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct VaultRequestWithdraw<'info> {
    pub owner: Signer<'info>,
    #[account(mut, seeds = [VaultLp::SEED, owner.key().as_ref()], bump = vault_lp.bump, has_one = owner)]
    pub vault_lp: Box<Account<'info, VaultLp>>,
}

#[derive(Accounts)]
pub struct VaultWithdrawCtx<'info> {
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [LiquidityVault::SEED], bump = vault.bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(mut, seeds = [VAULT_USDC_SEED], bump)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [VaultLp::SEED, owner.key().as_ref()], bump = vault_lp.bump, has_one = owner)]
    pub vault_lp: Box<Account<'info, VaultLp>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}
