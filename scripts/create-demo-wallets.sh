#!/bin/bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${1:-$ROOT_DIR/.sandbox/demo-wallets}"
CAST_BIN="${CAST_BIN:-$HOME/.foundry/bin/cast}"

if [ ! -x "$CAST_BIN" ]; then
  CAST_BIN="$(command -v cast || true)"
fi

if [ -z "${CAST_BIN:-}" ] || [ ! -x "$CAST_BIN" ]; then
  echo "cast is required but was not found." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

create_wallet() {
  local role="$1"
  local file="$OUT_DIR/$role.json"

  if [ -f "$file" ]; then
    return
  fi

  "$CAST_BIN" wallet new --json \
    | jq --arg role "$role" '.[0] | {role: $role, address: .address, privateKey: .private_key}' \
    > "$file"

  chmod 600 "$file"
}

create_wallet "demo-payer"
create_wallet "demo-service"

PAYER_ADDRESS="$(jq -r '.address' "$OUT_DIR/demo-payer.json")"
SERVICE_ADDRESS="$(jq -r '.address' "$OUT_DIR/demo-service.json")"

cat <<EOF
Created or reused sandbox wallets in:
  $OUT_DIR

Payer wallet:
  $PAYER_ADDRESS

Service wallet:
  $SERVICE_ADDRESS

Use the service wallet as the gateway recipient:
  TEMPO_RECIPIENT_ADDRESS=$SERVICE_ADDRESS

Use the payer wallet for paid local requests without touching Keychain:
  npm run cli -- hire --gateway http://127.0.0.1:8787 --client mppx --private-key-file $OUT_DIR/demo-payer.json

These files contain disposable testnet private keys and are ignored by git.
EOF
