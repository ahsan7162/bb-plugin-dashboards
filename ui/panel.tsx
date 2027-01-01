// A dashboard's view, shared by its side-panel tab and the Dashboards page: loads the dashboard over RPC,
// reloads on its realtime ping and after a reconnect (pings are not replayed), and renders the program
// with OpenUI's Renderer in bb's colours or the dashboard's own theme. It also holds the version
// switcher, what each version changed from the one before it, restoring an old version, the user's remembered $variable values (in this browser only), the two agent actions (ui/helper.ts picks the chat) and
// live data from the dashboard's declared sources (ui/live.tsx), paused while the tab is hidden, a watch on
// its file sources while it is shown (server/watch.ts), and its
// script sources' approval, secrets and "Runs a script" badge (ui/scripts.tsx). A script source runs
// only while the user's approval matches it; until then the rest of the dashboard works without it.
// The viewer's own colours (ui/colours.tsx) go over bb's mapping and the dashboard's saved theme.
// Edit mode (ui/edit.tsx) lets the viewer pick a part of the latest version, change it by hand or send a change
// request. What was changed by hand shows at once and is saved as one version when the viewer says so.
import { Check, ChevronRight, Download, GitCompareArrows, History, Maximize2, Pencil, RefreshCw, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  experimental_saveFile,
  experimental_usePluginId,
  experimental_useTabVisible,
  useBbNavigate,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
  useSdk,
  type ExperimentalThreadTabProps,
  type JsonValue,
} from "@get-bb/plugin-sdk/app";
import { BuiltinActionType, Renderer, type ActionEvent } from "@openuidev/react-lang";
import { toast } from "sonner";
import { ThemeProvider } from "../vendor/dashboard-library.mjs";
import { partFonts, partNames, settle, withParts, type PartStyles } from "../parts";
import { DASHBOARD_DATA, DASHBOARD_SAVED, UNATTENDED, dashboardIdFrom } from "../shared";
import type { Dashboard, ScriptsView, rpcContract } from "../server";
import type { RunInput } from "../server/run";
import { AnswersContext, waitingQueries } from "./answers";
import { ColourControl, coloursKey, loadChoices, saveChoices, type Choices } from "./colours";
import { EditLayer, NamesContext, PartsContext, createParts, editable, same, type Draft } from "./edit";
import { chartFilter } from "./chartfilter";
import { UpdatedAt, updatedAgo } from "./components/live";
import { fileName, snapshotHtml } from "./export";
import { useDashboardCss, usePartsCss } from "./css";
import { useFonts } from "./fonts";
import { Note, Picker, Tips, tip } from "./kit";
import { library } from "./library";
import { CANNOT_RUN, LiveContext, WAITING, useLiveData, type AgentPurpose, type Live, type SourceInfo } from "./live";
import { deliver, deliveredNotice, helperKey } from "./helper";
import { SourcesControl, readBy } from "./origin";
import { DASHBOARDS_PAGE } from "./places";
import { changesBetween } from "./changes";
import { Skeleton } from "./skeleton";
import { WatchControl } from "./watch";
import { ScriptBadge, ScriptDialog, ScriptNotices, lineDiff } from "./scripts";
import { parsed, useBbSeries, worn } from "./worn";

const PARTS = new Set(Object.keys(library.components));

/** How often an open view renews its file watch: well inside the host's 10-minute lease. */
const WATCH_RENEW_MS = 4 * 60_000;
/** How soon a file watch that failed is tried again; each further try waits twice as long, up to the next renewal. */
const WATCH_RETRY_MS = 2_000;
/** When an attempt without an answer counts as failed: past the host's own limits, and early enough to try again within the lease. */
const WATCH_TIMEOUT_MS = 30_000;
const randomKey = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join(""); // randomUUID needs a secure context

type Values = Record<string, unknown>;
type Version = { version: number; createdAt: number; byHand?: true };
/** Changes made by hand and not saved yet, each as the whole program and the sizes and text styles it gave, and the version they began from. */
type Hand = { base: number; steps: { program: string; parts: PartStyles; tag?: string }[] };
const NO_PARTS: PartStyles = {};
const unsaved = new Map<string, Hand>(); // by dashboard: closing its tab loses none

/** Remembered values stay in this browser's localStorage, one entry per dashboard, at most this many characters. */
const REMEMBER_CAP = 20_000;
export const rememberedKey = (pluginId: string, id: string) => `${pluginId}:remembered:${id}`;

/** Forgets what this browser keeps for a deleted dashboard: its remembered values, the viewer's colours and its helper chat's id. */
export function forgetDashboard(pluginId: string, id: string) {
  unsaved.delete(id);
  try {
    localStorage.removeItem(rememberedKey(pluginId, id));
    localStorage.removeItem(coloursKey(pluginId, id));
    localStorage.removeItem(helperKey(pluginId, id));
  } catch {
    // blocked storage: there is nothing kept to forget
  }
}

function readRemembered(key: string): Values {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Values) : {};
  } catch {
    return {}; // unreadable or blocked storage: start from the program's defaults
  }
}

const kind = (value: unknown) => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value);

/**
 * Every $variable the program declares: its remembered value when that has the declared value's type
 * (anything when the declared value is null), otherwise the declared value. Passed as the Renderer's
 * initialState, which also overwrites a live value a new version no longer fits.
 */
function fit(remembered: Values, declared: Values): Values {
  return Object.fromEntries(
    Object.entries(declared).map(([name, value]) => {
      const keep = Object.hasOwn(remembered, name) && (value === null || kind(remembered[name]) === kind(value));
      return [name, keep ? remembered[name] : value];
    }),
  );
}

const isWebUrl = (url: unknown) => {
  try {
    return typeof url === "string" && ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

export const when = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Asks until the server answers, then calls `answered`: after a restart bb is back before its plugins are.
 * Every second at first, then every 30. Returns what stops it.
 */
export function untilAnswered(ask: () => Promise<boolean>, answered = () => {}) {
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const attempt = async (tries: number) => {
    const ok = await ask();
    if (stopped) return;
    if (ok) answered();
    else retry = setTimeout(() => void attempt(tries + 1), tries < 30 ? 1_000 : 30_000);
  };
  void attempt(1);
  return () => {
    stopped = true;
    clearTimeout(retry);
  };
}

/** The dashboard's side-panel tab. A continue-conversation action goes to the tab's thread. */
export function DashboardTab({ threadId, params }: ExperimentalThreadTabProps & { params: JsonValue | null }) {
  const id = dashboardIdFrom(params);
  const visible = experimental_useTabVisible(); // false outside a panel tab, so only the tab asks
  const navigate = useBbNavigate();
  if (id === null) return <p className="p-3 text-sm text-muted-foreground">Open a dashboard from its card in a reply.</p>;
  return <DashboardView key={id} id={id} threadId={threadId} visible={visible} onFullPage={() => navigate.toPluginPanel(DASHBOARDS_PAGE.path, { subPath: id })} />;
}

/** The panel header's refresh mode (PLAN section 2, item 7); null without sources. An approved script refreshes itself. */
export function refreshMode(sources: readonly { kind: string; waiting?: string }[]): string | null {
  if (sources.length === 0) return null;
  if (sources.some((s) => s.waiting === WAITING)) return "Needs your approval";
  if (sources.some((s) => s.waiting === CANNOT_RUN)) return "Scripts cannot run here";
  return sources.some((s) => s.kind === "agent") ? "Refresh asks the agent" : "Refreshes itself";
}

const failed = (cause: unknown) => ({ ok: false as const, error: cause instanceof Error ? cause.message : String(cause) });

/**
 * One dashboard. `threadId` is where a continue-conversation action is sent; null when the thread it was
 * made in no longer exists. `visible` is false while its side-panel tab is hidden: live data then
 * fetches nothing. onFullPage, in the side panel, opens it full width on the Dashboards page. Render it with
 * `key={id}`: its remembered values belong to one dashboard.
 */
export function DashboardView({ id, threadId, visible, onFullPage }: { id: string; threadId: string | null; visible: boolean; onFullPage?: () => void }) {
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client); // the SDK does not promise a stable client; load must not change with it
  rpc.current = client;
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const pluginId = experimental_usePluginId();
  const storageKey = rememberedKey(pluginId, id);
  const remembered = useRef<Values | null>(null);
  remembered.current ??= readRemembered(storageKey);
  const [colours, setColours] = useState<Choices>(() => loadChoices(coloursKey(pluginId, id)));
  const chooseColours = (next: Choices) => {
    setColours(next);
    saveChoices(coloursKey(pluginId, id), next);
  };

  const [dashboard, setDashboard] = useState<Dashboard | null | undefined>(undefined); // undefined: not loaded yet
  const [versions, setVersions] = useState<Version[]>([]);
  // An old version the user chose, and the latest version number at that moment; null follows the latest.
  const [pinned, setPinned] = useState<{ version: number; latest: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad?: true } | null>(null); // to be read; what only happened is a toast
  // The shown version's script sources and the dashboard's approvals, and the dialog open on one of them.
  const [scripts, setScripts] = useState<{ version: number; view: ScriptsView } | null>(null);
  const [scriptsError, setScriptsError] = useState<string | null>(null);
  // The dialog keeps the copy it opened with: a save while it is open must not change what is approved.
  const [dialog, setDialog] = useState<{ mode: "approve"; script: ScriptsView["sources"][number] } | { mode: "read"; approved: ScriptsView["approved"][number]; why?: string } | null>(null);
  const latest = useRef(0); // only the newest request may set state
  const pinnedVersion = pinned?.version;
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<Draft[]>([]); // changes written in Edit mode and not sent yet
  const [kept, setKept] = useState(() => unsaved.get(id) ?? null);
  const [saving, setSaving] = useState(false);
  const [handError, setHandError] = useState<string | null>(null);
  const [comparing, setComparing] = useState(false);
  const [parts] = useState(createParts); // the dashboard's parts, for Edit mode; kept whether or not it is on
  const content = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);

  const newestLoad = useRef<Promise<boolean> | null>(null);
  /** Whether the server answered. A request overtaken by a newer one says how the newest went. */
  const load = useCallback(() => {
    const request = ++latest.current;
    const work = async () => {
      try {
        const result = await rpc.current.call("read", pinnedVersion === undefined ? { id } : { id, version: pinnedVersion });
        if (request !== latest.current) return newestLoad.current!;
        if (result.dashboard === null && pinnedVersion !== undefined && result.versions.length > 0) {
          // The pinned version was deleted by a save (only the newest are kept): show the latest instead.
          setPinned(null);
          setNotice({ text: `Version ${pinnedVersion} is no longer kept, so the latest version is shown.` });
          return true;
        }
        setDashboard(result.dashboard);
        setVersions(result.versions);
        setError(null);
        return true;
      } catch (cause) {
        if (request !== latest.current) return newestLoad.current!;
        setError(cause instanceof Error ? cause.message : String(cause));
        return false;
      }
    };
    return (newestLoad.current = work());
  }, [id, pinnedVersion]);

  useEffect(() => untilAnswered(load), [load]);
  const viewRoot = useRef<HTMLDivElement>(null);
  const [viewKey] = useState(randomKey);
  const bb = useBbSeries(viewRoot, dashboard !== null && dashboard !== undefined);

  // On the latest version, what was changed by hand and is not in it yet.
  const saved = dashboard?.theme?.parts ?? NO_PARTS;
  const last = kept?.steps.at(-1);
  const hand = pinned === null && last !== undefined && (last.program !== dashboard?.program || !same(last.parts, saved)) ? kept : null;
  const program = (hand && last ? last.program : dashboard?.program) ?? null;
  const styles = hand && last ? last.parts : saved; // the sizes and text styles of its parts (parts.ts)
  const { declared, queries, root } = useMemo(() => (program === null ? { declared: {} as Values, queries: [], root: null } : parsed(program)), [program]);
  const starts = useRef(declared);
  starts.current = declared;
  const [filterByClick] = useState(() => chartFilter(parts, () => starts.current));
  const run = useCallback((input: RunInput) => rpc.current.call("source_run", input), []);
  const lastKnown = useCallback((input: RunInput) => rpc.current.call("source_last", input), []);
  const readVersion = useCallback((version: number) => rpc.current.call("read", { id, version }), [id]);
  const shownVersion = dashboard?.version;
  const hasScripts = (dashboard?.sources ?? []).some((s) => s.kind === "script");
  const loadScripts = useCallback(async () => {
    if (!hasScripts || shownVersion === undefined) return;
    try {
      setScripts({ version: shownVersion, view: await rpc.current.call("scripts", { id, version: shownVersion }) });
      setScriptsError(null);
    } catch (cause) {
      setScriptsError(failed(cause).error);
    }
  }, [id, hasScripts, shownVersion]);
  useEffect(() => void loadScripts(), [loadScripts, dashboard]);
  const view = scripts !== null && scripts.version === shownVersion ? scripts.view : null;
  // Until its approval is known, a script source counts as waiting: nothing runs that the user has not approved.
  const sources = useMemo<SourceInfo[]>(
    () =>
      (dashboard?.sources ?? []).map((s) => {
        if (s.kind !== "script") return s;
        const waiting = view?.blocked ? CANNOT_RUN : view?.sources.some((x) => x.name === s.name && x.approved) ? undefined : WAITING;
        return { ...s, waiting };
      }),
    [dashboard, view],
  );
  const { toolProvider, live, dataStored } = useLiveData({
    run,
    lastKnown,
    id,
    version: dashboard?.version ?? null,
    sources,
    queries,
    visible,
    renderKey: pinnedVersion === undefined ? "latest" : `version-${pinnedVersion}`,
  });
  // AskAgent and RefreshButton send through here and learn whether it went (their click guard waits on it).
  // Set below, after the early returns; the context value keeps one function so it does not change each render.
  const toAgentNow = useRef<(text: string, purpose: AgentPurpose) => Promise<string | null>>(async () => "Not sent: the dashboard is still loading.");
  const toAgent = useCallback((text: string, purpose: AgentPurpose) => toAgentNow.current(text, purpose), []);
  const liveValue = useMemo<Live>(() => ({ ...live, toAgent, from: (card) => readBy(root, card, queries, PARTS) }), [live, toAgent, root, queries]);
  // What has no answer yet, so no part shows a value worked out from nothing (ui/answers.tsx).
  const answers = useMemo(() => {
    const waiting = waitingQueries(queries, sources, live.states);
    return waiting && { root, waiting };
  }, [queries, sources, live.states, root]);
  // While shown, the server watches the shown version's files for this view and pings it on a change
  // (DASHBOARD_DATA, below). Renewed well inside the host's lease; stopped when hidden or closed.
  const files = sources.filter((s) => s.kind === "file").map((s) => s.name);
  const hasFiles = files.length > 0;
  // An undo or a reconnect counts restarts up: the server may have lost the watch while the same version stayed
  // on screen. Nothing else that reloads the version may restart it, because a change the host has not
  // signalled yet belongs to the old key and would be lost.
  const [restarts, setRestarts] = useState(0);
  const lastRestart = useRef(restarts);
  useEffect(() => {
    const restarted = lastRestart.current !== restarts;
    lastRestart.current = restarts;
    if (!visible || !hasFiles || shownVersion === undefined) return;
    const watchKey = randomKey(); // one for each start, so a late unwatch cannot stop its replacement
    let current = true;
    let unseen = restarted; // files may have changed with no watch on them, so they are read again
    let failures = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let limit: ReturnType<typeof setTimeout> | undefined;
    let busy = false; // one attempt at a time, so there is never more than one retry waiting
    const watch = async () => {
      if (busy) return;
      busy = true;
      clearTimeout(retry);
      const answer = rpc.current.call("files_watch", { id, version: shownVersion, view: watchKey, ...(unseen && { again: true as const }) }).catch(() => null);
      const result = await Promise.race([answer, new Promise<null>((resolve) => (limit = setTimeout(() => resolve(null), WATCH_TIMEOUT_MS)))]);
      clearTimeout(limit);
      busy = false;
      if (!current) return;
      const ok = result?.ok === true;
      if (unseen && (ok || failures === 0)) dataStored(files); // without a watch too, once: it may not be possible here
      unseen = !ok;
      failures = ok ? 0 : failures + 1;
      const wait = WATCH_RETRY_MS * 2 ** (failures - 1);
      if (!ok && wait < WATCH_RENEW_MS) retry = setTimeout(() => void watch(), wait);
    };
    void watch();
    const renew = setInterval(() => void watch(), WATCH_RENEW_MS);
    return () => {
      current = false;
      clearTimeout(retry);
      clearTimeout(limit);
      clearInterval(renew);
      void rpc.current.call("files_unwatch", { id, view: watchKey }).catch(() => {});
    };
  }, [id, visible, hasFiles, shownVersion, restarts]);
  const connected = useRealtimeConnectionState() === "connected";
  const lost = useRef(false); // from a lost connection until the server has answered again
  useEffect(() => {
    if (!connected) lost.current = true;
    if (!connected || !lost.current) return;
    return untilAnswered(load, () => {
      lost.current = false;
      setRestarts((n) => n + 1);
    });
  }, [connected, load]);
  useRealtime(DASHBOARD_SAVED, (payload) => {
    if (dashboardIdFrom(payload) !== id) return;
    void load();
    // An undo can restore the same version without the panel ever showing it as deleted.
    if (typeof payload === "object" && payload !== null && "restored" in payload && payload.restored === true) setRestarts((n) => n + 1);
  });
  useRealtime(DASHBOARD_DATA, (payload) => {
    const stored = typeof payload === "object" && payload !== null && "sources" in payload && Array.isArray(payload.sources) ? payload.sources.filter((s) => typeof s === "string") : [];
    if (dashboardIdFrom(payload) === id) dataStored(stored);
  });
  // A script approved or withdrawn: re-run the queries that read it (once its approval is known, not at the first load).
  const ready = !hasScripts || view !== null || scriptsError !== null;
  const waitingKey = ready ? sources.flatMap((s) => (s.waiting ? [s.name] : [])).join("\0") : null;
  const lastWaiting = useRef<string | null>(null);
  useEffect(() => {
    if (waitingKey === null) return;
    const before = lastWaiting.current;
    lastWaiting.current = waitingKey;
    if (before === null || before === waitingKey) return;
    const was = new Set(before.split("\0"));
    const now = new Set(waitingKey.split("\0"));
    live.rerun(queries.filter((q) => was.has(q.source) !== now.has(q.source)).map((q) => q.id));
  }, [waitingKey, live, queries]);

  useFonts(dashboard?.theme?.font, dashboard?.theme?.display?.font, ...partFonts(styles)); // a bundled typeface loads the first time a dashboard names it
  useDashboardCss(id, dashboard?.theme?.css); // scoped to the content element below, never the header or bb's controls
  const preview = usePartsCss(viewKey, styles);

  if (dashboard === null) return <p className="p-3 text-sm" role="alert">There is no dashboard with the id {id}. It may have been deleted, or the card points to one that was never saved.</p>;
  if (dashboard === undefined) {
    return error ? <p className="p-3 text-sm text-destructive" role="alert">Could not load the dashboard: {error}</p> : <Skeleton />;
  }

  const newest = versions[0]?.version ?? dashboard.version;
  const before = versions.find((v) => v.version < dashboard.version)?.version; // the kept version before the shown one
  const shown = dashboard.version === (pinned?.version ?? newest); // false for a moment after switching
  const theme = dashboard.theme;
  const wears = worn(theme, colours, bb);
  const mode = refreshMode(sources);
  // What the header's Refresh reads: every source but the agent's, whose refresh is a turn and has its own button.
  const free = queries.filter((q) => sources.some((x) => x.name === q.source && x.kind !== "agent" && !x.waiting)).map((q) => q.id);
  // A script source that cannot run yet has its own line (ScriptNotices) instead.
  const noticed = (name: string) => view !== null && (view.blocked !== null || view.sources.some((x) => x.name === name && (!x.approved || x.secrets.some((secret) => !secret.set))));
  const failing = sources.flatMap((s) => (live.states[s.name]?.error && !s.waiting && !noticed(s.name) ? [{ name: s.name, ...live.states[s.name]! }] : []));

  const approve = async (source: ScriptsView["sources"][number]) => { // the dialog's copy: its hash is what the user read
    const result = await rpc.current.call("script_approve", { id, source: source.name, hash: source.hash }).catch(failed);
    if (!result.ok) return result.error;
    setDialog(null);
    toast(`Approved "${source.name}": it runs from now on.`);
    await loadScripts();
    return null;
  };
  const withdraw = async (source: string) => {
    const result = await rpc.current.call("script_withdraw", { id, source }).catch(failed);
    setDialog(null);
    if (result.ok) toast(`Approval of "${source}" withdrawn: it no longer runs.`);
    else setNotice({ text: result.error, bad: true });
    await loadScripts();
  };
  /** Saves the pinned old version as a new latest one, then shows the latest. */
  const restore = async (version: number) => {
    const result = await rpc.current.call("restore", { id, version }).catch(failed);
    if (!result.ok) return setNotice({ text: result.error, bad: true });
    setPinned(null);
    toast(`Version ${version} restored as version ${result.version}.`);
  };
  const setHand = (next: Hand | null) => {
    if (next === null) unsaved.delete(id);
    else unsaved.set(id, next);
    setKept(next);
    setHandError(null);
  };
  const changeByHand = (next: string, parts?: PartStyles, tag?: string) => {
    if (saving) return;
    const steps = hand?.steps ?? [];
    const step = { program: next, parts: parts ?? settle(styles, { program: program!, root }, { program: next, root: parsed(next).root }) ?? NO_PARTS, tag };
    setHand({ base: hand?.base ?? dashboard.version, steps: [...(tag !== undefined && steps.at(-1)?.tag === tag ? steps.slice(0, -1) : steps), step] });
  };
  const undoByHand = () => {
    if (!saving && hand !== null) setHand(hand.steps.length > 1 ? { ...hand, steps: hand.steps.slice(0, -1) } : null);
  };
  /** Saves them as one version; resolves to the latest version, or to why it could not. */
  const saveByHand = async (): Promise<number | string> => {
    if (hand === null) return dashboard.version;
    setSaving(true);
    const result = await rpc.current.call("save_by_hand", { id, base: dashboard.version, program: program!, parts: styles }).catch(failed);
    setSaving(false);
    if (!result.ok) {
      setHandError(result.error);
      return result.error;
    }
    setHand(null);
    setDashboard({ ...dashboard, program: program!, theme: withParts(dashboard.theme, styles), version: result.version });
    setVersions((all) => (all.some((v) => v.version === result.version) ? all : [{ version: result.version, createdAt: Date.now(), byHand: true }, ...all]));
    void load();
    return result.version;
  };
  const saveSecret = async (name: string, value: string | null) => {
    const result = await rpc.current.call("script_secret", { id, name, value }).catch(failed);
    setNotice(result.ok ? null : { text: result.error, bad: true });
    await loadScripts();
    const using = new Set(view?.sources.filter((x) => x.secrets.some((secret) => secret.name === name)).map((x) => x.name));
    live.rerun(queries.filter((q) => using.has(q.source)).map((q) => q.id));
  };
  const review = (name: string) => {
    const script = view?.sources.find((x) => x.name === name);
    if (script) setDialog({ mode: "approve", script });
  };
  const read = (source: string) => {
    const approved = view?.approved.find((x) => x.source === source);
    if (approved) setDialog({ mode: "read", approved, why: view?.sources.find((x) => x.name === source && x.approved)?.why });
  };

  // An old version is read-only: its filter choices are not remembered.
  const remember = (state: Values) => {
    if (pinned !== null) return;
    try {
      // Only values the user moved away from the program's default, so a new default still applies.
      const changed = Object.fromEntries(Object.entries(state).filter(([name, value]) => name.startsWith("$") && JSON.stringify(value) !== JSON.stringify(declared[name])));
      remembered.current = changed;
      const json = JSON.stringify(changed);
      if (json.length <= REMEMBER_CAP) localStorage.setItem(storageKey, json);
    } catch {
      // storage full or blocked: the values last until the view closes
    }
  };

  /**
   * The one way a message leaves the view, from the latest version only: to the dashboard's thread or its
   * helper chat (ui/helper.ts). Shows where it went, or why not; resolves null when sent, else why not.
   */
  const toAgentChat = async (text: string, purpose: AgentPurpose, what: "message" | "change"): Promise<string | null> => {
    const why = await (async () => {
      if (pinned !== null) return "Old versions are read-only. Go back to the latest version to ask the agent.";
      if (threadId === null) return "Not sent: the thread this dashboard was made in no longer exists. Ask in any thread and name the dashboard.";
      try {
        toast(deliveredNotice(await deliver(sdk.threads, { pluginId, id: dashboard.id, title: dashboard.title, thread: threadId, text, purpose }), what), { duration: 6000 });
        return null;
      } catch (cause) {
        return `Not sent: ${cause instanceof Error ? cause.message : String(cause)}`;
      }
    })();
    if (why !== null && what === "message") setNotice({ text: why, bad: true }); // Edit mode shows its own refusal
    return why;
  };
  const toThread = (text: string) => toAgentChat(`About dashboard "${dashboard.title}" (${dashboard.id}): ${text}`, "ask", "message");
  toAgentNow.current = (text, purpose) => toAgentChat(`About dashboard "${dashboard.title}" (${dashboard.id}): ${text}`, purpose, "message");

  // Only two kinds of action do anything; every other kind is ignored.
  const onAction = (event: ActionEvent) => {
    if (event.type === BuiltinActionType.OpenUrl) {
      if (isWebUrl(event.params.url)) navigate.openUrl(event.params.url as string);
      else toast.error("Only http and https links open from a dashboard.");
      return;
    }
    if (event.type !== BuiltinActionType.ContinueConversation) return;
    const text = typeof event.humanFriendlyMessage === "string" ? event.humanFriendlyMessage.trim() : "";
    if (text === "") return;
    void toThread(text);
  };

  /** The shown version as it looks now, saved as a static web page through bb's own download. */
  const exportPage = async () => {
    const box = content.current?.parentElement?.parentElement; // the theme's box: it holds the dashboard's colour variables
    if (!box) return;
    const html = snapshotHtml(box, dashboard.title, `Version ${dashboard.version}${hand ? ", with changes not saved yet," : ""} as it looked on ${when(Date.now())}. A static copy: filters, refresh and links to the agent do not work here.`);
    const outcome = await experimental_saveFile({ fileName: fileName(dashboard.title, dashboard.version), blob: new Blob([html], { type: "text/html" }) }).catch(() => "failed");
    if (outcome === "started") setNotice({ text: "Saved a static copy of this version as a web page. For a PDF, open it in a browser and print it." }); // on failure bb shows its own message
  };

  const edit = (on: boolean) => {
    setEditing(on);
    if (on) setNotice(null);
  };
  // Escape leaves Edit mode once nothing of ours inside the view is open (the change popover and Colours stop it first).
  const onKeyDown = (e: KeyboardEvent) => {
    if (!editing || e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault(); // bb's own Escape (back to the app) is for when nothing of ours is open
    e.stopPropagation();
    edit(false);
    editButton.current?.focus();
  };

  return (
    // The dashboard's tokens hold for the whole view, so a look of its own can colour the header too.
    <ThemeProvider {...wears.provider}>
    <div
      ref={viewRoot}
      {...wears.box}
      onKeyDown={onKeyDown}
    >
      <header className="flex flex-wrap items-center gap-2 pb-2">
        {/* As wide as the line under the title, so the controls go under it before they run over it; a long title is cut. */}
        <div className="min-w-40 max-w-full flex-[1_0_auto]">
          <h2 className="w-0 min-w-full truncate text-[15px] font-semibold leading-6 text-foreground" data-tip={dashboard.title}>{dashboard.title}</h2>
          {mode && (
            <LiveContext.Provider value={liveValue}>
              <SourcesControl>
                <span>{mode}</span>
                <UpdatedAt />
              </SourcesControl>
            </LiveContext.Provider>
          )}
        </div>
        {/* The controls stay together: to the right of the title, or as one row under it when the panel is narrow. */}
        <div role="group" aria-label="View controls" className="flex flex-wrap items-center gap-0.5">
          {view && view.approved.length > 0 && (
            <ScriptBadge approved={view.approved} onRead={read} onWithdraw={(source) => void withdraw(source)} saveSecret={saveSecret} />
          )}
          <button
            ref={editButton}
            type="button"
            className="bbd-ui-btn bbd-ui-lined"
            aria-pressed={editing}
            disabled={pinned !== null}
            {...tip(pinned !== null ? "Old versions are read-only: go back to the latest to request a change" : "Pick a part of the dashboard to change it yourself, or to say what should change")}
            onClick={() => edit(!editing)}
          >
            <Pencil aria-hidden="true" />
            {drafts.length > 0 && !editing ? `Edit (${drafts.length} to send)` : "Edit"}
          </button>
          <span className="bbd-ui-divider" aria-hidden="true" />
          {free.length > 0 && (
            <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label="Refresh this dashboard" {...tip("Read its data again now. It costs no model call.")} onClick={() => live.rerun(free)}>
              <RefreshCw aria-hidden="true" />
            </button>
          )}
          {sources.some((s) => UNATTENDED.includes(s.kind)) && <WatchControl id={id} />}
          <ColourControl choices={colours} onChange={chooseColours} />
          <button
            type="button"
            className="bbd-ui-btn bbd-ui-square"
            aria-label="What changed"
            aria-pressed={comparing}
            disabled={before === undefined}
            {...tip(before === undefined ? "What changed: this is the oldest kept version" : `What version ${dashboard.version} changed from version ${before}`)}
            onClick={() => setComparing(!comparing)}
          >
            <GitCompareArrows aria-hidden="true" />
          </button>
          <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label="Export" disabled={editing} {...tip("Export: save this version as it looks now as a static web page")} onClick={() => void exportPage()}>
            <Download aria-hidden="true" />
          </button>
          {onFullPage && (
            <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label="Full page" {...tip("Open this dashboard full width in bb's main area")} onClick={onFullPage}>
              <Maximize2 aria-hidden="true" />
            </button>
          )}
          <Picker
            aria-label="Version"
            data-tip="Version"
            className="ml-1 max-w-72"
            value={pinned ? String(pinned.version) : "latest"}
            onChange={(e) => {
              const version = Number(e.target.value);
              setPinned(e.target.value === "latest" || version >= newest ? null : { version, latest: newest });
              setEditing(false);
            }}
          >
            <option value="latest">
              Latest: version {newest}
              {versions[0]?.byHand && ", by hand"}
            </option>
            {versions.slice(1).map((v) => (
              <option key={v.version} value={v.version}>
                Version {v.version}, {when(v.createdAt)}
                {v.byHand && ", by hand"}
              </option>
            ))}
          </Picker>
        </div>
      </header>
      {pinned && (
        <div role="status" className="bbd-ui-note">
          <History aria-hidden="true" />
          <span>
            Version {pinned.version} of {newest}, read-only.
            {newest > pinned.latest && ` Version ${newest} was saved while you were viewing this one.`}
          </span>
          <button type="button" className="bbd-ui-btn" onClick={() => setPinned(null)}>
            Back to latest
          </button>
          <button type="button" className="bbd-ui-btn bbd-ui-lined" onClick={() => void restore(pinned.version)}>
            <RotateCcw aria-hidden="true" />
            Restore this version
          </button>
        </div>
      )}
      {comparing && before !== undefined && <VersionChanges key={`${before}-${dashboard.version}`} read={readVersion} before={before} shown={dashboard} />}
      {error && <Note bad>Could not refresh: {error}</Note>}
      {notice && <Note bad={notice.bad}>{notice.text}</Note>}
      {/* Always there, so screen readers announce the change when Edit mode starts. */}
      <p className={editing ? "bbd-ui-note" : "sr-only"}>
        {editing && <Pencil aria-hidden="true" />}
        <span aria-live="polite">{editing ? "Edit mode: click a part of the dashboard, or Tab to it and press Enter, then change it or say what should change. Escape leaves." : ""}</span>
      </p>
      {scriptsError && <Note bad>Could not load the scripts' approval, so none runs: {scriptsError}</Note>}
      {view && <ScriptNotices view={view} onReview={review} saveSecret={saveSecret} />}
      {dialog?.mode === "approve" && (
        <ScriptDialog
          mode="approve"
          dashboardTitle={dashboard.title}
          folder={view?.folder ?? null}
          queries={queries}
          script={{ ...dialog.script, secrets: dialog.script.secrets.map((x) => x.name) }}
          onApprove={() => approve(dialog.script)}
          onDecline={() => setDialog(null)}
        />
      )}
      {dialog?.mode === "read" && (
        <ScriptDialog
          mode="read"
          dashboardTitle={dashboard.title}
          folder={view?.folder ?? null}
          queries={queries}
          script={{ name: dialog.approved.source, runner: dialog.approved.runner, code: dialog.approved.code, why: dialog.why, secrets: dialog.approved.secrets.map((x) => x.name), approvedAt: dialog.approved.approvedAt }}
          onWithdraw={() => void withdraw(dialog.approved.source)}
          onClose={() => setDialog(null)}
        />
      )}
      {failing.map((f) => (
        <Note key={f.name} bad>
          Source {f.name} did not load: {f.error}
          {f.fetchedAt !== null && ` What shows is its last answer. ${updatedAgo(f.fetchedAt, Date.now())}.`}
        </Note>
      ))}
      {shown && ready ? (
        // The tree never changes shape: a colour change re-renders the Renderer with the same key and
        // the same toolProvider, so nothing restarts and no data is fetched again.
          <div className="relative" data-bbd-view="" data-bbd-look={wears.look}>
            {/* Edit mode toggles attributes here and adds the layer beside it: the Renderer is not remounted. */}
            <div
              ref={content}
              {...filterByClick}
              inert={editing}
              data-editing={editing ? "" : undefined}
              data-bbd-css={theme?.css ? id : undefined} // the scope of the dashboard's own CSS (ui/css.ts)
              data-bbd-parts={viewKey} // and of its parts' sizes and text styles
              style={theme?.css ? { contain: "paint", isolation: "isolate" } : undefined} // nothing in it paints outside it
            >
              <PartsContext.Provider value={parts}>
               <NamesContext.Provider value={partNames(styles)}>
                <LiveContext.Provider value={liveValue}>
                 <AnswersContext.Provider value={answers}>
                  <Renderer
                    key={pinned ? `version-${pinned.version}` : "latest"} // a new version keeps the live state; switching starts fresh
                    response={program!}
                    library={editable} // the same library, its renderers wrapped to report their parts (ui/edit.tsx)
                    initialState={fit(remembered.current, declared)}
                    onStateUpdate={remember}
                    onAction={onAction}
                    toolProvider={toolProvider} // never null: that would start the queries over without their data
                  />
                 </AnswersContext.Provider>
                </LiveContext.Provider>
               </NamesContext.Provider>
              </PartsContext.Provider>
            </div>
            {editing && (
              <EditLayer
                parts={parts}
                content={content}
                dashboard={{ ...dashboard, program: program!, byHand: hand !== null || versions[0]?.byHand === true }}
                styles={styles}
                preview={preview}
                change={changeByHand}
                undo={undoByHand}
                save={saveByHand}
                drafts={drafts}
                setDrafts={setDrafts}
                send={(text) => toAgentChat(text, "ask", "change")}
                onSent={() => {
                  edit(false);
                  editButton.current?.focus();
                }}
              />
            )}
          </div>
      ) : (
        <Skeleton />
      )}
      {hand && <HandBar count={hand.steps.length} newer={!saving && hand.base !== dashboard.version ? dashboard.version : null} saving={saving} error={handError} onUndo={undoByHand} onDiscard={() => setHand(null)} onSave={() => void saveByHand()} />}
      <Tips />
    </div>
    </ThemeProvider>
  );
}

/** Changes made by hand and not saved yet: it stays at the bottom of what shows, in and out of Edit mode. */
function HandBar({ count, newer, saving, error, onUndo, onDiscard, onSave }: { count: number; newer: number | null; saving: boolean; error: string | null; onUndo: () => void; onDiscard: () => void; onSave: () => void }) {
  const [sure, setSure] = useState(false); // Discard asks once more: it cannot be undone
  const changes = count === 1 ? "1 change" : `${count} changes`;
  return (
    <div role="region" aria-label="Changes by hand" data-bbd-hand="" className="bbd-ui-bar sticky bottom-2 mx-auto mt-3" style={{ zIndex: 36 }}>
      <span role="status" className="mr-2 min-w-0">
        {changes} by hand, not saved yet.
        {newer !== null && ` Version ${newer} was saved meanwhile: saving yours puts it on top, and that one stays in the version list.`}
      </span>
      <button type="button" className="bbd-ui-btn" disabled={saving} data-tip="Take the last change back" onClick={onUndo}>
        <Undo2 aria-hidden="true" />
        Undo
      </button>
      <button type="button" className="bbd-ui-btn bbd-ui-danger" data-sure={sure ? "" : undefined} disabled={saving} onBlur={() => setSure(false)} onClick={() => (sure ? onDiscard() : setSure(true))}>
        <Trash2 aria-hidden="true" />
        {sure ? `Discard ${changes}?` : "Discard"}
      </button>
      <button type="button" className="bbd-ui-btn bbd-ui-main" disabled={saving} onClick={onSave}>
        <Check aria-hidden="true" />
        {saving ? "Saving…" : "Save"}
      </button>
      {error && (
        <p role="alert" className="w-full pb-1 text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** What `shown` changed from the kept version `before`: its program's changed lines (one statement per line), and whether the theme and sources changed. */
function VersionChanges({ read, before, shown }: { read: (version: number) => Promise<{ dashboard: Dashboard | null }>; before: number; shown: Dashboard }) {
  const [old, setOld] = useState<Dashboard | null | string | undefined>(undefined); // a string: why it could not be read
  useEffect(() => {
    read(before).then(
      (r) => setOld(r.dashboard ?? `Version ${before} is no longer kept.`),
      (cause: unknown) => setOld(failed(cause).error),
    );
  }, [read, before]);
  const box = "bbd-ui-pop mb-2 space-y-1.5 px-3.5 py-3"; // over a dashboard's look, in bb's own colours
  if (old === undefined) return <p className={box}>Comparing with version {before}…</p>;
  if (typeof old === "string" || old === null) return <p className={box} role="status">Could not compare: {old}</p>;
  const words = changesBetween(old.program, shown.program);
  const lines = lineDiff(old.program, shown.program).flatMap((l, i) => (l.kind === " " ? [] : [{ ...l, key: i }]));
  const names = (d: Dashboard) => d.sources.map((s) => s.name);
  const added = names(shown).filter((n) => !names(old).includes(n));
  const removed = names(old).filter((n) => !names(shown).includes(n));
  const theme = !same(withParts(old.theme, undefined), withParts(shown.theme, undefined));
  const styled = !same(old.theme?.parts ?? {}, shown.theme?.parts ?? {});
  return (
    <section aria-label={`What version ${shown.version} changed`} className={box}>
      <p className="font-semibold">
        Version {shown.version} against version {before}
      </p>
      {lines.length === 0 && !theme && !styled && added.length === 0 && removed.length === 0 && <p className="text-muted-foreground">No change to the program, theme or sources.</p>}
      {(["added", "removed", "changed"] as const).map(
        (kind) =>
          words[kind].length > 0 && (
            <p key={kind}>
              <span className="font-medium">{kind === "added" ? "Added" : kind === "removed" ? "Taken out" : "Changed"}:</span> {words[kind].slice(0, 12).join(", ")}
              {words[kind].length > 12 && ` and ${words[kind].length - 12} more`}
            </p>
          ),
      )}
      {theme && <p>The theme changed.</p>}
      {styled && <p>Sizes or text styles of its parts changed.</p>}
      {added.length > 0 && <p>New sources: <span className="font-mono">{added.join(", ")}</span></p>}
      {removed.length > 0 && <p>Sources taken out: <span className="font-mono">{removed.join(", ")}</span></p>}
      {lines.length > 0 && (
        <details className="group">
        <summary className="bbd-ui-btn -ml-2 list-none">
          <ChevronRight aria-hidden="true" className="group-open:rotate-90" />
          The program's changed lines
        </summary>
        <pre aria-label="Changed statements" className="bbd-ui-panel mt-1 max-h-64 overflow-auto p-2 font-mono text-xs">
          {lines.map((l) => (
            <div key={l.key} className={l.kind === "+" ? "text-[var(--success)]" : "text-[var(--destructive-text)]"}>
              {l.kind === "+" ? "+ " : "- "}
              {l.text}
            </div>
          ))}
        </pre>
        </details>
      )}
    </section>
  );
}
