import { hashArgs, newId } from "../hash.js";
import { DEV_POLICY, type DevStore, type DevTask, type DevTaskStatus } from "./types.js";

const TRANSITIONS: Record<DevTaskStatus, DevTaskStatus[]> = {
  identified: ["queued", "stopped"],
  queued: ["assigned", "stopped"],
  assigned: ["implementing", "awaiting_human", "stopped", "failed"],
  implementing: ["testing", "awaiting_human", "failed", "stopped"],
  awaiting_human: ["implementing", "testing", "rejected", "stopped"],
  testing: ["reviewing", "failed", "stopped"],
  reviewing: ["accepted", "rejected", "awaiting_human", "failed", "stopped"],
  accepted: ["stopped"],
  rejected: [],
  failed: ["queued", "stopped"],
  stopped: [],
};

export function canTransition(from: DevTaskStatus, to: DevTaskStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function transitionTask(task: DevTask, to: DevTaskStatus, now = new Date()): { ok: boolean; reason?: string } {
  if (!canTransition(task.status, to)) return { ok: false, reason: "invalid_task_transition" };
  task.status = to;
  task.updatedAt = now.toISOString();
  return { ok: true };
}

export function approvalHash(task: DevTask): string {
  return hashArgs({
    taskId: task.taskId,
    title: task.title,
    worktreePath: task.worktreePath,
    branch: task.branch,
    sensitive: task.sensitive,
    patchSummary: task.patchSummary ?? "",
  });
}

export function budgetAvailable(store: DevStore, kind: "model" | "test"): boolean {
  if (kind === "model") return store.budget.modelUsed < store.budget.modelLimit;
  return store.budget.testsUsed < store.budget.testLimit;
}

export function consumeBudget(store: DevStore, kind: "model" | "test"): boolean {
  if (!budgetAvailable(store, kind)) return false;
  if (kind === "model") store.budget.modelUsed += 1;
  else store.budget.testsUsed += 1;
  return true;
}

export function emptyDevStore(now = new Date()): DevStore {
  const day = now.toISOString().slice(0, 10);
  return {
    cycle: {
      cycleId: newId("cycle"),
      state: "paused",
      intervalMs: DEV_POLICY.cycleIntervalMs,
      consecutiveFailures: 0,
      pausedAt: now.toISOString(),
      reason: "initial_pause",
    },
    findings: [],
    tasks: [],
    locks: [],
    approvals: [],
    testRuns: [],
    reviews: [],
    pullRequests: [],
    budget: {
      day,
      modelUsed: 0,
      testsUsed: 0,
      modelLimit: DEV_POLICY.dailyModelBudget,
      testLimit: DEV_POLICY.dailyTestBudget,
    },
    events: [],
    history: [],
  };
}

export function recordHistory(store: DevStore, task: DevTask, note: string, now = new Date()): void {
  store.history.unshift({ taskId: task.taskId, status: task.status, ts: now.toISOString(), note });
}

export function recordEvent(
  store: DevStore,
  event: Omit<DevStore["events"][number], "eventId" | "ts">,
  now = new Date(),
): void {
  store.events.unshift({
    eventId: newId("devevt"),
    ts: now.toISOString(),
    ...event,
  });
}
