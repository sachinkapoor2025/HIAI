import { describe, expect, it } from "vitest";
import { emptyDevStore } from "../../../packages/governance-core/src/index.ts";
import { emptyStore } from "./store.ts";
import {
  currentAssignment,
  decideDevApproval,
  pauseDevelopment,
  recordFinding,
  resumeDevelopment,
  stopDevelopment,
  submitImplementation,
  submitReview,
  tickDevelopment,
} from "./dev.ts";

async function passTests() {
  return { testRunId: "testrun_1", passed: true, output: "ok" };
}

describe("development orchestrator security", () => {
  it("starts paused and does not assign work until resumed", async () => {
    const store = emptyDevStore();
    await tickDevelopment(store, emptyStore(), { auditor: true, ai_agent: true, hi_agent: true, governance: true });
    expect(store.cycle.state).toBe("paused");
    expect(store.tasks).toHaveLength(0);
  });

  it("rejects findings from non-auditor agents", () => {
    const store = emptyDevStore();
    const result = recordFinding(store, "ai_agent", { title: "x", evidence: "y" });
    expect(result.status).toBe(403);
  });

  it("requires MFA for human development approval", () => {
    const store = emptyDevStore();
    store.approvals.push({
      approvalId: "devappr_1",
      taskId: "devtask_1",
      requestHash: "abc",
      status: "pending",
      reason: "sensitive",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    const denied = decideDevApproval(store, "human_1", "devappr_1", { decision: "approve", requestHash: "abc" }, false);
    expect(denied.status).toBe(401);
  });

  it("runs a non-sensitive task through tests and independent review without merging", async () => {
    const store = emptyDevStore();
    resumeDevelopment(store, "human_1");
    store.tasks.push({
      taskId: "devtask_safe",
      findingId: "find_safe",
      title: "Add isolation coverage",
      assignee: "ai_agent",
      worktreePath: "/Users/sachinkapoor/Projects/HIAI-ai-agent",
      branch: "feature/ai-agent-jit",
      status: "assigned",
      sensitive: false,
      retries: 0,
      maxRetries: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const assignment = currentAssignment(store, "ai_agent").body as { task: { taskId: string } | null };
    expect(assignment.task?.taskId).toBe("devtask_safe");
    const submitted = await submitImplementation(
      store,
      "ai_agent",
      "devtask_safe",
      { investigation: "checked locks", patchSummary: "tests only", targetPath: "/Users/sachinkapoor/Projects/HIAI-ai-agent" },
      passTests,
    );
    expect(submitted.status).toBe(200);
    const reviewed = submitReview(store, "auditor", "devtask_safe", { verdict: "pass", evidence: "tests passed" });
    expect(reviewed.status).toBe(200);
    expect(store.pullRequests[0]?.mergeAllowed).toBe(false);
    expect(store.pullRequests[0]?.deployAllowed).toBe(false);
  });

  it("holds sensitive work for human approval and stops on emergency halt", async () => {
    const store = emptyDevStore();
    resumeDevelopment(store, "human_1");
    recordFinding(store, "auditor", {
      title: "Rotate agent secrets",
      evidence: "credential handling change",
      severity: "critical",
    });
    await tickDevelopment(store, emptyStore(), { auditor: true, ai_agent: true, hi_agent: true, governance: true });
    const taskId = store.tasks[0].taskId;
    const submitted = await submitImplementation(
      store,
      "ai_agent",
      taskId,
      { investigation: "secret path", patchSummary: "rotate", targetPath: "/Users/sachinkapoor/Projects/HIAI-ai-agent" },
      passTests,
    );
    expect(submitted.status).toBe(202);
    stopDevelopment(store, "human_1", "human_stop");
    expect(store.cycle.state).toBe("stopped");
    expect(store.locks).toHaveLength(0);
    pauseDevelopment(store, "human_1", "noop");
  });
});
