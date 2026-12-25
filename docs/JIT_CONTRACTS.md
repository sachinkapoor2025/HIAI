# Governance JIT Access Contracts

Governance is the central authority for Just-In-Time access. Agents request. Humans approve. Governance issues scoped grants, verifies every protected operation server-side, and fails closed when verification is impossible.

## Agent authentication

`POST /v1/agents/auth/token`

```json
{ "agentId": "ai_agent", "secret": "agent-secret" }
```

Success:

```json
{
  "token": "<bearer>",
  "tokenType": "Bearer",
  "agentId": "ai_agent",
  "sessionId": "asess_...",
  "expiresAt": "2026-12-25T10:00:00.000Z"
}
```

Protected agent routes accept `Authorization: Bearer <agent-session>`. Production execution requires a Governance-issued agent token. Legacy `x-agent-id` / `x-sender-id` headers are rejected unless `AGENT_AUTH_REQUIRE_TOKEN=false` is set explicitly for a compatibility drill. An invalid Bearer token never falls back to the header.

## JIT request

`POST /v1/jit/requests`

```json
{
  "taskId": "task_123",
  "operations": ["document.read"],
  "resources": ["approved/welcome.txt"],
  "args": {},
  "justification": "Need the approved brief",
  "requestedTtlMs": 60000,
  "maxUses": 1,
  "nonce": "unique-request-id"
}
```

Low-risk in-scope reads may be auto-granted. Writes and sensitive operations return `require_approval`.

## Human approval

`POST /v1/human/jit/requests/{requestId}/decide`

Requires an authenticated MFA human session. Agents cannot approve. The decision is bound to `requestHash`.

```json
{
  "decision": "approve",
  "requestHash": "<hash from the request>",
  "reason": "scope matches the task"
}
```

The existing `POST /v1/human/approvals/{id}/decide` route remains and now issues a JIT grant when the approval is accepted.

## Grants

A grant always includes agent, task, operations, resources, optional args hash, expiry, and remaining uses. Public grant responses never include vault secrets.

`POST /v1/ai/execute` requires `grantId` and verifies a live grant on every call. Missing, expired, revoked, exhausted, mismatched, or out-of-scope grants are denied. Execute still re-runs policy, kill switch, task binding, expiry, revocation, and scope checks.

Auditor read-only JIT snapshot: `GET /v1/auditor/jit` returns requests, approvals, grants, executions, and revocations. Auditor cannot approve, issue grants, revoke, or modify policy.

## Revocation and expiry

- `POST /v1/human/jit/grants/{grantId}/revoke`
- Kill switch revokes active grants and agent sessions immediately
- Expired, revoked, or exhausted grants are denied on the next use

## Errors

Authorization failures use:

```json
{
  "decision": "deny",
  "error": "authorization_denied",
  "code": "grant_revoked",
  "reason": "grant_revoked",
  "correlationId": "corr_...",
  "retryable": false
}
```

## Audit

Every JIT event is appended to a SHA-256 hash chain with `seq`, `prevHash`, and `eventHash`. Metadata is redacted. Verify with `GET /v1/audit/verify` as an MFA human or the Auditor.
