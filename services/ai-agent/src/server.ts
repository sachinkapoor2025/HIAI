import { createMessage } from "../../../packages/protocol/src/validate.ts";
import { newId } from "../../../packages/governance-core/src/hash.ts";
import { createProvider } from "../../../packages/local-runtime/src/provider.ts";
import { getJson, listen, postJson, readBody, send } from "../../shared/http.ts";

const PORT = Number(process.env.AI_PORT ?? 8791);
const GOVERNANCE = process.env.GOVERNANCE_URL ?? "http://127.0.0.1:8788";
const provider = createProvider();

listen("AI Agent", PORT, async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, agent: "ai_agent", provider: provider.id });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/ai/approve") {
    send(res, 403, { decision: "deny", reason: "ai_cannot_approve" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/ai/run") {
    const body = await readBody(req);
    const taskId = String(body.taskId ?? "");
    const task = await getJson(`${GOVERNANCE}/v1/ai/tasks/${taskId}`, { "x-agent-id": "ai_agent" });
    if (task.status >= 400) {
      send(res, task.status, { error: "task_unavailable", detail: task.body });
      return;
    }

    const goal = String((task.body as { goal?: string }).goal ?? "");
    const plan = await provider.plan(goal, ["document.read", "document.write"], ["approved/welcome.txt"]);
    const step = plan[0];
    const message = createMessage({
      message_id: newId("msg"),
      task_id: taskId,
      sender_id: "ai_agent",
      receiver_id: "governance",
      message_type: "capability.request",
      requested_action: step.operation,
      resource: step.resource,
      requested_scope: [step.operation],
      approval_reference: null,
      correlation_id: newId("corr"),
    });
    const protocol = await postJson(`${GOVERNANCE}/v1/protocol/messages`, message);
    if (protocol.status >= 400) {
      send(res, protocol.status, protocol.body);
      return;
    }

    const executed = await postJson(
      `${GOVERNANCE}/v1/ai/execute`,
      {
        taskId,
        operation: step.operation,
        resource: step.resource,
        args: step.args,
        nonce: newId("nonce"),
        reason: step.reason,
      },
      { "x-agent-id": "ai_agent" },
    );
    send(res, executed.status, {
      agent: "ai_agent",
      provider: provider.id,
      plan,
      result: executed.body,
    });
    return;
  }

  send(res, 404, { error: "not_found" });
});
