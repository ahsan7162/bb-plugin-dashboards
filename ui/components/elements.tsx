// Elements: Box and Text, the parts the agent builds its own components from when none of the others fits, styled
// by the dashboard's own CSS (theme.css, ui/css.ts). A class the program names is rendered with the prefix
// "bbu-", so it never meets a class of bb's or the plugin's own (a Box of class "fixed inset-0" stays a plain box);
// the CSS styles it as .bbu-<name>. vars become CSS variables for data-driven styling (a bar's width).
import type { CSSProperties, KeyboardEvent } from "react";
import { defineComponent, reactive } from "@openuidev/react-lang";
import { library as dashboard } from "../../vendor/dashboard-library.mjs";
import { z } from "zod/v4";
import { format, formatValue, list, text, useBound } from "./bound";

const NAME = /^[a-z][a-z0-9-]{0,39}$/; // one class name; several are separated by spaces
const VALUE = /^(?!.*url\()[#%(),./\w\s-]{0,120}$/i; // as a theme token's value: nothing that loads
const classes = (value: unknown) =>
  text(value)
    .split(/\s+/)
    .filter((name) => NAME.test(name))
    .map((name) => `bbu-${name}`)
    .join(" ");
/** vars as CSS custom properties: names like a class, values a number or a short CSS value with nothing that loads. */
function variables(value: unknown): CSSProperties | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const style: Record<string, string> = {};
  for (const [name, v] of Object.entries(value)) {
    const shown = typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "string" && VALUE.test(v) ? v : null;
    if (NAME.test(name) && shown !== null) style[`--${name}`] = shown;
  }
  return style as CSSProperties;
}

const cardContent = dashboard.components.Card!.props.shape.content;
const className = z.string().describe('class names for the dashboard\'s CSS, which styles "bib" as .bbu-bib');

export const Text = defineComponent({
  name: "Text",
  props: z.object({ class: className, value: z.union([z.string(), z.number()]).nullable(), format: format.optional() }),
  description:
    'A piece of text or a formatted number with a class for the dashboard\'s CSS: Text("num", cw.cut, "percent"). The CSS styles class "num" as .bbu-num.',
  component: ({ props }) => (
    <span className={classes(props.class)}>{typeof props.value === "number" && props.format ? formatValue(props.value, props.format) : text(props.value)}</span>
  ),
});

export const Box = defineComponent({
  name: "Box",
  props: z.object({
    class: className,
    children: cardContent, // ui/library.tsx adds Box, Text and the plugin's card components to Box.children
    pick: reactive(z.union([z.string(), z.number()]).nullable().optional()),
    value: z.union([z.string(), z.number()]).optional(),
    vars: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  }),
  description:
    'A box with a class for the dashboard\'s CSS, holding Boxes, Texts and anything a Card holds: build what no component draws, e.g. @Each(rows, "r", Box("tile", [Text("name", r.name), Box("bar", [], null, null, {w: r.share + "%"})])). The CSS styles class "tile" as .bbu-tile. vars become CSS variables (var(--w)) for data-driven sizes and colours. With pick ($picked = null) and value, a click writes value to $picked, a second click clears it, and the picked Box carries [data-picked].',
  component: ({ props, renderNode, statementId }) => {
    const field = useBound<string | number | null>(props.pick, "box", statementId ?? props.class);
    const pickable = props.pick != null && props.value != null; // a $variable arrives as its binding, never null
    const picked = pickable && field.value === props.value;
    const pick = () => field.setValue(picked ? null : props.value!);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      pick();
    };
    return (
      <div
        className={classes(props.class)}
        style={variables(props.vars)}
        data-picked={picked ? "" : undefined}
        {...(pickable && { role: "button", tabIndex: 0, "aria-pressed": picked, onClick: pick, onKeyDown })}
      >
        {renderNode(list(props.children))}
      </div>
    );
  },
});
