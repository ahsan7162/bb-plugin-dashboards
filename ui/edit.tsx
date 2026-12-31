// Edit mode, panel chrome over a dashboard: the viewer picks a part of it and changes it by hand (its title, place and
// width, or taking it out: ui/program.ts), or writes what should change, and one message goes to the thread (the
// view's own send, ui/panel.tsx). Nothing is added to the library's schema or the agent's guide.
//
// Screen to program. `editable` is the shipped library with every renderer wrapped once (no DOM added):
// the wrapper puts a React Fragment ref around the component (React 19.3's FragmentInstance, also in bb's
// React) and records, in a registry the view owns, its type, the named statement it came from, its
// evaluated props and its parent part. The Fragment gives its host elements (observeUsing), so their boxes
// and what contains a node. A part's place in the program: from the root part down, each part is found in
// its parent's evaluated props (same object, or equal props when its renderer skipped a redraw), which also
// passes elements that draw nothing of their own (a Tab); the nearest one with a statement id names the
// statement. Its source is cut from the program text with lang-core's tokenizer.
//
// While editing, the dashboard is inert (no pointer, focus or keys reach it, a Frame included) and a layer
// above it holds one transparent button per part that has a box: the pointer finds the innermost (deeper
// parts sit higher), Tab walks them in page order, Enter or a click picks one. Clicks that reach the
// dashboard anyway are stopped there and pick the part they landed on.
import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type FragmentInstance,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import type {} from "react-dom"; // FragmentInstance's methods
import { ArrowLeft, ArrowRight, ChevronRight, ListPlus, RotateCcw, Send, Trash2, X } from "lucide-react";
import { split, tokenize } from "@openuidev/lang-core";
import { isReactiveAssign, type ComponentRenderProps } from "@openuidev/react-lang";
import { ViewStateContext } from "../vendor/dashboard-library.mjs";
import { AnswersContext, WAITING_PROP, WaitingContext, answered, type Answers, type Components, type Waiting } from "./answers";
import { FILTERS } from "./chartfilter";
import { useBound } from "./components/bound";
import { Picker, leaves, tip } from "./kit";
import { library } from "./library";
import { SIZES, TYPE as TYPE_FIELDS, partNames, without, type PartStyle, type PartStyles } from "../parts";
import { move, nameAll, remove, rename, setWidth, textOf, widthsOf, type CardWidth, type Route, type Target } from "./program";
import { Grips, TextStyles, roomOf, textsIn, type Size } from "./restyle";

type Props = Record<string, unknown>;
type Part = { id: string; type: string; statementId?: string; props: Props; parent: string | null; depth: number; fragment: FragmentInstance | null; choice?: Choice };
/** The $variable a filter sets, for a click on a chart (ui/chartfilter.ts). */
type Choice = { name: string; value: unknown; set: (value: unknown) => void };
export type Parts = ReturnType<typeof createParts>;

/** The view's registry of mounted parts. `listen` hears every change while the edit layer is open. */
export function createParts() {
  const map = new Map<string, Part>();
  let changed = () => {};
  return {
    map,
    set(id: string, patch: Partial<Part>) {
      map.set(id, { ...(map.get(id) ?? { id, type: "", props: {}, parent: null, depth: 0, fragment: null }), ...patch });
      changed();
    },
    remove(id: string) {
      map.delete(id);
      changed();
    },
    listen(fn: () => void) {
      changed = fn;
      return () => void (changed = () => {});
    },
  };
}

export const PartsContext = createContext<Parts | null>(null);
// Stable per part (memoized), so a parent's redraw does not redraw children the Renderer skipped.
const ParentContext = createContext<{ id: string; depth: number } | null>(null);

/** The statements theme.parts styles (partNames): the elements of their parts carry data-bbd-part, for its style sheet (parts.ts). */
export const NamesContext = createContext("");
const mark = (el: Element, name: string, on: boolean) => {
  const names = new Set(el.getAttribute("data-bbd-part")?.split(" "));
  names[on ? "add" : "delete"](name);
  if (names.size > 0) el.setAttribute("data-bbd-part", [...names].join(" "));
  else el.removeAttribute("data-bbd-part");
};
const marks = (name: string) => ({ observe: (el: Element) => mark(el, name, true), unobserve: (el: Element) => mark(el, name, false) }) as unknown as ResizeObserver;

const NoAnswers = createContext<Answers | null>(null); // what every part but the root reads, so an answer redraws from the root alone

function useChoice({ value }: Props): Choice | undefined {
  const field = useBound<unknown>(value, "filter", "");
  return isReactiveAssign(value) ? { name: value.target, value: field.value, set: field.setValue } : undefined;
}
const useNone = () => undefined;

function marked(type: string, Comp: (p: ComponentRenderProps) => ReactNode) {
  const useOwnChoice = FILTERS.has(type) ? useChoice : useNone;
  return function Part(p: ComponentRenderProps) {
    const parts = useContext(PartsContext);
    const parent = useContext(ParentContext);
    const id = useId();
    const depth = parent ? parent.depth + 1 : 0;
    const self = useMemo(() => ({ id, depth }), [id, depth]);
    // The root leaves out what no source has answered, for every part under it (ui/answers.tsx).
    const answers = useContext(parent === null ? AnswersContext : NoAnswers);
    const props = useMemo(() => (answers === null ? p.props : (answered(p.props, answers, library.components as Components) as typeof p.props)), [p.props, answers]);
    const waiting = ((props as Props)[WAITING_PROP] as Waiting | undefined) ?? null;
    const choice = useOwnChoice(props as Props);
    useLayoutEffect(() => parts?.set(id, { type, statementId: p.statementId, props, parent: parent?.id ?? null, depth, choice }));
    const own = useRef<FragmentInstance>(null);
    const names = useContext(NamesContext);
    const name = p.statementId !== undefined && names.split(" ").includes(p.statementId) ? p.statementId : null;
    useLayoutEffect(() => {
      const fragment = own.current;
      if (name === null || fragment === null) return;
      const styled = marks(name); // also the elements it draws later
      fragment.observeUsing(styled);
      return () => fragment.unobserveUsing(styled);
    }, [name]);
    const ref = useCallback(
      (fragment: FragmentInstance) => {
        own.current = fragment;
        parts?.set(id, { fragment });
        return () => parts?.remove(id);
      },
      [parts, id],
    );
    return (
      <Fragment ref={ref}>
        <ParentContext.Provider value={self}>
          {/* The library's cards and Kpis draw these states themselves; our number parts ask WaitingContext. */}
          <ViewStateContext.Provider value={waiting === "old" || (waiting === "loading" && type === "Kpi") ? waiting : null}>
            <WaitingContext.Provider value={waiting}><Comp {...p} props={props} /></WaitingContext.Provider>
          </ViewStateContext.Provider>
        </ParentContext.Provider>
      </Fragment>
    );
  };
}

/**
 * The library the view renders with, Edit mode on or off: the same components, schema and functions
 * (toJSONSchema and prompt close over the original), each renderer wrapped once. Parsing and generate.ts
 * use `library` itself.
 */
export const editable: typeof library = {
  ...library,
  components: Object.fromEntries(Object.entries(library.components).map(([name, c]) => [name, { ...c, component: marked(name, c.component as (p: ComponentRenderProps) => ReactNode) }])),
};

/** Wrappers the user does not see as a thing of their own: the root, a Row or Bento of cards, a Tab (Tabs draws it), a Record (RecordList or Board draws it). */
const UNSEEN = new Set(["Dashboard", "Row", "Bento", "Tab", "Record"]);
const selectable = (part: Part) => !UNSEEN.has(part.type) && part.fragment !== null;

/** The part's top-level host elements, through the Fragment's observeUsing (it calls observe on each). */
function nodesOf(fragment: FragmentInstance): Element[] {
  const nodes: Element[] = [];
  const collector = { observe: (node: Element) => void nodes.push(node), unobserve() {} } as unknown as ResizeObserver;
  fragment.observeUsing(collector);
  fragment.unobserveUsing(collector);
  return nodes;
}

/** The deepest selectable part whose elements contain `node`. */
function innermost(parts: Parts, node: Node): Part | null {
  let best: Part | null = null;
  for (const part of parts.map.values()) {
    if (selectable(part) && (best === null || part.depth > best.depth) && nodesOf(part.fragment!).some((n) => n.contains(node))) best = part;
  }
  return best;
}

// ---- What a part is called ----

/** One line of display text: no line breaks, control or direction-changing characters, at most `max` characters. */
const oneLine = (value: string, max: number) => {
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]+/g, " ").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};
const LABELS = ["title", "label", "text", "placeholder", "source"];
const LISTS = ["options", "tabs", "columns", "items", "series"]; // a filter's options, Tabs' tabs, a Table's columns, Kpis' items, a chart's series
const isElement = (value: unknown): value is { type: "element"; typeName: string; statementId?: string; props: Props } =>
  typeof value === "object" && value !== null && (value as { type?: unknown }).type === "element";

/** What the user sees as its name: a title or label, else the first labels of its options, tabs, columns or series. */
export function labelOf(props: Props): string {
  for (const key of LABELS) {
    const value = props[key];
    if ((typeof value === "string" && value.trim() !== "") || typeof value === "number") return oneLine(String(value), 60);
  }
  for (const key of LISTS) {
    const names = (Array.isArray(props[key]) ? (props[key] as unknown[]) : []).flatMap((item) => {
      const fields = (isElement(item) ? item.props : item) as Props | null;
      const name = fields?.label ?? fields?.name;
      return typeof name === "string" && name.trim() !== "" ? [name] : [];
    });
    if (names.length > 0) return oneLine(names.slice(0, 3).join(" / ") + (names.length > 3 ? " / …" : ""), 60);
  }
  return "";
}

/** `Card "Revenue by week"`: the kind, then the label JSON-quoted, so no title can break the line it is in. */
const nameOf = (part: Pick<Part, "type" | "props">) => {
  const label = labelOf(part.props);
  return label ? `${part.type} ${JSON.stringify(label)}` : part.type;
};

/** The part and its parents, root first. */
function chainOf(parts: Parts, id: string): Part[] {
  const chain: Part[] = [];
  for (let part = parts.map.get(id); part; part = part.parent === null ? undefined : parts.map.get(part.parent)) chain.unshift(part);
  return chain;
}

// ---- Where a part is in the program ----

type El = { typeName: string; statementId?: string; props: Props };

/** Equal evaluated values; elements compare on what the Renderer draws from (type, statement, props). */
export function same(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || depth > 64 || Array.isArray(a) !== Array.isArray(b)) return false;
  if (isElement(a) || isElement(b)) return isElement(a) && isElement(b) && a.typeName === b.typeName && a.statementId === b.statementId && same(a.props, b.props, depth + 1);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => same((a as Props)[k], (b as Props)[k], depth + 1));
}

/** The elements below `from` down to the first (depth first) that is `part`; null when none is. */
function pathTo(from: El, part: Part): El[] | null {
  const walk = (value: unknown): El[] | null => {
    if (typeof value !== "object" || value === null) return null;
    if (isElement(value)) {
      if (value.typeName === part.type && value.statementId === part.statementId && (value.props === part.props || same(value.props, part.props))) return [value];
      const below = walk(value.props);
      return below && [value, ...below];
    }
    for (const child of Object.values(value)) {
      const found = walk(child);
      if (found) return found;
    }
    return null;
  };
  return walk(from.props);
}

/** Elements of `type` below `from` that have no statement of their own, in program order. */
function inlineOfType(from: El, type: string): El[] {
  const found: El[] = [];
  const walk = (value: unknown) => {
    if (typeof value !== "object" || value === null) return;
    if (isElement(value)) {
      if (value.statementId) return;
      if (value.typeName === type) found.push(value);
      return walk(value.props);
    }
    Object.values(value).forEach(walk);
  };
  walk(from.props);
  return found;
}

// lang-core's token kinds (a const enum, not exported at run time), as server/validate.ts has them.
const LPAREN = 1;
const IDENT = 16;
const TYPE = 17;

export type Place = {
  /** The named statement the part is written in; null when the program has none for it. */
  statement: string | null;
  source: string;
  /** Written inside a statement rather than being one. */
  inline: boolean;
  /** For a part reached through a list or value statement: the statement that uses it. */
  usedBy?: string;
  /** For an inline part: its place among the parts of its kind written inline under the statement it is drawn in. */
  position?: { n: number; of: number };
};

/** The elements from the root to a part, through those that draw nothing themselves; the parts alone when a step is not found. */
function elementsTo(chain: Part[]): El[] {
  const alone = chain.map((p) => ({ typeName: p.type, statementId: p.statementId, props: p.props }));
  const path: El[] = alone.slice(0, 1);
  for (const part of chain.slice(1)) {
    const below = pathTo(path.at(-1)!, part);
    if (below === null) return alone;
    path.push(...below);
  }
  return path;
}

/** The way from the nearest element with a statement to the last one, by its place in each one's properties. */
function routeOf(path: El[]): Route | undefined {
  const start = path.map((el) => el.statementId !== undefined).lastIndexOf(true);
  if (start === -1) return undefined;
  const steps: Route["steps"] = [];
  for (let i = start; i < path.length - 1; i++) {
    const to = path[i + 1];
    const walk = (value: unknown): Route["steps"] | null => {
      if (value === to) return [];
      if (!Array.isArray(value)) return null;
      for (const [at, item] of value.entries()) {
        const rest = walk(item);
        if (rest) return [{ at, of: value.length }, ...rest];
      }
      return null;
    };
    const found = Object.entries(path[i]!.props).flatMap(([property, value]) => {
      const rest = walk(value);
      return rest ? [[{ argument: argumentOf(path[i]!.typeName, property) }, ...rest]] : [];
    })[0];
    if (found === undefined) return undefined;
    steps.push(...found);
  }
  return { from: path[start]!.statementId!, steps };
}

/** Where part `id` is in `program` (the shown version's text). */
export function placeOf(parts: Parts, id: string, program: string): Place {
  const chain = chainOf(parts, id);
  const target = chain.at(-1)!;
  const path = elementsTo(chain);
  const element = path.at(-1)!;
  const enclosing = [...path].reverse().find((el) => el.statementId) ?? null;

  const statements = new Map(split(tokenize(program)).map((s) => [s.id, s])); // a name given twice: the last one
  const calls = (name: string) => statements.get(name)?.tokens.some((t, i, all) => t.t === TYPE && t.v === target.type && all[i + 1]?.t === LPAREN) ?? false;
  const sourceOf = (name: string | null) => {
    const s = name === null ? undefined : statements.get(name);
    return s?.start !== undefined && s.end !== undefined ? program.slice(s.start, s.end) : "";
  };
  if (enclosing === null) return { statement: null, source: "", inline: true };
  const name = enclosing.statementId!;
  if (enclosing === element) return { statement: name, source: sourceOf(name), inline: false };

  const kin = inlineOfType(enclosing, target.type);
  const n = kin.indexOf(element) + 1;
  const position = n > 0 ? { position: { n, of: kin.length } } : {};
  // Not written in the statement it is drawn under: a list or value statement it uses (cards = [Card(...)]).
  if (!calls(name)) {
    const seen = new Set([name]);
    for (const queue = [name]; queue.length > 0; ) {
      for (const t of statements.get(queue.shift()!)?.tokens ?? []) {
        const ref = t.t === IDENT || t.t === TYPE ? String(t.v) : null;
        if (ref === null || seen.has(ref) || !statements.has(ref)) continue;
        if (calls(ref)) return { statement: ref, source: sourceOf(ref), inline: true, usedBy: name, ...position };
        seen.add(ref);
        queue.push(ref);
      }
    }
  }
  return { statement: name, source: sourceOf(name), inline: true, ...position };
}

// ---- Changing it by hand ----

/** The words of a part its user can write, in the order they are offered. */
const WORDS = { title: "Title", label: "Label", text: "Text", subtitle: "Subtitle", description: "Description" };
type Schema = { $defs?: Record<string, { properties?: object }> };
let schema: Schema | undefined;
/** Where a property stands in a part's call. */
const argumentOf = (type: string, property: string) => Object.keys((schema ??= library.toJSONSchema() as Schema).$defs?.[type]?.properties ?? {}).indexOf(property);

/** Where a part is written, and its words there; null when its program has no one place for it. */
function targetOf(parts: Parts, part: Part, program: string) {
  const { statement, inline, position } = placeOf(parts, part.id, program);
  if (statement === null || (inline && !position)) return null;
  const target: Target = { type: part.type, statement, nth: inline ? position! : null, route: inline ? routeOf(elementsTo(chainOf(parts, part.id))) : undefined };
  const words = Object.entries(WORDS).flatMap(([property, name]) => {
    const at = argumentOf(part.type, property);
    const value = at === -1 ? null : textOf(program, target, at);
    return value === null ? [] : [{ name, at, value, drawn: part.props[property] }];
  });
  if (words.some((w) => w.value !== w.drawn)) return null; // another part than the one on screen, as when a condition chose it
  return { target, words };
}
/** What can be done to a part by hand, each as the program it would give. */
function byHand(parts: Parts, part: Part, program: string) {
  const written = targetOf(parts, part, program);
  if (written === null) return null;
  const { target, words } = written;
  const [earlier, later, without] = [move(program, target, -1), move(program, target, 1), remove(program, target)];
  if (words.length === 0 && !earlier && !later && !without) return null;
  return { target, words, earlier, later, without, widths: widthsOf(program, target) };
}

const named = (parts: Parts, part: Part, program: string) => {
  const written = targetOf(parts, part, program);
  return written && nameAll(program, [written.target]);
};

/** Parts as big as what they say, or laid out by what holds them: their text has a size, they have none. */
const UNSIZED = new Set(["Section", "FilterBar", "Kpi", "Text", "Badge", "LinkOut", "Icon", "Stat", "AskAgent", "RefreshButton", "Freshness", "SearchBox", "Slider", "Toggle", "DateFilter", "Drawer", "Pane", "Tab", "Collapsible", ...FILTERS]);
/** How a part can be sized: where it stands, its row's cards (itself alone elsewhere), and the program that names it, or all of them. */
function sizingOf(parts: Parts, part: Part, program: string) {
  const [el, more] = UNSIZED.has(part.type) ? [] : nodesOf(part.fragment!);
  const alone = el instanceof HTMLElement && more === undefined ? named(parts, part, program) : null;
  if (alone === null) return null;
  const room = roomOf(el as HTMLElement);
  const beside = [...parts.map.values()].filter((p) => p.parent === part.parent && p.fragment !== null);
  const row = room.cells.length === 0 ? [part] : room.cells.flatMap((cell) => beside.find((p) => nodesOf(p.fragment!).some((n) => n.parentElement === cell)) ?? []);
  const targets = row.flatMap((p) => targetOf(parts, p, program)?.target ?? []);
  const all = targets.length === Math.max(1, room.cells.length) ? nameAll(program, targets) : null; // a card made from data has no size of its own: none of the row takes a width
  return { room, row, alone, all: room.wide ? all : null, written: targets.flatMap((t) => (t.nth === null ? [t.statement] : [])) };
}

/** One of a part's words, changed on Enter or when leaving the field. */
function WordField({ name, value, onChange }: { name: string; value: string; onChange: (value: string) => void }) {
  const id = useId();
  const field = {
    id,
    defaultValue: value,
    className: "bbd-ui-field",
    onBlur: ({ currentTarget: el, relatedTarget }: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if ((relatedTarget as HTMLElement | null)?.dataset.cancel !== undefined) return;
      if (el.value.trim() === "") el.value = value;
      else if (el.value !== value) onChange(el.value);
    },
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-semibold">
        {name}
      </label>
      {value.length > 60 || value.includes("\n") ? (
        <textarea rows={4} {...field} />
      ) : (
        <input type="text" {...field} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && field.onBlur({ currentTarget: e.currentTarget, relatedTarget: null } as FocusEvent<HTMLInputElement>)} />
      )}
    </div>
  );
}

// ---- The message ----

export const REQUEST_CAP = 2000;
export const QUOTE_CAP = 1500;

/** A fenced block whose fence is longer than any run of backticks inside, so the body cannot close it. */
function fenced(body: string, info: string): string {
  const longest = Math.max(0, ...[...body.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}${info}\n${body}\n${fence}`;
}

/** One change the user asked for: what they picked, where it is in the program, and what should happen to it. */
export type Draft = { key: string; version: number; kind: string; target: string; within: string[]; place: Place; request: string };
/** Changes one message may hold. */
export const MAX_DRAFTS = 10;

/** `Target: Card "Jobs", the statement jobs.` */
function targetLine(m: Draft): string {
  const { place } = m;
  const statement = place.statement;
  const where =
    statement === null
      ? ", in no statement that could be found"
      : !place.inline
        ? `, the statement ${statement}`
        : `${m.within.length > 0 ? ` in ${m.within.join(" > ")}` : ""}, written inline in statement ${statement}${place.usedBy ? `, which ${place.usedBy} uses` : ""}${place.position && place.position.of > 1 && !place.usedBy ? ` (${m.kind} ${place.position.n} of ${place.position.of} there)` : ""}`;
  return `Target: ${m.target}${where}.`;
}
const sourceLines = ({ statement, source }: Place) =>
  statement === null ? [] : [`Source of ${statement}${source.length > QUOTE_CAP ? ` (first ${QUOTE_CAP} of ${source.length} characters)` : ""}:`, fenced(source.slice(0, QUOTE_CAP), "openui")];
const requestLines = (request: string) => ["Requested change:", fenced(request.trim().slice(0, REQUEST_CAP), "text")];

/**
 * The one message change requests send: which dashboard and version, and for each what was picked and where, its
 * source and the request. A statement several of them are in is quoted once.
 */
export function changeMessage({ dashboard, drafts }: { dashboard: { id: string; title: string; version: number; byHand?: boolean }; drafts: readonly Draft[] }): string {
  // A change can wait while someone saves: then what it quotes is not the program any more.
  const old = drafts.some((d) => d.version !== dashboard.version);
  const about = `dashboard ${JSON.stringify(oneLine(dashboard.title, 200))} (id ${dashboard.id}), version ${dashboard.version}.${old ? " It changed since some of this was written: read the current program with dashboard_get first; the sources quoted here may be older." : dashboard.byHand ? " The user changed it by hand: read the current program with dashboard_get first." : ""}`;
  const [only, second] = drafts;
  if (only !== undefined && second === undefined) {
    return [
      `Change request for ${about}`,
      targetLine(only),
      ...sourceLines(only.place),
      ...requestLines(only.request),
      `Change only this with a dashboard_save patch of ${only.place.statement ?? "the statement that holds it"}; leave the rest unchanged.`,
    ].join("\n");
  }
  const quoted = new Set<string | null>();
  const each = drafts.flatMap((m, i) => {
    const first = !quoted.has(m.place.statement);
    quoted.add(m.place.statement);
    return [`${i + 1}. ${targetLine(m)}`, ...(first ? sourceLines(m.place) : []), ...requestLines(m.request)];
  });
  return [`${drafts.length} change requests for ${about}`, ...each, `Make all ${drafts.length} with one dashboard_save patch; leave the rest unchanged.`].join("\n");
}

// ---- Where the popover goes ----

export type Box = { top: number; left: number; width: number; height: number };
/** The popover's normal width, its distance from the visible area's edges, and from the part (clear of its grips), and the least height it scrolls at: the request and its buttons take about 150 of it. */
export const POPOVER = { width: 320, margin: 8, gap: 14, least: 270 } as const;

/**
 * The popover's place, all in one coordinate space, so that the part and its grips show: under it, else over it, else
 * beside it, else under or over it at the height left there (its content then scrolls, Send and Cancel stay). With no
 * such room it covers the part, not its lower edge when that is in view: a narrow panel has its only grip there.
 * Never past the visible area's sides: it narrows below its normal width when that is narrower.
 */
export function placePopover(part: Box, size: { width: number; height: number }, visible: Box): Box & { maxHeight: number } {
  const { margin, gap, least } = POPOVER;
  const width = Math.max(0, Math.min(size.width, visible.width - 2 * margin));
  const maxHeight = Math.max(0, visible.height - 2 * margin);
  const height = Math.min(size.height, maxHeight);
  const left = Math.min(Math.max(part.left, visible.left + margin), visible.left + visible.width - margin - width);
  const place = { left, width, height, maxHeight };
  const minTop = visible.top + margin;
  const bottom = visible.top + visible.height - margin;
  const maxTop = bottom - height;
  const edge = part.top + part.height;
  const below = edge + gap;
  const above = part.top - gap - height;
  const fits = (top: number) => top >= minTop && top <= maxTop;
  if (fits(below)) return { ...place, top: below };
  if (fits(above)) return { ...place, top: above };
  if (part.top < bottom && edge > minTop) {
    const beside = [part.left + part.width + gap, part.left - gap - width].find((at) => at >= visible.left + margin && at + width <= visible.left + visible.width - margin);
    if (beside !== undefined) return { ...place, left: beside, top: Math.min(Math.max(part.top, minTop), maxTop) };
    const [under, over] = [bottom - below, part.top - gap - minTop];
    const room = Math.max(under, over);
    if (room >= least) return { ...place, height: room, maxHeight: room, top: under >= over ? below : minTop };
    if (edge <= bottom && edge - gap >= minTop + height) return { ...place, top: minTop };
  }
  return { ...place, top: Math.abs(below - maxTop) <= Math.abs(above - minTop) ? maxTop : minTop };
}

/** What of `from` can be seen, in viewport coordinates: the window, cut by every ancestor that clips or scrolls. */
function visibleBox(from: Element): Box {
  let top = 0;
  let left = 0;
  let right = innerWidth;
  let bottom = innerHeight;
  for (let el = from.parentElement; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (!/auto|scroll|hidden|clip|overlay/.test(`${style.overflowX} ${style.overflowY}`)) continue;
    const r = el.getBoundingClientRect(); // its client area: inside the borders, without the scrollbars
    top = Math.max(top, r.top + el.clientTop);
    left = Math.max(left, r.left + el.clientLeft);
    right = Math.min(right, r.left + el.clientLeft + el.clientWidth);
    bottom = Math.min(bottom, r.top + el.clientTop + el.clientHeight);
  }
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/** The kinds of text a part shows itself, not in a part inside it. */
function textsOf(parts: Parts, id: string, point?: { x: number; y: number }) {
  const part = parts.map.get(id);
  if (!part?.fragment) return [];
  const inside = [...parts.map.values()].filter((p) => p.depth > part.depth && selectable(p) && chainOf(parts, p.id).includes(part));
  return textsIn(nodesOf(part.fragment), inside.flatMap((p) => nodesOf(p.fragment!)), point);
}

// ---- The layer over the dashboard ----

type Spot = { id: string; name: string; depth: number; box: Box; first: Element };
const spotKey = (spots: Spot[]) => JSON.stringify(spots.map((s) => [s.id, s.name, s.depth, s.box]));
// What reaches the inert dashboard anyway is stopped before the components' own handlers (React's sit at the root).
const BLOCKED = ["click", "dblclick", "auxclick", "contextmenu", "pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "keydown", "submit"];
const frameLater = (fn: () => void) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(fn) : setTimeout(fn, 16));

export function EditLayer(props: {
  parts: Parts;
  /** The dashboard's wrapper, inert while this is open. */
  content: RefObject<HTMLElement | null>;
  dashboard: { id: string; title: string; version: number; program: string; byHand: boolean };
  /** The sizes and text styles as they show (theme.parts and what was changed since), and what shows others for the moment. */
  styles: PartStyles;
  preview: (styles: PartStyles) => void;
  /**
   * Takes the program a change by hand gives, and the styles when it gives any; the view shows them and keeps them until
   * they are saved. One with the tag of the change before takes its place: the steps of one key are one change.
   */
  change: (program: string, styles?: PartStyles, tag?: string) => void;
  /** Takes back the last change by hand. */
  undo: () => void;
  /** Saves the changes by hand, if any: the version to ask about, or why it could not. */
  save: () => Promise<number | string>;
  /** Changes written but not sent yet; the view keeps them, so leaving Edit mode does not lose them. */
  drafts: readonly Draft[];
  setDrafts: (drafts: Draft[]) => void;
  /** Sends the text to the dashboard's thread; resolves to null when sent, else why not. */
  send: (text: string) => Promise<string | null>;
  onSent: () => void;
}) {
  const { parts, content } = props;
  const layer = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const popup = useCallback((el: HTMLDivElement | null) => {
    popover.current = el;
    const left = leaves(el);
    return () => {
      left();
      popover.current = null;
    };
  }, []);
  const area = useRef<HTMLTextAreaElement>(null);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const headingId = useId();
  const areaId = useId();
  // The program its parts are drawn from: they tell what they are once drawn, so a new one counts from then on.
  const [{ program, styles }, setDrawn] = useState({ program: props.dashboard.program, styles: props.styles });

  // Each selectable part with a box, in page order; boxes relative to the layer.
  const measure = useCallback(() => {
    const origin = layer.current?.getBoundingClientRect();
    if (!origin) return;
    const next = [...parts.map.values()].flatMap((part): Spot[] => {
      if (!selectable(part)) return [];
      const nodes = nodesOf(part.fragment!);
      const rects = nodes.map((n) => n.getBoundingClientRect()).filter((r) => r.width > 0 || r.height > 0);
      if (rects.length === 0) return [];
      const top = Math.min(...rects.map((r) => r.top));
      const left = Math.min(...rects.map((r) => r.left));
      const box = { top: top - origin.top, left: left - origin.left, width: Math.max(...rects.map((r) => r.right)) - left, height: Math.max(...rects.map((r) => r.bottom)) - top };
      return [{ id: part.id, name: nameOf(part), depth: part.depth, box, first: nodes[0]! }];
    });
    next.sort((a, b) => (a.first === b.first ? a.depth - b.depth : a.first.compareDocumentPosition(b.first) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    setSpots((before) => (spotKey(before) === spotKey(next) ? before : next));
  }, [parts]);

  // Measured now, then again after anything that can move a part: a part drawn, resized, scrolled or the window resized.
  useLayoutEffect(() => {
    measure();
    let waiting = false;
    const later = () => {
      if (waiting) return;
      waiting = true;
      frameLater(() => {
        waiting = false;
        measure();
      });
    };
    const stop = parts.listen(later);
    const resized = new ResizeObserver(later);
    const mutated = new MutationObserver(later);
    if (content.current) {
      resized.observe(content.current);
      mutated.observe(content.current, { childList: true, subtree: true });
    }
    addEventListener("resize", later);
    document.addEventListener("scroll", later, true);
    return () => {
      stop();
      resized.disconnect();
      mutated.disconnect();
      removeEventListener("resize", later);
      document.removeEventListener("scroll", later, true);
    };
  }, [measure, parts, content]);

  const toText = useRef(false); // the user picked a part: on to the text
  const [kind, setKind] = useState<string | null>(null); // the kind of its text whose look shows
  const pick = useCallback(
    (id: string, point?: { x: number; y: number }) => {
      toText.current = true;
      setPicked(id);
      setProblem(null);
      setKind((point && textsOf(parts, id, point).find((t) => t.hit)?.kind) ?? null);
    },
    [parts],
  );

  useEffect(() => {
    const el = content.current;
    if (!el) return;
    const block = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      const part = e.type === "click" && e.target instanceof Node ? innermost(parts, e.target) : null;
      if (part) pick(part.id, { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY });
    };
    for (const type of BLOCKED) el.addEventListener(type, block, true);
    return () => {
      for (const type of BLOCKED) el.removeEventListener(type, block, true);
    };
  }, [content, parts, pick]);

  // While a part is dragged its elements are marked with the names they will have; what does not get them loses the marks.
  const [dragging, setDragging] = useState(false);
  const early = useRef<{ el: Element; name: string }[]>([]);
  const settleMarks = useCallback(() => {
    const names = partNames(props.styles).split(" ");
    for (const { el, name } of early.current.splice(0)) {
      if (!names.includes(name) || ![...parts.map.values()].some((p) => p.statementId === name && p.fragment !== null && nodesOf(p.fragment).includes(el))) mark(el, name, false);
    }
  }, [parts, props.styles]);

  // A part moved or named by hand is drawn by another component than before: the same one is picked again, focus stays put.
  const moved = useRef<(Part & { scroll?: true }) | null>(null);
  useLayoutEffect(() => {
    settleMarks();
    setDrawn({ program: props.dashboard.program, styles: props.styles });
    measure(); // a style moves parts without a change to the page's elements
    const was = moved.current;
    if (was === null) return;
    const now = [...parts.map.values()].filter((p) => selectable(p) && p.type === was.type && p.statementId === was.statementId && nameOf(p) === nameOf(was));
    moved.current = null;
    setPicked((id) => (now.some((p) => p.id === id) ? id : now.length === 1 ? now[0]!.id : null));
    if (now.length === 1 && was.scroll) nodesOf(now[0]!.fragment!)[0]?.scrollIntoView?.({ block: "nearest" });
  }, [parts, props.dashboard.program, props.styles, measure, settleMarks]);
  useEffect(() => {
    if (toText.current) area.current?.focus();
    toText.current = false;
  }, [picked]);

  const part = picked === null ? undefined : parts.map.get(picked);
  const hand = useMemo(() => (part ? byHand(parts, part, program) : null), [parts, part, program]);
  const sizing = useMemo(() => (part ? sizingOf(parts, part, program) : null), [parts, part, program]);
  const spot = spots.find((s) => s.id === picked);

  // The popover stays in the visible part of the panel (placePopover): placed after every render, and
  // again when the panel scrolls, the window resizes or the popover itself grows (the text area, a line).
  const placeNow = useRef(() => {});
  placeNow.current = () => {
    const pop = popover.current;
    if (!pop || !layer.current) return;
    const origin = layer.current.getBoundingClientRect();
    const box = spot?.box ?? { top: 0, left: 0, width: 0, height: 0 };
    const at = { top: origin.top + box.top, left: origin.left + box.left, width: box.width, height: box.height };
    const visible = visibleBox(layer.current);
    const bar = layer.current.closest("[data-bbd-view]")?.parentElement?.querySelector("[data-bbd-hand]")?.getBoundingClientRect().top; // never under the unsaved changes (ui/panel.tsx)
    if (bar !== undefined) visible.height = Math.min(visible.height, Math.max(0, bar - visible.top));
    pop.style.width = `${placePopover(at, { width: POPOVER.width, height: 0 }, visible).width}px`; // first: it changes the height
    const scroller = pop.firstElementChild!;
    const place = placePopover(at, { width: POPOVER.width, height: pop.offsetHeight + scroller.scrollHeight - scroller.clientHeight }, visible);
    pop.style.maxHeight = `${place.maxHeight}px`;
    pop.style.top = `${place.top - origin.top}px`;
    pop.style.left = `${place.left - origin.left}px`;
    pop.style.transformOrigin = place.top < at.top ? "50% 100%" : "50% 0"; // it grows out of the part
  };
  useLayoutEffect(() => placeNow.current());
  const open = part !== undefined;
  useEffect(() => {
    if (!open) return;
    const again = () => placeNow.current();
    const grown = new ResizeObserver(again);
    if (popover.current) grown.observe(popover.current);
    addEventListener("resize", again);
    document.addEventListener("scroll", again, true);
    return () => {
      grown.disconnect();
      removeEventListener("resize", again);
      document.removeEventListener("scroll", again, true);
    };
  }, [open]);

  const close = (to = picked) => {
    setPicked(null);
    setProblem(null);
    setText("");
    if (to !== null) Array.from(layer.current?.querySelectorAll<HTMLElement>("[data-part]") ?? []).find((b) => b.dataset.part === to)?.focus();
  };
  // From the popover or a part's button: while a part is picked, Escape only closes the popover.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "z" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !(e.target as HTMLElement).matches("input, textarea")) {
      e.preventDefault();
      if (picked !== null) close();
      return props.undo();
    }
    if (e.key !== "Escape" || picked === null) return;
    e.preventDefault(); // the next Escape, on the view, leaves Edit mode
    e.stopPropagation();
    close();
  };

  const request = text.trim();
  const { drafts, setDrafts } = props;
  const full = drafts.length >= MAX_DRAFTS;
  /** What the popover holds, as a change: none without a part or words. */
  const draft = (version = props.dashboard.version): Draft[] => {
    if (!part || request === "") return [];
    const chain = chainOf(parts, part.id).filter(selectable);
    const key = `${Date.now()}-${drafts.length}`;
    return [{ key, version, kind: part.type, target: nameOf(part), within: chain.slice(0, -1).map(nameOf), place: placeOf(parts, part.id, program), request }];
  };
  const add = () => {
    setDrafts([...drafts, ...draft()]);
    close();
  };
  const send = async () => {
    if (drafts.length + draft().length === 0 || busy) return;
    setBusy(true);
    // What was changed by hand is saved first: the agent changes the saved program, and the message quotes it.
    const version = await props.save();
    const why = typeof version === "string" ? version : await props.send(changeMessage({ dashboard: { ...props.dashboard, version }, drafts: [...drafts, ...draft(version)] }));
    setBusy(false);
    if (why === null) {
      setDrafts([]);
      props.onSent();
    } else setProblem(why);
  };

  /** Shows a change made by hand; `at`, the part to pick again when it moved. */
  const apply = (next: string | null, at: Part | null = null) => {
    if (next === null || busy) return false;
    moved.current = at && { ...at, scroll: true };
    props.change(next);
    return true;
  };

  /** The styles a size gives, with the program that names what they style. */
  const sized = ({ widths, height }: Size) => {
    const { program: next, names } = widths ? sizing!.all! : sizing!.alone;
    const own = names[widths ? sizing!.row.indexOf(part!) : 0]!;
    const with_ = height === undefined ? { ...styles } : without(styles, sizing!.written, ["height"]); // a row is as high as the last height given in it
    if (widths) names.forEach((name, i) => (with_[name] = { ...with_[name], width: widths[i] }));
    if (height !== undefined) with_[own] = { ...with_[own], height };
    return { program: next, styles: with_, names, own };
  };
  const show = (size: Size | null) => {
    setDragging(size !== null);
    if (size === null) {
      settleMarks();
      props.preview(styles);
    } else {
      const next = sized(size);
      const members = size.widths ? sizing!.row : [part!];
      if (early.current.length === 0) early.current = members.flatMap((p, i) => nodesOf(p.fragment!).map((el) => ({ el, name: next.names[i]! })));
      for (const { el, name } of early.current) mark(el, name, true);
      props.preview(next.styles);
    }
    measure();
  };
  const resize = (size: Size, stepped: boolean) => {
    const next = sized(size);
    setDragging(false);
    if (busy) return show(null);
    moved.current = { ...part!, statementId: next.own };
    props.change(next.program, next.styles, stepped ? `size ${next.own}` : undefined);
  };
  const custom = part?.statementId === undefined ? undefined : styles[part.statementId]?.width;
  const rowSized = sizing?.written.filter((name) => SIZES.some((side) => styles[name]?.[side] !== undefined)) ?? [];

  // Its text, for itself or, when it is made from data, for the nearest part around it that is written once.
  const owner = useMemo(() => {
    for (const p of part ? chainOf(parts, part.id).filter(selectable).reverse() : []) {
      const its = named(parts, p, program);
      if (its) return { part: p, program: its.program, name: its.names[0]! };
    }
    return null;
  }, [parts, part, program]);
  const texts = useMemo(() => (part ? textsOf(parts, part.id).filter((t) => t.kind !== "" || owner?.part === part) : []), [parts, part, owner, styles]);
  const styleKey = (of: string, everywhere: boolean) => `${everywhere ? "" : owner!.name}${of && "."}${of}`;
  const restyle = (of: string, everywhere: boolean, patch: PartStyle | null) => {
    if (busy) return;
    const key = styleKey(of, everywhere);
    const gone = patch === null ? [...TYPE_FIELDS] : TYPE_FIELDS.filter((field) => field in patch && patch[field] === undefined);
    const next = without({ ...styles, [key]: { ...styles[key], ...patch } }, [key], gone);
    if (!everywhere) moved.current = { ...part!, statementId: owner!.part === part ? owner!.name : part!.statementId };
    props.change(everywhere ? program : owner!.program, next, `text ${key} ${Object.keys(patch ?? {}).join()}`);
  };

  const crumbs = part ? chainOf(parts, part.id).filter(selectable) : [];
  return (
    <div
      ref={layer}
      className="bbd-edit-layer"
      onPointerOver={(e) => setHover((e.target as HTMLElement).closest<HTMLElement>("[data-part]")?.dataset.part ?? null)}
      onPointerLeave={() => setHover(null)}
      onKeyDown={onKeyDown}
    >
      {spots.map((s) => (
        <button
          key={s.id}
          type="button"
          className="bbd-spot"
          data-part={s.id}
          data-hover={hover === s.id ? "" : undefined}
          aria-label={s.name}
          aria-haspopup="dialog"
          aria-expanded={picked === s.id}
          style={{ ...s.box, zIndex: s.depth + 1 }}
          onClick={(e) => pick(s.id, { x: e.clientX, y: e.clientY })}
        />
      ))}
      {part && spot && sizing && !busy && <Grips room={sizing.room} area={spot.box} widths={sizing.all !== null} show={show} done={resize} />}
      {drafts.length > 0 && (
        <div role="region" aria-label="Changes to send" className="bbd-ui-bar sticky top-2 mx-auto pl-1.5!" style={{ zIndex: 999 }}>
          <ol className="contents">
            {drafts.map((d, i) => (
              <li key={d.key} className="flex h-7 max-w-60 items-center gap-0.5 rounded-lg bg-muted pl-2.5" data-tip={`${d.target}: ${d.request}`}>
                <span className="truncate">
                  {i + 1}. {d.target}: {d.request}
                </span>
                <button type="button" className="bbd-ui-btn bbd-ui-square bbd-ui-danger" aria-label={`Take out change ${i + 1}`} onClick={() => setDrafts(drafts.filter((x) => x !== d))}>
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          <button type="button" className="bbd-ui-btn bbd-ui-main" disabled={busy} onClick={() => void send()}>
            <Send aria-hidden="true" />
            {busy ? "Sending…" : drafts.length === 1 ? "Send 1 change" : `Send ${drafts.length} changes`}
          </button>
          {problem && !part && (
            <p role="alert" className="w-full pb-1 text-destructive">
              {problem}
            </p>
          )}
        </div>
      )}
      {part && (
        <div ref={popup} role="dialog" aria-labelledby={headingId} className="bbd-ui-pop absolute flex flex-col" style={{ zIndex: 1000, visibility: dragging ? "hidden" : undefined }}>
          {/* Capped to the visible area: this part scrolls, the request and its buttons below stay in view. */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 pb-3">
            <p id={headingId} className="text-[13.5px] font-semibold">
              {nameOf(part)}
            </p>
            {crumbs.length > 1 && (
              <nav aria-label="Where it is" className="-mt-2!">
                <ol className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                  {crumbs.map((c, i) => (
                    <li key={c.id} className="flex items-center gap-1">
                      {i > 0 && <ChevronRight size={11} aria-hidden="true" className="opacity-60" />}
                      {c.id === part.id ? (
                        <span aria-current="location" className="text-foreground">
                          {nameOf(c)}
                        </span>
                      ) : (
                        <button type="button" className="bbd-ui-link text-left" onClick={() => pick(c.id)}>
                          {nameOf(c)}
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
              </nav>
            )}
            {hand ? (
              <div role="group" aria-label="Change it yourself" className="space-y-3">
                {hand.words.map((w) => (
                  <WordField key={`${part.id} ${w.at}`} name={w.name} value={w.value} onChange={(value) => apply(rename(program, hand.target, w.at, value))} />
                ))}
                <div className="flex flex-wrap items-center gap-0.5">
                  {/* Not disabled at an end: the button keeps the focus while the part moves. */}
                  <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label="Earlier" aria-disabled={!hand.earlier} {...tip("Move it before what comes before it")} onClick={() => apply(hand.earlier, part)}>
                    <ArrowLeft aria-hidden="true" />
                  </button>
                  <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label="Later" aria-disabled={!hand.later} {...tip("Move it after what comes next")} onClick={() => apply(hand.later, part)}>
                    <ArrowRight aria-hidden="true" />
                  </button>
                  {(hand.widths || rowSized.length > 0) && <span className="bbd-ui-divider" aria-hidden="true" />}
                  {hand.widths && (
                    <Picker aria-label="Width" className="mx-1 w-36" value={custom === undefined ? (hand.widths.now ?? "") : "custom"} onChange={(e) => e.target.value !== "custom" && !busy && props.change(setWidth(program, hand.target, e.target.value as CardWidth) ?? program, without(styles, sizing?.written ?? [], ["width"]))}>
                      {custom !== undefined && <option value="custom">{`${Math.round(custom)}% width`}</option>}
                      {hand.widths.now === null && <option value="">Width</option>}
                      {[...new Set([...hand.widths.options, ...(hand.widths.now ? [hand.widths.now] : [])])].map((w) => (
                        <option key={w} value={w}>
                          {`${w[0]!.toUpperCase()}${w.slice(1).replace("-", " ")} width`}
                        </option>
                      ))}
                    </Picker>
                  )}
                  {rowSized.length > 0 && (
                    <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label="Reset size" {...tip("Back to the size it had before it was dragged, with its row")} onClick={() => !busy && props.change(program, without(styles, rowSized, [...SIZES]))}>
                      <RotateCcw aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" className="bbd-ui-btn bbd-ui-square bbd-ui-danger ml-auto" aria-label="Remove" aria-disabled={!hand.without} {...tip("Take it out of the dashboard")} onClick={() => apply(hand.without) && close(crumbs.at(-2)?.id)}>
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground">It is made from data or used in several places, so it cannot be changed by hand. Ask for the change:</p>
            )}
            {texts.length > 0 && (
              <div className="border-t border-border pt-3">
                <TextStyles texts={texts} kind={kind} setKind={setKind} here={owner && (owner.part === part ? "Only here" : `In ${nameOf(owner.part)}`)} styleOf={(of, everywhere) => styles[styleKey(of, everywhere)]} change={restyle} />
              </div>
            )}
          </div>
          <div className="shrink-0 border-t border-border p-4 pt-3">
            <label htmlFor={areaId} className="block font-semibold">
              What should change?
            </label>
            <textarea
              ref={area}
              id={areaId}
              rows={2}
              maxLength={REQUEST_CAP}
              className="bbd-ui-field mt-1.5"
              placeholder="Tell an agent in your own words"
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, REQUEST_CAP))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
              }}
            />
            {text.length >= REQUEST_CAP - 200 && (
              <p className="mt-1 text-right text-muted-foreground" aria-live="polite">
                {text.length} / {REQUEST_CAP} characters
              </p>
            )}
            {problem && (
              <p role="alert" className="mt-1.5 text-destructive">
                {problem}
              </p>
            )}
            <div className="mt-3 flex justify-end gap-1.5">
              <button type="button" className="bbd-ui-btn" data-cancel="" onClick={() => close()}>
                {request === "" ? "Close" : "Cancel"}
              </button>
              <button type="button" className="bbd-ui-btn bbd-ui-lined" disabled={request === "" || busy || full} {...tip(full ? `One message holds ${MAX_DRAFTS} changes: send these first` : "Keep this one and pick another part; Send then sends them together")} onClick={add}>
                <ListPlus aria-hidden="true" />
                Add another
              </button>
              <button type="button" className="bbd-ui-btn bbd-ui-main" disabled={request === "" || busy || full} onClick={() => void send()}>
                <Send aria-hidden="true" />
                {busy ? "Sending…" : drafts.length > 0 ? `Send all ${drafts.length + 1}` : "Send"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
