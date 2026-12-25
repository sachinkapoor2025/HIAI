import { lookupOperation } from "../catalog.js";
import { hashArgs } from "../hash.js";
import { evaluatePolicy, humanMayDecideApproval } from "../pdp.js";
import { POLICY_VERSION, type AgentRecord, type ApprovalRecord, type KillSwitchState, type PolicyDecision, type TaskRecord } from "../types.js";
import { clampTtl, clampUses, jitRequestHash, normalizeScope, scopeWithinTask } from "./scope.js";
import { JIT_POLICY, type JitAccessRequest, type JitScope } from "./types.js";

export interface JitEvaluationInput {
  actorKind: "human" | "agent" | "system";
  actorId: string;
  agentId: string;
  humanId: string;
  task: TaskRecord | null;
  agent: AgentRecord | null;
  scope: JitScope;
  args: Record<string, unknown>;
  approval: ApprovalRecord | null;
  killSwitch: KillSwitchState;
  nonceSeen: boolean;
  storeAvailable: boolean;
  now: Date;
}

export interface JitEvaluation {
  decision: PolicyDecision["decision"];
  reason: string;
  policyVersion: string;
  risk: PolicyDecision["risk"];
  requiresApproval: boolean;
  argsHash: string;
  scope: JitScope;
}

export function evaluateJitRequest(input: JitEvaluationInput): JitEvaluation {
  const scope = normalizeScope({
    ...input.scope,
    argsHash: input.scope.argsHash ?? hashArgs(input.args),
  });

  if (scope.operations.length === 0 || scope.resources.length === 0) {
    return deny("invalid_scope", input, scope);
  }

  if (input.task && !scopeWithinTask(scope, input.task.allowedOperations, input.task.allowedResources)) {
    const operation = scope.operations[0];
    const resource = scope.resources[0];
    const probe = evaluatePolicy({
      actorKind: input.actorKind,
      actorId: input.actorId,
      humanId: input.humanId,
      agentId: input.agentId,
      task: input.task,
      agent: input.agent,
      operation,
      resource,
      args: input.args,
      approval: input.approval,
      killSwitch: input.killSwitch,
      nonceSeen: input.nonceSeen,
      storeAvailable: input.storeAvailable,
      now: input.now,
    });
    if (probe.decision === "deny") {
      return {
        decision: "deny",
        reason: probe.reason,
        policyVersion: probe.policyVersion,
        risk: probe.risk,
        requiresApproval: false,
        argsHash: probe.argsHash,
        scope,
      };
    }
    return deny("scope_out_of_task", input, scope);
  }

  let requiresApproval = false;
  let risk: PolicyDecision["risk"] = "low";
  let last: PolicyDecision | null = null;

  for (const operation of scope.operations) {
    for (const resource of scope.resources) {
      const decision = evaluatePolicy({
        actorKind: input.actorKind,
        actorId: input.actorId,
        humanId: input.humanId,
        agentId: input.agentId,
        task: input.task,
        agent: input.agent,
        operation,
        resource,
        args: input.args,
        approval: input.approval,
        killSwitch: input.killSwitch,
        nonceSeen: input.nonceSeen,
        storeAvailable: input.storeAvailable,
        now: input.now,
      });
      last = decision;
      if (decision.decision === "deny") {
        return {
          decision: "deny",
          reason: decision.reason,
          policyVersion: decision.policyVersion,
          risk: decision.risk,
          requiresApproval: false,
          argsHash: decision.argsHash,
          scope,
        };
      }
      if (decision.decision === "require_approval") requiresApproval = true;
      if (rank(decision.risk) > rank(risk)) risk = decision.risk;
    }
  }

  if (!last) return deny("default_deny", input, scope);

  if (requiresApproval) {
    return {
      decision: "require_approval",
      reason: "human_approval_required",
      policyVersion: last.policyVersion,
      risk,
      requiresApproval: true,
      argsHash: last.argsHash,
      scope,
    };
  }

  return {
    decision: "allow",
    reason: "policy_allow",
    policyVersion: last.policyVersion,
    risk,
    requiresApproval: false,
    argsHash: last.argsHash,
    scope,
  };
}

export function humanMayDecideJit(input: {
  actorKind: string;
  actorId: string;
  agentId: string;
  mfaVerified: boolean;
  request: JitAccessRequest;
  presentedHash: string;
  now?: Date;
}): { ok: boolean; reason?: string } {
  if (!input.mfaVerified) return { ok: false, reason: "mfa_session_required" };
  if (input.actorKind !== "human") return { ok: false, reason: "ai_cannot_approve" };
  if (!humanMayDecideApproval(input.actorKind, input.actorId, input.agentId)) {
    return { ok: false, reason: "agent_cannot_approve_own_request" };
  }
  if (input.actorId === input.request.agentId) {
    return { ok: false, reason: "agent_cannot_approve_own_request" };
  }
  if (input.presentedHash !== input.request.requestHash) {
    return { ok: false, reason: "request_hash_mismatch" };
  }
  const now = input.now ?? new Date();
  if (input.request.status !== "pending") return { ok: false, reason: "request_not_pending" };
  if (Date.parse(input.request.expiresAt) <= now.getTime()) return { ok: false, reason: "request_expired" };
  return { ok: true };
}

export function plannedGrantTtl(request: Pick<JitAccessRequest, "requestedTtlMs" | "requiresApproval">): number {
  const fallback = request.requiresApproval ? JIT_POLICY.defaultWriteGrantTtlMs : JIT_POLICY.defaultReadGrantTtlMs;
  return clampTtl(request.requestedTtlMs, fallback, JIT_POLICY.maxGrantTtlMs, JIT_POLICY.minGrantTtlMs);
}

export function plannedMaxUses(requested: number | undefined, requiresApproval: boolean): number {
  return clampUses(
    requested,
    requiresApproval ? JIT_POLICY.defaultWriteMaxUses : JIT_POLICY.defaultReadMaxUses,
    JIT_POLICY.maxUsesCap,
  );
}

export function buildRequestHash(input: {
  agentId: string;
  taskId: string;
  scope: JitScope;
  args: Record<string, unknown>;
  requestedTtlMs: number;
  maxUses: number;
  nonce: string;
}): string {
  return jitRequestHash(input);
}

function deny(reason: string, input: JitEvaluationInput, scope: JitScope): JitEvaluation {
  const spec = lookupOperation(scope.operations[0] ?? "");
  return {
    decision: "deny",
    reason,
    policyVersion: POLICY_VERSION,
    risk: spec.risk,
    requiresApproval: false,
    argsHash: hashArgs(input.args),
    scope,
  };
}

function rank(risk: PolicyDecision["risk"]): number {
  return { low: 1, medium: 2, high: 3, critical: 4 }[risk];
}
