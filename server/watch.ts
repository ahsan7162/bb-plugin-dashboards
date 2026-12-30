// File watching for open dashboards. A visible panel asks to watch the version it shows (watch), renews that
// well within WATCH_LEASE_MS, and stops when it is hidden or closed (unwatch). The plugin's host entry
// (host.ts) watches the folders the version's file sources read, on the machine that holds them, and
// signals a change; the server then drops those sources' cached answers and pings the open views, which
// read them again: at most once per MIN_REFRESH_SECONDS per dashboard, with one trailing ping so the last
// change shows, so a file rewritten every second never runs its source into the rate limit. When watching is not possible (no host entry, a host that is away), nothing breaks:
// file sources still refresh on their timer, on Refresh and on open.
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { DASHBOARD_DATA } from "../shared";
import { MIN_REFRESH_SECONDS, folderOf, inside, type Source } from "./sources";
import type { Store } from "./store";
import { MAX_WATCHED_FILES, hostContract, hostSignals } from "./watch-contract";

type Root = "environment" | "storage";
type FileSource = Extract<Source, { kind: "file" }>;
const ROOTS: Root[] = ["environment", "storage"];
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export type Watches = ReturnType<typeof createWatches>;

export function createWatches(bb: Pick<BbPluginApi, "hosts" | "sdk" | "realtime">, store: Store, invalidate: (id: string, sources: string[]) => void) {
  const host = bb.hosts.experimental_client({ contract: hostContract, experimental_signals: hostSignals });
  /** Watches started for open views, by key: which dashboard, which sources and where. */
  const active = new Map<string, { id: string; sources: string[]; hostId: string }>();

  const registering = new Map<string, () => boolean>();
  async function stop(key: string, hostId: string) {
    try {
      await host.call("unwatch", { key }, { hostId, timeoutMs: 10_000 });
    } catch {
      // A host that is away will expire the lease itself.
    }
  }

  /** Per dashboard: when it was last pinged, the sources changed since, and the trailing ping waiting. */
  const pings = new Map<string, { last: number; pending: Set<string>; timer?: NodeJS.Timeout }>();
  const flush = (id: string) => {
    const ping = pings.get(id);
    if (ping === undefined || ping.pending.size === 0) return;
    const sources = [...ping.pending];
    ping.pending.clear();
    ping.timer = undefined;
    ping.last = Date.now();
    invalidate(id, sources);
    bb.realtime.publish(DASHBOARD_DATA, { dashboardId: id, sources });
  };
  const changed = (id: string, sources: string[]) => {
    const ping = pings.get(id) ?? { last: 0, pending: new Set<string>() };
    pings.set(id, ping);
    for (const s of sources) ping.pending.add(s);
    const wait = ping.last + MIN_REFRESH_SECONDS * 1000 - Date.now();
    if (wait <= 0) flush(id);
    else ping.timer ??= setTimeout(() => flush(id), wait);
  };

  const unsubscribe = [
    host.experimental_onSignal("changed", ({ payload }) => {
      const watch = active.get(payload.key);
      if (watch !== undefined) changed(watch.id, watch.sources);
    }),
    // A crashed worker took its watches with it; the panel's next renewal starts them again.
    host.experimental_onWorkerExit(({ hostId }) => {
      for (const [key, watch] of active) if (watch.hostId === hostId) active.delete(key);
    }),
  ];

  return {
    /** Watches the file sources of a version for one open view; how many files are watched, or why none. */
    async watch(id: string, version: number, view: string, cancelled: () => boolean): Promise<{ ok: true; watching: number } | { ok: false; error: string }> {
      const gone = { ok: false as const, error: "There is no such dashboard." };
      const dashboard = store.get(id, version);
      if (dashboard === null) return { ok: false, error: `There is no version ${version} of this dashboard.` };
      if (dashboard.origin.threadId === null) return { ok: false, error: "This dashboard does not know the thread it was made in." };
      const files = dashboard.sources.filter((s): s is FileSource => s.kind === "file");
      let watching = 0;
      const errors: string[] = [];
      for (const root of ROOTS) {
        const key = `${id}:${view}:${root}`;
        const here = files.filter((f) => (f.root ?? "environment") === root).slice(0, MAX_WATCHED_FILES);
        if (here.length === 0) continue;
        const folder = await folderOf(bb.sdk, dashboard.origin.threadId, root);
        if (cancelled()) return gone;
        if (!folder.ok) {
          errors.push(folder.error);
          continue;
        }
        const targets = here.map((f) => path.resolve(folder.path, f.path)).filter((target) => inside(folder.path, target));
        registering.set(key, cancelled);
        try {
          await host.call("watch", { key, root: folder.path, files: targets }, { hostId: folder.hostId, timeoutMs: 10_000 });
          if (cancelled()) return gone;
          active.set(key, { id, sources: here.map((f) => f.name), hostId: folder.hostId });
          watching += targets.length;
        } catch (cause) {
          if (cancelled()) return gone;
          errors.push(`The files could not be watched: ${message(cause)}`);
        } finally {
          if (registering.get(key) === cancelled) registering.delete(key);
          // A timeout may still have registered. A restored view may also have reused this key.
          if (cancelled() && !active.has(key) && !registering.has(key)) void stop(key, folder.hostId);
        }
      }
      return watching === 0 && errors.length > 0 ? { ok: false, error: errors.join(" ") } : { ok: true, watching };
    },

    /** For plugin dispose: no more pings, and no listener left behind. */
    dispose() {
      for (const ping of pings.values()) clearTimeout(ping.timer);
      pings.clear();
      for (const stop of unsubscribe) stop();
    },

    /** Forget locally at once. A host that is slow to unwatch must not hold up trash. */
    forget(id: string) {
      for (const [key, watch] of active) {
        if (watch.id !== id) continue;
        active.delete(key);
        void stop(key, watch.hostId);
      }
      const ping = pings.get(id);
      if (ping) {
        clearTimeout(ping.timer);
        ping.timer = undefined;
        ping.pending.clear(); // keep the last ping time across a quick restore
      }
    },

    /** Stops one view's watches. */
    async unwatch(id: string, view: string): Promise<void> {
      await Promise.all(
        ROOTS.map(async (root) => {
          const key = `${id}:${view}:${root}`;
          const watch = active.get(key);
          if (watch === undefined) return;
          active.delete(key);
          await stop(key, watch.hostId);
        }),
      );
    },
  };
}
