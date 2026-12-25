# API Contract

All Governance failures fail closed. Responses never include permanent credentials.

## Human API

Authenticated with Cognito JWT. MFA required in production.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/auth/setup` | First-run human bootstrap (local) |
| POST | `/v1/auth/login` | Password login |
| POST | `/v1/auth/mfa` | TOTP verification |
| GET | `/v1/human/dashboard` | Tasks, approvals, agents, STOP state |
| POST | `/v1/human/tasks` | Create task with explicit scope |
| POST | `/v1/human/approvals/{id}/decide` | approve or reject |
| POST | `/v1/human/kill-switch` | Activate STOP |
| POST | `/v1/human/kill-switch/reset` | Clear STOP after re-auth |
| GET | `/v1/human/audit` | Redacted audit history |
| POST | `/v1/human/connections` | Store credential in vault, return metadata |
| GET | `/v1/governance/dashboard` | Policy decisions, capabilities, alerts |

## AI API

Authenticated as an agent. No human admin routes.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/v1/agents/auth/token` | Exchange an agent secret for a short-lived session |
| POST | `/v1/jit/requests` | Create a scoped JIT access request |
| GET | `/v1/jit/requests/{id}` | Read own JIT request status |
| GET | `/v1/jit/grants/{id}` | Read own grant metadata |
| POST | `/v1/ai/execute` | Request a brokered operation under a live grant |
| GET | `/v1/ai/tasks/{taskId}` | Task status and prior results |
| POST | `/v1/human/jit/requests/{id}/decide` | MFA human approve or reject |
| POST | `/v1/human/jit/grants/{id}/revoke` | Immediate grant revocation |
| GET | `/v1/audit/verify` | Verify the tamper-evident audit chain |
| GET | `/v1/auditor/jit` | Read-only JIT requests, approvals, grants, executions, revocations |

See [JIT contracts](JIT_CONTRACTS.md) and [development orchestrator contracts](DEV_ORCHESTRATOR.md).

### POST `/v1/ai/execute`

Request:

```json
{
  "taskId": "task_123",
  "operation": "document.read",
  "resource": "approved/welcome.txt",
  "args": {},
  "nonce": "unique-request-id",
  "grantId": "grant_123",
  "reason": "Need the approved brief"
}
```

Allow response:

```json
{
  "decision": "allow",
  "result": { "content": "..." }
}
```

Deny response:

```json
{
  "decision": "deny",
  "reason": "default_deny"
}
```

The AI never receives `secret`, `token`, `apiKey`, `password`, or vault ARNs.
