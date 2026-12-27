#!/usr/bin/env bash
# Deploy openAW to Cloudflare Workers preview environment (`--env preview`).
# Reads CLOUDFLARE_API_TOKEN from the process environment, or from an explicit
# mode-600/400 token file via CF_TOKEN_FILE — never passed as a CLI argument.
#
# Usage:
#   CLOUDFLARE_API_TOKEN=... bash scripts/deploy-preview.sh [--dry-run]
#   CF_TOKEN_FILE=~/.config/openaw/cf.token bash scripts/deploy-preview.sh
# Rollback:
#   CLOUDFLARE_API_TOKEN=... npx wrangler rollback <version-id> --env preview
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WRANGLER_BIN="${WRANGLER_BIN:-wrangler}"

if [ "${1:-}" = "--dry-run" ]; then
  shift
  cd "$HERE"
  exec "$WRANGLER_BIN" deploy --env preview --dry-run "$@"
fi

if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then
  TOK_FILE="${CF_TOKEN_FILE:-}"
  if [ -z "$TOK_FILE" ] || [ ! -s "$TOK_FILE" ]; then
    echo "ERROR: Set CLOUDFLARE_API_TOKEN in the environment or provide a mode-600/400 token file via CF_TOKEN_FILE." >&2
    exit 2
  fi
  PERMS="$(stat -c '%a' "$TOK_FILE" 2>/dev/null || stat -f '%Lp' "$TOK_FILE" 2>/dev/null || echo '')"
  if [ "$PERMS" != "600" ] && [ "$PERMS" != "400" ]; then
    echo "ERROR: CF_TOKEN_FILE ($TOK_FILE) must have permissions 600 or 400 (got: ${PERMS:-unknown})." >&2
    exit 2
  fi
  CLOUDFLARE_API_TOKEN="$(tr -d '\r\n' < "$TOK_FILE" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
  if [ -z "$CLOUDFLARE_API_TOKEN" ]; then
    echo "ERROR: CF_TOKEN_FILE ($TOK_FILE) is empty." >&2
    exit 2
  fi
  export CLOUDFLARE_API_TOKEN
fi

cd "$HERE"
exec "$WRANGLER_BIN" deploy --env preview "$@"
