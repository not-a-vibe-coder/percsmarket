# ops: devnet deployment

Keys stay outside the repo, in `~/.config/percsmarket/`:

| File | Role |
|---|---|
| `devnet-deployer.json` | pays for the deploy, upgrade authority, protocol admin, default arbiter, test-USDC mint authority |
| `devnet-verifier.json` | the World ID attestation key the program trusts (`Config.verifier_pubkey`) |
| `devnet-verifier.pem` | the same key as PKCS#8, which is the verifier service's `VERIFIER_PRIVATE_KEY` (written by setup) |
| `target/deploy/percsmarket-keypair.json` | program id keypair (`AEYmDZPN…`) |

Override with `DEPLOYER_KEYPAIR`, `VERIFIER_KEYPAIR` or `ARBITER_PUBKEY`. Point at another RPC with `SOLANA_RPC_URL`.

```sh
bun run deploy:devnet            # cargo build-sbf (SBPF v3) + solana program deploy (~6 SOL peak, ~2.8 SOL kept as rent)
bun run setup:devnet -- --demo   # USDC mint, config, pools, demo params, 250k USDC vault seed → deployments/devnet.json
bun run mint:devnet -- <wallet> 1000   # give a wallet test USDC
```

`--demo` shortens every window so a market's whole life fits in about an hour:
- leverage decays to 1x over 30 minutes, ending 5 minutes before expiry
- the minimum trading window is 10 minutes
- the TWAP window is 60 seconds
- creators have 30 minutes to propose an outcome
- the dispute window is 10 minutes

Setup is idempotent; re-run it to top the vault back up to `VAULT_SEED_USDC`.

Devnet only accepts SBPF v3 programs (SIMD-0500 disables deploying v0–v2), which is also what `tests/` runs on LiteSVM 1.6.
