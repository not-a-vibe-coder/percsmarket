use anchor_lang::prelude::*;

#[account]
pub struct Config {
    pub admin: Pubkey,
    pub arbiter: Pubkey,
    pub verifier_pubkey: Pubkey,
    pub usdc_mint: Pubkey,
    pub risk: RiskParams,
    pub paused: bool,
    pub bump: u8,
}
impl Config { pub const SEED: &'static [u8] = b"config"; pub const SPACE: usize = 8 + 32*4 + RiskParams::SPACE + 1 + 1; }

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct RiskParams {
    pub l_max_bps: u16,
    pub mm_base_bps: u16,
    pub tau_ramp: i64,
    pub tau_cut: i64,
    pub twap_window: i64,
    pub max_dev_bps: u16,
    pub p_band_lo: u64,
    pub p_band_hi: u64,
    pub open_spread_bps: u16,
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
    pub max_legs: u8,
    pub leg_price_lo: u64,
    pub leg_price_hi: u64,
    pub parlay_edge_bps: u16,
    pub cashout_spread_bps: u16,
    pub max_payout: u64,
    pub max_exposure_bps: u16,
    pub creator_bond: u64,
    pub min_seed_liquidity: u64,
    pub propose_window: i64,
    pub dispute_window: i64,
    pub dispute_bond: u64,
    pub vault_withdraw_cooldown: i64,
}
impl RiskParams { pub const SPACE: usize = 16*2 + 8*8 + 7*8 + 1; }
impl Default for RiskParams {
    fn default() -> Self { Self {
        l_max_bps:100_000, mm_base_bps:500, tau_ramp:172_800, tau_cut:21_600,
        twap_window:300, max_dev_bps:200, p_band_lo:30_000, p_band_hi:970_000,
        open_spread_bps:30, borrow_rate_bps:1, liq_penalty_bps:250, keeper_share_bps:4_000,
        delever_grace:900, h_base_bps:1_000, h_vol_bps:2_000, h_time_bps:7_000,
        h_parlay_base_bps:3_000, amm_fee_bps:100, oi_cap_mult_bps:5_000, max_legs:5,
        leg_price_lo:50_000, leg_price_hi:950_000, parlay_edge_bps:500, cashout_spread_bps:200,
        max_payout:5_000_000_000, max_exposure_bps:1_000, creator_bond:50_000_000,
        min_seed_liquidity:100_000_000, propose_window:86_400, dispute_window:86_400,
        dispute_bond:50_000_000, vault_withdraw_cooldown:86_400,
    }}
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum MarketKind { Feed { feed_id:[u8;32], strike:i64, expo:i32, cmp:Cmp }, Creator }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Cmp { Gt, Gte, Lt, Lte }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum MarketStatus { Trading, Expired, Proposed, Disputed, Resolved }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Outcome { #[default] Yes, No, Invalid }
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Side { #[default] Yes, No }

// Layouts are present to lock account names/seeds in the IDL. Instructions that mutate these accounts
// are implemented incrementally; do not deserialize untrusted remaining_accounts without validation.
#[account]
pub struct HumanPass { pub wallet:Pubkey, pub nullifier_hash:[u8;32], pub created_at:i64, pub open_markets_count:u8, pub bump:u8 }
impl HumanPass { pub const SEED:&'static [u8]=b"human"; pub const SPACE:usize=8+32+32+8+1+1; }
#[account]
pub struct Market { pub creator:Pubkey, pub question_uri:[u8;128], pub kind:MarketKind, pub expiry:i64, pub tau_ramp:i64, pub tau_cut:i64, pub yes_mint:Pubkey, pub no_mint:Pubkey, pub r_yes:u64, pub r_no:u64, pub amm_fee_bps:u16, pub mark_price:u64, pub oi_yes:u64, pub oi_no:u64, pub borrow_index:u128, pub status:MarketStatus, pub outcome:Option<Outcome>, pub creator_bond:u64, pub correlation_tag:[u8;32], pub nonce:u64, pub bump:u8 }
impl Market { pub const SEED:&'static [u8]=b"market"; }
#[account]
pub struct MarketTwap { pub market:Pubkey, pub last_mark:u64, pub last_update:i64, pub cursor:u8, pub points:[TwapPoint;32], pub bump:u8 }
#[derive(AnchorSerialize,AnchorDeserialize,Clone,Copy,Default)]
pub struct TwapPoint { pub ts:i64, pub cumulative_price:u128 }
#[account]
pub struct MarketLp { pub market:Pubkey, pub owner:Pubkey, pub shares:u64, pub bump:u8 }
#[account]
pub struct LiquidityVault { pub usdc_vault:Pubkey, pub total_shares:u64, pub reserved_payouts:u64, pub bump:u8 }
#[account]
pub struct VaultLp { pub owner:Pubkey, pub shares:u64, pub withdraw_requested_at:i64, pub bump:u8 }
#[account]
pub struct InsuranceFund { pub usdc_vault:Pubkey, pub bump:u8 }
#[account]
pub struct MarginAccount { pub owner:Pubkey, pub usdc_balance:u64, pub positions:[Pubkey;8], pub pledges:[Pledge;8], pub flags:u8, pub bump:u8 }
#[derive(AnchorSerialize,AnchorDeserialize,Clone,Copy)]
pub enum Pledge { None, Token{market:Pubkey,side:Side,amount:u64}, Parlay{ticket:Pubkey} }
impl Default for Pledge { fn default()->Self { Self::None } }
#[account]
pub struct PerpPosition { pub margin:Pubkey, pub market:Pubkey, pub side:Side, pub shares:u64, pub entry_price:u64, pub borrow_index_snapshot:u128, pub opened_at:i64, pub bump:u8 }
#[account]
pub struct ParlayTicket { pub owner:Pubkey, pub nonce:u64, pub stake:u64, pub legs:[Leg;5], pub leg_count:u8, pub potential_payout:u64, pub status:TicketStatus, pub pledged_to:Option<Pubkey>, pub bump:u8 }
#[derive(AnchorSerialize,AnchorDeserialize,Clone,Copy,PartialEq,Eq,Default)]
pub enum LegState { #[default] Open, Won, Lost, Void }
#[derive(AnchorSerialize,AnchorDeserialize,Clone,Copy,Default)]
pub struct Leg { pub market:Pubkey, pub side:Side, pub entry_price:u64, pub state:LegState }
#[derive(AnchorSerialize,AnchorDeserialize,Clone,Copy,PartialEq,Eq,Default)]
pub enum TicketStatus { #[default] Open, Lost, Won, CashedOut, Claimed }
