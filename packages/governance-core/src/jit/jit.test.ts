import { describe, expect, it } from "vitest";
import { hashArgs } from "../hash.js";
import { authenticateAgentCredential, authenticateAgentSession, authenticateLegacyAgentHeader, hashAgentSecret } from "./auth.js";
import { appendAuditEvent, verifyAuditChain } from "./audit-chain.js";
import { evaluateJitRequest, humanMayDecideJit } from "./evaluate.js";
import { consumeGrant, grantUsable, revokeGrant } from "./grants.js";
import { jitRequestHash, scopeCoversOperation } from "./scope.js";
import type { AccessGrant, JitAccessRequest, JitAuditEvent } from "./types.js";
import type { TaskRecord } from "../types.js";

const now = new Date("2026-12-25T00:00:00.000Z");

function task(overrides: Partial<TaskRecord> = {}): TaskRecord {
  return {
    taskId: "task_1",
    humanId: "human_1",
    agentId: "ai_agent",
    goal: "Read brief",
    allowedOperations: ["document.read", "document.write"],
    allowedResources: ["approved/welcome.txt"],
    status: "running",
    expiresAt: "2026-12-26T00:00:00.000Z",
    createdAt: now.toISOString(),
    ...overrides,
  };
}

function baseEval(overrides: Partial<Parameters<typeof evaluateJitRequest>[0]> = {}) {
  return evaluateJitRequest({
    actorKind: "agent",
    actorId: "ai_agent",
    agentId: "ai_agent",
    humanId: "human_1",
    task: task(),
    agent: { agentId: "ai_agent", status: "active", createdByHumanId: "human_1" },
    scope: { operations: ["document.read"], resources: ["approved/welcome.txt"] },
    args: {},
    approval: null,
    killSwitch: { available: true, active: false, scope: "global" },
    nonceSeen: false,
    storeAvailable: true,
    now,
    ...overrides,
  });
}

function grant(overrides: Partial<AccessGrant> = {}): AccessGrant {
  return {
    grantId: "grant_1",
    requestId: "req_1",
    agentId: "ai_agent",
    humanId: "human_1",
    taskId: "task_1",
    scope: { operations: ["document.read"], resources: ["approved/welcome.txt"], argsHash: hashArgs({}) },
    issuedAt: now.toISOString(),
    expiresAt: "2026-12-25T00:01:00.000Z",
    maxUses: 1,
    remainingUses: 1,
    status: "active",
    ...overrides,
  };
}

function request(overrides: Partial<JitAccessRequest> = {}): JitAccessRequest {
  return {
    requestId: "req_1",
    agentId: "ai_agent",
    humanId: "human_1",
    taskId: "task_1",
    scope: { operations: ["document.write"], resources: ["approved/welcome.txt"] },
    args: { content: "hello" },
    justification: "update brief",
    requestedTtlMs: 60_000,
    maxUses: 1,
    nonce: "nonce_1",
    status: "pending",
    requestHash: "hash_1",
    risk: "medium",
    requiresApproval: true,
    createdAt: now.toISOString(),
    expiresAt: "2026-12-25T00:15:00.000Z",
    ...overrides,
  };
}

describe("agent authentication", () => {
  it("accepts a valid agent secret and rejects a wrong secret", () => {
    const secretHash = hashAgentSecret("correct-secret");
    const credential = {
      credentialId: "cred_1",
      agentId: "ai_agent",
      secretHash,
      status: "active" as const,
      createdAt: now.toISOString(),
    };
    expect(
      authenticateAgentCredential({
        agentId: "ai_agent",
        secret: "correct-secret",
        credential,
        agentStatus: "active",
      }).authenticated,
    ).toBe(true);
    expect(
      authenticateAgentCredential({
        agentId: "ai_agent",
        secret: "wrong-secret",
        credential,
        agentStatus: "active",
      }).reason,
    ).toBe("agent_authentication_failed");
  });

  it("fails closed for revoked agents and expired sessions", () => {
    expect(
      authenticateAgentCredential({
        agentId: "ai_agent",
        secret: "x",
        credential: {
          credentialId: "cred_1",
          agentId: "ai_agent",
          secretHash: hashAgentSecret("x"),
          status: "revoked",
          createdAt: now.toISOString(),
        },
        agentStatus: "revoked",
      }).authenticated,
    ).toBe(false);

    expect(
      authenticateAgentSession({
        session: {
          sessionId: "sess_1",
          agentId: "ai_agent",
          issuedAt: now.toISOString(),
          expiresAt: "2026-12-24T00:00:00.000Z",
        },
        now,
      }).reason,
    ).toBe("agent_session_expired");
  });

  it("does not treat a missing legacy header as authenticated", () => {
    expect(
      authenticateLegacyAgentHeader({ agentId: "", agentStatus: "active", allowLegacy: true }).reason,
    ).toBe("agent_identity_required");
    expect(
      authenticateLegacyAgentHeader({ agentId: "ai_agent", agentStatus: "active", allowLegacy: false }).authenticated,
    ).toBe(false);
  });
});

describe("JIT request evaluation", () => {
  it("allows an in-scope read request", () => {
    expect(baseEval().decision).toBe("allow");
  });

  it("requires human approval for writes", () => {
    const decision = baseEval({
      scope: { operations: ["document.write"], resources: ["approved/welcome.txt"] },
      args: { content: "hello" },
    });
    expect(decision.decision).toBe("require_approval");
  });

  it("fails closed when the store or kill switch cannot be verified", () => {
    expect(baseEval({ storeAvailable: false }).reason).toBe("governance_store_unavailable");
    expect(baseEval({ killSwitch: { available: false, active: false, scope: "global" } }).reason).toBe(
      "kill_switch_unavailable",
    );
  });

  it("denies scope outside the human-authorized task", () => {
    expect(
      baseEval({
        scope: { operations: ["document.read"], resources: ["secret/keys.txt"] },
      }).reason,
    ).toBe("resource_out_of_scope");
  });

  it("denies prohibited operations even if requested", () => {
    expect(
      baseEval({
        scope: { operations: ["credential.extract"], resources: ["approved/welcome.txt"] },
        task: task({ allowedOperations: ["credential.extract"] }),
      }).reason,
    ).toBe("prohibited_operation");
  });
});

describe("human approval", () => {
  it("requires an MFA human and rejects agent self-approval", () => {
    expect(
      humanMayDecideJit({
        actorKind: "agent",
        actorId: "ai_agent",
        agentId: "ai_agent",
        mfaVerified: true,
        request: request(),
        presentedHash: "hash_1",
        now,
      }).reason,
    ).toBe("ai_cannot_approve");

    expect(
      humanMayDecideJit({
        actorKind: "human",
        actorId: "human_1",
        agentId: "ai_agent",
        mfaVerified: false,
        request: request(),
        presentedHash: "hash_1",
        now,
      }).reason,
    ).toBe("mfa_session_required");
  });

  it("binds the decision to the request hash", () => {
    expect(
      humanMayDecideJit({
        actorKind: "human",
        actorId: "human_1",
        agentId: "ai_agent",
        mfaVerified: true,
        request: request(),
        presentedHash: "tampered",
        now,
      }).reason,
    ).toBe("request_hash_mismatch");
  });

  it("accepts an MFA human decision for a pending matching request", () => {
    expect(
      humanMayDecideJit({
        actorKind: "human",
        actorId: "human_1",
        agentId: "ai_agent",
        mfaVerified: true,
        request: request(),
        presentedHash: "hash_1",
        now,
      }).ok,
    ).toBe(true);
  });
});

describe("grants expiry and revocation", () => {
  it("denies expired, revoked, exhausted, and mismatched grants", () => {
    expect(grantUsable(grant({ expiresAt: "2026-12-24T00:00:00.000Z" }), now).reason).toBe("grant_expired");
    expect(grantUsable(revokeGrant(grant(), "human_1", "stop", now), now).reason).toBe("grant_revoked");
    expect(grantUsable(consumeGrant(grant()), now).reason).toBe("grant_exhausted");
    expect(grantUsable(grant(), now, { agentId: "hi_agent" }).reason).toBe("grant_agent_mismatch");
  });

  it("invalidates access immediately after revocation", () => {
    const live = grant();
    expect(grantUsable(live, now).ok).toBe(true);
    const revoked = revokeGrant(live, "human_1", "human_revocation", now);
    expect(grantUsable(revoked, now).ok).toBe(false);
    expect(revoked.remainingUses).toBe(0);
  });

  it("enforces explicit grant scope", () => {
    expect(scopeCoversOperation(grant().scope, "document.read", "approved/welcome.txt", {})).toBe(true);
    expect(scopeCoversOperation(grant().scope, "document.write", "approved/welcome.txt", { content: "x" })).toBe(false);
    expect(scopeCoversOperation(grant().scope, "document.read", "secret/keys.txt", {})).toBe(false);
  });
});

describe("tamper-evident audit chain", () => {
  it("verifies an intact chain and detects mutation", () => {
    const chain: JitAuditEvent[] = [];
    appendAuditEvent(chain, {
      eventId: "evt_1",
      ts: now.toISOString(),
      eventType: "jit.request.created",
      decision: "allow",
      metadata: { apiKey: "should-redact" },
    });
    appendAuditEvent(chain, {
      eventId: "evt_2",
      ts: now.toISOString(),
      eventType: "jit.grant.issued",
      grantId: "grant_1",
    });
    expect(verifyAuditChain(chain).ok).toBe(true);
    expect(chain[1].metadata?.apiKey).toBe("[REDACTED]");

    chain[0] = { ...chain[0], decision: "deny" };
    expect(verifyAuditChain(chain).ok).toBe(false);
    expect(verifyAuditChain(chain).reason).toBe("audit_event_hash_mismatch");
  });

  it("keeps hashes stable after JSON persistence of optional fields", () => {
    const chain: JitAuditEvent[] = [];
    appendAuditEvent(chain, {
      eventId: "evt_json",
      ts: now.toISOString(),
      eventType: "jit.grant.issued",
      grantId: "grant_1",
      humanId: undefined,
      metadata: { reason: "ok" },
    });
    const persisted = JSON.parse(JSON.stringify(chain)) as JitAuditEvent[];
    expect(verifyAuditChain(persisted).ok).toBe(true);
  });

  it("binds request hashes so a changed payload cannot reuse approval", () => {
    const left = jitRequestHash({
      agentId: "ai_agent",
      taskId: "task_1",
      scope: { operations: ["document.write"], resources: ["approved/welcome.txt"] },
      args: { content: "a" },
      requestedTtlMs: 60_000,
      maxUses: 1,
      nonce: "n1",
    });
    const right = jitRequestHash({
      agentId: "ai_agent",
      taskId: "task_1",
      scope: { operations: ["document.write"], resources: ["approved/welcome.txt"] },
      args: { content: "b" },
      requestedTtlMs: 60_000,
      maxUses: 1,
      nonce: "n1",
    });
    expect(left).not.toBe(right);
  });
});
