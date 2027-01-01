// source_run, the only way the browser gets data. The browser names a dashboard version, one of that
// version's declared sources and the Query's args; the server looks the declaration up, checks the args
// for its kind and runs it for the dashboard's origin thread, or, for an mcp source, through the plugin's
// read-only connection filter (server/connections.ts), or, for an api source, as a GET under its web API
// connection's address (server/connections.ts too), or, for a script source the user approved,
// through server/scripts.ts. A repeat within the floor (MIN_REFRESH_SECONDS, SCRIPT_MIN_REFRESH_SECONDS
// for a script) is answered from a short cache (the program's timer cannot go below it), real runs are
// limited per dashboard and source, a script runs one at a time, and every failure is a value. A history
// source runs the source it records (through this same function, so its cache and limits apply), keeps
// the number it reads as a point, and answers with the kept points.
// Each good answer is also kept in the database as the source's last one (at most once every KEEP_EVERY_MS), for
// opening a dashboard again and for its headline numbers.
import { createHash } from "node:crypto";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { Connections } from "./connections";
import type { Scripts } from "./scripts";
import { ARGS, HISTORY_EVERY, HISTORY_KEEP, MIN_REFRESH_SECONDS, SCRIPT_MIN_REFRESH_SECONDS, pickValue, runSource, type Source } from "./sources";
import type { Dashboard, Store } from "./store";

/** Real runs (not cache answers) allowed per dashboard and source in one window. */
export const RATE_LIMIT = { runs: 20, windowMs: 60_000 };
const MAX_CACHED = 200;
const KEEP_EVERY_MS = 30_000;

export type RunAnswer = { ok: true; data: unknown; fetchedAt: number } | { ok: false; error: string };
export type RunInput = { id: string; version: number; source: string; args: Record<string, unknown> };

const labelOf = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const fail = (error: string): RunAnswer => ({ ok: false, error });

export function createSourceRun(bb: Pick<BbPluginApi, "sdk">, store: Store, connections: Pick<Connections, "call" | "fetchApi">, scripts: Pick<Scripts, "isApproved" | "run">) {
  const cache = new Map<string, { at: number; floor: number; answer: Promise<RunAnswer>; id: string; source: string; file: boolean; connection: string | null }>();
  const runs = new Map<string, number[]>();
  const running = new Set<string>(); // script sources with a run in progress

  /** Null when another real run may start now (and counts it), otherwise why not. */
  function limited(key: string, now: number): string | null {
    const recent = (runs.get(key) ?? []).filter((t) => now - t < RATE_LIMIT.windowMs);
    if (recent.length >= RATE_LIMIT.runs) {
      runs.set(key, recent);
      return `refreshed too often: at most ${RATE_LIMIT.runs} times a minute. Try again in ${Math.ceil((recent[0]! + RATE_LIMIT.windowMs - now) / 1000)} s.`;
    }
    runs.set(key, [...recent, now]);
    return null;
  }

  /** Drop cached file answers for changed sources, or all files on Trash. A script can reuse a file’s name in another version. */
  const invalidate = (id: string, sources?: string[]) => {
    for (const [key, entry] of cache) if (entry.file && entry.id === id && (!sources || sources.includes(entry.source))) cache.delete(key);
  };

  /** When a source's last answer was written down: at most once every KEEP_EVERY_MS, however often it refreshes. */
  const written = new Map<string, { at: number; connection: string | null }>();
  function forgetConnection(name: string) {
    for (const [key, entry] of cache) if (entry.connection === name) cache.delete(key);
    for (const [key, entry] of written) if (entry.connection === name) written.delete(key);
    store.dropConnectionAnswers(name);
  }
  const answerKey = (declared: Source, args: unknown) => createHash("sha256").update(JSON.stringify([declared, args])).digest("hex");
  const keep = (id: string, declared: Source, args: unknown, data: unknown, at: number) => {
    const key = answerKey(declared, args);
    if (at - (written.get(`${id}${key}`)?.at ?? 0) < KEEP_EVERY_MS) return;
    if (written.size > 1_000) written.clear();
    const connection = "connection" in declared ? declared.connection : null;
    written.set(`${id}${key}`, { at, connection });
    if (store.title(id) !== null) store.keepAnswer(id, { key, source: declared.name, connection, data, at }); // it may have been deleted meanwhile
  };
  const series = (dashboard: Dashboard, declared: Extract<Source, { kind: "history" }>) => {
    const base = dashboard.sources.find((s) => s.name === declared.of);
    return base === undefined || base.kind === "history" ? null : { base, key: JSON.stringify([base, declared.value ?? null]) }; // another declaration starts another series
  };
  const pointsOf = (id: string, key: string) => store.points(id, key).map((p) => ({ at: p.at, label: labelOf(p.at), value: p.value }));

  /** Reset also discards cached answers for scripts whose secrets were cleared. */
  sourceRun.forgetScriptAnswers = (id: string, sources: Set<string>) => {
    for (const [key, entry] of cache) {
      if (entry.id === id && sources.has(entry.source)) cache.delete(key);
    }
    for (const source of sources) store.dropAnswers(id, source);
  };

  /** A source's last good answer, without running it: what the agent stored, the points kept, or what the last run gave. Null for none, and for a script not approved now. */
  function last(dashboard: Dashboard, source: string, args: Record<string, unknown>): { data: unknown; fetchedAt: number } | null {
    const declared = dashboard.sources.find((s) => s.name === source);
    if (declared === undefined) return null;
    if (declared.kind === "agent") {
      const stored = store.getData(dashboard.id, source, dashboard.version);
      return stored && { data: stored.data, fetchedAt: stored.storedAt };
    }
    if (declared.kind === "history") {
      const own = series(dashboard, declared);
      const points = own === null ? [] : pointsOf(dashboard.id, own.key);
      return points.length === 0 ? null : { data: { points, latest: points.at(-1)!.value, error: null }, fetchedAt: points.at(-1)!.at };
    }
    if (declared.kind === "script" && !scripts.isApproved(dashboard.id, declared)) return null;
    const parsed = ARGS[declared.kind].safeParse(args);
    return parsed.success ? store.answer(dashboard.id, answerKey(declared, parsed.data)) : null;
  }

  return Object.assign(sourceRun, { invalidate, forgetConnection, last });
  async function sourceRun({ id, version, source, args }: RunInput): Promise<RunAnswer> {
    const dashboard = store.get(id, version);
    if (dashboard === null) return fail(`There is no version ${version} of dashboard ${id}.`);
    const declared = dashboard.sources.find((s) => s.name === source);
    if (declared === undefined) return fail(`"${source}" is not a source of version ${version} of this dashboard.`);
    const parsed = ARGS[declared.kind].safeParse(args);
    if (!parsed.success) return fail(`Wrong arguments for "${source}" (${declared.kind}): ${z.prettifyError(parsed.error)}`);
    if (declared.kind === "mcp" || declared.kind === "api") {
      // The declaration fixes the tool's arguments or the query string; a Query may set only the names it lists as overridable.
      const allowed = declared.overridable ?? [];
      const extra = Object.keys(parsed.data).filter((key) => !allowed.includes(key));
      if (extra.length > 0) return fail(`Wrong arguments for "${source}" (${declared.kind}): ${extra.join(", ")} cannot be set by the Query; ${allowed.length > 0 ? `only ${allowed.join(", ")} can` : "none can"}.`);
    }

    // Checked before the cache too, so a withdrawn approval stops answers at once.
    if (declared.kind === "script" && !scripts.isApproved(id, declared)) return fail(`The script "${source}" is waiting for your approval. Review it in the panel.`);

    const now = Date.now();
    const floor = (declared.kind === "script" ? SCRIPT_MIN_REFRESH_SECONDS : MIN_REFRESH_SECONDS) * 1000;
    // The declaration is part of the key: another version's "orders" may read another file.
    const key = JSON.stringify([id, declared, parsed.data]);
    const hit = cache.get(key);
    if (hit !== undefined && now - hit.at < hit.floor) return hit.answer;
    const sourceKey = `${id}\0${source}`;
    if (declared.kind === "script" && running.has(sourceKey)) return fail(`The script "${source}" is still running; it runs one at a time. It runs again on the next refresh.`);
    const tooOften = limited(sourceKey, now);
    if (tooOften !== null) return fail(`"${source}" ${tooOften}`);

    if (declared.kind === "agent") {
      // Not cached: stored data must show at once. A database read, still counted above. The version's own data.
      const stored = store.getData(id, source, version);
      return stored ? { ok: true, data: stored.data, fetchedAt: stored.storedAt } : fail(`No data stored yet for "${source}". A RefreshButton, or asking the agent, has it fetched and stored.`);
    }
    if (declared.kind === "history") {
      // Not cached: a new point must show at once. The recorded source's run is cached and limited as its own.
      const own = series(dashboard, declared);
      if (own === null) return fail(`"${source}" records "${declared.of}", which is not a source it can record in version ${version}.`);
      const answer = await sourceRun({ id, version, source: declared.of, args: {} });
      const value = answer.ok ? pickValue(answer.data, declared.value) : null;
      if (answer.ok && value !== null) store.addPoint(id, own.key, answer.fetchedAt, value, declared.every ?? HISTORY_EVERY, declared.keep ?? HISTORY_KEEP);
      const points = pointsOf(id, own.key);
      const error = answer.ok ? (value === null ? `"${declared.of}" has no number${declared.value ? ` at ${declared.value}` : ""}.` : null) : answer.error;
      return { ok: true, data: { points, latest: points.at(-1)?.value ?? null, error }, fetchedAt: answer.ok ? answer.fetchedAt : Date.now() };
    }
    const work =
      declared.kind === "mcp"
        ? connections.call(declared.connection, declared.tool, { ...declared.args, ...parsed.data })
        : declared.kind === "api"
          ? connections.fetchApi(declared.connection, declared.path, { ...declared.query, ...(parsed.data as Record<string, string | number | boolean>) })
          : declared.kind === "script"
          ? scripts.run(id, dashboard.origin, declared, parsed.data)
          : runSource(bb.sdk, declared, parsed.data, dashboard.origin.threadId);
    if (declared.kind === "script") {
      running.add(sourceKey);
      void work.finally(() => running.delete(sourceKey));
    }
    const answer = work.then((r): RunAnswer => (r.ok ? { ok: true, data: r.data, fetchedAt: Date.now() } : r));
    if (cache.size >= MAX_CACHED) for (const [k, v] of cache) if (now - v.at >= v.floor) cache.delete(k);
    const entry = { at: now, floor, answer, id, source, file: declared.kind === "file", connection: "connection" in declared ? declared.connection : null };
    cache.set(key, entry); // in flight too, so two panels asking at once share one run
    void answer.then((r) => {
      if (cache.get(key) !== entry) return; // invalidated or superseded while the request was running
      if (!r.ok) cache.delete(key); // a failure may be retried at once
      if (r.ok) keep(id, declared, parsed.data, r.data, r.fetchedAt);
    });
    return answer;
  }
}
