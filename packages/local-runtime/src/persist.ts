import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const JSON_PATH = path.resolve(process.cwd(), "data/local-store.json");
const DEV_JSON_PATH = path.resolve(process.cwd(), "data/dev-store.json");

export async function readJsonStore<T>(fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(JSON_PATH, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export async function writeJsonStore(value: unknown): Promise<void> {
  await mkdir(path.dirname(JSON_PATH), { recursive: true });
  await writeFile(JSON_PATH, JSON.stringify(value, null, 2));
}

export async function postgresAvailable(url = process.env.DATABASE_URL): Promise<boolean> {
  if (!url) return false;
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    await client.query("select 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

export async function ensurePostgres(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(`
    create table if not exists hai_state (
      id text primary key,
      payload jsonb not null,
      updated_at timestamptz not null default now()
    );
    create table if not exists hai_audit (
      event_id text primary key,
      payload jsonb not null,
      created_at timestamptz not null default now()
    );
    create table if not exists hai_dev_state (
      id text primary key,
      payload jsonb not null,
      updated_at timestamptz not null default now()
    );
  `);
  await client.end();
}

export async function readPostgresStore<T>(url: string, fallback: T): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const result = await client.query("select payload from hai_state where id = $1", ["local"]);
  await client.end();
  if (result.rowCount === 0) return fallback;
  return result.rows[0].payload as T;
}

export async function writePostgresStore(url: string, value: unknown): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(
    `insert into hai_state (id, payload, updated_at)
     values ('local', $1::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
    [JSON.stringify(value)],
  );
  await client.end();
}

export async function readJsonDevStore<T>(fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(DEV_JSON_PATH, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export async function writeJsonDevStore(value: unknown): Promise<void> {
  await mkdir(path.dirname(DEV_JSON_PATH), { recursive: true });
  await writeFile(DEV_JSON_PATH, JSON.stringify(value, null, 2));
}

export async function readPostgresDevStore<T>(url: string, fallback: T): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const result = await client.query("select payload from hai_dev_state where id = $1", ["local"]);
  await client.end();
  if (result.rowCount === 0) return fallback;
  return result.rows[0].payload as T;
}

export async function writePostgresDevStore(url: string, value: unknown): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(
    `insert into hai_dev_state (id, payload, updated_at)
     values ('local', $1::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
    [JSON.stringify(value)],
  );
  await client.end();
}
