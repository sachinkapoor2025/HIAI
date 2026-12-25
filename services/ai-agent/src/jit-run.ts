import { createMessage } from "../../../packages/protocol/src/validate.ts";
import { newId } from "../../../packages/governance-core/src/hash.ts";
import type { PlanStep } from "../../../packages/local-runtime/src/provider.ts";

export interface TaskView {
  taskId: string;
  status: string;
  goal: string;
  allowedOperations?: string[];
  allowedResources?: string[];
  lastResult?: string | null;
}

export interface GrantView {
  grantId: string;
  status: string;
  expiresAt: string;
  remainingUses: number;
}

export interface JitRequestView {
  requestId: string;
  status: string;
  grantId?: string;
  requestHash?: string;
}

export interface GovernanceAiClient {
  getTask(taskId: string): Promise<{ status: number; body: unknown }>;
  postProtocol(message: unknown): Promise<{ status: number; body: unknown }>;
  createJitRequest(body: Record<string, unknown>): Promise<{ status: number; body: unknown }>;
  getJitRequest(requestId: string): Promise<{ status: number; body: unknown }>;
  getGrant(grantId: string): Promise<{ status: number; body: unknown }>;
  execute(body: Record<string, unknown>): Promise<{ status: number; body: unknown }>;
}

export interface AiRunResult {
  status: number;
  body: Record<string, unknown>;
}

const DEFAULT_WAIT_MS = Number(process.env.JIT_APPROVAL_WAIT_MS ?? 120_000);
const POLL_MS = Number(process.env.JIT_APPROVAL_POLL_MS ?? 500);

export async function runGovernedAiTask(input: {
  taskId: string;
  client: GovernanceAiClient;
  plan: (goal: string, operations: string[], resources: string[]) => Promise<PlanStep[]>;
  waitMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<AiRunResult> {
  const now = input.now ?? Date.now;
  const sleep = input.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const taskResponse = await input.client.getTask(input.taskId);
  if (taskResponse.status >= 400) {
    return { status: taskResponse.status, body: { error: "task_unavailable", detail: taskResponse.body } };
  }

  const task = taskResponse.body as TaskView;
  const operations = task.allowedOperations?.length ? task.allowedOperations : ["document.read", "document.write"];
  const resources = task.allowedResources?.length ? task.allowedResources : ["approved/welcome.txt"];
  const plan = await input.plan(String(task.goal ?? ""), operations, resources);
  const step = plan[0];
  if (!step) {
    return { status: 403, body: { decision: "deny", reason: "default_deny" } };
  }

  const protocol = await input.client.postProtocol(
    createMessage({
      message_id: newId("msg"),
      task_id: input.taskId,
      sender_id: "ai_agent",
      receiver_id: "governance",
      message_type: "capability.request",
      requested_action: step.operation,
      resource: step.resource,
      requested_scope: [step.operation],
      approval_reference: null,
      correlation_id: newId("corr"),
    }),
  );
  if (protocol.status >= 400) {
    return { status: protocol.status, body: protocol.body as Record<string, unknown> };
  }

  const requestedTtlMs = step.operation === "document.read" ? 60_000 : 300_000;
  const created = await input.client.createJitRequest({
    taskId: input.taskId,
    operations: [step.operation],
    resources: [step.resource],
    args: step.args,
    justification: step.reason,
    requestedTtlMs,
    maxUses: 1,
    nonce: newId("nonce"),
  });

  if (created.status >= 400) {
    return { status: created.status, body: created.body as Record<string, unknown> };
  }

  const createdBody = created.body as {
    decision?: string;
    request?: JitRequestView;
    grant?: GrantView;
  };
  let grantId = createdBody.grant?.grantId ?? createdBody.request?.grantId ?? "";
  const requestId = createdBody.request?.requestId ?? "";

  if (created.status === 202 || createdBody.decision === "require_approval") {
    const waited = await waitForHumanApproval({
      client: input.client,
      requestId,
      waitMs: input.waitMs ?? DEFAULT_WAIT_MS,
      now,
      sleep,
    });
    if (!waited.ok) {
      return { status: waited.status, body: waited.body };
    }
    grantId = waited.grantId;
  }

  if (!grantId) {
    return { status: 403, body: { decision: "deny", reason: "grant_required" } };
  }

  const grantResponse = await input.client.getGrant(grantId);
  const grant = (grantResponse.body as { grant?: GrantView }).grant;
  if (grantResponse.status >= 400 || !grant) {
    return { status: 403, body: { decision: "deny", reason: "grant_missing" } };
  }
  if (grant.status === "revoked") {
    return { status: 403, body: { decision: "deny", reason: "grant_revoked" } };
  }
  if (grant.status !== "active" || Date.parse(grant.expiresAt) <= now() || grant.remainingUses <= 0) {
    return { status: 403, body: { decision: "deny", reason: grant.status === "expired" ? "grant_expired" : "grant_inactive" } };
  }

  const executed = await input.client.execute({
    taskId: input.taskId,
    operation: step.operation,
    resource: step.resource,
    args: step.args,
    nonce: newId("nonce"),
    grantId,
    reason: step.reason,
  });
  const executeBody = executed.body as { reason?: string; decision?: string };
  if (executeBody.reason === "grant_expired" || executeBody.reason === "grant_revoked") {
    return { status: 403, body: { decision: "deny", reason: executeBody.reason, grantId } };
  }

  return {
    status: executed.status,
    body: {
      agent: "ai_agent",
      plan,
      grantId,
      result: executed.body,
    },
  };
}

async function waitForHumanApproval(input: {
  client: GovernanceAiClient;
  requestId: string;
  waitMs: number;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}): Promise<{ ok: true; grantId: string } | { ok: false; status: number; body: Record<string, unknown> }> {
  if (!input.requestId) {
    return { ok: false, status: 403, body: { decision: "deny", reason: "request_missing" } };
  }
  const deadline = input.now() + input.waitMs;
  while (input.now() <= deadline) {
    const current = await input.client.getJitRequest(input.requestId);
    const request = (current.body as { request?: JitRequestView }).request;
    if (current.status >= 400 || !request) {
      return { ok: false, status: 403, body: { decision: "deny", reason: "request_missing" } };
    }
    if (request.status === "granted" && request.grantId) {
      return { ok: true, grantId: request.grantId };
    }
    if (request.status === "denied" || request.status === "expired" || request.status === "revoked") {
      return { ok: false, status: 403, body: { decision: "deny", reason: `request_${request.status}` } };
    }
    await input.sleep(POLL_MS);
  }
  return {
    ok: false,
    status: 202,
    body: { decision: "require_approval", reason: "human_approval_required", requestId: input.requestId },
  };
}
