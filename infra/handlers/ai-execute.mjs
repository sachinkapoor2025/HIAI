export async function handler(event) {
  const agentId = event.headers?.["x-agent-id"] || event.headers?.["X-Agent-Id"];
  if (!agentId) {
    return { statusCode: 401, body: JSON.stringify({ decision: "deny", reason: "agent_identity_required" }) };
  }
  return {
    statusCode: 403,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      decision: "deny",
      reason: "default_deny",
      note: "Unknown or unwired operations fail closed.",
    }),
  };
}
