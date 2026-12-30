// A dashboard's headline numbers without drawing it: its first number parts, worked out on the server from the last
// answers its sources gave. For the card in a reply, the home page and alerts. A number that hangs on a source with
// no answer is null, never what an empty list would give.
import { createParser, evaluate, type ParseResult } from "@openuidev/lang-core";
import { isElement, isObject, partsIn, readsOf } from "../ast.ts";
import { change, formatValue, type Format } from "../format.ts";
import { ROOT, SCHEMA } from "./generated.ts";

type Props = Record<string, unknown>;
export type Headline = { label: string; value: number | string | null; text: string; delta: { text: string; tone: "neutral" | "good" | "bad" } | null; trend: number[]; format: Format };
/** A Query statement with its arguments as they are before anyone touches a filter. */
export type Asked = { id: string; source: string; args: Record<string, unknown> };
export const MAX_HEADLINES = 4;

const parser = createParser(SCHEMA, ROOT);
const known = new Set(Object.keys(SCHEMA.$defs as object));
/** The last few programs parsed: a card, the home page and a background refresh ask for the same ones again. */
const parsed = new Map<string, ParseResult>();
function parse(program: string): ParseResult {
  const result = parsed.get(program) ?? parser.parse(program);
  parsed.delete(program);
  parsed.set(program, result);
  if (parsed.size > 20) parsed.delete(parsed.keys().next().value!);
  return result;
}

type Ast = Parameters<typeof evaluate>[0];
/** What an expression, or a value holding some, gives; a part in it gives nothing. */
function valueOf(value: unknown, context: Parameters<typeof evaluate>[1]): unknown {
  if (Array.isArray(value)) return value.map((v) => valueOf(v, context));
  if (!isObject(value)) return value;
  if (isElement(value)) return null;
  if (typeof value.k === "string") return evaluate(value as unknown as Ast, context);
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, valueOf(v, context)]));
}

const contextOf = (result: ParseResult, answer: (id: string) => unknown) => ({ getState: (name: string) => result.stateDeclarations[name] ?? null, resolveRef: answer });

export function asked(program: string): Asked[] {
  const result = parse(program);
  const context = contextOf(result, () => null);
  return result.queryStatements.flatMap((q) => {
    if (q.toolAST?.k !== "Str") return [];
    const args = q.argsAST ? valueOf(q.argsAST, context) : {};
    return [{ id: q.statementId, source: q.toolAST.v, args: isObject(args) ? args : {} }];
  });
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const numbers = (v: unknown) => (Array.isArray(v) ? v.filter(isNumber) : []);

/** The dashboard's first numbers, in the order they are read; `answer` gives a Query's last answer, undefined for none. */
export function headlines(program: string, answer: (id: string) => unknown): Headline[] {
  const result = parse(program);
  const context = contextOf(result, (id) => answer(id) ?? null);
  const found: Headline[] = [];
  const waits = (written: unknown) => readsOf(written, known, true).some((id) => answer(id) === undefined);
  const add = (label: unknown, written: unknown, format: unknown, previous: unknown, goodWhen: unknown, trend: unknown) => {
    const name = String(valueOf(label, context) ?? "");
    if (name === "" || found.length >= MAX_HEADLINES || found.some((h) => h.label === name)) return;
    const value = waits(written) ? null : valueOf(written, context);
    const shown = isNumber(value) || typeof value === "string" ? value : null;
    const delta = shown === null || waits(previous) ? null : change(shown, valueOf(previous, context), valueOf(goodWhen, context));
    const as = valueOf(format, context) as Format;
    found.push({ label: name, value: shown, text: formatValue(shown, as), format: as, delta, trend: waits(trend) ? [] : numbers(valueOf(trend, context)).slice(-30) });
  };
  const walk = (name: string, p: Props): void => {
    if (found.length >= MAX_HEADLINES) return;
    if (name === "Kpi") add(p.label, p.value, p.format, p.previous, p.goodWhen, partsIn(p.chart, known).find((x) => x.name === "Trend")?.props.values);
    else if (name === "Tiles" && Array.isArray(p.labels)) {
      const at = (list: unknown, i: number) => (Array.isArray(list) ? list[i] : null);
      p.labels.forEach((label, i) => add(label, at(p.values, i), p.format, at(p.previous, i), p.goodWhen, null));
    } else if (name === "SparkCard") add(p.label, p.value, p.format, p.previous, p.goodWhen, p.values);
    else if (name === "Counter" || name === "Gauge" || name === "Meter" || name === "LiquidGauge") add(p.label, p.value, p.format, null, null, null);
    else if (name === "Compare") add(p.label, p.current, p.format, p.previous, p.goodWhen, null);
    else if (name === "Card") {
      const inside = partsIn(p.content, known);
      const stat = inside.find((x) => x.name === "Stat");
      if (stat) add(p.title, stat.props.value, stat.props.format, stat.props.previous, stat.props.goodWhen, null);
      inside.filter((x) => x !== stat).forEach((x) => walk(x.name, x.props));
    } else partsIn(Object.values(p), known).forEach((x) => walk(x.name, x.props));
  };
  if (result.root) walk(result.root.typeName, result.root.props);
  return found;
}
