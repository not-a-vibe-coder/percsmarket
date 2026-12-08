#!/bin/sh
# Build (SBF v0) and deploy the program to devnet as an upgradeable program.
# Keys live outside the repo:
#   DEPLOYER_KEYPAIR  (default ~/.config/percsmarket/devnet-deployer.json): pays and becomes upgrade authority
#   target/deploy/percsmarket-keypair.json: the program id keypair
#   BUFFER_KEYPAIR (optional): resume an interrupted deploy into its existing buffer
#     (rebuild the keypair from the seed phrase the CLI prints on failure)
set -e
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"
root=$(cd "$(dirname "$0")/.." && pwd)
deployer=${DEPLOYER_KEYPAIR:-$HOME/.config/percsmarket/devnet-deployer.json}
rpc=${SOLANA_RPC_URL:-https://api.devnet.solana.com}
cd "$root"
cargo build-sbf --manifest-path programs/percsmarket/Cargo.toml --sbf-out-dir target/deploy
program_id=$(solana-keygen pubkey target/deploy/percsmarket-keypair.json)
echo "program $program_id, deployer $(solana-keygen pubkey "$deployer"), balance $(solana -u "$rpc" balance -k "$deployer")"
buffer=${BUFFER_KEYPAIR:+--buffer $BUFFER_KEYPAIR}
# shellcheck disable=SC2086
solana program deploy -u "$rpc" -k "$deployer" $buffer \
  --program-id target/deploy/percsmarket-keypair.json \
  --with-compute-unit-price 10000 --max-sign-attempts 30 --use-rpc \
  target/deploy/percsmarket.so
solana program show -u "$rpc" -k "$deployer" "$program_id"
