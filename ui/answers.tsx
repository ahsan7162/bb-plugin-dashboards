// Values worked out from a source that has not answered yet are not real: an empty list counts to 0, and
// "no failures" reads as good news. While a source has never answered (still loading, failed, or a script
// waiting for approval) the parts that use it say so instead. Which part uses which source comes from the
// parsed program: there, each prop still holds its expression, with a reference to every Query it reads.
import { createContext, useContext, type ReactNode } from "react";
import { isElement, isObject, partsIn, readsOf, type Element, type Known, type Written } from "../ast";
import type { QueryInfo, SourceInfo, SourceState } from "./live";

/** loading, failed: no answer yet, so nothing worked out from it is shown. old: its last answer still shows, and is known to be out of date. */
export type Waiting = "loading" | "failed" | "old";
type Props = Record<string, unknown>;
export type Answers = {
  /** The parsed program's root element. */
  root: unknown;
  /** The Query statements with no answer yet, or an old one; the rest are up to date. */
  waiting: ReadonlyMap<string, { state: Waiting; source: string }>;
};
/** Null once every source is up to date: then nothing here costs anything. */
export const AnswersContext = createContext<Answers | null>(null);
/** Inside a part that uses a source with no answer yet. */
export const WaitingContext = createContext<Waiting | null>(null);
/** Set on such a part's props, beside its own. */
export const WAITING_PROP = "$waiting";

/** In place of a number that is still loading. */
export const Loading = () => (
  <span className="bbd-loading" role="status">
    <span className="bbd-hidden">Loading</span>
  </span>
);

/** A part's line for having nothing to show, which is only true once its sources answered. */
export function None({ children }: { children: ReactNode }) {
  const waiting = useContext(WaitingContext);
  return <p className="bbd-records-none">{waiting === "loading" ? "Loading…" : waiting === "failed" ? "No data yet: its source has not loaded." : children}</p>;
}

/** The queries whose source has no answer in this view, or an old one; null when all are up to date. */
export function waitingQueries(queries: readonly QueryInfo[], sources: readonly SourceInfo[], states: Readonly<Record<string, SourceState>>): Answers["waiting"] | null {
  const waiting = queries.flatMap((q): [string, { state: Waiting; source: string }][] => {
    const now = states[q.source];
    if (now?.fetchedAt != null) return now.old || now.error ? [[q.id, { state: "old", source: q.source }]] : [];
    const failed = Boolean(now?.error) || sources.some((s) => s.name === q.source && s.waiting);
    return [[q.id, { state: failed ? "failed" : "loading", source: q.source }]];
  });
  return waiting.length > 0 ? new Map(waiting) : null;
}

type Field = { safeParse(value: unknown): { success: boolean } } | undefined;
/** The library's components, by name, with their props' schemas. */
export type Components = Record<string, { props?: { shape?: Record<string, Field> } }>;

const isText = (v: unknown) => typeof v === "string" || (isObject(v) && v.k === "Str");
/** What `drawn` was written as: the one of its kind, or of several (a condition's branches) the one whose written-in text it shows. */
function writtenAs(written: unknown, drawn: { typeName: string; props: Props }, known: Known): Written | undefined {
  const kin = partsIn(written, known).filter((w) => w.name === drawn.typeName);
  return kin.find((w) => Object.entries(w.props).every(([key, v]) => !isText(v) || drawn.props[key] === (isObject(v) ? v.v : v))) ?? kin[0];
}

/**
 * The dashboard's evaluated props without what no source has answered: no number, dots or a dash for text, no
 * colour or status word. A part whose showing hangs on one (an "All good" that is only an empty list) gives way
 * to a note that names the source. Everything else is as it was, a number written into the program included.
 */
export function answered(drawn: Props, { root, waiting }: Answers, components: Components): Props {
  const known = new Set(Object.keys(components));
  if (!isElement(root)) return drawn;
  const waits = (reads: string[]): Waiting | null => {
    const states = reads.flatMap((id) => waiting.get(id)?.state ?? []);
    return (["failed", "loading", "old"] as const).find((state) => states.includes(state)) ?? null;
  };
  const value = (now: unknown, written: unknown, field: Field): unknown => {
    if (Array.isArray(now)) {
      const each = Array.isArray(written) && written.length === now.length;
      return each || now.some(isElement) ? now.map((v, i) => value(v, each ? (written as unknown[])[i] : written, undefined)) : now;
    }
    if (isElement(now)) return part(now, writtenAs(written, now, known));
    if (typeof now !== "number" && typeof now !== "string") return now;
    const state = waits(readsOf(written, known));
    if (state === null || state === "old") return now;
    if (typeof now === "number") return null;
    const mark = state === "loading" ? "…" : "—";
    return field === undefined || field.safeParse(mark).success ? mark : undefined;
  };
  const part = (now: Element, written: Written | undefined): unknown => {
    if (written === undefined) return now;
    const chosen = waits(written.chosenBy);
    if (chosen !== null && chosen !== "old") {
      const names = [...new Set(written.chosenBy.flatMap((id) => waiting.get(id)?.source ?? []))].join(", ");
      return { type: "element", typeName: "Empty", props: { title: chosen === "loading" ? "Loading…" : "No data yet", reason: chosen === "loading" ? undefined : `This needs ${names}, which has not loaded.` } };
    }
    return { ...now, props: props(now.typeName, now.props, written.props) };
  };
  const props = (name: string, now: Props, written: Props): Props => {
    const shape = components[name]?.props?.shape ?? {};
    const own = Object.fromEntries(Object.entries(now).map(([key, v]) => [key, value(v, written[key], shape[key])]));
    // A card is out of date when anything in it is.
    const state = waits(Object.keys(now).flatMap((key) => readsOf(written[key], known))) ?? (name === "Card" && waits(readsOf(written, known, true)) === "old" ? "old" : null);
    return state === null ? own : { ...own, [WAITING_PROP]: state };
  };
  return props(root.typeName, drawn, root.props);
}
