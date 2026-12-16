// The plugin's host entry: runs on the machine that holds a dashboard's files and watches the folders its
// file sources read, through the daemon's native watcher. A change to a watched file (or a rescan, after
// which nothing can be trusted) sends one `changed` signal with the watch's key; the server then refreshes
// that dashboard's open views. Each watch ends after WATCH_LEASE_MS unless the open panel renews it, so a
// closed or crashed panel never keeps a watcher, or this worker, alive.
import path from "node:path";
import { experimental_defineHostEntry } from "@get-bb/plugin-sdk"; // a root helper: the host build stubs it, so the SDK is not bundled
import { WATCH_LEASE_MS, hostContract, hostSignals } from "./server/watch-contract";

type Watch = { dispose: () => Promise<void>; lease: NodeJS.Timeout };
const IGNORED = [".git", "node_modules"];

const outside = (dir: string, target: string) => {
  const rel = path.relative(dir, target);
  return rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
};

/** The deepest folder holding every file, never above root. */
export function commonFolder(root: string, files: string[]): string {
  let dir = path.dirname(files[0]!);
  for (const file of files) while (outside(dir, file) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  return outside(root, dir) ? root : dir;
}
const watches = new Map<string, Watch>();

async function stop(key: string) {
  const watch = watches.get(key);
  if (watch === undefined) return;
  watches.delete(key);
  clearTimeout(watch.lease);
  await watch.dispose().catch(() => {});
}

export default experimental_defineHostEntry({
  contract: hostContract,
  experimental_signals: hostSignals,
  handlers: {
    async watch({ key, root, files }, context) {
      await stop(key); // a renewal starts afresh, with the files of the version shown now
      const wanted = new Set(files.map((f) => path.resolve(f)));
      const dir = commonFolder(root, [...wanted]);
      // The native watcher is recursive: leave out what is big and never a source.
      const ignoredPaths = IGNORED.filter((name) => ![...wanted].some((f) => path.relative(dir, f).split(path.sep)[0] === name));
      const subscription = await context.experimental_watch({ rootPath: dir, ignoredPaths, debounceMs: 250, maxWaitMs: 2_000 }, async (event) => {
        const touched = event.kind !== "changed" || event.changes.some((c) => wanted.has(path.resolve(dir, c.path)));
        if (touched) await context.experimental_emitSignal("changed", { key }).catch(() => {});
      });
      const lease = setTimeout(() => void stop(key), WATCH_LEASE_MS);
      lease.unref?.();
      watches.set(key, { dispose: () => subscription.dispose(), lease });
      return { ok: true as const };
    },
    async unwatch({ key }) {
      await stop(key);
      return { ok: true as const };
    },
  },
  dispose: () => Promise.all([...watches.keys()].map(stop)).then(() => {}),
});
