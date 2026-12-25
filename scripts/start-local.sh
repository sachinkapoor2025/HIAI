```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

mkdir -p .local

# --------------------------------------------------
# Network configuration
# --------------------------------------------------
export BIND_HOST=127.0.0.1
export ALLOWED_ORIGIN=http://localhost:3001

# --------------------------------------------------
# Service configuration
# --------------------------------------------------
export GOVERNANCE_URL=http://127.0.0.1:8788
export AI_AGENT_URL=http://127.0.0.1:8791
export AGENT_AUTH_REQUIRE_TOKEN=true

# --------------------------------------------------
# Local AI configuration
# --------------------------------------------------
export HAI_MODEL_PROVIDER=ollama
export OLLAMA_URL=http://127.0.0.1:11434
export OLLAMA_MODEL=qwen2.5:7b

# --------------------------------------------------
# Database configuration
# Docker PostgreSQL: host 5434 -> container 5432
# --------------------------------------------------
export DATABASE_URL="${DATABASE_URL:-postgres://hiai:hiai@127.0.0.1:5434/hiai}"

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    echo "Checking PostgreSQL container..."
    docker compose up -d postgres
else
    echo "Docker unavailable. Using existing DATABASE_URL."
fi

# --------------------------------------------------
# Check Ollama
# --------------------------------------------------
if ! command -v ollama >/dev/null 2>&1; then
    echo "WARNING: Ollama is not installed or not in PATH."
else
    if ! curl -fsS "$OLLAMA_URL/api/tags" >/dev/null 2>&1; then
        echo "WARNING: Ollama server is not responding."
        echo "Start Ollama before using the AI Agent."
    else
        echo "Ollama is available."
    fi
fi

# --------------------------------------------------
# Start services
# --------------------------------------------------
start_service() {
    local name="$1"
    local workspace="$2"
    local log="$3"
    local pidfile="$4"

    if [[ -f "$pidfile" ]] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
        echo "$name already running (PID $(cat "$pidfile"))"
        return
    fi

    echo "Starting $name..."
    npm run start --workspace="$workspace" > "$log" 2>&1 &
    echo $! > "$pidfile"
}

start_service "Governance API" "@hiai/governance-api" ".local/governance.log" ".local/governance.pid"
start_service "HI Agent" "@hiai/hi-agent" ".local/hi.log" ".local/hi.pid"
start_service "AI Agent" "@hiai/ai-agent" ".local/ai.log" ".local/ai.pid"
start_service "Auditor" "@hiai/auditor" ".local/auditor.log" ".local/auditor.pid"

# --------------------------------------------------
# Frontend
# --------------------------------------------------
if [[ -f ".local/web.pid" ]] && kill -0 "$(cat ".local/web.pid")" 2>/dev/null; then
    echo "Frontend already running (PID $(cat .local/web.pid))"
else
    echo "Starting frontend..."
    npm run dev:web > .local/web.log 2>&1 &
    echo $! > .local/web.pid
fi

# --------------------------------------------------
# Platform information
# --------------------------------------------------
echo ""
echo "=========================================="
echo " HIAI LOCAL PLATFORM"
echo "=========================================="
echo "UI           http://localhost:3001"
echo "Governance   http://127.0.0.1:8788/health"
echo "HI Agent     http://127.0.0.1:8790/health"
echo "AI Agent     http://127.0.0.1:8791/health"
echo "Auditor      http://127.0.0.1:8792/health"
echo "Ollama       $OLLAMA_URL"
echo "Model        $OLLAMA_MODEL"
echo "Database     $DATABASE_URL"
echo "=========================================="
```
