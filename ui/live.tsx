// Live data in the dashboard view. The Renderer's toolProvider is a function map, one function per
// declared source, each calling source_run for the shown version. While the side-panel tab is hidden it
// answers from its last result and fetches nothing; when the tab shows again, the view re-runs its
// queries once. LiveContext tells Freshness and RefreshButton when each source last answered, its kind,
// and how to re-run queries; Bridge, mounted inside the Renderer by the Dashboard root, does the re-run.
// A script source waiting for the user's approval is never asked for: its function refuses at once.
// The first time a query runs in a view and takes its time, the last answer the server kept shows meanwhile
// (its state says old), and the new one takes its place when it is there.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { ACTION_STEPS, useTriggerAction } from "@openuidev/react-lang";
import type { RunAnswer, RunInput } from "../server/run";

export type SourceKind = "file" | "git_commits" | "git_changes" | "pull_request" | "bb" | "agent" | "mcp" | "api" | "script" | "history";
/** waiting: why a script source is not run, WAITING (not approved as it is now) or CANNOT_RUN. description: an agent source's saved note on what it holds. reads: what it reads, in words. */
export type SourceInfo = { name: string; kind: SourceKind; waiting?: string; description?: string; reads: string };
/** A Query statement of the shown program, the source it reads and its refresh interval in seconds, if any. */
export type QueryInfo = { id: string; source: string; refresh?: number | null };
export const WAITING = "waiting for your approval";
export const CANNOT_RUN = "scripts cannot run here";
/** old: what shows is the last answer from before, while a new one is on its way. */
export type SourceState = { fetchedAt: number | null; error: string | null; old?: boolean };

export type Live = {
  sources: SourceInfo[];
  queries: QueryInfo[];
  states: Record<string, SourceState>;
  /** Re-runs these Query statements now. */
  rerun(ids: string[]): void;
  /** Set by Bridge: how to re-run statements inside the Renderer. */
  runner: MutableRefObject<(ids: string[]) => void>;
  /** False while the side-panel tab is hidden: ticking components pause. */
  visible: boolean;
  /** A miniature (ui/mini.tsx): everything shows as it ends up, with no entrance and no counting up. */
  still?: true;
  /** The source's last answer in this view, undefined before one: an agent refresh tells its shape. */
  last(source: string): unknown;
  /** Set by the panel: the sources the card with this title reads, null when it cannot be told. */
  from?: (card: string) => string[] | null;
  /**
   * Set by the panel: sends a message about this dashboard to an agent, resolving null when sent, else why not.
   * Unset (outside the panel), the buttons raise the Renderer's continue-conversation action instead.
   */
  toAgent?: (text: string, purpose: AgentPurpose) => Promise<string | null>;
};
/** ask: AskAgent's question; refresh: an agent source's refresh. */
export type AgentPurpose = "ask" | "refresh";

const idle = { current: () => {} };
export const LiveContext = createContext<Live>({ sources: [], queries: [], states: {}, rerun: () => {}, runner: idle, visible: true, last: () => undefined });
export const useLive = () => useContext(LiveContext);

/** Inside the Renderer: hands the view a way to re-run queries (the library's own run step, one per statement). */
export function Bridge() {
  const trigger = useTriggerAction();
  const { runner } = useLive();
  useEffect(() => {
    runner.current = (ids) => {
      if (ids.length > 0) void trigger("", undefined, { steps: ids.map((statementId) => ({ type: ACTION_STEPS.Run, statementId, refType: "query" as const })) });
    };
  }, [trigger, runner]);
  return null;
}

/** How long a button that asked an agent stays disabled, unless its send fails or new data arrives first. */
export const ASK_GUARD_MS = 30_000;

/**
 * For a button that asks an agent: busy from the click until the send fails, `done` changes (new data for
 * what it asked about) or ASK_GUARD_MS pass, so repeated clicks do not queue more agent turns.
 */
export function useAskGuard(done = "") {
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef(done);
  latest.current = done;
  const asked = useRef<string | null>(null); // `done` as it was at the click
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    asked.current = null;
    setBusy(false);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (asked.current !== null && done !== asked.current) stop();
  }, [done, stop]);
  const start = useCallback(
    (sent: Promise<string | null>) => {
      asked.current = latest.current;
      setBusy(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(stop, ASK_GUARD_MS);
      sent.then((why) => why !== null && stop(), stop);
    },
    [stop],
  );
  return { busy, start };
}

/** Sends through the panel when it is there, else raises the continue-conversation action (treated as sent). */
export function useSendToAgent() {
  const { toAgent } = useLive();
  const trigger = useTriggerAction();
  return useCallback(
    (text: string, purpose: AgentPurpose): Promise<string | null> => {
      if (toAgent) return toAgent(text, purpose);
      void trigger(text);
      return Promise.resolve(null);
    },
    [toAgent, trigger],
  );
}

/** How long a query's first run may take before the last kept answer is shown instead of nothing. */
export const PATIENCE_MS = 150;
/** How long the answer that replaces an old one waits for the Renderer to ask for it. */
const HANDOVER_MS = 5_000;

/** Answers kept for a hidden tab, by source and arguments: each can be a megabyte. */
const KEPT_ANSWERS = 24; // twice the sources a dashboard may have

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * The toolProvider and LiveContext value for one dashboard view. `version` is the shown version, whose
 * declared sources source_run uses; `visible` is false while the side-panel tab is hidden.
 */
export function useLiveData(options: {
  run: (input: RunInput) => Promise<RunAnswer>;
  /** The last answer the server kept for it, or null: never runs the source. */
  lastKnown: (input: RunInput) => Promise<{ data?: unknown; fetchedAt: number } | null>;
  id: string;
  version: number | null;
  sources: SourceInfo[];
  queries: QueryInfo[];
  visible: boolean;
  /** The Renderer's key: when it changes, the Renderer starts over and fetches by itself. */
  renderKey: string;
}) {
  const { id, version, sources, queries, visible, renderKey } = options;
  const now = useRef(options);
  now.current = options;
  const [states, setStates] = useState<Record<string, SourceState>>({});
  const last = useRef(new Map<string, unknown>()); // by version, source and args
  const lastBySource = useRef(new Map<string, unknown>()); // the newest answer of each source, whatever its args
  const opened = useRef(new Set<string>()); // the runs that were not the first of their kind any more
  const fresh = useRef(new Map<string, RunAnswer>()); // answers that came after an old one was shown, for the re-run that puts them there
  const held = useRef<(() => void)[]>([]); // calls made while hidden with no last result, waiting to be shown
  const runner = useRef<(ids: string[]) => void>(() => {});
  const rerun = useCallback((ids: string[]) => runner.current(ids), []);

  const names = sources.map((s) => s.name).join("\0");
  const toolProvider = useMemo(
    () =>
      Object.fromEntries(
        names.split("\0").filter(Boolean).map((source) => [
          source,
          async (args: Record<string, unknown>) => {
            const waiting = now.current.sources.find((s) => s.name === source)?.waiting;
            if (waiting) throw new Error(waiting); // never sent to the server
            const key = JSON.stringify([now.current.version, source, args]);
            if (!now.current.visible) {
              if (last.current.has(key)) return last.current.get(key);
              await new Promise<void>((resolve) => held.current.push(resolve));
            }
            const input = { id: now.current.id, version: now.current.version!, source, args };
            const ready = fresh.current.get(key);
            const work = ready ? Promise.resolve(ready) : now.current.run(input).catch((cause: unknown): RunAnswer => ({ ok: false, error: message(cause) }));
            if (!ready && !opened.current.has(key)) {
              opened.current.add(key);
              const kept = async () => (await new Promise((resolve) => setTimeout(resolve, PATIENCE_MS)), now.current.lastKnown(input).catch(() => null));
              const old = await Promise.race([work.then(() => null), kept()]);
              if (old) {
                void work.then((answer) => {
                  fresh.current.set(key, answer);
                  setTimeout(() => fresh.current.delete(key), HANDOVER_MS);
                  rerun(now.current.queries.filter((q) => q.source === source).map((q) => q.id));
                });
                setStates((s) => ({ ...s, [source]: { fetchedAt: old.fetchedAt, error: null, old: true } }));
                lastBySource.current.set(source, old.data);
                return old.data;
              }
            }
            const answer = await work;
            setStates((s) => ({ ...s, [source]: { fetchedAt: answer.ok ? answer.fetchedAt : (s[source]?.fetchedAt ?? null), error: answer.ok ? null : answer.error } }));
            if (!answer.ok) throw new Error(answer.error); // the library shows its notice and keeps the defaults
            last.current.delete(key); // the newest goes last
            last.current.set(key, answer.data);
            if (last.current.size > KEPT_ANSWERS) last.current.delete(last.current.keys().next().value!); // a search typed letter by letter asks many times
            lastBySource.current.set(source, answer.data);
            return answer.data;
          },
        ]),
      ),
    [names, rerun],
  );

  // Shown again after being hidden: release held calls, and re-run the rest once.
  const wasHidden = useRef(!visible);
  useEffect(() => {
    if (!visible) {
      wasHidden.current = true;
      return;
    }
    if (!wasHidden.current) return;
    wasHidden.current = false;
    const waiting = held.current.splice(0);
    waiting.forEach((resolve) => resolve());
    if (waiting.length < now.current.queries.length) rerun(now.current.queries.map((q) => q.id));
  }, [visible, rerun]);

  // The Renderer starts over (another version is shown): nothing has answered in it yet.
  const drawn = useRef(renderKey);
  useLayoutEffect(() => {
    if (drawn.current !== renderKey) {
      setStates({});
      opened.current.clear();
    }
    drawn.current = renderKey;
  }, [renderKey]);

  // A new version in the same Renderer: a source it declares may now read something else.
  const lastShown = useRef({ version, renderKey });
  useEffect(() => {
    const before = lastShown.current;
    lastShown.current = { version, renderKey };
    if (before.version !== null && version !== before.version && renderKey === before.renderKey && now.current.visible) rerun(now.current.queries.map((q) => q.id));
  }, [version, renderKey, rerun]);

  /** The agent stored new data for these sources: re-run the queries that read them (when shown; showing re-runs anyway). */
  const dataStored = useCallback(
    (stored: string[]) => {
      fresh.current.clear(); // from before the change
      if (now.current.visible) rerun(now.current.queries.filter((q) => stored.includes(q.source)).map((q) => q.id));
    },
    [rerun],
  );

  const lastOf = useCallback((source: string) => lastBySource.current.get(source), []);
  const live = useMemo<Live>(() => ({ sources, queries, states, rerun, runner, visible, last: lastOf }), [sources, queries, states, rerun, visible, lastOf]);
  return { toolProvider, live, dataStored };
}
