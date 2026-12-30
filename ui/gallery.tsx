// The Dashboards page: a wall of every dashboard as it looks (ui/mini.tsx), with when it last changed and the
// thread it was made in, to search, sort, rename, copy, keep on top or delete. Selecting one (its id in the page's
// sub-path) shows it with the side-panel tab's own view. The sub-path "looks" shows samples to start from
// (ui/looks.tsx). A deleted one can be restored from the sub-path "deleted" for TRASH_DAYS. The sub-path
// "connections" shows the plugin's connections (ui/connections.tsx).
import { Copy, Pencil, Plus, Search, Star, Trash2 } from "lucide-react";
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
import { ALERTS_CHANGED, DASHBOARD_SAVED, TRASH_DAYS, dashboardIdFrom } from "../shared";
import type { rpcContract } from "../server";
import { ConnectionsSection } from "./connections";
import { updatedAgo } from "./components/live";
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
const button = "rounded-md border border-border px-2 py-0.5 text-xs hover:bg-accent";
const field = "rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground";

const SORTS = {
  changed: ["Last changed", (a, b) => b.updatedAt - a.updatedAt],
  created: ["Newest", (a, b) => b.createdAt - a.createdAt],
  name: ["Name", (a, b) => a.title.localeCompare(b.title)],
} satisfies Record<string, [string, (a: Summary, b: Summary) => number]>;
type Sort = keyof typeof SORTS;

function IconButton({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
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
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null);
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
    if (await change(() => rpc.current.call("delete", { id }), "delete")) setUndo({ id, title });
  };
  const restore = async (id: string) => {
    if ((await change(() => rpc.current.call("undelete", { id }), "restore")) && undo?.id === id) setUndo(null);
  };
  const rename = async () => {
    if (renaming === null) return;
    const { id, title } = renaming;
    setRenaming(null);
    const before = dashboards?.find((a) => a.id === id)?.title;
    if (title.trim() !== "" && title.trim() !== before) await change(() => rpc.current.call("rename", { id, title: title.trim() }), "rename");
  };

  const open = (id?: string) => navigate.toPluginPanel(DASHBOARDS_PAGE.path, { subPath: id ?? "" });
  const start = (initialPrompt: string) => navigate.toCompose({ initialPrompt, focusPrompt: true });
  const liveThread = (threadId: string | null) => (threadId !== null && threads.has(threadId) ? threadId : null);

  if (selected !== null) {
    return (
      <div className="h-full overflow-auto p-4 md:p-5">
        <button type="button" className={`${button} mb-3`} onClick={() => open()}>
          All dashboards
        </button>
        <DashboardView key={selected} id={selected} threadId={liveThread(dashboards?.find((a) => a.id === selected)?.threadId ?? null)} visible /* no tab to hide it */ />
      </div>
    );
  }

  const section = (path: string, name: string, count?: number) => (
    <button
      type="button"
      className="shrink-0 rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground aria-[current]:bg-background aria-[current]:text-foreground aria-[current]:shadow-sm"
      aria-current={place === path ? "page" : undefined}
      onClick={() => open(path)}
    >
      {name}
      {count !== undefined && <span className="ml-1.5 text-xs tabular-nums opacity-70">{count}</span>}
    </button>
  );
  const frame = (children: ReactNode) => (
    <div ref={scroller} className="h-full overflow-auto p-4 md:p-6" onScroll={(e) => place === "" && (scrolled.current = e.currentTarget.scrollTop)}>
      <div className="mx-auto w-full max-w-6xl space-y-5 text-sm">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">Dashboards</h1>
            <p className="text-muted-foreground">Ask an agent for any dashboard, in any style. It stays here.</p>
          </div>
          <button type="button" className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 font-medium text-primary-foreground hover:opacity-90" onClick={() => start("Build me a dashboard of ")}>
            <Plus size={15} aria-hidden="true" />
            New dashboard
          </button>
        </header>
        <nav aria-label="Plugin sections" className="flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg bg-muted p-0.5">
          {section("", "Dashboards", dashboards?.length)}
          {section(LOOKS, "Looks")}
          {section(CONNECTIONS, "Connections")}
          {(trashed.length > 0 || place === DELETED) && section(DELETED, `Deleted (${trashed.length})`)}
        </nav>
        {children}
      </div>
    </div>
  );
  const problem = error && <p role="alert" className="text-destructive">{dashboards ? error : `Could not load the dashboards: ${error}`}</p>;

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
      {undo && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs">
          <span className="min-w-0 flex-1">
            Deleted "{undo.title}". It can be restored for {TRASH_DAYS} days.
          </span>
          <button type="button" className={button} onClick={() => void restore(undo.id)}>
            Undo
          </button>
          <button type="button" className={button} onClick={() => setUndo(null)}>
            Dismiss
          </button>
        </div>
      )}
      {dashboards === undefined ? (
        !error && (
          <>
            <p role="status" className="sr-only">Loading…</p>
            <div className="bbd-wall" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="bbd-mini" />)}</div>
          </>
        )
      ) : dashboards.length === 0 ? (
        <>
          <div className="space-y-1 rounded-lg border border-border p-4">
            <p className="font-medium text-foreground">No dashboards yet</p>
            <p className="text-muted-foreground">
              Ask an agent in any thread for a dashboard, for example "Build me a dashboard of this week's orders by channel". It saves the dashboard, shows a card in its reply, and the dashboard appears here.
            </p>
          </div>
          {looks}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-40 flex-1">
              <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input type="search" className={`${field} w-full rounded-full py-2 pl-9 pr-3`} placeholder="Search dashboards" aria-label="Search dashboards" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <select className={`${field} rounded-full px-3 py-2`} aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              {(Object.keys(SORTS) as Sort[]).map((key) => (
                <option key={key} value={key}>
                  {SORTS[key][0]}
                </option>
              ))}
            </select>
          </div>
          {shown.length === 0 && <p role="status" className="text-muted-foreground">No dashboard matches "{search.trim()}".</p>}
          {shown.length > 0 && (
            <ul aria-label="Your dashboards" className="bbd-wall">
              {shown.map((a) => {
                const thread = liveThread(a.threadId);
                const past = firing.filter((f) => f.id === a.id);
                return (
                  <li key={a.id} className="bbd-tile-card">
                    <Miniature load={() => rpc.current.call("read", { id: a.id }).then((r) => r.dashboard)} stamp={String(a.updatedAt)} lastKnown={lastKnown} />
                    <div className="px-0.5 pt-2">
                      {renaming?.id === a.id ? (
                        <input
                          className={`${field} relative z-[1] w-full`}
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
                          <button type="button" className="bbd-tile-open min-w-0 truncate text-left font-medium text-foreground outline-none" title={a.title} onClick={() => open(a.id)}>
                            {a.title}
                          </button>
                        </div>
                      )}
                      <p className="flex min-w-0 gap-1 text-xs text-muted-foreground">
                        <span className="shrink-0" title={`Changed ${when(a.updatedAt)}, ${a.versions === 1 ? "1 version" : `${a.versions} versions`} kept`}>
                          {updatedAgo(a.updatedAt, Date.now()).replace("Updated ", "")}
                        </span>
                        {thread && (
                          <>
                            <span aria-hidden="true">·</span>
                            <button type="button" className="relative z-[1] min-w-0 truncate hover:text-foreground hover:underline" title={`Its thread: ${threads.get(thread)}`} onClick={() => navigate.toThread(thread)}>
                              {threads.get(thread)}
                            </button>
                          </>
                        )}
                      </p>
                      {past.length > 0 && (
                        <p className="text-xs text-[var(--warning-text)]">Past its limit: {past.map((f) => `${f.label} is ${f.side} ${f.shown}`).join(", ")}</p>
                      )}
                    </div>
                    <div className="bbd-tile-acts" role="group" aria-label={`Change ${a.title}`}>
                      <IconButton label={a.favourite ? `Stop keeping ${a.title} on top` : `Keep ${a.title} on top`} pressed={a.favourite} onClick={() => void change(() => rpc.current.call("favourite", { id: a.id, on: !a.favourite }), "change it")}>
                        <Star size={15} aria-hidden="true" className={a.favourite ? "fill-current text-foreground" : undefined} />
                      </IconButton>
                      <IconButton label={`Rename ${a.title}`} onClick={() => setRenaming({ id: a.id, title: a.title })}>
                        <Pencil size={15} aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Duplicate ${a.title}`} onClick={() => void change(() => rpc.current.call("duplicate", { id: a.id }), "duplicate")}>
                        <Copy size={15} aria-hidden="true" />
                      </IconButton>
                      <IconButton label={`Delete ${a.title}`} onClick={() => void remove(a)}>
                        <Trash2 size={15} aria-hidden="true" />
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
  if (trashed.length === 0) return <p className="text-muted-foreground">Nothing here. A deleted dashboard can be restored for {TRASH_DAYS} days.</p>;
  return (
    <>
      <p className="text-muted-foreground">
        Each is removed for good {TRASH_DAYS} days after it was deleted. If it runs a script, a restored one asks you to approve it and enter its secrets again.
      </p>
      <ul className="divide-y divide-border rounded-md border border-border">
        {trashed.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="font-medium text-foreground">{d.title}</p>
              <p className="text-xs text-muted-foreground">Deleted {when(d.deletedAt)}</p>
            </div>
            {confirming === d.id ? (
              <div className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label={`Confirm removing ${d.title}`}>
                <span>Remove it and all its versions for good? This cannot be undone.</span>
                <button type="button" className={`${button} text-destructive`} onClick={() => onRemove(d.id)}>
                  Remove for good
                </button>
                <button type="button" className={button} onClick={() => setConfirming(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button type="button" className={button} aria-label={`Restore ${d.title}`} onClick={() => onRestore(d.id)}>
                  Restore
                </button>
                <button type="button" className={button} aria-label={`Remove ${d.title} for good`} onClick={() => setConfirming(d.id)}>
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
