import { postJson } from "./http.ts";

export type RuntimeAgentId = "hi_agent" | "ai_agent" | "auditor";

interface CachedSession {
  token: string;
  expiresAt: number;
}

const sessions = new Map<RuntimeAgentId, CachedSession>();

export function secretEnvName(agentId: RuntimeAgentId): string {
  if (agentId === "hi_agent") return "HI_AGENT_SECRET";
  if (agentId === "ai_agent") return "AI_AGENT_SECRET";
  return "AUDITOR_SECRET";
}

export function localSecretForRuntime(agentId: RuntimeAgentId): string {
  const fromEnv = process.env[secretEnvName(agentId)];
  if (fromEnv) return fromEnv;
  if (agentId === "hi_agent") return "local-hi-agent-secret-change-me";
  if (agentId === "ai_agent") return "local-ai-agent-secret-change-me";
  return "local-auditor-secret-change-me";
}

export function clearAgentSessionCache(agentId?: RuntimeAgentId) {
  if (agentId) sessions.delete(agentId);
  else sessions.clear();
}

export async function obtainAgentSession(
  agentId: RuntimeAgentId,
  governanceUrl: string,
): Promise<{ token: string; agentId: RuntimeAgentId; expiresAt: string }> {
  const cached = sessions.get(agentId);
  if (cached && cached.expiresAt - 5_000 > Date.now()) {
    return { token: cached.token, agentId, expiresAt: new Date(cached.expiresAt).toISOString() };
  }

  const secret = localSecretForRuntime(agentId);
  const issued = await postJson(`${governanceUrl}/v1/agents/auth/token`, { agentId, secret });
  const body = issued.body as {
    token?: string;
    agentId?: string;
    expiresAt?: string;
    reason?: string;
    error?: string;
  };
  if (issued.status >= 400 || !body.token || body.agentId !== agentId || !body.expiresAt) {
    sessions.delete(agentId);
    throw new Error(body.reason ?? body.error ?? "agent_authentication_failed");
  }

  sessions.set(agentId, { token: body.token, expiresAt: Date.parse(body.expiresAt) });
  return { token: body.token, agentId, expiresAt: body.expiresAt };
}

export async function agentAuthorizationHeader(
  agentId: RuntimeAgentId,
  governanceUrl: string,
): Promise<Record<string, string>> {
  const session = await obtainAgentSession(agentId, governanceUrl);
  return { authorization: `Bearer ${session.token}` };
}
