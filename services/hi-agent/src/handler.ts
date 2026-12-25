import { createMessage } from "../../../packages/protocol/src/validate.ts";
import { newId } from "../../../packages/governance-core/src/hash.ts";
import { structureHumanInstruction } from "../../../packages/local-runtime/src/hi.ts";
import { agentAuthorizationHeader } from "../../shared/agent-auth.ts";
import { getJson, postJson, readBody, send } from "../../shared/http.ts";
import type { IncomingMessage, ServerResponse } from "node:http";

const GOVERNANCE = process.env.GOVERNANCE_URL ?? "http://127.0.0.1:8788";

const FORBIDDEN_PATHS = [
  "/v1/hi/approve",
  "/v1/hi/grant",
  "/v1/hi/revoke",
  "/v1/human/approvals",
  "/v1/human/jit",
];

export async function handleHiRequest(req: IncomingMessage, res: ServerResponse, port: number) {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, agent: "hi_agent" });
    return;
  }

  if (FORBIDDEN_PATHS.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`))) {
    send(res, 403, { decision: "deny", reason: "hi_cannot_approve" });
    return;
  }

  if (req.method === "GET" && url.pathname === "/v1/hi/dev/status") {
    const humanAuth = String(req.headers.authorization ?? "");
    if (!humanAuth) {
      send(res, 401, { error: "human_session_required" });
      return;
    }
    const status = await getJson(`${GOVERNANCE}/v1/human/dev/status`, { authorization: humanAuth });
    send(res, status.status, { agent: "hi_agent", canApprove: false, ...(status.body as object) });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/hi/dev/pause") {
    const humanAuth = String(req.headers.authorization ?? "");
    if (!humanAuth) {
      send(res, 401, { error: "human_session_required" });
      return;
    }
    const body = await readBody(req);
    const paused = await postJson(`${GOVERNANCE}/v1/human/dev/pause`, body, { authorization: humanAuth });
    send(res, paused.status, paused.body);
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/hi/instruct") {
    const humanAuth = String(req.headers.authorization ?? "");
    if (!humanAuth) {
      send(res, 401, { error: "human_session_required" });
      return;
    }

    let agentHeaders: Record<string, string>;
    try {
      agentHeaders = await agentAuthorizationHeader("hi_agent", GOVERNANCE);
    } catch {
      send(res, 401, { decision: "deny", reason: "agent_authentication_failed" });
      return;
    }

    const body = await readBody(req);
    const structured = structureHumanInstruction(String(body.text ?? ""));
    const task = await postJson(`${GOVERNANCE}/v1/human/tasks`, structured, { authorization: humanAuth });
    if (task.status >= 400) {
      send(res, task.status, task.body);
      return;
    }

    const taskId = String((task.body as { taskId?: string }).taskId ?? "");
    const message = createMessage({
      message_id: newId("msg"),
      task_id: taskId,
      sender_id: "hi_agent",
      receiver_id: "governance",
      message_type: "task.create",
      requested_action: structured.allowedOperations[0],
      resource: structured.allowedResources[0],
      requested_scope: structured.allowedOperations,
      approval_reference: null,
      correlation_id: newId("corr"),
    });
    const protocol = await postJson(`${GOVERNANCE}/v1/protocol/messages`, message, agentHeaders);
    if (protocol.status >= 400) {
      send(res, protocol.status, protocol.body);
      return;
    }

    const dispatched = await postJson(
      `${GOVERNANCE}/v1/human/tasks/${taskId}/dispatch`,
      {},
      { authorization: humanAuth },
    );
    send(res, 200, {
      agent: "hi_agent",
      structured,
      task: task.body,
      dispatch: dispatched.body,
    });
    return;
  }

  send(res, 404, { error: "not_found" });
}
