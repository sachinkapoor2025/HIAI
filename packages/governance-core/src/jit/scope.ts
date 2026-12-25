import { hashArgs, sha256, stableStringify } from "../hash.js";
import { resourceAllowed } from "../pdp.js";
import type { JitScope } from "./types.js";

export function normalizeScope(scope: JitScope): JitScope {
  return {
    operations: [...new Set(scope.operations.map((item) => item.trim()).filter(Boolean))].sort(),
    resources: [...new Set(scope.resources.map((item) => item.trim()).filter(Boolean))].sort(),
    argsHash: scope.argsHash,
  };
}

export function jitRequestHash(input: {
  agentId: string;
  taskId: string;
  scope: JitScope;
  args: Record<string, unknown>;
  requestedTtlMs: number;
  maxUses: number;
  nonce: string;
}): string {
  return sha256(
    stableStringify({
      agentId: input.agentId,
      taskId: input.taskId,
      scope: normalizeScope(input.scope),
      args: input.args,
      requestedTtlMs: input.requestedTtlMs,
      maxUses: input.maxUses,
      nonce: input.nonce,
    }),
  );
}

export function scopeCoversOperation(scope: JitScope, operation: string, resource: string, args: Record<string, unknown>): boolean {
  if (!scope.operations.includes(operation)) return false;
  if (!resourceAllowed(resource, scope.resources)) return false;
  if (scope.argsHash && scope.argsHash !== hashArgs(args)) return false;
  return true;
}

export function scopeWithinTask(scope: JitScope, allowedOperations: string[], allowedResources: string[]): boolean {
  if (scope.operations.length === 0 || scope.resources.length === 0) return false;
  if (!scope.operations.every((operation) => allowedOperations.includes(operation))) return false;
  return scope.resources.every((resource) => resourceAllowed(resource, allowedResources) || allowedResources.includes(resource));
}

export function clampTtl(requestedTtlMs: number | undefined, fallback: number, max: number, min: number): number {
  const value = Number.isFinite(requestedTtlMs) ? Number(requestedTtlMs) : fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export function clampUses(requested: number | undefined, fallback: number, cap: number): number {
  const value = Number.isFinite(requested) ? Math.floor(Number(requested)) : fallback;
  return Math.min(cap, Math.max(1, value));
}
