import { sha256, stableStringify } from "../hash.js";
import { redactValue } from "../redact.js";
import type { AuditVerifyResult, JitAuditEvent } from "./types.js";

export const AUDIT_GENESIS_HASH = "0".repeat(64);

function omitUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => omitUndefined(item));
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (nested === undefined) continue;
      output[key] = omitUndefined(nested);
    }
    return output;
  }
  return value;
}

export function auditEventHash(event: Omit<JitAuditEvent, "eventHash">): string {
  const { eventHash: _ignored, ...rest } = event as JitAuditEvent;
  return sha256(stableStringify(omitUndefined(rest)));
}

export function appendAuditEvent(
  chain: JitAuditEvent[],
  event: Omit<JitAuditEvent, "seq" | "prevHash" | "eventHash" | "eventId" | "ts"> & {
    eventId: string;
    ts: string;
  },
): JitAuditEvent {
  const prev = chain[0];
  const unsigned: Omit<JitAuditEvent, "eventHash"> = {
    ...event,
    seq: (prev?.seq ?? 0) + 1,
    prevHash: prev?.eventHash ?? AUDIT_GENESIS_HASH,
    metadata: redactValue(event.metadata ?? {}) as Record<string, unknown>,
  };
  const chained: JitAuditEvent = {
    ...unsigned,
    eventHash: auditEventHash(unsigned),
  };
  chain.unshift(chained);
  return chained;
}

export function verifyAuditChain(chain: JitAuditEvent[]): AuditVerifyResult {
  if (chain.length === 0) return { ok: true, length: 0 };
  const chronological = [...chain].sort((a, b) => a.seq - b.seq);
  let prevHash = AUDIT_GENESIS_HASH;
  for (let index = 0; index < chronological.length; index += 1) {
    const event = chronological[index];
    if (!event.eventHash || !event.prevHash || !event.seq) {
      return { ok: false, length: chain.length, brokenAt: event.seq ?? index, reason: "audit_event_unhashed" };
    }
    if (event.seq !== index + 1) {
      return { ok: false, length: chain.length, brokenAt: event.seq, reason: "audit_sequence_gap" };
    }
    if (event.prevHash !== prevHash) {
      return { ok: false, length: chain.length, brokenAt: event.seq, reason: "audit_prev_hash_mismatch" };
    }
    const { eventHash, ...unsigned } = event;
    if (auditEventHash(unsigned) !== eventHash) {
      return { ok: false, length: chain.length, brokenAt: event.seq, reason: "audit_event_hash_mismatch" };
    }
    prevHash = eventHash;
  }
  return { ok: true, length: chain.length };
}
