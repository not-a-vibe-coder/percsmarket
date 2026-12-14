# Creator-pass verifier

Stateless Hono service, mounted at `/verifier` by `services/api`. It signs the ed25519 attestation that the on-chain `register_human` instruction checks, so a wallet can open its `HumanPass` (creator pass). The program only checks the signature, so the verifier decides who gets a pass.

`CREATOR_PASS_MODE` picks the policy:

- `open` (default): `POST /pass {wallet}` returns a pass for that wallet. The nullifier is `sha256("percsmarket:creator-pass:open:v1:" + wallet)`, so each wallet has exactly one pass PDA. Spam protection is the 50 USDC bond, the 100 USDC minimum seed liquidity and the open-markets cap per pass (all on chain), plus a per-IP limit of 10 passes an hour on `/pass`. `/rp-context` and `/verify` return 404.
- `worldid`: World ID 4.0. `POST /rp-context` returns the RP-signed context IDKit needs, and `POST /verify {wallet, result}` checks the IDKit result with World's v4 API (the proof's signal must be the wallet). `/pass` returns 403.

`GET /config` returns `{mode, enabled, app_id, action, environment}`.

Environment: `VERIFIER_PRIVATE_KEY` (PEM Ed25519 key) and `VERIFIER_PUBLIC_KEY` (its base58 key, equal to `config.verifier_pubkey` on chain) in both modes; `ATTESTATION_TTL_SECONDS` (default 300). World ID mode also needs `WORLD_APP_ID`, `WORLD_RP_ID`, `WORLD_RP_SIGNING_KEY`, `WORLD_ENV` and `WORLD_ACTION`. Never commit the signing key.

Response (both modes): `{signature, message, nullifier_hash, valid_until, verifier_pubkey}`. The signature is base64 over the UTF-8 bytes `wallet:0x<64 lowercase hex>:valid_until`, exactly what `register_human` rebuilds. Tests: `bun test` (`test/pass.test.ts` checks this against a port of the program's parser).
