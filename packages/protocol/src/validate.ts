import { actionForMessage, canCommunicate, canPerform, roleFromId } from "./authority.js";
import type { AgentMessage } from "./types.js";

const REQUIRED: Array<keyof AgentMessage> = [
  "message_id",
  "task_id",
  "sender_id",
  "receiver_id",
  "message_type",
  "requested_action",
  "resource",
  "requested_scope",
  "approval_reference",
  "timestamp",
  "expiry",
  "correlation_id",
];

export interface MessageValidation {
  ok: boolean;
  reason?: string;
}

export function validateMessage(
  input: Partial<AgentMessage>,
  options: { now?: Date; seenIds?: Set<string> } = {},
): MessageValidation {
  for (const field of REQUIRED) {
    if (input[field] === undefined || input[field] === null || input[field] === "") {
      if (field === "approval_reference") continue;
      return { ok: false, reason: `missing_${field}` };
    }
  }

  const message = input as AgentMessage;
  if (!Array.isArray(message.requested_scope)) {
    return { ok: false, reason: "invalid_requested_scope" };
  }

  const now = options.now ?? new Date();
  if (Number.isNaN(Date.parse(message.timestamp)) || Number.isNaN(Date.parse(message.expiry))) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  if (Date.parse(message.expiry) <= now.getTime()) {
    return { ok: false, reason: "message_expired" };
  }

  if (options.seenIds?.has(message.message_id)) {
    return { ok: false, reason: "replay_detected" };
  }

  const senderRole = roleFromId(message.sender_id);
  const receiverRole = roleFromId(message.receiver_id);
  if (!senderRole || !receiverRole) {
    return { ok: false, reason: "invalid_agent_identity" };
  }

  if (!canCommunicate(message.sender_id, message.receiver_id)) {
    return { ok: false, reason: "unauthorized_agent_communication" };
  }

  if ((senderRole === "hi_agent" || senderRole === "ai_agent" || senderRole === "auditor") && message.message_type === "jit.revoke") {
    return { ok: false, reason: "agent_cannot_revoke" };
  }

  const needed = actionForMessage(message.message_type);
  if (!canPerform(senderRole, needed)) {
    return { ok: false, reason: "authority_denied" };
  }

  if (senderRole === "hi_agent" && message.message_type === "approval.decide") {
    return { ok: false, reason: "hi_cannot_approve" };
  }
  if (senderRole === "ai_agent" && message.message_type === "approval.decide") {
    return { ok: false, reason: "ai_cannot_approve" };
  }
  if (senderRole === "auditor" && needed !== "audit" && needed !== "observe") {
    return { ok: false, reason: "auditor_read_only" };
  }

  return { ok: true };
}

export function createMessage(partial: Omit<AgentMessage, "timestamp" | "expiry"> & { ttlMs?: number }): AgentMessage {
  const now = Date.now();
  return {
    ...partial,
    timestamp: new Date(now).toISOString(),
    expiry: new Date(now + (partial.ttlMs ?? 60_000)).toISOString(),
  };
}
