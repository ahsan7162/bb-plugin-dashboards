// Reading a parsed OpenUI Lang program, for the browser (ui/answers.tsx, ui/changes.ts) and the server
// (server/headline.ts) alike. Until it is evaluated, each prop of a parsed element holds its expression, with a
// reference to every Query it reads. Imports nothing.
type Props = Record<string, unknown>;
/** A part as written: its props before evaluation, and the Query statements its place depends on (a condition, a list it is made from). */
export type Written = { name: string; props: Props; chosenBy: string[] };
/** The names of the library's components. */
export type Known = { has(name: string): boolean };

export const isObject = (v: unknown): v is Props => typeof v === "object" && v !== null;
export type Element = { type: "element"; typeName: string; props: Props };
export const isElement = (v: unknown): v is Element => isObject(v) && v.type === "element";
/** A component inside an expression; a built-in such as @Sum is a Comp too, but not a known one. */
const isPart = (v: Props, known: Known) => v.k === "Comp" && known.has(String(v.name));

/** The Query statements an expression reads; `deep` looks into the parts it holds too, which have their own. */
export function readsOf(value: unknown, known: Known, deep = false, found: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => readsOf(v, known, deep, found));
  else if (isObject(value) && (deep || (!isElement(value) && !isPart(value, known)))) {
    if (value.k === "RuntimeRef" && value.refType === "query") found.push(String(value.n));
    else Object.values(value).forEach((v) => readsOf(v, known, deep, found));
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
