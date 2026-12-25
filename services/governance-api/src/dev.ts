import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  acquireLock,
  approvalHash,
  authorizeWorktreeWrite,
  canAgentImplement,
  canAgentSubmitReview,
  consumeBudget,
  DEV_POLICY,
  expireLocks,
  isSensitiveChange,
  newId,
  recordEvent,
  recordHistory,
  releaseLock,
  securityError,
  transitionTask,
  worktreeFor,
  type DevFinding,
  type DevStore,
  type DevTask,
} from "../../../packages/governance-core/src/index.ts";
import type { LocalStore } from "./store.ts";

const execFileAsync = promisify(execFile);

export function publicDevStatus(store: DevStore, runtime: LocalStore, health: Record<string, boolean>) {
  return {
    cycle: store.cycle,
    budget: store.budget,
    health,
    killSwitch: runtime.killSwitch,
    findings: store.findings.slice(0, 50),
    tasks: store.tasks.slice(0, 50),
    locks: store.locks,
    approvals: store.approvals.filter((item) => item.status === "pending"),
    reviews: store.reviews.slice(0, 50),
    pullRequests: store.pullRequests.slice(0, 50),
    history: store.history.slice(0, 50),
    events: store.events.slice(0, 50),
  };
}

export function pauseDevelopment(store: DevStore, actor: string, reason: string) {
  store.cycle.state = "paused";
  store.cycle.pausedAt = new Date().toISOString();
  store.cycle.updatedBy = actor;
  store.cycle.reason = reason;
  recordEvent(store, { eventType: "dev.cycle.paused", humanId: actor.startsWith("human") ? actor : undefined, decision: "deny", metadata: { reason } });
}

export function resumeDevelopment(store: DevStore, actor: string) {
  if (store.cycle.state === "stopped") {
    return { ok: false as const, reason: "development_stopped" };
  }
  store.cycle.state = "running";
  store.cycle.startedAt = new Date().toISOString();
  store.cycle.updatedBy = actor;
  store.cycle.reason = "human_resume";
  recordEvent(store, { eventType: "dev.cycle.resumed", humanId: actor, decision: "allow" });
  return { ok: true as const };
}

export function stopDevelopment(store: DevStore, actor: string, reason: string) {
  store.cycle.state = "stopped";
  store.cycle.stoppedAt = new Date().toISOString();
  store.cycle.updatedBy = actor;
  store.cycle.reason = reason;
  for (const task of store.tasks) {
    if (!["accepted", "rejected", "failed", "stopped"].includes(task.status)) {
      task.status = "stopped";
      task.updatedAt = new Date().toISOString();
      releaseLock(store.locks, task.taskId);
      recordHistory(store, task, reason);
    }
  }
  store.locks = [];
  recordEvent(store, { eventType: "dev.cycle.stopped", humanId: actor.startsWith("human") ? actor : undefined, decision: "deny", metadata: { reason } });
}

export function recordFinding(store: DevStore, agentId: string, body: Record<string, unknown>) {
  if (agentId !== "auditor") {
    return { status: 403, body: securityError("auditor_or_human_required") };
  }
  const title = String(body.title ?? "").trim();
  const evidence = String(body.evidence ?? "").trim();
  if (!title || !evidence) {
    return { status: 400, body: securityError("invalid_scope") };
  }
  const finding: DevFinding = {
    findingId: newId("find"),
    title,
    severity: (["low", "medium", "high", "critical"].includes(String(body.severity)) ? body.severity : "medium") as DevFinding["severity"],
    evidence,
    source: String(body.source ?? "auditor"),
    sensitive: Boolean(body.sensitive) || isSensitiveChange({ title, evidence }),
    createdAt: new Date().toISOString(),
  };
  store.findings.unshift(finding);
  recordEvent(store, { eventType: "dev.finding.recorded", agentId, metadata: { findingId: finding.findingId, severity: finding.severity } });
  return { status: 201, body: { finding } };
}

export function currentAssignment(store: DevStore, agentId: string) {
  const task = store.tasks.find((item) => item.assignee === agentId && ["assigned", "implementing", "testing", "reviewing"].includes(item.status));
  return { status: 200, body: { task: task ?? null, cycle: store.cycle.state } };
}

export async function submitImplementation(
  store: DevStore,
  agentId: string,
  taskId: string,
  body: Record<string, unknown>,
  runner: (store: DevStore, task: DevTask) => Promise<{ testRunId: string; passed: boolean; output: string }> = runTaskTests,
) {
  if (!canAgentImplement(agentId)) return { status: 403, body: securityError("ai_cannot_approve") };
  const task = store.tasks.find((item) => item.taskId === taskId) ?? null;
  if (!task || task.assignee !== agentId) return { status: 404, body: securityError("request_missing", { error: "not_found" }) };
  if (store.cycle.state !== "running") return { status: 403, body: securityError("kill_switch_active") };
  if (task.status === "awaiting_human") {
    const pending = store.approvals.find((item) => item.taskId === task.taskId && item.status === "pending");
    return { status: 202, body: { decision: "require_approval", task, approvalId: pending?.approvalId, requestHash: pending?.requestHash } };
  }
  if (!["assigned", "implementing"].includes(task.status)) {
    return { status: 403, body: securityError("request_not_pending") };
  }

  const targetPath = String(body.targetPath ?? task.worktreePath);
  const write = authorizeWorktreeWrite({ agentId: "ai_agent", worktreePath: task.worktreePath, targetPath });
  if (!write.ok) return { status: 403, body: securityError(write.reason ?? "authorization_denied") };

  if (task.status === "assigned") transitionTask(task, "implementing");
  task.investigation = String(body.investigation ?? task.investigation ?? "");
  task.patchSummary = String(body.patchSummary ?? "");
  task.submittedAt = new Date().toISOString();

  if (task.sensitive && !store.approvals.some((item) => item.taskId === task.taskId && item.status === "approved")) {
    const existing = store.approvals.find((item) => item.taskId === task.taskId && item.status === "pending");
    const approvalId = existing?.approvalId ?? newId("devappr");
    if (!existing) {
      store.approvals.unshift({
        approvalId,
        taskId: task.taskId,
        requestHash: approvalHash(task),
        status: "pending",
        reason: "sensitive_development_change",
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
    }
    task.approvalId = approvalId;
    transitionTask(task, "awaiting_human");
    recordHistory(store, task, "awaiting_human_approval");
    return { status: 202, body: { decision: "require_approval", task, approvalId, requestHash: approvalHash(task) } };
  }

  transitionTask(task, "testing");
  const test = await runner(store, task);
  if (test.testRunId && !store.testRuns.some((item) => item.testRunId === test.testRunId)) {
    store.testRuns.unshift({
      testRunId: test.testRunId,
      taskId: task.taskId,
      command: "injected",
      passed: test.passed,
      output: test.output,
      durationMs: 0,
      createdAt: new Date().toISOString(),
    });
    task.testRunId = test.testRunId;
  }
  if (!test.passed) {
    return failOrRetry(store, task, "tests_failed");
  }
  transitionTask(task, "reviewing");
  recordHistory(store, task, "submitted_for_review");
  recordEvent(store, { eventType: "dev.task.submitted", agentId, taskId, decision: "allow" });
  return { status: 200, body: { task, test } };
}

export function submitReview(store: DevStore, agentId: string, taskId: string, body: Record<string, unknown>) {
  if (!canAgentSubmitReview(agentId)) return { status: 403, body: securityError("auditor_read_only") };
  const task = store.tasks.find((item) => item.taskId === taskId) ?? null;
  if (!task) return { status: 404, body: securityError("request_missing", { error: "not_found" }) };
  if (task.status !== "reviewing") return { status: 403, body: securityError("request_not_pending") };
  const verdict = body.verdict === "pass" || body.verdict === "fail" || body.verdict === "needs_human" ? body.verdict : "fail";
  const review = {
    reviewId: newId("review"),
    taskId,
    reviewerId: "auditor" as const,
    verdict,
    evidence: String(body.evidence ?? ""),
    createdAt: new Date().toISOString(),
  };
  store.reviews.unshift(review);
  task.reviewId = review.reviewId;
  recordEvent(store, { eventType: "dev.review.recorded", agentId, taskId, decision: verdict, metadata: { reviewId: review.reviewId } });
  return decideAfterReview(store, task, verdict);
}

export function decideDevApproval(
  store: DevStore,
  humanId: string,
  approvalId: string,
  body: Record<string, unknown>,
  mfaVerified: boolean,
) {
  if (!mfaVerified) return { status: 401, body: securityError("mfa_session_required") };
  const approval = store.approvals.find((item) => item.approvalId === approvalId) ?? null;
  if (!approval) return { status: 404, body: securityError("request_missing", { error: "not_found" }) };
  const task = store.tasks.find((item) => item.taskId === approval.taskId) ?? null;
  if (!task) return { status: 404, body: securityError("request_missing", { error: "not_found" }) };
  if (approval.status !== "pending") return { status: 403, body: securityError("request_not_pending") };
  if (String(body.requestHash ?? "") !== approval.requestHash) {
    return { status: 403, body: securityError("request_hash_mismatch") };
  }
  const decision = body.decision === "approve" ? "approve" : "reject";
  approval.status = decision === "approve" ? "approved" : "rejected";
  approval.decidedByHumanId = humanId;
  approval.decidedAt = new Date().toISOString();
  if (decision === "reject") {
    transitionTask(task, "rejected");
    releaseLock(store.locks, task.taskId);
    recordHistory(store, task, "human_rejected");
    return { status: 200, body: { approval, task } };
  }
  transitionTask(task, "implementing");
  recordHistory(store, task, "human_approved");
  recordEvent(store, { eventType: "dev.approval.decided", humanId, taskId: task.taskId, decision: "allow" });
  return { status: 200, body: { approval, task } };
}

export async function tickDevelopment(store: DevStore, runtime: LocalStore, health: Record<string, boolean>) {
  expireLocks(store.locks);
  refreshBudgetDay(store);
  if (runtime.killSwitch.active) {
    stopDevelopment(store, "governance", "runtime_kill_switch");
    return;
  }
  if (store.cycle.state !== "running") return;

  timeoutTasks(store);
  if (!health.auditor) {
    noteFailure(store, "auditor_unhealthy");
    return;
  }

  await ingestBaselineFindings(store);
  prioritizeAndQueue(store);
  assignQueuedTasks(store, health);
}

async function ingestBaselineFindings(store: DevStore) {
  const seeds = [
    {
      title: "Sibling worktrees remain on the pre-JIT checkpoint",
      evidence: "HIAI-hi-agent, HIAI-ai-agent, and HIAI-auditor are clean at 6c10b87 while Governance holds the live JIT runtime.",
      severity: "high" as const,
      sensitive: true,
    },
    {
      title: "Deploy workflow publishes on push to main",
      evidence: ".github/workflows/deploy.yml deploys SAM and Amplify when main is updated.",
      severity: "critical" as const,
      sensitive: true,
    },
  ];
  for (const seed of seeds) {
    if (store.findings.some((item) => item.title === seed.title)) continue;
    store.findings.unshift({
      findingId: newId("find"),
      title: seed.title,
      severity: seed.severity,
      evidence: seed.evidence,
      source: "governance.scan",
      sensitive: seed.sensitive,
      createdAt: new Date().toISOString(),
    });
  }
}

function prioritizeAndQueue(store: DevStore) {
  const ranked = [...store.findings].sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
  for (const finding of ranked) {
    if (finding.taskId) continue;
    if (store.tasks.some((task) => task.findingId === finding.findingId)) continue;
    const binding = worktreeFor("ai_agent");
    if (!binding) continue;
    const task: DevTask = {
      taskId: newId("devtask"),
      findingId: finding.findingId,
      title: finding.title,
      assignee: "ai_agent",
      worktreePath: binding.worktreePath,
      branch: binding.branch,
      status: "identified",
      sensitive: finding.sensitive,
      retries: 0,
      maxRetries: DEV_POLICY.maxRetries,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    transitionTask(task, "queued");
    finding.taskId = task.taskId;
    store.tasks.unshift(task);
    recordHistory(store, task, "queued");
  }
}

function assignQueuedTasks(store: DevStore, health: Record<string, boolean>) {
  if (!health.ai_agent) return;
  const active = store.tasks.filter((task) => task.assignee === "ai_agent" && ["assigned", "implementing", "awaiting_human", "testing", "reviewing"].includes(task.status));
  if (active.length >= DEV_POLICY.maxTasksPerAgent) return;
  const next = store.tasks.find((task) => task.status === "queued" && task.assignee === "ai_agent");
  if (!next) return;
  const lock = acquireLock({
    locks: store.locks,
    worktreePath: next.worktreePath,
    holderAgentId: "ai_agent",
    taskId: next.taskId,
  });
  if (!lock.ok) return;
  transitionTask(next, "assigned");
  next.assignedAt = new Date().toISOString();
  next.timeoutAt = new Date(Date.now() + DEV_POLICY.maxTaskRuntimeMs).toISOString();
  recordHistory(store, next, "assigned");
  recordEvent(store, { eventType: "dev.task.assigned", agentId: "ai_agent", taskId: next.taskId, decision: "allow" });
}

async function runTaskTests(store: DevStore, task: DevTask) {
  if (!consumeBudget(store, "test")) {
    pauseDevelopment(store, "governance", "daily_test_budget_exhausted");
    return { testRunId: "", passed: false, output: "daily_test_budget_exhausted" };
  }
  const started = Date.now();
  let passed = false;
  let output = "";
  try {
    const result = await execFileAsync("npm", ["test"], {
      cwd: task.worktreePath,
      timeout: Math.min(DEV_POLICY.maxTaskRuntimeMs, 120_000),
      env: { ...process.env, AGENT_AUTH_REQUIRE_TOKEN: "true" },
    });
    passed = true;
    output = `${result.stdout}\n${result.stderr}`.slice(-4000);
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message?: string };
    output = `${err.stdout ?? ""}\n${err.stderr ?? ""}\n${err.message ?? "test_failed"}`.slice(-4000);
  }
  const testRunId = newId("testrun");
  store.testRuns.unshift({
    testRunId,
    taskId: task.taskId,
    command: "npm test",
    passed,
    output,
    durationMs: Date.now() - started,
    createdAt: new Date().toISOString(),
  });
  task.testRunId = testRunId;
  return { testRunId, passed, output };
}

function decideAfterReview(store: DevStore, task: DevTask, verdict: "pass" | "fail" | "needs_human") {
  if (verdict === "needs_human" || (task.sensitive && verdict === "pass" && !store.approvals.some((item) => item.taskId === task.taskId && item.status === "approved"))) {
    if (!store.approvals.some((item) => item.taskId === task.taskId && item.status === "pending")) {
      const approvalId = newId("devappr");
      store.approvals.unshift({
        approvalId,
        taskId: task.taskId,
        requestHash: approvalHash(task),
        status: "pending",
        reason: "sensitive_or_review_requested_human",
        expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
      task.approvalId = approvalId;
    }
    transitionTask(task, "awaiting_human");
    recordHistory(store, task, "awaiting_human_approval");
    return { status: 202, body: { decision: "require_approval", task } };
  }
  if (verdict !== "pass") {
    return failOrRetry(store, task, "auditor_rejected");
  }
  const tests = store.testRuns.find((item) => item.testRunId === task.testRunId);
  if (DEV_POLICY.requireTests && !tests?.passed) {
    return failOrRetry(store, task, "tests_required");
  }
  transitionTask(task, "accepted");
  const pr = {
    prId: newId("pr"),
    taskId: task.taskId,
    branch: task.branch,
    title: task.title,
    status: "proposed" as const,
    mergeAllowed: false as const,
    deployAllowed: false as const,
    createdAt: new Date().toISOString(),
  };
  store.pullRequests.unshift(pr);
  task.prId = pr.prId;
  releaseLock(store.locks, task.taskId);
  store.cycle.consecutiveFailures = 0;
  recordHistory(store, task, "accepted_pr_proposed");
  recordEvent(store, { eventType: "dev.task.accepted", taskId: task.taskId, decision: "allow", metadata: { prId: pr.prId, mergeAllowed: false } });
  return { status: 200, body: { task, pullRequest: pr } };
}

function failOrRetry(store: DevStore, task: DevTask, reason: string) {
  task.retries += 1;
  if (task.status !== "failed") transitionTask(task, "failed");
  if (task.retries >= task.maxRetries) {
    releaseLock(store.locks, task.taskId);
    noteFailure(store, reason);
    recordHistory(store, task, reason);
    return { status: 403, body: securityError(reason) };
  }
  transitionTask(task, "queued");
  releaseLock(store.locks, task.taskId);
  recordHistory(store, task, `${reason}_retry`);
  return { status: 409, body: { decision: "retry", reason, retries: task.retries } };
}

function timeoutTasks(store: DevStore) {
  const now = Date.now();
  for (const task of store.tasks) {
    if (!task.timeoutAt || Date.parse(task.timeoutAt) > now) continue;
    if (["accepted", "rejected", "failed", "stopped"].includes(task.status)) continue;
    failOrRetry(store, task, "task_timeout");
  }
}

function noteFailure(store: DevStore, reason: string) {
  store.cycle.consecutiveFailures += 1;
  recordEvent(store, { eventType: "dev.cycle.failure", decision: "deny", metadata: { reason, consecutiveFailures: store.cycle.consecutiveFailures } });
  if (store.cycle.consecutiveFailures >= DEV_POLICY.autoPauseAfterFailures) {
    pauseDevelopment(store, "governance", "repeated_failures");
  }
}

function refreshBudgetDay(store: DevStore) {
  const day = new Date().toISOString().slice(0, 10);
  if (store.budget.day === day) return;
  store.budget = {
    day,
    modelUsed: 0,
    testsUsed: 0,
    modelLimit: DEV_POLICY.dailyModelBudget,
    testLimit: DEV_POLICY.dailyTestBudget,
  };
}

function severityRank(severity: DevFinding["severity"]): number {
  return { low: 1, medium: 2, high: 3, critical: 4 }[severity];
}

export async function probeAgentHealth(): Promise<Record<string, boolean>> {
  const targets = {
    hi_agent: process.env.HI_AGENT_URL ?? "http://127.0.0.1:8790/health",
    ai_agent: process.env.AI_AGENT_URL ? `${process.env.AI_AGENT_URL.replace(/\/$/, "")}/health` : "http://127.0.0.1:8791/health",
    auditor: process.env.AUDITOR_URL ?? "http://127.0.0.1:8792/health",
    governance: `http://127.0.0.1:${process.env.GOVERNANCE_PORT ?? 8788}/health`,
  };
  const health: Record<string, boolean> = {};
  await Promise.all(
    Object.entries(targets).map(async ([id, url]) => {
      try {
        const response = await fetch(url);
        health[id] = response.ok;
      } catch {
        health[id] = false;
      }
    }),
  );
  return health;
}
