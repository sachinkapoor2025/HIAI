export const LOCAL_AGENT_SECRETS: Record<string, string> = {
  ai_agent: process.env.AI_AGENT_SECRET ?? "local-ai-agent-secret-change-me",
  hi_agent: process.env.HI_AGENT_SECRET ?? "local-hi-agent-secret-change-me",
  auditor: process.env.AUDITOR_SECRET ?? "local-auditor-secret-change-me",
  agent_builder: process.env.AGENT_BUILDER_SECRET ?? "local-agent-builder-secret-change-me",
};

export function localSecretFor(agentId: string): string | null {
  return LOCAL_AGENT_SECRETS[agentId] ?? null;
}
