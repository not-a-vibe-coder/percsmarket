//! Resolution (BACKEND.md §11).

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{hash::hash, pubkey};
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::errors::PercsmarketError;
use crate::events;
use crate::instructions::admin::INSURANCE_USDC_SEED;
use crate::market_seeds;
use crate::math::fixed::{mul_div_floor, to_u64, BPS};
use crate::state::*;
use crate::utils::{self, now};

/// Pyth Solana Receiver program (owner of PriceUpdateV2 accounts).
pub const PYTH_RECEIVER: Pubkey = pubkey!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

pub struct PythPrice {
    pub feed_id: [u8; 32],
    pub price: i64,
    pub conf: u64,
    pub expo: i32,
    pub publish_time: i64,
}

/// Decode a `PriceUpdateV2` account. Only fully verified updates are accepted.
/// Layout: disc(8) write_authority(32) verification_level(1|2) feed_id(32)
/// price(i64) conf(u64) exponent(i32) publish_time(i64) ...
pub fn parse_price_update(info: &AccountInfo) -> Result<PythPrice> {
    require_keys_eq!(*info.owner, PYTH_RECEIVER, PercsmarketError::WrongFeed);
    let data = info.try_borrow_data()?;
    let disc = &hash(b"account:PriceUpdateV2").to_bytes()[..8];
    require!(data.len() >= 8 + 32 + 1 && &data[..8] == disc, PercsmarketError::WrongFeed);
    let mut o = 8 + 32;
    match data[o] {
        1 => o += 1, // Full
        _ => return err!(PercsmarketError::OracleConfidence), // Partial: not enough guardian signatures
    }
    require!(data.len() >= o + 32 + 8 + 8 + 4 + 8, PercsmarketError::WrongFeed);
    let rd = |a: usize, b: usize| -> [u8; 8] { let mut x = [0u8; 8]; x[..b - a].copy_from_slice(&data[a..b]); x };
    let feed_id: [u8; 32] = data[o..o + 32].try_into().map_err(|_| error!(PercsmarketError::WrongFeed))?;
    o += 32;
    let price = i64::from_le_bytes(rd(o, o + 8));
    let conf = u64::from_le_bytes(rd(o + 8, o + 16));
    let expo = i32::from_le_bytes(data[o + 16..o + 20].try_into().map_err(|_| error!(PercsmarketError::WrongFeed))?);
    let publish_time = i64::from_le_bytes(rd(o + 20, o + 28));
    Ok(PythPrice { feed_id, price, conf, expo, publish_time })
}

pub fn compare(cmp: Cmp, price: i64, strike: i64) -> bool {
    match cmp {
        Cmp::Gt => price > strike,
        Cmp::Gte => price >= strike,
        Cmp::Lt => price < strike,
        Cmp::Lte => price <= strike,
    }
}

fn close_out(market: &mut Account<Market>, pass: &mut HumanPass, outcome: Outcome, now: i64) {
    market.status = MarketStatus::Resolved;
    market.outcome = Some(outcome);
    market.resolved_at = now;
    pass.open_markets_count = pass.open_markets_count.saturating_sub(1);
    emit!(events::MarketResolved { market: market.key(), outcome });
}

/// Pay `amount` out of the market's USDC account (bonds live there too).
fn pay<'info>(r: &Resolve<'info>, to: AccountInfo<'info>, amount: u64) -> Result<()> {
    let m = &**r.market;
    utils::transfer(&r.token_program, r.market_usdc.to_account_info(), to, r.market.to_account_info(), &[market_seeds!(m)], amount)
}

pub fn resolve_feed_market(ctx: Context<ResolveFeed>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let r = &mut ctx.accounts.resolve;
    require!(r.market.status == MarketStatus::Trading, PercsmarketError::InvalidMarketStatus);
    require!(now >= r.market.expiry, PercsmarketError::WindowOpen);
    let MarketKind::Feed { feed_id, strike, expo, cmp } = r.market.kind else {
        return err!(PercsmarketError::NotFeedMarket);
    };
    let p = parse_price_update(&ctx.accounts.price_update)?;
    require!(p.feed_id == feed_id && p.expo == expo, PercsmarketError::WrongFeed);
    require!(p.publish_time >= r.market.expiry && p.publish_time <= r.market.expiry + risk.max_publish_lag, PercsmarketError::StaleOracle);
    // conf / |price| ≤ max_conf_bps
    require!((p.conf as u128) * (BPS as u128) <= (p.price.unsigned_abs() as u128) * (risk.max_conf_bps as u128), PercsmarketError::OracleConfidence);

    let outcome = if compare(cmp, p.price, strike) { Outcome::Yes } else { Outcome::No };
    let bond = r.market.creator_bond;
    r.market.creator_bond = 0;
    pay(r, r.creator_usdc.to_account_info(), bond)?;
    close_out(&mut r.market, &mut r.human_pass, outcome, now);
    Ok(())
}

pub fn propose_outcome(ctx: Context<ProposeOutcome>, outcome: Outcome) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let m = &mut ctx.accounts.market;
    require!(m.kind == MarketKind::Creator, PercsmarketError::NotCreatorMarket);
    require!(m.status == MarketStatus::Trading, PercsmarketError::InvalidMarketStatus);
    require!(now >= m.expiry, PercsmarketError::WindowOpen);
    require!(now <= m.expiry + risk.propose_window, PercsmarketError::WindowClosed);
    m.status = MarketStatus::Proposed;
    m.outcome = Some(outcome);
    m.proposed_at = now;
    emit!(events::OutcomeProposed { market: m.key(), creator: m.creator, outcome });
    Ok(())
}

pub fn dispute_outcome(ctx: Context<DisputeOutcome>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let m = &mut ctx.accounts.market;
    require!(m.status == MarketStatus::Proposed, PercsmarketError::InvalidMarketStatus);
    require!(now <= m.proposed_at + risk.dispute_window, PercsmarketError::WindowClosed);
    utils::transfer(
        &ctx.accounts.token_program,
        ctx.accounts.disputer_usdc.to_account_info(),
        ctx.accounts.market_usdc.to_account_info(),
        ctx.accounts.disputer.to_account_info(),
        &[],
        risk.dispute_bond,
    )?;
    m.status = MarketStatus::Disputed;
    m.disputer = ctx.accounts.disputer.key();
    m.dispute_bond = risk.dispute_bond;
    emit!(events::OutcomeDisputed { market: m.key(), disputer: m.disputer });
    Ok(())
}

/// Arbiter rules. The loser's bond goes to the winner minus the insurance cut.
pub fn arbitrate(ctx: Context<Arbitrate>, outcome: Outcome) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let r = &mut ctx.accounts.resolve;
    require!(r.market.status == MarketStatus::Disputed, PercsmarketError::InvalidMarketStatus);
    require_keys_eq!(ctx.accounts.disputer_usdc.owner, r.market.disputer, PercsmarketError::Unauthorized);
    let creator_right = r.market.outcome == Some(outcome);
    let (cb, db) = (r.market.creator_bond, r.market.dispute_bond);
    r.market.creator_bond = 0;
    r.market.dispute_bond = 0;
    let (winner, own, forfeited) = if creator_right {
        (r.creator_usdc.to_account_info(), cb, db)
    } else {
        (ctx.accounts.disputer_usdc.to_account_info(), db, cb)
    };
    let cut = to_u64(mul_div_floor(forfeited as u128, risk.insurance_cut_bps as u128, BPS as u128)?)?;
    pay(r, winner, own + forfeited - cut)?;
    pay(r, r.insurance_usdc.to_account_info(), cut)?;
    close_out(&mut r.market, &mut r.human_pass, outcome, now);
    Ok(())
}

/// Undisputed proposal past the dispute window → Resolved (bond returned).
/// Creator never proposed within the window → Invalid (bond slashed to insurance).
pub fn finalize_market(ctx: Context<Finalize>) -> Result<()> {
    let now = now()?;
    let risk = ctx.accounts.config.risk;
    let r = &mut ctx.accounts.resolve;
    let bond = r.market.creator_bond;
    r.market.creator_bond = 0;
    match r.market.status {
        MarketStatus::Proposed => {
            require!(now > r.market.proposed_at + risk.dispute_window, PercsmarketError::WindowOpen);
            let outcome = r.market.outcome.ok_or(PercsmarketError::InvalidMarketStatus)?;
            pay(r, r.creator_usdc.to_account_info(), bond)?;
            close_out(&mut r.market, &mut r.human_pass, outcome, now);
        }
        MarketStatus::Trading => {
            require!(now > r.market.expiry + risk.propose_window, PercsmarketError::WindowOpen);
            match r.market.kind {
                // the creator never proposed: bond slashed to insurance
                MarketKind::Creator => pay(r, r.insurance_usdc.to_account_info(), bond)?,
                // no valid oracle update landed in time (outage, wide confidence):
                // not the creator's fault, so the bond is returned
                MarketKind::Feed { .. } => pay(r, r.creator_usdc.to_account_info(), bond)?,
            }
            close_out(&mut r.market, &mut r.human_pass, Outcome::Invalid, now);
        }
        _ => return err!(PercsmarketError::InvalidMarketStatus),
    }
    Ok(())
}

/// Burn outcome tokens after resolution: winners 1 USDC, losers 0, Invalid ½ each.
pub fn redeem(ctx: Context<Redeem>, yes_amount: u64, no_amount: u64) -> Result<()> {
    let market = &ctx.accounts.market;
    let p_yes = market.final_yes_price().ok_or(PercsmarketError::MarketNotResolved)?;
    let tp = &ctx.accounts.token_program;
    let owner = ctx.accounts.owner.to_account_info();
    utils::burn(tp, ctx.accounts.yes_mint.to_account_info(), ctx.accounts.owner_yes.to_account_info(), owner.clone(), &[], yes_amount)?;
    utils::burn(tp, ctx.accounts.no_mint.to_account_info(), ctx.accounts.owner_no.to_account_info(), owner, &[], no_amount)?;
    let scale = crate::math::fixed::PRICE_SCALE as u128;
    let value = (yes_amount as u128) * (p_yes as u128) + (no_amount as u128) * (scale - p_yes as u128);
    let out = to_u64(value / scale)?;
    utils::transfer(tp, ctx.accounts.market_usdc.to_account_info(), ctx.accounts.owner_usdc.to_account_info(), market.to_account_info(), &[market_seeds!(market)], out)?;
    emit!(events::Redeemed { market: market.key(), owner: ctx.accounts.owner.key(), yes_burned: yes_amount, no_burned: no_amount, usdc_out: out });
    Ok(())
}

/// Accounts every resolution path touches.
#[derive(Accounts)]
pub struct Resolve<'info> {
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, address = market.human_pass)]
    pub human_pass: Box<Account<'info, HumanPass>>,
    #[account(mut, address = market.usdc_vault)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::authority = market.creator, token::mint = market_usdc.mint)]
    pub creator_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [INSURANCE_USDC_SEED], bump)]
    pub insurance_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ResolveFeed<'info> {
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    pub resolve: Resolve<'info>,
    /// CHECK: owner, discriminator and verification level are checked in `parse_price_update`.
    pub price_update: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ProposeOutcome<'info> {
    pub creator: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, has_one = creator @ PercsmarketError::Unauthorized)]
    pub market: Box<Account<'info, Market>>,
}

#[derive(Accounts)]
pub struct DisputeOutcome<'info> {
    pub disputer: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, address = market.usdc_vault)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = disputer)]
    pub disputer_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Arbitrate<'info> {
    pub arbiter: Signer<'info>,
    #[account(seeds = [Config::SEED], bump = config.bump, has_one = arbiter @ PercsmarketError::Unauthorized)]
    pub config: Box<Account<'info, Config>>,
    pub resolve: Resolve<'info>,
    #[account(mut, token::mint = config.usdc_mint)]
    pub disputer_usdc: Box<Account<'info, TokenAccount>>,
}

#[derive(Accounts)]
pub struct Finalize<'info> {
    #[account(seeds = [Config::SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    pub resolve: Resolve<'info>,
}

#[derive(Accounts)]
pub struct Redeem<'info> {
    pub owner: Signer<'info>,
    #[account(has_one = yes_mint, has_one = no_mint)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut)]
    pub yes_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub no_mint: Box<Account<'info, Mint>>,
    #[account(mut, address = market.usdc_vault)]
    pub market_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = market_usdc.mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = yes_mint, token::authority = owner)]
    pub owner_yes: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = no_mint, token::authority = owner)]
    pub owner_no: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comparisons() {
        assert!(compare(Cmp::Gt, 301, 300) && !compare(Cmp::Gt, 300, 300));
        assert!(compare(Cmp::Gte, 300, 300));
        assert!(compare(Cmp::Lt, 299, 300) && !compare(Cmp::Lt, 300, 300));
        assert!(compare(Cmp::Lte, 300, 300));
    }
}
