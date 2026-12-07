//! Parlay pricing (BACKEND.md §10). Mirrors packages/sdk/src/math/parlay.ts.
//! Each multiply/divide step floors, so payouts round in the vault's favor.

use super::fixed::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LegValue {
    /// Won → cur = 1.
    Won,
    /// Lost → ticket is worth 0.
    Lost,
    /// Void → leg drops out.
    Void,
    /// Open → cur = side_price(mark).
    Open(u64),
}

/// entry_i = side_price(mark_i) + open_spread.
pub fn leg_entry(yes: bool, mark: u64, open_spread_bps: u16) -> MathResult<u64> {
    side_price(yes, mark)?.checked_add(bps_to_scale(open_spread_bps as u64)?).ok_or_else(overflow)
}

/// stake · (1 − edge) / Π entry_i, capped at max_payout.
pub fn potential_payout(stake: u64, entries: &[u64], edge_bps: u16, max_payout: u64) -> MathResult<u64> {
    let mut v = mul_div_floor(stake as u128, (BPS - edge_bps as u64) as u128, BPS as u128)?;
    for &e in entries {
        if e == 0 {
            return Err(overflow());
        }
        v = mul_div_floor(v, PRICE_SCALE as u128, e as u128)?;
    }
    Ok(to_u64(v.min(max_payout as u128))?)
}

/// stake · (1 − edge) · Π(cur_i / entry_i) · (1 − cashout_spread), never above the payout.
pub fn cash_out_value(
    stake: u64,
    legs: &[(u64, LegValue)],
    edge_bps: u16,
    spread_bps: u16,
    max_payout: u64,
) -> MathResult<u64> {
    let mut v = mul_div_floor(stake as u128, (BPS - edge_bps as u64) as u128, BPS as u128)?;
    let mut live = [0u64; 8];
    let mut n = 0;
    for &(entry, value) in legs {
        if entry == 0 {
            return Err(overflow());
        }
        let cur = match value {
            LegValue::Void => continue,
            LegValue::Lost => return Ok(0),
            LegValue::Won => PRICE_SCALE,
            LegValue::Open(p) => p,
        };
        v = mul_div_floor(v, cur as u128, entry as u128)?;
        if n < live.len() {
            live[n] = entry;
            n += 1;
        }
    }
    v = mul_div_floor(v, (BPS - spread_bps as u64) as u128, BPS as u128)?;
    let cap = potential_payout(stake, &live[..n], edge_bps, max_payout)?;
    Ok(to_u64(v)?.min(cap))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_coinflips_pay_about_4x_minus_edge() {
        let p = potential_payout(100_000_000, &[500_000, 500_000], 500, u64::MAX).unwrap();
        assert_eq!(p, 380_000_000);
    }

    #[test]
    fn cash_out_never_exceeds_payout() {
        let mut s = 7u64;
        let mut r = || { s = s.wrapping_mul(6364136223846793005).wrapping_add(1); s >> 20 };
        for _ in 0..10_000 {
            let n = 2 + (r() % 4) as usize;
            let mut legs = vec![];
            let mut entries = vec![];
            for _ in 0..n {
                let e = 50_000 + r() % 900_000;
                let v = match r() % 6 { 0 => LegValue::Won, 1 => LegValue::Void, _ => LegValue::Open(r() % 1_000_001) };
                legs.push((e, v));
                if v != LegValue::Void { entries.push(e) }
            }
            let stake = 1 + r() % 1_000_000_000;
            let cap = potential_payout(stake, &entries, 500, 5_000_000_000).unwrap();
            let c = cash_out_value(stake, &legs, 500, 200, 5_000_000_000).unwrap();
            assert!(c <= cap);
        }
    }

    #[test]
    fn lost_leg_zeroes_value() {
        let legs = [(500_000, LegValue::Won), (500_000, LegValue::Lost)];
        assert_eq!(cash_out_value(100, &legs, 500, 200, u64::MAX).unwrap(), 0);
    }
}
