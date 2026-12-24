# HAI Architecture

Human-AI Interface with an independent, deterministic Governance Layer.

## Core rule

AI never receives permanent credentials, unrestricted access, or administrator secrets.

AI requests a named operation. Governance independently authorizes it. The Execution Broker performs the operation with vault-held credentials. AI receives only the authorized result.

## Three security zones

```text
+---------------------------+       +------------------------------+       +-----------------------------+
| ZONE A                    |       | ZONE B                       |       | ZONE C                      |
| HUMAN INTERFACE           |       | AI GOVERNANCE LAYER          |       | AI EXECUTION INTERFACE      |
| Internet-facing           |       | Security boundary            |       | Private zone                |
|                           |       |                              |       |                             |
| Auth, MFA, tasks,         | ----> | Identity, PDP/PEP,           | <---- | Models, agents, planning,   |
| approvals, STOP, audit    |       | broker, vault mediation,     |       | tool REQUESTS only          |
|                           |       | kill switch, audit           |       |                             |
+---------------------------+       +------------------------------+       +-----------------------------+
         ^                                      ^                                      |
         |                                      |                                      |
         +---------- no direct HI <-> AI -------+                                      |
                                                |                                      |
                                                +---- AI may call Governance only -----+
```

Zone A never talks to Zone C. Zone C never talks to Zone A, the vault, or production data stores.

## AWS serverless mapping

| Concern | AWS service | Zone |
| --- | --- | --- |
| Human dashboard | AWS Amplify Hosting (Next.js) | A |
| Human identity + MFA | Amazon Cognito | A |
| Human API | API Gateway + Lambda `human-api` | A/B boundary |
| Policy Decision Point | Lambda `governance-pdp` (deterministic, no model) | B |
| Policy Enforcement + Broker | Lambda `execution-broker` | B |
| Kill switch | Lambda `kill-switch` + DynamoDB flag | B |
| Audit trail | DynamoDB `hai-audit` (append-only writes) | B |
| Permanent credentials | AWS Secrets Manager + KMS | B vault |
| Task / policy / approval state | DynamoDB | B |
| AI runtime | Lambda `ai-runtime` in isolated role | C |
| AI identity to Governance | IAM SigV4, audience-bound | C -> B |

## Request path

1. Human authenticates with Cognito MFA and creates a task with explicit operations and resources.
2. Human Interface writes the task through the Human API. AI cannot create its own authority.
3. AI runtime asks Governance to execute `operation` on `resource` for `taskId`.
4. Kill switch is checked first. If active, deny and fail closed.
5. PDP evaluates identity, task binding, policy, scope, expiry, risk, and approval.
6. If allowed, Execution Broker loads the vault secret, performs the operation, and returns a redacted result.
7. Capability records expire or are revoked. AI never sees the secret or a reusable cloud token.
8. Every decision is appended to the audit log without plaintext credentials.

## Independence rules

- Governance is not an LLM and does not share a model with the agent it controls.
- Kill switch is a Governance/Human control. AI cannot clear it.
- Governance failure denies the operation.
- Default deny. Unknown operations are denied.
- High-impact actions require a human approval bound to the exact operation hash.

## What this repository implements now

Phase 1 foundation plus a working security core:

- Deterministic policy engine
- Execution broker path (AI gets results, not secrets)
- Independent kill switch
- Audit redaction
- Human, Governance, and AI dashboards
- AWS SAM backend skeleton
- Amplify hosting config
- GitHub Actions for test and deploy

Later phases add live third-party OAuth connectors, production network isolation (VPC endpoints, mTLS), and adversarial auditor automation.
