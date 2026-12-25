import { newId } from "../hash.js";
import type { SecurityErrorBody } from "./types.js";

export const SECURITY_ERROR_HTTP: Record<string, number> = {
  agent_identity_required: 401,
  agent_authentication_failed: 401,
  agent_session_expired: 401,
  agent_session_revoked: 401,
  mfa_session_required: 401,
  human_authentication_failed: 401,
  grant_required: 403,
  grant_expired: 403,
  grant_revoked: 403,
  grant_exhausted: 403,
  grant_scope_mismatch: 403,
  grant_agent_mismatch: 403,
  grant_task_mismatch: 403,
  request_expired: 403,
  request_hash_mismatch: 403,
  ai_cannot_approve: 403,
  agent_cannot_approve_own_request: 403,
  approval_missing_human: 403,
  kill_switch_active: 403,
  default_deny: 403,
  governance_store_unavailable: 503,
  kill_switch_unavailable: 503,
};

export function securityError(
  reason: string,
  extras?: { error?: string; correlationId?: string; code?: string },
): SecurityErrorBody {
  return {
    decision: "deny",
    error: extras?.error ?? "authorization_denied",
    code: extras?.code ?? reason,
    reason,
    correlationId: extras?.correlationId ?? newId("corr"),
    retryable: false,
  };
}

export function securityErrorStatus(reason: string): number {
  return SECURITY_ERROR_HTTP[reason] ?? 403;
}
