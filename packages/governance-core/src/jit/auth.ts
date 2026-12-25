import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { AgentAuthContext, AgentCredentialRecord, AgentSessionRecord } from "./types.js";

export function hashAgentSecret(secret: string, salt = randomBytes(16).toString("hex")): string {
  const hash = scryptSync(secret, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyAgentSecret(secret: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(secret, salt, 32);
  const prev = Buffer.from(hash, "hex");
  return prev.length === next.length && timingSafeEqual(prev, next);
}

export function authenticateAgentCredential(input: {
  agentId: string;
  secret: string;
  credential: AgentCredentialRecord | null;
  agentStatus: "active" | "revoked" | null;
}): AgentAuthContext {
  if (!input.agentId || !input.secret) {
    return fail("agent_identity_required");
  }
  if (!input.credential || input.credential.agentId !== input.agentId) {
    return fail("agent_authentication_failed");
  }
  if (input.credential.status !== "active" || input.agentStatus !== "active") {
    return fail("agent_identity_invalid");
  }
  if (!verifyAgentSecret(input.secret, input.credential.secretHash)) {
    return fail("agent_authentication_failed");
  }
  return {
    authenticated: true,
    agentId: input.agentId,
    sessionId: null,
    method: "bearer_session",
  };
}

export function authenticateAgentSession(input: {
  session: AgentSessionRecord | null;
  claimedAgentId?: string;
  now?: Date;
}): AgentAuthContext {
  const now = input.now ?? new Date();
  if (!input.session) return fail("agent_authentication_failed");
  if (input.session.revokedAt) return fail("agent_session_revoked", input.session);
  if (Date.parse(input.session.expiresAt) <= now.getTime()) {
    return fail("agent_session_expired", input.session);
  }
  if (input.claimedAgentId && input.claimedAgentId !== input.session.agentId) {
    return fail("agent_identity_mismatch", input.session);
  }
  return {
    authenticated: true,
    agentId: input.session.agentId,
    sessionId: input.session.sessionId,
    method: "bearer_session",
  };
}

export function authenticateLegacyAgentHeader(input: {
  agentId: string;
  agentStatus: "active" | "revoked" | null;
  allowLegacy: boolean;
}): AgentAuthContext {
  if (!input.allowLegacy) return fail("agent_authentication_failed");
  if (!input.agentId) return fail("agent_identity_required");
  if (input.agentStatus !== "active") return fail("agent_identity_invalid");
  return {
    authenticated: true,
    agentId: input.agentId,
    sessionId: null,
    method: "legacy_header",
  };
}

function fail(reason: string, session?: AgentSessionRecord): AgentAuthContext {
  return {
    authenticated: false,
    agentId: session?.agentId ?? null,
    sessionId: session?.sessionId ?? null,
    method: "none",
    reason,
  };
}
