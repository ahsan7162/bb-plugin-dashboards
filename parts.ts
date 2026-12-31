// The sizes and text styles the user gives a dashboard's parts by hand (Edit mode, ui/edit.tsx): theme.parts. Each key
// is what it styles: a part by its statement ("sales"), one kind of text in it ("sales.openui-dashboard-card-title"),
// or that text everywhere (".openui-dashboard-card-title"). The browser marks the parts named here with data-bbd-part
// (ui/edit.tsx), and partsCss turns the record into the view's own style sheet, over the dashboard's css.
import { split, tokenize } from "@openuidev/lang-core";
import { FONTS, type FontChoice } from "./shared";

export const ALIGNS = ["left", "center", "right"] as const;
/** width: % of its row, or of the place it stands in. height: px, of a card and the cards beside it. size: px. */
export type PartStyle = { width?: number; height?: number; font?: FontChoice; size?: number; weight?: number; align?: (typeof ALIGNS)[number]; color?: string };
export type PartStyles = Record<string, PartStyle>;

/** A statement's name, a class of the library's, the plugin's or the dashboard's own, or both: it goes into a selector as it is. */
export const PART_KEY = /^(?=.)([A-Za-z_]\w{0,60})?(\.(openui-dashboard|bbd|bbu)-[a-z0-9-]{1,60})?$/;
export const MAX_PARTS = 200;
export const LIMITS = { width: [5, 100], height: [24, 3000], size: [6, 300] } as const;
/** Narrower than this, a row's cards stand under each other, as without a width (styles.css). */
export const STACKED = 600;

const ROW = ".openui-dashboard-row";
const CELL = ".openui-dashboard-cell";
const GAP = "var(--openui-dashboard-space-md)";
/** Matches everything and weighs as much as an id: over any rule of the dashboard's css, an !important one too. */
const OVER = ":not(#_)";
/** Fixed in any kind of parent: a flex item would grow or shrink from a width alone. */
const fixed = (side: "width" | "height", value: string) => `${side}:${value}!important;min-${side}:${value}!important;max-${side}:${value}!important;`;

/** The style sheet of a view whose content carries data-bbd-parts="scope". */
export function partsCss(parts: PartStyles, scope: string): string {
  let all = "";
  let wide = "";
  let beside = "";
  let screen = ""; // on paper nothing is cut off, so no height there; on screen what does not fit scrolls, but a chart's plot fits itself
  for (const [key, s] of Object.entries(parts)) {
    const [name, text] = key.split(".") as [string, string?];
    const at = `[data-bbd-part~="${name}"]${OVER}`;
    if (text === undefined) {
      const row = `${ROW}:has(> ${CELL} > ${at})`;
      const alone = `${at}:not(${CELL} > *)`;
      if (s.width !== undefined) {
        all += `${alone}{${fixed("width", `${s.width}%`)}}`;
        // A hair less than its share, so rounding never pushes the last card to a line of its own.
        wide += `${row}{display:flex!important;flex-wrap:wrap!important}${row} > ${CELL}{flex:1 1 140px;min-width:140px}${row} > ${CELL}:has(> ${at}){flex:0 1 calc((100% + ${GAP}) * ${s.width / 100} - ${GAP} - .1px)}`;
      }
      if (s.height !== undefined) {
        // By name, never "> *": a universal selector behind :has() has the browser restyle the whole page at every change in it.
        const high = (cell: string) => `${cell}{${fixed("height", `${s.height}px`)}}${cell} > .openui-dashboard-card{min-height:0!important}${cell} > .openui-dashboard-card > .openui-dashboard-card-body{min-height:0;overflow:auto}`;
        screen += `${alone}{${fixed("height", `${s.height}px`)}}${alone}:not(.openui-dashboard-chart){overflow:auto}${high(`${CELL}:has(> ${at})`)}`;
        beside += high(`${row} > ${CELL}`); // under each other, the others are as high as they need
      }
    }
    const type = [
      s.font && `font-family:${FONTS[s.font]}!important`,
      s.size && `font-size:${s.size}px!important`,
      s.weight && `font-weight:${s.weight}!important`,
      s.align && `text-align:${s.align}!important`,
      s.color && `color:${s.color}!important;-webkit-text-fill-color:${s.color}!important`,
    ].filter(Boolean);
    if (type.length > 0) all += `${text === undefined ? at : name === "" ? `.${text}${OVER}` : `${at} .${text},${at}.${text}`}{${type.join(";")}}`;
  }
  return `@scope ([data-bbd-parts="${scope}"]){${all}@container openui-dashboard (min-width:${STACKED}px){${wide}@media screen{${beside}}}@media screen{${screen}}}`;
}

/** The statements the styles name, as the view marks them (a string, so it only changes when they do). */
export const partNames = (parts: PartStyles | undefined) => [...new Set(Object.keys(parts ?? {}).map((key) => key.split(".")[0]!))].filter(Boolean).join(" ");
export const partFonts = (parts: PartStyles | undefined) => Object.values(parts ?? {}).map((s) => s.font);

/** The styles without these fields of these keys. */
export function without(parts: PartStyles, keys: string[], fields: (keyof PartStyle)[]): PartStyles {
  const left = Object.entries(parts).map(([key, style]) => [key, keys.includes(key) ? Object.fromEntries(Object.entries(style).filter(([field]) => !fields.includes(field as keyof PartStyle))) : style] as const);
  return Object.fromEntries(left.filter(([, style]) => Object.keys(style).length > 0));
}
export const SIZES = ["width", "height"] as const;
export const TYPE = ["font", "size", "weight", "align", "color"] as const;

/** A theme with these part styles in place of its own; null when nothing is left of it. */
export function withParts<T extends { parts?: PartStyles }>(theme: T | null, parts: PartStyles | undefined): T | null {
  const { parts: _own, ...rest } = theme ?? ({} as T);
  if (parts !== undefined && Object.keys(parts).length > 0) return { ...rest, parts } as T;
  return theme === null || (theme.parts !== undefined && Object.keys(rest).length === 0) ? null : (rest as T);
}

// ---- After the program changed

/** A program and its parsed root. */
type Read = { program: string; root: unknown };
type El = { type: "element"; typeName: string; statementId?: string; props: Record<string, unknown> };
const isEl = (v: unknown): v is El => typeof v === "object" && v !== null && (v as { type?: unknown }).type === "element";
type Row = { ids: (string | undefined)[]; cards: string; height: unknown };

function rowsIn(value: unknown, found: Row[] = []): Row[] {
  if (typeof value !== "object" || value === null) return found;
  if (isEl(value) && value.typeName === "Row" && Array.isArray(value.props.items)) {
    const cards = value.props.items.filter(isEl);
    found.push({ ids: cards.map((c) => c.statementId), cards: cards.map((c) => `${c.statementId ?? JSON.stringify(c.props.title)} ${String(c.props.width ?? "half")}`).sort().join("\n"), height: value.props.height });
  }
  for (const child of Object.values(isEl(value) ? value.props : value)) rowsIn(child, found);
  return found;
}
export const namesIn = (program: string) => new Set(split(tokenize(program)).map((s) => s.id));

/**
 * The styles that still hold after `before` became `after`: not those of statements that are gone, nor a row's widths once
 * its cards or the widths written for them changed, nor its height once another is written. So a width asked for later,
 * from the agent or in Edit mode, is not undone by an older drag.
 */
export function settle(parts: PartStyles | undefined, before: Read, after: Read): PartStyles | undefined {
  if (parts === undefined || before.program === after.program) return parts;
  const names = namesIn(after.program);
  const [old, now] = [rowsIn(before.root), rowsIn(after.root)];
  const kept = Object.entries(parts).flatMap(([key, style]): [string, PartStyle][] => {
    const name = key.split(".")[0]!;
    if (name !== "" && !names.has(name)) return [];
    const [was, is] = [old, now].map((rows) => rows.find((r) => r.ids.includes(key))) as [Row | undefined, Row | undefined];
    const { width, height, ...rest } = style;
    const next: PartStyle = { ...(width !== undefined && was?.cards === is?.cards && { width }), ...(height !== undefined && !was === !is && was?.height === is?.height && { height }), ...rest };
    return Object.keys(next).length > 0 ? [[key, next]] : [];
  });
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}
