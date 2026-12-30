// Charts the library does not draw: Gauge, Radar, CalendarHeatmap, WordCloud and Tree. Display only,
// coloured with the library's tokens, each with a text alternative for screen readers.
import type { ReactNode } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { library as dashboard } from "../../vendor/dashboard-library.mjs";
import { z } from "zod/v4";
import { DAY, day, format, formatValue, goodWhen, list, text } from "./bound";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- Gauge ----

/** A point on the gauge's half circle (centre 100,100) for t from 0 (left) to 1 (right). */
const onArc = (t: number, r: number) => {
  const a = Math.PI * (1 - t);
  return `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 - r * Math.sin(a)).toFixed(2)}`;
};
const arc = (from: number, to: number, r: number) => `M ${onArc(from, r)} A ${r} ${r} 0 0 1 ${onArc(to, r)}`;

export const Gauge = defineComponent({
  name: "Gauge",
  props: z.object({
    label: z.string(),
    value: z.number().nullable(),
    min: z.number(),
    max: z.number(),
    format,
    thresholds: z.array(z.number()).optional(),
    goodWhen,
  }),
  description:
    'One value on a dial between min and max, e.g. Gauge("CPU", 72, 0, 100, "percent", [60, 85], "down"). thresholds (one or two numbers) split the dial into good, warning and bad zones, ordered by goodWhen ("up", the default: high is good); the value takes its zone\'s colour.',
  component: ({ props }) => {
    const min = num(props.min) ?? 0;
    const max = num(props.max) !== null && props.max > min ? props.max : min + 1;
    const value = num(props.value);
    const t = (v: number) => clamp((v - min) / (max - min), 0, 1);
    const cuts = list(props.thresholds).filter((c) => num(c) !== null && c > min && c < max).sort((a, b) => a - b).slice(0, 2);
    const order = cuts.length === 1 ? ["bad", "good"] : ["bad", "warning", "good"];
    const tones = props.goodWhen === "down" ? [...order].reverse() : props.goodWhen === "neutral" ? order.map(() => "info") : order;
    const bounds = [min, ...cuts, max];
    const zone = value === null || cuts.length === 0 ? null : tones[cuts.filter((c) => value >= c).length]!;
    const shown = formatValue(value, props.format);
    return (
      <figure className="bbd-gauge bbd-enter" data-tone={zone ?? "accent"} role="img" aria-label={`${text(props.label)}: ${shown}, on a scale of ${formatValue(min, props.format)} to ${formatValue(max, props.format)}`}>
        <svg viewBox="0 0 200 118" aria-hidden="true">
          {cuts.length > 0 ? bounds.slice(1).map((to, i) => <path key={i} className="bbd-gauge-zone" data-tone={tones[i]} d={arc(t(bounds[i]!), t(to), 94)} />) : null}
          <path className="bbd-gauge-track" d={arc(0, 1, 78)} />
          {value !== null && t(value) > 0 ? <path className="bbd-gauge-value" d={arc(0, t(value), 78)} /> : null}
          <text x="100" y="94" className="bbd-gauge-number">
            {shown}
          </text>
          <text x="22" y="116" className="bbd-gauge-end">
            {formatValue(min, props.format)}
          </text>
          <text x="178" y="116" className="bbd-gauge-end" textAnchor="end">
            {formatValue(max, props.format)}
          </text>
        </svg>
        <figcaption className="bbd-gauge-label">{text(props.label)}</figcaption>
      </figure>
    );
  },
});

// ---- Radar ----

type SeriesProps = { name?: string; values?: (number | null)[] };

export const Radar = defineComponent({
  name: "Radar",
  props: z.object({ axes: z.array(z.string()), series: z.array(dashboard.components.Series!.ref), format, max: z.number().optional() }),
  description:
    'Several measures per item on spokes, to compare profiles: Radar(["Speed", "Quality", "Cost", "Support", "Docs"], [Series("Vendor A", [4, 3, 5, 2, 4]), Series("Vendor B", [3, 5, 2, 4, 3])], "number", 5). 3 to 10 axes, up to 4 series; max is the outer ring (left out, the largest value).',
  component: ({ props }) => {
    const axes = list(props.axes).map(text);
    const series = list(props.series).flatMap((s) => (s?.props ? [s.props as SeriesProps] : [])).slice(0, 4);
    if (axes.length < 3 || series.length === 0) return <p className="bbd-records-none">Needs at least 3 axes and one series.</p>;
    const values = series.flatMap((s) => list(s.values).map(num)).filter((v): v is number => v !== null);
    const max = num(props.max) ?? Math.max(...values, 0);
    const scale = max > 0 ? max : 1;
    const at = (i: number, r: number) => {
      const a = (2 * Math.PI * i) / axes.length - Math.PI / 2;
      return [120 + r * Math.cos(a), 120 + r * Math.sin(a)] as const;
    };
    const ring = (f: number) => axes.map((_, i) => at(i, 90 * f).join(",")).join(" ");
    const summary = series.map((s) => `${text(s.name)}: ${axes.map((a, i) => `${a} ${formatValue(list(s.values)[i], props.format)}`).join(", ")}`).join("; ");
    return (
      <figure className="bbd-radar bbd-enter">
        <svg viewBox="-50 -10 340 260" role="img" aria-label={summary}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <polygon key={f} className="bbd-radar-ring" points={ring(f)} />
          ))}
          {axes.map((label, i) => {
            const [x, y] = at(i, 90);
            const [lx, ly] = at(i, 104);
            const anchor = Math.abs(lx - 120) < 4 ? "middle" : lx > 120 ? "start" : "end";
            return (
              <g key={i}>
                <line className="bbd-radar-spoke" x1="120" y1="120" x2={x} y2={y} />
                <text className="bbd-radar-axis" x={lx} y={ly} textAnchor={anchor} dominantBaseline="middle">
                  {label}
                </text>
              </g>
            );
          })}
          {series.map((s, k) => (
            <polygon key={k} className="bbd-radar-shape" data-series={k + 1} points={axes.map((_, i) => at(i, 90 * clamp((num(list(s.values)[i]) ?? 0) / scale, 0, 1)).join(",")).join(" ")} />
          ))}
        </svg>
        <figcaption className="bbd-legend">
          {series.map((s, k) => (
            <span key={k} className="bbd-legend-item" data-series={k + 1}>
              {text(s.name)}
            </span>
          ))}
        </figcaption>
      </figure>
    );
  },
});

// ---- CalendarHeatmap ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (at: number) => new Date(at).toISOString().slice(0, 10);

export const CalendarHeatmap = defineComponent({
  name: "CalendarHeatmap",
  props: z.object({ dates: z.array(z.string()), values: z.array(z.number().nullable()), format }),
  description:
    'A value per day on a calendar of weeks (Monday to Sunday), like a contribution graph: CalendarHeatmap(rows.date, rows.count, "number"). dates are "YYYY-MM-DD"; days with no entry stay blank. Shows the last 53 weeks of the range.',
  component: ({ props }) => {
    const byDay = new Map<number, number>();
    list(props.dates).forEach((d, i) => {
      const at = day(d);
      const v = num(list(props.values)[i]);
      if (at !== null && v !== null) byDay.set(at, (byDay.get(at) ?? 0) + v);
    });
    if (byDay.size === 0) return <p className="bbd-records-none">No days.</p>;
    const last = Math.max(...byDay.keys());
    // shortcut: a longer range shows only its last 53 weeks; page with a filter if a year is not enough.
    const first = Math.max(Math.min(...byDay.keys()), last - 370 * DAY);
    for (const at of byDay.keys()) if (at < first) byDay.delete(at); // shading and the summary count only the days shown
    const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY; // back to Monday
    const weeks = Math.floor((last - start) / DAY / 7) + 1;
    const top = Math.max(...byDay.values(), 0);
    const level = (v: number) => (v <= 0 || top <= 0 ? 0 : Math.max(1, Math.ceil((v / top) * 9)));
    const busiest = [...byDay].reduce((a, b) => (b[1] > a[1] ? b : a));
    const total = [...byDay.values()].reduce((a, b) => a + b, 0);
    const cells: ReactNode[] = [];
    for (let w = 0; w < weeks; w++) {
      const monday = start + w * 7 * DAY;
      const date = new Date(monday);
      const newMonth = w === 0 || date.getUTCDate() <= 7;
      cells.push(
        <span key={`m${w}`} className="bbd-cal-month">
          {newMonth ? MONTHS[date.getUTCMonth()] : ""}
        </span>,
      );
      for (let d = 0; d < 7; d++) {
        const at = monday + d * DAY;
        const v = byDay.get(at);
        const out = at < first || at > last;
        cells.push(<span key={at} className="bbd-cal-day" data-level={out ? undefined : level(v ?? 0)} data-out={out || undefined} title={out ? undefined : `${iso(at)}: ${formatValue(v ?? 0, props.format)}`} />);
      }
    }
    return (
      <figure className="bbd-cal bbd-enter">
        <div
          className="bbd-cal-grid"
          role="img"
          aria-label={`Daily values from ${iso(first)} to ${iso(last)}: ${formatValue(total, props.format)} in all; the busiest day was ${iso(busiest[0])} with ${formatValue(busiest[1], props.format)}.`}
          style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 12px))` }}
        >
          {cells}
        </div>
        <figcaption className="bbd-cal-key" aria-hidden="true">
          Less
          {[0, 2, 4, 6, 9].map((l) => (
            <span key={l} className="bbd-cal-day" data-level={l} />
          ))}
          More
        </figcaption>
      </figure>
    );
  },
});

// ---- WordCloud ----

export const WordCloud = defineComponent({
  name: "WordCloud",
  props: z.object({ words: z.array(z.string()), weights: z.array(z.number().nullable()), format }),
  description:
    'Words sized by weight, for the terms that come up most (search terms, error words, survey answers): WordCloud(terms.word, terms.count). Up to 60 words, the heaviest in the middle.',
  component: ({ props }) => {
    const weights = list(props.weights);
    const summed = new Map<string, number>(); // a repeated word adds up
    list(props.words).forEach((w, i) => summed.set(text(w), (summed.get(text(w)) ?? 0) + (num(weights[i]) ?? 0)));
    const words = [...summed]
      .map(([word, weight]) => ({ word, weight }))
      .filter((w) => w.word !== "" && w.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 60);
    if (words.length === 0) return <p className="bbd-records-none">No words.</p>;
    const top = words[0]!.weight;
    // Heaviest in the middle: alternate the rest to either side.
    const placed = words.reduce<typeof words>((out, w, i) => (i % 2 ? [w, ...out] : [...out, w]), []);
    return (
      <ul className="bbd-cloud bbd-enter" aria-label="Words by weight">
        {placed.map((w) => {
          const rank = words.indexOf(w);
          return (
            <li key={w.word} className="bbd-cloud-word" data-series={(rank % 8) + 1} style={{ fontSize: `${(12 + 22 * Math.sqrt(w.weight / top)).toFixed(1)}px` }} title={`${w.word}: ${formatValue(w.weight, props.format)}`}>
              {w.word}
              <span className="bbd-hidden"> ({formatValue(w.weight, props.format)})</span>
            </li>
          );
        })}
      </ul>
    );
  },
});

// ---- Tree ----

type Node = { label: string; value: number | null; children: Node[] };

export const Tree = defineComponent({
  name: "Tree",
  props: z.object({ labels: z.array(z.string()), parents: z.array(z.union([z.string(), z.literal(null)])), values: z.array(z.number().nullable()).optional(), format }),
  description:
    'A hierarchy that folds open, such as an org chart, a budget or a file tree: Tree(["Company", "Sales", "Support", "EMEA"], [null, "Company", "Company", "Sales"], [120, 70, 50, 30], "currency"). Each item names its parent\'s label (null for a top item); labels must be unique. values are optional, shown with a bar against the largest sibling.',
  component: ({ props }) => {
    const labels = list(props.labels).map(text);
    const parents = list(props.parents);
    const values = list(props.values);
    const nodes = new Map(labels.map((label, i) => [label, { label, value: num(values[i]), children: [] } as Node]));
    const roots: Node[] = [];
    labels.forEach((label, i) => {
      const parent = nodes.get(text(parents[i]));
      const node = nodes.get(label)!;
      if (parent && parent !== node) parent.children.push(node);
      else roots.push(node);
    });
    if (roots.length === 0) return <p className="bbd-records-none">No items.</p>;
    const seen = new Set<Node>(); // a loop in the parents is drawn once, then stops
    const branch = (items: Node[], depth: number): ReactNode => {
      const top = Math.max(...items.map((n) => n.value ?? 0), 0);
      return (
        <ul className="bbd-tree-list">
          {items.map((node) => {
            if (seen.has(node)) return null;
            seen.add(node);
            const row = (
              <span className="bbd-tree-row">
                <span className="bbd-tree-label">{node.label}</span>
                {node.value !== null ? (
                  <>
                    <span className="bbd-tree-bar" aria-hidden="true">
                      <span style={{ transform: `scaleX(${top > 0 ? clamp(node.value / top, 0, 1) : 0})` }} />
                    </span>
                    <span className="bbd-tree-value">{formatValue(node.value, props.format)}</span>
                  </>
                ) : null}
              </span>
            );
            return (
              <li key={node.label}>
                {node.children.length > 0 ? (
                  <details className="bbd-tree-node" open={depth === 0}>
                    <summary>{row}</summary>
                    {branch(node.children, depth + 1)}
                  </details>
                ) : (
                  <div className="bbd-tree-leaf">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      );
    };
    return <div className="bbd-tree bbd-enter">{branch(roots, 0)}</div>;
  },
});
