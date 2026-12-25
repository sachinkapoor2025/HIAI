export interface CapabilityRecord {
  capabilityId: string;
  taskId: string;
  agentId: string;
  operation: string;
  resource: string;
  expiresAt: string;
  revokedAt?: string;
  usedAt?: string;
}

export function capabilityUsable(capability: CapabilityRecord | null, now = new Date()): { ok: boolean; reason?: string } {
  if (!capability) return { ok: false, reason: "capability_missing" };
  if (capability.revokedAt) return { ok: false, reason: "capability_revoked" };
  if (Date.parse(capability.expiresAt) <= now.getTime()) return { ok: false, reason: "capability_expired" };
  return { ok: true };
}
