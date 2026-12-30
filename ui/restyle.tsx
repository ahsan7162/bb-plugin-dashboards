// Sizes and text styles by hand, for the part picked in Edit mode (ui/edit.tsx): grips on its edges to drag it to any
// size, and the font, size, weight, alignment and colour of its texts. What they give is kept as theme.parts (parts.ts).
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { AlignCenter, AlignLeft, AlignRight, Bold } from "lucide-react";
import { ALIGNS, LIMITS, STACKED, TYPE, type PartStyle } from "../parts";
import { FONTS, type FontChoice } from "../shared";
import { rgbOf } from "./colours";

const clamp = (value: number, [min, max]: readonly [number, number]) => Math.min(Math.max(value, min), Math.max(min, max));
const down = (value: number) => Math.floor(value * 100) / 100; // never up: a row's shares must not pass 100

// ---- Sizes

/** Where a part stands: the box that is sized (a card's cell), its row's cells in order, and whether it can take a width there. */
export type Room = { box: HTMLElement; cells: HTMLElement[]; at: number; wide: boolean };
export function roomOf(el: HTMLElement): Room {
  const cell = el.parentElement!.matches(".openui-dashboard-cell") ? el.parentElement! : null;
  const row = cell?.parentElement?.matches(".openui-dashboard-row") ? cell.parentElement! : null;
  if (cell === null || row === null) return { box: cell ?? el, cells: [], at: 0, wide: cell === null }; // a Bento's or Pane's card is as wide as its column
  const page = getComputedStyle(el.closest(".openui-dashboard-container") ?? row);
  const cells = Array.from(row.children) as HTMLElement[];
  return { box: cell, cells, at: cells.indexOf(cell), wide: parseFloat(page.width) - parseFloat(page.paddingLeft) - parseFloat(page.paddingRight) >= STACKED };
}

/** The sizes when a drag begins: each width as a share, `line` the cells beside it, `whole` the px that are 100%, `least` the smallest share. */
type Start = { widths: number[]; line: number[]; whole: number; least: number; height: number };
function measured({ box, cells, at }: Room): Start {
  const own = box.getBoundingClientRect();
  if (cells.length === 0) {
    const was = box.style.cssText;
    for (const side of ["width", "min-width", "max-width"]) box.style.setProperty(side, "100%", "important");
    const whole = box.getBoundingClientRect().width || 1;
    box.style.cssText = was;
    return { widths: [(own.width / whole) * 100], line: [0], whole, least: Math.max(LIMITS.width[0], (MIN_PART / whole) * 100), height: own.height };
  }
  const row = cells[0]!.parentElement!;
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  const whole = row.getBoundingClientRect().width + gap || 1;
  const rects = cells.map((c) => c.getBoundingClientRect());
  return {
    widths: rects.map((r) => ((r.width + gap) / whole) * 100),
    line: rects.flatMap((r, i) => (Math.abs(r.top - rects[at]!.top) < 2 ? [i] : [])),
    whole,
    least: Math.max(LIMITS.width[0], ((MIN_CARD + gap) / whole) * 100),
    height: own.height,
  };
}
const MIN_CARD = 140; // as partsCss has it
const MIN_PART = 48; // so it can still be taken hold of

/** The shares after one's edge moved: the neighbour on that side gives or takes the room; with none there, the line's free room does. */
export function shares(widths: number[], line: number[], at: number, side: -1 | 1, by: number, least: number): number[] {
  const near = line.includes(at + side) ? at + side : null;
  const own = widths[at]!;
  const most = near === null ? 100 - line.reduce((sum, i) => sum + (i === at ? 0 : widths[i]!), 0) : own + widths[near]! - least;
  const next = clamp(own + by, [least, most]);
  return widths.map((w, i) => down(i === at ? next : i === near ? own + w - next : w));
}

export type Size = { widths?: number[]; height?: number };
type Side = "left" | "right" | "bottom" | "corner";
const LABEL: Record<Side, string> = { left: "Width, from its left side", right: "Width", bottom: "Height", corner: "Size" };
const PX = 8; // an arrow key's step

/**
 * The grips of a part. `show` draws a size while it is dragged, null putting it back; `done` keeps it. The arrow keys
 * do the same in steps.
 */
export function Grips({ room, area, widths, show, done }: { room: Room; area: { top: number; left: number; width: number; height: number }; widths: boolean; show: (size: Size | null) => void; done: (size: Size, stepped: boolean) => void }) {
  const drag = useRef<{ x: number; y: number; start: Start; size: Size | null } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const start = drag.current?.start ?? measured(room);
  const sides: Side[] = [...(widths && start.line.includes(room.at - 1) ? ["left" as const] : []), ...(widths ? ["right" as const] : []), "bottom", ...(widths ? ["corner" as const] : [])];
  const sized = (from: Start, side: Side, dx: number, dy: number): Size => ({
    ...(side !== "bottom" && { widths: shares(from.widths, from.line, room.at, side === "left" ? -1 : 1, ((side === "left" ? -dx : dx) / from.whole) * 100, from.least) }),
    ...((side === "bottom" || side === "corner") && { height: clamp(Math.round(from.height + dy), LIMITS.height) }),
  });
  const words = (s: Size) => [s.widths && `${Math.round(s.widths[room.at]!)}%`, s.height !== undefined && `${s.height} px`].filter(Boolean).join(" · ");
  const move = (e: PointerEvent, side: Side) => {
    const from = drag.current;
    if (from === null) return;
    from.size = sized(from.start, side, e.clientX - from.x, e.clientY - from.y);
    show(from.size);
    setSaid(words(from.size));
  };
  const end = (keep: boolean) => {
    const size = drag.current?.size;
    drag.current = null;
    setSaid(null);
    if (size && keep) done(size, false);
    else if (size) show(null);
  };
  const onKey = (e: KeyboardEvent, side: Side) => {
    if (e.key === "Escape" && drag.current) {
      e.stopPropagation();
      return end(false);
    }
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [0, 0];
    if (side === "bottom" ? dy === 0 : dx === 0) return;
    e.preventDefault();
    done(sized(measured(room), side, dx * Math.max(PX, start.whole / 100), dy * PX), true);
  };
  return (
    <>
      {sides.map((side) => (
        <div
          key={side}
          className="bbd-grip"
          data-side={side}
          {...(side === "corner"
            ? { "aria-hidden": true }
            : { role: "slider", tabIndex: 0, "aria-label": LABEL[side], "aria-orientation": side === "bottom" ? "vertical" : "horizontal", "aria-valuenow": Math.round(side === "bottom" ? start.height : start.widths[room.at]!), "aria-valuetext": side === "bottom" ? `${Math.round(start.height)} pixels` : `${Math.round(start.widths[room.at]!)}% wide` })}
          title={side === "corner" ? "Drag to resize" : "Drag to resize, or use the arrow keys"}
          style={{
            top: area.top + (side === "bottom" || side === "corner" ? area.height : 0),
            left: area.left + (side === "right" || side === "corner" ? area.width : 0),
            ...(side === "bottom" ? { width: area.width } : side !== "corner" && { height: area.height }),
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            ((side === "corner" ? e.currentTarget.previousElementSibling : e.currentTarget) as HTMLElement).focus(); // Escape puts it back
            e.currentTarget.setPointerCapture?.(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, start: measured(room), size: null };
          }}
          onPointerMove={(e) => move(e, side)}
          onPointerUp={() => end(true)}
          onPointerCancel={() => end(false)}
          onKeyDown={(e) => onKey(e, side)}
        />
      ))}
      {said && (
        <span className="bbd-grip-size" aria-hidden="true" style={{ top: area.top + area.height, left: area.left + area.width }}>
          {said}
        </span>
      )}
    </>
  );
}

// ---- Texts

/** One kind of text in a part: its class ("" for the part's own element), an element that shows it, and what it says. */
export type Words = { kind: string; el: HTMLElement; says: string; hit?: true };
const OWN = /^(openui-dashboard|bbd|bbu)-[a-z0-9-]+$/;

/** The kinds of text drawn in `nodes`, none of `others` (the parts inside it), in page order; `hit`, the one at `point`. Not a chart's axes, which are drawn, nor our own buttons. */
export function textsIn(nodes: Element[], others: Element[], point?: { x: number; y: number }): Words[] {
  const found = new Map<string, Words>();
  for (const node of nodes) {
    const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const says = walk.currentNode.nodeValue!.replace(/\s+/g, " ").trim();
      const at = walk.currentNode.parentElement!;
      if (says === "" || others.some((o) => o.contains(at)) || at.closest('svg, select, .bbd-tools, [class*="sr-only"], .bbd-hidden, [hidden]')) continue;
      let el: Element = at;
      const own = () => Array.from(el.classList).find((c) => OWN.test(c));
      while (own() === undefined && el !== node) el = el.parentElement!;
      const kind = own() ?? "";
      if (kind === "" && getComputedStyle(at).fontSize !== getComputedStyle(node).fontSize) continue; // it has a size of its own, and no name to style it by
      const range = document.createRange();
      range.selectNodeContents(walk.currentNode);
      const hit = point && Array.from(range.getClientRects?.() ?? []).some((r) => point.x >= r.left && point.x <= r.right && point.y >= r.top && point.y <= r.bottom);
      if (hit || !found.has(kind)) found.set(kind, { kind, el: el as HTMLElement, says, ...(hit && { hit: true as const }) });
    }
  }
  return [...found.values()];
}
/** `kpi-value` as "Kpi value". */
const named = (kind: string) => {
  const words = kind.replace(/^(openui-dashboard|bbd|bbu)-/, "").replaceAll("-", " ");
  return words === "" ? "Text" : words[0]!.toUpperCase() + words.slice(1);
};

const FONT_NAMES: Record<FontChoice, string> = { sans: "System sans", serif: "System serif", mono: "System mono", rounded: "Rounded", inter: "Inter", archivo: "Archivo", bricolage: "Bricolage", fraunces: "Fraunces", grotesk: "Space Grotesk", "jetbrains-mono": "JetBrains Mono" };
const ICONS = { left: AlignLeft, center: AlignCenter, right: AlignRight };
const field = "h-6 rounded-md border border-border bg-background px-1.5 text-xs text-foreground";
const toggle = "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border hover:bg-accent aria-pressed:bg-accent aria-pressed:border-foreground";

/** The look of one kind of text: `here`, what "only here" is called, null when the program has no one place for it; else everywhere in the dashboard. */
export function TextStyles({ texts, kind, setKind, here, styleOf, change }: { texts: Words[]; kind: string | null; setKind: (kind: string) => void; here: string | null; styleOf: (kind: string, everywhere: boolean) => PartStyle | undefined; change: (kind: string, everywhere: boolean, patch: PartStyle | null) => void }) {
  const [wanted, setEverywhere] = useState(false);
  const everywhere = wanted || here === null;
  const group = useId();
  const text = texts.find((t) => t.kind === kind) ?? texts[0]!;
  const all = everywhere && text.kind !== "";
  const own = styleOf(text.kind, all);
  const drawn = getComputedStyle(text.el);
  const set = (patch: PartStyle) => change(text.kind, all, patch);
  const colour = own?.color ?? rgbOf(drawn.color);
  const weight = own?.weight ?? Number(drawn.fontWeight);
  const align = own?.align ?? (drawn.textAlign === "center" ? "center" : ["right", "end"].includes(drawn.textAlign) ? "right" : "left");
  return (
    <div role="group" aria-label="Text style" className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <label htmlFor={`${group}-which`} className="font-medium">
          Text
        </label>
        <select id={`${group}-which`} className={`${field} min-w-0 flex-1`} value={text.kind} onChange={(e) => setKind(e.target.value)}>
          {texts.map((t) => (
            <option key={t.kind} value={t.kind}>
              {`${named(t.kind)}: ${t.says.length > 28 ? `${t.says.slice(0, 27)}…` : t.says}`}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-1.5">
        <select aria-label="Font" className={`${field} min-w-0 flex-1`} value={own?.font ?? ""} onChange={(e) => set({ font: (e.target.value || undefined) as FontChoice | undefined })}>
          <option value="">Own font</option>
          {(Object.keys(FONTS) as FontChoice[]).map((f) => (
            <option key={f} value={f}>
              {FONT_NAMES[f]}
            </option>
          ))}
        </select>
        <SizeField key={`${text.kind} ${all}`} value={own?.size ?? (Math.round(parseFloat(drawn.fontSize)) || 14)} onChange={(size) => set({ size })} />
        <button type="button" className={toggle} aria-label="Bold" title="Bold" aria-pressed={weight >= 600} onClick={() => set({ weight: weight >= 600 ? 400 : 700 })}>
          <Bold size={13} aria-hidden="true" />
        </button>
        {ALIGNS.map((a) => {
          const Icon = ICONS[a];
          return (
            <button key={a} type="button" className={toggle} aria-label={`Align ${a}`} title={`Align ${a}`} aria-pressed={align === a} onClick={() => set({ align: a })}>
              <Icon size={13} aria-hidden="true" />
            </button>
          );
        })}
        <input type="color" aria-label="Text colour" title="Text colour" className="bbd-swatch bbd-swatch-custom shrink-0" value={typeof colour === "string" ? colour : colour ? `#${[colour.r, colour.g, colour.b].map((n) => n.toString(16).padStart(2, "0")).join("")}` : "#808080"} onChange={(e) => set({ color: e.target.value })} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {text.kind !== "" &&
          (here === null ? [true] : [false, true]).map((every) => (
            <label key={String(every)} className="flex items-center gap-1">
              <input type="radio" name={`${group}-where`} checked={everywhere === every} onChange={() => setEverywhere(every)} />
              {every ? "Everywhere like it" : here}
            </label>
          ))}
        {own && TYPE.some((field) => own[field] !== undefined) && (
          <button type="button" className="ml-auto text-muted-foreground underline hover:text-foreground" onClick={() => change(text.kind, all, null)}>
            Reset text
          </button>
        )}
      </div>
    </div>
  );
}

/** Its number is typed, or stepped with the field's own arrows; a size outside the limits is taken to the nearest. */
function SizeField({ value, onChange }: { value: number; onChange: (size: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const take = (raw: string) => {
    const size = Number(raw);
    if (raw !== "" && Number.isFinite(size) && size >= LIMITS.size[0] && size !== value) onChange(clamp(size, LIMITS.size));
  };
  return <input type="number" aria-label="Text size in pixels" title="Text size in pixels" className={`${field} w-14 shrink-0`} min={LIMITS.size[0]} max={LIMITS.size[1]} value={typed ?? value} onChange={(e) => (setTyped(e.target.value), take(e.target.value))} onBlur={() => setTyped(null)} />;
}
