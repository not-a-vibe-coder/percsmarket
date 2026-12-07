//! Fixed-product market maker over complete sets (BACKEND.md §5).
//! Mirrors packages/sdk/src/math/amm.ts. Every result rounds in the pool's
//! favor, so `r_yes·r_no` never decreases across a trade.

use super::fixed::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pool {
    pub r_yes: u64,
    pub r_no: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Fill {
    /// Tokens (buy) or USDC (sell) paid to the trader.
    pub out: u64,
    /// Fee kept for LPs, in USDC.
    pub fee: u64,
    pub pool: Pool,
}

impl Pool {
    fn k(&self) -> MathResult<u128> {
        (self.r_yes as u128).checked_mul(self.r_no as u128).ok_or_else(overflow)
    }
    /// (this side's reserve, other side's reserve)
    fn sides(&self, yes: bool) -> (u64, u64) {
        if yes { (self.r_yes, self.r_no) } else { (self.r_no, self.r_yes) }
    }
    fn from_sides(yes: bool, mine: u64, other: u64) -> Pool {
        if yes { Pool { r_yes: mine, r_no: other } } else { Pool { r_yes: other, r_no: mine } }
    }
}

/// p_yes = r_no / (r_yes + r_no), PRICE_SCALE units, rounded down.
pub fn price_yes(pool: &Pool) -> MathResult<u64> {
    let total = (pool.r_yes as u128) + (pool.r_no as u128);
    if total == 0 {
        return Err(overflow());
    }
    to_u64(mul_div_floor(pool.r_no as u128, PRICE_SCALE as u128, total)?)
}

/// Fee in USDC on `amount`, rounded up.
pub fn fee_of(amount: u64, fee_bps: u16) -> MathResult<u64> {
    to_u64(mul_div_ceil(amount as u128, fee_bps as u128, BPS as u128)?)
}

/// Buy `side` with `usdc_in`: x' = x − fee complete sets enter the pool and
/// the trader takes `out = r_side + x' − k / (r_other + x')` (k/· rounded up).
pub fn buy(pool: &Pool, yes: bool, usdc_in: u64, fee_bps: u16) -> MathResult<Fill> {
    let fee = fee_of(usdc_in, fee_bps)?;
    let x = usdc_in.checked_sub(fee).ok_or_else(overflow)?;
    if x == 0 {
        return Err(overflow());
    }
    let (mine, other) = pool.sides(yes);
    let k = pool.k()?;
    let other_after = other.checked_add(x).ok_or_else(overflow)?;
    let mine_after = to_u64(div_ceil(k, other_after as u128)?)?;
    let out = mine.checked_add(x).ok_or_else(overflow)?.checked_sub(mine_after).ok_or_else(overflow)?;
    Ok(Fill { out, fee, pool: Pool::from_sides(yes, mine_after, other_after) })
}

/// Sell `shares` of `side`: the pool takes the shares and burns x' complete
/// sets so that (r_side + s − x')(r_other − x') ≥ k; x' is the smaller root of
/// x² − (a+b)x + (ab − k) = 0, rounded down. The trader gets x' − fee.
pub fn sell(pool: &Pool, yes: bool, shares: u64, fee_bps: u16) -> MathResult<Fill> {
    if shares == 0 {
        return Err(overflow());
    }
    let (mine, other) = pool.sides(yes);
    let k = pool.k()?;
    let a = (mine as u128).checked_add(shares as u128).ok_or_else(overflow)?;
    let b = other as u128;
    let sum = a + b;
    let ab = a.checked_mul(b).ok_or_else(overflow)?;
    let disc = sum
        .checked_mul(sum)
        .ok_or_else(overflow)?
        .checked_sub(4u128.checked_mul(ab - k).ok_or_else(overflow)?)
        .ok_or_else(overflow)?;
    // smaller root, rounded down: sqrt rounds up so x' can only shrink
    let x = (sum - isqrt_ceil(disc).min(sum)) / 2;
    let x = x.min(b); // can never burn more sets than the pool holds of the other side
    let gross = to_u64(x)?;
    let fee = fee_of(gross, fee_bps)?;
    let out = gross.checked_sub(fee).ok_or_else(overflow)?;
    let mine_after = to_u64(a - x)?;
    let other_after = to_u64(b - x)?;
    Ok(Fill { out, fee, pool: Pool::from_sides(yes, mine_after, other_after) })
}

/// Liquidity added at the current price (FPMM style). Returns
/// (pool after, lp shares minted, YES sent back, NO sent back).
pub fn add_liquidity(pool: &Pool, total_shares: u64, usdc: u64) -> MathResult<(Pool, u64, u64, u64)> {
    let heavy = pool.r_yes.max(pool.r_no) as u128;
    if heavy == 0 || total_shares == 0 {
        return Ok((Pool { r_yes: usdc, r_no: usdc }, usdc, 0, 0));
    }
    let add_yes = to_u64(mul_div_floor(usdc as u128, pool.r_yes as u128, heavy)?)?;
    let add_no = to_u64(mul_div_floor(usdc as u128, pool.r_no as u128, heavy)?)?;
    let minted = to_u64(mul_div_floor(usdc as u128, total_shares as u128, heavy)?)?;
    let after = Pool {
        r_yes: pool.r_yes.checked_add(add_yes).ok_or_else(overflow)?,
        r_no: pool.r_no.checked_add(add_no).ok_or_else(overflow)?,
    };
    Ok((after, minted, usdc - add_yes, usdc - add_no))
}

/// Pro-rata reserve withdrawal: (pool after, YES out, NO out), rounded down.
pub fn remove_liquidity(pool: &Pool, total_shares: u64, shares: u64) -> MathResult<(Pool, u64, u64)> {
    if shares > total_shares || total_shares == 0 {
        return Err(overflow());
    }
    let y = to_u64(mul_div_floor(pool.r_yes as u128, shares as u128, total_shares as u128)?)?;
    let n = to_u64(mul_div_floor(pool.r_no as u128, shares as u128, total_shares as u128)?)?;
    Ok((Pool { r_yes: pool.r_yes - y, r_no: pool.r_no - n }, y, n))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lcg(s: &mut u64) -> u64 {
        *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        *s >> 17
    }

    #[test]
    fn starts_at_half() {
        assert_eq!(price_yes(&Pool { r_yes: 100, r_no: 100 }).unwrap(), 500_000);
    }

    #[test]
    fn buy_moves_price_up() {
        let p = Pool { r_yes: 100_000_000, r_no: 100_000_000 };
        let f = buy(&p, true, 10_000_000, 100).unwrap();
        assert!(f.out > 9_900_000, "trader gets more than x' shares when price < 1");
        assert!(price_yes(&f.pool).unwrap() > 500_000);
        assert_eq!(f.fee, 100_000);
    }

    #[test]
    fn invariant_never_decreases_and_round_trip_loses() {
        let mut s = 42u64;
        for _ in 0..10_000 {
            let p = Pool { r_yes: 1_000 + lcg(&mut s) % 1_000_000_000_000, r_no: 1_000 + lcg(&mut s) % 1_000_000_000_000 };
            let yes = lcg(&mut s) % 2 == 0;
            let x = 2 + lcg(&mut s) % 10_000_000_000;
            let k0 = p.r_yes as u128 * p.r_no as u128;
            let b = buy(&p, yes, x, 100).unwrap();
            assert!(b.pool.r_yes as u128 * b.pool.r_no as u128 >= k0);
            if b.out == 0 { continue; }
            let sl = sell(&b.pool, yes, b.out, 100).unwrap();
            let k1 = b.pool.r_yes as u128 * b.pool.r_no as u128;
            assert!(sl.pool.r_yes as u128 * sl.pool.r_no as u128 >= k1, "sell broke k");
            assert!(sl.out <= x, "round trip must not profit");
        }
    }

    #[test]
    fn liquidity_keeps_price() {
        let p = Pool { r_yes: 60_000_000, r_no: 140_000_000 };
        let before = price_yes(&p).unwrap();
        let (after, minted, back_yes, back_no) = add_liquidity(&p, 100_000_000, 50_000_000).unwrap();
        assert!(minted > 0);
        assert_eq!(back_no, 0);
        assert!(back_yes > 0);
        assert!(price_yes(&after).unwrap().abs_diff(before) <= 1);
        let (_, y, n) = remove_liquidity(&after, 100_000_000 + minted, minted).unwrap();
        assert!(y <= 50_000_000 && n <= 50_000_000);
    }
}
