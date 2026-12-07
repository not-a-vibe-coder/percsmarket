//! Market launch and the complete-set AMM (BACKEND.md §4.2, §5, §6).

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::errors::PercsmarketError;
use crate::events;
use crate::market_seeds;
use crate::math::{amm, fixed::{mul_div_floor, to_u64, PRICE_SCALE}};
use crate::state::*;
use crate::utils::{self, now, require_not_paused};

pub const MARKET_USDC_SEED: &[u8] = b"market_usdc";

fn kind_label(kind: &MarketKind) -> String {
    match kind {
        MarketKind::Feed { .. } => "feed".into(),
        MarketKind::Creator => "creator".into(),
    }
}

/// Credit a trading fee to LPs.
fn credit_fee(market: &mut Market, fee: u64) -> Result<()> {
    if fee == 0 || market.lp_shares == 0 {
        return Ok(());
    }
    market.lp_fees = market.lp_fees.checked_add(fee).ok_or(PercsmarketError::MathOverflow)?;
    let add = mul_div_floor(fee as u128, FEE_SCALE, market.lp_shares as u128)?;
    market.acc_fee_per_share = market.acc_fee_per_share.checked_add(add).ok_or(PercsmarketError::MathOverflow)?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn create_market(
    ctx: Context<CreateMarket>,
    nonce: u64,
    question_uri: String,
    kind: MarketKind,
    expiry: i64,
    seed_liquidity: u64,
    correlation_tag: [u8; 32],
) -> Result<()> {
    let config = &ctx.accounts.config;
    require_not_paused(config)?;
    let risk = config.risk;
    let now = now()?;
    require!(question_uri.len() <= 128, PercsmarketError::QuestionTooLong);
    require!(seed_liquidity >= risk.min_seed_liquidity, PercsmarketError::SeedTooSmall);
    let earliest = now
        .checked_add(risk.tau_ramp)
        .and_then(|t| t.checked_add(risk.tau_cut))
        .and_then(|t| t.checked_add(risk.min_trading_window))
        .ok_or(PercsmarketError::MathOverflow)?;
    require!(expiry > earliest, PercsmarketError::ExpiryTooSoon);

    let pass = &mut ctx.accounts.human_pass;
    require!(pass.open_markets_count < risk.max_open_markets, PercsmarketError::TooManyOpenMarkets);
    pass.open_markets_count += 1;

    let creator = &ctx.accounts.creator;
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.creator_usdc.to_account_info(),
        ctx.accounts.market_usdc.to_account_info(),
        creator.to_account_info(),
        &[],
        risk.creator_bond.checked_add(seed_liquidity).ok_or(PercsmarketError::MathOverflow)?,
    )?;

    let market = &mut ctx.accounts.market;
    market.creator = creator.key();
    market.human_pass = pass.key();
    market.nonce = nonce;
    market.question_uri = question_uri.clone();
    market.kind = kind;
    market.expiry = expiry;
    market.tau_ramp = risk.tau_ramp;
    market.tau_cut = risk.tau_cut;
    market.yes_mint = ctx.accounts.yes_mint.key();
    market.no_mint = ctx.accounts.no_mint.key();
    market.usdc_vault = ctx.accounts.market_usdc.key();
    market.r_yes = seed_liquidity;
    market.r_no = seed_liquidity;
    market.amm_fee_bps = risk.amm_fee_bps;
    market.lp_shares = seed_liquidity;
    market.mark_price = PRICE_SCALE / 2;
    market.borrow_updated_at = now;
    market.status = MarketStatus::Trading;
    market.outcome = None;
    market.creator_bond = risk.creator_bond;
    market.correlation_tag = correlation_tag;
    market.bump = ctx.bumps.market;

    let twap = &mut ctx.accounts.twap;
    twap.market = market.key();
    twap.last_mark = market.mark_price;
    twap.last_spot = market.mark_price;
    twap.last_update = now;
    twap.bump = ctx.bumps.twap;

    let lp = &mut ctx.accounts.market_lp;
    lp.market = market.key();
    lp.owner = creator.key();
    lp.shares = seed_liquidity;
    lp.bump = ctx.bumps.market_lp;

    emit!(events::MarketCreated {
        market: market.key(),
        creator: creator.key(),
        question_uri,
        kind: kind_label(&kind),
        expiry,
        yes_mint: market.yes_mint,
        no_mint: market.no_mint,
        correlation_tag: if correlation_tag == [0; 32] { None } else { Some(correlation_tag) },
    });
    emit!(events::LiquidityAdded { market: market.key(), owner: creator.key(), amount: seed_liquidity, shares: seed_liquidity });
    Ok(())
}

pub fn buy(ctx: Context<Swap>, side: Side, usdc_in: u64, min_out: u64) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(usdc_in > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let market = &mut ctx.accounts.market;
    require!(market.is_trading(now), PercsmarketError::MarketNotTrading);
    utils::update_twap(market, &mut ctx.accounts.twap, &risk, now)?;

    let fill = amm::buy(&market.pool(), side.is_yes(), usdc_in, market.amm_fee_bps)?;
    require!(fill.out >= min_out && fill.out > 0, PercsmarketError::SlippageExceeded);
    market.r_yes = fill.pool.r_yes;
    market.r_no = fill.pool.r_no;
    credit_fee(market, fill.fee)?;

    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.trader_usdc.to_account_info(),
        ctx.accounts.market_usdc.to_account_info(),
        ctx.accounts.trader.to_account_info(),
        &[],
        usdc_in,
    )?;
    let m = &**market;
    utils::mint(
        &ctx.accounts.token_program,
        ctx.accounts.outcome_mint.to_account_info(),
        ctx.accounts.trader_outcome.to_account_info(),
        market.to_account_info(),
        &[market_seeds!(m)],
        fill.out,
    )?;
    utils::record_spot(market, &mut ctx.accounts.twap)?;
    let price = to_u64(mul_div_floor((usdc_in - fill.fee) as u128, PRICE_SCALE as u128, fill.out as u128)?)?;
    emit!(events::Trade { market: market.key(), trader: ctx.accounts.trader.key(), side, direction: "buy".into(), amount: usdc_in, price, mark_price: market.mark_price });
    Ok(())
}

pub fn sell(ctx: Context<Swap>, side: Side, shares: u64, min_out: u64) -> Result<()> {
    require!(shares > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let market = &mut ctx.accounts.market;
    require!(market.is_trading(now), PercsmarketError::MarketNotTrading);
    utils::update_twap(market, &mut ctx.accounts.twap, &risk, now)?;

    let fill = amm::sell(&market.pool(), side.is_yes(), shares, market.amm_fee_bps)?;
    require!(fill.out >= min_out && fill.out > 0, PercsmarketError::SlippageExceeded);
    market.r_yes = fill.pool.r_yes;
    market.r_no = fill.pool.r_no;
    credit_fee(market, fill.fee)?;

    utils::burn(
        &ctx.accounts.token_program,
        ctx.accounts.outcome_mint.to_account_info(),
        ctx.accounts.trader_outcome.to_account_info(),
        ctx.accounts.trader.to_account_info(),
        &[],
        shares,
    )?;
    let m = &**market;
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.market_usdc.to_account_info(),
        ctx.accounts.trader_usdc.to_account_info(),
        market.to_account_info(),
        &[market_seeds!(m)],
        fill.out,
    )?;
    utils::record_spot(market, &mut ctx.accounts.twap)?;
    let price = to_u64(mul_div_floor((fill.out + fill.fee) as u128, PRICE_SCALE as u128, shares as u128)?)?;
    emit!(events::Trade { market: market.key(), trader: ctx.accounts.trader.key(), side, direction: "sell".into(), amount: shares, price, mark_price: market.mark_price });
    Ok(())
}

/// 1 USDC → 1 YES + 1 NO.
pub fn mint_set(ctx: Context<CompleteSet>, amount: u64) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let market = &ctx.accounts.market;
    require!(market.final_yes_price().is_none(), PercsmarketError::MarketNotTrading);
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.owner_usdc.to_account_info(),
        ctx.accounts.market_usdc.to_account_info(),
        ctx.accounts.owner.to_account_info(),
        &[],
        amount,
    )?;
    let seeds: &[&[u8]] = market_seeds!(market);
    for (mint, to) in [(&ctx.accounts.yes_mint, &ctx.accounts.owner_yes), (&ctx.accounts.no_mint, &ctx.accounts.owner_no)] {
        utils::mint(&ctx.accounts.token_program, mint.to_account_info(), to.to_account_info(), market.to_account_info(), &[seeds], amount)?;
    }
    Ok(())
}

/// 1 YES + 1 NO → 1 USDC (any time before resolution; afterwards use `redeem`).
pub fn redeem_set(ctx: Context<CompleteSet>, amount: u64) -> Result<()> {
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let market = &ctx.accounts.market;
    require!(market.final_yes_price().is_none(), PercsmarketError::MarketNotTrading);
    for (mint, from) in [(&ctx.accounts.yes_mint, &ctx.accounts.owner_yes), (&ctx.accounts.no_mint, &ctx.accounts.owner_no)] {
        utils::burn(&ctx.accounts.token_program, mint.to_account_info(), from.to_account_info(), ctx.accounts.owner.to_account_info(), &[], amount)?;
    }
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.market_usdc.to_account_info(),
        ctx.accounts.owner_usdc.to_account_info(),
        market.to_account_info(),
        &[market_seeds!(market)],
        amount,
    )
}

pub fn add_liquidity(ctx: Context<Liquidity>, amount: u64) -> Result<()> {
    require_not_paused(&ctx.accounts.config)?;
    require!(amount > 0, PercsmarketError::ZeroAmount);
    let now = now()?;
    let market = &mut ctx.accounts.market;
    require!(market.is_trading(now), PercsmarketError::MarketNotTrading);
    let (pool, minted, back_yes, back_no) = amm::add_liquidity(&market.pool(), market.lp_shares, amount)?;
    require!(minted > 0, PercsmarketError::ZeroAmount);

    let lp = &mut ctx.accounts.market_lp;
    let pending = lp.pending(market.acc_fee_per_share);
    if lp.owner == Pubkey::default() {
        lp.market = market.key();
        lp.owner = ctx.accounts.owner.key();
        lp.bump = ctx.bumps.market_lp;
    }
    lp.shares = lp.shares.checked_add(minted).ok_or(PercsmarketError::MathOverflow)?;
    lp.reset_debt(market.acc_fee_per_share);
    market.r_yes = pool.r_yes;
    market.r_no = pool.r_no;
    market.lp_shares = market.lp_shares.checked_add(minted).ok_or(PercsmarketError::MathOverflow)?;
    market.lp_fees = market.lp_fees.saturating_sub(pending);

    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.owner_usdc.to_account_info(),
        ctx.accounts.market_usdc.to_account_info(),
        ctx.accounts.owner.to_account_info(),
        &[],
        amount,
    )?;
    let m = &**market;
    let seeds: &[&[u8]] = market_seeds!(m);
    utils::mint(&ctx.accounts.token_program, ctx.accounts.yes_mint.to_account_info(), ctx.accounts.owner_yes.to_account_info(), market.to_account_info(), &[seeds], back_yes)?;
    utils::mint(&ctx.accounts.token_program, ctx.accounts.no_mint.to_account_info(), ctx.accounts.owner_no.to_account_info(), market.to_account_info(), &[seeds], back_no)?;
    utils::transfer(&ctx.accounts.token_program, ctx.accounts.market_usdc.to_account_info(), ctx.accounts.owner_usdc.to_account_info(), market.to_account_info(), &[seeds], pending)?;
    emit!(events::LiquidityAdded { market: market.key(), owner: ctx.accounts.owner.key(), amount, shares: minted });
    Ok(())
}

/// Withdraw pro-rata reserves (as YES/NO tokens) plus accrued fees.
/// The creator's seed stays locked until the market resolves.
pub fn remove_liquidity(ctx: Context<Liquidity>, shares: u64) -> Result<()> {
    require!(shares > 0, PercsmarketError::ZeroAmount);
    let market = &mut ctx.accounts.market;
    let lp = &mut ctx.accounts.market_lp;
    require_keys_eq!(lp.owner, ctx.accounts.owner.key(), PercsmarketError::Unauthorized);
    require!(shares <= lp.shares, PercsmarketError::InsufficientLiquidity);
    if market.final_yes_price().is_none() {
        require!(lp.owner != market.creator, PercsmarketError::MarketNotResolved);
        require!(shares < market.lp_shares, PercsmarketError::InsufficientLiquidity);
    }
    let pending = lp.pending(market.acc_fee_per_share);
    let (pool, yes_out, no_out) = amm::remove_liquidity(&market.pool(), market.lp_shares, shares)?;
    lp.shares -= shares;
    lp.reset_debt(market.acc_fee_per_share);
    market.r_yes = pool.r_yes;
    market.r_no = pool.r_no;
    market.lp_shares -= shares;
    market.lp_fees = market.lp_fees.saturating_sub(pending);

    let m = &**market;
    let seeds: &[&[u8]] = market_seeds!(m);
    utils::mint(&ctx.accounts.token_program, ctx.accounts.yes_mint.to_account_info(), ctx.accounts.owner_yes.to_account_info(), market.to_account_info(), &[seeds], yes_out)?;
    utils::mint(&ctx.accounts.token_program, ctx.accounts.no_mint.to_account_info(), ctx.accounts.owner_no.to_account_info(), market.to_account_info(), &[seeds], no_out)?;
    utils::transfer(&ctx.accounts.token_program, ctx.accounts.market_usdc.to_account_info(), ctx.accounts.owner_usdc.to_account_info(), market.to_account_info(), &[seeds], pending)?;
    emit!(events::LiquidityRemoved { market: market.key(), owner: ctx.accounts.owner.key(), shares, yes_out, no_out, fees: pending });
    Ok(())
}

/// Permissionless crank (keeper: every twap_window / 4).
pub fn update_twap(ctx: Context<UpdateTwap>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let market = &mut ctx.accounts.market;
    require!(market.status == MarketStatus::Trading, PercsmarketError::MarketNotTrading);
    utils::update_twap(market, &mut ctx.accounts.twap, &risk, now)?;
    emit!(events::TwapUpdated { market: market.key(), spot_price: ctx.accounts.twap.last_spot, mark_price: market.mark_price });
    Ok(())
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [HumanPass::SEED, human_pass.nullifier_hash.as_ref()], bump = human_pass.bump,
        constraint = human_pass.wallet == creator.key() @ PercsmarketError::NotHuman)]
    pub human_pass: Box<Account<'info, HumanPass>>,
    #[account(init, payer = creator, space = Market::SPACE, seeds = [Market::SEED, creator.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(init, payer = creator, space = MarketTwap::SPACE, seeds = [MarketTwap::SEED, market.key().as_ref()], bump)]
    pub twap: Box<Account<'info, MarketTwap>>,
    #[account(init, payer = creator, space = MarketLp::SPACE, seeds = [MarketLp::SEED, market.key().as_ref(), creator.key().as_ref()], bump)]
    pub market_lp: Box<Account<'info, MarketLp>>,
    #[account(init, payer = creator, seeds = [b"yes", market.key().as_ref()], bump, mint::decimals = 6, mint::authority = market)]
    pub yes_mint: Box<Account<'info, Mint>>,
    #[account(init, payer = creator, seeds = [b"no", market.key().as_ref()], bump, mint::decimals = 6, mint::authority = market)]
    pub no_mint: Box<Account<'info, Mint>>,
    #[account(init, payer = creator, seeds = [MARKET_USDC_SEED, market.key().as_ref()], bump, token::mint = usdc_mint, token::authority = market)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = creator)]
    pub creator_usdc: Box<Account<'info, TokenAccount>>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(side: Side)]
pub struct Swap<'info> {
    #[account(mut)]
    pub trader: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [MarketTwap::SEED, market.key().as_ref()], bump = twap.bump)]
    pub twap: Box<Account<'info, MarketTwap>>,
    #[account(mut, address = market.mint_for(side))]
    pub outcome_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = market.usdc_vault)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = trader)]
    pub trader_usdc: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = trader, associated_token::mint = outcome_mint, associated_token::authority = trader)]
    pub trader_outcome: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CompleteSet<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(has_one = yes_mint, has_one = no_mint)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut)]
    pub yes_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub no_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = market.usdc_vault)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = owner, associated_token::mint = yes_mint, associated_token::authority = owner)]
    pub owner_yes: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = owner, associated_token::mint = no_mint, associated_token::authority = owner)]
    pub owner_no: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Liquidity<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, has_one = yes_mint, has_one = no_mint)]
    pub market: Box<Account<'info, Market>>,
    #[account(init_if_needed, payer = owner, space = MarketLp::SPACE, seeds = [MarketLp::SEED, market.key().as_ref(), owner.key().as_ref()], bump)]
    pub market_lp: Box<Account<'info, MarketLp>>,
    #[account(mut)]
    pub yes_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub no_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = market.usdc_vault)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = owner, associated_token::mint = yes_mint, associated_token::authority = owner)]
    pub owner_yes: Box<Account<'info, TokenAccount>>,
    #[account(init_if_needed, payer = owner, associated_token::mint = no_mint, associated_token::authority = owner)]
    pub owner_no: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateTwap<'info> {
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [MarketTwap::SEED, market.key().as_ref()], bump = twap.bump)]
    pub twap: Box<Account<'info, MarketTwap>>,
}
