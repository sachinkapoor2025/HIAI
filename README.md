# HAI — Human AI Interface

Secure Human–AI Interface with an independent Governance Layer.

AI never receives permanent credentials. Humans authorize work. Governance decides. The Execution Broker performs approved operations and returns results only.

## Zones

1. **Human Interface** — Next.js on AWS Amplify
2. **Governance Layer** — deterministic API, policy engine, broker, kill switch
3. **AI Execution Interface** — isolated runtime that can only ask Governance

## Local start

```bash
npm install
npm test
npm run dev
```

Open http://localhost:3000, create the operator, enroll MFA, then create a task.

## AWS

- Human UI: Amplify Hosting
- Backend: SAM in `infra/template.yaml`
- CI/CD: `.github/workflows/ci.yml` and `.github/workflows/deploy.yml`

Declare the GitHub, Amplify, and SAM parameters listed in [docs/PARAMETERS.md](docs/PARAMETERS.md).

## Security documents

- [Architecture](docs/ARCHITECTURE.md)
- [Threat model](docs/THREAT_MODEL.md)
- [Trust boundaries](docs/TRUST_BOUNDARIES.md)
- [Data flow](docs/DATA_FLOW.md)
- [API](docs/API.md)
- [Database](docs/DATABASE.md)
- [Security tests](docs/SECURITY_TESTING.md)
- [Roadmap](docs/ROADMAP.md)
