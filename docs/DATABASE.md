# Database Design

Serverless store: Amazon DynamoDB. Local development uses the same record shapes in a local store.

## Tables

### hai-humans
- pk: `humanId`
- email, orgId, role, mfaEnabled, createdAt

### hai-agents
- pk: `agentId`
- status: `active | revoked`
- allowedTaskIds
- createdByHumanId

### hai-tasks
- pk: `taskId`
- humanId, agentId, goal
- allowedOperations[], allowedResources[]
- status: `pending | running | awaiting_approval | stopped | completed | failed`
- expiresAt
- createdAt

### hai-policies
- pk: `policyId`
- version
- defaultEffect: `deny`
- rules[]

### hai-approvals
- pk: `approvalId`
- taskId, operation, resource, argsHash
- risk, reason, impact, reversibility, preview
- status: `pending | approved | rejected | revoked | expired`
- decidedByHumanId
- expiresAt

### hai-capabilities
Internal broker records. Never returned to AI.
- pk: `capabilityId`
- taskId, agentId, operation, resource
- expiresAt, revokedAt, nonce

### hai-kill-switch
- pk: `scope` (`global` or `agent:{id}` or `task:{id}`)
- active: boolean
- activatedByHumanId
- activatedAt
- reason

### hai-connections
- pk: `connectionId`
- provider, displayName
- secretArn
- createdByHumanId
- status

### hai-audit
- pk: `eventId`
- ts, humanId, agentId, taskId
- operation, resource
- decision, policyVersion
- approvalId, executionStatus
- capabilityExpiresAt
- revocation
- metadata (redacted)

### hai-nonces
- pk: `nonce`
- agentId, expiresAt
- used to reject replay

## Access rules

- Human API may read/write human, task, approval, connection metadata, kill switch, audit.
- Governance PDP may read policy, task, approval, agent, kill switch, nonce.
- Execution Broker may read capability records and secret ARNs, and may read Secrets Manager.
- AI runtime may not read these tables directly.
