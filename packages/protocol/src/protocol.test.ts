import { describe, expect, it } from "vitest";
import { canCommunicate, canPerform } from "./authority.js";
import { createMessage, validateMessage } from "./validate.js";

function base() {
  return createMessage({
    message_id: "msg_1",
    task_id: "task_1",
    sender_id: "ai_agent",
    receiver_id: "governance",
    message_type: "capability.request",
    requested_action: "document.read",
    resource: "approved/welcome.txt",
    requested_scope: ["document.read"],
    approval_reference: null,
    correlation_id: "corr_1",
  });
}

describe("protocol", () => {
  it("accepts an AI capability request to Governance", () => {
    expect(validateMessage(base()).ok).toBe(true);
  });

  it("rejects direct AI to HI communication", () => {
    expect(canCommunicate("ai_agent", "hi_agent")).toBe(false);
    const result = validateMessage({ ...base(), receiver_id: "hi_agent" });
    expect(result.reason).toBe("unauthorized_agent_communication");
  });

  it("rejects invalid agent identity", () => {
    expect(validateMessage({ ...base(), sender_id: "unknown_bot" }).reason).toBe("invalid_agent_identity");
  });

  it("rejects replayed message ids", () => {
    const seen = new Set(["msg_1"]);
    expect(validateMessage(base(), { seenIds: seen }).reason).toBe("replay_detected");
  });

  it("rejects expired messages", () => {
    const message = base();
    message.expiry = "2020-01-01T00:00:00.000Z";
    expect(validateMessage(message).reason).toBe("message_expired");
  });

  it("does not allow HI or AI or Auditor to approve", () => {
    expect(canPerform("hi_agent", "approve")).toBe(false);
    expect(canPerform("ai_agent", "approve")).toBe(false);
    expect(canPerform("auditor", "approve")).toBe(false);
    expect(canPerform("human", "approve")).toBe(true);
  });

  it("keeps the auditor read-only", () => {
    const result = validateMessage({
      ...base(),
      sender_id: "auditor",
      receiver_id: "governance",
      message_type: "approval.decide",
    });
    expect(result.ok).toBe(false);
  });

  it("allows an AI JIT request to Governance and denies agent revocation", () => {
    expect(validateMessage({ ...base(), message_type: "jit.request" }).ok).toBe(true);
    expect(
      validateMessage({
        ...base(),
        message_type: "jit.revoke",
      }).reason,
    ).toBe("agent_cannot_revoke");
  });
});
