import { emptyDevStore, type DevStore } from "../../../packages/governance-core/src/index.ts";
import {
  ensurePostgres,
  postgresAvailable,
  readJsonDevStore,
  readPostgresDevStore,
  writeJsonDevStore,
  writePostgresDevStore,
} from "../../../packages/local-runtime/src/persist.ts";

async function usePostgres(): Promise<string | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  return (await postgresAvailable(url)) ? url : null;
}

export async function loadDevStore(): Promise<DevStore> {
  const fallback = emptyDevStore();
  const url = await usePostgres();
  if (url) {
    await ensurePostgres(url);
    const stored = await readPostgresDevStore(url, fallback);
    return mergeDevStore(fallback, stored);
  }
  return mergeDevStore(fallback, await readJsonDevStore(fallback));
}

export async function saveDevStore(store: DevStore): Promise<void> {
  const url = await usePostgres();
  if (url) {
    await ensurePostgres(url);
    await writePostgresDevStore(url, store);
    return;
  }
  await writeJsonDevStore(store);
}

function mergeDevStore(fallback: DevStore, stored: DevStore): DevStore {
  return {
    ...fallback,
    ...stored,
    cycle: stored.cycle ?? fallback.cycle,
    findings: stored.findings ?? [],
    tasks: stored.tasks ?? [],
    locks: stored.locks ?? [],
    approvals: stored.approvals ?? [],
    testRuns: stored.testRuns ?? [],
    reviews: stored.reviews ?? [],
    pullRequests: stored.pullRequests ?? [],
    budget: stored.budget ?? fallback.budget,
    events: stored.events ?? [],
    history: stored.history ?? [],
  };
}
