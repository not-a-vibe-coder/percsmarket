use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod state;

use errors::PercsmarketError;
use state::{Config, RiskParams};

// Replace with the program keypair's deployed address before any deployment.
declare_id!("Fg6PaFpoGXkYsidMpWxTWqkZ7FEfcYkgMQhgQ5LUp");

#[program]
pub mod percsmarket {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, usdc_mint: Pubkey, verifier_pubkey: Pubkey, arbiter: Pubkey) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.arbiter = arbiter;
        config.verifier_pubkey = verifier_pubkey;
        config.usdc_mint = usdc_mint;
        config.risk = RiskParams::default();
        config.paused = false;
        config.bump = ctx.bumps.config;
        emit!(events::ConfigInitialized { admin: config.admin, usdc_mint, verifier_pubkey, arbiter });
        Ok(())
    }

    pub fn set_paused(ctx: Context<AdminConfig>, paused: bool) -> Result<()> {
        ctx.accounts.config.paused = paused;
        emit!(events::PauseChanged { admin: ctx.accounts.admin.key(), paused });
        Ok(())
    }

    pub fn update_config(ctx: Context<AdminConfig>, risk: RiskParams, arbiter: Pubkey, verifier_pubkey: Pubkey) -> Result<()> {
        require!(risk.l_max_bps >= 10_000, PercsmarketError::InvalidRiskParams);
        require!(risk.mm_base_bps <= 10_000, PercsmarketError::InvalidRiskParams);
        require!(100_000_000u64 / risk.l_max_bps as u64 >= risk.mm_base_bps as u64, PercsmarketError::InvalidRiskParams);
        ctx.accounts.config.risk = risk;
        ctx.accounts.config.arbiter = arbiter;
        ctx.accounts.config.verifier_pubkey = verifier_pubkey;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)] pub admin: Signer<'info>,
    #[account(init, payer = admin, space = Config::SPACE, seeds = [Config::SEED], bump)] pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [Config::SEED], bump = config.bump, has_one = admin)] pub config: Account<'info, Config>,
}
