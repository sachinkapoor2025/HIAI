export const AGENT_IDS = {
  human: "human",
  hi: "hi_agent",
  ai: "ai_agent",
  governance: "governance",
  auditor: "auditor",
} as const;

export type AgentRole = "human" | "hi_agent" | "ai_agent" | "governance" | "auditor";

export type MessageType =
  | "task.create"
  | "task.dispatch"
  | "capability.request"
  | "capability.result"
  | "jit.request"
  | "jit.grant"
  | "jit.revoke"
  | "approval.request"
  | "approval.decide"
  | "audit.read"
  | "health"
  | "stop";

export interface AgentMessage {
  message_id: string;
  task_id: string;
  sender_id: string;
  receiver_id: string;
  message_type: MessageType;
  requested_action: string;
  resource: string;
  requested_scope: string[];
  approval_reference: string | null;
  timestamp: string;
  expiry: string;
  correlation_id: string;
  payload?: Record<string, unknown>;
}

export interface AuthorityRule {
  role: AgentRole;
  request: boolean;
  approve: boolean;
  deny: boolean;
  execute: boolean;
  observe: boolean;
  audit: boolean;
}
