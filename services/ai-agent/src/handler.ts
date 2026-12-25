import { createProvider } from "../../../packages/local-runtime/src/provider.ts";
import { agentAuthorizationHeader } from "../../shared/agent-auth.ts";
import { getJson, postJson, readBody, send } from "../../shared/http.ts";
import { runGovernedAiTask, type GovernanceAiClient } from "./jit-run.ts";
import type { IncomingMessage, ServerResponse } from "node:http";

const GOVERNANCE = process.env.GOVERNANCE_URL ?? "http://127.0.0.1:8788";
const provider = createProvider();

async function liveClient(): Promise<GovernanceAiClient> {
  const headers = await agentAuthorizationHeader("ai_agent", GOVERNANCE);
  return {
    getTask: (taskId) => getJson(`${GOVERNANCE}/v1/ai/tasks/${taskId}`, headers),
    postProtocol: (message) => postJson(`${GOVERNANCE}/v1/protocol/messages`, message, headers),
    createJitRequest: (body) => postJson(`${GOVERNANCE}/v1/jit/requests`, body, headers),
    getJitRequest: (requestId) => getJson(`${GOVERNANCE}/v1/jit/requests/${requestId}`, headers),
    getGrant: (grantId) => getJson(`${GOVERNANCE}/v1/jit/grants/${grantId}`, headers),
    execute: (body) => postJson(`${GOVERNANCE}/v1/ai/execute`, body, headers),
  };
}

export async function handleAiRequest(req: IncomingMessage, res: ServerResponse, port: number) {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, agent: "ai_agent", provider: provider.id });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/ai/approve") {
    send(res, 403, { decision: "deny", reason: "ai_cannot_approve" });
    return;
  }

  if (req.method !== "GET" && (url.pathname.startsWith("/v1/ai/grant") || url.pathname.startsWith("/v1/ai/revoke"))) {
    send(res, 403, { decision: "deny", reason: "ai_cannot_approve" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/ai/dev/run") {
    try {
      const headers = await agentAuthorizationHeader("ai_agent", GOVERNANCE);
      const assignment = await getJson(`${GOVERNANCE}/v1/dev/assignments/current`, headers);
      const task = (assignment.body as { task?: { taskId?: string; title?: string; worktreePath?: string } | null }).task;
      if (!task?.taskId) {
        send(res, 200, { agent: "ai_agent", task: null });
        return;
      }
      const submitted = await postJson(
        `${GOVERNANCE}/v1/dev/tasks/${task.taskId}/submit`,
        {
          investigation: `Investigated ${task.title ?? task.taskId} in ${task.worktreePath ?? "assigned worktree"}`,
          patchSummary: "Phase 1 records investigation and mandatory tests; no automatic merge or deploy.",
          targetPath: task.worktreePath,
        },
        headers,
      );
      send(res, submitted.status, { agent: "ai_agent", taskId: task.taskId, result: submitted.body });
    } catch {
      send(res, 401, { decision: "deny", reason: "agent_authentication_failed" });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/ai/run") {
    const body = await readBody(req);
    const taskId = String(body.taskId ?? "");
    try {
      const client = await liveClient();
      const result = await runGovernedAiTask({
        taskId,
        client,
        plan: (goal, operations, resources) => provider.plan(goal, operations, resources),
      });
      send(res, result.status, { ...result.body, provider: provider.id });
    } catch {
      send(res, 401, { decision: "deny", reason: "agent_authentication_failed" });
    }
    return;
  }

  send(res, 404, { error: "not_found" });
}

export { provider };
