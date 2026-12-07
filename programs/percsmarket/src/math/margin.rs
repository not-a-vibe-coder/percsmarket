//! Position and cross-margin account math (BACKEND.md §7.2–7.3).
//! Mirrors packages/sdk/src/math/margin.ts. Equity is signed (i128).

use super::fixed::*;

/// Borrow index precision: 1e12 = 100% of notional.
pub const BORROW_SCALE: u128 = 1_000_000_000_000;

/// shares = notional / entry, rounded down.
pub fn shares_for(notional: u64, entry: u64) -> MathResult<u64> {
    to_u64(mul_div_floor(notional as u128, PRICE_SCALE as u128, entry as u128)?)
}

/// notional = shares · side_price(mark), rounded up (it sizes requirements).
pub fn notional(shares: u64, side_mark: u64) -> MathResult<u64> {
    to_u64(mul_div_ceil(shares as u128, side_mark as u128, PRICE_SCALE as u128)?)
}

/// pnl = shares · (side_price(mark) − entry); gains floor, losses ceil.
pub fn pnl(shares: u64, side_mark: u64, entry: u64) -> MathResult<i128> {
    if side_mark >= entry {
        Ok(mul_div_floor(shares as u128, (side_mark - entry) as u128, PRICE_SCALE as u128)? as i128)
    } else {
        Ok(-(mul_div_ceil(shares as u128, (entry - side_mark) as u128, PRICE_SCALE as u128)? as i128))
    }
}

/// borrow_fee = notional · (index_now − snapshot) / BORROW_SCALE, rounded up.
pub fn borrow_fee(notional: u64, index_now: u128, snapshot: u128) -> MathResult<u64> {
    let d = index_now.checked_sub(snapshot).ok_or_else(overflow)?;
    to_u64(mul_div_ceil(notional as u128, d, BORROW_SCALE)?)
}

/// Index growth over `dt` seconds: rate per hour, scaled up by skew
/// |oi_yes − oi_no| / (oi_yes + oi_no) so the heavy book pays up to 2× the base rate.
pub fn borrow_index_delta(rate_bps_per_hour: u16, dt: i64, oi_yes: u64, oi_no: u64) -> MathResult<u128> {
    if dt <= 0 {
        return Ok(0);
    }
    let base = mul_div_ceil(rate_bps_per_hour as u128 * dt as u128, BORROW_SCALE, BPS as u128 * 3_600)?;
    let total = oi_yes as u128 + oi_no as u128;
    if total == 0 {
        return Ok(base);
    }
    let skew = mul_div_ceil(base, (oi_yes as i128 - oi_no as i128).unsigned_abs(), total)?;
    base.checked_add(skew).ok_or_else(overflow)
}

/// One position's contribution to account health.
#[derive(Clone, Copy, Debug, Default)]
pub struct PositionHealth {
    pub notional: u64,
    pub pnl: i128,
    pub borrow_fee: u64,
    pub im_frac: u64,
    pub mm_frac: u64,
}

impl PositionHealth {
    pub fn im(&self) -> MathResult<u64> {
        to_u64(mul_div_ceil(self.notional as u128, self.im_frac as u128, PRICE_SCALE as u128)?)
    }
    pub fn mm(&self) -> MathResult<u64> {
        to_u64(mul_div_ceil(self.notional as u128, self.mm_frac as u128, PRICE_SCALE as u128)?)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct AccountHealth {
    pub collateral: u64,
    pub equity: i128,
    pub im_req: u64,
    pub mm_req: u64,
}

impl AccountHealth {
    pub fn meets_im(&self) -> bool {
        self.equity >= self.im_req as i128
    }
    pub fn liquidatable(&self) -> bool {
        self.equity < self.mm_req as i128
    }
    pub fn over_levered(&self) -> bool {
        !self.liquidatable() && !self.meets_im()
    }
}

/// collateral = usdc + Σ haircut pledge values; equity = collateral + Σ pnl − Σ fees.
pub fn account_health(usdc: u64, pledge_values: &[u64], positions: &[PositionHealth]) -> MathResult<AccountHealth> {
    let mut collateral = usdc as u128;
    for v in pledge_values {
        collateral = collateral.checked_add(*v as u128).ok_or_else(overflow)?;
    }
    let mut equity = collateral as i128;
    let (mut im, mut mm) = (0u128, 0u128);
    for p in positions {
        equity = equity.checked_add(p.pnl).ok_or_else(overflow)?.checked_sub(p.borrow_fee as i128).ok_or_else(overflow)?;
        im = im.checked_add(p.im()? as u128).ok_or_else(overflow)?;
        mm = mm.checked_add(p.mm()? as u128).ok_or_else(overflow)?;
    }
    Ok(AccountHealth { collateral: to_u64(collateral)?, equity, im_req: to_u64(im)?, mm_req: to_u64(mm)? })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worst_case_loss_is_shares_times_entry() {
        assert_eq!(pnl(1_000, 0, 600_000).unwrap(), -600);
        assert_eq!(pnl(1_000, PRICE_SCALE, 600_000).unwrap(), 400);
    }

    #[test]
    fn ten_x_needs_a_tenth() {
        let p = PositionHealth { notional: 1_000_000_000, pnl: 0, borrow_fee: 0, im_frac: 100_000, mm_frac: 50_000 };
        let h = account_health(100_000_000, &[], &[p]).unwrap();
        assert!(h.meets_im());
        let h = account_health(99_999_999, &[], &[p]).unwrap();
        assert!(h.over_levered());
        let h = account_health(49_000_000, &[], &[p]).unwrap();
        assert!(h.liquidatable());
    }

    #[test]
    fn borrow_accrues_hourly_rate() {
        let d = borrow_index_delta(1, 3_600, 0, 0).unwrap();
        assert_eq!(d, BORROW_SCALE / 10_000);
        assert_eq!(borrow_fee(1_000_000_000, d, 0).unwrap(), 100_000);
        assert_eq!(borrow_index_delta(1, 3_600, 100, 0).unwrap(), 2 * BORROW_SCALE / 10_000);
    }
}
