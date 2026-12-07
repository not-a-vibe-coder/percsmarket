//! Leverage-cap decay (BACKEND.md §7.1). Mirrors packages/sdk/src/math/decay.ts.
//! Fractions are PRICE_SCALE units. r, IM and MM round up; cap rounds down.

use super::fixed::*;

#[derive(Clone, Copy, Debug)]
pub struct DecayParams {
    pub l_max_bps: u32,
    pub mm_base_bps: u16,
    pub tau_ramp: i64,
    pub tau_cut: i64,
}

/// r(τ): 0 before the ramp, PRICE_SCALE from the cutoff on, linear between.
pub fn decay_progress(tau: i64, p: &DecayParams) -> MathResult<u64> {
    if p.tau_ramp <= 0 || p.tau_cut < 0 {
        return Err(overflow());
    }
    let ramp_start = p.tau_cut.checked_add(p.tau_ramp).ok_or_else(overflow)?;
    if tau >= ramp_start {
        return Ok(0);
    }
    if tau < p.tau_cut {
        return Ok(PRICE_SCALE);
    }
    let into = (tau - p.tau_cut) as u128; // 0 ≤ into < tau_ramp
    let left = mul_div_floor(into, PRICE_SCALE as u128, p.tau_ramp as u128)?;
    Ok(PRICE_SCALE - to_u64(left)?)
}

/// 1/L_max in PRICE_SCALE units, rounded up.
pub fn min_im_frac(l_max_bps: u32) -> MathResult<u64> {
    if (l_max_bps as u64) < BPS {
        return Err(overflow());
    }
    to_u64(mul_div_ceil(PRICE_SCALE as u128, BPS as u128, l_max_bps as u128)?)
}

fn ramp(base: u64, r: u64) -> MathResult<u64> {
    let extra = mul_div_ceil((PRICE_SCALE - base) as u128, r as u128, PRICE_SCALE as u128)?;
    base.checked_add(to_u64(extra)?).ok_or_else(overflow)
}

pub fn im_frac(tau: i64, p: &DecayParams) -> MathResult<u64> {
    ramp(min_im_frac(p.l_max_bps)?, decay_progress(tau, p)?)
}

pub fn mm_frac(tau: i64, p: &DecayParams) -> MathResult<u64> {
    let base = bps_to_scale(p.mm_base_bps as u64)?;
    if base > PRICE_SCALE {
        return Err(overflow());
    }
    ramp(base, decay_progress(tau, p)?)
}

/// Max leverage at τ, PRICE_SCALE units (10x = 10_000_000).
pub fn leverage_cap(tau: i64, p: &DecayParams) -> MathResult<u64> {
    to_u64(mul_div_floor(PRICE_SCALE as u128, PRICE_SCALE as u128, im_frac(tau, p)? as u128)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const P: DecayParams = DecayParams { l_max_bps: 100_000, mm_base_bps: 500, tau_ramp: 172_800, tau_cut: 21_600 };

    #[test]
    fn endpoints() {
        assert_eq!(leverage_cap(1_000_000, &P).unwrap(), 10 * PRICE_SCALE);
        assert_eq!(leverage_cap(P.tau_cut, &P).unwrap(), PRICE_SCALE, "cap(τ_cut) == 1");
        assert_eq!(im_frac(0, &P).unwrap(), PRICE_SCALE);
        assert_eq!(mm_frac(0, &P).unwrap(), PRICE_SCALE);
    }

    #[test]
    fn im_at_least_mm_everywhere() {
        let mut tau = -10;
        while tau < P.tau_cut + P.tau_ramp + 10_000 {
            let im = im_frac(tau, &P).unwrap();
            let mm = mm_frac(tau, &P).unwrap();
            assert!(im >= mm, "IM < MM at τ={tau}");
            assert!(im <= PRICE_SCALE && mm <= PRICE_SCALE);
            tau += 97;
        }
    }

    #[test]
    fn cap_is_monotone_toward_expiry() {
        let mut prev = u64::MAX;
        let mut tau = P.tau_cut + P.tau_ramp + 3_600;
        while tau >= 0 {
            let c = leverage_cap(tau, &P).unwrap();
            assert!(c <= prev);
            prev = c;
            tau -= 611;
        }
    }
}
