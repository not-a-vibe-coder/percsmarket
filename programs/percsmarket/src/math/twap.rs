//! Mark price from a cumulative-price TWAP (BACKEND.md §6).

use super::fixed::*;

/// cumulative += p_spot · Δt (p_spot is the price that held over Δt).
pub fn accumulate(cumulative: u128, p_spot: u64, dt: i64) -> MathResult<u128> {
    if dt < 0 {
        return Err(overflow());
    }
    cumulative.checked_add((p_spot as u128).checked_mul(dt as u128).ok_or_else(overflow)?).ok_or_else(overflow)
}

/// (cum_now − cum_then) / (ts_now − ts_then); None when no time has passed.
pub fn twap(cum_then: u128, ts_then: i64, cum_now: u128, ts_now: i64) -> MathResult<Option<u64>> {
    if ts_now <= ts_then {
        return Ok(None);
    }
    let d = cum_now.checked_sub(cum_then).ok_or_else(overflow)?;
    Ok(Some(to_u64(d / (ts_now - ts_then) as u128)?))
}

/// mark = clamp(twap, last·(1 − max_dev), last·(1 + max_dev)), within [0, 1].
pub fn clamp_mark(twap: u64, last_mark: u64, max_dev_bps: u16) -> MathResult<u64> {
    let band = to_u64(mul_div_floor(last_mark as u128, max_dev_bps as u128, BPS as u128)?)?;
    let lo = last_mark.saturating_sub(band);
    let hi = last_mark.checked_add(band).ok_or_else(overflow)?.min(PRICE_SCALE);
    Ok(twap.clamp(lo, hi))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_update_moves_mark_at_most_max_dev() {
        let last = 500_000;
        // a whale pins spot to 99% for the whole window
        let m = clamp_mark(990_000, last, 200).unwrap();
        assert_eq!(m, 510_000);
        let m = clamp_mark(10_000, last, 200).unwrap();
        assert_eq!(m, 490_000);
    }

    #[test]
    fn twap_averages() {
        let c0 = 0u128;
        let c1 = accumulate(c0, 400_000, 100).unwrap();
        let c2 = accumulate(c1, 600_000, 300).unwrap();
        assert_eq!(twap(c0, 0, c2, 400).unwrap(), Some(550_000));
        assert_eq!(twap(c2, 400, c2, 400).unwrap(), None);
    }
}
