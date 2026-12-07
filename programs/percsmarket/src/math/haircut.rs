//! Cross-collateral haircuts (BACKEND.md §8). Mirrors packages/sdk/src/math/haircut.ts.
//! Haircuts are PRICE_SCALE units in [0, PRICE_SCALE], rounded up.

use super::decay::{decay_progress, DecayParams};
use super::fixed::*;

#[derive(Clone, Copy, Debug)]
pub struct HaircutParams {
    pub h_base_bps: u16,
    pub h_vol_bps: u16,
    pub h_time_bps: u16,
    pub h_parlay_base_bps: u16,
}

/// 4·p·(1 − p): 1 at p = 0.5, 0 at the extremes.
pub fn vol_term(p: u64) -> MathResult<u64> {
    if p > PRICE_SCALE {
        return Err(overflow());
    }
    to_u64(mul_div_ceil(4 * p as u128, (PRICE_SCALE - p) as u128, PRICE_SCALE as u128)?)
}

pub fn h_token(p_side: u64, tau: i64, h: &HaircutParams, d: &DecayParams) -> MathResult<u64> {
    if tau < d.tau_cut {
        return Ok(PRICE_SCALE);
    }
    let vol = mul_div_ceil(h.h_vol_bps as u128 * 100, vol_term(p_side)? as u128, PRICE_SCALE as u128)?;
    let time = mul_div_ceil(h.h_time_bps as u128 * 100, decay_progress(tau, d)? as u128, PRICE_SCALE as u128)?;
    let sum = (h.h_base_bps as u128 * 100) + vol + time;
    Ok(to_u64(sum.min(PRICE_SCALE as u128))?)
}

/// min(1, h_parlay_base + max_i h_token(leg_i)).
pub fn h_parlay(max_leg_haircut: u64, h: &HaircutParams) -> MathResult<u64> {
    Ok((bps_to_scale(h.h_parlay_base_bps as u64)? + max_leg_haircut).min(PRICE_SCALE))
}

/// value · (1 − h), rounded down.
pub fn apply(value: u64, haircut: u64) -> MathResult<u64> {
    to_u64(mul_div_floor(value as u128, (PRICE_SCALE - haircut.min(PRICE_SCALE)) as u128, PRICE_SCALE as u128)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    const H: HaircutParams = HaircutParams { h_base_bps: 1_000, h_vol_bps: 2_000, h_time_bps: 7_000, h_parlay_base_bps: 3_000 };
    const D: DecayParams = DecayParams { l_max_bps: 100_000, mm_base_bps: 500, tau_ramp: 172_800, tau_cut: 21_600 };

    #[test]
    fn haircut_in_unit_interval() {
        let mut p = 0;
        while p <= PRICE_SCALE {
            for tau in [-1, 0, 21_599, 21_600, 100_000, 194_400, 10_000_000] {
                let h = h_token(p, tau, &H, &D).unwrap();
                assert!(h <= PRICE_SCALE);
                assert!(h_parlay(h, &H).unwrap() <= PRICE_SCALE);
            }
            p += 12_345;
        }
    }

    #[test]
    fn full_haircut_after_cutoff_and_base_far_out() {
        assert_eq!(h_token(500_000, 100, &H, &D).unwrap(), PRICE_SCALE);
        assert_eq!(h_token(0, 10_000_000, &H, &D).unwrap(), 100_000);
        assert_eq!(h_token(500_000, 10_000_000, &H, &D).unwrap(), 300_000);
    }
}
