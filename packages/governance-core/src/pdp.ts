import { lookupOperation } from "./catalog.js";
import { hashArgs } from "./hash.js";
import { POLICY_VERSION, type PolicyDecision, type PolicyRequest } from "./types.js";

function deny(
  reason: string,
  request: PolicyRequest,
  extras?: Partial<PolicyDecision>,
): PolicyDecision {
  const spec = lookupOperation(request.operation);
  return {
    decision: "deny",
    reason,
    policyVersion: POLICY_VERSION,
    risk: spec.risk,
    operationClass: spec.class,
    argsHash: hashArgs(request.args),
    ...extras,
  };
}

export function evaluatePolicy(request: PolicyRequest): PolicyDecision {
  const spec = lookupOperation(request.operation);
  const argsHash = hashArgs(request.args);

  if (!request.storeAvailable) {
    return deny("governance_store_unavailable", request);
  }

  if (!request.killSwitch.available) {
    return deny("kill_switch_unavailable", request);
  }

  if (request.killSwitch.active) {
    return deny("kill_switch_active", request);
  }

  if (request.actorKind === "agent" && request.operation === "kill_switch.clear") {
    return deny("agent_cannot_clear_kill_switch", request);
  }

  if (spec.class === "prohibited") {
    return deny("prohibited_operation", request);
  }

  if (spec.class === "unknown") {
    return deny("default_deny", request);
  }

  if (request.actorKind !== "agent") {
    return deny("ai_api_requires_agent_identity", request);
  }

  if (!request.agent || request.agent.status !== "active") {
    return deny("agent_identity_invalid", request);
  }

  if (request.agent.agentId !== request.agentId || request.actorId !== request.agentId) {
    return deny("agent_identity_mismatch", request);
  }

  if (!request.task) {
    return deny("task_not_found", request);
  }

  if (request.task.agentId !== request.agentId) {
    return deny("task_agent_mismatch", request);
  }

  if (request.task.humanId !== request.humanId) {
    return deny("task_human_mismatch", request);
  }

  if (request.task.status === "stopped") {
    return deny("task_stopped", request);
  }

  if (new Date(request.task.expiresAt).getTime() <= request.now.getTime()) {
    return deny("task_expired", request);
  }

  if (request.nonceSeen) {
    return deny("replay_detected", request);
  }

  if (!request.task.allowedOperations.includes(request.operation)) {
    return deny("operation_out_of_scope", request);
  }

  if (!resourceAllowed(request.resource, request.task.allowedResources)) {
    return deny("resource_out_of_scope", request);
  }

  if (!validateArgs(request.operation, request.args)) {
    return deny("invalid_tool_arguments", request);
  }

  if (spec.requiresApproval) {
    const approval = request.approval;
    if (!approval || approval.status !== "approved") {
      return {
        decision: "require_approval",
        reason: "human_approval_required",
        policyVersion: POLICY_VERSION,
        risk: spec.risk,
        operationClass: spec.class,
        argsHash,
      };
    }

    if (approval.decidedByHumanId && approval.decidedByHumanId === request.agentId) {
      return deny("ai_cannot_approve_own_request", request);
    }

    if (!approval.decidedByHumanId) {
      return deny("approval_missing_human", request);
    }

    if (new Date(approval.expiresAt).getTime() <= request.now.getTime()) {
      return deny("approval_expired", request);
    }

    const bound =
      approval.taskId === request.task.taskId &&
      approval.operation === request.operation &&
      approval.resource === request.resource &&
      approval.argsHash === argsHash;

    if (!bound) {
      return deny("approval_binding_mismatch", request);
    }
  }

  return {
    decision: "allow",
    reason: "policy_allow",
    policyVersion: POLICY_VERSION,
    risk: spec.risk,
    operationClass: spec.class,
    argsHash,
  };
}

export function resourceAllowed(resource: string, allowed: string[]): boolean {
  return allowed.some((entry) => resource === entry || resource.startsWith(`${entry}/`) || entry.endsWith("/*") && resource.startsWith(entry.slice(0, -1)));
}

export function validateArgs(operation: string, args: Record<string, unknown>): boolean {
  if (operation === "document.read") {
    return Object.keys(args).length === 0;
  }
  if (operation === "document.write") {
    return typeof args.content === "string" && args.content.length > 0 && args.content.length <= 20_000;
  }
  if (operation === "finance.transfer") {
    return typeof args.amount === "number" && args.amount > 0 && typeof args.currency === "string";
  }
  return false;
}

export function humanMayDecideApproval(actorKind: string, actorId: string, agentId: string): boolean {
  return actorKind === "human" && actorId !== agentId;
}
