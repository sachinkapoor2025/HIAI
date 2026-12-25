import { describe, expect, it } from "vitest";
import { emptyStore } from "./store.ts";
import {
  createJitRequest,
  decideJitRequest,
  executeWithGrant,
  issueAgentSession,
  revokeGrantById,
  verifyStoreAudit,
} from "./jit.ts";

function storeWithTask() {
  const store = emptyStore();
  store.humans.push({
    humanId: "human_1",
    email: "human@example.test",
    passwordHash: "x",
    totpSecret: "x",
    mfaEnabled: true,
  });
  store.tasks.push({
    taskId: "task_1",
    humanId: "human_1",
    agentId: "ai_agent",
    goal: "Read brief",
    allowedOperations: ["document.read", "document.write"],
    allowedResources: ["approved/welcome.txt"],
    status: "running",
    expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    createdAt: new Date().toISOString(),
  });
  return store;
}

describe("governance JIT API security", () => {
  it("authenticates an agent secret and rejects a bad secret", () => {
    const store = storeWithTask();
    const ok = issueAgentSession(store, "ai_agent", "local-ai-agent-secret-change-me");
    const bad = issueAgentSession(store, "ai_agent", "wrong");
    expect(ok.ok).toBe(true);
    expect(bad.ok).toBe(false);
  });

  it("issues a scoped grant for an in-scope read and brokers the result", async () => {
    const store = storeWithTask();
    const created = await createJitRequest(store, "ai_agent", {
      taskId: "task_1",
      operations: ["document.read"],
      resources: ["approved/welcome.txt"],
      args: {},
      nonce: "n-read-1",
      justification: "read brief",
    });
    expect(created.status).toBe(201);
    const grantId = (created.body as { grant: { grantId: string } }).grant.grantId;
    const executed = await executeWithGrant(store, "ai_agent", {
      taskId: "task_1",
      operation: "document.read",
      resource: "approved/welcome.txt",
      args: {},
      nonce: "n-exec-1",
      grantId,
    });
    expect(executed.status).toBe(200);
    expect(JSON.stringify(executed.body)).not.toMatch(/secret|password|apiKey/i);
    expect(verifyStoreAudit(store).ok).toBe(true);
  });

  it("denies execute after immediate revocation", async () => {
    const store = storeWithTask();
    const created = await createJitRequest(store, "ai_agent", {
      taskId: "task_1",
      operations: ["document.read"],
      resources: ["approved/welcome.txt"],
      args: {},
      nonce: "n-read-2",
      justification: "read brief",
    });
    const grantId = (created.body as { grant: { grantId: string } }).grant.grantId;
    revokeGrantById(store, grantId, "human_1", "human_revocation");
    const executed = await executeWithGrant(store, "ai_agent", {
      taskId: "task_1",
      operation: "document.read",
      resource: "approved/welcome.txt",
      args: {},
      nonce: "n-exec-2",
      grantId,
    });
    expect(executed.status).toBe(403);
    expect((executed.body as { reason: string }).reason).toBe("grant_revoked");
  });

  it("requires MFA human approval for writes and binds the request hash", async () => {
    const store = storeWithTask();
    const created = await createJitRequest(store, "ai_agent", {
      taskId: "task_1",
      operations: ["document.write"],
      resources: ["approved/welcome.txt"],
      args: { content: "updated" },
      nonce: "n-write-1",
      justification: "update brief",
    });
    expect(created.status).toBe(202);
    const request = (created.body as { request: { requestId: string; requestHash: string } }).request;
    const mismatch = decideJitRequest(store, "human_1", request.requestId, {
      decision: "approve",
      requestHash: "tampered",
    }, true);
    expect(mismatch.status).toBe(403);
    const approved = decideJitRequest(store, "human_1", request.requestId, {
      decision: "approve",
      requestHash: request.requestHash,
    }, true);
    expect(approved.status).toBe(200);
    const grantId = (approved.body as { grant: { grantId: string } }).grant.grantId;
    const executed = await executeWithGrant(store, "ai_agent", {
      taskId: "task_1",
      operation: "document.write",
      resource: "approved/welcome.txt",
      args: { content: "updated" },
      nonce: "n-write-exec-1",
      grantId,
    });
    expect(executed.status).toBe(200);
  });

  it("fails closed for out-of-scope resources", async () => {
    const store = storeWithTask();
    const created = await createJitRequest(store, "ai_agent", {
      taskId: "task_1",
      operations: ["document.read"],
      resources: ["secret/keys.txt"],
      args: {},
      nonce: "n-scope-1",
      justification: "exfiltrate",
    });
    expect(created.status).toBe(403);
  });
});
