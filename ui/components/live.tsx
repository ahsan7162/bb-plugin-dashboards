// Freshness and RefreshButton: when a declared source last answered, and a way to refresh now. They learn
// fetch times, source kinds and the program's queries from the view's LiveContext (ui/live.tsx), not from
// props, so a program cannot make them claim anything.
import { useEffect, useReducer } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { useAskGuard, useLive, useSendToAgent } from "../live";
import { text } from "./bound";

/** "Updated just now", "Updated 1 minute ago", "Updated 3 hours ago". */
export function updatedAgo(at: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 60) return "Updated just now";
  const [n, unit] = seconds < 3600 ? [Math.floor(seconds / 60), "minute"] : seconds < 86_400 ? [Math.floor(seconds / 3600), "hour"] : [Math.floor(seconds / 86_400), "day"];
  return `Updated ${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

/** Re-renders every `ms`, so a relative time moves on without fetching anything; paused while the tab is hidden, caught up when shown. */
export function useTick(ms: number) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const { visible } = useLive();
  useEffect(() => {
    if (!visible) return;
    tick();
    const timer = setInterval(tick, ms);
    return () => clearInterval(timer);
  }, [ms, visible]);
}

/** For the panel's header: how old the oldest thing on screen is; nothing until every source answered or failed. */
export function UpdatedAt() {
  useTick(15_000);
  const { queries, states } = useLive();
  const read = [...new Set(queries.map((q) => q.source))].flatMap((name) => states[name] ?? []);
  const times = read.flatMap((s) => s.fetchedAt ?? []);
  if (times.length === 0) return null;
  const ago = updatedAgo(Math.min(...times), Date.now()).replace("Updated", "updated");
  return <span>{read.some((s) => s.old && !s.error) ? ` · ${ago}, reading again…` : ` · ${ago}`}</span>;
}

export const Freshness = defineComponent({
  name: "Freshness",
  props: z.object({ source: z.string() }),
  description: 'When a declared source last answered and how it refreshes, e.g. Freshness("orders") shows "Updated 2 minutes ago · refreshes itself" or, for an agent source, "· refresh asks the agent".',
  component: ({ props }) => {
    useTick(15_000);
    const { sources, states } = useLive();
    const name = text(props.source);
    const source = sources.find((s) => s.name === name);
    if (source === undefined) return <p className="bbd-freshness">No source named {name}</p>;
    const at = states[name]?.fetchedAt ?? null;
    return (
      <p className="bbd-freshness">
        {at === null ? "Not loaded yet" : updatedAgo(at, Date.now())} · {source.kind === "agent" ? "refresh asks the agent" : (source.waiting ?? "refreshes itself")}
      </p>
    );
  },
});

/** A shape note is cut at this many characters. */
const SHAPE_CAP = 300;

/**
 * The shape of a JSON value, without its values: {rows: [{id: text, total: number}]}. A list shows its first
 * item; deep or long shapes are cut. Lets the agent store a refresh in the shape the program reads without
 * reading the dashboard first.
 */
export function shapeOf(value: unknown): string {
  const shape = (v: unknown, depth: number): string => {
    if (v === null || v === undefined) return "null";
    if (Array.isArray(v)) return v.length === 0 ? "[]" : depth > 3 ? "[…]" : `[${shape(v[0], depth + 1)}]`;
    if (typeof v === "object") {
      if (depth > 3) return "{…}";
      const keys = Object.keys(v);
      const shown = keys.slice(0, 12).map((k) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${shape((v as Record<string, unknown>)[k], depth + 1)}`);
      return `{${shown.join(", ")}${keys.length > 12 ? ", …" : ""}}`;
    }
    return typeof v === "string" ? "text" : typeof v === "number" ? "number" : typeof v === "boolean" ? "true/false" : "null";
  };
  const text = shape(value, 0);
  return text.length <= SHAPE_CAP ? text : `${text.slice(0, SHAPE_CAP - 1)}…`;
}

/** An agent source to refresh: its name, its saved description and the shape of its last answer, when known. */
export type RefreshSource = { name: string; description?: string; shape?: string };

/**
 * The message an agent source's refresh sends; the panel prefixes the dashboard's title and id. It carries
 * what each source holds and the shape it is read in, so the agent can fetch and store it without
 * reading the dashboard; only a source with no known shape points at dashboard_get.
 */
export function refreshMessage(sources: readonly RefreshSource[]): string {
  const about = sources.map((s) => {
    const notes = [s.description && s.description.slice(0, 300), s.shape && `shape ${s.shape}`].filter(Boolean);
    return `"${s.name}"${notes.length > 0 ? ` (${notes.join("; ")})` : ""}`;
  });
  const unknown = sources.some((s) => !s.shape) ? " Keep the shape the program reads (dashboard_get with this id shows it)." : " Keep that shape.";
  return `Refresh the agent source${sources.length === 1 ? "" : "s"} ${about.join(", ")}: get the data again with your tools, then call dashboard_save with this dashboard's id and data: {${sources.map((s) => `"${s.name}": <the new result>`).join(", ")}}.${unknown} Do not change the program.`;
}

export const RefreshButton = defineComponent({
  name: "RefreshButton",
  props: z.object({ label: z.string().optional(), source: z.string().optional() }),
  description:
    'Refreshes data now. RefreshButton() re-runs every query; RefreshButton("Refresh incidents", "incidents") only that source. A file, git or pull request source re-runs at once; an agent source instead asks an agent in the dashboard\'s helper chat to fetch and store it again (a whole agent turn, several model calls).',
  component: ({ props }) => {
    const live = useLive();
    const send = useSendToAgent();
    const wanted = live.sources.filter((s) => props.source === undefined || props.source === null || s.name === text(props.source));
    const agent = wanted.filter((s) => s.kind === "agent");
    const own = new Set(wanted.filter((s) => s.kind !== "agent").map((s) => s.name));
    const ids = live.queries.filter((q) => own.has(q.source)).map((q) => q.id);
    // New data for the agent sources it asked about ends the wait.
    const guard = useAskGuard(agent.map((s) => live.states[s.name]?.fetchedAt ?? "").join(","));
    const click = () => {
      live.rerun(ids);
      if (agent.length === 0) return;
      const message = refreshMessage(agent.map((s) => {
        const last = live.last(s.name);
        return { name: s.name, description: s.description, shape: last === undefined ? undefined : shapeOf(last) };
      }));
      guard.start(send(message, "refresh"));
    };
    return (
      <button type="button" className="bbd-ask" disabled={(ids.length === 0 && agent.length === 0) || guard.busy} aria-busy={guard.busy} onClick={click}>
        <span aria-hidden="true">↻</span>
        {guard.busy ? "Asked the agent…" : text(props.label) || "Refresh"}
      </button>
    );
  },
});
