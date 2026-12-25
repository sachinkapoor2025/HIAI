import type { AgentRecord, ApprovalRecord, TaskRecord } from "../../../packages/governance-core/src/types.ts";
import type {
  AccessGrant,
  AgentCredentialRecord,
  AgentSessionRecord,
  HumanApprovalDecision,
  JitAccessRequest,
  JitAuditEvent,
  RevocationRecord,
} from "../../../packages/governance-core/src/jit/types.ts";
import { hashAgentSecret } from "../../../packages/governance-core/src/jit/auth.ts";
import type { AgentMessage } from "../../../packages/protocol/src/types.ts";
import type { CapabilityRecord } from "../../../packages/local-runtime/src/capabilities.ts";
import {
  ensurePostgres,
  postgresAvailable,
  readJsonStore,
  readPostgresStore,
  writeJsonStore,
  writePostgresStore,
} from "../../../packages/local-runtime/src/persist.ts";
import { localSecretFor } from "./agent-secrets.ts";

export interface HumanRecord {
  humanId: string;
  email: string;
  passwordHash: string;
  totpSecret: string;
  mfaEnabled: boolean;
}

export interface ConnectionRecord {
  connectionId: string;
  provider: string;
  displayName: string;
  secretArn: string;
  createdByHumanId: string;
  status: "connected";
}

export interface KillSwitchRecord {
  available: boolean;
  active: boolean;
  scope: string;
  reason?: string;
  activatedByHumanId?: string;
  activatedAt?: string;
}

export interface LocalStore {
  humans: HumanRecord[];
  agents: AgentRecord[];
  tasks: Array<TaskRecord & { lastResult?: string; owner?: string }>;
  approvals: ApprovalRecord[];
  connections: ConnectionRecord[];
  vault: Record<string, string>;
  documents: Record<string, string>;
  nonces: string[];
  messageIds: string[];
  messages: AgentMessage[];
  capabilities: CapabilityRecord[];
  audit: JitAuditEvent[];
  killSwitch: KillSwitchRecord;
  sessions: Record<string, { humanId: string; mfa: boolean; exp: number }>;
  agentCredentials: AgentCredentialRecord[];
  agentSessions: AgentSessionRecord[];
  jitRequests: JitAccessRequest[];
  jitApprovals: HumanApprovalDecision[];
  grants: AccessGrant[];
  revocations: RevocationRecord[];
}

const DEFAULT_AGENTS: AgentRecord[] = [
  { agentId: "agent_builder", status: "active", createdByHumanId: "system" },
  { agentId: "ai_agent", status: "active", createdByHumanId: "system" },
  { agentId: "hi_agent", status: "active", createdByHumanId: "system" },
  { agentId: "auditor", status: "active", createdByHumanId: "system" },
];

export function emptyStore(): LocalStore {
  return {
    humans: [],
    agents: DEFAULT_AGENTS.map((agent) => ({ ...agent })),
    tasks: [],
    approvals: [],
    connections: [],
    vault: {},
    documents: {
      "approved/welcome.txt":
        "HAI approved brief\n\nThis document is inside the human-authorized folder.\nThe AI may request document.read.\nGovernance verifies the task scope.\nThe Execution Broker reads the file.\nThe AI receives this text only.\nPermanent credentials stay in the vault.\n",
    },
    nonces: [],
    messageIds: [],
    messages: [],
    capabilities: [],
    audit: [],
    killSwitch: { available: true, active: false, scope: "global" },
    sessions: {},
    agentCredentials: DEFAULT_AGENTS.map((agent) => credentialFor(agent.agentId)),
    agentSessions: [],
    jitRequests: [],
    jitApprovals: [],
    grants: [],
    revocations: [],
  };
}

function credentialFor(agentId: string): AgentCredentialRecord {
  const secret = localSecretFor(agentId) ?? `unissued-${agentId}`;
  return {
    credentialId: `cred_${agentId}`,
    agentId,
    secretHash: hashAgentSecret(secret),
    status: "active",
    createdAt: new Date().toISOString(),
  };
}

async function usePostgres(): Promise<string | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return (await postgresAvailable(url)) ? url : null;
}

export async function loadStore(): Promise<LocalStore> {
  const fallback = emptyStore();
  const url = await usePostgres();
  if (url) {
    await ensurePostgres(url);
    const stored = await readPostgresStore(url, fallback);
    return mergeStore(fallback, stored);
  }
  const stored = await readJsonStore(fallback);
  return mergeStore(fallback, stored);
}

function mergeStore(fallback: LocalStore, stored: LocalStore): LocalStore {
  const agents = [...fallback.agents];
  for (const agent of stored.agents ?? []) {
    if (!agents.some((item) => item.agentId === agent.agentId)) agents.push(agent);
  }
  const agentCredentials = [...(stored.agentCredentials ?? [])];
  for (const credential of fallback.agentCredentials) {
    if (!agentCredentials.some((item) => item.agentId === credential.agentId)) {
      agentCredentials.push(credential);
    }
  }
  return {
    ...fallback,
    ...stored,
    agents,
    agentCredentials,
    agentSessions: stored.agentSessions ?? [],
    jitRequests: stored.jitRequests ?? [],
    jitApprovals: stored.jitApprovals ?? [],
    grants: stored.grants ?? [],
    revocations: stored.revocations ?? [],
    audit: stored.audit ?? [],
  };
}

export async function saveStore(store: LocalStore): Promise<void> {
  const url = await usePostgres();
  if (url) {
    await ensurePostgres(url);
    await writePostgresStore(url, store);
    return;
  }
  await writeJsonStore(store);
}
