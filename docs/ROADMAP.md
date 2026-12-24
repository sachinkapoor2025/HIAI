# Implementation Roadmap

## Phase 1 — Foundation (this delivery)

- Architecture, threat model, trust boundaries, data flow
- Database and API contracts
- Deterministic Governance core
- Brokered document read
- Kill switch
- Dashboards
- SAM + Amplify + GitHub Actions skeleton
- Security tests for the core controls

## Phase 2 — Identity and Governance

- Cognito MFA in the deployed Human API
- Agent identity issuance and revocation
- Policy versioning

## Phase 3 — Credential security

- Live OAuth connection flows
- Secrets Manager rotation
- Capability expiry jobs

## Phase 4 — AI execution

- Isolated agent runtime
- Additional brokered tools
- Provider-independent model adapter

## Phase 5 — Human Interface

- Full approval UX
- Organization permissions
- Emergency STOP drills

## Phase 6 — Security validation

- Adversarial auditor agent with read-only findings
- Builder agent remediations
- Replay, injection, privilege, isolation tests

## Phase 7 — Deployment hardening

- VPC endpoints, private AI subnets, mTLS
- CloudWatch alarms
- Production Amplify + SAM promotion
