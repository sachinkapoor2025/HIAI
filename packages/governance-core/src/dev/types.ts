export const DEV_POLICY = {
  maxTasksPerAgent: 1,
  maxRetries: 3,
  cycleIntervalMs: 60_000,
  maxTaskRuntimeMs: 30 * 60_000,
  lockTtlMs: 30 * 60_000,
  dailyModelBudget: 100,
  dailyTestBudget: 50,
  autoPauseAfterFailures: 3,
  requireTests: true,
  requireSecurityReview: true,
} as const;

export type DevAgentId = "hi_agent" | "ai_agent" | "auditor" | "governance";
export type DevCycleState = "paused" | "running" | "stopped";
export type DevTaskStatus =
  | "identified"
  | "queued"
  | "assigned"
  | "implementing"
  | "awaiting_human"
  | "testing"
  | "reviewing"
  | "accepted"
  | "rejected"
  | "failed"
  | "stopped";
export type DevSeverity = "low" | "medium" | "high" | "critical";
export type DevReviewVerdict = "pass" | "fail" | "needs_human";

export interface DevWorktreeBinding {
  agentId: DevAgentId;
  worktreePath: string;
  branch: string;
  writable: boolean;
}

export interface DevCycleRecord {
  cycleId: string;
  state: DevCycleState;
  intervalMs: number;
  consecutiveFailures: number;
  startedAt?: string;
  pausedAt?: string;
  stoppedAt?: string;
  updatedBy?: string;
  reason?: string;
}

export interface DevFinding {
  findingId: string;
  title: string;
  severity: DevSeverity;
  evidence: string;
  source: string;
  sensitive: boolean;
  createdAt: string;
  taskId?: string;
}

export interface DevTask {
  taskId: string;
  findingId: string;
  title: string;
  assignee: DevAgentId;
  worktreePath: string;
  branch: string;
  status: DevTaskStatus;
  sensitive: boolean;
  retries: number;
  maxRetries: number;
  timeoutAt?: string;
  assignedAt?: string;
  submittedAt?: string;
  investigation?: string;
  patchSummary?: string;
  testRunId?: string;
  reviewId?: string;
  approvalId?: string;
  prId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DevLock {
  lockId: string;
  worktreePath: string;
  holderAgentId: DevAgentId;
  taskId: string;
  acquiredAt: string;
  expiresAt: string;
}

export interface DevApproval {
  approvalId: string;
  taskId: string;
  requestHash: string;
  status: "pending" | "approved" | "rejected" | "expired";
  reason: string;
  decidedByHumanId?: string;
  decidedAt?: string;
  expiresAt: string;
}

export interface DevTestRun {
  testRunId: string;
  taskId: string;
  command: string;
  passed: boolean;
  output: string;
  durationMs: number;
  createdAt: string;
}

export interface DevReview {
  reviewId: string;
  taskId: string;
  reviewerId: "auditor";
  verdict: DevReviewVerdict;
  evidence: string;
  createdAt: string;
}

export interface DevPullRequest {
  prId: string;
  taskId: string;
  branch: string;
  title: string;
  status: "proposed" | "blocked";
  mergeAllowed: false;
  deployAllowed: false;
  createdAt: string;
}

export interface DevBudget {
  day: string;
  modelUsed: number;
  testsUsed: number;
  modelLimit: number;
  testLimit: number;
}

export interface DevEvent {
  eventId: string;
  ts: string;
  eventType: string;
  taskId?: string;
  agentId?: string;
  humanId?: string;
  decision?: string;
  metadata?: Record<string, unknown>;
}

export interface DevStore {
  cycle: DevCycleRecord;
  findings: DevFinding[];
  tasks: DevTask[];
  locks: DevLock[];
  approvals: DevApproval[];
  testRuns: DevTestRun[];
  reviews: DevReview[];
  pullRequests: DevPullRequest[];
  budget: DevBudget;
  events: DevEvent[];
  history: Array<{ taskId: string; status: DevTaskStatus; ts: string; note: string }>;
}
