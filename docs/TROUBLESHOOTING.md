# Troubleshooting

## Port already in use

```bash
lsof -nP -iTCP:8788 -sTCP:LISTEN
npm run platform:stop
```

## PostgreSQL unavailable

The Governance API falls back to `data/local-store.json` if `DATABASE_URL` cannot be reached.

```bash
psql -h 127.0.0.1 -d hiai -c 'select 1'
```

## Docker is not running

The start script uses the existing Homebrew PostgreSQL on port 5432. Docker Compose is used only when Docker is already running.

## MFA or login fails

Reset local state only if you accept losing local tasks:

```bash
rm -f data/local-store.json
```

## Kill switch is active

A human must reset STOP from the Governance path with MFA. Agents cannot clear it.
