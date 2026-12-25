import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import {
  authenticateAgentCredential,
  authenticateAgentSession,
  authenticateLegacyAgentHeader,
  consumeGrant,
  evaluateJitRequest,
  executeBrokeredOperation,
  grantUsable,
  hashArgs,
  humanMayDecideJit,
  JIT_POLICY,
  newId,
  plannedGrantTtl,
  plannedMaxUses,
  publicGrant,
  publicRequest,
  requestOpen,
  revokeGrant,
  scopeCoversOperation,
  securityError,
  securityErrorStatus,
  appendAuditEvent,
  verifyAuditChain,
  jitRequestHash,
} from "../../../packages/governance-core/src/index.ts";
import type { ApprovalRecord } from "../../../packages/governance-core/src/types.ts";
import type {
  AccessGrant,
  AgentAuthContext,
  JitAccessRequest,
  JitAuditEvent,
} from "../../../packages/governance-core/src/jit/types.ts";
import { hashAgentSecret } from "../../../packages/governance-core/src/jit/auth.ts";
import { localSecretFor } from "./agent-secrets.ts";
import type { LocalStore } from "./store.ts";

const SESSION_KEY = process.env.SESSION_SIGNING_KEY ?? "local-dev-only-change-me";

export function agentTokenRequired(): boolean {
  return process.env.AGENT_AUTH_REQUIRE_TOKEN !== "false";
}

export function audit(
  store: LocalStore,
  event: Omit<JitAuditEvent, "eventId" | "ts" | "seq" | "prevHash" | "eventHash" | "eventType"> & { eventType?: string },
) {
  return appendAuditEvent(store.audit, {
    ...event,
    eventId: newId("evt"),
    ts: new Date().toISOString(),
    eventType: event.eventType ?? "audit.chain",
  });
}

export function migrateAuditChain(store: LocalStore) {
  if (store.audit.length === 0) return;
  if (store.audit.every((event) => event.eventHash && event.prevHash && event.seq)) return;
  const chronological = [...store.audit].reverse();
  store.audit = [];
  for (const event of chronological) {
    appendAuditEvent(store.audit, {
      eventId: event.eventId ?? newId("evt"),
      ts: event.ts ?? new Date().toISOString(),
      eventType: event.eventType ?? "audit.chain",
      humanId: event.humanId,
      agentId: event.agentId,
      taskId: event.taskId,
      operation: event.operation,
      resource: event.resource,
      decision: event.decision,
      policyVersion: event.policyVersion,
      approvalId: event.approvalId,
      requestId: event.requestId,
      grantId: event.grantId,
      executionStatus: event.executionStatus,
      metadata: event.metadata,
    });
  }
}

export function ensureAgentCredentials(store: LocalStore) {
  for (const agent of store.agents) {
    if (store.agentCredentials.some((item) => item.agentId === agent.agentId)) continue;
    const secret = localSecretFor(agent.agentId);
    if (!secret) continue;
    store.agentCredentials.push({
      credentialId: newId("cred"),
      agentId: agent.agentId,
      secretHash: hashAgentSecret(secret),
      status: agent.status === "active" ? "active" : "revoked",
      createdAt: new Date().toISOString(),
    });
  }
}

export function signAgentToken(payload: { kind: "agent"; agentId: string; sessionId: string; exp: number }): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", SESSION_KEY).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function readAgentToken(header?: string): { kind: "agent"; agentId: string; sessionId: string; exp: number } | null {
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7);
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", SESSION_KEY).update(body).digest();
  const actual = Buffer.from(sig, "base64url");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      kind?: string;
      agentId?: string;
      sessionId?: string;
      exp?: number;
    };
    if (payload.kind !== "agent" || !payload.agentId || !payload.sessionId || !payload.exp) return null;
    if (payload.exp < Date.now()) return null;
    return { kind: "agent", agentId: payload.agentId, sessionId: payload.sessionId, exp: payload.exp };
  } catch {
    return null;
  }
}

export function authenticateAgentRequest(req: IncomingMessage, store: LocalStore): AgentAuthContext {
  const header = req.headers.authorization;
  const claimed = String(req.headers["x-agent-id"] ?? req.headers["x-sender-id"] ?? "");
  if (header?.startsWith("Bearer ")) {
    const token = readAgentToken(header);
    if (!token) {
      return { authenticated: false, agentId: null, sessionId: null, method: "none", reason: "agent_authentication_failed" };
    }
    const session = store.agentSessions.find((item) => item.sessionId === token.sessionId) ?? null;
    const agent = store.agents.find((item) => item.agentId === token.agentId) ?? null;
    if (!agent || agent.status !== "active") {
      return { authenticated: false, agentId: token.agentId, sessionId: token.sessionId, method: "none", reason: "agent_identity_invalid" };
    }
    return authenticateAgentSession({
      session,
      claimedAgentId: claimed || token.agentId,
    });
  }
  const agent = store.agents.find((item) => item.agentId === claimed) ?? null;
  return authenticateLegacyAgentHeader({
    agentId: claimed,
    agentStatus: agent?.status ?? null,
    allowLegacy: !agentTokenRequired(),
  });
}

export function issueAgentSession(store: LocalStore, agentId: string, secret: string) {
  const credential = store.agentCredentials.find((item) => item.agentId === agentId) ?? null;
  const agent = store.agents.find((item) => item.agentId === agentId) ?? null;
  const auth = authenticateAgentCredential({
    agentId,
    secret,
    credential,
    agentStatus: agent?.status ?? null,
  });
  if (!auth.authenticated) {
    audit(store, {
      eventType: "agent.auth.failure",
      agentId,
      decision: "deny",
      executionStatus: "blocked",
      metadata: { reason: auth.reason },
    });
    return { ok: false as const, status: securityErrorStatus(auth.reason ?? "agent_authentication_failed"), body: securityError(auth.reason ?? "agent_authentication_failed") };
  }
  const sessionId = newId("asess");
  const expiresAt = new Date(Date.now() + JIT_POLICY.agentSessionTtlMs).toISOString();
  store.agentSessions.unshift({
    sessionId,
    agentId,
    issuedAt: new Date().toISOString(),
    expiresAt,
  });
  const token = signAgentToken({
    kind: "agent",
    agentId,
    sessionId,
    exp: Date.parse(expiresAt),
  });
  audit(store, {
    eventType: "agent.auth.success",
    agentId,
    decision: "allow",
    executionStatus: "agent_authenticated",
    metadata: { sessionId, method: "bearer_session" },
  });
  return {
    ok: true as const,
    status: 200,
    body: { token, tokenType: "Bearer" as const, agentId, sessionId, expiresAt },
  };
}

export async function createJitRequest(
  store: LocalStore,
  agentId: string,
  body: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  const taskId = String(body.taskId ?? "");
  const operations = Array.isArray(body.operations)
    ? (body.operations as unknown[]).map(String)
    : body.operation
      ? [String(body.operation)]
      : [];
  const resources = Array.isArray(body.resources)
    ? (body.resources as unknown[]).map(String)
    : body.resource
      ? [String(body.resource)]
      : [];
  const args = (body.args as Record<string, unknown>) ?? {};
  const nonce = String(body.nonce ?? "");
  const justification = String(body.justification ?? body.reason ?? "JIT access request");
  const task = store.tasks.find((item) => item.taskId === taskId) ?? null;
  const agent = store.agents.find((item) => item.agentId === agentId) ?? null;
  const requiresApprovalGuess = operations.some((operation) => operation !== "document.read");
  const requestedTtlMs = plannedGrantTtl({
    requestedTtlMs: Number(body.requestedTtlMs ?? 0) || (requiresApprovalGuess ? JIT_POLICY.defaultWriteGrantTtlMs : JIT_POLICY.defaultReadGrantTtlMs),
    requiresApproval: requiresApprovalGuess,
  });
  const maxUses = plannedMaxUses(body.maxUses === undefined ? undefined : Number(body.maxUses), requiresApprovalGuess);

  const evaluation = evaluateJitRequest({
    actorKind: "agent",
    actorId: agentId,
    agentId,
    humanId: task?.humanId ?? "",
    task,
    agent,
    scope: { operations, resources },
    args,
    approval: null,
    killSwitch: store.killSwitch,
    nonceSeen: !nonce || store.nonces.includes(nonce),
    storeAvailable: true,
    now: new Date(),
  });

  if (nonce) store.nonces.push(nonce);

  if (evaluation.decision === "deny") {
    audit(store, {
      eventType: "jit.request.denied",
      humanId: task?.humanId,
      agentId,
      taskId,
      operation: operations[0],
      resource: resources[0],
      decision: "deny",
      policyVersion: evaluation.policyVersion,
      executionStatus: "blocked",
      metadata: { reason: evaluation.reason },
    });
    return { status: securityErrorStatus(evaluation.reason), body: securityError(evaluation.reason) };
  }

  const request: JitAccessRequest = {
    requestId: newId("jit"),
    agentId,
    humanId: task?.humanId ?? "",
    taskId,
    scope: evaluation.scope,
    args,
    justification,
    requestedTtlMs,
    maxUses,
    nonce,
    status: evaluation.decision === "require_approval" ? "pending" : "approved",
    requestHash: "",
    risk: evaluation.risk,
    requiresApproval: evaluation.requiresApproval,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + JIT_POLICY.maxRequestTtlMs).toISOString(),
  };
  request.requestHash = jitRequestHash({
    agentId,
    taskId,
    scope: request.scope,
    args,
    requestedTtlMs,
    maxUses,
    nonce,
  });

  if (evaluation.decision === "require_approval" && task) {
    const approval: ApprovalRecord = {
      approvalId: newId("appr"),
      taskId,
      operation: operations[0],
      resource: resources[0],
      argsHash: hashArgs(args),
      risk: evaluation.risk,
      reason: justification,
      impact: "The approved resource will change.",
      reversibility: "reversible",
      preview: JSON.stringify(args),
      status: "pending",
      expiresAt: request.expiresAt,
    };
    request.approvalId = approval.approvalId;
    store.approvals.unshift(approval);
    store.jitRequests.unshift(request);
    task.status = "awaiting_approval";
    audit(store, {
      eventType: "jit.request.approval_required",
      humanId: task.humanId,
      agentId,
      taskId,
      operation: operations[0],
      resource: resources[0],
      decision: "require_approval",
      policyVersion: evaluation.policyVersion,
      approvalId: approval.approvalId,
      requestId: request.requestId,
      executionStatus: "awaiting_approval",
      metadata: { reason: evaluation.reason, requestHash: request.requestHash },
    });
    return {
      status: 202,
      body: {
        decision: "require_approval",
        reason: evaluation.reason,
        approvalId: approval.approvalId,
        request: publicRequest(request),
      },
    };
  }

  const grant = issueGrant(store, request);
  request.status = "granted";
  request.grantId = grant.grantId;
  store.jitRequests.unshift(request);
  audit(store, {
    eventType: "jit.request.created",
    humanId: task?.humanId,
    agentId,
    taskId,
    operation: operations[0],
    resource: resources[0],
    decision: "allow",
    policyVersion: evaluation.policyVersion,
    requestId: request.requestId,
    grantId: grant.grantId,
    executionStatus: "granted",
    metadata: { requestHash: request.requestHash },
  });
  return { status: 201, body: { decision: "allow", request: publicRequest(request), grant: publicGrant(grant) } };
}

export function decideJitRequest(
  store: LocalStore,
  humanId: string,
  requestId: string,
  body: Record<string, unknown>,
  mfaVerified = false,
): { status: number; body: unknown } {
  const request = store.jitRequests.find((item) => item.requestId === requestId) ?? null;
  if (!request) return { status: 404, body: securityError("request_missing", { error: "not_found" }) };
  const allowed = humanMayDecideJit({
    actorKind: "human",
    actorId: humanId,
    agentId: request.agentId,
    mfaVerified,
    request,
    presentedHash: String(body.requestHash ?? ""),
  });
  if (!allowed.ok) {
    audit(store, {
      eventType: "jit.approval.decided",
      humanId,
      agentId: request.agentId,
      taskId: request.taskId,
      requestId,
      decision: "deny",
      executionStatus: "blocked",
      metadata: { reason: allowed.reason },
    });
    return { status: securityErrorStatus(allowed.reason ?? "authorization_denied"), body: securityError(allowed.reason ?? "authorization_denied") };
  }

  const decision = body.decision === "approve" ? "approve" : "reject";
  const approvalId = request.approvalId ?? newId("appr");
  store.jitApprovals.unshift({
    approvalId,
    requestId: request.requestId,
    requestHash: request.requestHash,
    taskId: request.taskId,
    decision,
    decidedByHumanId: humanId,
    actorKind: "human",
    mfaVerified: true,
    decidedAt: new Date().toISOString(),
    reason: body.reason ? String(body.reason) : undefined,
  });

  const legacy = store.approvals.find((item) => item.approvalId === request.approvalId);
  if (legacy) {
    legacy.status = decision === "approve" ? "approved" : "rejected";
    legacy.decidedByHumanId = humanId;
  }

  if (decision === "reject") {
    request.status = "denied";
    request.decidedByHumanId = humanId;
    audit(store, {
      eventType: "jit.approval.decided",
      humanId,
      agentId: request.agentId,
      taskId: request.taskId,
      requestId,
      approvalId,
      decision: "deny",
      executionStatus: "human_decision",
    });
    return { status: 200, body: { request: publicRequest(request) } };
  }

  request.status = "approved";
  request.decidedByHumanId = humanId;
  request.approvalId = approvalId;
  const grant = issueGrant(store, request, approvalId);
  request.status = "granted";
  request.grantId = grant.grantId;
  audit(store, {
    eventType: "jit.approval.decided",
    humanId,
    agentId: request.agentId,
    taskId: request.taskId,
    requestId,
    approvalId,
    grantId: grant.grantId,
    decision: "allow",
    executionStatus: "human_decision",
  });
  return { status: 200, body: { request: publicRequest(request), grant: publicGrant(grant) } };
}

export function syncLegacyApproval(store: LocalStore, approval: ApprovalRecord, humanId: string) {
  const request = store.jitRequests.find((item) => item.approvalId === approval.approvalId);
  if (!request || request.status !== "pending") return;
  if (approval.status === "rejected") {
    request.status = "denied";
    request.decidedByHumanId = humanId;
    return;
  }
  if (approval.status !== "approved") return;
  request.status = "approved";
  request.decidedByHumanId = humanId;
  const grant = issueGrant(store, request, approval.approvalId);
  request.status = "granted";
  request.grantId = grant.grantId;
}

export function revokeGrantById(
  store: LocalStore,
  grantId: string,
  revokedBy: string,
  reason: string,
): { status: number; body: unknown } {
  const grant = store.grants.find((item) => item.grantId === grantId);
  if (!grant) return { status: 404, body: securityError("grant_missing", { error: "not_found" }) };
  const revoked = revokeGrant(grant, revokedBy, reason);
  Object.assign(grant, revoked);
  store.revocations.unshift({
    revocationId: newId("rev"),
    targetType: "grant",
    targetId: grantId,
    revokedBy,
    reason,
    revokedAt: revoked.revokedAt ?? new Date().toISOString(),
    effectiveImmediately: true,
  });
  audit(store, {
    eventType: "jit.grant.revoked",
    humanId: revokedBy.startsWith("human") ? revokedBy : undefined,
    agentId: grant.agentId,
    taskId: grant.taskId,
    grantId,
    decision: "deny",
    executionStatus: "revoked",
    metadata: { reason },
  });
  return { status: 200, body: { grant: publicGrant(grant) } };
}

export function revokeAllActiveGrants(store: LocalStore, revokedBy: string, reason: string) {
  const now = new Date();
  for (const grant of store.grants) {
    if (grant.status === "active") Object.assign(grant, revokeGrant(grant, revokedBy, reason, now));
  }
  for (const request of store.jitRequests) {
    if (request.status === "pending" || request.status === "approved" || request.status === "granted") {
      request.status = "revoked";
    }
  }
  for (const session of store.agentSessions) {
    if (!session.revokedAt) session.revokedAt = now.toISOString();
  }
}

export async function executeWithGrant(
  store: LocalStore,
  agentId: string,
  body: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  const taskId = String(body.taskId ?? "");
  const operation = String(body.operation ?? "");
  const resource = String(body.resource ?? "");
  const args = (body.args as Record<string, unknown>) ?? {};
  const nonce = String(body.nonce ?? "");
  const grantId = String(body.grantId ?? body.capabilityId ?? "");

  if (!nonce || store.nonces.includes(nonce)) {
    audit(store, {
      eventType: "jit.grant.denied",
      agentId,
      taskId,
      operation,
      resource,
      grantId,
      decision: "deny",
      executionStatus: "blocked",
      metadata: { reason: "replay_detected" },
    });
    return { status: 403, body: securityError("replay_detected") };
  }

  if (!grantId) {
    audit(store, {
      eventType: "jit.grant.denied",
      agentId,
      taskId,
      operation,
      resource,
      decision: "deny",
      executionStatus: "blocked",
      metadata: { reason: "grant_required" },
    });
    return { status: 403, body: securityError("grant_required") };
  }

  store.nonces.push(nonce);

  const grant = store.grants.find((item) => item.grantId === grantId) ?? null;
  const usable = grantUsable(grant, new Date(), { agentId, taskId });
  if (!usable.ok || !grant) {
    audit(store, {
      eventType: "jit.grant.denied",
      agentId,
      taskId,
      operation,
      resource,
      grantId,
      decision: "deny",
      executionStatus: "blocked",
      metadata: { reason: usable.reason ?? "grant_missing" },
    });
    return { status: 403, body: securityError(usable.reason ?? "grant_missing") };
  }

  if (!scopeCoversOperation(grant.scope, operation, resource, args)) {
    audit(store, {
      eventType: "jit.grant.denied",
      agentId,
      taskId,
      operation,
      resource,
      grantId,
      decision: "deny",
      executionStatus: "blocked",
      metadata: { reason: "grant_scope_mismatch" },
    });
    return { status: 403, body: securityError("grant_scope_mismatch") };
  }

  const task = store.tasks.find((item) => item.taskId === taskId) ?? null;
  const agent = store.agents.find((item) => item.agentId === agentId) ?? null;
  const request = store.jitRequests.find((item) => item.requestId === grant.requestId) ?? null;
  const open = requestOpen(request);
  if (request && !open.ok && request.status !== "granted" && request.status !== "approved") {
    return { status: 403, body: securityError(open.reason ?? "request_expired") };
  }

  const approval =
    store.approvals.find(
      (item) =>
        item.taskId === taskId &&
        item.operation === operation &&
        item.resource === resource &&
        item.argsHash === hashArgs(args) &&
        item.status === "approved",
    ) ?? null;

  const evaluation = evaluateJitRequest({
    actorKind: "agent",
    actorId: agentId,
    agentId,
    humanId: task?.humanId ?? "",
    task,
    agent,
    scope: { operations: [operation], resources: [resource] },
    args,
    approval,
    killSwitch: store.killSwitch,
    nonceSeen: false,
    storeAvailable: true,
    now: new Date(),
  });

  if (evaluation.decision !== "allow") {
    audit(store, {
      eventType: "jit.grant.denied",
      humanId: task?.humanId,
      agentId,
      taskId,
      operation,
      resource,
      grantId,
      decision: evaluation.decision,
      policyVersion: evaluation.policyVersion,
      executionStatus: "blocked",
      metadata: { reason: evaluation.reason },
    });
    return {
      status: evaluation.decision === "require_approval" ? 202 : securityErrorStatus(evaluation.reason),
      body:
        evaluation.decision === "require_approval"
          ? { decision: "require_approval", reason: evaluation.reason }
          : securityError(evaluation.reason),
    };
  }

  Object.assign(grant, consumeGrant(grant));
  store.capabilities.unshift({
    capabilityId: grant.grantId,
    taskId,
    agentId,
    operation,
    resource,
    expiresAt: grant.expiresAt,
    usedAt: new Date().toISOString(),
  });

  const result = await executeBrokeredOperation({
    operation,
    resource,
    args,
    documents: {
      read: async (key) => store.documents[key] ?? null,
      write: async (key, content) => {
        store.documents[key] = content;
      },
    },
    vault: {
      getSecret: async (connectionId) => store.vault[connectionId] ?? null,
    },
  });

  audit(store, {
    eventType: "jit.grant.used",
    humanId: task?.humanId,
    agentId,
    taskId,
    operation,
    resource,
    grantId,
    decision: "allow",
    executionStatus: result.ok ? "executed" : "failed",
    metadata: { brokerError: result.error, remainingUses: grant.remainingUses },
  });

  return {
    status: result.ok ? 200 : 500,
    body: result.ok
      ? { decision: "allow", grantId, result: { content: result.content } }
      : securityError(result.error ?? "broker_failed", { error: "execution_failed" }),
  };
}

export function verifyStoreAudit(store: LocalStore) {
  return verifyAuditChain(store.audit);
}

function issueGrant(store: LocalStore, request: JitAccessRequest, approvalId?: string): AccessGrant {
  const ttl = plannedGrantTtl(request);
  const grant: AccessGrant = {
    grantId: newId("grant"),
    requestId: request.requestId,
    approvalId,
    agentId: request.agentId,
    humanId: request.humanId,
    taskId: request.taskId,
    scope: request.scope,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + ttl).toISOString(),
    maxUses: request.maxUses,
    remainingUses: request.maxUses,
    status: "active",
  };
  store.grants.unshift(grant);
  audit(store, {
    eventType: "jit.grant.issued",
    humanId: request.humanId,
    agentId: request.agentId,
    taskId: request.taskId,
    requestId: request.requestId,
    grantId: grant.grantId,
    approvalId,
    decision: "allow",
    executionStatus: "granted",
    metadata: { expiresAt: grant.expiresAt, maxUses: grant.maxUses, scope: grant.scope },
  });
  return grant;
}
