import path from "node:path";
import type { DevAgentId, DevWorktreeBinding } from "./types.js";

export const DEFAULT_WORKTREES: DevWorktreeBinding[] = [
  {
    agentId: "governance",
    worktreePath: "/Users/sachinkapoor/Projects/HIAI-governance",
    branch: "feature/governance-jit",
    writable: true,
  },
  {
    agentId: "hi_agent",
    worktreePath: "/Users/sachinkapoor/Projects/HIAI-hi-agent",
    branch: "feature/hi-agent-approvals",
    writable: true,
  },
  {
    agentId: "ai_agent",
    worktreePath: "/Users/sachinkapoor/Projects/HIAI-ai-agent",
    branch: "feature/ai-agent-jit",
    writable: true,
  },
  {
    agentId: "auditor",
    worktreePath: "/Users/sachinkapoor/Projects/HIAI-auditor",
    branch: "feature/auditor-jit",
    writable: true,
  },
];

export const READ_ONLY_ROOTS = [
  "/Users/sachinkapoor/Projects/HIAI",
  "/Users/sachinkapoor/Projects/HIAI-governance/.git",
];

const SENSITIVE_MARKERS = [
  "auth",
  "mfa",
  "password",
  "secret",
  "credential",
  "policy",
  "kill",
  "deploy",
  ".env",
  "protocol",
  "governance-core",
  "agent-secrets",
  "session",
];

export function worktreeFor(agentId: DevAgentId, bindings = DEFAULT_WORKTREES): DevWorktreeBinding | null {
  return bindings.find((item) => item.agentId === agentId) ?? null;
}

export function isSensitiveChange(input: { title?: string; path?: string; evidence?: string }): boolean {
  const haystack = `${input.title ?? ""} ${input.path ?? ""} ${input.evidence ?? ""}`.toLowerCase();
  return SENSITIVE_MARKERS.some((marker) => haystack.includes(marker));
}

export function authorizeWorktreeWrite(input: {
  agentId: DevAgentId;
  worktreePath: string;
  targetPath: string;
  bindings?: DevWorktreeBinding[];
}): { ok: boolean; reason?: string } {
  const binding = worktreeFor(input.agentId, input.bindings);
  if (!binding || !binding.writable) return { ok: false, reason: "worktree_not_authorized" };
  const allowedRoot = path.resolve(binding.worktreePath);
  const requestedRoot = path.resolve(input.worktreePath);
  const target = path.resolve(input.targetPath);
  if (requestedRoot !== allowedRoot) return { ok: false, reason: "worktree_mismatch" };
  if (target !== allowedRoot && !target.startsWith(`${allowedRoot}${path.sep}`)) {
    return { ok: false, reason: "path_outside_worktree" };
  }
  if (READ_ONLY_ROOTS.some((root) => target === root || target.startsWith(`${root}${path.sep}`))) {
    return { ok: false, reason: "read_only_root" };
  }
  if (binding.branch === "main" || requestedRoot.endsWith(`${path.sep}HIAI`)) {
    return { ok: false, reason: "main_write_forbidden" };
  }
  return { ok: true };
}

export function canAgentSubmitReview(agentId: string): boolean {
  return agentId === "auditor";
}

export function canAgentImplement(agentId: string): boolean {
  return agentId === "ai_agent";
}

export function canAgentApprove(_agentId: string): boolean {
  return false;
}
