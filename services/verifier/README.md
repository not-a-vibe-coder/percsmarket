# World ID verifier

Stateless Hono service. `POST /verify` accepts `{proof, merkle_root, nullifier_hash, verification_level, wallet}`, posts the proof to `WORLD_ID_VERIFY_URL`, and signs an expiring attestation. The on-chain `HumanPass` PDA is intended to enforce nullifier uniqueness.

Required environment: `WORLD_ID_VERIFY_URL`, `WORLD_APP_ID`, `WORLD_ACTION`, `VERIFIER_PRIVATE_KEY` (PEM Ed25519 key), `VERIFIER_PUBLIC_KEY`, and `CORS_ORIGIN`. `VERIFIER_PORT` defaults to 8788. Never commit the signing key.

Success response: `{signature, message, valid_until, verifier_pubkey}`. Signature is base64. Canonical message bytes are UTF-8 `wallet:nullifier_hash:valid_until` where `valid_until` is Unix seconds. **The on-chain `register_human` instruction must verify exactly these bytes** using the instructions sysvar and the configured verifier key. Cloud API response compatibility must be confirmed against the selected World ID app before production.
