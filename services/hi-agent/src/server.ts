import { createMessage } from "../../../packages/protocol/src/validate.ts";
import { newId } from "../../../packages/governance-core/src/hash.ts";
import { structureHumanInstruction } from "../../../packages/local-runtime/src/hi.ts";
import { listen, postJson, readBody, send } from "../../shared/http.ts";

const PORT = Number(process.env.HI_PORT ?? 8790);
const GOVERNANCE = process.env.GOVERNANCE_URL ?? "http://127.0.0.1:8788";

listen("HI Agent", PORT, async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, agent: "hi_agent" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/hi/approve") {
    send(res, 403, { decision: "deny", reason: "hi_cannot_approve" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/v1/hi/instruct") {
    const auth = String(req.headers.authorization ?? "");
    if (!auth) {
      send(res, 401, { error: "human_session_required" });
      return;
    }
    const body = await readBody(req);
    const structured = structureHumanInstruction(String(body.text ?? ""));
    const task = await postJson(
      `${GOVERNANCE}/v1/human/tasks`,
      structured,
      { authorization: auth },
    );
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
    await postJson(`${GOVERNANCE}/v1/protocol/messages`, message);

    const dispatched = await postJson(
      `${GOVERNANCE}/v1/human/tasks/${taskId}/dispatch`,
      {},
      { authorization: auth },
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
});
