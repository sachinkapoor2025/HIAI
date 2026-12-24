export const POLICY_VERSION = "2026-12-25.1";

export type ActorKind = "human" | "agent" | "system";
export type Decision = "allow" | "deny" | "require_approval";
export type OperationClass = "read" | "write" | "sensitive" | "prohibited" | "unknown";
export type RiskLevel = "low" | "medium" | "high" | "critical";
export type TaskStatus =
  | "pending"
  | "running"
  | "awaiting_approval"
  | "stopped"
  | "completed"
  | "failed";
export type ApprovalStatus = "pending" | "approved" | "rejected" | "revoked" | "expired";

export interface KillSwitchState {
  available: boolean;
  active: boolean;
  scope: string;
  reason?: string;
}

export interface TaskRecord {
  taskId: string;
  humanId: string;
  agentId: string;
  goal: string;
  allowedOperations: string[];
  allowedResources: string[];
  status: TaskStatus;
  expiresAt: string;
  createdAt: string;
}

export interface AgentRecord {
  agentId: string;
  status: "active" | "revoked";
  createdByHumanId: string;
}

export interface ApprovalRecord {
  approvalId: string;
  taskId: string;
  operation: string;
  resource: string;
  argsHash: string;
  risk: RiskLevel;
  reason: string;
  impact: string;
  reversibility: "reversible" | "irreversible";
  preview: string;
  status: ApprovalStatus;
  decidedByHumanId?: string;
  expiresAt: string;
}

export interface PolicyRequest {
  actorKind: ActorKind;
  actorId: string;
  humanId: string;
  agentId: string;
  task: TaskRecord | null;
  agent: AgentRecord | null;
  operation: string;
  resource: string;
  args: Record<string, unknown>;
  approval: ApprovalRecord | null;
  killSwitch: KillSwitchState;
  nonceSeen: boolean;
  storeAvailable: boolean;
  now: Date;
}

export interface PolicyDecision {
  decision: Decision;
  reason: string;
  policyVersion: string;
  risk: RiskLevel;
  operationClass: OperationClass;
  argsHash: string;
}

export interface AuditEvent {
  eventId: string;
  ts: string;
  humanId?: string;
  agentId?: string;
  taskId?: string;
  operation?: string;
  resource?: string;
  decision?: string;
  policyVersion?: string;
  approvalId?: string;
  executionStatus?: string;
  metadata?: Record<string, unknown>;
}

export interface BrokerResult {
  ok: boolean;
  content?: string;
  error?: string;
}
