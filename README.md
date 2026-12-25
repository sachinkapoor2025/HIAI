# HAI — Human AI Interface

HAI is a local-first Human–AI platform. A human stays in control. An AI agent can do authorized work. An independent Governance layer decides every protected action. An Auditor watches for abuse.

The core rule is simple:

**The AI never receives permanent credentials, unrestricted access, or administrator secrets.**

The AI asks for a specific operation. Governance checks identity, task scope, policy, approval, expiry, and the kill switch. If the request is allowed, the Execution Broker performs the operation and returns only the result.

This repository currently runs on a Mac. GitHub is used for source control. The local-first phase does not deploy to AWS or any other cloud.

## What this application does

1. A human signs in with a password and MFA.
2. The human, or the HI Agent, creates a scoped task such as “read the approved brief.”
3. The AI Agent plans the work with a mock model provider.
4. The AI Agent asks Governance for a capability. It does not call files, vaults, or external services directly.
5. Governance applies default-deny policy in ordinary application code.
6. If the action is allowed, the Execution Broker reads or writes only the approved resource.
7. The AI receives the result, not a token, password, or API key.
8. The Auditor reads the audit trail and reports suspicious activity.
9. The human can approve sensitive actions, reject them, or hit Emergency STOP.

Sensitive writes require human approval bound to the exact operation. Changing the operation invalidates the previous approval. Agents cannot approve their own requests.

## The four agents

These are independent local services, not four chatbots sharing one prompt.

| Agent | Port | Role |
| --- | --- | --- |
| HI Agent | `8790` | Turns a human instruction into a structured, scoped task |
| AI Agent | `8791` | Plans permitted work and requests capabilities from Governance |
| Governance | `8788` | Deterministic policy, broker, approvals, revocation, STOP |
| Auditor | `8792` | Read-only findings from the audit trail |

The Human UI runs at [http://localhost:3000](http://localhost:3000).

### How the agents were created

The project was built in two local stages.

**Stage 1 — security foundation**

- Inspected the empty GitHub repo `sachinkapoor2025/HIAI`
- Wrote the architecture, threat model, trust boundaries, API, and database design
- Implemented `packages/governance-core`:
  - policy decision point
  - operation catalog
  - execution broker
  - secret redaction
- Added a local Governance API with MFA, tasks, approvals, vault metadata, and STOP
- Added Human, Governance, and AI dashboards

**Stage 2 — four independent agents**

- Kept the working Governance core and UI
- Added `packages/protocol` for message validation and the authority matrix
- Added `packages/local-runtime` for HI instruction parsing, the mock model provider, capability expiry, audit analysis, and persistence
- Created four localhost Node services:
  - `services/hi-agent`
  - `services/ai-agent`
  - `services/governance-api`
  - `services/auditor`
- Bound every service to `127.0.0.1`
- Stored local state in PostgreSQL database `hiai`, with JSON fallback
- Extended the UI with HI chat, Auditor findings, and agent activity
- Added the mandatory security tests

Governance is not an LLM. It is application code. The AI Agent currently uses `MockModelProvider` so the full system works without an external API key. A real provider can be added later behind the same interface in `packages/local-runtime/src/provider.ts`.

## Architecture

```text
Human
  |
  v
Human UI  --->  HI Agent  --->  Governance  <---  AI Agent
                                   |
                                   +--> Execution Broker --> approved resource
                                   |
                                   +--> audit trail --> Auditor
```

Direct HI ↔ AI communication is denied. The AI cannot reach the vault. The Auditor cannot approve, grant permissions, or change policy.

Allowed routes:

- Human → HI Agent
- Human → Governance
- HI Agent → Governance
- AI Agent → Governance
- Auditor → Governance

Every inter-agent message carries:

`message_id`, `task_id`, `sender_id`, `receiver_id`, `message_type`, `requested_action`, `resource`, `requested_scope`, `approval_reference`, `timestamp`, `expiry`, `correlation_id`

Receivers reject expired, replayed, unknown, or unauthorized messages.

## Authority

| Role | Request | Approve | Deny | Execute | Observe | Audit |
| --- | --- | --- | --- | --- | --- | --- |
| Human | yes | yes | yes | no | yes | yes |
| HI Agent | yes | no | no | no | yes | no |
| AI Agent | yes | no | no | no | yes | no |
| Governance | no | no | yes | yes, via broker | yes | yes |
| Auditor | no | no | no | no | yes | read-only |

## Repository layout

```text
app/                      Next.js UI
components/               Shared UI shell
packages/governance-core  Deterministic policy engine and broker
packages/protocol         Message schema, validation, authority matrix
packages/local-runtime    HI parser, mock provider, auditor, persistence
services/hi-agent         HI Agent service
services/ai-agent         AI Agent service
services/governance-api   Governance service
services/auditor          Auditor service
scripts/                  Local start and stop
docs/                     Architecture and security documents
```

## Requirements

- macOS
- Node.js 22+
- Local PostgreSQL, or Docker Desktop if you want the Compose database
- No local LLM
- No AWS credentials for local use

## Setup and run

```bash
cd /Users/sachinkapoor/Projects/HIAI
npm install
npm test
npm run platform:start
```

Foreground mode:

```bash
npm run dev
```

Stop:

```bash
npm run platform:stop
```

Then open [http://localhost:3000](http://localhost:3000).

1. Create the operator account.
2. Enroll the TOTP secret in an authenticator.
3. Sign in with password + MFA.
4. Use **HI Agent** to submit an instruction, or create a task on the Human dashboard.
5. Watch Governance decisions, AI results, and Auditor findings.

Health checks:

- Governance: [http://127.0.0.1:8788/health](http://127.0.0.1:8788/health)
- HI Agent: [http://127.0.0.1:8790/health](http://127.0.0.1:8790/health)
- AI Agent: [http://127.0.0.1:8791/health](http://127.0.0.1:8791/health)
- Auditor: [http://127.0.0.1:8792/health](http://127.0.0.1:8792/health)

Copy `.env.example` if you want to override ports or `DATABASE_URL`.

## UI pages

- `/login` — operator setup, password, MFA
- `/` — Human dashboard, tasks, approvals, vault connection, Emergency STOP
- `/hi` — HI Agent conversation
- `/ai` — AI execution results
- `/governance` — policy decisions
- `/auditor` — read-only findings
- `/activity` — four-agent status and validated messages

## Security behavior

- Default deny
- Unknown operations are denied
- AI cannot extract credentials
- AI cannot modify policy
- AI cannot clear the kill switch
- HI and AI cannot approve
- Auditor is read-only
- Expired capabilities cannot be reused
- Replayed messages and nonces are denied
- Broker results are scanned so secrets are not returned
- Governance failure fails closed

Run the tests:

```bash
npm test
```

Current local suites:

- Governance core
- Protocol
- Mandatory cross-agent security cases

See [docs/SECURITY_TEST_REPORT.md](docs/SECURITY_TEST_REPORT.md).

## What is not finished yet

- Real LLM provider
- Live Google Drive, AWS, or other third-party connectors
- Docker Postgres on this Mac, because Docker Desktop was not running; Homebrew PostgreSQL is used instead
- Cloud deployment

AWS SAM, Amplify, and GitHub deploy workflow files remain in the repo from the earlier design, but this local-first phase does not run them.

## Documentation

- [Local macOS setup](docs/LOCAL_MACOS.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Authority matrix](docs/AUTHORITY_MATRIX.md)
- [Protocol](docs/PROTOCOL.md)
- [Threat model](docs/THREAT_MODEL.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [API](docs/API.md)
- [Database](docs/DATABASE.md)

## License and control

Human authority stays independent of the AI. Governance remains the security boundary. The kill switch is a human/Governance control and cannot be cleared by an agent.
