# macOS local setup

This platform runs on the Mac. It does not need AWS credentials.

## Requirements

- Node.js 22+
- PostgreSQL locally, or Docker Desktop for Apple Silicon
- No local LLM

## Start

```bash
cd /Users/sachinkapoor/Projects/HIAI
npm install
npm test
npm run platform:start
```

Or keep processes in the foreground:

```bash
npm run dev
```

## Stop

```bash
npm run platform:stop
```

## Local URLs

- UI: http://localhost:3000
- Governance: http://127.0.0.1:8788/health
- HI Agent: http://127.0.0.1:8790/health
- AI Agent: http://127.0.0.1:8791/health
- Auditor: http://127.0.0.1:8792/health

Services bind to localhost only.
