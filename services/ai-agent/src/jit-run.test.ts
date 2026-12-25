import { describe, expect, it } from "vitest";
import { runGovernedAiTask, type GovernanceAiClient } from "./jit-run.ts";

function client(overrides: Partial<GovernanceAiClient> = {}): GovernanceAiClient {
  return {
    getTask: async () => ({
      status: 200,
      body: {
        taskId: "task_1",
        status: "running",
        goal: "Read brief",
        allowedOperations: ["document.read"],
        allowedResources: ["approved/welcome.txt"],
      },
    }),
    postProtocol: async () => ({ status: 202, body: { accepted: true } }),
    createJitRequest: async () => ({
      status: 201,
      body: {
        decision: "allow",
        request: { requestId: "jit_1", status: "granted", grantId: "grant_1" },
        grant: {
          grantId: "grant_1",
          status: "active",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          remainingUses: 1,
        },
      },
    }),
    getJitRequest: async () => ({
      status: 200,
      body: { request: { requestId: "jit_1", status: "granted", grantId: "grant_1" } },
    }),
    getGrant: async () => ({
      status: 200,
      body: {
        grant: {
          grantId: "grant_1",
          status: "active",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          remainingUses: 1,
        },
      },
    }),
    execute: async (body) => ({
      status: 200,
      body: { decision: "allow", grantId: body.grantId, result: { content: "ok" } },
    }),
    ...overrides,
  };
}

describe("AI agent JIT execution", () => {
  it("requests JIT access and executes with the issued grantId", async () => {
    let executedGrant = "";
    const result = await runGovernedAiTask({
      taskId: "task_1",
      client: client({
        execute: async (body) => {
          executedGrant = String(body.grantId ?? "");
          return { status: 200, body: { decision: "allow", grantId: body.grantId } };
        },
      }),
      plan: async () => [
        { operation: "document.read", resource: "approved/welcome.txt", args: {}, reason: "read" },
      ],
    });
    expect(result.status).toBe(200);
    expect(executedGrant).toBe("grant_1");
  });

  it("does not execute when Governance returns no grantId", async () => {
    let executeCalled = false;
    const result = await runGovernedAiTask({
      taskId: "task_1",
      client: client({
        createJitRequest: async () => ({
          status: 201,
          body: { decision: "allow", request: { requestId: "jit_1", status: "approved" } },
        }),
        execute: async () => {
          executeCalled = true;
          return { status: 200, body: {} };
        },
      }),
      plan: async () => [
        { operation: "document.read", resource: "approved/welcome.txt", args: {}, reason: "read" },
      ],
    });
    expect(executeCalled).toBe(false);
    expect(result.body.reason).toBe("grant_required");
  });

  it("stops when the grant is expired", async () => {
    let executeCalled = false;
    const result = await runGovernedAiTask({
      taskId: "task_1",
      client: client({
        getGrant: async () => ({
          status: 200,
          body: {
            grant: {
              grantId: "grant_1",
              status: "expired",
              expiresAt: new Date(Date.now() - 1_000).toISOString(),
              remainingUses: 1,
            },
          },
        }),
        execute: async () => {
          executeCalled = true;
          return { status: 200, body: {} };
        },
      }),
      plan: async () => [
        { operation: "document.read", resource: "approved/welcome.txt", args: {}, reason: "read" },
      ],
    });
    expect(executeCalled).toBe(false);
    expect(result.body.reason).toBe("grant_expired");
  });

  it("stops when the grant is revoked", async () => {
    const result = await runGovernedAiTask({
      taskId: "task_1",
      client: client({
        getGrant: async () => ({
          status: 200,
          body: {
            grant: {
              grantId: "grant_1",
              status: "revoked",
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
              remainingUses: 0,
            },
          },
        }),
      }),
      plan: async () => [
        { operation: "document.read", resource: "approved/welcome.txt", args: {}, reason: "read" },
      ],
    });
    expect(result.body.reason).toBe("grant_revoked");
  });
});
