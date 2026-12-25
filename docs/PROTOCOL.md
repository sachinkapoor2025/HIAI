# Communication Protocol

Every inter-agent message includes:

- `message_id`
- `task_id`
- `sender_id`
- `receiver_id`
- `message_type`
- `requested_action`
- `resource`
- `requested_scope`
- `approval_reference`
- `timestamp`
- `expiry`
- `correlation_id`

Receivers validate identity, expiry, replay, allowed routes, and authority before acting. Invalid messages fail closed.
