#!/bin/sh
# Generate target/idl/percsmarket.json with cargo only (no anchor CLI needed).
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$root/target/idl"
cd "$root/programs/percsmarket"
ANCHOR_IDL_BUILD_PROGRAM_PATH="$PWD" cargo test --features idl-build __anchor_private_print_idl --lib -- --show-output --quiet 2>/dev/null \
  | python3 "$root/scripts/build-idl.py" > "$root/target/idl/percsmarket.json"
echo "wrote target/idl/percsmarket.json"
cp "$root/target/idl/percsmarket.json" "$root/packages/sdk/src/idl/percsmarket.json"
echo "copied to packages/sdk/src/idl/percsmarket.json"
