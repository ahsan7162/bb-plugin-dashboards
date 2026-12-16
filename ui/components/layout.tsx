// Layout: the library's Card with an optional look, and Bento, cards of mixed sizes on one grid.
// A look is a hidden marker as the card body's first child; styles.css finds the card with :has(), so the
// library's own markup (and every selector on .openui-dashboard-cell > .openui-dashboard-card) is untouched.
import type { CSSProperties } from "react";
import { defineComponent, type ComponentRenderProps } from "@openuidev/react-lang";
import { library as dashboard } from "@openuidev/dashboard-library";
import { z } from "zod/v4";
import { CARD_LOOKS } from "../../shared";
import { list, text } from "./bound";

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
    if (!look) return <Base.component {...render} />;
    const content = render.props.content;
    // Only the content gets the marker; the header's controls go through renderNode as they were.
    const renderNode: ComponentRenderProps["renderNode"] = (node) =>
      node === content ? (
        <>
          <span className="bbd-look" data-look={look} hidden />
          {render.renderNode(node)}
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
