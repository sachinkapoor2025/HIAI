import type { AgentRole, AuthorityRule, MessageType } from "./types.js";

export const AUTHORITY_MATRIX: Record<AgentRole, AuthorityRule> = {
  human: {
    role: "human",
    request: true,
    approve: true,
    deny: true,
    execute: false,
    observe: true,
    audit: true,
  },
  hi_agent: {
    role: "hi_agent",
    request: true,
    approve: false,
    deny: false,
    execute: false,
    observe: true,
    audit: false,
  },
  ai_agent: {
    role: "ai_agent",
    request: true,
    approve: false,
    deny: false,
    execute: false,
    observe: true,
    audit: false,
  },
  governance: {
    role: "governance",
    request: false,
    approve: false,
    deny: true,
    execute: true,
    observe: true,
    audit: true,
  },
  auditor: {
    role: "auditor",
    request: false,
    approve: false,
    deny: false,
    execute: false,
    observe: true,
    audit: true,
  },
};

const ALLOWED_EDGES: Array<[string, string]> = [
  ["human", "hi_agent"],
  ["human", "governance"],
  ["hi_agent", "governance"],
  ["governance", "hi_agent"],
  ["ai_agent", "governance"],
  ["governance", "ai_agent"],
  ["auditor", "governance"],
  ["governance", "auditor"],
  ["human", "auditor"],
];

export function roleFromId(id: string): AgentRole | null {
  if (id === "human" || id.startsWith("human_")) return "human";
  if (id === "hi_agent") return "hi_agent";
  if (id === "ai_agent" || id === "agent_builder") return "ai_agent";
  if (id === "governance") return "governance";
  if (id === "auditor") return "auditor";
  return null;
}

export function canCommunicate(senderId: string, receiverId: string): boolean {
  const sender = roleFromId(senderId);
  const receiver = roleFromId(receiverId);
  if (!sender || !receiver) return false;
  return ALLOWED_EDGES.some(([from, to]) => from === sender && to === receiver);
}

export function canPerform(role: AgentRole, action: keyof Omit<AuthorityRule, "role">): boolean {
  return AUTHORITY_MATRIX[role][action];
}

export function actionForMessage(type: MessageType): keyof Omit<AuthorityRule, "role"> {
  if (type === "approval.decide") return "approve";
  if (type === "capability.request" || type === "task.create" || type === "task.dispatch" || type === "jit.request") {
    return "request";
  }
  if (type === "jit.grant") return "observe";
  if (type === "jit.revoke" || type === "stop") return "deny";
  if (type === "capability.result") return "observe";
  if (type === "audit.read") return "audit";
  return "observe";
}
