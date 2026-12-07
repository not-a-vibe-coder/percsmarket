use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::errors::PercsmarketError;
use crate::events;
use crate::state::*;

pub const VAULT_USDC_SEED: &[u8] = b"vault_usdc";
pub const INSURANCE_USDC_SEED: &[u8] = b"insurance_usdc";
pub const COLLATERAL_USDC_SEED: &[u8] = b"collateral_usdc";

pub fn initialize_config(ctx: Context<InitializeConfig>, verifier_pubkey: Pubkey, arbiter: Pubkey) -> Result<()> {
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.arbiter = arbiter;
    config.verifier_pubkey = verifier_pubkey;
    config.usdc_mint = ctx.accounts.usdc_mint.key();
    config.risk = RiskParams::default();
    config.paused = false;
    config.bump = ctx.bumps.config;
    emit!(events::ConfigInitialized { admin: config.admin, usdc_mint: config.usdc_mint, verifier_pubkey, arbiter });
    Ok(())
}

/// Creates the liquidity vault, insurance fund and the shared margin collateral account.
pub fn initialize_pools(ctx: Context<InitializePools>) -> Result<()> {
    let vault = &mut ctx.accounts.vault;
    vault.usdc_vault = ctx.accounts.vault_usdc.key();
    vault.total_shares = 0;
    vault.reserved_payouts = 0;
    vault.bump = ctx.bumps.vault;
    let insurance = &mut ctx.accounts.insurance;
    insurance.usdc_vault = ctx.accounts.insurance_usdc.key();
    insurance.bump = ctx.bumps.insurance;
    Ok(())
}

pub fn set_paused(ctx: Context<AdminConfig>, paused: bool) -> Result<()> {
    ctx.accounts.config.paused = paused;
    emit!(events::PauseChanged { admin: ctx.accounts.admin.key(), paused });
    Ok(())
}

/// Admin powers stop at params, pausing and arbiter/verifier rotation (§16).
pub fn update_config(ctx: Context<AdminConfig>, risk: RiskParams, arbiter: Pubkey, verifier_pubkey: Pubkey) -> Result<()> {
    require!(risk.validate(), PercsmarketError::InvalidRiskParams);
    let config = &mut ctx.accounts.config;
    config.risk = risk;
    config.arbiter = arbiter;
    config.verifier_pubkey = verifier_pubkey;
    emit!(events::ConfigUpdated { admin: ctx.accounts.admin.key() });
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = Config::SPACE, seeds = [Config::SEED], bump)]
    pub config: Box<Account<'info, Config>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct InitializePools<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump, has_one = admin, has_one = usdc_mint)]
    pub config: Box<Account<'info, Config>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(init, payer = admin, space = LiquidityVault::SPACE, seeds = [LiquidityVault::SEED], bump)]
    pub vault: Box<Account<'info, LiquidityVault>>,
    #[account(init, payer = admin, seeds = [VAULT_USDC_SEED], bump, token::mint = usdc_mint, token::authority = vault)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(init, payer = admin, space = InsuranceFund::SPACE, seeds = [InsuranceFund::SEED], bump)]
    pub insurance: Box<Account<'info, InsuranceFund>>,
    #[account(init, payer = admin, seeds = [INSURANCE_USDC_SEED], bump, token::mint = usdc_mint, token::authority = insurance)]
    pub insurance_usdc: Box<Account<'info, TokenAccount>>,
    #[account(init, payer = admin, seeds = [COLLATERAL_USDC_SEED], bump, token::mint = usdc_mint, token::authority = config)]
    pub collateral_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [Config::SEED], bump = config.bump, has_one = admin)]
    pub config: Box<Account<'info, Config>>,
}
