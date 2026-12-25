#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
for name in governance hi ai auditor web; do
  if [[ -f ".local/${name}.pid" ]]; then
    kill "$(cat ".local/${name}.pid")" >/dev/null 2>&1 || true
    rm -f ".local/${name}.pid"
  fi
done
echo "HAI local platform stopped"
