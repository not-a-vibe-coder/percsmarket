# Anchor program

Anchor workspace foundation for the protocol in `BACKEND.md`. `src/state.rs` defines initial account layouts and risk defaults; `src/events.rs` fixes event names/fields for indexer decoding; `src/lib.rs` currently implements config initialization, admin parameter updates, and pause control.

This is not a deployable protocol yet. Market, token, vault, identity, margin, perp, parlay, oracle, resolution, and settlement instructions plus their math and token-account constraints remain to be implemented. The declared ID is the Anchor local development placeholder and must be replaced with the deployment keypair address before publishing. Build the IDL before running indexer ingestion or keeper execution.
