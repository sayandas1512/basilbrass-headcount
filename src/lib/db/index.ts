import { drizzle as drizzlePg } from "drizzle-orm/postgres-js";
import { drizzle as drizzleLite } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";
import postgres from "postgres";
import * as schema from "./schema";
import { config } from "../config";

// Idempotent schema bootstrap. Runs once per cold start, so a fresh database
// needs no separate migration step before the first upload.
const BOOTSTRAP = `
CREATE TABLE IF NOT EXISTS runs (
  id text PRIMARY KEY,
  event_id text NOT NULL,
  event_name text NOT NULL,
  venue_capacity integer NOT NULL,
  host_email text NOT NULL,
  reminder_gap_minutes real NOT NULL,
  rsvp_window_minutes real NOT NULL,
  status text NOT NULL DEFAULT 'active',
  started_at timestamptz NOT NULL,
  closes_at timestamptz NOT NULL,
  closed_at timestamptz,
  final_report text,
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  file_name text,
  plate_cost integer NOT NULL DEFAULT 1500,
  created_ip text
);
CREATE INDEX IF NOT EXISTS runs_event_idx ON runs(event_id);

CREATE TABLE IF NOT EXISTS guests (
  id serial PRIMARY KEY,
  run_id text NOT NULL,
  guest_id text NOT NULL,
  name text NOT NULL DEFAULT '',
  email text NOT NULL,
  vip boolean NOT NULL DEFAULT false,
  position integer NOT NULL,
  state text NOT NULL DEFAULT 'invited',
  plus_ones integer NOT NULL DEFAULT 0,
  dietary jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence real,
  summary text,
  last_reply_text text,
  queued_at timestamptz,
  last_reply_at timestamptz,
  reminders_sent integer NOT NULL DEFAULT 0,
  clarify_sent boolean NOT NULL DEFAULT false,
  bounced boolean NOT NULL DEFAULT false,
  do_not_email boolean NOT NULL DEFAULT false,
  final_status text,
  final_count integer
);
CREATE INDEX IF NOT EXISTS guests_run_idx ON guests(run_id);
CREATE UNIQUE INDEX IF NOT EXISTS guests_run_guest_uq ON guests(run_id, guest_id);

CREATE TABLE IF NOT EXISTS messages (
  id serial PRIMARY KEY,
  run_id text,
  guest_pk integer,
  direction text NOT NULL,
  kind text NOT NULL,
  to_addr text NOT NULL,
  from_addr text,
  reply_to text,
  subject text NOT NULL,
  body text NOT NULL,
  html text,
  status text NOT NULL,
  provider_id text,
  error text,
  dedupe_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
CREATE INDEX IF NOT EXISTS messages_run_idx ON messages(run_id);
CREATE UNIQUE INDEX IF NOT EXISTS messages_dedupe_uq ON messages(dedupe_key);
CREATE INDEX IF NOT EXISTS messages_provider_idx ON messages(provider_id);

CREATE TABLE IF NOT EXISTS audit (
  id serial PRIMARY KEY,
  run_id text,
  guest_pk integer,
  type text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_run_idx ON audit(run_id);

CREATE TABLE IF NOT EXISTS uploads (
  id serial PRIMARY KEY,
  ip text NOT NULL,
  ok boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS processed_webhooks (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Calendar invites (added later: additive, safe on an existing database).
ALTER TABLE runs ADD COLUMN IF NOT EXISTS event_start timestamptz;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS event_duration_minutes integer;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS event_venue text;
ALTER TABLE runs ADD COLUMN IF NOT EXISTS calendar_seq integer NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS ics text;
`;

// Both drivers expose the same query builder; we type against the postgres-js one.
export type DB = ReturnType<typeof drizzlePg<typeof schema>>;

type Holder = { db?: DB; ready?: Promise<void>; kind?: "postgres" | "pglite" };
const g = globalThis as unknown as { __bbdb?: Holder };
const holder: Holder = (g.__bbdb ??= {});

function create(): DB {
  const url = config.databaseUrl();
  if (url) {
    // prepare:false keeps this compatible with transaction-mode poolers (Supabase/Neon).
    const client = postgres(url, { prepare: false, max: 3, idle_timeout: 20 });
    holder.kind = "postgres";
    const db = drizzlePg(client, { schema });
    holder.ready = (async () => {
      await client.unsafe(BOOTSTRAP);
    })();
    return db;
  }
  // No DATABASE_URL: embedded Postgres (PGlite). In-memory under tests, a folder locally.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PGlite } = require("@electric-sql/pglite") as typeof import("@electric-sql/pglite");
  const dir =
    process.env.VITEST || process.env.PGLITE_MEMORY
      ? undefined
      : process.env.VERCEL
        ? "/tmp/pglite"
        : ".data/pglite";
  if (dir) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("node:fs") as typeof import("node:fs")).mkdirSync(dir, { recursive: true });
  }
  const client = dir ? new PGlite(dir) : new PGlite();
  holder.kind = "pglite";
  const db = drizzleLite(client, { schema }) as unknown as DB;
  holder.ready = (async () => {
    await client.exec(BOOTSTRAP);
  })();
  return db;
}

export async function getDb(): Promise<DB> {
  if (!holder.db) holder.db = create();
  await holder.ready;
  return holder.db;
}

export function dbKind(): string {
  return holder.kind ?? (config.databaseUrl() ? "postgres" : "pglite");
}

export async function pingDb(): Promise<boolean> {
  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    return true;
  } catch {
    return false;
  }
}

// Tests only: drop the cached connection so each test file starts clean.
export function resetDbForTests() {
  holder.db = undefined;
  holder.ready = undefined;
}

export { schema };
