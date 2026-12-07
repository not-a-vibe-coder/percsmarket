use anchor_lang::prelude::*;

#[error_code]
pub enum PercsmarketError {
    #[msg("Protocol is paused")] Paused,
    #[msg("Unauthorized")] Unauthorized,
    #[msg("Invalid risk parameter configuration")] InvalidRiskParams,
    #[msg("Market is not trading")] MarketNotTrading,
    #[msg("Market cutoff has passed")] PastCutoff,
    #[msg("Price is outside the permitted band")] PriceOutOfBand,
    #[msg("Insufficient margin")] InsufficientMargin,
    #[msg("Position exceeds leverage cap")] ExceedsLeverageCap,
    #[msg("Market open-interest cap exceeded")] OiCapExceeded,
    #[msg("Market skew cap exceeded")] SkewCapExceeded,
    #[msg("Account is healthy")] AccountHealthy,
    #[msg("Account is not over-levered")] NotOverLevered,
    #[msg("Parlay contains correlated legs")] CorrelatedLegs,
    #[msg("Duplicate parlay leg")]
    DuplicateLeg,
    #[msg("Too many parlay legs")] TooManyLegs,
    #[msg("Payout cap exceeded")] PayoutCapExceeded,
    #[msg("Vault exposure cap exceeded")] ExposureCapExceeded,
    #[msg("Parlay ticket is pledged")] TicketPledged,
    #[msg("Oracle update is stale")] StaleOracle,
    #[msg("Oracle confidence interval is too wide")] OracleConfidence,
    #[msg("Oracle feed does not match market")] WrongFeed,
    #[msg("Resolution window is closed")] WindowClosed,
    #[msg("Arithmetic overflow")] MathOverflow,
    #[msg("Invalid attestation")] InvalidAttestation,
}
