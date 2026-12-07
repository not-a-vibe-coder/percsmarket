//! Cross-margin health from `remaining_accounts` (BACKEND.md §3, §7.3, §8).
//!
//! Order: open positions (slot order) → their markets → token-pledge markets
//! (pledge slot order) → pledged tickets → each ticket's leg markets.
//! Every key is checked against the margin account before it is trusted.

use anchor_lang::prelude::*;

use crate::errors::PercsmarketError;
use crate::math::decay::{im_frac, mm_frac};
use crate::math::fixed::{mul_div_floor, side_price, to_u64, PRICE_SCALE};
use crate::math::haircut::{apply, h_parlay, h_token};
use crate::math::margin::{account_health, borrow_fee, notional, pnl, AccountHealth, PositionHealth};
use crate::math::parlay::{cash_out_value, LegValue};
use crate::state::*;

/// What a health check learned about one position.
#[derive(Clone, Copy, Debug)]
pub struct PositionView {
    pub key: Pubkey,
    pub market: Pubkey,
    pub health: PositionHealth,
}

pub struct HealthReport {
    pub health: AccountHealth,
    pub positions: Vec<PositionView>,
    /// How many remaining accounts the check consumed; anything after is the caller's.
    pub consumed: usize,
}

fn load<T: AccountDeserialize>(info: &AccountInfo) -> Result<T> {
    require_keys_eq!(*info.owner, crate::ID, PercsmarketError::InvalidRemainingAccounts);
    let data = info.try_borrow_data()?;
    T::try_deserialize(&mut &data[..])
}

fn next<'a, 'info>(it: &mut std::slice::Iter<'a, AccountInfo<'info>>) -> Result<&'a AccountInfo<'info>> {
    it.next().ok_or_else(|| error!(PercsmarketError::InvalidRemainingAccounts))
}

/// Token pledge value after haircut.
pub fn token_pledge_value(market: &Market, side: Side, amount: u64, risk: &RiskParams, now: i64) -> Result<u64> {
    let p = side_price(side.is_yes(), market.health_price())?;
    let value = to_u64(mul_div_floor(amount as u128, p as u128, PRICE_SCALE as u128)?)?;
    if market.final_yes_price().is_some() {
        return Ok(value); // resolved: the redemption value is certain
    }
    let h = h_token(p, market.tau(now), &risk.haircut(), &risk.decay(market))?;
    Ok(apply(value, h)?)
}

/// (cash-out value, worst open-leg haircut) for a ticket given its leg markets.
pub fn ticket_value(ticket: &ParlayTicket, markets: &[Market], risk: &RiskParams, now: i64) -> Result<(u64, u64)> {
    let mut legs = [(0u64, LegValue::Void); ParlayTicket::MAX_LEGS];
    let mut worst = 0u64;
    for (i, leg) in ticket.legs().iter().enumerate() {
        let m = &markets[i];
        let value = match leg.state {
            LegState::Won => LegValue::Won,
            LegState::Lost => LegValue::Lost,
            LegState::Void => LegValue::Void,
            LegState::Open => {
                let p = side_price(leg.side.is_yes(), m.health_price())?;
                if m.final_yes_price().is_none() {
                    worst = worst.max(h_token(p, m.tau(now), &risk.haircut(), &risk.decay(m))?);
                }
                LegValue::Open(p)
            }
        };
        legs[i] = (leg.entry_price, value);
    }
    let v = cash_out_value(ticket.stake, &legs[..ticket.leg_count as usize], risk.parlay_edge_bps, risk.cashout_spread_bps, ticket.potential_payout)?;
    Ok((v, worst))
}

pub fn position_health(pos: &PerpPosition, market: &Market, risk: &RiskParams, now: i64) -> Result<PositionHealth> {
    let side_mark = side_price(pos.side.is_yes(), market.health_price())?;
    let n = notional(pos.shares, side_mark)?;
    let d = risk.decay(market);
    let tau = if market.final_yes_price().is_some() { -1 } else { market.tau(now) };
    Ok(PositionHealth {
        notional: n,
        pnl: pnl(pos.shares, side_mark, pos.entry_price)?,
        borrow_fee: borrow_fee(n, market.borrow_index, pos.borrow_index_snapshot)?,
        im_frac: im_frac(tau, &d)?,
        mm_frac: mm_frac(tau, &d)?,
    })
}

pub fn compute_health(margin_key: &Pubkey, margin: &MarginAccount, remaining: &[AccountInfo], risk: &RiskParams, now: i64) -> Result<HealthReport> {
    let mut it = remaining.iter();

    let slots: Vec<Pubkey> = margin.positions.iter().copied().filter(|k| *k != Pubkey::default()).collect();
    let mut positions = Vec::with_capacity(slots.len());
    for key in &slots {
        let info = next(&mut it)?;
        require_keys_eq!(info.key(), *key, PercsmarketError::InvalidRemainingAccounts);
        let pos: PerpPosition = load(info)?;
        require_keys_eq!(pos.margin, *margin_key, PercsmarketError::InvalidRemainingAccounts);
        positions.push(pos);
    }
    let mut views = Vec::with_capacity(slots.len());
    for (i, pos) in positions.iter().enumerate() {
        let info = next(&mut it)?;
        require_keys_eq!(info.key(), pos.market, PercsmarketError::InvalidRemainingAccounts);
        let market: Market = load(info)?;
        views.push(PositionView { key: slots[i], market: pos.market, health: position_health(pos, &market, risk, now)? });
    }

    let mut pledge_values = Vec::new();
    for pledge in margin.pledges.iter() {
        if let Pledge::Token { market, side, amount } = pledge {
            let info = next(&mut it)?;
            require_keys_eq!(info.key(), *market, PercsmarketError::InvalidRemainingAccounts);
            let m: Market = load(info)?;
            pledge_values.push(token_pledge_value(&m, *side, *amount, risk, now)?);
        }
    }

    let mut tickets = Vec::new();
    for pledge in margin.pledges.iter() {
        if let Pledge::Parlay { ticket } = pledge {
            let info = next(&mut it)?;
            require_keys_eq!(info.key(), *ticket, PercsmarketError::InvalidRemainingAccounts);
            let t: ParlayTicket = load(info)?;
            require!(t.pledged_to == Some(*margin_key), PercsmarketError::InvalidRemainingAccounts);
            tickets.push(t);
        }
    }
    for t in &tickets {
        let mut markets = Vec::with_capacity(t.leg_count as usize);
        for leg in t.legs() {
            let info = next(&mut it)?;
            require_keys_eq!(info.key(), leg.market, PercsmarketError::InvalidRemainingAccounts);
            markets.push(load::<Market>(info)?);
        }
        let (value, worst) = ticket_value(t, &markets, risk, now)?;
        pledge_values.push(apply(value, h_parlay(worst, &risk.haircut())?)?);
    }

    let healths: Vec<PositionHealth> = views.iter().map(|v| v.health).collect();
    let mut health = account_health(margin.usdc_balance, &pledge_values, &healths)?;
    health.equity -= margin.debt as i128;
    let consumed = remaining.len() - it.len();
    Ok(HealthReport { health, positions: views, consumed })
}

/// Fails unless equity ≥ IM_req; tracks when the account first went over-levered.
pub fn require_im(margin_key: &Pubkey, margin: &mut MarginAccount, remaining: &[AccountInfo], risk: &RiskParams, now: i64) -> Result<AccountHealth> {
    let r = compute_health(margin_key, margin, remaining, risk, now)?;
    require!(r.health.meets_im(), PercsmarketError::InsufficientMargin);
    margin.over_levered_since = 0;
    Ok(r.health)
}
