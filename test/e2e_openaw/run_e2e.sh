#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
PYTHON_BIN="${REPO_ROOT}/aither-sidecar/.venv/bin/python"

if [[ ! -x "${PYTHON_BIN}" ]]; then
  echo "ERROR: Expected sidecar virtualenv python at ${PYTHON_BIN}" >&2
  exit 1
fi

MODE_ARGS=()
PASS_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --collect-only)
      MODE_ARGS+=("--collect-only")
      shift
      ;;
    --m1-only)
      MODE_ARGS+=("-m" "m1")
      shift
      ;;
    --tier)
      if [[ $# -lt 2 ]]; then
        echo "ERROR: --tier requires an argument (1|2|3|4)" >&2
        exit 2
      fi
      case "$2" in
        1|2|3|4)
          MODE_ARGS+=("-m" "tier$2")
          ;;
        *)
          echo "ERROR: Invalid tier '$2' (expected 1, 2, 3, or 4)" >&2
          exit 2
          ;;
      esac
      shift 2
      ;;
    *)
      PASS_ARGS+=("$1")
      shift
      ;;
  esac
done

export PYTHONDONTWRITEBYTECODE=1
cd "${SCRIPT_DIR}"
exec "${PYTHON_BIN}" -m pytest -c "${SCRIPT_DIR}/pytest.ini" "${MODE_ARGS[@]}" "${PASS_ARGS[@]}"
