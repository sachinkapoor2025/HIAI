import { analyzeAudit, type AuditLike } from "../../../packages/local-runtime/src/auditor.ts";
import { agentAuthorizationHeader } from "../../shared/agent-auth.ts";
import { getJson, postJson, send } from "../../shared/http.ts";
import type { IncomingMessage, ServerResponse } from "node:http";

const GOVERNANCE = process.env.GOVERNANCE_URL ?? "http://127.0.0.1:8788";

export async function handleAuditorRequest(req: IncomingMessage, res: ServerResponse, port: number) {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, agent: "auditor", readOnly: true });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/auditor/dev/review") {
    try {
      const headers = await agentAuthorizationHeader("auditor", GOVERNANCE);
      const assignment = await getJson(`${GOVERNANCE}/v1/dev/assignments/current`, headers);
      const reviewing = await getJson(`${GOVERNANCE}/v1/dev/status`, headers);
      const tasks = ((reviewing.body as { tasks?: Array<{ taskId: string; status: string; testRunId?: string }> }).tasks ?? []).filter(
        (task) => task.status === "reviewing",
      );
      const task = tasks[0];
      if (!task) {
        send(res, 200, { agent: "auditor", readOnly: true, review: null, assignment: assignment.body });
        return;
      }
      const verdict = task.testRunId ? "pass" : "fail";
      const recorded = await postJson(
        `${GOVERNANCE}/v1/dev/tasks/${task.taskId}/review`,
        { verdict, evidence: `Independent review of ${task.taskId}; tests=${task.testRunId ?? "missing"}` },
        headers,
      );
      send(res, recorded.status, { agent: "auditor", readOnly: true, result: recorded.body });
    } catch {
      send(res, 401, { decision: "deny", reason: "agent_authentication_failed", readOnly: true });
    }
    return;
  }

  if (req.method !== "GET") {
    send(res, 403, { error: "auditor_read_only" });
    return;
  }

  if (
    url.pathname === "/v1/auditor/findings" ||
    url.pathname === "/v1/auditor/summary" ||
    url.pathname === "/v1/auditor/jit" ||
    url.pathname === "/v1/auditor/dev/status"
  ) {
    if (url.pathname === "/v1/auditor/dev/status") {
      try {
        const headers = await agentAuthorizationHeader("auditor", GOVERNANCE);
        const status = await getJson(`${GOVERNANCE}/v1/dev/status`, headers);
        send(res, status.status, { agent: "auditor", readOnly: true, ...(status.body as object) });
      } catch {
        send(res, 401, { decision: "deny", reason: "agent_authentication_failed", readOnly: true });
      }
      return;
    }
    try {
      const headers = await agentAuthorizationHeader("auditor", GOVERNANCE);
      const findings = await getJson(`${GOVERNANCE}/v1/auditor/findings`, headers);
      const jit = await getJson(`${GOVERNANCE}/v1/auditor/jit`, headers);
      const jitAvailable = jit.status < 400;
      const executions = jitAvailable
        ? (((jit.body as { executions?: AuditLike[] }).executions ?? []) as AuditLike[])
        : [];
      send(res, findings.status, {
        agent: "auditor",
        readOnly: true,
        ...(findings.body as object),
        jit: jitAvailable ? jit.body : { readOnly: true, available: false },
        detections: analyzeAudit(executions),
      });
    } catch {
      send(res, 401, { decision: "deny", reason: "agent_authentication_failed", readOnly: true });
    }
    return;
  }

  send(res, 404, { error: "not_found" });
}
