#!/usr/bin/env bash
# Deploy cloudflare/openaw-app to PREVIEW ONLY (aitheros-openaw-preview -> openaw-preview.aitherium.com).
# Reads CLOUDFLARE_API_TOKEN from the environment or an explicit mode-600 CF_TOKEN_FILE — never on a CLI arg.
#
# Usage:
#   CLOUDFLARE_API_TOKEN=... bash scripts/deploy-preview.sh [--dry-run]
#   CF_TOKEN_FILE="$HOME/.config/openaw/cf_tok.txt" bash scripts/deploy-preview.sh [--dry-run]
# Rollback:
#   CF_TOKEN_FILE="$HOME/.config/openaw/cf_tok.txt" bash -c 'export CLOUDFLARE_API_TOKEN="$(cat "$CF_TOKEN_FILE")"; wrangler rollback <version-id> --name aitheros-openaw-preview'
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WRANGLER_BIN="${WRANGLER_BIN:-wrangler}"

if [ "${1:-}" = "--dry-run" ]; then
  shift
  cd "$HERE"
  exec "$WRANGLER_BIN" deploy --dry-run "$@"
fi

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  TOK_FILE="${CF_TOKEN_FILE:-}"
  if [ -z "$TOK_FILE" ] || [ ! -s "$TOK_FILE" ]; then
    echo "ERROR: set CLOUDFLARE_API_TOKEN or a readable mode-600 CF_TOKEN_FILE" >&2
    exit 2
  fi
  PERM="$(stat -c '%a' "$TOK_FILE" 2>/dev/null || echo 777)"
  if [ "$PERM" != "600" ] && [ "$PERM" != "400" ]; then
    echo "ERROR: CF_TOKEN_FILE must have mode 600 or 400 (got $PERM): $TOK_FILE" >&2
    exit 2
  fi
  export CLOUDFLARE_API_TOKEN
  CLOUDFLARE_API_TOKEN="$(tr -d '\r\n' < "$TOK_FILE")"
fi

cd "$HERE"
exec "$WRANGLER_BIN" deploy --env preview "$@"
