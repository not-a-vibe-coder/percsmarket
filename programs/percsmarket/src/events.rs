use anchor_lang::prelude::*;
use crate::state::{Leg, LegState, Outcome, Side};

#[event] pub struct ConfigInitialized { pub admin:Pubkey, pub usdc_mint:Pubkey, pub verifier_pubkey:Pubkey, pub arbiter:Pubkey }
#[event] pub struct ConfigUpdated { pub admin:Pubkey }
#[event] pub struct PauseChanged { pub admin:Pubkey, pub paused:bool }
#[event] pub struct HumanRegistered { pub wallet:Pubkey, pub human_pass:Pubkey }
#[event] pub struct MarketCreated { pub market:Pubkey, pub creator:Pubkey, pub question_uri:String, pub kind:String, pub expiry:i64, pub yes_mint:Pubkey, pub no_mint:Pubkey, pub correlation_tag:Option<[u8;32]> }
#[event] pub struct LiquidityAdded { pub market:Pubkey, pub owner:Pubkey, pub amount:u64, pub shares:u64 }
#[event] pub struct LiquidityRemoved { pub market:Pubkey, pub owner:Pubkey, pub shares:u64, pub yes_out:u64, pub no_out:u64, pub fees:u64 }
#[event] pub struct Trade { pub market:Pubkey, pub trader:Pubkey, pub side:Side, pub direction:String, pub amount:u64, pub price:u64, pub mark_price:u64 }
#[event] pub struct TwapUpdated { pub market:Pubkey, pub spot_price:u64, pub mark_price:u64 }
#[event] pub struct PositionOpened { pub owner:Pubkey, pub margin:Pubkey, pub market:Pubkey, pub position:Pubkey, pub side:Side, pub shares:u64, pub entry_price:u64, pub opened_at:i64 }
#[event] pub struct PositionModified { pub owner:Pubkey, pub market:Pubkey, pub position:Pubkey }
#[event] pub struct PositionClosed { pub owner:Pubkey, pub market:Pubkey, pub position:Pubkey, pub pnl:i64 }
#[event] pub struct Deleveraged { pub owner:Pubkey, pub market:Pubkey, pub position:Pubkey, pub closed_shares:u64 }
#[event] pub struct Liquidated { pub owner:Pubkey, pub keeper:Pubkey, pub penalty:u64 }
#[event] pub struct Pledged { pub owner:Pubkey, pub margin:Pubkey, pub asset:Pubkey, pub pledge_kind:String, pub amount:u64 }
#[event] pub struct Unpledged { pub owner:Pubkey, pub margin:Pubkey, pub asset:Pubkey }
#[event] pub struct ParlayPlaced { pub ticket:Pubkey, pub owner:Pubkey, pub stake:u64, pub potential_payout:u64, pub legs:Vec<Leg> }
#[event] pub struct ParlayLegSettled { pub ticket:Pubkey, pub leg_index:u8, pub state:LegState }
#[event] pub struct ParlayCashedOut { pub ticket:Pubkey, pub owner:Pubkey, pub amount:u64 }
#[event] pub struct ParlayClaimed { pub ticket:Pubkey, pub owner:Pubkey, pub amount:u64 }
#[event] pub struct OutcomeProposed { pub market:Pubkey, pub creator:Pubkey, pub outcome:Outcome }
#[event] pub struct OutcomeDisputed { pub market:Pubkey, pub disputer:Pubkey }
#[event] pub struct MarketResolved { pub market:Pubkey, pub outcome:Outcome }
#[event] pub struct Redeemed { pub market:Pubkey, pub owner:Pubkey, pub yes_burned:u64, pub no_burned:u64, pub usdc_out:u64 }
#[event] pub struct VaultDeposit { pub owner:Pubkey, pub amount:u64, pub shares:u64 }
#[event] pub struct VaultWithdraw { pub owner:Pubkey, pub amount:u64, pub shares:u64 }
#[event] pub struct MarginAccountOpened { pub owner:Pubkey, pub margin:Pubkey }
#[event] pub struct MarginDeposit { pub owner:Pubkey, pub margin:Pubkey, pub amount:u64 }
#[event] pub struct MarginWithdrawal { pub owner:Pubkey, pub margin:Pubkey, pub amount:u64 }
