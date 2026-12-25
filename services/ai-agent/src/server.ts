import { listen } from "../../shared/http.ts";
import { handleAiRequest } from "./handler.ts";

const PORT = Number(process.env.AI_PORT ?? 8791);

listen("AI Agent", PORT, (req, res) => handleAiRequest(req, res, PORT));

setInterval(() => {
  void fetch(`http://127.0.0.1:${PORT}/v1/ai/dev/run`, { method: "POST" }).catch(() => undefined);
}, Number(process.env.DEV_AGENT_POLL_MS ?? 15_000));
