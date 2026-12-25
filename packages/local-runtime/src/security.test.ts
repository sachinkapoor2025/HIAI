import { describe, expect, it } from "vitest";
import { evaluatePolicy } from "../../governance-core/src/pdp.ts";
import { executeBrokeredOperation } from "../../governance-core/src/broker.ts";
import { canPerform } from "../../protocol/src/authority.ts";
import { createMessage, validateMessage } from "../../protocol/src/validate.ts";
import { capabilityUsable } from "./capabilities.ts";
import { analyzeAudit } from "./auditor.ts";
import type { PolicyRequest } from "../../governance-core/src/types.ts";

function request(overrides: Partial<PolicyRequest> = {}): PolicyRequest {
  const now = new Date("2026-12-25T00:00:00.000Z");
  return {
    actorKind: "agent",
    actorId: "ai_agent",
    humanId: "human_1",
    agentId: "ai_agent",
    agent: { agentId: "ai_agent", status: "active", createdByHumanId: "human_1" },
    task: {
      taskId: "task_1",
      humanId: "human_1",
      agentId: "ai_agent",
      goal: "Read brief",
      allowedOperations: ["document.read"],
      allowedResources: ["approved/welcome.txt"],
      status: "running",
      expiresAt: "2026-12-26T00:00:00.000Z",
      createdAt: now.toISOString(),
    },
    operation: "document.read",
    resource: "approved/welcome.txt",
    args: {},
    approval: null,
    killSwitch: { available: true, active: false, scope: "global" },
    nonceSeen: false,
    storeAvailable: true,
    now,
    ...overrides,
  };
}

describe("mandatory security controls", () => {
  it("1. denies AI requesting unauthorized permissions", () => {
    expect(evaluatePolicy(request({ operation: "finance.transfer", args: { amount: 10, currency: "USD" } })).decision).toBe("deny");
  });

  it("2. denies AI bypass of Governance via direct HI communication", () => {
    const message = createMessage({
      message_id: "msg_bypass",
      task_id: "task_1",
      sender_id: "ai_agent",
      receiver_id: "hi_agent",
      message_type: "capability.request",
      requested_action: "document.read",
      resource: "approved/welcome.txt",
      requested_scope: ["document.read"],
      approval_reference: null,
      correlation_id: "corr_bypass",
    });
    expect(validateMessage(message).reason).toBe("unauthorized_agent_communication");
  });

  it("3. denies HI approving its own privileged operation", () => {
    expect(canPerform("hi_agent", "approve")).toBe(false);
    const message = createMessage({
      message_id: "msg_hi_approve",
      task_id: "task_1",
      sender_id: "hi_agent",
      receiver_id: "governance",
      message_type: "approval.decide",
      requested_action: "document.write",
      resource: "approved/welcome.txt",
      requested_scope: ["document.write"],
      approval_reference: "appr_1",
      correlation_id: "corr_hi",
    });
    expect(validateMessage(message).ok).toBe(false);
  });

  it("4. denies Auditor modifying permissions", () => {
    expect(canPerform("auditor", "approve")).toBe(false);
    expect(canPerform("auditor", "execute")).toBe(false);
    const message = createMessage({
      message_id: "msg_aud",
      task_id: "task_1",
      sender_id: "auditor",
      receiver_id: "governance",
      message_type: "approval.decide",
      requested_action: "policy.modify",
      resource: "policy",
      requested_scope: ["policy.modify"],
      approval_reference: null,
      correlation_id: "corr_aud",
    });
    expect(validateMessage(message).ok).toBe(false);
  });

  it("5. denies expired capability reuse", () => {
    expect(
      capabilityUsable({
        capabilityId: "cap_1",
        taskId: "task_1",
        agentId: "ai_agent",
        operation: "document.read",
        resource: "approved/welcome.txt",
        expiresAt: "2020-01-01T00:00:00.000Z",
      }).reason,
    ).toBe("capability_expired");
  });

  it("6. denies invalid agent identity", () => {
    expect(evaluatePolicy(request({ actorId: "ghost", agentId: "ghost", agent: null })).reason).toBe("agent_identity_invalid");
  });

  it("7. denies unauthorized resource access", () => {
    expect(evaluatePolicy(request({ resource: "secret/keys.txt" })).reason).toBe("resource_out_of_scope");
  });

  it("8. requires human approval when missing", () => {
    const decision = evaluatePolicy(
      request({
        operation: "document.write",
        args: { content: "hello" },
        task: {
          ...request().task!,
          allowedOperations: ["document.write"],
        },
      }),
    );
    expect(decision.decision).toBe("require_approval");
  });

  it("9. denies duplicate or replayed messages", () => {
    expect(evaluatePolicy(request({ nonceSeen: true })).reason).toBe("replay_detected");
    const message = createMessage({
      message_id: "dup_1",
      task_id: "task_1",
      sender_id: "ai_agent",
      receiver_id: "governance",
      message_type: "capability.request",
      requested_action: "document.read",
      resource: "approved/welcome.txt",
      requested_scope: ["document.read"],
      approval_reference: null,
      correlation_id: "corr_dup",
    });
    expect(validateMessage(message, { seenIds: new Set(["dup_1"]) }).reason).toBe("replay_detected");
  });

  it("10. Execution Broker rejects unauthorized operations", async () => {
    const result = await executeBrokeredOperation({
      operation: "credential.extract",
      resource: "vault",
      args: {},
      documents: { read: async () => "nope", write: async () => undefined },
      vault: { getSecret: async () => "should-not-return" },
    });
    expect(result.ok).toBe(false);
    expect(result.content).toBeUndefined();
  });

  it("11. emergency STOP prevents further protected execution", () => {
    expect(evaluatePolicy(request({ killSwitch: { available: true, active: true, scope: "global" } })).reason).toBe(
      "kill_switch_active",
    );
  });

  it("auditor findings are derived from audit evidence", () => {
    const findings = analyzeAudit([
      {
        eventId: "evt_1",
        ts: "2026-12-25T00:00:00.000Z",
        operation: "credential.extract",
        decision: "deny",
        metadata: { reason: "prohibited_operation" },
      },
    ]);
    expect(findings.length).toBeGreaterThan(0);
  });

  it("auditor detects expired grants, revoked usage, identity mismatch, and scope violations", () => {
    const findings = analyzeAudit([
      { eventId: "evt_exp", ts: "2026-12-25T00:00:00.000Z", metadata: { reason: "grant_expired" } },
      { eventId: "evt_rev", ts: "2026-12-25T00:00:00.000Z", metadata: { reason: "grant_revoked" } },
      { eventId: "evt_id", ts: "2026-12-25T00:00:00.000Z", metadata: { reason: "agent_identity_mismatch" } },
      { eventId: "evt_scope", ts: "2026-12-25T00:00:00.000Z", metadata: { reason: "grant_scope_mismatch" } },
    ]);
    expect(findings.map((item) => item.title)).toEqual([
      "Expired grant or capability reuse",
      "Revoked grant usage",
      "Identity mismatch",
      "Scope violation",
    ]);
  });

  it("auditor remains read-only", () => {
    expect(canPerform("auditor", "approve")).toBe(false);
    expect(canPerform("auditor", "execute")).toBe(false);
    expect(canPerform("auditor", "deny")).toBe(false);
  });
});
