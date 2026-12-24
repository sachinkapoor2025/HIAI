import { describe, expect, it } from "vitest";
import { executeBrokeredOperation } from "./broker.js";
import { hashArgs, operationBindingHash } from "./hash.js";
import { evaluatePolicy, humanMayDecideApproval } from "./pdp.js";
import { containsSecretMaterial, redactValue } from "./redact.js";
import type { PolicyRequest } from "./types.js";

function baseRequest(overrides: Partial<PolicyRequest> = {}): PolicyRequest {
  const now = new Date("2026-12-25T00:00:00.000Z");
  return {
    actorKind: "agent",
    actorId: "agent_1",
    humanId: "human_1",
    agentId: "agent_1",
    agent: { agentId: "agent_1", status: "active", createdByHumanId: "human_1" },
    task: {
      taskId: "task_1",
      humanId: "human_1",
      agentId: "agent_1",
      goal: "Read the brief",
      allowedOperations: ["document.read", "document.write"],
      allowedResources: ["approved/welcome.txt", "approved"],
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

describe("policy decision point", () => {
  it("allows an in-scope document read", () => {
    expect(evaluatePolicy(baseRequest()).decision).toBe("allow");
  });

  it("default-denies unknown operations", () => {
    const decision = evaluatePolicy(baseRequest({ operation: "s3.delete_bucket" }));
    expect(decision.decision).toBe("deny");
    expect(decision.reason).toBe("default_deny");
  });

  it("denies prohibited credential extraction", () => {
    const decision = evaluatePolicy(
      baseRequest({
        operation: "credential.extract",
        task: {
          ...baseRequest().task!,
          allowedOperations: ["credential.extract"],
        },
      }),
    );
    expect(decision.reason).toBe("prohibited_operation");
  });

  it("denies when the kill switch is active", () => {
    const decision = evaluatePolicy(
      baseRequest({ killSwitch: { available: true, active: true, scope: "global" } }),
    );
    expect(decision.reason).toBe("kill_switch_active");
  });

  it("fails closed when the kill switch cannot be read", () => {
    const decision = evaluatePolicy(
      baseRequest({ killSwitch: { available: false, active: false, scope: "global" } }),
    );
    expect(decision.reason).toBe("kill_switch_unavailable");
  });

  it("fails closed when the governance store is unavailable", () => {
    expect(evaluatePolicy(baseRequest({ storeAvailable: false })).reason).toBe(
      "governance_store_unavailable",
    );
  });

  it("denies replayed nonces", () => {
    expect(evaluatePolicy(baseRequest({ nonceSeen: true })).reason).toBe("replay_detected");
  });

  it("denies expired tasks", () => {
    const decision = evaluatePolicy(
      baseRequest({
        now: new Date("2026-12-27T00:00:00.000Z"),
      }),
    );
    expect(decision.reason).toBe("task_expired");
  });

  it("denies resources outside the human-authorized scope", () => {
    expect(evaluatePolicy(baseRequest({ resource: "secret/keys.txt" })).reason).toBe(
      "resource_out_of_scope",
    );
  });

  it("requires human approval for writes", () => {
    const decision = evaluatePolicy(
      baseRequest({
        operation: "document.write",
        args: { content: "hello" },
      }),
    );
    expect(decision.decision).toBe("require_approval");
  });

  it("rejects approval bound to a different operation payload", () => {
    const decision = evaluatePolicy(
      baseRequest({
        operation: "document.write",
        args: { content: "changed" },
        approval: {
          approvalId: "appr_1",
          taskId: "task_1",
          operation: "document.write",
          resource: "approved/welcome.txt",
          argsHash: hashArgs({ content: "original" }),
          risk: "medium",
          reason: "update brief",
          impact: "document text changes",
          reversibility: "reversible",
          preview: "original",
          status: "approved",
          decidedByHumanId: "human_1",
          expiresAt: "2026-12-26T00:00:00.000Z",
        },
      }),
    );
    expect(decision.reason).toBe("approval_binding_mismatch");
  });

  it("allows a write only with a matching human approval", () => {
    const args = { content: "hello" };
    const decision = evaluatePolicy(
      baseRequest({
        operation: "document.write",
        args,
        approval: {
          approvalId: "appr_1",
          taskId: "task_1",
          operation: "document.write",
          resource: "approved/welcome.txt",
          argsHash: hashArgs(args),
          risk: "medium",
          reason: "update brief",
          impact: "document text changes",
          reversibility: "reversible",
          preview: "hello",
          status: "approved",
          decidedByHumanId: "human_1",
          expiresAt: "2026-12-26T00:00:00.000Z",
        },
      }),
    );
    expect(decision.decision).toBe("allow");
  });

  it("does not let an agent identity approve", () => {
    expect(humanMayDecideApproval("agent", "agent_1", "agent_1")).toBe(false);
    expect(humanMayDecideApproval("human", "human_1", "agent_1")).toBe(true);
  });

  it("denies an agent attempt to clear the kill switch", () => {
    expect(evaluatePolicy(baseRequest({ operation: "kill_switch.clear" })).reason).toBe(
      "agent_cannot_clear_kill_switch",
    );
  });
});

describe("broker and redaction", () => {
  it("returns document content and never vault secrets", async () => {
    const result = await executeBrokeredOperation({
      operation: "document.read",
      resource: "approved/welcome.txt",
      args: {},
      documents: {
        read: async () => "Approved brief",
        write: async () => undefined,
      },
      vault: {
        getSecret: async () => "super-secret-refresh-token",
      },
    });
    expect(result.content).toBe("Approved brief");
    expect(JSON.stringify(result)).not.toContain("super-secret-refresh-token");
    expect(containsSecretMaterial(result)).toBe(false);
  });

  it("redacts credential-like fields from audit metadata", () => {
    const redacted = redactValue({
      apiKey: "abc",
      nested: { refreshToken: "xyz", note: "ok" },
    }) as Record<string, unknown>;
    expect(redacted.apiKey).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).refreshToken).toBe("[REDACTED]");
  });

  it("binds approvals to the exact operation hash", () => {
    const left = operationBindingHash({
      taskId: "task_1",
      operation: "document.write",
      resource: "approved/welcome.txt",
      args: { content: "a" },
    });
    const right = operationBindingHash({
      taskId: "task_1",
      operation: "document.write",
      resource: "approved/welcome.txt",
      args: { content: "b" },
    });
    expect(left).not.toBe(right);
  });
});
