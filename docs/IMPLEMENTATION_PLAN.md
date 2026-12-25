# Local four-agent implementation plan

## What already works

- Next.js Human, Governance, and AI dashboards with MFA login
- Deterministic policy engine, execution broker, kill switch, and audit redaction
- Local Governance API on port 8788 with a JSON store
- 17 governance-core security tests
- AWS SAM, Amplify, and deploy workflow files exist from the previous phase

## What is missing

- Four independent local agent services
- Shared message protocol and authority matrix
- HI conversation flow
- Mock AI provider with a later LLM adapter boundary
- Independent read-only Auditor
- Localhost-only binding
- Start/stop commands for the full local platform
- The 11 mandatory cross-agent security tests

## Approach

Preserve the existing Governance core, MFA, broker, and UI pages.

Add:

1. `packages/protocol` for message validation and the authority matrix
2. HI Agent, AI Agent, and Auditor services beside the existing Governance API
3. PostgreSQL for local persistence, using Docker Compose when Docker is running, otherwise the Mac's existing local PostgreSQL
4. UI pages for HI chat, Auditor findings, agent status, and message activity
5. Security tests that enforce decisions in code

## Out of scope for this pass

- AWS, SAM, Amplify, IAM, or any cloud deploy
- Real LLM providers
- Redis
- Large local models
