// Clicking a chart or a table to filter: what the pointer is on (the chart's tooltip names it; a table's cell or a
// row's label says it) sets the dashboard's filter that offers it, and a second click sets that filter back to how
// the program starts it. Nothing is written for it in the program: a filter whose options are named as the data is
// enough. The filter itself shows the choice, and stays the way to make it with the keyboard.
import type { MouseEvent } from "react";
import type { Parts } from "./edit";

export const FILTERS = new Set(["ChipFilter", "SelectFilter", "MultiSelectFilter"]);
const CARD = ".openui-dashboard-card";
const TITLE = ".openui-dashboard-tooltip-title";
const SAYS = 'td, text, [class$="-label"], [class*="-label "]';
/** What has a click of its own. */
const TAKEN = "button, a, input, select, textarea, label, summary, [role=button], [role=radio], [role=tab], [role=switch]";

type Hit = { card: Element; /** Clicking sets the filter back. */ back: boolean; act: () => void };

/** What a click on `target` would filter by; null when nothing, or when two filters offer it. */
function hitAt(parts: Parts, target: EventTarget | null, declared: Record<string, unknown>): Hit | null {
  if (!(target instanceof Element) || target.closest(TAKEN)) return null;
  const card = target.closest(CARD);
  const said = (card?.querySelector(TITLE) ?? target.closest(SAYS))?.textContent?.trim();
  if (!card || !said) return null;
  const names: unknown[] = [said, ...said.split(" · ")]; // a Donut's tooltip says "Mail · 70"
  const offers = [...parts.map.values()].flatMap(({ choice, props }) => {
    const options = Array.isArray(props.options) ? (props.options as ({ value?: unknown; label?: unknown } | null)[]) : [];
    const option = choice && options.find((o) => names.includes(o?.value) || names.includes(o?.label));
    return option ? [{ ...choice, option: option.value }] : [];
  });
  if (offers.length !== 1) return null;
  const { name, value, set, option } = offers[0]!;
  const many = Array.isArray(value);
  const back = many ? value.length === 1 && value[0] === option : value === option;
  if (back && JSON.stringify(value) === JSON.stringify(declared[name])) return null; // as it starts: nothing to go back to
  return { card, back, act: () => set(back ? declared[name] : many ? [option] : option) };
}

/** The handlers for the dashboard's own element. `declared`: the program's $variables as they start. */
export function chartFilter(parts: Parts, declared: () => Record<string, unknown>) {
  let marked: Element | null = null;
  let waiting = 0;
  let under: MouseEvent | null = null;
  const mark = (hit: Hit | null) => {
    if (marked !== hit?.card) marked?.removeAttribute("data-bbd-filters");
    marked = hit?.card ?? null;
    marked?.setAttribute("data-bbd-filters", hit!.back ? "back" : "set");
  };
  /** Looks once the chart has drawn its tooltip for where the pointer is. */
  const look = (e: MouseEvent) => {
    under = e;
    if (waiting !== 0) return;
    waiting = requestAnimationFrame(() => {
      waiting = requestAnimationFrame(() => {
        waiting = 0;
        if (under === null) return mark(null);
        const { target, clientX, clientY } = under; // a chart that redrew has another element there now
        mark(hitAt(parts, (target as Node).isConnected ? target : document.elementFromPoint?.(clientX, clientY) ?? null, declared()));
      });
    });
  };
  return {
    onPointerMove: look,
    onPointerLeave: () => {
      under = null;
      mark(null);
    },
    onClick: (e: MouseEvent) => {
      if (e.defaultPrevented || getSelection()?.isCollapsed === false) return; // text being selected
      hitAt(parts, e.target, declared())?.act();
      look(e);
    },
  };
}
