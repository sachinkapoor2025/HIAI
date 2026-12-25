import type { AccessGrant, GrantUsability, JitAccessRequest } from "./types.js";

export function grantUsable(
  grant: AccessGrant | null,
  now = new Date(),
  expected?: { agentId?: string; taskId?: string },
): GrantUsability {
  if (!grant) return { ok: false, reason: "grant_missing" };
  if (expected?.agentId && grant.agentId !== expected.agentId) {
    return { ok: false, reason: "grant_agent_mismatch" };
  }
  if (expected?.taskId && grant.taskId !== expected.taskId) {
    return { ok: false, reason: "grant_task_mismatch" };
  }
  if (grant.status === "revoked" || grant.revokedAt) {
    return { ok: false, reason: "grant_revoked" };
  }
  if (grant.status === "exhausted" || grant.remainingUses <= 0) {
    return { ok: false, reason: "grant_exhausted" };
  }
  if (grant.status === "expired" || Date.parse(grant.expiresAt) <= now.getTime()) {
    return { ok: false, reason: "grant_expired" };
  }
  if (grant.status !== "active") {
    return { ok: false, reason: "grant_inactive" };
  }
  return { ok: true };
}

export function requestOpen(request: JitAccessRequest | null, now = new Date()): GrantUsability {
  if (!request) return { ok: false, reason: "request_missing" };
  if (request.status === "revoked") return { ok: false, reason: "request_revoked" };
  if (request.status === "denied") return { ok: false, reason: "request_denied" };
  if (request.status === "expired" || Date.parse(request.expiresAt) <= now.getTime()) {
    return { ok: false, reason: "request_expired" };
  }
  return { ok: true };
}

export function consumeGrant(grant: AccessGrant, now = new Date()): AccessGrant {
  const remainingUses = grant.remainingUses - 1;
  return {
    ...grant,
    remainingUses,
    status: remainingUses <= 0 ? "exhausted" : grant.status,
    expiresAt: grant.expiresAt,
    issuedAt: grant.issuedAt,
    revokedAt: grant.revokedAt,
  };
}

export function revokeGrant(grant: AccessGrant, revokedBy: string, reason: string, now = new Date()): AccessGrant {
  return {
    ...grant,
    status: "revoked",
    remainingUses: 0,
    revokedAt: now.toISOString(),
    revokedBy,
    revokeReason: reason,
  };
}

export function expireGrantIfNeeded(grant: AccessGrant, now = new Date()): AccessGrant {
  if (grant.status === "active" && Date.parse(grant.expiresAt) <= now.getTime()) {
    return { ...grant, status: "expired" };
  }
  return grant;
}

export function publicGrant(grant: AccessGrant) {
  return {
    grantId: grant.grantId,
    requestId: grant.requestId,
    agentId: grant.agentId,
    taskId: grant.taskId,
    scope: grant.scope,
    issuedAt: grant.issuedAt,
    expiresAt: grant.expiresAt,
    maxUses: grant.maxUses,
    remainingUses: grant.remainingUses,
    status: grant.status,
  };
}

export function publicRequest(request: JitAccessRequest) {
  return {
    requestId: request.requestId,
    agentId: request.agentId,
    taskId: request.taskId,
    scope: request.scope,
    justification: request.justification,
    status: request.status,
    requestHash: request.requestHash,
    risk: request.risk,
    requiresApproval: request.requiresApproval,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    approvalId: request.approvalId,
    grantId: request.grantId,
  };
}
