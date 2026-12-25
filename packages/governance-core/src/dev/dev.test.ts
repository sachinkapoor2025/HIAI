import { describe, expect, it } from "vitest";
import { acquireLock, authorizeWorktreeWrite, canAgentApprove, emptyDevStore, expireLocks, isSensitiveChange, releaseLock, transitionTask } from "./index.js";

describe("development orchestrator controls", () => {
  it("starts paused and denies agent approval", () => {
    const store = emptyDevStore();
    expect(store.cycle.state).toBe("paused");
    expect(canAgentApprove("ai_agent")).toBe(false);
    expect(canAgentApprove("auditor")).toBe(false);
    expect(canAgentApprove("hi_agent")).toBe(false);
  });

  it("prevents two agents from locking the same worktree", () => {
    const locks = emptyDevStore().locks;
    const first = acquireLock({
      locks,
      worktreePath: "/Users/sachinkapoor/Projects/HIAI-ai-agent",
      holderAgentId: "ai_agent",
      taskId: "devtask_1",
    });
    const second = acquireLock({
      locks,
      worktreePath: "/Users/sachinkapoor/Projects/HIAI-ai-agent",
      holderAgentId: "auditor",
      taskId: "devtask_2",
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe("worktree_locked");
  });

  it("denies writes outside the assigned worktree and onto main", () => {
    expect(
      authorizeWorktreeWrite({
        agentId: "ai_agent",
        worktreePath: "/Users/sachinkapoor/Projects/HIAI-ai-agent",
        targetPath: "/Users/sachinkapoor/Projects/HIAI-governance/package.json",
      }).reason,
    ).toBe("path_outside_worktree");
    expect(
      authorizeWorktreeWrite({
        agentId: "ai_agent",
        worktreePath: "/Users/sachinkapoor/Projects/HIAI",
        targetPath: "/Users/sachinkapoor/Projects/HIAI/package.json",
      }).ok,
    ).toBe(false);
  });

  it("marks auth and deploy changes as sensitive", () => {
    expect(isSensitiveChange({ path: "services/governance-api/src/agent-secrets.ts" })).toBe(true);
    expect(isSensitiveChange({ title: "Improve auditor finding titles" })).toBe(false);
  });

  it("enforces the task lifecycle and releases expired locks", () => {
    const store = emptyDevStore(new Date("2026-12-25T00:00:00.000Z"));
    store.tasks.push({
      taskId: "devtask_1",
      findingId: "find_1",
      title: "Add isolation test",
      assignee: "ai_agent",
      worktreePath: "/Users/sachinkapoor/Projects/HIAI-ai-agent",
      branch: "feature/ai-agent-jit",
      status: "queued",
      sensitive: false,
      retries: 0,
      maxRetries: 3,
      createdAt: "2026-12-25T00:00:00.000Z",
      updatedAt: "2026-12-25T00:00:00.000Z",
    });
    expect(transitionTask(store.tasks[0], "accepted").ok).toBe(false);
    expect(transitionTask(store.tasks[0], "assigned").ok).toBe(true);
    acquireLock({
      locks: store.locks,
      worktreePath: store.tasks[0].worktreePath,
      holderAgentId: "ai_agent",
      taskId: "devtask_1",
      now: new Date("2026-12-25T00:00:00.000Z"),
      ttlMs: 1,
    });
    const expired = expireLocks(store.locks, new Date("2026-12-25T00:00:01.000Z"));
    expect(expired).toHaveLength(1);
    releaseLock(store.locks, "devtask_1");
    expect(store.locks).toHaveLength(0);
  });
});
