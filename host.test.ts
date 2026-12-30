// The host entry in bb's in-process host harness, with the daemon's native watcher stood in for: which
// changes send a signal, renewals, unwatch, the lease that ends a watch nobody renews, and dispose.
import { afterEach, expect, test, vi } from "vitest";
import type { ExperimentalHostWatchListener } from "@get-bb/plugin-sdk";
import { experimental_createHostEntryHarness } from "@get-bb/plugin-sdk/testing/host";
import hostEntry, { commonFolder } from "./host";
import { deferred } from "./test/host";
import { WATCH_LEASE_MS } from "./server/watch-contract";

afterEach(() => vi.useRealTimers());

const KEY = "0123456789ab:view-1:environment";
const ROOT = "/work/corner-shop";

function watcher() {
  const watches: { rootPath: string; ignoredPaths?: readonly string[]; listener: ExperimentalHostWatchListener; disposed: boolean }[] = [];
  const harness = experimental_createHostEntryHarness(hostEntry, {
    experimental_watch: (options, listener) => {
      const watch = { rootPath: options.rootPath, ignoredPaths: options.ignoredPaths, listener, disposed: false };
      watches.push(watch);
      return { dispose: async () => void (watch.disposed = true) };
    },
  });
  return { harness, watches, signals: () => harness.experimental_getSignals() };
}

test("a change to a watched file sends one signal with the key; other files do not; a rescan does", async () => {
  const { harness, watches, signals } = watcher();
  expect(await harness.experimental_call("watch", { key: KEY, root: ROOT, files: [`${ROOT}/data/orders.json`] })).toEqual({ ok: true });
  expect(watches.map((w) => [w.rootPath, w.ignoredPaths])).toEqual([[`${ROOT}/data`, [".git", "node_modules"]]]); // the files' own folder
  await watches[0]!.listener({ kind: "changed", changes: [{ path: `${ROOT}/data/notes.txt`, type: "update" }] });
  expect(signals()).toEqual([]);
  await watches[0]!.listener({ kind: "changed", changes: [{ path: "orders.json", type: "update" }] }); // relative to the watched folder
  await watches[0]!.listener({ kind: "changed", changes: [{ path: `${ROOT}/data/orders.json`, type: "create" }] }); // or absolute
  await watches[0]!.listener({ kind: "rescan-required" });
  expect(signals()).toEqual([1, 2, 3].map(() => ({ signal: "changed", payload: { key: KEY } })));
  await harness.experimental_dispose();
  expect(watches[0]!.disposed).toBe(true);
});

test("the watched folder is the deepest one holding every file, never above the root; .git and node_modules are left out unless a file is there", async () => {
  expect(commonFolder(ROOT, [`${ROOT}/data/a.json`, `${ROOT}/data/sub/b.json`])).toBe(`${ROOT}/data`);
  expect(commonFolder(ROOT, [`${ROOT}/data/a.json`, `${ROOT}/report.csv`])).toBe(ROOT);
  expect(commonFolder(ROOT, [`${ROOT}/data/..notes.json`])).toBe(`${ROOT}/data`);
  const { harness, watches } = watcher();
  await harness.experimental_call("watch", { key: KEY, root: ROOT, files: [`${ROOT}/report.csv`, `${ROOT}/node_modules/pkg/stats.json`] });
  expect(watches.map((w) => [w.rootPath, w.ignoredPaths])).toEqual([[ROOT, [".git"]]]);
  await harness.experimental_dispose();
});

test("watch again renews (one watch per key); unwatch stops it; a watch nobody renews ends after its lease", async () => {
  vi.useFakeTimers();
  const { harness, watches } = watcher();
  await harness.experimental_call("watch", { key: KEY, root: ROOT, files: [`${ROOT}/a.json`] });
  await harness.experimental_call("watch", { key: KEY, root: ROOT, files: [`${ROOT}/b.json`] });
  expect(watches.map((w) => w.disposed)).toEqual([true, false]);
  await harness.experimental_call("unwatch", { key: KEY });
  expect(watches[1]!.disposed).toBe(true);
  await harness.experimental_call("unwatch", { key: KEY }); // no such watch: fine

  await harness.experimental_call("watch", { key: KEY, root: ROOT, files: [`${ROOT}/a.json`] });
  await vi.advanceTimersByTimeAsync(WATCH_LEASE_MS - 1);
  expect(watches[2]!.disposed).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(watches[2]!.disposed).toBe(true);
  await harness.experimental_dispose();
});

test("inputs are checked: a well-formed key, absolute paths, at most 12 files", async () => {
  const { harness } = watcher();
  await expect(harness.experimental_call("watch", { key: "../x", root: ROOT, files: [`${ROOT}/a.json`] })).rejects.toThrow();
  await expect(harness.experimental_call("watch", { key: KEY, root: "relative", files: [`${ROOT}/a.json`] })).rejects.toThrow();
  await expect(harness.experimental_call("watch", { key: KEY, root: ROOT, files: Array.from({ length: 13 }, (_, i) => `${ROOT}/${i}.json`) })).rejects.toThrow();
  await harness.experimental_dispose();
});

test.each(["old first", "new first", "unwatch", "late error"])("a superseded watch cannot outlive its view (%s)", async (order) => {
  vi.useFakeTimers();
  const old = deferred<void>();
  const started = deferred<void>();
  const listeners: ExperimentalHostWatchListener[] = [];
  const dispose = [vi.fn(async () => {}), vi.fn(async () => {})];
  const harness = experimental_createHostEntryHarness(hostEntry, {
    experimental_watch: async (_, listener) => {
      const index = listeners.push(listener) - 1;
      if (index === 0) {
        started.resolve();
        await old.promise;
      }
      return { dispose: dispose[index]! };
    },
  });
  const watch = () => harness.experimental_call("watch", { key: KEY, root: ROOT, files: [`${ROOT}/a.json`] });
  const first = watch();
  await started.promise;
  const next = order === "unwatch" ? harness.experimental_call("unwatch", { key: KEY }) : watch();
  if (order !== "old first") await next;
  if (order === "late error") {
    old.reject(new Error("watch failed"));
    await expect(first).rejects.toThrow(/watch failed/);
  } else {
    old.resolve();
    await first;
    expect(dispose[0]).toHaveBeenCalledOnce();
  }
  await next;
  await listeners[0]!({ kind: "rescan-required" });
  expect(harness.experimental_getSignals()).toEqual([]);
  if (order !== "unwatch") {
    await listeners[1]!({ kind: "rescan-required" });
    expect(harness.experimental_getSignals()).toHaveLength(1);
    expect(dispose[1]).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(WATCH_LEASE_MS);
    expect(dispose[1]).toHaveBeenCalledOnce();
  }
  expect(vi.getTimerCount()).toBe(0);
  await harness.experimental_dispose();
});
