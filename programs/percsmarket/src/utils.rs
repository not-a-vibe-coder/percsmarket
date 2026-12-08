//! Shared plumbing: signed token transfers and the TWAP / borrow cranks.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, MintTo, Token, Transfer};

use crate::errors::PercsmarketError;
use crate::math::{amm, margin as mmath, twap as tmath};
use crate::state::*;

pub fn now() -> Result<i64> {
    Ok(Clock::get()?.unix_timestamp)
}

pub fn transfer<'info>(
    program: &Program<'info, Token>,
    from: AccountInfo<'info>,
    to: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let accounts = Transfer { from, to, authority };
    token::transfer(CpiContext::new_with_signer(program.to_account_info(), accounts, signer), amount)
}

pub fn mint<'info>(
    program: &Program<'info, Token>,
    mint: AccountInfo<'info>,
    to: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let accounts = MintTo { mint, to, authority };
    token::mint_to(CpiContext::new_with_signer(program.to_account_info(), accounts, signer), amount)
}

pub fn burn<'info>(
    program: &Program<'info, Token>,
    mint: AccountInfo<'info>,
    from: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    signer: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let accounts = Burn { mint, from, authority };
    token::burn(CpiContext::new_with_signer(program.to_account_info(), accounts, signer), amount)
}

/// Signer seeds for a market PDA.
#[macro_export]
macro_rules! market_seeds {
    ($m:expr) => {
        &[crate::state::Market::SEED, $m.creator.as_ref(), &$m.nonce.to_le_bytes(), &[$m.bump]]
    };
}

/// Append the price that held since the last point, then recompute the mark (§6).
/// Call *before* a trade mutates the reserves so the trade itself can't move the TWAP.
pub fn update_twap(market: &mut Market, twap: &mut MarketTwap, risk: &RiskParams, now: i64) -> Result<bool> {
    let dt = now.checked_sub(twap.last_update).ok_or(PercsmarketError::MathOverflow)?;
    if dt <= 0 {
        return Ok(false);
    }
    // Base point: the newest stored point at or before the window start, else the
    // oldest one we have, else the pre-update state (the market's first update).
    let cutoff = now - risk.twap_window;
    let cursor = twap.cursor as usize;
    let mut then = TwapPoint { ts: twap.last_update, cumulative_price: twap.cumulative };
    for i in 1..=twap.len as usize {
        let p = twap.points[(cursor + TWAP_POINTS - i) % TWAP_POINTS];
        then = p;
        if p.ts <= cutoff {
            break;
        }
    }

    twap.cumulative = tmath::accumulate(twap.cumulative, twap.last_spot, dt)?;
    twap.points[cursor] = TwapPoint { ts: now, cumulative_price: twap.cumulative };
    twap.cursor = ((cursor + 1) % TWAP_POINTS) as u8;
    twap.len = (twap.len as usize + 1).min(TWAP_POINTS) as u8;
    twap.last_update = now;
    if let Some(avg) = tmath::twap(then.cumulative_price, then.ts, twap.cumulative, now)? {
        let mark = tmath::clamp_mark(avg, twap.last_mark, risk.max_dev_bps)?;
        twap.last_mark = mark;
        market.mark_price = mark;
    }
    twap.last_spot = amm::price_yes(&market.pool())?;
    Ok(true)
}

/// Record the new spot after a trade (the TWAP picks it up from the next update).
pub fn record_spot(market: &Market, twap: &mut MarketTwap) -> Result<()> {
    twap.last_spot = amm::price_yes(&market.pool())?;
    Ok(())
}

/// borrow_index += rate · Δt · (1 + skew) (§7.2).
pub fn accrue_borrow(market: &mut Market, risk: &RiskParams, now: i64) -> Result<()> {
    let dt = now.saturating_sub(market.borrow_updated_at);
    if dt <= 0 {
        return Ok(());
    }
    let d = mmath::borrow_index_delta(risk.borrow_rate_bps, dt, market.oi_yes, market.oi_no)?;
    market.borrow_index = market.borrow_index.checked_add(d).ok_or(PercsmarketError::MathOverflow)?;
    market.borrow_updated_at = now;
    Ok(())
}

pub fn require_not_paused(config: &Config) -> Result<()> {
    require!(!config.paused, PercsmarketError::Paused);
    Ok(())
}
