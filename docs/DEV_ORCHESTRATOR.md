# Development Orchestrator Contracts

The development orchestrator is a control plane inside the existing Governance API. It is not a second Governance service. Runtime JIT execution and development tasks share identity, MFA, default-deny, and emergency stop, but they do not share queues or worktree locks.

The cycle starts **paused**. A human MFA session must resume it.

## Worktree authority

| Agent | Worktree | Branch |
| --- | --- | --- |
| Governance | `/Users/sachinkapoor/Projects/HIAI-governance` | `feature/governance-jit` |
| HI Agent | `/Users/sachinkapoor/Projects/HIAI-hi-agent` | `feature/hi-agent-approvals` |
| AI Agent | `/Users/sachinkapoor/Projects/HIAI-ai-agent` | `feature/ai-agent-jit` |
| Auditor | `/Users/sachinkapoor/Projects/HIAI-auditor` | `feature/auditor-jit` |

`/Users/sachinkapoor/Projects/HIAI` and `main` are read-only. Two agents cannot hold the same worktree lock. Writes outside the assigned worktree are denied. The orchestrator never merges `main` and never deploys.

## Agent authentication

Development routes reuse `POST /v1/agents/auth/token` and `Authorization: Bearer <agent-session>`. Invalid tokens fail closed.

## Governance routes

| Method | Path | Caller | Purpose |
| --- | --- | --- | --- |
| GET | `/v1/dev/status` | Human MFA or Auditor | Cycle, queue, locks, budgets, health |
| POST | `/v1/dev/findings` | Auditor | Record an evidence-based finding |
| GET | `/v1/dev/assignments/current` | Assigned agent | Current task for that agent |
| POST | `/v1/dev/tasks/{id}/submit` | AI Agent | Investigation, tests, optional patch summary |
| POST | `/v1/dev/tasks/{id}/review` | Auditor | Independent review verdict |
| POST | `/v1/human/dev/pause` | Human MFA | Pause the cycle |
| POST | `/v1/human/dev/resume` | Human MFA | Resume the cycle |
| POST | `/v1/human/dev/stop` | Human MFA | Emergency development stop |
| POST | `/v1/human/dev/approvals/{id}/decide` | Human MFA | Approve or reject a sensitive change |

## Authorization

- Default deny.
- HI, AI, and Auditor cannot approve.
- Auditor cannot accept its own review.
- Sensitive changes require MFA human approval bound to `requestHash`.
- Runtime STOP pauses development and releases locks.
- Accepted work may become a reviewable pull request proposal only.

## Persistence

Development state is stored in `hai_dev_state`, separate from runtime `hai_state`. Runtime records are not reset.
