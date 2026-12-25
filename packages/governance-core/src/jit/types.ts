import type { RiskLevel } from "../types.js";

export const JIT_POLICY = {
  maxRequestTtlMs: 15 * 60_000,
  maxGrantTtlMs: 15 * 60_000,
  defaultReadGrantTtlMs: 60_000,
  defaultWriteGrantTtlMs: 5 * 60_000,
  minGrantTtlMs: 5_000,
  maxUsesCap: 10,
  defaultReadMaxUses: 1,
  defaultWriteMaxUses: 1,
  agentSessionTtlMs: 15 * 60_000,
} as const;

export type AgentCredentialStatus = "active" | "revoked";
export type JitRequestStatus = "pending" | "approved" | "denied" | "expired" | "revoked" | "granted";
export type GrantStatus = "active" | "expired" | "revoked" | "exhausted";
export type ApprovalDecisionValue = "approve" | "reject";
export type RevocationTarget = "grant" | "request" | "agent" | "task" | "agent_session";

export interface AgentCredentialRecord {
  credentialId: string;
  agentId: string;
  secretHash: string;
  status: AgentCredentialStatus;
  createdAt: string;
  rotatedAt?: string;
}

export interface AgentSessionRecord {
  sessionId: string;
  agentId: string;
  issuedAt: string;
  expiresAt: string;
  revokedAt?: string;
}

export interface AgentAuthContext {
  authenticated: boolean;
  agentId: string | null;
  sessionId: string | null;
  method: "bearer_session" | "legacy_header" | "none";
  reason?: string;
}

export interface JitScope {
  operations: string[];
  resources: string[];
  argsHash?: string;
}

export interface JitAccessRequest {
  requestId: string;
  agentId: string;
  humanId: string;
  taskId: string;
  scope: JitScope;
  args: Record<string, unknown>;
  justification: string;
  requestedTtlMs: number;
  maxUses: number;
  nonce: string;
  status: JitRequestStatus;
  requestHash: string;
  risk: RiskLevel;
  requiresApproval: boolean;
  createdAt: string;
  expiresAt: string;
  approvalId?: string;
  grantId?: string;
  decidedByHumanId?: string;
}

export interface HumanApprovalDecision {
  approvalId: string;
  requestId: string;
  requestHash: string;
  taskId: string;
  decision: ApprovalDecisionValue;
  decidedByHumanId: string;
  actorKind: "human";
  mfaVerified: true;
  decidedAt: string;
  reason?: string;
}

export interface AccessGrant {
  grantId: string;
  requestId: string;
  approvalId?: string;
  agentId: string;
  humanId: string;
  taskId: string;
  scope: JitScope;
  issuedAt: string;
  expiresAt: string;
  maxUses: number;
  remainingUses: number;
  status: GrantStatus;
  revokedAt?: string;
  revokedBy?: string;
  revokeReason?: string;
}

export interface GrantUsability {
  ok: boolean;
  reason?: string;
}

export interface RevocationRecord {
  revocationId: string;
  targetType: RevocationTarget;
  targetId: string;
  revokedBy: string;
  reason: string;
  revokedAt: string;
  effectiveImmediately: true;
}

export interface SecurityErrorBody {
  decision: "deny";
  error: string;
  code: string;
  reason: string;
  correlationId: string;
  retryable: false;
}

export type JitAuditEventType =
  | "agent.auth.success"
  | "agent.auth.failure"
  | "jit.request.created"
  | "jit.request.denied"
  | "jit.request.approval_required"
  | "jit.approval.decided"
  | "jit.grant.issued"
  | "jit.grant.used"
  | "jit.grant.denied"
  | "jit.grant.revoked"
  | "jit.grant.expired"
  | "kill_switch.activated"
  | "audit.chain";

export interface JitAuditEvent {
  eventId: string;
  seq: number;
  ts: string;
  eventType: JitAuditEventType | string;
  prevHash: string;
  eventHash: string;
  humanId?: string;
  agentId?: string;
  taskId?: string;
  operation?: string;
  resource?: string;
  decision?: string;
  policyVersion?: string;
  approvalId?: string;
  requestId?: string;
  grantId?: string;
  executionStatus?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentTokenRequest {
  agentId: string;
  secret: string;
}

export interface AgentTokenResponse {
  token: string;
  tokenType: "Bearer";
  agentId: string;
  sessionId: string;
  expiresAt: string;
}

export interface JitRequestCreateBody {
  taskId: string;
  operations: string[];
  resources: string[];
  args?: Record<string, unknown>;
  justification: string;
  requestedTtlMs?: number;
  maxUses?: number;
  nonce: string;
}

export interface JitRequestResponse {
  request: PublicJitRequest;
  grant?: PublicAccessGrant;
}

export interface HumanJitDecideBody {
  decision: ApprovalDecisionValue;
  requestHash: string;
  reason?: string;
}

export interface GrantRevokeBody {
  reason?: string;
}

export interface ExecuteWithGrantBody {
  taskId: string;
  operation: string;
  resource: string;
  args?: Record<string, unknown>;
  nonce: string;
  grantId?: string;
  reason?: string;
}

export interface PublicJitRequest {
  requestId: string;
  agentId: string;
  taskId: string;
  scope: JitScope;
  justification: string;
  status: JitRequestStatus;
  requestHash: string;
  risk: RiskLevel;
  requiresApproval: boolean;
  createdAt: string;
  expiresAt: string;
  approvalId?: string;
  grantId?: string;
}

export interface PublicAccessGrant {
  grantId: string;
  requestId: string;
  agentId: string;
  taskId: string;
  scope: JitScope;
  issuedAt: string;
  expiresAt: string;
  maxUses: number;
  remainingUses: number;
  status: GrantStatus;
}

export interface AuditVerifyResult {
  ok: boolean;
  length: number;
  brokenAt?: number;
  reason?: string;
}
