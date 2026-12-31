#!/usr/bin/env bash
# Deploy cloudflare/openaw-app to PREVIEW ONLY (aitheros-openaw-preview -> openaw-preview.aitherium.com).
# Reads CLOUDFLARE_API_TOKEN from a mode-600 file into the process environment — never on a CLI arg.
#
# Usage:
#   CF_TOKEN_FILE=/tmp/cf_tok.txt bash scripts/deploy-preview.sh [--dry-run]
# Rollback:
#   CF_TOKEN_FILE=/tmp/cf_tok.txt bash -c 'export CLOUDFLARE_API_TOKEN="$(cat "$CF_TOKEN_FILE")"; wrangler rollback <version-id> --name aitheros-openaw-preview'
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOK_FILE="${CF_TOKEN_FILE:-/tmp/cf_tok.txt}"
WRANGLER_BIN="${WRANGLER_BIN:-wrangler}"

export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-/tmp}"
if [ "${1:-}" = "--dry-run" ]; then
  shift
  cd "$HERE"
  exec "$WRANGLER_BIN" deploy --dry-run "$@"
fi

if [ ! -s "$TOK_FILE" ]; then
  echo "ERROR: token file missing or empty: $TOK_FILE" >&2
  echo "Fetch via: python AitherOS/dev/tools/aither_secret.py CLOUDFLARE_API_TOKEN --to-file $TOK_FILE" >&2
  exit 2
fi

export CLOUDFLARE_API_TOKEN
CLOUDFLARE_API_TOKEN="$(tr -d '\r\n' < "$TOK_FILE")"
cd "$HERE"
exec "$WRANGLER_BIN" deploy --env preview "$@"
