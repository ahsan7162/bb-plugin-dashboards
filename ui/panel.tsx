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
import { Download, GitCompareArrows, Maximize2, Pencil, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import {
  experimental_saveFile,
  experimental_useCodeTheme,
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
import { BuiltinActionType, Renderer, createStreamingParser, type ActionEvent } from "@openuidev/react-lang";
import { ThemeProvider, type ThemeProviderProps } from "../vendor/dashboard-library.mjs";
import { DASHBOARD_DATA, DASHBOARD_SAVED, DENSITY, DISPLAY_TRACKING, DISPLAY_WIDTHS, FONTS, PRESETS, SKIN, UNATTENDED, dashboardIdFrom } from "../shared";
import type { Dashboard, ScriptsView, rpcContract } from "../server";
import type { RunInput } from "../server/run";
import { AnswersContext, waitingQueries } from "./answers";
import { CONTROL, ICON_CONTROL, ColourControl, bbSeries, coloursKey, loadChoices, resolveColour, saveChoices, viewerTokens, type Choices } from "./colours";
import { EditLayer, PartsContext, createParts, editable, type Draft } from "./edit";
import { chartFilter } from "./chartfilter";
import { UpdatedAt, updatedAgo } from "./components/live";
import { fileName, snapshotHtml } from "./export";
import { useDashboardCss } from "./css";
import { useFonts } from "./fonts";
import { library } from "./library";
import { CANNOT_RUN, LiveContext, WAITING, useLiveData, type AgentPurpose, type Live, type QueryInfo, type SourceInfo } from "./live";
import { deliver, deliveredNotice, helperKey } from "./helper";
import { SourcesControl, readBy } from "./origin";
import { DASHBOARDS_PAGE } from "./places";
import { changesBetween } from "./changes";
import { Skeleton } from "./skeleton";
import { WatchControl } from "./watch";
import { ScriptBadge, ScriptDialog, ScriptNotices, lineDiff } from "./scripts";

const PARTS = new Set(Object.keys(library.components));

/** How often an open view renews its file watch: well inside the host's 10-minute lease. */
const WATCH_RENEW_MS = 4 * 60_000;

// The library's tokens pointed at bb's own CSS variables, so a dashboard follows bb's palette in both
// modes. bb has no chart palette (no --chart-* variables): series 1 to 4 take bb's main colour and the
// three other hues bb themes, leaving out its good/bad colours; when bb's main colour is a grey (its
// stock theme), its blue accent leads instead (bbSeries, ui/colours.tsx). 5 to 8, the sequential and
// diverging ramps keep the library's. The library has no font token; the view sets the font on its wrapper.
const BB_THEME: NonNullable<ThemeProviderProps["lightTheme"]> = {
  page: "var(--background)",
  surface: "var(--card)",
  surfaceSubtle: "var(--muted)",
  border: "var(--border)",
  borderStrong: "var(--input)",
  grid: "var(--border)",
  ink: "var(--foreground)",
  inkSecondary: "var(--muted-foreground)",
  inkMuted: "var(--subtle-foreground)",
  accent: "var(--primary)",
  accentInk: "var(--primary-foreground)",
  good: "var(--success)",
  bad: "var(--destructive-text)",
  warning: "var(--warning-text)",
  radius: "var(--radius)",
};

type Values = Record<string, unknown>;
type Version = { version: number; createdAt: number; byHand?: true };
/** Changes made by hand and not saved yet, each as the whole program it gave, and the version they began from. */
type Hand = { base: number; programs: string[] };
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
  const [notice, setNotice] = useState<string | null>(null);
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

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const result = await rpc.current.call("read", pinnedVersion === undefined ? { id } : { id, version: pinnedVersion });
      if (request !== latest.current) return;
      if (result.dashboard === null && pinnedVersion !== undefined && result.versions.length > 0) {
        // The pinned version was deleted by a save (only the newest are kept): show the latest instead.
        setPinned(null);
        setNotice(`Version ${pinnedVersion} is no longer kept, so the latest version is shown.`);
        return;
      }
      setDashboard(result.dashboard);
      setVersions(result.versions);
      setError(null);
    } catch (cause) {
      if (request === latest.current) setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [id, pinnedVersion]);

  useEffect(() => void load(), [load]);
  // A new version moves a view on the latest forward; a pinned view only learns the newer number.
  useRealtime(DASHBOARD_SAVED, (payload) => {
    if (dashboardIdFrom(payload) === id) void load();
  });
  const connection = useRealtimeConnectionState();
  const lastConnection = useRef(connection);
  useEffect(() => {
    if (connection === "connected" && lastConnection.current !== "connected") void load();
    lastConnection.current = connection;
  }, [connection, load]);
  const { mode: colorMode, name: paletteName } = experimental_useCodeTheme(); // bb's current light or dark mode and palette
  // bb's chart series, decided from bb's resolved main colour. Checked again when bb's mode or palette changes
  // (and a frame later, should bb apply its variables after telling us); only tokens change, nothing remounts.
  const viewRoot = useRef<HTMLDivElement>(null);
  const [series, setSeries] = useState(() => bbSeries(null, true));
  const loaded = dashboard !== null && dashboard !== undefined;
  useLayoutEffect(() => {
    const check = () => {
      const at = viewRoot.current ?? document.documentElement;
      const next = bbSeries(resolveColour(at, "--primary"), getComputedStyle(at).getPropertyValue("--timeline-accent").trim() !== "");
      setSeries((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
    };
    check();
    const frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [colorMode, paletteName, loaded]);

  // On the latest version, what was changed by hand and is not in it yet.
  const hand = pinned === null && kept !== null && kept.programs.at(-1) !== dashboard?.program ? kept : null;
  const program = hand?.programs.at(-1) ?? dashboard?.program ?? null;
  // The streaming parser, not createParser: that one carries lang-core's opt-in usage report.
  const { declared, queries, root } = useMemo<{ declared: Values; queries: QueryInfo[]; root: unknown }>(() => {
    if (program === null) return { declared: {}, queries: [], root: null };
    const parsed = createStreamingParser(library.toJSONSchema(), library.root).set(program, true);
    const queries = parsed.queryStatements.flatMap((q) => (q.toolAST?.k === "Str" ? [{ id: q.statementId, source: q.toolAST.v, refresh: q.refreshAST?.k === "Num" ? q.refreshAST.v : null }] : []));
    return { declared: parsed.stateDeclarations, queries, root: parsed.root };
  }, [program]);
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
  // While shown, the server watches the shown version's files for this view and pings it on a change
  // (DASHBOARD_DATA, below). Renewed well inside the host's lease; stopped when hidden or closed.
  const hasFiles = (dashboard?.sources ?? []).some((s) => s.kind === "file");
  const [viewKey] = useState(() => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("")); // randomUUID needs a secure context
  useEffect(() => {
    if (!visible || !hasFiles || shownVersion === undefined) return;
    const watch = () => void rpc.current.call("files_watch", { id, version: shownVersion, view: viewKey }).catch(() => {}); // the timer still refreshes
    watch();
    const renew = setInterval(watch, WATCH_RENEW_MS);
    return () => {
      clearInterval(renew);
      void rpc.current.call("files_unwatch", { id, view: viewKey }).catch(() => {});
    };
  }, [id, visible, hasFiles, shownVersion, viewKey]);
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

  useFonts(dashboard?.theme?.font, dashboard?.theme?.display?.font); // a bundled typeface loads the first time a dashboard names it
  useDashboardCss(id, dashboard?.theme?.css); // scoped to the content element below, never the header or bb's controls

  if (dashboard === null) return <p className="p-3 text-sm" role="alert">There is no dashboard with the id {id}. It may have been deleted, or the card points to one that was never saved.</p>;
  if (dashboard === undefined) {
    return error ? <p className="p-3 text-sm text-destructive" role="alert">Could not load the dashboard: {error}</p> : <Skeleton />;
  }

  const newest = versions[0]?.version ?? dashboard.version;
  const before = versions.find((v) => v.version < dashboard.version)?.version; // the kept version before the shown one
  const shown = dashboard.version === (pinned?.version ?? newest); // false for a moment after switching
  const theme = dashboard.theme;
  const preset = theme?.preset ? PRESETS[theme.preset] : undefined; // under the theme's own tokens, font and look
  const font = theme?.font ?? preset?.font;
  const look = colours.look ?? theme?.mode ?? colorMode; // the viewer's choice, then the dashboard's own mode, then bb's
  // A look of its own (a preset, a fixed mode, its own page colour, or the viewer's look): its page fills the view, header included.
  const own = Boolean(colours.look || preset || theme?.mode || theme?.light?.page || theme?.dark?.page);
  const density = theme?.density ? DENSITY[theme.density] : {};
  const display = theme?.display;
  // One attribute per display property (styles.css), so a property the theme leaves out keeps each title's own.
  const displayAttributes = display && {
    "data-bbd-df": display.font ? "" : undefined,
    "data-bbd-dw": display.weight ? "" : undefined,
    "data-bbd-ds": display.width ? "" : undefined,
    "data-bbd-dc": display.case === "upper" ? "" : undefined,
    "data-bbd-dt": display.tracking ? "" : undefined,
  };
  const displayStyle = display && {
    "--bbd-df": display.font ? FONTS[display.font] : undefined,
    "--bbd-dw": display.weight,
    "--bbd-ds": display.width ? DISPLAY_WIDTHS[display.width] : undefined,
    "--bbd-dt": display.tracking ? DISPLAY_TRACKING[display.tracking] : undefined,
  };
  // bb's variables hold bb's own mode, here and in the library's popovers (portals, outside this tree):
  // a look against bb's mode takes the library's colours for that mode instead, and bb's radius.
  const base = look === colorMode ? { ...BB_THEME, ...series } : { radius: BB_THEME.radius };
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
    setNotice(`Approved "${source.name}": it runs from now on.`);
    await loadScripts();
    return null;
  };
  const withdraw = async (source: string) => {
    const result = await rpc.current.call("script_withdraw", { id, source }).catch(failed);
    setDialog(null);
    setNotice(result.ok ? `Approval of "${source}" withdrawn: it no longer runs.` : result.error);
    await loadScripts();
  };
  /** Saves the pinned old version as a new latest one, then shows the latest. */
  const restore = async (version: number) => {
    const result = await rpc.current.call("restore", { id, version }).catch(failed);
    if (!result.ok) return setNotice(result.error);
    setPinned(null);
    setNotice(`Version ${version} restored as version ${result.version}.`);
  };
  const setHand = (next: Hand | null) => {
    if (next === null) unsaved.delete(id);
    else unsaved.set(id, next);
    setKept(next);
    setHandError(null);
  };
  const changeByHand = (next: string) => {
    if (!saving) setHand({ base: hand?.base ?? dashboard.version, programs: [...(hand?.programs ?? []), next] });
  };
  const undoByHand = () => {
    if (!saving && hand !== null) setHand(hand.programs.length > 1 ? { ...hand, programs: hand.programs.slice(0, -1) } : null);
  };
  /** Saves them as one version; resolves to the latest version, or to why it could not. */
  const saveByHand = async (): Promise<number | string> => {
    if (hand === null) return dashboard.version;
    setSaving(true);
    const result = await rpc.current.call("save_by_hand", { id, base: dashboard.version, program: program! }).catch(failed);
    setSaving(false);
    if (!result.ok) {
      setHandError(result.error);
      return result.error;
    }
    setHand(null);
    setDashboard({ ...dashboard, program: program!, version: result.version });
    setVersions((all) => (all.some((v) => v.version === result.version) ? all : [{ version: result.version, createdAt: Date.now(), byHand: true }, ...all]));
    void load();
    return result.version;
  };
  const saveSecret = async (name: string, value: string | null) => {
    const result = await rpc.current.call("script_secret", { id, name, value }).catch(failed);
    setNotice(result.ok ? null : result.error);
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
        setNotice(deliveredNotice(await deliver(sdk.threads, { pluginId, id: dashboard.id, title: dashboard.title, thread: threadId, text, purpose }), what));
        return null;
      } catch (cause) {
        return `Not sent: ${cause instanceof Error ? cause.message : String(cause)}`;
      }
    })();
    if (why !== null && what === "message") setNotice(why); // Edit mode shows its own refusal
    return why;
  };
  const toThread = (text: string) => toAgentChat(`About dashboard "${dashboard.title}" (${dashboard.id}): ${text}`, "ask", "message");
  toAgentNow.current = (text, purpose) => toAgentChat(`About dashboard "${dashboard.title}" (${dashboard.id}): ${text}`, purpose, "message");

  // Only two kinds of action do anything; every other kind is ignored.
  const onAction = (event: ActionEvent) => {
    if (event.type === BuiltinActionType.OpenUrl) {
      if (isWebUrl(event.params.url)) navigate.openUrl(event.params.url as string);
      else setNotice("Only http and https links open from a dashboard.");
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
    if (outcome === "started") setNotice("Saved a static copy of this version as a web page. For a PDF, open it in a browser and print it."); // on failure bb shows its own message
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
    <ThemeProvider
      mode={look}
      lightTheme={{ ...SKIN.light, ...base, ...preset?.light, ...density, ...theme?.light, ...viewerTokens(colours, "light") }}
      darkTheme={{ ...SKIN.dark, ...base, ...(preset?.dark ?? preset?.light), ...density, ...(theme?.dark ?? theme?.light), ...viewerTokens(colours, "dark") }}
    >
    <div
      ref={viewRoot}
      className={own ? "bbd-own" : undefined}
      style={{ fontFamily: font ? FONTS[font] : "var(--font-sans)", ...displayStyle } as CSSProperties}
      {...displayAttributes}
      onKeyDown={onKeyDown}
    >
      <header className="flex flex-wrap items-center gap-2 pb-2">
        <div className="min-w-40 flex-1">
          <h2 className="truncate text-base font-medium text-foreground" title={dashboard.title}>{dashboard.title}</h2>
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
        <div role="group" aria-label="View controls" className="flex flex-wrap items-center gap-1.5">
          {view && view.approved.length > 0 && (
            <ScriptBadge approved={view.approved} onRead={read} onWithdraw={(source) => void withdraw(source)} saveSecret={saveSecret} />
          )}
          <button
            ref={editButton}
            type="button"
            className={`${CONTROL} gap-1 aria-pressed:bg-accent`} // pressed changes the fill only, never the box
            aria-pressed={editing}
            disabled={pinned !== null}
            title={pinned !== null ? "Old versions are read-only: go back to the latest to request a change" : "Pick a part of the dashboard to change it yourself, or to say what should change"}
            onClick={() => edit(!editing)}
          >
            <Pencil size={12} aria-hidden="true" />
            {drafts.length > 0 && !editing ? `Edit (${drafts.length} to send)` : "Edit"}
          </button>
          {free.length > 0 && (
            <button type="button" className={ICON_CONTROL} aria-label="Refresh this dashboard" title="Read its data again now. It costs no model call." onClick={() => live.rerun(free)}>
              <RefreshCw size={13} aria-hidden="true" />
            </button>
          )}
          {sources.some((s) => UNATTENDED.includes(s.kind)) && <WatchControl id={id} />}
          <ColourControl choices={colours} onChange={chooseColours} />
          <button
            type="button"
            className={`${ICON_CONTROL} aria-pressed:bg-accent`}
            aria-label="What changed"
            aria-pressed={comparing}
            disabled={before === undefined}
            title={before === undefined ? "What changed: this is the oldest kept version" : `What version ${dashboard.version} changed from version ${before}`}
            onClick={() => setComparing(!comparing)}
          >
            <GitCompareArrows size={13} aria-hidden="true" />
          </button>
          <button type="button" className={ICON_CONTROL} aria-label="Export" disabled={editing} title="Export: save this version as it looks now as a static web page" onClick={() => void exportPage()}>
            <Download size={13} aria-hidden="true" />
          </button>
          {onFullPage && (
            <button type="button" className={ICON_CONTROL} aria-label="Full page" title="Open this dashboard full width in bb's main area" onClick={onFullPage}>
              <Maximize2 size={13} aria-hidden="true" />
            </button>
          )}
          <select
            aria-label="Version"
            className={`${CONTROL} bg-background text-foreground`} // its own fill: the native list takes it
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
          </select>
        </div>
      </header>
      {pinned && (
        <div role="status" className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border bg-muted px-2 py-1 text-xs text-foreground">
          <span>
            Version {pinned.version} of {newest}, read-only.
            {newest > pinned.latest && ` Version ${newest} was saved while you were viewing this one.`}
          </span>
          <button type="button" className="rounded-md border border-border px-1.5 hover:bg-accent" onClick={() => setPinned(null)}>
            Back to latest
          </button>
          <button type="button" className="rounded-md border border-border px-1.5 hover:bg-accent" onClick={() => void restore(pinned.version)}>
            Restore this version
          </button>
        </div>
      )}
      {comparing && before !== undefined && <VersionChanges key={`${before}-${dashboard.version}`} read={readVersion} before={before} shown={dashboard} />}
      {error && <p className="pb-2 text-xs text-destructive" role="status">Could not refresh: {error}</p>}
      {notice && <p className="pb-2 text-xs text-muted-foreground" role="status">{notice}</p>}
      {/* Always there, so screen readers announce the change when Edit mode starts. */}
      <p className={editing ? "pb-2 text-xs text-foreground" : "sr-only"} aria-live="polite">
        {editing ? "Edit mode: click a part of the dashboard, or Tab to it and press Enter, then change it or say what should change. Escape leaves." : ""}
      </p>
      {scriptsError && (
        <p className="pb-2 text-xs text-destructive" role="status">
          Could not load the scripts' approval, so none runs: {scriptsError}
        </p>
      )}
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
        <p key={f.name} className="pb-2 text-xs text-destructive" role="status">
          Source {f.name} did not load: {f.error}
          {f.fetchedAt !== null && ` What shows is its last answer. ${updatedAgo(f.fetchedAt, Date.now())}.`}
        </p>
      ))}
      {shown && ready ? (
        // The tree never changes shape: a colour change re-renders the Renderer with the same key and
        // the same toolProvider, so nothing restarts and no data is fetched again.
          <div className="relative" data-bbd-view="" data-bbd-look={theme?.look ?? preset?.look}>
            {/* Edit mode toggles attributes here and adds the layer beside it: the Renderer is not remounted. */}
            <div
              ref={content}
              {...filterByClick}
              inert={editing}
              data-editing={editing ? "" : undefined}
              data-bbd-css={theme?.css ? id : undefined} // the scope of the dashboard's own CSS (ui/css.ts)
              style={theme?.css ? { contain: "paint", isolation: "isolate" } : undefined} // nothing in it paints outside it
            >
              <PartsContext.Provider value={parts}>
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
              </PartsContext.Provider>
            </div>
            {editing && (
              <EditLayer
                parts={parts}
                content={content}
                dashboard={{ ...dashboard, program: program!, byHand: hand !== null || versions[0]?.byHand === true }}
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
      {hand && <HandBar count={hand.programs.length} newer={!saving && hand.base !== dashboard.version ? dashboard.version : null} saving={saving} error={handError} onUndo={undoByHand} onDiscard={() => setHand(null)} onSave={() => void saveByHand()} />}
    </div>
    </ThemeProvider>
  );
}

/** Changes made by hand and not saved yet: it stays at the bottom of what shows, in and out of Edit mode. */
function HandBar({ count, newer, saving, error, onUndo, onDiscard, onSave }: { count: number; newer: number | null; saving: boolean; error: string | null; onUndo: () => void; onDiscard: () => void; onSave: () => void }) {
  const [sure, setSure] = useState(false); // Discard asks once more: it cannot be undone
  const button = "rounded-md border border-border px-2 py-0.5 hover:bg-accent disabled:opacity-50";
  const changes = count === 1 ? "1 change" : `${count} changes`;
  return (
    <div role="region" aria-label="Changes by hand" data-bbd-hand="" className="sticky bottom-2 mx-auto mt-3 flex w-fit max-w-[calc(100%-16px)] flex-wrap items-center gap-1.5 rounded-md border border-border bg-background p-2 text-xs text-foreground shadow-lg" style={{ zIndex: 36 }}>
      <span role="status">
        {changes} by hand, not saved yet.
        {newer !== null && ` Version ${newer} was saved meanwhile: saving yours puts it on top, and that one stays in the version list.`}
      </span>
      <button type="button" className={button} disabled={saving} onClick={onUndo}>
        Undo
      </button>
      <button type="button" className={button} disabled={saving} onBlur={() => setSure(false)} onClick={() => (sure ? onDiscard() : setSure(true))}>
        {sure ? `Discard ${changes}?` : "Discard"}
      </button>
      <button type="button" className={`${button} font-medium`} disabled={saving} onClick={onSave}>
        {saving ? "Saving…" : "Save"}
      </button>
      {error && (
        <p role="alert" className="w-full text-destructive">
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
  const box = "mb-2 space-y-1 rounded-md border border-border px-2 py-1 text-xs text-foreground";
  if (old === undefined) return <p className={box}>Comparing with version {before}…</p>;
  if (typeof old === "string" || old === null) return <p className={box} role="status">Could not compare: {old}</p>;
  const words = changesBetween(old.program, shown.program);
  const lines = lineDiff(old.program, shown.program).flatMap((l, i) => (l.kind === " " ? [] : [{ ...l, key: i }]));
  const names = (d: Dashboard) => d.sources.map((s) => s.name);
  const added = names(shown).filter((n) => !names(old).includes(n));
  const removed = names(old).filter((n) => !names(shown).includes(n));
  const theme = JSON.stringify(old.theme) !== JSON.stringify(shown.theme);
  return (
    <section aria-label={`What version ${shown.version} changed`} className={box}>
      <p className="font-medium">
        Version {shown.version} against version {before}
      </p>
      {lines.length === 0 && !theme && added.length === 0 && removed.length === 0 && <p className="text-muted-foreground">No change to the program, theme or sources.</p>}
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
      {added.length > 0 && <p>New sources: <span className="font-mono">{added.join(", ")}</span></p>}
      {removed.length > 0 && <p>Sources taken out: <span className="font-mono">{removed.join(", ")}</span></p>}
      {lines.length > 0 && (
        <details>
        <summary className="cursor-pointer text-muted-foreground">The program's changed lines</summary>
        <pre aria-label="Changed statements" className="mt-1 max-h-64 overflow-auto rounded-md border border-border p-2 font-mono">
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
