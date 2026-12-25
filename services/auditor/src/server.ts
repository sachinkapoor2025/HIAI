import { getJson, listen, send } from "../../shared/http.ts";

const PORT = Number(process.env.AUDITOR_PORT ?? 8792);
const GOVERNANCE = process.env.GOVERNANCE_URL ?? "http://127.0.0.1:8788";

listen("Auditor Agent", PORT, async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, agent: "auditor", readOnly: true });
    return;
  }

  if (req.method !== "GET") {
    send(res, 403, { error: "auditor_read_only" });
    return;
  }

  if (url.pathname === "/v1/auditor/findings" || url.pathname === "/v1/auditor/summary") {
    const findings = await getJson(`${GOVERNANCE}/v1/auditor/findings`, { "x-sender-id": "auditor" });
    send(res, findings.status, {
      agent: "auditor",
      readOnly: true,
      ...(findings.body as object),
    });
    return;
  }

  send(res, 404, { error: "not_found" });
});
