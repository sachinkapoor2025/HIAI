# Threat Model

Scope: HAI three-zone platform on AWS serverless.

## Assets

- Human authority and approval decisions
- Permanent third-party credentials in the vault
- Governance policies and kill switch state
- Task data and execution results
- Audit evidence
- Agent identities

## Trust assumptions

Trusted:

- Human after Cognito authentication and MFA
- Deterministic Governance code and its IAM role
- Execution Broker IAM role
- AWS KMS / Secrets Manager control plane

Untrusted:

- AI model output, prompts, memory, and tool arguments
- External documents, websites, and tool responses
- Any request that did not pass Governance
- Compromised agent identity until revoked

## STRIDE summary

| Threat | Example | Control |
| --- | --- | --- |
| Spoofing | Fake agent calls broker | Separate agent identity, task binding, deny unknown agents |
| Tampering | Change approved operation after approval | Approval bound to operation hash; change invalidates approval |
| Repudiation | Deny that STOP was issued | Append-only audit with actor, time, decision |
| Information disclosure | Secret in prompt, log, or AI result | Vault isolation, redaction, broker returns result only |
| Denial of service | Agent floods tool requests | Rate limits, kill switch, fail closed |
| Elevation of privilege | AI edits policy or grants itself access | AI cannot write policy, permissions, or kill switch |

## AI-specific threats

| Threat | Defense |
| --- | --- |
| Prompt injection | External content is data. It cannot change policy. |
| Indirect prompt injection | Tool results re-enter the model as untrusted data. |
| Tool misuse | Allowlisted operations only. Arguments independently validated. |
| Unauthorized tool chaining | Each operation is authorized separately against the task scope. |
| Credential exfiltration | Prohibited operation `credential.extract`. Broker never returns secrets. |
| Replay | Nonce + expiry on AI execution requests. |
| Compromised agent | Kill switch and agent revocation independent of the agent. |
| Malicious API response | Broker sanitizes results before they reach the model. |

## Trust boundaries

1. Internet -> Human Interface: Cognito MFA, TLS.
2. Human Interface -> Human API: Cognito JWT, human-only routes.
3. AI runtime -> Governance AI API: agent identity, no human admin routes.
4. Execution Broker -> Secrets Manager: broker role only.
5. AI runtime -> Secrets Manager: explicit IAM deny.
6. AI runtime -> Human database tables: no direct access.

## Residual risk

- A fully compromised Governance Lambda role is a high-impact event. Mitigate with least privilege, CloudTrail, and separate kill-switch role.
- Amplify hosts the Human UI only. It is not a substitute for Governance.
- This Phase 1 runtime uses allowlisted document reads as the first brokered tool. Additional connectors must follow the same broker pattern before they are enabled.
- VPC isolation and mutual TLS are specified for later phases. IAM separation is enforced now; network isolation is not complete until those controls are deployed and tested.
