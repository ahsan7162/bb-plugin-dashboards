// Layout: the library's Card with an optional look, and Bento, cards of mixed sizes on one grid.
// A look is a hidden marker as the card body's first child; styles.css finds the card with :has(), so the
// library's own markup (and every selector on .openui-dashboard-cell > .openui-dashboard-card) is untouched.
import type { CSSProperties } from "react";
import { defineComponent, type ComponentRenderProps } from "@openuidev/react-lang";
import { library as dashboard } from "../../vendor/dashboard-library.mjs";
import { z } from "zod/v4";
import { CARD_LOOKS } from "../../shared";
import { list, text } from "./bound";
import { CardTools } from "./cardtools";

const Base = dashboard.components.Card!;

const BaseBars = dashboard.components.Bars!;
/** A label this long gives horizontal Bars a label column of at least 140 px (the library's 7.4 px a character). */
export const LONG_BAR_LABEL = 17;
/**
 * The library's Bars, unchanged, with a hidden marker when it is horizontal and a label is long: its label
 * column has a fixed width, so in a card beside another on a narrow panel the bars are left a sliver, and
 * styles.css keeps that row stacked there instead.
 */
export const Bars = {
  ...BaseBars,
  component: (render: ComponentRenderProps) => {
    const { labels, orientation } = render.props as { labels?: unknown; orientation?: unknown };
    const long = (orientation ?? "horizontal") === "horizontal" && Array.isArray(labels) && labels.some((label) => String(label).length >= LONG_BAR_LABEL);
    return (
      <>
        {long && <span className="bbd-long-labels" hidden />}
        <BaseBars.component {...render} />
      </>
    );
  },
};

export const Card = defineComponent({
  name: "Card",
  props: Base.props.extend({ look: z.enum(CARD_LOOKS).optional() }),
  description: `${Base.description} look styles this card (topic layout).`,
  component: (render: ComponentRenderProps) => {
    const look = render.props.look as string | undefined;
    const content = render.props.content;
    // Only the content gets the marker and the tools; the header's controls go through renderNode as they were.
    const renderNode: ComponentRenderProps["renderNode"] = (node) =>
      node === content ? (
        <>
          {look && <span className="bbd-look" data-look={look} hidden />}
          {render.renderNode(node)}
          <CardTools title={text(render.props.title) || "this card"} content={content} />
        </>
      ) : (
        render.renderNode(node)
      );
    return <Base.component {...render} renderNode={renderNode} />;
  },
});

const SPAN = /^([1-4])x([1-4])$/;
const ROW = 150; // px per Bento row, at least
const GAP = 12;

export const Bento = defineComponent({
  name: "Bento",
  props: z.object({ cards: z.array(Card.ref), spans: z.array(z.string().nullable()).optional() }),
  description:
    'Cards of mixed sizes packed on a 4-column grid, like a landing page: Bento([Card("Revenue", [SparkCard(...)]), Card("Map", [GeoMap(...)]), Card("Goals", [Rings(...)])], ["2x2", "2x1", "1x1"]). Each span is "columns x rows" (1 to 4 each; default "1x1"; a row is at least 150 px and grows to fit). Gaps fill in. On a narrow panel it falls to 2 columns.',
  component: ({ props, renderNode }) => {
    const spans = list(props.spans);
    const cards = list(props.cards);
    if (cards.length === 0) return null;
    return (
      <div className="bbd-bento">
        {cards.map((card, i) => {
          const [, cols = "1", rows = "1"] = text(spans[i]).match(SPAN) ?? [];
          const height = Number(rows) * ROW + (Number(rows) - 1) * GAP;
          return (
            <div
              key={i}
              className="openui-dashboard-cell bbd-bento-cell"
              data-cols={cols}
              style={{ gridRow: `span ${rows}`, "--openui-dashboard-row-h": `${height}px`, "--bbd-delay": i } as CSSProperties}
            >
              {renderNode(card)}
            </div>
          );
        })}
      </div>
    );
  },
});

const sectionRow = dashboard.components.Section!.props.shape.rows.element;
const PANE_HEIGHTS = [240, 320, 400, 480, 560, 640] as const;
const isCard = (node: unknown) => typeof node === "object" && node !== null && (node as { typeName?: unknown }).typeName === "Card";

/** One column of Panes: Cards and anything a Section holds, stacked; sticky keeps it in view while the others scroll. */
export const Pane = defineComponent({
  name: "Pane",
  props: z.object({
    items: z.array(z.union([Card.ref, sectionRow])),
    sticky: z.boolean().optional(),
    height: z.union(PANE_HEIGHTS.map((h) => z.literal(h)) as [z.ZodLiteral<240>, ...z.ZodLiteral<(typeof PANE_HEIGHTS)[number]>[]]).optional(),
  }),
  description:
    "One column of Panes: Cards and anything a Section holds (Kpis, Rows, Tiles, ...), stacked top to bottom. sticky keeps it in view while the page scrolls (a list beside a long detail). height is each chart card's height in px (240 to 640; default 320); cards of numbers and text fit their content.",
  component: ({ props, renderNode }) => (
    <div className="bbd-pane" data-sticky={props.sticky ? "" : undefined}>
      {list(props.items).map((item, i) =>
        // A Card gets a library cell, as in a Row, so its chart has a height to fill.
        isCard(item) ? (
          <div key={i} className="openui-dashboard-cell bbd-pane-cell" style={{ "--openui-dashboard-row-h": `${props.height ?? 320}px` } as CSSProperties}>
            {renderNode(item)}
          </div>
        ) : (
          <div key={i} className="bbd-pane-cell">{renderNode(item)}</div>
        ),
      )}
    </div>
  ),
});

/** Columns of any widths side by side, for an app-like layout: a list | its detail | a rail. */
export const Panes = defineComponent({
  name: "Panes",
  props: z.object({ panes: z.array(Pane.ref), sizes: z.array(z.number().min(1).max(12)).optional() }),
  description:
    'Columns side by side in any proportions, each a Pane of stacked cards: Panes([Pane([Card("Shoes", [...])], true), Pane([Card("Detail", [...]), Card("Prices", [...])])], [1, 2]). sizes are each column\'s share (1 to 12; default equal). Below 600 px the columns stack. It goes straight in a Section\'s, Tab\'s or Collapsible\'s rows.',
  component: ({ props, renderNode }) => {
    const panes = list(props.panes);
    if (panes.length === 0) return null;
    const sizes = list(props.sizes);
    const columns = panes.map((_, i) => `minmax(0, ${typeof sizes[i] === "number" ? sizes[i] : 1}fr)`).join(" ");
    return (
      <div className="bbd-panes" style={{ "--bbd-panes": columns } as CSSProperties}>
        {renderNode(props.panes)}
      </div>
    );
  },
});
