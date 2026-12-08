# tests

LiteSVM scenario tests for the BACKEND.md §15 must-pass list. The compiled program
(`target/deploy/percsmarket.so`) runs in-process; instructions are built from the IDL in
`@percsmarket/sdk/idl`, and time moves with `env.warp(seconds)`.

| File | Covers |
|---|---|
| `scenarios/identity.test.ts` | replayed attestation, reused nullifier, forged/expired/stolen attestations |
| `scenarios/market.test.ts` | launch, AMM buy/sell, complete sets, LP fees, **TWAP manipulation bound** |
| `scenarios/resolution.test.ts` | creator propose/finalize, dispute/arbitrate bonds, invalid at ½, feed oracle checks |
| `scenarios/perps.test.ts` | leverage cap, IM on withdraw, deleverage grace, liquidation, **no bad debt at resolution** |
| `scenarios/parlay.test.ts` | correlation guard, **parlay lifecycle** (cash-out checked against SDK math), void-leg claim |
| `scenarios/cascade.test.ts` | **cross-collateral cascade**: pledged tokens + ticket, crash, liquidate, seize, cover |

SDK parity runs separately (`cargo test -p percsmarket --test parity` + `packages/sdk/test/parity.test.ts`).

```sh
cargo build-sbf --arch v0 --manifest-path programs/percsmarket/Cargo.toml --sbf-out-dir target/deploy
cd tests && bun test --timeout 120000
```

Without `target/deploy/percsmarket.so` the suites are skipped. CI builds it in the `integration` job.
