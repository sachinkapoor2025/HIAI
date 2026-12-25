import { describe, expect, it } from "vitest";
import type { IncomingMessage } from "node:http";
import { emptyStore } from "./store.ts";
import {
  authenticateAgentRequest,
  createJitRequest,
  decideJitRequest,
  executeWithGrant,
  issueAgentSession,
  revokeGrantById,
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

function requestWith(headers: Record<string, string>): IncomingMessage {
  return { headers } as IncomingMessage;
}

async function issueReadGrant(store: ReturnType<typeof storeWithTask>, nonce: string) {
  const created = await createJitRequest(store, "ai_agent", {
    taskId: "task_1",
    operations: ["document.read"],
    resources: ["approved/welcome.txt"],
    args: {},
    nonce,
    justification: "read brief",
  });
  return (created.body as { grant: { grantId: string } }).grant.grantId;
}

describe("JIT agent migration enforcement", () => {
  it("rejects a missing agent token", () => {
    const store = storeWithTask();
    const auth = authenticateAgentRequest(requestWith({}), store);
    expect(auth.authenticated).toBe(false);
    expect(auth.reason).toBe("agent_authentication_failed");
  });

  it("rejects an invalid agent token and does not fall back to identity headers", () => {
    const store = storeWithTask();
    const auth = authenticateAgentRequest(
      requestWith({ authorization: "Bearer invalid.token", "x-agent-id": "ai_agent" }),
      store,
    );
    expect(auth.authenticated).toBe(false);
    expect(auth.reason).toBe("agent_authentication_failed");
  });

  it("rejects cross-agent identity impersonation", () => {
    const store = storeWithTask();
    const issued = issueAgentSession(store, "ai_agent", "local-ai-agent-secret-change-me");
    expect(issued.ok).toBe(true);
    const token = (issued.body as { token: string }).token;
    const auth = authenticateAgentRequest(
      requestWith({ authorization: `Bearer ${token}`, "x-agent-id": "hi_agent" }),
      store,
    );
    expect(auth.authenticated).toBe(false);
    expect(auth.reason).toBe("agent_identity_mismatch");
  });

  it("denies AI execution without grantId", async () => {
    const store = storeWithTask();
    const executed = await executeWithGrant(store, "ai_agent", {
      taskId: "task_1",
      operation: "document.read",
      resource: "approved/welcome.txt",
      args: {},
      nonce: "n-missing-grant",
    });
    expect(executed.status).toBe(403);
    expect((executed.body as { reason: string }).reason).toBe("grant_required");
  });

  it("denies execution with an expired grant", async () => {
    const store = storeWithTask();
    const grantId = await issueReadGrant(store, "n-expire-req");
    const grant = store.grants.find((item) => item.grantId === grantId);
    if (grant) grant.expiresAt = new Date(Date.now() - 1_000).toISOString();
    const executed = await executeWithGrant(store, "ai_agent", {
      taskId: "task_1",
      operation: "document.read",
      resource: "approved/welcome.txt",
      args: {},
      nonce: "n-expire-exec",
      grantId,
    });
    expect(executed.status).toBe(403);
    expect((executed.body as { reason: string }).reason).toBe("grant_expired");
  });

  it("denies execution after revocation", async () => {
    const store = storeWithTask();
    const grantId = await issueReadGrant(store, "n-revoke-req");
    revokeGrantById(store, grantId, "human_1", "human_revocation");
    const executed = await executeWithGrant(store, "ai_agent", {
      taskId: "task_1",
      operation: "document.read",
      resource: "approved/welcome.txt",
      args: {},
      nonce: "n-revoke-exec",
      grantId,
    });
    expect(executed.status).toBe(403);
    expect((executed.body as { reason: string }).reason).toBe("grant_revoked");
  });

  it("denies out-of-scope execution against a live grant", async () => {
    const store = storeWithTask();
    const grantId = await issueReadGrant(store, "n-scope-req");
    const executed = await executeWithGrant(store, "ai_agent", {
      taskId: "task_1",
      operation: "document.read",
      resource: "secret/keys.txt",
      args: {},
      nonce: "n-scope-exec",
      grantId,
    });
    expect(executed.status).toBe(403);
    expect((executed.body as { reason: string }).reason).toBe("grant_scope_mismatch");
  });

  it("denies human approval without MFA", async () => {
    const store = storeWithTask();
    const created = await createJitRequest(store, "ai_agent", {
      taskId: "task_1",
      operations: ["document.write"],
      resources: ["approved/welcome.txt"],
      args: { content: "updated" },
      nonce: "n-mfa-req",
      justification: "update brief",
    });
    const request = (created.body as { request: { requestId: string; requestHash: string } }).request;
    const decided = decideJitRequest(
      store,
      "human_1",
      request.requestId,
      { decision: "approve", requestHash: request.requestHash },
      false,
    );
    expect(decided.status).toBe(401);
    expect((decided.body as { reason: string }).reason).toBe("mfa_session_required");
  });
});
