#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p .local
export BIND_HOST=127.0.0.1
export ALLOWED_ORIGIN=http://localhost:3000
export GOVERNANCE_URL=http://127.0.0.1:8788
export AI_AGENT_URL=http://127.0.0.1:8791
export DATABASE_URL="${DATABASE_URL:-postgres://127.0.0.1:5432/hiai}"

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  docker compose up -d postgres
  export DATABASE_URL="postgres://hiai:hiai@127.0.0.1:5433/hiai"
fi

if command -v psql >/dev/null 2>&1; then
  createdb -h 127.0.0.1 hiai >/dev/null 2>&1 || true
fi

npm run start --workspace=@hiai/governance-api > .local/governance.log 2>&1 &
echo $! > .local/governance.pid
npm run start --workspace=@hiai/hi-agent > .local/hi.log 2>&1 &
echo $! > .local/hi.pid
npm run start --workspace=@hiai/ai-agent > .local/ai.log 2>&1 &
echo $! > .local/ai.pid
npm run start --workspace=@hiai/auditor > .local/auditor.log 2>&1 &
echo $! > .local/auditor.pid
npm run dev:web > .local/web.log 2>&1 &
echo $! > .local/web.pid

echo "HAI local platform starting on localhost"
echo "UI           http://localhost:3000"
echo "Governance   http://127.0.0.1:8788/health"
echo "HI Agent     http://127.0.0.1:8790/health"
echo "AI Agent     http://127.0.0.1:8791/health"
echo "Auditor      http://127.0.0.1:8792/health"
