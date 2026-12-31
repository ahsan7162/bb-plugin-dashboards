// Dashboards and their versions in the plugin's own SQLite database. Every successful save adds a version
// and the newest KEEP_VERSIONS are kept. Version numbers go on from the highest, so they are never reused.
// Data the agent stored for its agent sources sits beside them: the latest result per source, and the last
// one stored while each version was the latest, so an old version shows its own data. History sources'
// points (a number from another source over time) are kept per dashboard and series, the newest few.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { sourceSchema, type Source } from "./sources";
import { withParts } from "../parts";
import { partsSchema, storedTheme, type Theme } from "./theme";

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
export type Alert = { id: number; label: string; side: "above" | "below"; bound: number; shown: string; firing: boolean };
/** A source's last answer is kept when it is at most this long as JSON, and the newest few per dashboard. */
export const MAX_ANSWER = 256 * 1024;
const KEEP_ANSWERS = 24; // twice the sources a dashboard may have: a filter's last value or two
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
  parts: string | null;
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
    // Which script secrets the user set for a dashboard. Values live separately.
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
    // The last good answer of each source and arguments, to show at once when a dashboard is opened again and for its
    // headline numbers (server/headline.ts). connection: whose data it is, so that it goes when the connection does.
    // Cascades, here and in alerts: 0.3.0, if the user goes back to it, deletes a dashboard without knowing these tables.
    `CREATE TABLE last_answers (
      dashboard_id TEXT NOT NULL REFERENCES dashboards(id) ON DELETE CASCADE, key TEXT NOT NULL, source TEXT NOT NULL, connection TEXT,
      data TEXT NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY (dashboard_id, key))`,
    // Refreshing while no one has it open (server/background.ts): every so many minutes, null for never, and when it last did.
    `ALTER TABLE dashboards ADD COLUMN background INTEGER`,
    `ALTER TABLE dashboards ADD COLUMN background_at INTEGER`,
    // A limit on one headline number, by its label; shown: the limit as that number is written. firing: past the limit at the last look, so one crossing tells once.
    `CREATE TABLE alerts (
      id INTEGER PRIMARY KEY, dashboard_id TEXT NOT NULL REFERENCES dashboards(id) ON DELETE CASCADE, label TEXT NOT NULL,
      side TEXT NOT NULL, bound REAL NOT NULL, shown TEXT NOT NULL, firing INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
    // Saved by the user from Edit mode, not by an agent: one that has not read it since must not undo it (server/tools.ts).
    `ALTER TABLE versions ADD COLUMN by_hand INTEGER NOT NULL DEFAULT 0`,
    // theme.parts, the sizes and text styles of its parts. Not in the theme's own column: 0.4.0 refuses a whole theme that has a key it does not know.
    `ALTER TABLE versions ADD COLUMN parts TEXT`,
    // Only for the Linux owner opt-in. No key material is stored here.
    `CREATE TABLE encrypted_secrets (
      account TEXT PRIMARY KEY, nonce BLOB NOT NULL, ciphertext BLOB NOT NULL, tag BLOB NOT NULL)`,
  ]);

  const select = `SELECT a.*, v.number, v.program, v.theme, v.parts, v.sources FROM dashboards a JOIN versions v ON v.dashboard_id = a.id AND a.deleted_at IS NULL`;
  const latest = db.prepare(`${select} WHERE a.id = ? ORDER BY v.number DESC LIMIT 1`);
  const exact = db.prepare(`${select} WHERE a.id = ? AND v.number = ?`);
  const insertDashboard = db.prepare(`INSERT INTO dashboards (id, title, thread_id, environment_id, host_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const touchDashboard = db.prepare(`UPDATE dashboards SET title = ?, updated_at = ? WHERE id = ?`);
  const insertVersion = db.prepare(`INSERT INTO versions (dashboard_id, number, program, theme, parts, sources, created_at, by_hand) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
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
    `SELECT number AS version, created_at AS createdAt, by_hand AS byHand FROM versions WHERE dashboard_id = ? AND EXISTS (SELECT 1 FROM dashboards a WHERE a.id = dashboard_id AND a.deleted_at IS NULL) ORDER BY number DESC`,
  );
  const byHandAfter = db.prepare(
    `SELECT v.number AS version, v.program, p.program AS before FROM versions v JOIN versions p ON p.dashboard_id = v.dashboard_id AND p.number = v.number - 1 WHERE v.dashboard_id = ? AND v.by_hand = 1 AND v.number > ?`,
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
  const putAnswer = db.prepare(
    `INSERT INTO last_answers (dashboard_id, key, source, connection, data, fetched_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (dashboard_id, key) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
  );
  const pruneAnswers = db.prepare(`DELETE FROM last_answers WHERE dashboard_id = ? AND key IN (SELECT key FROM last_answers WHERE dashboard_id = ? ORDER BY fetched_at DESC LIMIT -1 OFFSET ${KEEP_ANSWERS})`);
  const answerOf = db.prepare(`SELECT data, fetched_at FROM last_answers WHERE dashboard_id = ? AND key = ?`);
  const dropAnswers = db.prepare(`DELETE FROM last_answers WHERE dashboard_id = ?`);
  const dropSourceAnswers = db.prepare(`DELETE FROM last_answers WHERE dashboard_id = ? AND source = ?`);
  const dropConnectionAnswers = db.prepare(`DELETE FROM last_answers WHERE connection = ?`);
  const setBackground = db.prepare(`UPDATE dashboards SET background = ? WHERE id = ? AND deleted_at IS NULL`);
  const ranBackground = db.prepare(`UPDATE dashboards SET background_at = ? WHERE id = ?`);
  const backgroundOf = db.prepare(`SELECT background FROM dashboards WHERE id = ? AND deleted_at IS NULL`);
  const dueBackground = db.prepare(`SELECT id FROM dashboards WHERE background IS NOT NULL AND deleted_at IS NULL AND COALESCE(background_at, 0) <= ? - background * 60000 ORDER BY COALESCE(background_at, 0)`);
  const insertAlert = db.prepare(`INSERT INTO alerts (dashboard_id, label, side, bound, shown, created_at) VALUES (?, ?, ?, ?, ?, ?)`);
  const alertsOf = db.prepare(`SELECT id, label, side, bound, shown, firing FROM alerts WHERE dashboard_id = ? ORDER BY id`);
  const removeAlert = db.prepare(`DELETE FROM alerts WHERE dashboard_id = ? AND id = ?`);
  const removeAlerts = db.prepare(`DELETE FROM alerts WHERE dashboard_id = ?`);
  const fire = db.prepare(`UPDATE alerts SET firing = ? WHERE id = ?`);
  const firing = db.prepare(`SELECT x.label, x.side, x.shown, a.id, a.title FROM alerts x JOIN dashboards a ON a.id = x.dashboard_id WHERE x.firing = 1 AND a.background IS NOT NULL AND a.deleted_at IS NULL ORDER BY a.title`);
  const deleteApprovals = db.prepare(`DELETE FROM script_approvals WHERE dashboard_id = ?`);
  const deleteScriptSecrets = db.prepare(`DELETE FROM script_secrets WHERE dashboard_id = ?`);

  const toDashboard = (row: Row): Dashboard => ({
    id: row.id,
    title: row.title,
    version: row.number,
    program: row.program,
    theme: withParts(row.theme === null ? null : storedTheme(JSON.parse(row.theme)), row.parts === null ? undefined : partsSchema.safeParse(JSON.parse(row.parts)).data),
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

  type NewVersion = { id: string; title: string; program: string; theme: Theme | null; sources: Source[]; data?: Data; now: number; byHand?: boolean };
  const addVersion = (v: NewVersion): number => {
    const { n } = nextNumber.get(v.id) as { n: number };
    const [theme, parts] = [withParts(v.theme, undefined), v.theme?.parts];
    insertVersion.run(v.id, n, v.program, theme === null ? null : JSON.stringify(theme), parts === undefined ? null : JSON.stringify(parts), JSON.stringify(v.sources), v.now, v.byHand ? 1 : 0);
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
    /** Keeps a source's answer as its last good one; one too long to keep takes the older one's place all the same. */
    keepAnswer: db.transaction((id: string, a: { key: string; source: string; connection: string | null; data: unknown; at: number }) => {
      const json = JSON.stringify(a.data ?? null);
      if (json.length > MAX_ANSWER) return void dropSourceAnswers.run(id, a.source);
      putAnswer.run(id, a.key, a.source, a.connection, json, a.at);
      pruneAnswers.run(id, id);
    }),
    answer(id: string, key: string): { data: unknown; fetchedAt: number } | null {
      const row = answerOf.get(id, key) as { data: string; fetched_at: number } | undefined;
      return row ? { data: JSON.parse(row.data) as unknown, fetchedAt: row.fetched_at } : null;
    },
    /** Forgets the kept answers of a dashboard, or of one of its sources. */
    dropAnswers: (id: string, source?: string) => void (source === undefined ? dropAnswers.run(id) : dropSourceAnswers.run(id, source)),
    /** Forgets every answer that came through this connection. */
    dropConnectionAnswers: (connection: string) => void dropConnectionAnswers.run(connection),
    /** Minutes between refreshes while no one has it open; null for none. */
    background: (id: string) => (backgroundOf.get(id) as { background: number | null } | undefined)?.background ?? null,
    setBackground: (id: string, minutes: number | null) => setBackground.run(minutes, id).changes > 0,
    ranBackground: (id: string, now: number) => void ranBackground.run(now, id),
    dueBackground: (now: number) => (dueBackground.all(now) as { id: string }[]).map((r) => r.id),
    alerts: (id: string) => (alertsOf.all(id) as (Omit<Alert, "firing"> & { firing: number })[]).map((a): Alert => ({ ...a, firing: a.firing === 1 })),
    addAlert: (id: string, a: Omit<Alert, "id" | "firing">, now: number) => void insertAlert.run(id, a.label, a.side, a.bound, a.shown, now),
    removeAlert: (id: string, alert: number) => removeAlert.run(id, alert).changes > 0,
    setFiring: (alert: number, on: boolean) => void fire.run(on ? 1 : 0, alert),
    /** Every alert past its limit at the last look, with its dashboard; none of a dashboard that is no longer looked at. */
    firing: () => firing.all() as { id: string; title: string; label: string; side: "above" | "below"; shown: string }[],
    /** Every kept version's number and save time, newest first; empty when there is no such dashboard. */
    versions(id: string): { version: number; createdAt: number; byHand?: true }[] {
      return (versionsOf.all(id) as { version: number; createdAt: number; byHand: number }[]).map(({ byHand, ...v }) => (byHand ? { ...v, byHand: true } : v));
    },
    /** The versions the user saved by hand after this one, each with the program it changed. */
    byHand: (id: string, after: number) => byHandAfter.all(id, after) as { version: number; program: string; before: string }[],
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
      dropAnswers.run(id);
      removeAlerts.run(id);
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
