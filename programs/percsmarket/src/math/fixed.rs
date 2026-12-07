//! Fixed-point primitives (BACKEND.md §2). Mirrors packages/sdk/src/math/fixed.ts.
//! Every operation is checked; overflow surfaces as `MathOverflow`.

use crate::errors::PercsmarketError;

pub const PRICE_SCALE: u64 = 1_000_000;
pub const BPS: u64 = 10_000;

pub type MathResult<T> = core::result::Result<T, PercsmarketError>;

#[inline]
pub fn overflow() -> PercsmarketError {
    PercsmarketError::MathOverflow
}

/// a·b / d rounded down.
pub fn mul_div_floor(a: u128, b: u128, d: u128) -> MathResult<u128> {
    if d == 0 {
        return Err(overflow());
    }
    a.checked_mul(b).ok_or_else(overflow)?.checked_div(d).ok_or_else(overflow)
}

/// a·b / d rounded up.
pub fn mul_div_ceil(a: u128, b: u128, d: u128) -> MathResult<u128> {
    if d == 0 {
        return Err(overflow());
    }
    let n = a.checked_mul(b).ok_or_else(overflow)?;
    let q = n / d;
    Ok(if n % d == 0 { q } else { q.checked_add(1).ok_or_else(overflow)? })
}

pub fn div_ceil(n: u128, d: u128) -> MathResult<u128> {
    mul_div_ceil(n, 1, d)
}

pub fn to_u64(x: u128) -> MathResult<u64> {
    u64::try_from(x).map_err(|_| overflow())
}

/// bps (10_000 = 100%) → PRICE_SCALE units (1_000_000 = 100%).
pub fn bps_to_scale(bps: u64) -> MathResult<u64> {
    bps.checked_mul(PRICE_SCALE / BPS).ok_or_else(overflow)
}

/// side_price(side, p): p for YES, PRICE_SCALE − p for NO.
pub fn side_price(yes: bool, p_yes: u64) -> MathResult<u64> {
    if p_yes > PRICE_SCALE {
        return Err(overflow());
    }
    Ok(if yes { p_yes } else { PRICE_SCALE - p_yes })
}

/// Integer square root, rounded down.
pub fn isqrt(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let mut x = 1u128 << ((128 - n.leading_zeros()).div_ceil(2));
    loop {
        let y = (x + n / x) >> 1;
        if y >= x {
            return x;
        }
        x = y;
    }
}

/// Integer square root, rounded up.
pub fn isqrt_ceil(n: u128) -> u128 {
    let r = isqrt(n);
    if r * r == n { r } else { r + 1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounding_directions() {
        assert_eq!(mul_div_floor(7, 1, 2).unwrap(), 3);
        assert_eq!(mul_div_ceil(7, 1, 2).unwrap(), 4);
        assert_eq!(mul_div_ceil(8, 1, 2).unwrap(), 4);
        assert!(mul_div_floor(1, 1, 0).is_err());
        assert!(mul_div_floor(u128::MAX, 2, 1).is_err());
    }

    #[test]
    fn side_prices() {
        assert_eq!(side_price(true, 620_000).unwrap(), 620_000);
        assert_eq!(side_price(false, 620_000).unwrap(), 380_000);
        assert!(side_price(true, PRICE_SCALE + 1).is_err());
    }

    #[test]
    fn sqrt_bounds() {
        for n in [0u128, 1, 2, 3, 4, 15, 16, 17, 1 << 64, u64::MAX as u128 * 977, u128::MAX >> 2] {
            let r = isqrt(n);
            assert!(r * r <= n && (r + 1).checked_mul(r + 1).map_or(true, |s| s > n));
            let c = isqrt_ceil(n);
            assert!(c * c >= n && (c == 0 || (c - 1) * (c - 1) < n));
        }
    }
}
