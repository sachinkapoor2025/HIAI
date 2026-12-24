import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AgentRecord, ApprovalRecord, AuditEvent, TaskRecord } from "../../../packages/governance-core/src/types.ts";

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
  tasks: TaskRecord[];
  approvals: ApprovalRecord[];
  connections: ConnectionRecord[];
  vault: Record<string, string>;
  documents: Record<string, string>;
  nonces: string[];
  audit: AuditEvent[];
  killSwitch: KillSwitchRecord;
  sessions: Record<string, { humanId: string; mfa: boolean; exp: number }>;
}

const STORE_PATH = path.resolve(process.cwd(), "../../data/local-store.json");

export function emptyStore(): LocalStore {
  return {
    humans: [],
    agents: [
      {
        agentId: "agent_builder",
        status: "active",
        createdByHumanId: "system",
      },
    ],
    tasks: [],
    approvals: [],
    connections: [],
    vault: {},
    documents: {
      "approved/welcome.txt":
        "HAI approved brief\n\nThis document is inside the human-authorized folder.\nThe AI may request document.read.\nGovernance verifies the task scope.\nThe Execution Broker reads the file.\nThe AI receives this text only.\nPermanent credentials stay in the vault.\n",
    },
    nonces: [],
    audit: [],
    killSwitch: { available: true, active: false, scope: "global" },
    sessions: {},
  };
}

export async function loadStore(): Promise<LocalStore> {
  try {
    const raw = await readFile(STORE_PATH, "utf8");
    return { ...emptyStore(), ...JSON.parse(raw) } as LocalStore;
  } catch {
    const store = emptyStore();
    await saveStore(store);
    return store;
  }
}

export async function saveStore(store: LocalStore): Promise<void> {
  await mkdir(path.dirname(STORE_PATH), { recursive: true });
  await writeFile(STORE_PATH, JSON.stringify(store, null, 2));
}
