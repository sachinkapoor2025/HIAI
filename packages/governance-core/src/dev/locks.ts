import { newId } from "../hash.js";
import { DEV_POLICY, type DevAgentId, type DevLock } from "./types.js";

export function activeLock(locks: DevLock[], worktreePath: string, now = new Date()): DevLock | null {
  return (
    locks.find(
      (lock) => lock.worktreePath === worktreePath && Date.parse(lock.expiresAt) > now.getTime(),
    ) ?? null
  );
}

export function acquireLock(input: {
  locks: DevLock[];
  worktreePath: string;
  holderAgentId: DevAgentId;
  taskId: string;
  now?: Date;
  ttlMs?: number;
}): { ok: true; lock: DevLock } | { ok: false; reason: string } {
  const now = input.now ?? new Date();
  const existing = activeLock(input.locks, input.worktreePath, now);
  if (existing && existing.taskId !== input.taskId) {
    return { ok: false, reason: "worktree_locked" };
  }
  if (existing && existing.holderAgentId !== input.holderAgentId) {
    return { ok: false, reason: "worktree_locked" };
  }
  if (existing) return { ok: true, lock: existing };
  const lock: DevLock = {
    lockId: newId("lock"),
    worktreePath: input.worktreePath,
    holderAgentId: input.holderAgentId,
    taskId: input.taskId,
    acquiredAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + (input.ttlMs ?? DEV_POLICY.lockTtlMs)).toISOString(),
  };
  input.locks.unshift(lock);
  return { ok: true, lock };
}

export function releaseLock(locks: DevLock[], taskId: string): void {
  for (let index = locks.length - 1; index >= 0; index -= 1) {
    if (locks[index]?.taskId === taskId) locks.splice(index, 1);
  }
}

export function expireLocks(locks: DevLock[], now = new Date()): DevLock[] {
  const expired = locks.filter((lock) => Date.parse(lock.expiresAt) <= now.getTime());
  for (const lock of expired) releaseLock(locks, lock.taskId);
  return expired;
}
