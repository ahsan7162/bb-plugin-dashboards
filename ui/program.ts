// Changing a dashboard's program by hand, without the agent: rename a part, move it, set its width, take it out
// (Edit mode, ui/edit.tsx). The program is taken apart into its statements and brackets and put together again with
// only the changed pieces different, so everything else stays as it was written, character for character. What cannot
// be done safely gives null: a part made from data (@Each), chosen by a condition, or used in two places.
import { split, tokenize } from "@openuidev/lang-core";

type Item = { parts: (string | Group)[] };
/** A call, a list, an object or a parenthesis. gaps: the text before the first item, between each two (their comma included) and after the last. */
type Group = { name: string; open: string; close: string; items: Item[]; gaps: string[] };
type Statement = { id: string; head: string; value: Item };
type Program = { pieces: (string | Statement)[]; statements: Map<string, Statement> };

const CLOSES: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const isGroup = (p: string | Group): p is Group => typeof p !== "string";

/** Where a string or comment that starts at `i` ends, as lang-core's tokenizer has it; `i` itself when there is none. */
function skip(text: string, i: number): number {
  const c = text[i]!;
  if (c === '"' || c === "'") {
    let j = i + 1;
    while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
    return Math.min(j + 1, text.length);
  }
  if (c === "#" || (c === "/" && text[i + 1] === "/")) {
    const end = text.indexOf("\n", i);
    return end === -1 ? text.length : end;
  }
  return i;
}

/** The expression in `text` from `from`, up to a comma or closing bracket of its surroundings; a gap is white space or a comment. */
function readItem(text: string, from: number): { item: Item; end: number } {
  const parts: Item["parts"] = [];
  let raw = "";
  let i = from;
  while (i < text.length && !/[,)\]}]/.test(text[i]!)) {
    const past = skip(text, i);
    if (past > i) {
      raw += text.slice(i, past);
      i = past;
      continue;
    }
    const c = text[i]!;
    if (!(c in CLOSES)) {
      raw += c;
      i++;
      continue;
    }
    const name = c === "(" ? (/@?[A-Za-z_][A-Za-z0-9_]*[ \t]*$/.exec(raw)?.[0] ?? "") : "";
    if (raw.length > name.length) parts.push(raw.slice(0, raw.length - name.length));
    raw = "";
    const group: Group = { name, open: c, close: CLOSES[c]!, items: [], gaps: [] };
    i++;
    const space = () => {
      const from = i;
      while (i < text.length && /\s/.test(text[i]!)) i++;
      return text.slice(from, i);
    };
    let gap = space();
    while (i < text.length && text[i] !== group.close) {
      const inside = readItem(text, i);
      if (inside.end === i && text[i] !== ",") break; // a bracket that closes nothing: not a program that was saved
      i = inside.end;
      const { parts: own } = inside.item;
      const last = own.at(-1);
      let after = "";
      if (typeof last === "string") {
        after = /\s*$/.exec(last)![0]; // before a comma or bracket: a gap, not the item's own
        own.splice(-1, 1, ...(last.length > after.length ? [last.slice(0, last.length - after.length)] : []));
      }
      group.items.push(inside.item);
      group.gaps.push(gap);
      gap = after;
      if (text[i] === ",") {
        i++;
        gap += `,${space()}`;
      }
    }
    group.gaps.push(gap);
    i++;
    parts.push(group);
  }
  if (raw !== "") parts.push(raw);
  return { item: { parts: parts.filter((p) => p !== "") }, end: i };
}

const write = (p: string | Group | Item): string => {
  if (typeof p === "string") return p;
  if ("parts" in p) return p.parts.map(write).join("");
  return p.name + p.open + p.items.map((item, i) => p.gaps[i] + write(item)).join("") + p.gaps.at(-1) + p.close;
};

export function read(text: string): Program {
  const pieces: Program["pieces"] = [];
  const statements: Program["statements"] = new Map();
  let at = 0;
  for (const s of split(tokenize(text))) {
    if (s.start === undefined || s.end === undefined || s.start < at) continue;
    const source = text.slice(s.start, s.end);
    const head = /^[^=]*=[ \t]*/.exec(source)?.[0] ?? "";
    const { item, end } = readItem(source, head.length);
    const last = item.parts.at(-1);
    const note = item.parts.length > 1 && typeof last === "string" && /^\s*((#|\/\/).*)?$/.test(last) ? (item.parts.pop() as string) : ""; // a comment after it
    const statement = { id: s.id, head, value: item };
    pieces.push(text.slice(at, s.start), statement, note + source.slice(end));
    statements.set(s.id, statement); // a name given twice: the last one
    at = s.end;
  }
  pieces.push(text.slice(at));
  return { pieces, statements };
}
export const print = (p: Program) => p.pieces.map((x) => (typeof x === "string" ? x : x.head + write(x.value))).join("");

/** The item is this one call or list, nothing around it. */
const only = (item: Item): Group | null => (item.parts.length === 1 && isGroup(item.parts[0]!) ? item.parts[0] : null);
const nameIn = (item: Item): string | null => (item.parts.length === 1 && typeof item.parts[0] === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(item.parts[0].trim()) ? item.parts[0].trim() : null);
const isCall = (g: Group | null, name: string) => g !== null && g.open === "(" && g.name.trim() === name;
const isList = (g: Group | null) => g !== null && g.open === "[" && g.name === "";

function* groupsIn(item: Item): Generator<Group> {
  for (const p of item.parts)
    if (isGroup(p)) {
      yield p;
      for (const inside of p.items) yield* groupsIn(inside);
    }
}

/** The call an item is, written there or in the statement it names. */
function callOf(program: Program, item: Item): Group | null {
  const name = nameIn(item);
  const statement = name === null ? undefined : program.statements.get(name);
  return only(statement ? statement.value : item);
}

/** The statements each statement names. */
const reads = (s: Statement, program: Program) => {
  const tokens = tokenize(write(s.value));
  return tokens.flatMap((t, i) => {
    const name = t.t === 16 || t.t === 17 || t.t === 18 ? String(t.v) : null; // Ident, Type, StateVar
    const field = tokens[i - 1]?.t === 19 || (tokens[i + 1]?.t === 8 && (tokens[i - 1]?.t === 5 || tokens[i - 1]?.t === 7)); // .name, {name: …}
    return name !== null && !field && program.statements.has(name) ? [name] : [];
  });
};

/** A part of the dashboard in its program: the statement it is, or the nth of `of` calls of its kind in one. */
export type Target = { type: string; statement: string; nth: { n: number; of: number } | null; route?: Route };
/** The way to a part from the part whose statement it is in: by turns a place among a call's arguments and, in a list, a place among so many. */
export type Route = { from: string; steps: ({ argument: number } | { at: number; of: number })[] };
type Found = { call: Group; item: Item; list: Group; index: number; inside: Group | null };

/** The list a value stands in, and the call that list belongs to; null when it stands nowhere, or in several places. */
function placeIn(program: Program, isIt: (item: Item) => boolean): Omit<Found, "call"> | null {
  const found: Omit<Found, "call">[] = [];
  const walk = (item: Item, inside: Group | null) => {
    for (const g of item.parts.filter(isGroup)) {
      g.items.forEach((x, index) => {
        if (isIt(x)) found.push({ item: x, list: g, index, inside });
        walk(x, g);
      });
    }
  };
  for (const s of new Set(program.statements.values())) walk(s.value, null);
  const place = found.length === 1 ? found[0]! : null;
  if (place === null || !isList(place.list)) return null;
  if (place.inside !== null) return place;
  // cards = [...]: the list is a statement of its own; the call that uses it holds it.
  const own = [...program.statements.values()].find((s) => only(s.value) === place.list);
  const user = own && usedOnce(program, own.id) ? [...program.statements.values()].flatMap((s) => [...groupsIn(s.value)]).find((g) => g.items.some((x) => nameIn(x) === own.id)) : undefined;
  return { ...place, inside: user ?? null };
}
const usedOnce = (program: Program, id: string) => [...new Set(program.statements.values())].flatMap((s) => reads(s, program)).filter((n) => n === id).length === 1;

function find(program: Program, target: Target): Group | null {
  const statement = program.statements.get(target.statement);
  if (!statement) return null;
  if (target.nth === null) return isCall(only(statement.value), target.type) ? only(statement.value) : null;
  const there = target.route && follow(program, target.route);
  if (there && isCall(there, target.type)) return there;
  const calls = [...groupsIn(statement.value)].filter((g) => isCall(g, target.type));
  return calls.length === target.nth.of ? calls[target.nth.n - 1]! : null; // fewer or more: made in a loop, or one of several branches
}
/** Null once a step is not written as what it gave: made in a loop, chosen by a condition. */
function follow(program: Program, { from, steps }: Route): Group | null {
  let group = callOf(program, { parts: [from] });
  for (const step of steps) {
    if (group === null || ("argument" in step ? group.open !== "(" || group.name.trim().startsWith("@") : !isList(group) || group.items.length !== step.of)) return null;
    const item: Item | undefined = group.items["argument" in step ? step.argument : step.at];
    group = item === undefined ? null : callOf(program, item);
  }
  return group;
}
function locate(program: Program, target: Target): Found | null {
  const call = find(program, target);
  if (call === null) return null;
  const named = [...program.statements.values()].find((s) => only(s.value) === call);
  if (named && !usedOnce(program, named.id)) return null;
  const place = placeIn(program, (item) => (named ? nameIn(item) === named.id : only(item) === call));
  return place && { ...place, call };
}

// ---- Changing it

/** Puts an item in a list, or takes one out, with the list's own spacing. */
function insert(list: Group, index: number, item: Item) {
  const between = list.gaps.length > 2 ? list.gaps[1]! : list.gaps[0]?.includes("\n") ? `,${list.gaps[0]}` : ", ";
  const [first, last] = list.items.length > 0 ? [list.gaps[0]!, list.gaps.at(-1)!] : ["", ""];
  list.items.splice(index, 0, item);
  list.gaps = [first, ...Array.from({ length: list.items.length - 1 }, () => between), last];
}
function takeOut(list: Group, index: number): Item {
  const [item] = list.items.splice(index, 1);
  list.gaps.splice(index === 0 ? 1 : index, 1);
  if (list.items.length === 0) list.gaps = [""];
  return item!;
}
const text = (value: string): Item => ({ parts: [value] });

const WIDTHS = ["quarter", "third", "half", "two-thirds", "three-quarters", "full"] as const;
export type CardWidth = (typeof WIDTHS)[number];
const WIDTH = 2; // Card(title, content, width)
/** What the other cards of a row take when one has this width, so that the row is full; by how many cards it has. */
const REST: Record<number, Partial<Record<CardWidth, CardWidth>>> = {
  1: { quarter: "full", third: "full", half: "full", "two-thirds": "full", "three-quarters": "full", full: "full" },
  2: { quarter: "three-quarters", third: "two-thirds", half: "half", "two-thirds": "third", "three-quarters": "quarter" },
  3: { third: "third", half: "quarter" },
};
const EVEN: Record<number, CardWidth> = { 1: "full", 2: "half", 3: "third", 4: "quarter" };
const widthOf = (card: Group): CardWidth | null => {
  const written = card.items[WIDTH] === undefined ? "null" : write(card.items[WIDTH]);
  return written === "null" ? "half" : (WIDTHS.find((w) => written === `"${w}"` || written === `'${w}'`) ?? null);
};
function setWidthOf(card: Group, width: CardWidth) {
  while (card.items.length < WIDTH) insert(card, card.items.length, text("null"));
  if (card.items[WIDTH] === undefined) insert(card, WIDTH, text(`"${width}"`));
  else card.items[WIDTH] = text(`"${width}"`);
}
/** The row's cards share its width evenly, after one came or went. */
function even(program: Program, list: Group) {
  const cards = list.items.map((item) => callOf(program, item));
  const width = EVEN[cards.length];
  if (width) for (const card of cards) if (isCall(card, "Card")) setWidthOf(card!, width);
}

/** The literal list a Row, Section or the like holds its parts in. */
const listOf = (program: Program, call: Group | null, at: number): Group | null => {
  const list = call?.items[at] === undefined ? null : callOf(program, call.items[at]);
  return isList(list) ? list : null;
};
const newRow = (item: Item): Item => ({ parts: [{ name: "Row", open: "(", close: ")", items: [{ parts: [{ name: "", open: "[", close: "]", items: [item], gaps: ["", ""] }] }], gaps: ["", ""] }] });

/** A Bento's spans go with its cards. */
function spansOf(program: Program, place: Found): Group | null {
  if (!isCall(place.inside, "Bento")) return null;
  const spans = listOf(program, place.inside, 1);
  if (spans !== null) while (spans.items.length < place.list.items.length) insert(spans, spans.items.length, text('"1x1"'));
  return spans;
}

/** Leaves out what only the parts taken out used: a list, a value, a Query that would go on being read. */
function forget(program: Program, before: Set<string>) {
  const after = reached(program);
  program.pieces = program.pieces.flatMap((x, i, all) => {
    const gone = (y: string | Statement | undefined) => typeof y === "object" && before.has(y.id) && !after.has(y.id);
    if (gone(x) || (typeof x === "string" && gone(all[i - 1]))) return []; // with the comment after it
    return typeof x === "string" && gone(all[i - 2]) ? [x.replace(/^[ \t]*\r?\n/, "")] : [x]; // and its line
  });
}
function reached(program: Program): Set<string> {
  const seen = new Set<string>();
  const queue = ["root"];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const s = program.statements.get(id);
    if (s === undefined || seen.has(id)) continue;
    seen.add(id);
    queue.push(...reads(s, program));
  }
  return seen;
}

type Change = (program: Program, place: Found) => boolean;
function changed(source: string, target: Target, change: Change): string | null {
  const program = read(source);
  const place = locate(program, target);
  if (place === null) return null;
  const before = reached(program);
  if (!change(program, place)) return null;
  forget(program, before);
  const next = print(program);
  return next === source ? null : next;
}

/** The part's title or other written-in text, by its place in the call; null when it is not plain text there. */
export function textOf(source: string, target: Target, at: number): string | null {
  const program = read(source);
  const item = find(program, target)?.items[at];
  const tokens = item && item.parts.every((p) => typeof p === "string") ? tokenize(write(item)) : [];
  return tokens.length === 2 && tokens[0]!.t === 14 ? String(tokens[0]!.v) : null; // Str, then the end
}
export function rename(source: string, target: Target, at: number, value: string): string | null {
  if (textOf(source, target, at) === null) return null;
  const program = read(source);
  find(program, target)!.items[at] = text(JSON.stringify(value));
  return print(program);
}

/** The widths a card may take in its row, and the one it has; null when it stands in none. */
export function widthsOf(source: string, target: Target): { now: CardWidth | null; options: CardWidth[] } | null {
  const program = read(source);
  const place = target.type === "Card" ? locate(program, target) : null;
  if (place === null || !isCall(place.inside, "Row")) return null;
  const options = WIDTHS.filter((w) => REST[place.list.items.length]?.[w]);
  return options.length > 0 ? { now: widthOf(place.call), options } : null;
}
export const setWidth = (source: string, target: Target, width: CardWidth) =>
  changed(source, target, (program, { call, list }) => {
    const rest = REST[list.items.length]?.[width];
    if (rest === undefined) return false;
    for (const item of list.items) {
      const card = callOf(program, item);
      if (!isCall(card, "Card")) return false;
      setWidthOf(card!, card === call ? width : rest);
    }
    return true;
  });

/** Most cards a row takes by moving. */
const FULL_ROW = 4;

/**
 * Earlier (-1) or later (1) among its neighbours. A card at the end of its row goes on: into a row of its own, from
 * there into the next row, and from the last row into the next section.
 */
export const move = (source: string, target: Target, by: -1 | 1) =>
  changed(source, target, (program, place) => {
    const { list, index, item, inside } = place;
    const swap = (g: Group, i: number) => ([g.items[i], g.items[i + by]] = [g.items[i + by]!, g.items[i]!]);
    if (list.items[index + by] !== undefined) {
      const spans = spansOf(program, place);
      swap(list, index);
      if (spans) swap(spans, index);
      return true;
    }
    if (!isCall(inside, "Row")) return false;
    const rows = placeIn(program, (x) => callOf(program, x) === inside);
    if (rows === null) return false;
    if (list.items.length > 1) {
      takeOut(list, index);
      even(program, list);
      insert(rows.list, by === 1 ? rows.index + 1 : rows.index, newRow(item));
      setWidthOf(place.call, "full");
      return true;
    }
    const next = rows.list.items[rows.index + by];
    const beside = next === undefined ? null : callOf(program, next);
    if (beside !== null && isCall(beside, "Row")) {
      const cards = listOf(program, beside, 0);
      if (cards !== null && cards.items.length < FULL_ROW) {
        takeOut(rows.list, rows.index);
        insert(cards, by === 1 ? 0 : cards.items.length, item);
        even(program, cards);
        return true;
      }
    }
    if (next !== undefined) {
      swap(rows.list, rows.index);
      return true;
    }
    if (!isCall(rows.inside, "Section")) return false;
    const sections = placeIn(program, (x) => callOf(program, x) === rows.inside);
    const other = sections?.list.items[sections.index + by];
    const there = other === undefined ? null : callOf(program, other);
    const into = isCall(there, "Section") ? listOf(program, there, 1) : null;
    if (into === null) return false;
    const row = takeOut(rows.list, rows.index);
    insert(into, by === 1 ? 0 : into.items.length, row);
    return true;
  });

/** True when the item means the same wherever it is written: it uses no name that only a loop around it knows. */
function stands(program: Program, item: Item): boolean {
  const own = new Set([...groupsIn(item)].flatMap((g) => (g.name.trim() === "@Each" && g.items[1] ? [write(g.items[1]).slice(1, -1)] : []))); // its own loops' names
  const tokens = tokenize(write(item));
  return tokens.every((t, i) => {
    const field = tokens[i - 1]?.t === 19 || (tokens[i + 1]?.t === 8 && (tokens[i - 1]?.t === 5 || tokens[i - 1]?.t === 7)); // as in reads
    return t.t !== 16 || field || own.has(String(t.v)) || program.statements.has(String(t.v));
  });
}
/**
 * Gives each part a statement of its own where it has none, its name in the place it was written: what is kept for the
 * part (parts.ts) then finds it wherever it is moved, and an agent's patch can name it. Null when one has no one place.
 */
export function nameAll(source: string, targets: Target[]): { program: string; names: string[] } | null {
  const program = read(source);
  const places = targets.map((t) => (t.nth === null ? null : locate(program, t)));
  if (places.some((place, i) => targets[i]!.nth !== null && (place === null || !stands(program, place.item)))) return null;
  const taken = new Set(tokenize(source).map((t) => String(t.v)));
  let added = "";
  const names = targets.map((t, i) => {
    const place = places[i];
    if (!place) return t.statement;
    const word = t.type[0]!.toLowerCase() + t.type.slice(1);
    let n = 1;
    while (taken.has(`${word}${n}`)) n++;
    const name = `${word}${n}`;
    taken.add(name);
    added += `${source.endsWith("\n") && added === "" ? "" : "\n"}${name} = ${write(place.item)}`;
    place.item.parts = [name];
    return name;
  });
  return { program: print(program) + added, names };
}

/** Takes it out, with the row or strip it was alone in, and what only it used. */
export const remove = (source: string, target: Target) =>
  changed(source, target, (program, place) => {
    if (place.list.items.length === 1) {
      if (isCall(place.inside, "Dashboard")) return false; // the last section: an empty dashboard is nothing to look at
      const row = ["Row", "Bento", "Kpis"].some((name) => isCall(place.inside, name)) ? placeIn(program, (x) => callOf(program, x) === place.inside) : null;
      if (row !== null) return takeOut(row.list, row.index) !== undefined;
    }
    const spans = spansOf(program, place);
    if (spans) takeOut(spans, place.index);
    takeOut(place.list, place.index);
    if (isCall(place.inside, "Row")) even(program, place.list);
    return true;
  });
