# Security Testing Strategy

A control is not complete until a test proves it.

## Required automated tests

- Default deny for unknown operations
- Prohibited operations: credential extract, policy modify, privilege escalate
- AI cannot approve its own request
- Approval invalidated when operation, resource, or args change
- Kill switch blocks new operations
- Kill switch cannot be cleared by an agent identity
- Broker result contains no secret material
- Audit redacts credential-like fields
- Replay of the same nonce is denied
- Expired task is denied
- Resource outside task scope is denied
- Governance store failure denies the request

## Later tests

- Prompt injection against policy mutation
- Cognito MFA enforcement
- IAM deny from AI role to Secrets Manager
- Amplify UI cannot call AI runtime directly
- Emergency revocation under load
