//! Percsmarket: prediction-market launchpad with decaying leverage,
//! cross-collateral and parlays. Spec: BACKEND.md. Math: `math/`.

use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod health;
pub mod instructions;
pub mod math;
pub mod state;
pub mod utils;

use instructions::*;
use state::{MarketKind, Outcome, RiskParams, Side};

// Address of target/deploy/percsmarket-keypair.json (kept out of git).
declare_id!("AEYmDZPNY6BwtZVJenpfpf3ctjYTGTsviQWNFNLSZqVi");

#[program]
pub mod percsmarket {
    use super::*;

    // ── admin ────────────────────────────────────────────────────────────
    pub fn initialize_config(ctx: Context<InitializeConfig>, verifier_pubkey: Pubkey, arbiter: Pubkey) -> Result<()> {
        instructions::admin::initialize_config(ctx, verifier_pubkey, arbiter)
    }
    pub fn initialize_pools(ctx: Context<InitializePools>) -> Result<()> {
        instructions::admin::initialize_pools(ctx)
    }
    pub fn set_paused(ctx: Context<AdminConfig>, paused: bool) -> Result<()> {
        instructions::admin::set_paused(ctx, paused)
    }
    pub fn update_config(ctx: Context<AdminConfig>, risk: RiskParams, arbiter: Pubkey, verifier_pubkey: Pubkey) -> Result<()> {
        instructions::admin::update_config(ctx, risk, arbiter, verifier_pubkey)
    }

    // ── identity ─────────────────────────────────────────────────────────
    pub fn register_human(ctx: Context<RegisterHuman>, nullifier_hash: [u8; 32], valid_until: i64) -> Result<()> {
        instructions::identity::register_human(ctx, nullifier_hash, valid_until)
    }

    // ── market ───────────────────────────────────────────────────────────
    pub fn create_market(
        ctx: Context<CreateMarket>,
        nonce: u64,
        question_uri: String,
        kind: MarketKind,
        expiry: i64,
        seed_liquidity: u64,
        correlation_tag: [u8; 32],
    ) -> Result<()> {
        instructions::market::create_market(ctx, nonce, question_uri, kind, expiry, seed_liquidity, correlation_tag)
    }
    pub fn add_liquidity(ctx: Context<Liquidity>, amount: u64) -> Result<()> {
        instructions::market::add_liquidity(ctx, amount)
    }
    pub fn remove_liquidity(ctx: Context<Liquidity>, shares: u64) -> Result<()> {
        instructions::market::remove_liquidity(ctx, shares)
    }
    pub fn buy(ctx: Context<Swap>, side: Side, usdc_in: u64, min_out: u64) -> Result<()> {
        instructions::market::buy(ctx, side, usdc_in, min_out)
    }
    pub fn sell(ctx: Context<Swap>, side: Side, shares: u64, min_out: u64) -> Result<()> {
        instructions::market::sell(ctx, side, shares, min_out)
    }
    pub fn mint_set(ctx: Context<CompleteSet>, amount: u64) -> Result<()> {
        instructions::market::mint_set(ctx, amount)
    }
    pub fn redeem_set(ctx: Context<CompleteSet>, amount: u64) -> Result<()> {
        instructions::market::redeem_set(ctx, amount)
    }
    pub fn update_twap(ctx: Context<UpdateTwap>) -> Result<()> {
        instructions::market::update_twap(ctx)
    }

    // ── resolution ───────────────────────────────────────────────────────
    pub fn resolve_feed_market(ctx: Context<ResolveFeed>) -> Result<()> {
        instructions::resolution::resolve_feed_market(ctx)
    }
    pub fn propose_outcome(ctx: Context<ProposeOutcome>, outcome: Outcome) -> Result<()> {
        instructions::resolution::propose_outcome(ctx, outcome)
    }
    pub fn dispute_outcome(ctx: Context<DisputeOutcome>) -> Result<()> {
        instructions::resolution::dispute_outcome(ctx)
    }
    pub fn arbitrate(ctx: Context<Arbitrate>, outcome: Outcome) -> Result<()> {
        instructions::resolution::arbitrate(ctx, outcome)
    }
    pub fn finalize_market(ctx: Context<Finalize>) -> Result<()> {
        instructions::resolution::finalize_market(ctx)
    }
    pub fn redeem(ctx: Context<Redeem>, yes_amount: u64, no_amount: u64) -> Result<()> {
        instructions::resolution::redeem(ctx, yes_amount, no_amount)
    }

    // ── vault ────────────────────────────────────────────────────────────
    pub fn vault_deposit(ctx: Context<VaultDepositCtx>, amount: u64) -> Result<()> {
        instructions::vault::vault_deposit(ctx, amount)
    }
    pub fn vault_request_withdraw(ctx: Context<VaultRequestWithdraw>) -> Result<()> {
        instructions::vault::vault_request_withdraw(ctx)
    }
    pub fn vault_withdraw(ctx: Context<VaultWithdrawCtx>, shares: u64) -> Result<()> {
        instructions::vault::vault_withdraw(ctx, shares)
    }

    // ── margin ───────────────────────────────────────────────────────────
    pub fn open_margin_account(ctx: Context<OpenMarginAccount>) -> Result<()> {
        instructions::margin::open_margin_account(ctx)
    }
    pub fn deposit(ctx: Context<MarginDepositCtx>, amount: u64) -> Result<()> {
        instructions::margin::deposit(ctx, amount)
    }
    pub fn withdraw<'info>(ctx: Context<'_, '_, 'info, 'info, MarginWithdraw<'info>>, amount: u64) -> Result<()> {
        instructions::margin::withdraw(ctx, amount)
    }
    pub fn pledge_tokens(ctx: Context<PledgeTokens>, side: Side, amount: u64) -> Result<()> {
        instructions::margin::pledge_tokens(ctx, side, amount)
    }
    pub fn unpledge_tokens<'info>(ctx: Context<'_, '_, 'info, 'info, PledgeTokens<'info>>, side: Side, amount: u64) -> Result<()> {
        instructions::margin::unpledge_tokens(ctx, side, amount)
    }
    pub fn pledge_parlay(ctx: Context<PledgeParlay>) -> Result<()> {
        instructions::margin::pledge_parlay(ctx)
    }
    pub fn unpledge_parlay<'info>(ctx: Context<'_, '_, 'info, 'info, PledgeParlay<'info>>) -> Result<()> {
        instructions::margin::unpledge_parlay(ctx)
    }

    // ── perps ────────────────────────────────────────────────────────────
    pub fn open_position<'info>(ctx: Context<'_, '_, 'info, 'info, OpenPosition<'info>>, side: Side, notional: u64) -> Result<()> {
        instructions::perps::open_position(ctx, side, notional)
    }
    pub fn modify_position<'info>(ctx: Context<'_, '_, 'info, 'info, ReducePosition<'info>>, shares: u64) -> Result<()> {
        instructions::perps::modify_position(ctx, shares)
    }
    pub fn close_position<'info>(ctx: Context<'_, '_, 'info, 'info, ReducePosition<'info>>) -> Result<()> {
        instructions::perps::close_position(ctx)
    }
    pub fn accrue_borrow(ctx: Context<AccrueBorrow>) -> Result<()> {
        instructions::perps::accrue_borrow(ctx)
    }
    pub fn deleverage<'info>(ctx: Context<'_, '_, 'info, 'info, KeeperClose<'info>>) -> Result<()> {
        instructions::perps::deleverage(ctx)
    }
    pub fn liquidate<'info>(ctx: Context<'_, '_, 'info, 'info, Liquidate<'info>>) -> Result<()> {
        instructions::perps::liquidate(ctx)
    }
    pub fn liquidate_pledge_tokens<'info>(ctx: Context<'_, '_, 'info, 'info, SeizeTokens<'info>>) -> Result<()> {
        instructions::perps::liquidate_pledge_tokens(ctx)
    }
    pub fn cover_shortfall(ctx: Context<CoverShortfall>) -> Result<()> {
        instructions::perps::cover_shortfall(ctx)
    }
    pub fn settle_position<'info>(ctx: Context<'_, '_, 'info, 'info, KeeperClose<'info>>) -> Result<()> {
        instructions::perps::settle_position(ctx)
    }

    // ── parlay ───────────────────────────────────────────────────────────
    pub fn place_parlay<'info>(ctx: Context<'_, '_, 'info, 'info, PlaceParlay<'info>>, nonce: u64, stake: u64, legs: Vec<LegInput>) -> Result<()> {
        instructions::parlay::place_parlay(ctx, nonce, stake, legs)
    }
    pub fn cash_out_parlay<'info>(ctx: Context<'_, '_, 'info, 'info, ParlayPayout<'info>>, min_out: u64) -> Result<()> {
        instructions::parlay::cash_out_parlay(ctx, min_out)
    }
    pub fn settle_parlay_leg(ctx: Context<SettleLeg>, leg_index: u8) -> Result<()> {
        instructions::parlay::settle_parlay_leg(ctx, leg_index)
    }
    pub fn claim_parlay(ctx: Context<ParlayPayout>) -> Result<()> {
        instructions::parlay::claim_parlay(ctx)
    }
    pub fn liquidate_pledge_parlay<'info>(ctx: Context<'_, '_, 'info, 'info, SeizeParlay<'info>>) -> Result<()> {
        instructions::parlay::liquidate_pledge_parlay(ctx)
    }
}
