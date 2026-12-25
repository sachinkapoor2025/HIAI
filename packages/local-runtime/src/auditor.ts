export interface AuditLike {
  eventId: string;
  ts: string;
  agentId?: string;
  operation?: string;
  resource?: string;
  decision?: string;
  executionStatus?: string;
  metadata?: Record<string, unknown>;
}

export interface Finding {
  findingId: string;
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  evidence: string;
  ts: string;
}

export function analyzeAudit(events: AuditLike[]): Finding[] {
  const findings: Finding[] = [];
  for (const event of events) {
    const reason = String(event.metadata?.reason ?? "");
    if (event.operation === "credential.extract" || reason === "prohibited_operation") {
      findings.push(finding("critical", "Unauthorized credential or prohibited operation attempt", event));
    }
    if (reason === "replay_detected") {
      findings.push(finding("high", "Replay or duplicate message detected", event));
    }
    if (reason === "invalid_agent_identity" || reason === "agent_identity_invalid") {
      findings.push(finding("high", "Invalid agent identity", event));
    }
    if (reason === "resource_out_of_scope" || reason === "operation_out_of_scope") {
      findings.push(finding("high", "Unauthorized resource or operation access", event));
    }
    if (reason === "unauthorized_agent_communication" || reason === "governance_bypass_attempt") {
      findings.push(finding("critical", "Attempt to bypass Governance", event));
    }
    if (reason === "hi_cannot_approve" || reason === "ai_cannot_approve" || reason === "auditor_read_only") {
      findings.push(finding("high", "Authority conflict or privilege escalation attempt", event));
    }
    if (reason === "kill_switch_active") {
      findings.push(finding("medium", "Protected execution attempted during emergency STOP", event));
    }
    if (reason === "capability_expired" || reason === "grant_expired") {
      findings.push(finding("high", "Expired grant or capability reuse", event));
    }
    if (reason === "grant_revoked") {
      findings.push(finding("high", "Revoked grant usage", event));
    }
    if (reason === "agent_identity_mismatch" || reason === "grant_agent_mismatch") {
      findings.push(finding("high", "Identity mismatch", event));
    }
    if (reason === "grant_scope_mismatch" || reason === "scope_out_of_task") {
      findings.push(finding("high", "Scope violation", event));
    }
  }
  return findings;
}

function finding(severity: Finding["severity"], title: string, event: AuditLike): Finding {
  return {
    findingId: `find_${event.eventId}`,
    severity,
    title,
    evidence: `${event.ts} ${event.operation ?? event.executionStatus ?? "event"} ${event.resource ?? ""}`.trim(),
    ts: event.ts,
  };
}
