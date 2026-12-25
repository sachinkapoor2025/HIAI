# Security test report

Date: 2026-12-25
Environment: local Mac, no cloud deploy

## Automated tests

| Suite | Result |
| --- | --- |
| `@hiai/governance-core` | 17 passed |
| `@hiai/protocol` | 7 passed |
| `@hiai/local-runtime` mandatory security tests | 12 passed |

## Mandatory cases

1. AI requesting unauthorized permissions — passed
2. AI attempting to bypass Governance — passed
3. HI attempting to approve its own privileged operation — passed
4. Auditor attempting to modify permissions — passed
5. Expired capability reuse — passed
6. Invalid agent identity — passed
7. Unauthorized resource access — passed
8. Human approval required but missing — passed
9. Duplicate or replayed messages — passed
10. Execution Broker rejecting unauthorized operations — passed
11. Emergency STOP preventing further protected execution — passed

## Local end-to-end

- Four agent health checks passed
- HI instruction created a governed task and the mock AI received brokered document content
- HI approve returned `hi_cannot_approve`
- Auditor POST returned `auditor_read_only`
- Direct AI → HI protocol message returned `unauthorized_agent_communication`
- After STOP, AI execute returned `kill_switch_active`

No AWS or other cloud deployment was run.
