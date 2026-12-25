import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

export async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

export function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": process.env.ALLOWED_ORIGIN ?? "http://localhost:3001",
    "access-control-allow-headers": "content-type,authorization,x-agent-id,x-sender-id",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(JSON.stringify(body));
}

export function listen(
  name: string,
  port: number,
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
) {
  const host = process.env.BIND_HOST ?? "127.0.0.1";
  const server = createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        send(res, 204, {});
        return;
      }
      await handler(req, res);
    } catch (error) {
      send(res, 500, { error: `${name}_failure`, detail: error instanceof Error ? error.message : "unknown" });
    }
  });
  server.listen(port, host, () => {
    console.log(`${name} listening on ${host}:${port}`);
  });
}

export async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

export async function getJson(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
