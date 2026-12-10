/**
 * Supabase PostgREST backend. Postgres is the source of truth: reads come from a
 * short-lived in-memory snapshot of every table (lazy columns excluded, see
 * LAZY_REMOTE_COLUMNS), and writes go to PostgREST first and are only applied to the
 * snapshot once Postgres accepts them.
 *
 * This suits small deployments and development. For production scale, set
 * DATABASE_URL (Supabase transaction pooler) so Prisma talks to Postgres directly.
 */
import { LAZY_REMOTE_COLUMNS, SCHEMA, TABLE_NAMES } from "./schema";
import type { AnyRecord, Store, TableName } from "./schema";
import {
  AdapterKnownRequestError,
  AdapterValidationError,
  foreignKeyViolation,
  uniqueViolation,
} from "./errors";
import { cloneRow, hydrateRow, serializeRow } from "./values";
import {
  IS_PRODUCTION,
  STORE_FILE_PATH,
  invalidateLocalStoreCache,
  loadLocalStore,
  writeStoreFile,
} from "./local-store";

export interface RemoteCreds {
  url: string;
  key: string;
}

function getSupabaseRestCredentials(): RemoteCreds | null {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ""), key };
}

const SYNC_TTL_MS = 2_000;
const STALE_TTL_MS = 5_000;
const RETRY_AFTER_FAILURE_MS = IS_PRODUCTION ? 0 : 15_000;
const MIRROR_WRITE_INTERVAL_MS = 30_000;
const PAGE_SIZE = 1000;
const ID_CHUNK = 300;

let remoteStatus: "unknown" | "ready" | "unavailable" = "unknown";
let remoteCache: Store | null = null;
let lastSyncAt = 0;
let lastFailureAt = 0;
let lastFailureNotice = "";
let lastMirrorWriteAt = 0;
let inflightSync: Promise<Store> | null = null;
/** Bumped on every committed remote write so an older in-flight pull can't overwrite it. */
let cacheGeneration = 0;

class RemoteError extends Error {
  status: number;
  permission: boolean;
  constructor(message: string, status: number, permission: boolean) {
    super(message);
    this.status = status;
    this.permission = permission;
  }
}

async function toRemoteError(res: Response, table: TableName, action: string): Promise<Error> {
  const body: AnyRecord | null = await res.json().catch(() => null);
  const pgCode: string | undefined = body?.code;
  const detail = body?.message || body?.details || res.statusText;

  if (pgCode === "23505") {
    const match = /Key \(([^)]+)\)=/.exec(body?.details ?? "");
    const fields = match ? match[1].split(",").map((f) => f.trim().replace(/^"|"$/g, "")) : [];
    return uniqueViolation(table, fields);
  }
  if (pgCode === "23503") {
    const match = /"([A-Za-z]+)_([A-Za-z]+)_fkey"/.exec(body?.message ?? "");
    return foreignKeyViolation(table, match?.[2] ?? "unknown");
  }
  if (pgCode === "23502") {
    return new AdapterKnownRequestError("P2011", `Null constraint violation on ${table}: ${detail}`, { modelName: table });
  }
  if (pgCode === "22P02" || pgCode === "22007" || pgCode === "22008" || pgCode === "23514") {
    return new AdapterValidationError(`Invalid value for ${table}: ${detail}`);
  }
  const permission = res.status === 401 || res.status === 403 || pgCode === "42501";
  return new RemoteError(
    `[RizLife Supabase] ${action} on ${table} failed (HTTP ${res.status}${pgCode ? `, ${pgCode}` : ""}): ${detail}`,
    res.status,
    permission
  );
}

async function remoteFetch(creds: RemoteCreds, table: TableName, action: string, query: string, init: RequestInit) {
  let res: Response;
  try {
    res = await fetch(`${creds.url}/rest/v1/${table}${query}`, {
      ...init,
      headers: { apikey: creds.key, ...(init.headers as AnyRecord) },
      cache: "no-store",
    });
  } catch (err) {
    throw new RemoteError(`[RizLife Supabase] ${action} on ${table} failed: ${(err as Error).message}`, 0, false);
  }
  if (!res.ok) throw await toRemoteError(res, table, action);
  return res;
}

/**
 * Columns absent on the connected Supabase Postgres instance (HTTP 400, 42703 / PGRST204)
 * when a migration SQL hasn't been executed yet. Stripped from writes and filled with
 * schema defaults on reads so the portals keep working instead of crashing or dropping
 * to the local JSON mirror.
 */
const unsupportedRemoteColumns: Record<TableName, Set<string>> = {
  User: new Set(),
  Section: new Set(),
  SectionTeacher: new Set(),
  Enrollment: new Set(),
  QuestCard: new Set(),
  StudentQuestCardCustomization: new Set(),
  Quest: new Set(),
  Submission: new Set(),
  EmailDigestLog: new Set(),
  SystemSetting: new Set(),
};

/** Optional new tables that may not exist on Supabase until their SQL migration is run. */
const unsupportedRemoteTables = new Set<TableName>();
/** Tables added by a later SQL migration: until it runs, fall back to the local store. */
const OPTIONAL_REMOTE_TABLES: ReadonlySet<TableName> = new Set<TableName>([
  "QuestCard",
  "StudentQuestCardCustomization",
  "SectionTeacher",
]);

function isMissingTableError(err: unknown): boolean {
  const msg = (err as Error)?.message ?? "";
  return (
    msg.includes("42P01") ||
    msg.includes("PGRST205") ||
    /HTTP 404/i.test(msg) ||
    /Could not find the table/i.test(msg) ||
    /relation .* does not exist/i.test(msg)
  );
}

function detectMissingColumn(table: TableName, err: unknown): string | null {
  const msg = (err as Error)?.message ?? "";
  // PostgREST / Postgres 42703 or PGRST204 patterns:
  //   column User.sessionVersion does not exist
  //   Could not find the 'sessionVersion' column of 'User' in the schema cache
  const m1 = new RegExp(`column\\s+"?${table}"?\\."?([A-Za-z0-9_]+)"?\\s+does not exist`, "i").exec(msg);
  if (m1?.[1] && m1[1] in SCHEMA[table].columns) return m1[1];
  const m2 = /Could not find the '([A-Za-z0-9_]+)' column/i.exec(msg);
  if (m2?.[1] && m2[1] in SCHEMA[table].columns) return m2[1];
  return null;
}

function stripUnsupportedColumns(table: TableName, record: AnyRecord): AnyRecord {
  const unsupported = unsupportedRemoteColumns[table];
  if (unsupported.size === 0) return record;
  const out: AnyRecord = {};
  for (const [k, v] of Object.entries(record)) {
    if (!unsupported.has(k)) out[k] = v;
  }
  return out;
}

/** Snapshot column list for a table: every schema column except the lazy or unsupported ones. */
function snapshotColumns(table: TableName): string {
  const lazy = LAZY_REMOTE_COLUMNS[table] ?? [];
  const unsupported = unsupportedRemoteColumns[table];
  return Object.keys(SCHEMA[table].columns)
    .filter((c) => !lazy.includes(c) && !unsupported.has(c))
    .map((c) => `"${c}"`)
    .join(",");
}

/**
 * Reads every row (minus lazy columns); PostgREST caps responses at `max-rows`
 * (1000 on Supabase), so page through. If a newly added schema column hasn't been
 * migrated in Supabase yet (42703), excludes that column and retries automatically.
 */
async function fetchTable(creds: RemoteCreds, table: TableName): Promise<AnyRecord[]> {
  if (unsupportedRemoteTables.has(table)) {
    return loadLocalStore()[table] ?? [];
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const select = encodeURIComponent(snapshotColumns(table));
    const rows: AnyRecord[] = [];
    try {
      for (;;) {
        const res = await remoteFetch(
          creds,
          table,
          "read",
          `?select=${select}&order=id.asc&offset=${rows.length}&limit=${PAGE_SIZE}`,
          { method: "GET" }
        );
        const page = (await res.json()) as AnyRecord[];
        rows.push(...page);
        if (page.length < PAGE_SIZE) break;
      }
      const hydrated = rows.map((r) => hydrateRow(table, r, true));
      if (unsupportedRemoteColumns[table].size > 0) {
        // Preserve values for columns not yet migrated in Supabase from in-memory cache (first) or local dev mirror.
        const prevRows = remoteCache?.[table] ?? (!IS_PRODUCTION ? loadLocalStore()[table] ?? [] : []);
        const prevById = new Map(prevRows.map((lr) => [lr.id, lr]));
        for (const row of hydrated) {
          const prev = prevById.get(row.id);
          if (!prev) continue;
          for (const col of unsupportedRemoteColumns[table]) {
            if (prev[col] !== undefined) row[col] = prev[col];
          }
        }
      }
      return hydrated;
    } catch (err) {
      if (
        OPTIONAL_REMOTE_TABLES.has(table) &&
        isMissingTableError(err)
      ) {
        unsupportedRemoteTables.add(table);
        return loadLocalStore()[table] ?? [];
      }
      const missingCol = detectMissingColumn(table, err);
      if (missingCol && !unsupportedRemoteColumns[table].has(missingCol)) {
        unsupportedRemoteColumns[table].add(missingCol);
        continue;
      }
      throw err;
    }
  }
  return [];
}

/** Loads `columns` for the given row ids: id -> { column: value }. */
export async function fetchLazyColumns(
  creds: RemoteCreds,
  table: TableName,
  ids: string[],
  columns: readonly string[]
): Promise<Map<string, AnyRecord>> {
  const out = new Map<string, AnyRecord>();
  const select = encodeURIComponent(["id", ...columns].map((c) => `"${c}"`).join(","));
  for (const part of chunk(ids, ID_CHUNK)) {
    const res = await remoteFetch(creds, table, "read", `?select=${select}&${idInFilter(part)}`, {
      method: "GET",
    });
    for (const raw of (await res.json()) as AnyRecord[]) {
      const values: AnyRecord = {};
      for (const c of columns) values[c] = raw[c];
      out.set(raw.id, values);
    }
  }
  return out;
}

function idInFilter(ids: string[]): string {
  const list = ids.map((id) => `"${String(id).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",");
  return `id=in.${encodeURIComponent(`(${list})`)}`;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function remoteInsert(creds: RemoteCreds, table: TableName, record: AnyRecord): Promise<AnyRecord> {
  if (unsupportedRemoteTables.has(table)) {
    return hydrateRow(table, record);
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const payload = stripUnsupportedColumns(table, record);
    try {
      const res = await remoteFetch(creds, table, "insert", "", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify(serializeRow(payload)),
      });
      const [row] = (await res.json()) as AnyRecord[];
      return hydrateRow(table, { ...record, ...(row ?? payload) });
    } catch (err) {
      if (
        OPTIONAL_REMOTE_TABLES.has(table) &&
        isMissingTableError(err)
      ) {
        unsupportedRemoteTables.add(table);
        return hydrateRow(table, record);
      }
      const missingCol = detectMissingColumn(table, err);
      if (missingCol && !unsupportedRemoteColumns[table].has(missingCol)) {
        unsupportedRemoteColumns[table].add(missingCol);
        continue;
      }
      throw err;
    }
  }
  return hydrateRow(table, record);
}

export async function remotePatch(creds: RemoteCreds, table: TableName, ids: string[], patch: AnyRecord): Promise<AnyRecord[]> {
  if (unsupportedRemoteTables.has(table)) {
    const source = remoteCache;
    return source ? source[table].filter((r) => ids.includes(r.id)).map((r) => hydrateRow(table, { ...r, ...patch })) : [];
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const payload = stripUnsupportedColumns(table, patch);
    if (Object.keys(payload).length === 0) {
      const source = remoteCache;
      return source ? source[table].filter((r) => ids.includes(r.id)).map((r) => hydrateRow(table, { ...r, ...patch })) : [];
    }
    try {
      const out: AnyRecord[] = [];
      for (const part of chunk(ids, ID_CHUNK)) {
        const res = await remoteFetch(creds, table, "update", `?${idInFilter(part)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify(serializeRow(payload)),
        });
        out.push(...((await res.json()) as AnyRecord[]).map((r) => hydrateRow(table, { ...r, ...patch })));
      }
      return out;
    } catch (err) {
      if (
        OPTIONAL_REMOTE_TABLES.has(table) &&
        isMissingTableError(err)
      ) {
        unsupportedRemoteTables.add(table);
        const source = remoteCache;
        return source ? source[table].filter((r) => ids.includes(r.id)).map((r) => hydrateRow(table, { ...r, ...patch })) : [];
      }
      const missingCol = detectMissingColumn(table, err);
      if (missingCol && !unsupportedRemoteColumns[table].has(missingCol)) {
        unsupportedRemoteColumns[table].add(missingCol);
        continue;
      }
      throw err;
    }
  }
  return [];
}

export async function remoteDelete(creds: RemoteCreds, table: TableName, ids: string[]): Promise<AnyRecord[]> {
  if (unsupportedRemoteTables.has(table)) {
    const source = remoteCache;
    return source ? source[table].filter((r) => ids.includes(r.id)).map((r) => cloneRow(r)) : [];
  }
  const out: AnyRecord[] = [];
  for (const part of chunk(ids, ID_CHUNK)) {
    const res = await remoteFetch(creds, table, "delete", `?${idInFilter(part)}`, {
      method: "DELETE",
      headers: { Prefer: "return=representation" },
    });
    out.push(...((await res.json()) as AnyRecord[]).map((r) => hydrateRow(table, r)));
  }
  return out;
}

function writeMirror(store: Store, force = false) {
  if (IS_PRODUCTION) return; // serverless filesystems are read-only; the mirror is a dev aid only
  if (!force && Date.now() - lastMirrorWriteAt < MIRROR_WRITE_INTERVAL_MS) return;
  try {
    writeStoreFile(store);
    lastMirrorWriteAt = Date.now();
    invalidateLocalStoreCache();
  } catch {
    // Best effort: the mirror is not authoritative while Supabase is reachable.
  }
}

function pullRemote(creds: RemoteCreds, resetSchemaCache = false): Promise<Store> {
  if (inflightSync) return inflightSync;
  const generationAtStart = cacheGeneration;
  inflightSync = (async () => {
    try {
      if (resetSchemaCache) {
        for (const t of TABLE_NAMES) unsupportedRemoteColumns[t].clear();
        unsupportedRemoteTables.clear();
      }
      const entries = await Promise.all(TABLE_NAMES.map(async (t) => [t, await fetchTable(creds, t)] as const));
      const pulled = Object.fromEntries(entries) as Store;
      if (remoteCache && generationAtStart !== cacheGeneration) {
        // A write committed while this pull was running; the snapshot may predate it.
        lastSyncAt = 0;
        return remoteCache;
      }
      remoteCache = pulled;
      remoteStatus = "ready";
      lastSyncAt = Date.now();
      writeMirror(pulled);
      return pulled;
    } finally {
      inflightSync = null;
    }
  })();
  return inflightSync;
}

export interface Ctx {
  store: Store;
  remote: RemoteCreds | null;
}

function fallbackToLocal(reason: string): Ctx {
  if (IS_PRODUCTION) {
    throw new Error(
      `${reason} Refusing to fall back to the local JSON mirror in production. ` +
        "Check SUPABASE_URL / SUPABASE_SECRET_KEY and run the GRANT statements in supabase/setup.sql, or set DATABASE_URL."
    );
  }
  if (lastFailureNotice !== reason) {
    lastFailureNotice = reason;
    console.warn(
      `${reason}\n[RizLife Supabase] Using the local mirror ${STORE_FILE_PATH}. Writes made now stay local and ` +
        "will be replaced by Supabase data once PostgREST is reachable (permission errors: run the GRANT block in supabase/setup.sql)."
    );
  }
  return { store: loadLocalStore(), remote: null };
}

export async function getContext(forceRefresh = false): Promise<Ctx> {
  const creds = getSupabaseRestCredentials();
  if (!creds) return { store: loadLocalStore(), remote: null };

  const now = Date.now();
  if (remoteStatus === "unavailable" && now - lastFailureAt < RETRY_AFTER_FAILURE_MS) {
    return fallbackToLocal(lastFailureNotice || "[RizLife Supabase] PostgREST unavailable.");
  }
  if (!forceRefresh && remoteCache && remoteStatus === "ready") {
    const age = now - lastSyncAt;
    if (age < SYNC_TTL_MS) {
      return { store: remoteCache, remote: creds };
    }
    if (age < STALE_TTL_MS) {
      // Stale-while-revalidate: serve cached snapshot immediately and refresh in background.
      void pullRemote(creds).catch(() => {});
      return { store: remoteCache, remote: creds };
    }
  }
  try {
    const store = await pullRemote(creds, forceRefresh);
    return { store, remote: creds };
  } catch (err) {
    remoteStatus = "unavailable";
    lastFailureAt = Date.now();
    return fallbackToLocal((err as Error).message);
  }
}

/** The freshest store after a write (the snapshot may have been replaced meanwhile). */
export function currentStore(ctx: Ctx): Store {
  return ctx.remote ? remoteCache ?? ctx.store : loadLocalStore();
}

/** Pre-write copy of rows from the remote snapshot (for undo logs). */
export function remoteSnapshotRows(ctx: Ctx, table: TableName, ids: string[]): AnyRecord[] {
  const source = remoteCache ?? ctx.store;
  return source[table].filter((r) => ids.includes(r.id)).map(cloneRow);
}

/** After a failed remote write we don't know what landed; force the next read to re-pull. */
export async function guardRemote<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    lastSyncAt = 0;
    throw err;
  }
}

export function upsertIntoStore(store: Store, table: TableName, rows: AnyRecord[]) {
  for (const row of rows) {
    const idx = store[table].findIndex((r) => r.id === row.id);
    if (idx === -1) store[table].push(row);
    else store[table][idx] = row;
  }
}

export function commitRemote(apply: (store: Store) => void) {
  cacheGeneration += 1;
  if (remoteCache) {
    apply(remoteCache);
    const snapshot = remoteCache;
    if (!IS_PRODUCTION) {
      const hasUnmigrated =
        unsupportedRemoteTables.size > 0 ||
        TABLE_NAMES.some((t) => unsupportedRemoteColumns[t].size > 0);
      setImmediate(() => writeMirror(snapshot, hasUnmigrated));
    }
  }
}
