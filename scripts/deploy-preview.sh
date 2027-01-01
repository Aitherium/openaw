#!/usr/bin/env bash
# Deploy openAW to the Wrangler preview environment (`[env.preview]` in wrangler.toml).
# Accepts an existing CLOUDFLARE_API_TOKEN env var or reads it from a mode-600 file — never on a CLI arg.
#
# Usage:
#   CLOUDFLARE_API_TOKEN=... bash scripts/deploy-preview.sh [--dry-run]
#   CF_TOKEN_FILE=~/.cloudflare/token bash scripts/deploy-preview.sh
# Rollback:
#   wrangler rollback <version-id> --env preview
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOK_FILE="${CF_TOKEN_FILE:-/tmp/cf_tok.txt}"
WRANGLER_BIN="${WRANGLER_BIN:-wrangler}"

if [ ! -f "$HERE/wrangler.toml" ]; then
  echo "ERROR: wrangler.toml not found in $HERE" >&2
  echo "Create it first: cp wrangler.example.toml wrangler.toml" >&2
  exit 2
fi

export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-/tmp}"
if [ "${1:-}" = "--dry-run" ]; then
  shift
  cd "$HERE"
  exec "$WRANGLER_BIN" deploy --env preview --dry-run "$@"
fi

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  if [ ! -s "$TOK_FILE" ]; then
    echo "ERROR: CLOUDFLARE_API_TOKEN is unset and token file is missing or empty: $TOK_FILE" >&2
    echo "Export CLOUDFLARE_API_TOKEN or write it to a 0600 file and pass CF_TOKEN_FILE=/path/to/token." >&2
    exit 2
  fi
  export CLOUDFLARE_API_TOKEN
  CLOUDFLARE_API_TOKEN="$(tr -d '\r\n' < "$TOK_FILE")"
fi

cd "$HERE"
exec "$WRANGLER_BIN" deploy --env preview "$@"
