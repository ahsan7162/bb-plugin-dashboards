// The Dashboards page: a wall of every dashboard as it looks (ui/mini.tsx), with when it last changed and the
// thread it was made in, to search, sort, rename, copy, keep on top or delete. Selecting one (its id in the page's
// sub-path) shows it with the side-panel tab's own view. The sub-path "looks" shows samples to start from
// (ui/looks.tsx). A deleted one can be restored from the sub-path "deleted" for TRASH_DAYS. The sub-path
// "connections" shows the plugin's connections (ui/connections.tsx).
import { ArrowLeft, Copy, LayoutDashboard, Palette, Pencil, Plug, Plus, RotateCcw, Search, SearchX, Star, Trash2, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  experimental_usePluginId,
  useBbNavigate,
  useRealtime,
  useRealtimeConnectionState,
  useRpc,
  useSdk,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import { ALERTS_CHANGED, DASHBOARD_SAVED, TRASH_DAYS, dashboardIdFrom } from "../shared";
import type { rpcContract } from "../server";
import { ConnectionsSection } from "./connections";
import { updatedAgo } from "./components/live";
import { None, Note, Picker, Tips, nth, tip, useMark } from "./kit";
import { Looks } from "./looks";
import { Miniature, type LastKnown } from "./mini";
import { DashboardView, forgetDashboard, when } from "./panel";
import { DASHBOARDS_PAGE } from "./places";

export const CONNECTIONS = "connections";
export const LOOKS = "looks";
export const DELETED = "deleted";
export const THREADS_PER_CALL = 200;

type Summary = { id: string; title: string; versions: number; createdAt: number; updatedAt: number; threadId: string | null; favourite: boolean };
type Firing = { id: string; label: string; side: "above" | "below"; shown: string };
type Trashed = { id: string; title: string; deletedAt: number };
type Changed = { ok: true } | { ok: false; error: string };

const SORTS = {
  changed: ["Last changed", (a, b) => b.updatedAt - a.updatedAt],
  created: ["Newest", (a, b) => b.createdAt - a.createdAt],
  name: ["Name", (a, b) => a.title.localeCompare(b.title)],
} satisfies Record<string, [string, (a: Summary, b: Summary) => number]>;
type Sort = keyof typeof SORTS;

function IconButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label={label} data-tip={label} aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

export function DashboardsPage({ subPath }: PluginNavPanelProps) {
  const place = subPath.split("/")[0]!;
  const selected = dashboardIdFrom(place); // an id is hex, so it needs no decoding
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client); // the SDK does not promise a stable client; load must not change with it
  rpc.current = client;
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const pluginId = experimental_usePluginId();
  const [dashboards, setDashboards] = useState<Summary[] | undefined>(undefined);
  const [trashed, setTrashed] = useState<Trashed[]>([]);
  const [firing, setFiring] = useState<Firing[]>([]); // numbers past their limit now
  const [threads, setThreads] = useState<Map<string, string>>(new Map()); // origin threads that still exist: id → title
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("changed");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const latest = useRef(0); // only the newest request may set state
  const lastKnown = useCallback<LastKnown>((input) => rpc.current.call("source_last", input), []);
  const scroller = useRef<HTMLDivElement>(null);
  const scrolled = useRef(0); // how far down the wall was, for coming back from a dashboard

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const { dashboards, trashed } = await rpc.current.call("list", null);
      // bb answers at most THREADS_PER_CALL thread ids per call, so they go in pages; a failed page counts as
      // none, and its rows show no thread link.
      const ids = [...new Set(dashboards.flatMap((a) => (a.threadId ? [a.threadId] : [])))];
      const pages = Array.from({ length: Math.ceil(ids.length / THREADS_PER_CALL) }, (_, i) => ids.slice(i * THREADS_PER_CALL, (i + 1) * THREADS_PER_CALL));
      const found = (await Promise.all(pages.map((threadIds) => sdk.threads.list({ threadIds, includeHidden: true }).catch(() => [])))).flat();
      if (request !== latest.current) return;
      setDashboards(dashboards);
      setTrashed(trashed);
      setThreads(new Map(found.map((t) => [t.id, t.title ?? t.titleFallback ?? "Untitled thread"])));
      setError(null);
    } catch (cause) {
      if (request === latest.current) setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [sdk]);

  useEffect(() => void load(), [load]);
  useLayoutEffect(() => {
    if (place === "" && scroller.current) scroller.current.scrollTop = scrolled.current;
  }, [place]);
  const loadFiring = useCallback(() => void rpc.current.call("alerts_firing", null).then((r) => setFiring(r.firing), () => {}), []);
  useEffect(loadFiring, [loadFiring]);
  useRealtime(ALERTS_CHANGED, loadFiring);
  useRealtime(DASHBOARD_SAVED, () => void load());
  const connection = useRealtimeConnectionState();
  const lastConnection = useRef(connection);
  useEffect(() => {
    if (connection === "connected" && lastConnection.current !== "connected") void load();
    lastConnection.current = connection;
  }, [connection, load]);

  /** Runs one change and shows the list again; false, with the reason shown, when it was refused. */
  const change = async (run: () => Promise<Changed | { deleted: boolean }>, what: string) => {
    let why: string | null = null;
    try {
      const result = await run();
      if ("ok" in result && !result.ok) why = result.error;
    } catch (cause) {
      why = cause instanceof Error ? cause.message : String(cause);
    }
    await load();
    if (why !== null) setError(`Could not ${what}: ${why}`);
    return why === null;
  };
  const remove = async ({ id, title }: Summary) => {
    if (await change(() => rpc.current.call("delete", { id }), "delete"))
      toast(`Deleted "${title}". It can be restored for ${TRASH_DAYS} days.`, { duration: 10_000, action: { label: "Undo", onClick: () => void restore(id) } });
  };
  const restore = (id: string) => change(() => rpc.current.call("undelete", { id }), "restore");
  const rename = async () => {
    if (renaming === null) return;
    const { id, title } = renaming;
    setRenaming(null);
    const before = dashboards?.find((a) => a.id === id)?.title;
    if (title.trim() !== "" && title.trim() !== before) await change(() => rpc.current.call("rename", { id, title: title.trim() }), "rename");
  };

  const tabs = useMark<HTMLElement>("[aria-current]");
  const finder = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !finder.current?.checkVisibility?.()) return;
      if ((e.target as Element).closest?.("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")) return;
      e.preventDefault();
      finder.current.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const open = (id?: string) => navigate.toPluginPanel(DASHBOARDS_PAGE.path, { subPath: id ?? "" });
  const start = (initialPrompt: string) => navigate.toCompose({ initialPrompt, focusPrompt: true });
  const liveThread = (threadId: string | null) => (threadId !== null && threads.has(threadId) ? threadId : null);

  if (selected !== null) {
    return (
      <div className="h-full overflow-auto p-4 md:p-5">
        <button type="button" className="bbd-ui-btn -ml-1.5 mb-3" onClick={() => open()}>
          <ArrowLeft aria-hidden="true" />
          All dashboards
        </button>
        <DashboardView key={selected} id={selected} threadId={liveThread(dashboards?.find((a) => a.id === selected)?.threadId ?? null)} visible /* no tab to hide it */ />
      </div>
    );
  }

  const section = (path: string, name: string, Icon: LucideIcon, count?: number) => (
    <button type="button" aria-label={count === undefined ? undefined : `${name} (${count})`} aria-current={place === path ? "page" : undefined} onClick={() => open(path)}>
      <Icon aria-hidden="true" />
      {name}
      {count !== undefined && <span className="bbd-ui-count">{count}</span>}
    </button>
  );
  const frame = (children: ReactNode) => (
    <div ref={scroller} className="h-full overflow-auto p-4 md:p-6" onScroll={(e) => place === "" && (scrolled.current = e.currentTarget.scrollTop)}>
      <div className="mx-auto w-full max-w-6xl space-y-6 text-sm">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Dashboards</h1>
            <p className="text-muted-foreground">Ask an agent for any dashboard, in any style. It stays here.</p>
          </div>
          <button type="button" className="bbd-ui-btn bbd-ui-main bbd-ui-big" onClick={() => start("Build me a dashboard of ")}>
            <Plus aria-hidden="true" />
            New dashboard
          </button>
        </header>
        <nav ref={tabs} aria-label="Plugin sections" className="bbd-ui-tabs">
          <span className="bbd-ui-mark" aria-hidden="true" />
          {section("", "Dashboards", LayoutDashboard, dashboards?.length)}
          {section(LOOKS, "Looks", Palette)}
          {section(CONNECTIONS, "Connections", Plug)}
          {(trashed.length > 0 || place === DELETED) && section(DELETED, "Deleted", Trash2, trashed.length)}
        </nav>
        {children}
      </div>
      <Tips />
    </div>
  );
  const problem = error && <Note bad role="alert">{dashboards ? error : `Could not load the dashboards: ${error}`}</Note>;

  if (place === CONNECTIONS) return frame(<ConnectionsSection />);
  const looks = <Looks chosen={place === LOOKS ? subPath.split("/")[1] : undefined} add={(name) => rpc.current.call("look_add", { name })} open={open} start={start} />;
  if (place === LOOKS) return frame(looks);
  if (place === DELETED) return frame(<>{problem}<Deleted trashed={trashed} onRestore={restore} onRemove={(id) => change(() => rpc.current.call("delete_forever", { id }), "delete").then((done) => done && forgetDashboard(pluginId, id))} /></>);

  const wanted = search.trim().toLowerCase();
  const shown = (dashboards ?? [])
    .filter((a) => wanted === "" || a.title.toLowerCase().includes(wanted) || (a.threadId !== null && threads.get(a.threadId)?.toLowerCase().includes(wanted)))
    .sort((a, b) => Number(b.favourite) - Number(a.favourite) || SORTS[sort][1](a, b));

  return frame(
    <>
      {problem}
      {dashboards === undefined ? (
        !error && (
          <>
            <p role="status" className="sr-only">Loading…</p>
            <div className="bbd-wall" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="bbd-mini bbd-ui-wait" />)}</div>
          </>
        )
      ) : dashboards.length === 0 ? (
        <>
          <None icon={LayoutDashboard} title="No dashboards yet">
            Ask an agent in any thread for a dashboard, for example "Build me a dashboard of this week's orders by channel". It saves the dashboard, shows a card in its reply, and the dashboard appears here.
          </None>
          {looks}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="bbd-ui-find min-w-40 flex-1">
              <Search size={16} aria-hidden="true" />
              <input ref={finder} type="search" className="bbd-ui-field" placeholder="Search dashboards" aria-label="Search dashboards" value={search} onChange={(e) => setSearch(e.target.value)} />
              {search === "" && <kbd className="bbd-ui-key" aria-hidden="true">/</kbd>}
            </label>
            <Picker className="h-10! rounded-full! px-4!" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              {(Object.keys(SORTS) as Sort[]).map((key) => (
                <option key={key} value={key}>
                  {SORTS[key][0]}
                </option>
              ))}
            </Picker>
          </div>
          {shown.length === 0 && <None icon={SearchX}>No dashboard matches "{search.trim()}".</None>}
          {shown.length > 0 && (
            <ul aria-label="Your dashboards" className="bbd-wall">
              {shown.map((a, i) => {
                const thread = liveThread(a.threadId);
                const past = firing.filter((f) => f.id === a.id);
                return (
                  <li key={a.id} className="bbd-tile-card bbd-ui-rise" style={nth(i)}>
                    <Miniature load={() => rpc.current.call("read", { id: a.id }).then((r) => r.dashboard)} stamp={String(a.updatedAt)} lastKnown={lastKnown} />
                    <div className="px-0.5 pt-2">
                      {renaming?.id === a.id ? (
                        <input
                          className="bbd-ui-field relative z-[1]"
                          aria-label={`New name for ${a.title}`}
                          autoFocus
                          maxLength={120}
                          value={renaming.title}
                          onChange={(e) => setRenaming({ id: a.id, title: e.target.value })}
                          onBlur={() => void rename()}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                            if (e.key === "Escape") {
                              e.preventDefault(); // bb's own Escape is for when nothing of ours is open
                              e.stopPropagation();
                              setRenaming(null);
                            }
                          }}
                        />
                      ) : (
                        <div className="flex items-center gap-1.5">
                          {a.favourite && <Star size={13} aria-hidden="true" className="shrink-0 fill-current text-foreground" />}
                          <button type="button" className="bbd-tile-open min-w-0 truncate text-left font-medium text-foreground outline-none" data-tip={a.title} onClick={() => open(a.id)}>
                            {a.title}
                          </button>
                        </div>
                      )}
                      <p className="flex min-w-0 gap-1 text-xs text-muted-foreground">
                        <span className="shrink-0" data-tip={`Changed ${when(a.updatedAt)}, ${a.versions === 1 ? "1 version" : `${a.versions} versions`} kept`}>
                          {updatedAgo(a.updatedAt, Date.now()).replace("Updated ", "")}
                        </span>
                        {thread && (
                          <>
                            <span aria-hidden="true">·</span>
                            <button type="button" className="relative z-[1] min-w-0 truncate hover:text-foreground hover:underline" {...tip(`Its thread: ${threads.get(thread)}`)} onClick={() => navigate.toThread(thread)}>
                              {threads.get(thread)}
                            </button>
                          </>
                        )}
                      </p>
                      {past.length > 0 && (
                        <p className="bbd-ui-pill mt-1.5" data-tone="warn">Past its limit: {past.map((f) => `${f.label} is ${f.side} ${f.shown}`).join(", ")}</p>
                      )}
                    </div>
                    <div className="bbd-tile-acts" role="group" aria-label={`Change ${a.title}`}>
                      <IconButton label={a.favourite ? `Stop keeping ${a.title} on top` : `Keep ${a.title} on top`} pressed={a.favourite} onClick={() => void change(() => rpc.current.call("favourite", { id: a.id, on: !a.favourite }), "change it")}>
                        <Star aria-hidden="true" className={a.favourite ? "fill-current" : undefined} />
                      </IconButton>
                      <IconButton label={`Rename ${a.title}`} onClick={() => setRenaming({ id: a.id, title: a.title })}>
                        <Pencil aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Duplicate ${a.title}`} onClick={() => void change(() => rpc.current.call("duplicate", { id: a.id }), "duplicate")}>
                        <Copy aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Delete ${a.title}`} onClick={() => void remove(a)}>
                        <Trash2 aria-hidden="true" />
                      </IconButton>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </>,
  );
}

/** Deleted dashboards that can still come back. Removing one for good asks first: that cannot be undone. */
function Deleted({ trashed, onRestore, onRemove }: { trashed: Trashed[]; onRestore: (id: string) => void; onRemove: (id: string) => void }) {
  const [confirming, setConfirming] = useState<string | null>(null);
  if (trashed.length === 0) return <None icon={Trash2}>Nothing here. A deleted dashboard can be restored for {TRASH_DAYS} days.</None>;
  return (
    <>
      <p className="text-muted-foreground">
        Each is removed for good {TRASH_DAYS} days after it was deleted. If it runs a script, a restored one asks you to approve it and enter its secrets again.
      </p>
      <ul className="bbd-ui-panel divide-y divide-border">
        {trashed.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="min-w-0">
              <p className="font-medium text-foreground">{d.title}</p>
              <p className="text-xs text-muted-foreground">Deleted {when(d.deletedAt)}</p>
            </div>
            {confirming === d.id ? (
              <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label={`Confirm removing ${d.title}`}>
                <span>Remove it and all its versions for good? This cannot be undone.</span>
                <button type="button" className="bbd-ui-btn bbd-ui-danger" data-sure="" onClick={() => onRemove(d.id)}>
                  <Trash2 aria-hidden="true" />
                  Remove for good
                </button>
                <button type="button" className="bbd-ui-btn" onClick={() => setConfirming(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button type="button" className="bbd-ui-btn bbd-ui-lined" aria-label={`Restore ${d.title}`} onClick={() => onRestore(d.id)}>
                  <RotateCcw aria-hidden="true" />
                  Restore
                </button>
                <button type="button" className="bbd-ui-btn bbd-ui-danger" aria-label={`Remove ${d.title} for good`} onClick={() => setConfirming(d.id)}>
                  Remove for good
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
