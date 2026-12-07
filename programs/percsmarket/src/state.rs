use anchor_lang::prelude::*;

use crate::math::decay::DecayParams;
use crate::math::haircut::HaircutParams;

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub arbiter: Pubkey,
    pub verifier_pubkey: Pubkey,
    pub usdc_mint: Pubkey,
    pub risk: RiskParams,
    pub paused: bool,
    pub bump: u8,
}
impl Config {
    pub const SEED: &'static [u8] = b"config";
    pub const SPACE: usize = 8 + Config::INIT_SPACE;
}

/// BACKEND.md §9. All risk numbers live here, never in instructions.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, InitSpace)]
pub struct RiskParams {
    /// Max leverage in bps (100_000 = 10x).
    pub l_max_bps: u32,
    pub mm_base_bps: u16,
    pub tau_ramp: i64,
    pub tau_cut: i64,
    pub twap_window: i64,
    pub max_dev_bps: u16,
    /// Price band for opening leveraged positions, PRICE_SCALE units.
    pub p_band_lo: u64,
    pub p_band_hi: u64,
    pub open_spread_bps: u16,
    /// Per hour.
    pub borrow_rate_bps: u16,
    pub liq_penalty_bps: u16,
    pub keeper_share_bps: u16,
    pub delever_grace: i64,
    pub h_base_bps: u16,
    pub h_vol_bps: u16,
    pub h_time_bps: u16,
    pub h_parlay_base_bps: u16,
    pub amm_fee_bps: u16,
    pub oi_cap_mult_bps: u16,
    /// |oi_yes − oi_no| ≤ skew_cap_bps · pool depth.
    pub skew_cap_bps: u16,
    pub max_legs: u8,
    pub leg_price_lo: u64,
    pub leg_price_hi: u64,
    pub parlay_edge_bps: u16,
    pub cashout_spread_bps: u16,
    pub max_payout: u64,
    pub max_exposure_bps: u16,
    pub creator_bond: u64,
    pub min_seed_liquidity: u64,
    pub max_open_markets: u8,
    pub min_trading_window: i64,
    pub propose_window: i64,
    pub dispute_window: i64,
    pub dispute_bond: u64,
    /// Share of a losing bond that goes to the insurance fund.
    pub insurance_cut_bps: u16,
    pub vault_withdraw_cooldown: i64,
    pub max_publish_lag: i64,
    pub max_conf_bps: u16,
}

impl Default for RiskParams {
    fn default() -> Self {
        Self {
            l_max_bps: 100_000, mm_base_bps: 500, tau_ramp: 172_800, tau_cut: 21_600,
            twap_window: 300, max_dev_bps: 200, p_band_lo: 30_000, p_band_hi: 970_000,
            open_spread_bps: 30, borrow_rate_bps: 1, liq_penalty_bps: 250, keeper_share_bps: 4_000,
            delever_grace: 900, h_base_bps: 1_000, h_vol_bps: 2_000, h_time_bps: 7_000,
            h_parlay_base_bps: 3_000, amm_fee_bps: 100, oi_cap_mult_bps: 5_000, skew_cap_bps: 3_000,
            max_legs: 5, leg_price_lo: 50_000, leg_price_hi: 950_000, parlay_edge_bps: 500,
            cashout_spread_bps: 200, max_payout: 5_000_000_000, max_exposure_bps: 1_000,
            creator_bond: 50_000_000, min_seed_liquidity: 100_000_000, max_open_markets: 3,
            min_trading_window: 3_600, propose_window: 86_400, dispute_window: 86_400,
            dispute_bond: 50_000_000, insurance_cut_bps: 1_000, vault_withdraw_cooldown: 86_400,
            max_publish_lag: 60, max_conf_bps: 100,
        }
    }
}

impl RiskParams {
    pub fn validate(&self) -> bool {
        self.l_max_bps >= 10_000
            && self.mm_base_bps <= 10_000
            // 1/L_max ≥ mm_base keeps IM ≥ MM at every τ (§7.1)
            && 100_000_000u64 / self.l_max_bps as u64 >= self.mm_base_bps as u64
            && self.tau_ramp > 0
            && self.tau_cut >= 0
            && self.twap_window > 0
            && self.p_band_lo < self.p_band_hi
            && self.p_band_hi <= 1_000_000
            && self.leg_price_lo < self.leg_price_hi
            && self.leg_price_hi <= 1_000_000
            && self.max_legs >= 2
            && self.max_legs <= ParlayTicket::MAX_LEGS as u8
            && self.keeper_share_bps <= 10_000
            && self.insurance_cut_bps <= 10_000
            && self.parlay_edge_bps < 10_000
            && self.cashout_spread_bps < 10_000
            && self.amm_fee_bps < 10_000
    }

    pub fn decay(&self, market: &Market) -> DecayParams {
        DecayParams { l_max_bps: self.l_max_bps, mm_base_bps: self.mm_base_bps, tau_ramp: market.tau_ramp, tau_cut: market.tau_cut }
    }

    pub fn haircut(&self) -> HaircutParams {
        HaircutParams {
            h_base_bps: self.h_base_bps,
            h_vol_bps: self.h_vol_bps,
            h_time_bps: self.h_time_bps,
            h_parlay_base_bps: self.h_parlay_base_bps,
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MarketKind {
    Feed { feed_id: [u8; 32], strike: i64, expo: i32, cmp: Cmp },
    Creator,
}
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum Cmp { Gt, Gte, Lt, Lte }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum MarketStatus { Trading, Expired, Proposed, Disputed, Resolved }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub enum Outcome { #[default] Yes, No, Invalid }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub enum Side { #[default] Yes, No }

impl Side {
    pub fn is_yes(self) -> bool { self == Side::Yes }
    pub fn seed(self) -> &'static [u8] { if self.is_yes() { b"yes" } else { b"no" } }
}

#[account]
#[derive(InitSpace)]
pub struct HumanPass {
    pub wallet: Pubkey,
    pub nullifier_hash: [u8; 32],
    pub created_at: i64,
    pub open_markets_count: u8,
    pub bump: u8,
}
impl HumanPass {
    pub const SEED: &'static [u8] = b"human";
    pub const SPACE: usize = 8 + HumanPass::INIT_SPACE;
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub creator: Pubkey,
    pub human_pass: Pubkey,
    pub nonce: u64,
    #[max_len(128)]
    pub question_uri: String,
    pub kind: MarketKind,
    pub expiry: i64,
    pub tau_ramp: i64,
    pub tau_cut: i64,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub usdc_vault: Pubkey,
    pub r_yes: u64,
    pub r_no: u64,
    pub amm_fee_bps: u16,
    pub lp_shares: u64,
    /// USDC fees owed to LPs, held in `usdc_vault`.
    pub lp_fees: u64,
    /// Fees per LP share, scaled by FEE_SCALE.
    pub acc_fee_per_share: u128,
    pub mark_price: u64,
    /// Leveraged open interest, in USDC notional at entry.
    pub oi_yes: u64,
    pub oi_no: u64,
    pub borrow_index: u128,
    pub borrow_updated_at: i64,
    /// Vault USDC reserved for parlay payouts with a leg in this market.
    pub parlay_exposure: u64,
    pub status: MarketStatus,
    pub outcome: Option<Outcome>,
    pub proposed_at: i64,
    pub resolved_at: i64,
    pub creator_bond: u64,
    pub disputer: Pubkey,
    pub dispute_bond: u64,
    pub correlation_tag: [u8; 32],
    pub bump: u8,
}
impl Market {
    pub const SEED: &'static [u8] = b"market";
    pub const SPACE: usize = 8 + Market::INIT_SPACE;

    pub fn tau(&self, now: i64) -> i64 { self.expiry - now }

    pub fn is_trading(&self, now: i64) -> bool { self.status == MarketStatus::Trading && now < self.expiry }

    /// Final YES price once resolved: 1, 0 or ½.
    pub fn final_yes_price(&self) -> Option<u64> {
        match (self.status, self.outcome) {
            (MarketStatus::Resolved, Some(Outcome::Yes)) => Some(1_000_000),
            (MarketStatus::Resolved, Some(Outcome::No)) => Some(0),
            (MarketStatus::Resolved, Some(Outcome::Invalid)) => Some(500_000),
            _ => None,
        }
    }

    /// The YES price used for PnL and health: final price once resolved, else mark.
    pub fn health_price(&self) -> u64 { self.final_yes_price().unwrap_or(self.mark_price) }

    pub fn pool(&self) -> crate::math::amm::Pool { crate::math::amm::Pool { r_yes: self.r_yes, r_no: self.r_no } }

    pub fn mint_for(&self, side: Side) -> Pubkey { if side.is_yes() { self.yes_mint } else { self.no_mint } }
}

pub const TWAP_POINTS: usize = 32;

#[account]
#[derive(InitSpace)]
pub struct MarketTwap {
    pub market: Pubkey,
    pub last_mark: u64,
    pub last_spot: u64,
    pub last_update: i64,
    pub cumulative: u128,
    pub cursor: u8,
    pub len: u8,
    pub points: [TwapPoint; TWAP_POINTS],
    pub bump: u8,
}
impl MarketTwap {
    pub const SEED: &'static [u8] = b"twap";
    pub const SPACE: usize = 8 + MarketTwap::INIT_SPACE;
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace)]
pub struct TwapPoint { pub ts: i64, pub cumulative_price: u128 }

#[account]
#[derive(InitSpace)]
pub struct MarketLp {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
    /// shares · acc_fee_per_share already paid out or owed to earlier holders.
    pub fee_debt: u128,
    pub bump: u8,
}
pub const FEE_SCALE: u128 = 1_000_000_000_000;

impl MarketLp {
    pub fn pending(&self, acc: u128) -> u64 {
        let owed = (self.shares as u128).saturating_mul(acc) / FEE_SCALE;
        owed.saturating_sub(self.fee_debt).min(u64::MAX as u128) as u64
    }
    pub fn reset_debt(&mut self, acc: u128) {
        self.fee_debt = (self.shares as u128).saturating_mul(acc) / FEE_SCALE;
    }
    pub const SEED: &'static [u8] = b"mlp";
    pub const SPACE: usize = 8 + MarketLp::INIT_SPACE;
}

#[account]
#[derive(InitSpace)]
pub struct LiquidityVault {
    pub usdc_vault: Pubkey,
    pub total_shares: u64,
    pub reserved_payouts: u64,
    pub bump: u8,
}
impl LiquidityVault {
    pub const SEED: &'static [u8] = b"vault";
    pub const SPACE: usize = 8 + LiquidityVault::INIT_SPACE;
}

#[account]
#[derive(InitSpace)]
pub struct VaultLp {
    pub owner: Pubkey,
    pub shares: u64,
    pub withdraw_requested_at: i64,
    pub bump: u8,
}
impl VaultLp {
    pub const SEED: &'static [u8] = b"vlp";
    pub const SPACE: usize = 8 + VaultLp::INIT_SPACE;
}

#[account]
#[derive(InitSpace)]
pub struct InsuranceFund {
    pub usdc_vault: Pubkey,
    pub bump: u8,
}
impl InsuranceFund {
    pub const SEED: &'static [u8] = b"insurance";
    pub const SPACE: usize = 8 + InsuranceFund::INIT_SPACE;
}

pub const MAX_POSITIONS: usize = 8;
pub const MAX_PLEDGES: usize = 8;

#[account]
#[derive(InitSpace)]
pub struct MarginAccount {
    pub owner: Pubkey,
    pub usdc_balance: u64,
    /// Realized losses not yet covered; owed to the liquidity vault.
    pub debt: u64,
    pub positions: [Pubkey; MAX_POSITIONS],
    pub pledges: [Pledge; MAX_PLEDGES],
    /// First time the account was seen over-levered; 0 when it isn't.
    pub over_levered_since: i64,
    pub flags: u8,
    pub bump: u8,
}
impl MarginAccount {
    pub const SEED: &'static [u8] = b"margin";
    pub const SPACE: usize = 8 + MarginAccount::INIT_SPACE;

    pub fn position_count(&self) -> usize { self.positions.iter().filter(|p| **p != Pubkey::default()).count() }
    pub fn pledge_count(&self) -> usize { self.pledges.iter().filter(|p| **p != Pledge::None).count() }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub enum Pledge {
    #[default]
    None,
    Token { market: Pubkey, side: Side, amount: u64 },
    Parlay { ticket: Pubkey },
}

#[account]
#[derive(InitSpace)]
pub struct PerpPosition {
    pub margin: Pubkey,
    pub market: Pubkey,
    pub side: Side,
    pub shares: u64,
    pub entry_price: u64,
    /// USDC notional at entry, counted in the market's open interest.
    pub open_notional: u64,
    pub borrow_index_snapshot: u128,
    pub opened_at: i64,
    pub bump: u8,
}
impl PerpPosition {
    pub const SEED: &'static [u8] = b"pos";
    pub const SPACE: usize = 8 + PerpPosition::INIT_SPACE;
}

#[account]
#[derive(InitSpace)]
pub struct ParlayTicket {
    pub owner: Pubkey,
    pub nonce: u64,
    pub stake: u64,
    pub legs: [Leg; ParlayTicket::MAX_LEGS],
    pub leg_count: u8,
    pub potential_payout: u64,
    /// Vault USDC held back for this ticket (potential_payout − stake at placement).
    pub reserved: u64,
    /// Exposure added to each leg's market at placement; released as each leg settles.
    pub exposure: u64,
    pub status: TicketStatus,
    pub pledged_to: Option<Pubkey>,
    pub bump: u8,
}
impl ParlayTicket {
    pub const SEED: &'static [u8] = b"parlay";
    pub const MAX_LEGS: usize = 5;
    pub const SPACE: usize = 8 + ParlayTicket::INIT_SPACE;

    pub fn legs(&self) -> &[Leg] { &self.legs[..self.leg_count as usize] }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub enum LegState { #[default] Open, Won, Lost, Void }

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub struct Leg {
    pub market: Pubkey,
    pub side: Side,
    pub entry_price: u64,
    pub state: LegState,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub enum TicketStatus { #[default] Open, Lost, Won, CashedOut, Claimed }
