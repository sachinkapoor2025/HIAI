# Authority Matrix

| Role | Request | Approve | Deny | Execute | Observe | Audit |
| --- | --- | --- | --- | --- | --- | --- |
| Human | yes | yes | yes | no | yes | yes |
| HI Agent | yes | no | no | no | yes | no |
| AI Agent | yes | no | no | no | yes | no |
| Governance | no | no | yes | yes, via broker | yes | yes |
| Auditor | no | no | no | no | yes | yes, read-only |

## Allowed communication

- Human → HI Agent
- Human → Governance
- HI Agent → Governance
- Governance → HI Agent
- AI Agent → Governance
- Governance → AI Agent
- Auditor → Governance
- Governance → Auditor
- Human → Auditor

Direct HI ↔ AI communication is denied. Agents cannot grant permissions, approve their own work, or modify audit records.
