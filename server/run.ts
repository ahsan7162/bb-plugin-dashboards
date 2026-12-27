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
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import type { Connections } from "./connections";
import type { Scripts } from "./scripts";
import { ARGS, HISTORY_EVERY, HISTORY_KEEP, MIN_REFRESH_SECONDS, SCRIPT_MIN_REFRESH_SECONDS, pickValue, runSource } from "./sources";
import type { Store } from "./store";

/** Real runs (not cache answers) allowed per dashboard and source in one window. */
export const RATE_LIMIT = { runs: 20, windowMs: 60_000 };
export const MAX_CACHED = 200;

export type RunAnswer = { ok: true; data: unknown; fetchedAt: number } | { ok: false; error: string };
export type RunInput = { id: string; version: number; source: string; args: Record<string, unknown> };

const fail = (error: string): RunAnswer => ({ ok: false, error });

export function createSourceRun(
  bb: Pick<BbPluginApi, "sdk">,
  store: Store,
  connections: Pick<Connections, "call" | "fetchApi">,
  scripts: Pick<Scripts, "isApproved" | "run">,
  maxCached = MAX_CACHED,
) {
  const cache = new Map<string, { at: number; floor: number; answer: Promise<RunAnswer>; id: string; source: string }>();
  const runs = new Map<string, number[]>();
  const running = new Set<string>(); // script sources with a run in progress

  /** Null when another real run may start now (and counts it), otherwise why not. */
  function limited(key: string, now: number): string | null {
    if (runs.size >= maxCached) {
      for (const [k, times] of runs) if (times.every((t) => now - t >= RATE_LIMIT.windowMs)) runs.delete(k);
    }
    const recent = (runs.get(key) ?? []).filter((t) => now - t < RATE_LIMIT.windowMs);
    if (recent.length >= RATE_LIMIT.runs) {
      runs.set(key, recent);
      return `refreshed too often: at most ${RATE_LIMIT.runs} times a minute. Try again in ${Math.ceil((recent[0]! + RATE_LIMIT.windowMs - now) / 1000)} s.`;
    }
    runs.set(key, [...recent, now]);
    return null;
  }

  /** Drops the cached answers of these sources of a dashboard: their data changed (a watched file). */
  const invalidate = (id: string, sources: string[]) => {
    for (const [key, entry] of cache) if (entry.id === id && sources.includes(entry.source)) cache.delete(key);
  };

  /** Drops every cached answer and rate-limit record of a deleted dashboard. */
  const forget = (id: string) => {
    for (const [key, entry] of cache) if (entry.id === id) cache.delete(key);
    for (const key of runs.keys()) if (key.startsWith(`${id}\0`)) runs.delete(key);
  };

  return Object.assign(sourceRun, { invalidate, forget });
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
    if (hit !== undefined && now - hit.at < hit.floor) {
      cache.delete(key);
      cache.set(key, hit);
      return hit.answer;
    }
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
      const base = dashboard.sources.find((s) => s.name === declared.of);
      if (base === undefined || base.kind === "history") return fail(`"${source}" records "${declared.of}", which is not a source it can record in version ${version}.`);
      const answer = await sourceRun({ id, version, source: declared.of, args: {} });
      const series = JSON.stringify([base, declared.value ?? null]); // another declaration starts another series
      const value = answer.ok ? pickValue(answer.data, declared.value) : null;
      if (answer.ok && value !== null) store.addPoint(id, series, answer.fetchedAt, value, declared.every ?? HISTORY_EVERY, declared.keep ?? HISTORY_KEEP);
      const label = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
      const points = store.points(id, series).map((p) => ({ at: p.at, label: label(p.at), value: p.value }));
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
    if (cache.size >= maxCached) {
      for (const [k, v] of cache) if (now - v.at >= v.floor) cache.delete(k);
      while (cache.size >= maxCached) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
      }
    }
    const entry = { at: now, floor, answer, id, source };
    cache.set(key, entry); // in flight too, so two panels asking at once share one run
    void answer.then((r) => {
      if (!r.ok && cache.get(key) === entry) cache.delete(key); // a failure may be retried at once
    });
    return answer;
  }
}
