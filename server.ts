// bb-plugin-dashboards backend: agents save dashboards written in OpenUI Lang (server/tools.ts),
// stored with their newest versions in the plugin's SQLite database (server/store.ts); the browser reads them
// over RPC and redraws on the realtime ping each save publishes. Live data reaches the browser only
// through source_run (server/run.ts), which runs a source the dashboard version declared. The plugin's
// own MCP connections (server/connections.ts) are managed from the Connections page; their secrets go
// from the page straight to the OS secure store and are never sent back. Script sources (server/scripts.ts)
// run only after the user approved them in the panel.
// Every method refuses another plugin as its caller, reads included. The SDK reports bb's app, its
// command line and agents alike as "client", so those cannot be told apart and are all accepted:
// an agent allowed to run shell commands could call these too (the panel and the guide say so).
import { homedir } from "node:os";
import path from "node:path";
import {
  defineRpcContract,
  experimental_PluginRpcRefusal,
  type BbPluginApi,
  type ExperimentalPluginRpcHandlerContext,
  type ExperimentalPluginRpcHandlersWithContext,
  type PluginRpcHandlers,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import { formatValue, typedAs } from "./format";
import { createBackground } from "./server/background";
import { configSchema, connectionName, createConnections, slotsOf, type Connection, type Timeouts } from "./server/connections";
import { discover, draftFor } from "./server/discover";
import { hostPath } from "./server/mcp";
import { createSourceRun } from "./server/run";
import { createSecretStore, MAX_SECRET_BYTES, type SecretStore } from "./server/secrets";
import { createScripts, scriptHash, type ScriptSource } from "./server/scripts";
import { KINDS, secretName, type Source, originOf } from "./server/sources";
import { LOOKS } from "./looks";
import { openStore } from "./server/store";
import { partsSchema, themeSchema } from "./server/theme";
import { MAX_PROGRAM, idSchema, newId, registerTools, restoreVersion, saveByHand, titleSchema } from "./server/tools";
import { createWatches } from "./server/watch";
import { ALERTS_CHANGED, BACKGROUND_MINUTES, DASHBOARD_SAVED, MAX_ALERTS, TRASH_DAYS, UNATTENDED } from "./shared";

/** Dashboards on bb's home page at most. */
const MAX_HOME = 6;
/** The last changed ones shown there while none is kept on top. */
const MAX_RECENT = 2;
/** source_run's args: a Query's evaluated args object, small. */
const MAX_ARGS_JSON = 1_000;

const dashboardSchema = z.object({
  id: z.string(),
  title: z.string(),
  version: z.number(),
  program: z.string(),
  theme: themeSchema.nullable(),
  /** Declared sources: name, kind, what they read in words, and an agent source's description, for its refresh message. */
  sources: z.array(z.object({ name: z.string(), kind: z.enum(KINDS), reads: z.string(), description: z.string().optional() })),
  createdAt: z.number(),
  updatedAt: z.number(),
});
/** A dashboard as the browser receives it. */
export type Dashboard = z.infer<typeof dashboardSchema>;

const sourceArgs = z.record(z.string(), z.unknown()).refine((args) => JSON.stringify(args).length <= MAX_ARGS_JSON, `at most ${MAX_ARGS_JSON} characters of arguments`);
/** One headline number, as text the way the dashboard formats it. */
const headline = z.object({
  label: z.string(),
  value: z.union([z.number(), z.string()]).nullable(),
  text: z.string(),
  delta: z.object({ text: z.string(), tone: z.enum(["neutral", "good", "bad"]) }).nullable(),
  trend: z.array(z.number()),
});
const alert = z.object({ id: z.number(), label: z.string(), side: z.enum(["above", "below"]), shown: z.string(), firing: z.boolean() });
const connectionId = z.string().regex(/^[0-9a-f]{12}$/, "a connection id");
const viewId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "a view id");
const slot = z.string().regex(/^(token|env\.[A-Za-z_][A-Za-z0-9_]{0,63}|header\.[A-Za-z0-9-]{1,64})$/, "a secret slot");
const secretValue = z.string().min(1).max(MAX_SECRET_BYTES);
const folder = z.string().min(1).max(1000).refine((f) => path.isAbsolute(f) && !f.includes("\0"), "an absolute folder path").nullable();
const failure = z.object({ ok: z.literal(false), error: z.string() });
const done = z.union([z.object({ ok: z.literal(true) }), failure]);

/** A connection as the page sees it: settings it may show, and for each secret only whether it is set. */
const connectionView = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["stdio", "http", "api"]),
  target: z.string(),
  variables: z.array(z.object({ name: z.string(), value: z.string() })),
  secrets: z.array(z.object({ slot: z.string(), label: z.string(), required: z.boolean(), set: z.boolean() })),
  tools: z.array(z.string()).nullable(),
  /** Its settings, for the edit form: names only, never a secret value. */
  config: configSchema,
});
export type ConnectionView = z.infer<typeof connectionView>;

const secretStates = z.array(z.object({ name: z.string(), set: z.boolean() }));
/** A script source as the panel's approval dialog shows it. previous: the approved text it no longer matches, if any. */
const scriptView = z.object({
  name: z.string(),
  runner: z.string(),
  code: z.string(),
  why: z.string(),
  secrets: secretStates,
  hash: z.string(),
  approved: z.boolean(),
  previous: z.object({ runner: z.string(), code: z.string(), secrets: z.array(z.string()) }).nullable(),
});
const scriptsView = z.object({
  /** Why scripts cannot run for this dashboard (then approval is never offered), or null. */
  blocked: z.string().nullable(),
  /** The folder its scripts run in. */
  folder: z.string().nullable(),
  /** Whether the version asked for is the latest; approval is offered only there. */
  latest: z.boolean(),
  sources: z.array(scriptView),
  /** Every approval of the dashboard, for the "runs a script" badge. */
  approved: z.array(z.object({ source: z.string(), runner: z.string(), code: z.string(), secrets: secretStates, approvedAt: z.number() })),
});
export type ScriptsView = z.infer<typeof scriptsView>;
const isScript = (s: Source): s is ScriptSource => s.kind === "script";
const view = (c: Connection): ConnectionView => ({
  id: c.id,
  name: c.name,
  kind: c.config.kind,
  target: c.config.kind === "stdio" ? [c.config.command, ...c.config.args].join(" ") : c.config.url,
  variables: c.config.kind === "stdio" ? Object.entries(c.config.env).map(([name, value]) => ({ name, value })) : [],
  secrets: slotsOf(c.config).map((s) => ({ ...s, set: c.secretsSet.includes(s.slot) })),
  tools: c.tools?.map((t) => t.name) ?? null,
  config: c.config,
});

export const rpcContract = defineRpcContract({
  /** The latest version, or the given one (null when there is no such dashboard or version), and every kept version, newest first. */
  read: {
    input: z.object({ id: idSchema, version: z.number().int().positive().optional() }).strict(),
    output: z.object({ dashboard: dashboardSchema.nullable(), versions: z.array(z.object({ version: z.number(), createdAt: z.number(), byHand: z.literal(true).optional() })) }),
  },
  /** What the card in a reply shows; a null title when there is no such dashboard, or it was deleted. A thread can hold many cards, so not the program. */
  card: {
    input: z.object({ id: idSchema }).strict(),
    output: z.object({ title: z.string().nullable(), deleted: z.boolean(), headlines: z.array(headline), asOf: z.number().nullable() }),
  },
  /** For bb's home page: the dashboards kept on top, or else the last changed, with their headline numbers. */
  home: { input: z.null(), output: z.object({ dashboards: z.array(z.object({ id: z.string(), title: z.string(), headlines: z.array(headline), asOf: z.number().nullable() })) }) },
  /** A source's last good answer, to show at once while a new one is on its way; null when there is none. */
  source_last: {
    input: z.object({ id: idSchema, version: z.number().int().positive(), source: z.string().min(1).max(40), args: sourceArgs }).strict(),
    output: z.object({ data: z.unknown(), fetchedAt: z.number() }).nullable(),
  },
  /** What a dashboard does while no one has it open: how often it refreshes, its alerts, the numbers one can be set on (and the unit it is typed in), and the sources left out. */
  watching: {
    input: z.object({ id: idSchema }).strict(),
    output: z.object({ minutes: z.number().nullable(), alerts: z.array(alert), numbers: z.array(z.object({ label: z.string(), text: z.string(), unit: z.string() })), skipped: z.array(z.string()) }),
  },
  background_set: { input: z.object({ id: idSchema, minutes: z.union(BACKGROUND_MINUTES.map((m) => z.literal(m))).nullable() }).strict(), output: done },
  /** A limit on a headline number, as typed in its unit; turns background refresh on when it was off, since nothing else checks it. */
  alert_add: { input: z.object({ id: idSchema, label: z.string().min(1).max(200), side: z.enum(["above", "below"]), bound: z.number() }).strict(), output: done },
  alert_remove: { input: z.object({ id: idSchema, alert: z.number().int() }).strict(), output: done },
  /** Every alert past its limit now, for the badge and the Dashboards page. */
  alerts_firing: { input: z.null(), output: z.object({ firing: z.array(z.object({ id: z.string(), title: z.string(), label: z.string(), side: z.enum(["above", "below"]), shown: z.string() })) }) },
  /** Every dashboard, last changed first; version is the latest, versions how many are kept. threadId is the thread it was made in. */
  list: {
    input: z.null(),
    output: z.object({
      dashboards: z.array(
        z.object({ id: z.string(), title: z.string(), version: z.number(), versions: z.number(), createdAt: z.number(), updatedAt: z.number(), threadId: z.string().nullable(), favourite: z.boolean() }),
      ),
      /** Deleted ones that can still be restored, last deleted first. */
      trashed: z.array(z.object({ id: z.string(), title: z.string(), deletedAt: z.number() })),
    }),
  },
  /** Gives a dashboard another title; no new version. */
  rename: { input: z.object({ id: idSchema, title: titleSchema }).strict(), output: done },
  /** Keeps a dashboard at the top of the page's list, or no longer. */
  favourite: { input: z.object({ id: idSchema, on: z.boolean() }).strict(), output: done },
  /** A copy of its latest version as a dashboard of its own; without its script approvals and secrets. */
  duplicate: { input: z.object({ id: idSchema }).strict(), output: z.union([z.object({ ok: z.literal(true), id: z.string() }), failure]) },
  /** A sample (looks/) as a dashboard of the user's own, made in no thread. */
  look_add: { input: z.object({ name: z.string().max(40) }).strict(), output: z.union([z.object({ ok: z.literal(true), id: z.string() }), failure]) },
  /** Deletes a dashboard so that it can be restored for TRASH_DAYS; its script secrets and approvals go, and its running scripts stop, now. */
  delete: {
    input: z.object({ id: idSchema }).strict(),
    output: z.object({ deleted: z.boolean() }),
  },
  /** Brings a deleted dashboard back. */
  undelete: { input: z.object({ id: idSchema }).strict(), output: done },
  /** Removes a deleted dashboard and its versions from the plugin's database for good. */
  delete_forever: { input: z.object({ id: idSchema }).strict(), output: done },
  /** Saves an old version's program, theme and sources as a new latest version, through the save check. It approves nothing. */
  restore: {
    input: z.object({ id: idSchema, version: z.number().int().positive() }).strict(),
    output: z.union([z.object({ ok: z.literal(true), version: z.number() }), failure]),
  },
  /** Saves what the user changed in Edit mode as a new version, through the save check; refused when another version was saved since `base`. */
  save_by_hand: {
    input: z.object({ id: idSchema, base: z.number().int().positive(), program: z.string().min(1).max(MAX_PROGRAM), parts: partsSchema.optional() }).strict(),
    output: z.union([z.object({ ok: z.literal(true), version: z.number() }), failure]),
  },
  /** Runs one declared source of one dashboard version for its origin thread; failures are values. */
  source_run: {
    input: z
      .object({
        id: idSchema,
        version: z.number().int().positive(),
        source: z.string().min(1).max(40),
        args: sourceArgs,
      })
      .strict(),
    output: z.union([z.object({ ok: z.literal(true), data: z.unknown(), fetchedAt: z.number() }), z.object({ ok: z.literal(false), error: z.string() })]),
  },
  /** Watches the file sources of a shown version for one open view (view: its own id), and pings it when one changes; renew within 10 minutes. again: changes may have gone unseen, so answers from before are dropped. */
  files_watch: {
    input: z.object({ id: idSchema, version: z.number().int().positive(), view: viewId, again: z.literal(true).optional() }).strict(),
    output: z.union([z.object({ ok: z.literal(true), watching: z.number() }), failure]),
  },
  /** Stops one open view's file watches. */
  files_unwatch: {
    input: z.object({ id: idSchema, view: viewId }).strict(),
    output: z.object({ ok: z.literal(true) }),
  },
  /** The script sources of one version (the latest by default), whether each is approved, and the dashboard's approvals. */
  scripts: {
    input: z.object({ id: idSchema, version: z.number().int().positive().optional() }).strict(),
    output: scriptsView,
  },
  /** The user's approval of one script source of the latest version, for the hash they read; refused when the script changed since. */
  script_approve: {
    input: z.object({ id: idSchema, source: z.string().min(1).max(40), hash: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
    output: done,
  },
  /** Withdraws the approval of one script source. */
  script_withdraw: {
    input: z.object({ id: idSchema, source: z.string().min(1).max(40) }).strict(),
    output: done,
  },
  /** Sets (or with null removes) one script secret of the dashboard; write-only, never read back. */
  script_secret: {
    input: z.object({ id: idSchema, name: secretName, value: secretValue.nullable() }).strict(),
    output: done,
  },
  /** The plugin's connections, and whether this machine's secure store works. */
  connections_list: {
    input: z.null(),
    output: z.object({ store: z.object({ label: z.string(), unavailable: z.string().nullable() }), connections: z.array(connectionView) }),
  },
  /** Adds a connection; secrets given go straight to the secure store. Its tools are confirmed next. */
  connection_add: {
    input: z.object({ name: connectionName, config: configSchema, secrets: z.record(slot, secretValue).optional() }).strict(),
    output: z.union([z.object({ ok: z.literal(true), id: z.string() }), failure]),
  },
  /** Changes a connection's settings, not its name; removed secrets go, and a changed target needs its tools confirmed again. */
  connection_edit: {
    input: z.object({ id: connectionId, config: configSchema }).strict(),
    output: z.union([z.object({ ok: z.literal(true), reconfirm: z.boolean() }), failure]),
  },
  /** Sets (or with null removes) one secret; write-only, it is never read back. */
  connection_secret: {
    input: z.object({ id: connectionId, slot, value: secretValue.nullable() }).strict(),
    output: done,
  },
  /** Lists the server's tools now: the read-only ones, and how many others there are (never callable). */
  connection_check: {
    input: z.object({ id: connectionId }).strict(),
    output: z.union([
      z.object({ ok: z.literal(true), readOnly: z.array(z.object({ name: z.string(), description: z.string() })), others: z.number(), confirmed: z.array(z.string()) }),
      failure,
    ]),
  },
  /** Saves the read-only tools the user confirmed; each must still be offered as read-only. */
  connection_confirm: {
    input: z.object({ id: connectionId, tools: z.array(z.string().min(1).max(128)).max(200) }).strict(),
    output: z.union([z.object({ ok: z.literal(true), tools: z.array(z.string()) }), failure]),
  },
  /** Removes a connection and its secrets. */
  connection_remove: {
    input: z.object({ id: connectionId }).strict(),
    output: done,
  },
  /** Reads Claude Code's user config and, given a folder, its .mcp.json; names and kinds only. */
  discover: {
    input: z.object({ folder }).strict(),
    output: z.object({
      servers: z.array(z.object({ source: z.enum(["user", "project"]), name: z.string(), kind: z.string(), importable: z.boolean(), reason: z.string().nullable() })),
      notes: z.array(z.string()),
    }),
  },
  /** Imports one server found by discover as a connection; its secret values go straight to the secure store. */
  discover_import: {
    input: z.object({ source: z.enum(["user", "project"]), folder, name: z.string().min(1).max(200) }).strict(),
    output: z.union([z.object({ ok: z.literal(true), id: z.string() }), failure]),
  },
});

/** For tests: an invented secure-store service, fixture config files, a fixed PATH, short time limits, another platform. */
export type PluginOptions = { secrets?: SecretStore; claudeConfig?: string; toolPath?: () => Promise<string>; timeouts?: Partial<Timeouts>; platform?: NodeJS.Platform; scriptTimeoutMs?: number };

const refuse = (code: "forbidden" | "conflict", message: string) => new experimental_PluginRpcRefusal({ code, message });
/**
 * Every method, reads included: another plugin is refused, since a read can run an approved script or a
 * confirmed MCP tool. bb's app, its command line and agents all arrive as "client" and pass.
 */
function userOnly(handlers: PluginRpcHandlers<typeof rpcContract>): ExperimentalPluginRpcHandlersWithContext<typeof rpcContract> {
  const gated = Object.entries(handlers).map(([method, handler]) => [
    method,
    (input: unknown, { experimental_caller: caller }: ExperimentalPluginRpcHandlerContext) => {
      if (caller.kind === "plugin") throw refuse("forbidden", `Another plugin (${caller.pluginId}) cannot read or change this plugin's dashboards, scripts, secrets or connections.`);
      return (handler as (input: unknown) => unknown)(input);
    },
  ]);
  return Object.fromEntries(gated) as ExperimentalPluginRpcHandlersWithContext<typeof rpcContract>;
}
const succeeded = { ok: true as const };
const failed = (error: string) => ({ ok: false as const, error });
const gone = failed("There is no such dashboard.");

export function createPlugin(options: PluginOptions = {}) {
  return function plugin(bb: BbPluginApi) {
    const store = openStore(bb);
    // Nothing here touches the secure store or any config file until a request needs it.
    const secrets = options.secrets ?? createSecretStore();
    const connections = createConnections({ db: store.db, secrets, toolPath: options.toolPath ?? hostPath, timeouts: options.timeouts });
    /** A script source of the latest version, or why there is none. */
    const latestScript = (id: string, source: string) => {
      const dashboard = store.get(id);
      const script = dashboard?.sources.filter(isScript).find((s) => s.name === source);
      return dashboard && script ? { dashboard, script } : null;
    };
    const toolPath = options.toolPath ?? hostPath;
    const scripts = createScripts({ db: store.db, sdk: bb.sdk, secrets, toolPath, platform: options.platform, timeoutMs: options.scriptTimeoutMs });
    bb.onDispose(() => {
      scripts.stopAll(); // a running script and what it started do not outlive the plugin
      return connections.closeAll();
    });
    registerTools(bb, store, connections, scripts);
    const sourceRun = createSourceRun(bb, store, connections, scripts);
    const background = createBackground(bb, store, sourceRun);
    const watches = createWatches(bb, store, sourceRun.invalidate);
    bb.onDispose(() => watches.dispose());
    /** Tells open views and the page that a dashboard's title, place or presence changed. */
    const changed = (id: string, restored = false) => {
      bb.realtime.publish(DASHBOARD_SAVED, { dashboardId: id, version: store.get(id)?.version ?? 0, ...(restored && { restored }) });
      return succeeded;
    };
    // An immediate restore makes the dashboard visible again, but cannot revive an old request.
    type Target = { id: string; view: string } | { id: string; source: string };
    const pending = new Set<Target & { cancelled: boolean }>();
    function cancel(id: string, matches: (target: Target) => boolean = () => true) {
      let found = false;
      for (const request of pending) {
        if (request.id !== id || request.cancelled || !matches(request)) continue;
        request.cancelled = true;
        found = true;
      }
      return found;
    }
    const cancelWatch = (id: string, view: string) => cancel(id, (target) => "view" in target && target.view === view);
    async function whileActive<T>(target: Target, work: (cancelled: () => boolean) => Promise<T>) {
      const request = { ...target, cancelled: false };
      pending.add(request);
      try {
        return await work(() => request.cancelled);
      } finally {
        pending.delete(request);
      }
    }
    const emptyTrash = () => {
      for (const d of store.trashed()) if (d.deletedAt < Date.now() - TRASH_DAYS * 86_400_000) store.delete(d.id);
    };
    /** The answers kept from a connection's data go when it, its secrets or its confirmed tools change: they may be what it no longer gives. */
    const forgetConnection = (id: string) => {
      const name = connections.get(id)?.name;
      if (name) sourceRun.forgetConnection(name);
      return name;
    };
    async function changeConnection<T>(id: string, change: () => Promise<T>) {
      const name = forgetConnection(id);
      try {
        return await change();
      } finally {
        // An old request could have finished while the change was queued. Removal also loses the name.
        if (name) sourceRun.forgetConnection(name);
      }
    }
    emptyTrash(); // on every start too, so the page need not be opened for it
    const userConfig = options.claudeConfig ?? path.join(homedir(), ".claude.json");
    const projectConfig = (dir: string | null) => (dir === null ? null : path.join(dir, ".mcp.json"));
    bb.rpc.register(rpcContract, userOnly({
      read({ id, version }) {
        const dashboard = store.get(id, version);
        const versions = store.versions(id);
        if (dashboard === null) return { dashboard: null, versions };
        const { sources, origin: _origin, ...shown } = dashboard; // the panel needs no origin
        const about = (s: Source) => (s.kind === "agent" && s.description ? { description: s.description } : {});
        return { dashboard: { ...shown, sources: sources.map((s) => ({ name: s.name, kind: s.kind, reads: originOf(s), ...about(s) })) }, versions };
      },
      card({ id }) {
        const dashboard = store.get(id);
        if (dashboard === null) return { title: null, deleted: store.trashed().some((d) => d.id === id), headlines: [], asOf: null };
        background.start(dashboard);
        return { title: dashboard.title, deleted: false, ...background.numbers(dashboard) };
      },
      home() {
        const all = store.list();
        const kept = all.filter((d) => d.favourite).slice(0, MAX_HOME);
        const dashboards = (kept.length > 0 ? kept : all.slice(0, MAX_RECENT)).flatMap(({ id, title }) => {
          const dashboard = store.get(id);
          if (dashboard === null) return [];
          background.start(dashboard);
          return [{ id, title, ...background.numbers(dashboard) }];
        });
        return { dashboards };
      },
      source_last({ id, version, source, args }) {
        const dashboard = store.get(id, version);
        return dashboard && sourceRun.last(dashboard, source, args);
      },
      watching({ id }) {
        const dashboard = store.get(id);
        if (dashboard === null) return { minutes: null, alerts: [], numbers: [], skipped: [] };
        const numbers = background.numbers(dashboard).headlines.filter((h) => typeof h.value !== "string").map((h) => ({ label: h.label, text: h.text, unit: typedAs(h.format).unit }));
        return { minutes: store.background(id), alerts: store.alerts(id), numbers, skipped: dashboard.sources.filter((s) => !UNATTENDED.includes(s.kind)).map((s) => s.name) };
      },
      background_set({ id, minutes }) {
        if (!store.setBackground(id, minutes)) return gone;
        bb.realtime.publish(ALERTS_CHANGED, null);
        return succeeded;
      },
      alert_add({ id, label, side, bound }) {
        const dashboard = store.get(id);
        if (dashboard === null) return gone;
        const number = background.numbers(dashboard).headlines.find((h) => h.label === label);
        if (number === undefined) return failed(`The dashboard has no number "${label}" any more.`);
        const value = bound / typedAs(number.format).times;
        if (store.alerts(id).length >= MAX_ALERTS) return failed(`A dashboard has at most ${MAX_ALERTS} alerts.`);
        store.addAlert(id, { label, side, bound: value, shown: formatValue(value, number.format) }, Date.now());
        if (store.background(id) === null) store.setBackground(id, BACKGROUND_MINUTES[0]);
        return succeeded;
      },
      alert_remove({ id, alert }) {
        if (!store.removeAlert(id, alert)) return failed("There is no such alert.");
        bb.realtime.publish(ALERTS_CHANGED, null);
        return succeeded;
      },
      alerts_firing: () => ({ firing: store.firing() }),
      list() {
        emptyTrash();
        return { dashboards: store.list(), trashed: store.trashed() };
      },
      rename: ({ id, title }) => (store.rename(id, title) ? changed(id) : gone),
      favourite: ({ id, on }) => (store.favourite(id, on) ? changed(id) : gone),
      duplicate({ id }) {
        const copy = { id: newId(), title: `${(store.title(id) ?? "").slice(0, 115)} copy`, now: Date.now() };
        if (!store.duplicate(id, copy)) return gone;
        changed(copy.id);
        return { ok: true as const, id: copy.id };
      },
      look_add({ name }) {
        const look = LOOKS.find((l) => l.name === name);
        if (look === undefined) return { ok: false as const, error: `There is no look "${name}".` };
        const id = newId();
        store.create({ id, title: look.title, program: look.program, theme: look.theme, sources: [], now: Date.now(), origin: { threadId: null, environmentId: null, hostId: null } });
        changed(id);
        return { ok: true as const, id };
      },
      delete: ({ id }) => scripts.withSecrets(id, async () => {
        const removed = await scripts.prune(id, []); // its script secrets' values first, while their names are still known
        if (!removed.ok) throw refuse("conflict", `${removed.error} The dashboard is kept so that its script secrets can be removed later.`);
        const deleted = store.trash(id, Date.now());
        scripts.stopRuns(id); // a run in progress; no new one starts, because nothing finds the dashboard now
        scripts.keepApprovals(id, []); // a restored one asks again
        store.dropAnswers(id);
        if (deleted) {
          cancel(id);
          watches.forget(id);
          sourceRun.invalidate(id); // files may change while unwatched, including those of a pinned version
          changed(id);
        }
        return { deleted };
      }),
      undelete: ({ id }) => (store.untrash(id) ? changed(id, true) : gone),
      // Only one that was deleted before: what is still in use goes through delete, which can be undone.
      delete_forever: ({ id }) => (store.trashed().some((d) => d.id === id) && store.delete(id) ? succeeded : gone),
      restore: ({ id, version }) => restoreVersion(bb, store, connections, scripts, id, version),
      save_by_hand: (input) => saveByHand(bb, store, scripts, input),
      source_run: (input) => sourceRun(input),
      async files_watch({ id, version, view, again }) {
        cancelWatch(id, view); // one that stalled must not finish late and restart this one
        return whileActive({ id, view }, async (cancelled) => {
          const result = await watches.watch(id, version, view, cancelled);
          if (again && !cancelled()) sourceRun.invalidate(id); // now, so the view's next read sees what changed before the watch
          return result;
        });
      },
      async files_unwatch({ id, view }) {
        cancelWatch(id, view);
        await watches.unwatch(id, view);
        return succeeded;
      },
      async scripts({ id, version }) {
        const dashboard = store.get(id, version);
        const latest = store.get(id);
        if (dashboard === null || latest === null) return { blocked: null, folder: null, latest: false, sources: [], approved: [] };
        const list = dashboard.sources.filter(isScript);
        const approvals = scripts.approvals(id);
        const set = scripts.secretsSet(id);
        const where = list.length > 0 || approvals.length > 0 ? await scripts.folder(dashboard.origin) : null;
        const states = (names: string[]) => names.map((name) => ({ name, set: set.includes(name) }));
        return {
          blocked: where !== null && !where.ok ? where.error : null,
          folder: where?.ok ? where.path : null,
          latest: dashboard.version === latest.version,
          sources: list.map((s) => {
            const approval = scripts.approval(id, s.name);
            const hash = scriptHash(s);
            const approved = approval?.hash === hash;
            const previous = approval !== null && !approved ? { runner: approval.runner, code: approval.code, secrets: approval.secrets } : null;
            return { name: s.name, runner: s.runner, code: s.code, why: s.why, secrets: states(s.secrets ?? []), hash, approved, previous };
          }),
          approved: approvals.map((a) => ({ source: a.source, runner: a.runner, code: a.code, secrets: states(a.secrets), approvedAt: a.approvedAt })),
        };
      },
      script_approve: ({ id, source, hash }) => whileActive({ id, source }, async (cancelled) => {
        const found = latestScript(id, source);
        if (found === null) return failed(`"${source}" is not a script source of this dashboard's latest version.`);
        if (scriptHash(found.script) !== hash) return failed("The script changed since you opened it. Review it again.");
        const where = await scripts.folder(found.dashboard.origin);
        if (!where.ok) return failed(where.error);
        const latest = latestScript(id, source);
        if (cancelled()) return failed("This approval was cancelled.");
        if (!latest || scriptHash(latest.script) !== hash) return failed("The script changed since you opened it. Review it again.");
        scripts.approve(id, latest.script);
        return succeeded;
      }),
      script_withdraw({ id, source }) {
        store.dropAnswers(id, source);
        const cancelled = cancel(id, (target) => "source" in target && target.source === source);
        return scripts.withdraw(id, source) || cancelled ? succeeded : failed(`"${source}" has no approval to withdraw.`);
      },
      script_secret({ id, name, value }) {
        return scripts.withSecrets(id, async () => {
          const dashboard = store.get(id);
          if (dashboard === null) return failed("There is no such dashboard.");
          const declared = dashboard.sources.filter(isScript).some((s) => s.secrets?.includes(name));
          if (value !== null && !declared) return failed(`No script of this dashboard's latest version takes ${name}.`);
          return scripts.setSecret(id, name, value);
        });
      },
      connections_list: async () => ({ store: { label: secrets.label, unavailable: await secrets.unavailable() }, connections: connections.list().map(view) }),
      connection_add: (input) => connections.add(input),
      connection_edit({ id, config }) {
        return changeConnection(id, () => connections.edit(id, config));
      },
      connection_secret({ id, slot, value }) {
        return changeConnection(id, () => connections.setSecret(id, slot, value));
      },
      connection_check: ({ id }) => connections.check(id),
      connection_confirm({ id, tools }) {
        return changeConnection(id, () => connections.confirm(id, tools));
      },
      connection_remove({ id }) {
        return changeConnection(id, () => connections.remove(id));
      },
      discover: ({ folder }) => discover({ user: userConfig, project: projectConfig(folder) }, (name) => connections.byName(name) !== null),
      async discover_import({ source, folder, name }) {
        const file = source === "user" ? userConfig : projectConfig(folder);
        if (file === null) return { ok: false as const, error: "Give the folder the server was found in." };
        const found = await draftFor(file, name);
        return found.ok ? connections.add(found.draft) : found;
      },
    }));
  };
}

export default createPlugin();
