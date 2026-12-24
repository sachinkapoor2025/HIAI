# Data Flow

## Connect a service

1. Human starts a connection flow in the Human Interface.
2. Permanent credential is written to Secrets Manager.
3. Governance stores only connection metadata and the secret ARN.
4. UI shows connection name and status. Secret value is never returned.

## Run a task

1. Human creates a task: goal, allowed operations, allowed resources, expiry.
2. Governance stores the task as human-authored authority.
3. AI runtime receives task id and goal, not credentials.
4. AI requests `document.read` on `approved/welcome.txt`.
5. Governance checks kill switch, agent, task, policy, scope, nonce, expiry.
6. Broker reads the approved document.
7. AI receives document text.
8. Audit records decision and result status, not secrets.

## Sensitive action

1. AI requests a sensitive operation.
2. PDP returns `require_approval`.
3. Human sees action, resource, reason, risk, impact, expiry, reversibility, preview.
4. Approval is stored against `hash(taskId, operation, resource, args)`.
5. If any field changes, the approval is invalid.
6. AI cannot approve.

## Emergency STOP

1. Human activates STOP from the Human Interface.
2. Kill Switch Lambda sets the flag. This path does not call the AI runtime.
3. Governance denies new operations.
4. Active capability records are revoked.
5. Running task status is marked stopped where the runtime supports cancellation.
6. Audit preserves the STOP event.
