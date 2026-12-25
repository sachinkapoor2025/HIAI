import { listen } from "../../shared/http.ts";
import { handleAuditorRequest } from "./handler.ts";

const PORT = Number(process.env.AUDITOR_PORT ?? 8792);

listen("Auditor Agent", PORT, (req, res) => handleAuditorRequest(req, res, PORT));

setInterval(() => {
  void fetch(`http://127.0.0.1:${PORT}/v1/auditor/dev/review`, { method: "POST" }).catch(() => undefined);
}, Number(process.env.DEV_AGENT_POLL_MS ?? 15_000));
