// Values worked out from a source that has not answered yet are not real: an empty list counts to 0, and
// "no failures" reads as good news. While a source has never answered (still loading, failed, or a script
// waiting for approval) the parts that use it say so instead. Which part uses which source comes from the
// parsed program: there, each prop still holds its expression, with a reference to every Query it reads.
import { createContext, useContext, type ReactNode } from "react";
import type { QueryInfo, SourceInfo, SourceState } from "./live";

export type Waiting = "loading" | "failed";
type Props = Record<string, unknown>;
/** A part as written: its props before evaluation, and the Query statements its place depends on (a condition, a list it is made from). */
type Written = { name: string; props: Props; chosenBy: string[] };
export type Answers = {
  /** The parsed program's root element. */
  root: unknown;
  /** The Query statements with no answer yet; the rest have one. */
  waiting: ReadonlyMap<string, { state: Waiting; source: string }>;
};
/** Null once every source has answered: then nothing here costs anything. */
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

/** The queries whose source has not answered in this view, or null when all have. */
export function waitingQueries(queries: readonly QueryInfo[], sources: readonly SourceInfo[], states: Readonly<Record<string, SourceState>>): Answers["waiting"] | null {
  const waiting = queries.flatMap((q) => {
    const state = states[q.source];
    if (state?.fetchedAt != null) return [];
    const failed = Boolean(state?.error) || sources.some((s) => s.name === q.source && s.waiting);
    return [[q.id, { state: failed ? "failed" : "loading", source: q.source } as const] as const];
  });
  return waiting.length > 0 ? new Map(waiting) : null;
}

const isObject = (v: unknown): v is Props => typeof v === "object" && v !== null;
const isElement = (v: unknown): v is { type: "element"; typeName: string; props: Props } => isObject(v) && v.type === "element";

type Field = { safeParse(value: unknown): { success: boolean } } | undefined;
/** The library's components, by name. */
export type Known = Record<string, { props?: { shape?: Record<string, Field> } }>;

/** A component inside an expression; a built-in such as @Sum is a Comp too, but not a known one. */
const isPart = (v: Props, known: Known) => v.k === "Comp" && String(v.name) in known;

/** The Query statements an expression reads, not looking into the parts it holds: those have their own. */
export function readsOf(value: unknown, known: Known, found: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => readsOf(v, known, found));
  else if (isObject(value) && !isElement(value) && !isPart(value, known)) {
    if (value.k === "RuntimeRef" && value.refType === "query") found.push(String(value.n));
    else Object.values(value).forEach((v) => readsOf(v, known, found));
  }
  return found;
}

/** Every part an expression can give, each with the queries that decide whether it shows. */
export function partsIn(value: unknown, known: Known, by: string[] = []): Written[] {
  if (Array.isArray(value)) return value.flatMap((v) => partsIn(v, known, by));
  if (!isObject(value)) return [];
  if (isElement(value)) return [{ name: value.typeName, props: value.props, chosenBy: by }];
  if (isPart(value, known)) return [{ name: String(value.name), props: (value.mappedProps as Props | undefined) ?? {}, chosenBy: by }];
  // A condition or a list: what holds no part decides about what does. mappedProps repeats args.
  const branches = Object.entries(value).filter(([key]) => key !== "mappedProps").flatMap(([, v]) => (Array.isArray(v) ? v : [v]));
  const deciding = branches.filter((v) => partsIn(v, known).length === 0).flatMap((v) => readsOf(v, known));
  return branches.flatMap((v) => partsIn(v, known, [...by, ...deciding]));
}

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
export function answered(drawn: Props, { root, waiting }: Answers, known: Known): Props {
  if (!isElement(root)) return drawn;
  const waits = (reads: string[]): Waiting | null => {
    const states = reads.flatMap((id) => waiting.get(id)?.state ?? []);
    return states.length === 0 ? null : states.includes("failed") ? "failed" : "loading";
  };
  const value = (now: unknown, written: unknown, field: Field): unknown => {
    if (Array.isArray(now)) {
      const each = Array.isArray(written) && written.length === now.length;
      return each || now.some(isElement) ? now.map((v, i) => value(v, each ? (written as unknown[])[i] : written, undefined)) : now;
    }
    if (isElement(now)) return part(now, writtenAs(written, now, known));
    if (typeof now !== "number" && typeof now !== "string") return now;
    const state = waits(readsOf(written, known));
    if (state === null) return now;
    if (typeof now === "number") return null;
    const mark = state === "loading" ? "…" : "—";
    return field === undefined || field.safeParse(mark).success ? mark : undefined;
  };
  const part = (now: { type: "element"; typeName: string; props: Props }, written: Written | undefined): unknown => {
    if (written === undefined) return now;
    const chosen = waits(written.chosenBy);
    if (chosen !== null) {
      const names = [...new Set(written.chosenBy.flatMap((id) => waiting.get(id)?.source ?? []))].join(", ");
      return { type: "element", typeName: "Empty", props: { title: chosen === "loading" ? "Loading…" : "No data yet", reason: chosen === "loading" ? undefined : `This needs ${names}, which has not loaded.` } };
    }
    return { ...now, props: props(now.typeName, now.props, written.props) };
  };
  const props = (name: string, now: Props, written: Props): Props => {
    const shape = known[name]?.props?.shape ?? {};
    const own = Object.fromEntries(Object.entries(now).map(([key, v]) => [key, value(v, written[key], shape[key])]));
    const state = waits(Object.keys(now).flatMap((key) => readsOf(written[key], known)));
    return state === null ? own : { ...own, [WAITING_PROP]: state };
  };
  return props(root.typeName, drawn, root.props);
}
