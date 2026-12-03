# Security policy

## Scope

This policy covers the Percsmarket Anchor program, the TypeScript SDK, the verifier/keeper/indexer services and the frontend. Pyth, World ID, Helius, Supabase and wallets are outside the project's control.

## Reporting

Do not open a public issue for a suspected vulnerability. Use GitHub's private vulnerability reporting on this repository with a concise description and reproduction steps. Reports are acknowledged within 48 hours.

Please do not access other users' funds or data, disrupt live services, or submit transactions against deployed programs without authorization.

## Main attack surfaces

- Leverage, margin and liquidation math (bad debt, rounding direction, overflow).
- TWAP/mark manipulation and oracle checks (feed id, publish window, confidence).
- Cross-collateral haircuts and `remaining_accounts` validation in health checks.
- Parlay payout, cash-out pricing and vault exposure caps.
- World ID attestation replay and `HumanPass` uniqueness.
- Creator-market resolution, dispute bonds and arbiter powers.
