// Dashboards and their versions in the plugin's own SQLite database. Every successful save adds a version
// and the newest KEEP_VERSIONS are kept. Version numbers go on from the highest, so they are never reused.
// Data the agent stored for its agent sources sits beside them: the latest result per source, and the last
// one stored while each version was the latest, so an old version shows its own data. History sources'
// points (a number from another source over time) are kept per dashboard and series, the newest few.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { sourceSchema, type Source } from "./sources";
import { storedTheme, type Theme } from "./theme";

export type Origin = { threadId: string | null; environmentId: string | null; hostId: string | null };
export type Dashboard = {
  id: string;
  title: string;
  version: number;
  program: string;
  theme: Theme | null;
  sources: Source[];
  origin: Origin;
  createdAt: number;
  updatedAt: number;
};
export type DashboardSummary = Pick<Dashboard, "id" | "title" | "version" | "createdAt" | "updatedAt"> & { versions: number; threadId: string | null; favourite: boolean };
export type Trashed = Pick<Dashboard, "id" | "title"> & { deletedAt: number };
/** Versions kept per dashboard; a save deletes older ones. */
export const KEEP_VERSIONS = 100;
export type Store = ReturnType<typeof openStore>;

type Row = {
  id: string;
  title: string;
  thread_id: string | null;
  environment_id: string | null;
  host_id: string | null;
  created_at: number;
  updated_at: number;
  number: number;
  program: string;
  theme: string | null;
  sources: string;
};

export function openStore(bb: Pick<BbPluginApi, "storage">) {
  const db = bb.storage.database();
  // The schema as first released. From here on append-only: never edit or reorder a shipped statement, only add new ones.
  bb.storage.migrate(db, [
    `CREATE TABLE dashboards (
      id TEXT PRIMARY KEY, title TEXT NOT NULL,
      thread_id TEXT, environment_id TEXT, host_id TEXT,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
    `CREATE TABLE versions (
      dashboard_id TEXT NOT NULL REFERENCES dashboards(id), number INTEGER NOT NULL,
      program TEXT NOT NULL, theme TEXT, sources TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (dashboard_id, number))`,
    `CREATE TABLE agent_data (
      dashboard_id TEXT NOT NULL REFERENCES dashboards(id), source TEXT NOT NULL,
      data TEXT NOT NULL, stored_at INTEGER NOT NULL,
      PRIMARY KEY (dashboard_id, source))`,
    // The plugin's MCP connections (server/connections.ts). Never a secret: only which secrets are set.
    `CREATE TABLE connections (
      id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, config TEXT NOT NULL,
      secrets TEXT NOT NULL, tools TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
    // Script approvals (server/scripts.ts): one per dashboard and source name, for the hash of runner,
    // code and secret names, with that text kept so the user can read it again and see what changed.
    `CREATE TABLE script_approvals (
      dashboard_id TEXT NOT NULL REFERENCES dashboards(id), source TEXT NOT NULL, hash TEXT NOT NULL,
      runner TEXT NOT NULL, code TEXT NOT NULL, secrets TEXT NOT NULL, approved_at INTEGER NOT NULL,
      PRIMARY KEY (dashboard_id, source))`,
    // Which script secrets the user set for a dashboard. Never a value: those are in the OS secure store.
    `CREATE TABLE script_secrets (
      dashboard_id TEXT NOT NULL REFERENCES dashboards(id), name TEXT NOT NULL,
      PRIMARY KEY (dashboard_id, name))`,
    // Agent data by the version that was the latest when it was stored; what was stored before this table
    // counts as the latest version's.
    `CREATE TABLE agent_data_versions (
      dashboard_id TEXT NOT NULL REFERENCES dashboards(id), source TEXT NOT NULL, version INTEGER NOT NULL,
      data TEXT NOT NULL, stored_at INTEGER NOT NULL,
      PRIMARY KEY (dashboard_id, source, version))`,
    `INSERT INTO agent_data_versions (dashboard_id, source, version, data, stored_at)
      SELECT a.dashboard_id, a.source, (SELECT MAX(v.number) FROM versions v WHERE v.dashboard_id = a.dashboard_id), a.data, a.stored_at
      FROM agent_data a WHERE EXISTS (SELECT 1 FROM versions v WHERE v.dashboard_id = a.dashboard_id)`,
    // History sources' points: series is the recorded source's declaration and the value read from it.
    `CREATE TABLE source_history (
      dashboard_id TEXT NOT NULL REFERENCES dashboards(id), series TEXT NOT NULL, at INTEGER NOT NULL, value REAL NOT NULL,
      PRIMARY KEY (dashboard_id, series, at))`,
    `ALTER TABLE dashboards ADD COLUMN favourite INTEGER NOT NULL DEFAULT 0`,
    // When it was deleted: from then on every read passes it by, until it is restored or removed for good.
    `ALTER TABLE dashboards ADD COLUMN deleted_at INTEGER`,
  ]);

  const select = `SELECT a.*, v.number, v.program, v.theme, v.sources FROM dashboards a JOIN versions v ON v.dashboard_id = a.id AND a.deleted_at IS NULL`;
  const latest = db.prepare(`${select} WHERE a.id = ? ORDER BY v.number DESC LIMIT 1`);
  const exact = db.prepare(`${select} WHERE a.id = ? AND v.number = ?`);
  const insertDashboard = db.prepare(`INSERT INTO dashboards (id, title, thread_id, environment_id, host_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const touchDashboard = db.prepare(`UPDATE dashboards SET title = ?, updated_at = ? WHERE id = ?`);
  const insertVersion = db.prepare(`INSERT INTO versions (dashboard_id, number, program, theme, sources, created_at) VALUES (?, ?, ?, ?, ?, ?)`);
  const titleOf = db.prepare(`SELECT title FROM dashboards WHERE id = ? AND deleted_at IS NULL`);
  const rename = db.prepare(`UPDATE dashboards SET title = ? WHERE id = ? AND deleted_at IS NULL`);
  const favour = db.prepare(`UPDATE dashboards SET favourite = ? WHERE id = ? AND deleted_at IS NULL`);
  const trash = db.prepare(`UPDATE dashboards SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL`);
  const untrash = db.prepare(`UPDATE dashboards SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL`);
  const trashed = db.prepare(`SELECT id, title, deleted_at AS deletedAt FROM dashboards WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`);
  const nextNumber = db.prepare(`SELECT COALESCE(MAX(number), 0) + 1 AS n FROM versions WHERE dashboard_id = ?`);
  const all = db.prepare(
    `SELECT a.id, a.title, a.thread_id, a.created_at, a.updated_at, a.favourite, MAX(v.number) AS number, COUNT(*) AS versions FROM dashboards a JOIN versions v ON v.dashboard_id = a.id WHERE a.deleted_at IS NULL GROUP BY a.id ORDER BY a.updated_at DESC`,
  );
  const pruneVersions = db.prepare(
    `DELETE FROM versions WHERE dashboard_id = ? AND number <= (SELECT number FROM versions WHERE dashboard_id = ? ORDER BY number DESC LIMIT 1 OFFSET ${KEEP_VERSIONS})`,
  );
  const versionsOf = db.prepare(
    `SELECT number AS version, created_at AS createdAt FROM versions WHERE dashboard_id = ? AND EXISTS (SELECT 1 FROM dashboards a WHERE a.id = dashboard_id AND a.deleted_at IS NULL) ORDER BY number DESC`,
  );
  const deleteVersions = db.prepare(`DELETE FROM versions WHERE dashboard_id = ?`);
  const deleteDashboard = db.prepare(`DELETE FROM dashboards WHERE id = ?`);
  const upsertData = db.prepare(
    `INSERT INTO agent_data (dashboard_id, source, data, stored_at) VALUES (?, ?, ?, ?) ON CONFLICT (dashboard_id, source) DO UPDATE SET data = excluded.data, stored_at = excluded.stored_at`,
  );
  const dataOf = db.prepare(`SELECT data, stored_at FROM agent_data WHERE dashboard_id = ? AND source = ?`);
  const allDataOf = db.prepare(`SELECT source, data FROM agent_data WHERE dashboard_id = ?`);
  const dataTimesOf = db.prepare(`SELECT source, stored_at FROM agent_data WHERE dashboard_id = ?`);
  const deleteData = db.prepare(`DELETE FROM agent_data WHERE dashboard_id = ?`);
  const latestNumber = db.prepare(`SELECT MAX(number) AS n FROM versions WHERE dashboard_id = ?`);
  const upsertVersionData = db.prepare(
    `INSERT INTO agent_data_versions (dashboard_id, source, version, data, stored_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (dashboard_id, source, version) DO UPDATE SET data = excluded.data, stored_at = excluded.stored_at`,
  );
  const versionDataOf = db.prepare(`SELECT data, stored_at FROM agent_data_versions WHERE dashboard_id = ? AND source = ? AND version <= ? ORDER BY version DESC LIMIT 1`);
  // A row no kept version reads: older than the newest row at or before the oldest kept version, per source.
  const pruneVersionData = db.prepare(
    `DELETE FROM agent_data_versions WHERE dashboard_id = ? AND version < (
      SELECT MAX(e.version) FROM agent_data_versions e WHERE e.dashboard_id = agent_data_versions.dashboard_id AND e.source = agent_data_versions.source
        AND e.version <= (SELECT MIN(number) FROM versions WHERE dashboard_id = agent_data_versions.dashboard_id))`,
  );
  const deleteVersionData = db.prepare(`DELETE FROM agent_data_versions WHERE dashboard_id = ?`);
  const lastPoint = db.prepare(`SELECT at FROM source_history WHERE dashboard_id = ? AND series = ? ORDER BY at DESC LIMIT 1`);
  const insertPoint = db.prepare(`INSERT OR IGNORE INTO source_history (dashboard_id, series, at, value) VALUES (?, ?, ?, ?)`);
  const prunePoints = db.prepare(
    `DELETE FROM source_history WHERE dashboard_id = ? AND series = ? AND at <= (SELECT at FROM source_history WHERE dashboard_id = ? AND series = ? ORDER BY at DESC LIMIT 1 OFFSET ?)`,
  );
  const pointsOf = db.prepare(`SELECT at, value FROM source_history WHERE dashboard_id = ? AND series = ? ORDER BY at`);
  const deleteHistory = db.prepare(`DELETE FROM source_history WHERE dashboard_id = ?`);
  const deleteApprovals = db.prepare(`DELETE FROM script_approvals WHERE dashboard_id = ?`);
  const deleteScriptSecrets = db.prepare(`DELETE FROM script_secrets WHERE dashboard_id = ?`);

  const toDashboard = (row: Row): Dashboard => ({
    id: row.id,
    title: row.title,
    version: row.number,
    program: row.program,
    theme: row.theme === null ? null : storedTheme(JSON.parse(row.theme)),
    sources: (JSON.parse(row.sources) as unknown[]).flatMap((s) => sourceSchema.safeParse(s).data ?? []),
    origin: { threadId: row.thread_id, environmentId: row.environment_id, hostId: row.host_id },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });

  /** Agent results by source name; each replaces that source's last one, and the latest version's. */
  type Data = Record<string, unknown>;
  const storeData = (id: string, data: Data, now: number) => {
    const { n } = latestNumber.get(id) as { n: number | null };
    for (const [source, value] of Object.entries(data)) {
      const json = JSON.stringify(value);
      upsertData.run(id, source, json, now);
      if (n !== null) upsertVersionData.run(id, source, n, json, now);
    }
  };

  type NewVersion = { id: string; title: string; program: string; theme: Theme | null; sources: Source[]; data?: Data; now: number };
  const addVersion = (v: NewVersion): number => {
    const { n } = nextNumber.get(v.id) as { n: number };
    insertVersion.run(v.id, n, v.program, v.theme === null ? null : JSON.stringify(v.theme), JSON.stringify(v.sources), v.now);
    pruneVersions.run(v.id, v.id);
    pruneVersionData.run(v.id);
    touchDashboard.run(v.title, v.now, v.id);
    if (v.data) storeData(v.id, v.data, v.now);
    return n;
  };

  return {
    /** The database handle, shared with server/connections.ts. */
    db,
    get(id: string, version?: number): Dashboard | null {
      const row = (version === undefined ? latest.get(id) : exact.get(id, version)) as Row | undefined;
      return row ? toDashboard(row) : null;
    },
    /** Its title alone, without reading its program and theme; null when there is no such dashboard. */
    title: (id: string) => (titleOf.get(id) as { title: string } | undefined)?.title ?? null,
    list(): DashboardSummary[] {
      return (all.all() as (Pick<Row, "id" | "title" | "thread_id" | "created_at" | "updated_at" | "number"> & { versions: number; favourite: number })[]).map((r) => ({
        id: r.id,
        title: r.title,
        version: r.number,
        versions: r.versions,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        threadId: r.thread_id,
        favourite: r.favourite === 1,
      }));
    },
    /**
     * A copy of its latest version and agent data as a new dashboard, made in the same thread. Not its script
     * approvals, which are for one dashboard, nor its history points.
     */
    duplicate: db.transaction((id: string, copy: { id: string; title: string; now: number }): boolean => {
      const row = latest.get(id) as Row | undefined;
      if (row === undefined) return false;
      const { theme, sources, program, origin } = toDashboard(row);
      insertDashboard.run(copy.id, copy.title, origin.threadId, origin.environmentId, origin.hostId, copy.now, copy.now);
      const data = Object.fromEntries((allDataOf.all(id) as { source: string; data: string }[]).map((d) => [d.source, JSON.parse(d.data) as unknown]));
      addVersion({ id: copy.id, title: copy.title, program, theme, sources, data, now: copy.now });
      return true;
    }),
    /** Every kept version's number and save time, newest first; empty when there is no such dashboard. */
    versions(id: string): { version: number; createdAt: number }[] {
      return versionsOf.all(id) as { version: number; createdAt: number }[];
    },
    /** A new title, no new version; false when there is no such dashboard. */
    rename: (id: string, title: string) => rename.run(title, id).changes > 0,
    favourite: (id: string, on: boolean) => favour.run(on ? 1 : 0, id).changes > 0,
    /** Deletes it so that it can come back: nothing reads it any more, so nothing of it runs. */
    trash: (id: string, now: number) => trash.run(now, id).changes > 0,
    untrash: (id: string) => untrash.run(id).changes > 0,
    trashed: () => trashed.all() as Trashed[],
    /** Removes the dashboard for good, all its versions, its agent data and its script records; false when there was no such dashboard. Script secrets' values are removed first, by server/scripts.ts. */
    delete: db.transaction((id: string): boolean => {
      deleteData.run(id);
      deleteVersionData.run(id);
      deleteHistory.run(id);
      deleteApprovals.run(id);
      deleteScriptSecrets.run(id);
      deleteVersions.run(id);
      return deleteDashboard.run(id).changes > 0;
    }),
    /** Inserts the dashboard and its version 1 together. */
    create: db.transaction((v: NewVersion & { origin: Origin }) => {
      insertDashboard.run(v.id, v.title, v.origin.threadId, v.origin.environmentId, v.origin.hostId, v.now, v.now);
      return addVersion(v);
    }),
    /** Adds the next version number (and stores data given with it), deleting versions past the newest KEEP_VERSIONS; returns it. */
    addVersion: db.transaction(addVersion),
    /** Stores agent results without a new version. */
    storeData: db.transaction(storeData),
    /**
     * An agent source's last stored result and when it was stored, or null. With a version: the last one
     * stored while that version was the latest (or before), else the latest, for a version older than any kept.
     */
    getData(id: string, source: string, version?: number): { data: unknown; storedAt: number } | null {
      const row = ((version === undefined ? undefined : versionDataOf.get(id, source, version)) ?? dataOf.get(id, source)) as { data: string; stored_at: number } | undefined;
      return row ? { data: JSON.parse(row.data) as unknown, storedAt: row.stored_at } : null;
    },
    /** Adds a history point unless the series' last one is less than `every` seconds older; keeps the newest `keep`. */
    addPoint: db.transaction((id: string, series: string, at: number, value: number, every: number, keep: number) => {
      const last = lastPoint.get(id, series) as { at: number } | undefined;
      if (last !== undefined && at - last.at < every * 1000) return false;
      insertPoint.run(id, series, at, value);
      prunePoints.run(id, series, id, series, keep);
      return true;
    }),
    /** A history series' points, oldest first. */
    points(id: string, series: string): { at: number; value: number }[] {
      return pointsOf.all(id, series) as { at: number; value: number }[];
    },
    /** When each agent source of the dashboard last had data stored. */
    dataTimes(id: string): Record<string, number> {
      return Object.fromEntries((dataTimesOf.all(id) as { source: string; stored_at: number }[]).map((r) => [r.source, r.stored_at]));
    },
  };
}
