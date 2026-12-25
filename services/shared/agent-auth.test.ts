import { afterEach, describe, expect, it, vi } from "vitest";
import { clearAgentSessionCache, obtainAgentSession } from "./agent-auth.ts";

describe("runtime agent authentication", () => {
  afterEach(() => {
    clearAgentSessionCache();
    vi.unstubAllGlobals();
  });

  it("obtains a Governance-issued token for the agent identity", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        status: 200,
        json: async () => ({
          token: "agent-session-token",
          tokenType: "Bearer",
          agentId: "hi_agent",
          sessionId: "asess_1",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }),
      })),
    );
    const session = await obtainAgentSession("hi_agent", "http://127.0.0.1:8788");
    expect(session.agentId).toBe("hi_agent");
    expect(session.token).toBe("agent-session-token");
  });

  it("fails closed when Governance rejects the agent secret", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        status: 401,
        json: async () => ({ reason: "agent_authentication_failed" }),
      })),
    );
    await expect(obtainAgentSession("auditor", "http://127.0.0.1:8788")).rejects.toThrow(
      "agent_authentication_failed",
    );
  });
});
