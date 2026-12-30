// More charts: Sunburst, CirclePack, Chord, Bump, Streamgraph, Ridgeline, Rose, Waffle, Candlestick and
// Network. SVG, coloured with the library's series tokens, each with a text summary for screen readers.
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { pack, partition, stratify, type HierarchyNode } from "d3-hierarchy";
import { arc, area, curveBasis, curveBumpX, line, stack, stackOffsetWiggle, stackOrderInsideOut } from "d3-shape";
import { defineComponent } from "@openuidev/react-lang";
import { library as dashboard } from "../../vendor/dashboard-library.mjs";
import { z } from "zod/v4";
import { None } from "../answers";
import { format, formatValue, list, text } from "./bound";
import { Glyph, icon } from "./icons";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const series = z.array(dashboard.components.Series!.ref);
type SeriesProps = { name?: string; values?: (number | null)[] };
const seriesOf = (value: unknown) => list(value as { props?: SeriesProps }[]).flatMap((s) => (s?.props ? [{ name: text(s.props.name), values: list(s.props.values).map(num) }] : []));
const none = (message: string) => <None>{message}</None>;
const nth = (i: number) => (i % 8) + 1;

/** The figure's width in px (600 until measured), so a wide chart draws at 1:1 and its text stays 11 px. */
function useWidth() {
  const [width, setWidth] = useState(600);
  const observer = useRef<ResizeObserver | null>(null);
  // A callback ref: the figure can mount later than the component (it shows a note until data arrives).
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    if (!el || typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(([entry]) => entry && setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.current.observe(el);
  }, []);
  return [ref, width] as const;
}

/** Legend chips for series colours 1..8. */
const Legend = ({ names }: { names: string[] }) => (
  <figcaption className="bbd-legend">
    {names.map((name, k) => (
      <span key={k} className="bbd-legend-item" data-series={nth(k)}>
        {name}
      </span>
    ))}
  </figcaption>
);

// ---- Hierarchies: Sunburst and CirclePack ----

type Item = { id: string; parent: string | null; value: number };
const ROOT = "\u0000all";

/** labels, parents and values as a d3 hierarchy, under one invisible root when there are several tops; null on a loop. */
function tree(labels: unknown, parents: unknown, values: unknown): HierarchyNode<Item> | null {
  const names = list(labels as string[]).map(text);
  const ps = list(parents as (string | null)[]);
  const vs = list(values as (number | null)[]);
  const known = new Set(names);
  const items: Item[] = names.map((id, i) => ({ id, parent: known.has(text(ps[i])) && text(ps[i]) !== id ? text(ps[i]) : ROOT, value: Math.max(0, num(vs[i]) ?? 0) }));
  if (items.length === 0 || known.size !== names.length) return null;
  try {
    const root = stratify<Item>()
      .id((d) => d.id)
      .parentId((d) => d.parent)([{ id: ROOT, parent: null, value: 0 }, ...items]);
    return root.sum((d) => (items.some((c) => c.parent === d.id) ? 0 : d.value)).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  } catch {
    return null; // a loop in the parents
  }
}
// A new object per component: the library names a component by its props schema, so two cannot share one.
const hierarchyProps = () => z.object({ labels: z.array(z.string()), parents: z.array(z.union([z.string(), z.literal(null)])), values: z.array(z.number().nullable()), format });
const topOf = (node: HierarchyNode<Item>) => node.ancestors().find((a) => a.depth === 1) ?? node;
const say = (root: HierarchyNode<Item>, f: unknown) => `${formatValue(root.value, f as never)} in all: ${(root.children ?? []).map((c) => `${c.data.id} ${formatValue(c.value, f as never)}`).join(", ")}`;

export const Sunburst = defineComponent({
  name: "Sunburst",
  props: hierarchyProps(),
  description:
    'A hierarchy as rings around the total: each ring a level, each slice sized by value. Sunburst(["Web", "Search", "Social", "Ads", "Organic"], [null, "Web", "Web", "Search", "Search"], [0, 0, 340, 520, 880], "number"). Labels are unique; a parent\'s size is the sum of its leaves.',
  component: ({ props }) => {
    const root = tree(props.labels, props.parents, props.values);
    if (!root || !root.value) return none("No hierarchy to draw.");
    const levels = root.height;
    partition<Item>().size([2 * Math.PI, levels + 1])(root);
    const R = 110;
    const ring = R / (levels + 1);
    const tops = root.children ?? [];
    const slice = arc<{ x0: number; x1: number; y0: number; y1: number }>()
      .startAngle((d) => d.x0)
      .endAngle((d) => d.x1)
      .innerRadius((d) => d.y0 * ring)
      .outerRadius((d) => d.y1 * ring - 1)
      .padAngle(0.006);
    return (
      <figure className="bbd-plot bbd-enter">
        <svg viewBox="-120 -120 240 240" className="bbd-plot-square" role="img" aria-label={say(root, props.format)}>
          {root.descendants().slice(1).map((n, i) => {
            const d = n as HierarchyNode<Item> & { x0: number; x1: number; y0: number; y1: number };
            return (
              <path key={i} className="bbd-sun-slice" data-series={nth(tops.indexOf(topOf(n)))} data-depth={Math.min(n.depth, 4)} d={slice(d) ?? ""}>
                <title>{`${n.ancestors().reverse().slice(1).map((a) => a.data.id).join(" › ")}: ${formatValue(n.value, props.format)}`}</title>
              </path>
            );
          })}
          <text className="bbd-plot-center" y="2">
            {formatValue(root.value, props.format)}
          </text>
        </svg>
        <Legend names={tops.map((t) => t.data.id)} />
      </figure>
    );
  },
});

export const CirclePack = defineComponent({
  name: "CirclePack",
  props: hierarchyProps(),
  description:
    'A hierarchy as nested bubbles, each sized by value: CirclePack(["Shop", "Bikes", "Parts", "Road", "City", "Tyres"], [null, "Shop", "Shop", "Bikes", "Bikes", "Parts"], [0, 0, 0, 420, 310, 180], "currency"). Same arguments as Sunburst; the biggest leaves are named.',
  component: ({ props }) => {
    const root = tree(props.labels, props.parents, props.values);
    if (!root || !root.value) return none("No hierarchy to draw.");
    pack<Item>().size([240, 240]).padding(3)(root);
    const tops = root.children ?? [];
    return (
      <figure className="bbd-plot bbd-enter">
        <svg viewBox="0 0 240 240" className="bbd-plot-square" role="img" aria-label={say(root, props.format)}>
          {root.descendants().slice(1).map((n, i) => {
            const c = n as HierarchyNode<Item> & { x: number; y: number; r: number };
            const leaf = !n.children;
            return (
              <g key={i}>
                <circle className="bbd-pack-circle" data-leaf={leaf || undefined} data-series={nth(tops.indexOf(topOf(n)))} cx={c.x} cy={c.y} r={c.r}>
                  <title>{`${n.data.id}: ${formatValue(n.value, props.format)}`}</title>
                </circle>
                {leaf && c.r > 16 ? (
                  <text className="bbd-pack-label" x={c.x} y={c.y + 3}>
                    {n.data.id.length * 5.5 > c.r * 2 ? `${n.data.id.slice(0, Math.max(1, Math.floor(c.r / 3)))}…` : n.data.id}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        <Legend names={tops.map((t) => t.data.id)} />
      </figure>
    );
  },
});

// ---- Chord ----

const flowProps = z.object({ from: z.array(z.string()), to: z.array(z.string()), values: z.array(z.number().nullable()), format });

export const Chord = defineComponent({
  name: "Chord",
  props: flowProps,
  description:
    'Flows between groups around a circle, each ribbon as wide as its amount: Chord(["Sales", "Sales", "Support"], ["Support", "Product", "Product"], [120, 45, 80], "number"). Each group\'s arc is all it sends and receives; a ribbon takes its sender\'s colour.',
  component: ({ props }) => {
    const values = list(props.values).map(num);
    const to = list(props.to).map(text);
    const flows = list(props.from)
      .map((f, i) => ({ from: text(f), to: to[i] ?? "", value: Math.max(0, values[i] ?? 0) }))
      .filter((f) => f.from && f.to && f.from !== f.to && f.value > 0);
    const names = [...new Set(flows.flatMap((f) => [f.from, f.to]))];
    const total = flows.reduce((a, f) => a + f.value, 0) * 2;
    if (names.length < 2 || total === 0) return none("No flows between groups.");
    const gap = 0.04;
    const scale = (2 * Math.PI - gap * names.length) / total;
    // Each group's arc: what it sends (in order of receiver), then what it receives (in order of sender).
    const groups: { name: string; a0: number; a1: number }[] = [];
    const ends = new Map<string, [number, number]>(); // "out:i:j" or "in:i:j" → angles
    let a = 0;
    names.forEach((name) => {
      const a0 = a;
      for (const [kind, mine] of [["out", "from"], ["in", "to"]] as const)
        flows.forEach((f, k) => {
          if (f[mine] !== name) return;
          ends.set(`${kind}:${k}`, [a, a + f.value * scale]);
          a += f.value * scale;
        });
      groups.push({ name, a0, a1: a });
      a += gap;
    });
    const R = 92;
    const p = (angle: number) => `${(R * Math.sin(angle)).toFixed(2)} ${(-R * Math.cos(angle)).toFixed(2)}`;
    const ribbon = ([s0, s1]: [number, number], [t0, t1]: [number, number]) =>
      `M ${p(s0)} A ${R} ${R} 0 ${s1 - s0 > Math.PI ? 1 : 0} 1 ${p(s1)} Q 0 0 ${p(t0)} A ${R} ${R} 0 ${t1 - t0 > Math.PI ? 1 : 0} 1 ${p(t1)} Q 0 0 ${p(s0)} Z`;
    const band = arc<{ a0: number; a1: number }>().innerRadius(R + 2).outerRadius(R + 12).startAngle((g) => g.a0).endAngle((g) => g.a1);
    return (
      <figure className="bbd-plot bbd-enter">
        <svg viewBox="-150 -125 300 250" className="bbd-plot-square" role="img" aria-label={flows.map((f) => `${f.from} to ${f.to}: ${formatValue(f.value, props.format)}`).join("; ")}>
          {flows.map((f, k) => (
            <path key={k} className="bbd-chord-ribbon" data-series={nth(names.indexOf(f.from))} d={ribbon(ends.get(`out:${k}`)!, ends.get(`in:${k}`)!)}>
              <title>{`${f.from} → ${f.to}: ${formatValue(f.value, props.format)}`}</title>
            </path>
          ))}
          {groups.map((g, i) => {
            const mid = (g.a0 + g.a1) / 2;
            const [x, y] = [(R + 18) * Math.sin(mid), -(R + 18) * Math.cos(mid)];
            return (
              <g key={g.name}>
                <path className="bbd-chord-group" data-series={nth(i)} d={band(g) ?? ""} />
                <text className="bbd-plot-axis" x={x} y={y} textAnchor={Math.abs(x) < 6 ? "middle" : x > 0 ? "start" : "end"} dominantBaseline="middle">
                  {g.name}
                </text>
              </g>
            );
          })}
        </svg>
      </figure>
    );
  },
});

// ---- Bump ----

export const Bump = defineComponent({
  name: "Bump",
  props: z.object({ labels: z.array(z.string()), series, lowerIsBetter: z.boolean().optional() }),
  description:
    'Ranks over time as lines that cross when places change, like a league table by week: Bump(["W1", "W2", "W3", "W4"], [Series("Ana", [42, 51, 48, 60]), Series("Ben", [50, 47, 55, 52])]). Series hold scores; the highest each period ranks 1 (lowerIsBetter true for times or costs). Up to 10 series.',
  component: ({ props }) => {
    const [box, W] = useWidth();
    const periods = list(props.labels).map(text);
    const rows = seriesOf(props.series).slice(0, 10);
    if (periods.length < 2 || rows.length < 2) return none("Needs at least 2 periods and 2 series.");
    const ranks = rows.map(() => periods.map(() => null as number | null));
    periods.forEach((_, j) => {
      const order = rows.map((r, k) => ({ k, v: r.values[j] ?? null })).filter((e) => e.v !== null);
      order.sort((a, b) => (props.lowerIsBetter ? a.v! - b.v! : b.v! - a.v!));
      order.forEach((e, place) => (ranks[e.k]![j] = place + 1));
    });
    const left = 30;
    const right = 110;
    const x = (j: number) => left + (j / (periods.length - 1)) * (W - left - right);
    const y = (rank: number) => 16 + (rank - 1) * 28;
    const H = y(rows.length) + 24;
    const path = line<number | null>()
      .defined((r) => r !== null)
      .x((_, j) => x(j))
      .y((r) => y(r!))
      .curve(curveBumpX);
    return (
      <figure ref={box} className="bbd-plot bbd-enter">
        <svg viewBox={`0 0 ${W} ${H}`} className="bbd-plot-wide" role="img" aria-label={rows.map((r, k) => `${r.name}: ${ranks[k]!.map((n, j) => `${periods[j]} #${n ?? "–"}`).join(", ")}`).join("; ")}>
          {periods.map((p, j) => (
            <text key={j} className="bbd-plot-axis" x={x(j)} y={H - 4} textAnchor="middle">
              {p}
            </text>
          ))}
          {rows.map((r, k) => {
            const last = ranks[k]!.map((n, j) => (n === null ? -1 : j)).reduce((a, b) => Math.max(a, b), -1);
            return (
              <g key={k} data-series={nth(k)} className="bbd-bump">
                <path className="bbd-bump-line" d={path(ranks[k]!) ?? ""} />
                {ranks[k]!.map((n, j) =>
                  n === null ? null : (
                    <g key={j}>
                      <circle className="bbd-bump-dot" cx={x(j)} cy={y(n)} r="9" />
                      <text className="bbd-bump-rank" x={x(j)} y={y(n) + 3.5}>
                        {n}
                      </text>
                    </g>
                  ),
                )}
                {last >= 0 ? (
                  <text className="bbd-bump-name" x={x(last) + 16} y={y(ranks[k]![last]!) + 4}>
                    {r.name}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </figure>
    );
  },
});

// ---- Streamgraph and Ridgeline ----

/** Up to about 8 evenly spaced x labels. */
const ticks = (periods: string[], x: (j: number) => number, y: number): ReactNode[] => {
  const every = Math.max(1, Math.ceil(periods.length / 8));
  return periods.flatMap((p, j) =>
    j % every === 0
      ? [
          <text key={j} className="bbd-plot-axis" x={x(j)} y={y} textAnchor="middle">
            {p}
          </text>,
        ]
      : [],
  );
};

export const Streamgraph = defineComponent({
  name: "Streamgraph",
  props: z.object({ labels: z.array(z.string()), series, format }),
  description:
    'How a mix changes over time as flowing layers around a centre line: Streamgraph(months, [Series("Mobile", [..]), Series("Web", [..]), Series("API", [..])], "number"). Shape over exact values; for exact totals use a stacked TimeSeries. Up to 8 series.',
  component: ({ props }) => {
    const [box, W] = useWidth();
    const periods = list(props.labels).map(text);
    const rows = seriesOf(props.series).slice(0, 8);
    if (periods.length < 2 || rows.length === 0) return none("Needs at least 2 periods and one series.");
    const data = periods.map((_, j) => Object.fromEntries(rows.map((r, k) => [String(k), Math.max(0, r.values[j] ?? 0)])));
    const layers = stack<Record<string, number>>()
      .keys(rows.map((_, k) => String(k)))
      .offset(stackOffsetWiggle)
      .order(stackOrderInsideOut)(data);
    const lo = Math.min(...layers.flatMap((l) => l.map((p) => p[0])));
    const hi = Math.max(...layers.flatMap((l) => l.map((p) => p[1])), lo + 1);
    const x = (j: number) => 24 + (j / (periods.length - 1)) * (W - 48);
    const y = (v: number) => 10 + (1 - (v - lo) / (hi - lo)) * 200;
    const shape = area<[number, number]>()
      .x((_, j) => x(j))
      .y0((p) => y(p[0]))
      .y1((p) => y(p[1]))
      .curve(curveBasis);
    const totals = rows.map((r) => formatValue(r.values.reduce<number>((a, v) => a + (v ?? 0), 0), props.format));
    return (
      <figure ref={box} className="bbd-plot bbd-enter">
        <svg viewBox={`0 0 ${W} 236`} className="bbd-plot-wide" role="img" aria-label={`Over ${periods[0]} to ${periods.at(-1)}: ${rows.map((r, k) => `${r.name} ${totals[k]}`).join(", ")}`}>
          {layers.map((l) => (
            <path key={l.key} className="bbd-stream-layer" data-series={nth(Number(l.key))} d={shape(l as unknown as [number, number][]) ?? ""}>
              <title>{`${rows[Number(l.key)]!.name}: ${totals[Number(l.key)]}`}</title>
            </path>
          ))}
          {ticks(periods, x, 230)}
        </svg>
        <Legend names={rows.map((r) => r.name)} />
      </figure>
    );
  },
});

export const Ridgeline = defineComponent({
  name: "Ridgeline",
  props: z.object({ labels: z.array(z.string()), series }),
  description:
    'Many distributions or profiles stacked as overlapping ridges, one per series, on a shared x axis: Ridgeline(["0", "100", "200", "300", "400 ms"], [Series("Mon", [2, 14, 30, 9, 3]), Series("Tue", [1, 10, 34, 15, 4])]). Good for latency per day or activity per hour. Up to 12 series.',
  component: ({ props }) => {
    const [box, W] = useWidth();
    const periods = list(props.labels).map(text);
    const rows = seriesOf(props.series).slice(0, 12);
    if (periods.length < 2 || rows.length === 0) return none("Needs at least 2 points and one series.");
    const top = Math.max(...rows.flatMap((r) => r.values.map((v) => v ?? 0)), 1);
    const step = 26;
    const left = 70;
    const x = (j: number) => left + (j / (periods.length - 1)) * (W - 24 - left);
    const base = (k: number) => 40 + k * step;
    const H = base(rows.length - 1) + 30;
    return (
      <figure ref={box} className="bbd-plot bbd-enter">
        <svg viewBox={`0 0 ${W} ${H}`} className="bbd-plot-wide" role="img" aria-label={rows.map((r) => `${r.name}: peak at ${periods[r.values.indexOf(Math.max(...r.values.map((v) => v ?? 0)))] ?? "—"}`).join("; ")}>
          {rows.map((r, k) => {
            const ridge = area<number | null>()
              .x((_, j) => x(j))
              .y0(base(k))
              .y1((v) => base(k) - ((v ?? 0) / top) * step * 1.8)
              .curve(curveBasis);
            return (
              <g key={k} data-series={nth(k)} className="bbd-ridge">
                <path className="bbd-ridge-area" d={ridge(r.values) ?? ""} />
                <text className="bbd-plot-axis" x={left - 8} y={base(k)} textAnchor="end">
                  {r.name}
                </text>
              </g>
            );
          })}
          {ticks(periods, x, H - 6)}
        </svg>
      </figure>
    );
  },
});

// ---- Rose ----

export const Rose = defineComponent({
  name: "Rose",
  props: z.object({ labels: z.array(z.string()), values: z.array(z.number().nullable()), format }),
  description:
    'A polar area (Nightingale) chart: equal wedges whose length shows the value, for cycles such as hours of the day, weekdays or months: Rose(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], [120, 98, 130, 142, 180, 260, 210], "number"). 3 to 24 wedges.',
  component: ({ props }) => {
    const labels = list(props.labels).map(text).slice(0, 24);
    const values = list(props.values).map(num);
    if (labels.length < 3) return none("Needs at least 3 wedges.");
    const top = Math.max(...values.map((v) => v ?? 0), 1);
    const step = (2 * Math.PI) / labels.length;
    const R = 100;
    const wedge = arc<number>()
      .innerRadius(0)
      .outerRadius((i) => Math.sqrt(Math.max(0, values[i] ?? 0) / top) * R)
      .startAngle((i) => i * step)
      .endAngle((i) => (i + 1) * step)
      .padAngle(0.02)
      .cornerRadius(2);
    return (
      <figure className="bbd-plot bbd-enter">
        <svg viewBox="-135 -125 270 250" className="bbd-plot-square" role="img" aria-label={labels.map((l, i) => `${l} ${formatValue(values[i], props.format)}`).join(", ")}>
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <circle key={f} className="bbd-radar-ring" r={Math.sqrt(f) * R} />
          ))}
          {labels.map((l, i) => {
            const mid = (i + 0.5) * step;
            const [x, y] = [(R + 14) * Math.sin(mid), -(R + 14) * Math.cos(mid)];
            return (
              <g key={i}>
                <path className="bbd-rose-wedge" data-series="1" d={wedge(i) ?? ""}>
                  <title>{`${l}: ${formatValue(values[i], props.format)}`}</title>
                </path>
                <text className="bbd-plot-axis" x={x} y={y} textAnchor={Math.abs(x) < 6 ? "middle" : x > 0 ? "start" : "end"} dominantBaseline="middle">
                  {l}
                </text>
              </g>
            );
          })}
        </svg>
      </figure>
    );
  },
});

// ---- Waffle ----

/** Whole cells out of 100 per value, the remainder to the largest fractions. */
export function hundredths(values: number[]): number[] {
  const total = values.reduce((a, v) => a + v, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const cells = exact.map(Math.floor);
  const order = exact.map((e, i) => ({ i, rest: e - Math.floor(e) })).sort((a, b) => b.rest - a.rest);
  for (let k = 0; k < 100 - cells.reduce((a, c) => a + c, 0); k++) cells[order[k % order.length]!.i]! += 1;
  return cells;
}

export const Waffle = defineComponent({
  name: "Waffle",
  props: z.object({ labels: z.array(z.string()), values: z.array(z.number().nullable()), format, icon: icon.optional() }),
  description:
    'Shares as 100 squares in a 10 by 10 grid, so "7 in 10" reads at a glance: Waffle(["Mobile", "Desktop", "Tablet"], [6200, 3100, 700], "number"). With icon (an Icon name such as "user"), the squares are icons: a pictogram. Up to 8 parts.',
  component: ({ props }) => {
    const labels = list(props.labels).map(text).slice(0, 8);
    const values = labels.map((_, i) => Math.max(0, num(list(props.values)[i]) ?? 0));
    const cells = hundredths(values);
    if (cells.every((c) => c === 0)) return none("Nothing to share out.");
    const owner = cells.flatMap((c, i) => Array.from({ length: c }, () => i));
    return (
      <figure className="bbd-waffle bbd-enter">
        <div className="bbd-waffle-grid" role="img" aria-label={labels.map((l, i) => `${l} ${cells[i]}%`).join(", ")}>
          {owner.map((i, k) => (
            <span key={k} className="bbd-waffle-cell" data-series={nth(i)} data-icon={props.icon ? "" : undefined} style={{ animationDelay: `calc(${Math.floor(k / 10) + (k % 10)} * var(--bbd-stagger) / 2)` }}>
              {props.icon ? <Glyph name={props.icon} size={16} /> : null}
            </span>
          ))}
        </div>
        <figcaption className="bbd-legend bbd-waffle-legend">
          {labels.map((l, i) => (
            <span key={i} className="bbd-legend-item" data-series={nth(i)}>
              {l} <b>{num(list(props.values)[i]) === null ? "—" : `${cells[i]}%`}</b> <span className="bbd-bullet-of">{formatValue(num(list(props.values)[i]) === null ? null : values[i], props.format)}</span>
            </span>
          ))}
        </figcaption>
      </figure>
    );
  },
});

// ---- Candlestick ----

export const Candlestick = defineComponent({
  name: "Candlestick",
  props: z.object({ labels: z.array(z.string()), opens: z.array(z.number().nullable()), highs: z.array(z.number().nullable()), lows: z.array(z.number().nullable()), closes: z.array(z.number().nullable()), format }),
  description:
    'Open, high, low and close per period: prices, or any range with a start and end such as daily latency. Candlestick(days, rows.open, rows.high, rows.low, rows.close, "currency-precise"). A rising candle (close above open) is good, a falling one bad.',
  component: ({ props }) => {
    const [box, W] = useWidth();
    const periods = list(props.labels).map(text);
    const [o, h, l, c] = [props.opens, props.highs, props.lows, props.closes].map((a) => list(a).map(num));
    const candles = periods.flatMap((p, j) => (o![j] != null && h![j] != null && l![j] != null && c![j] != null ? [{ p, j, o: o![j]!, h: h![j]!, l: l![j]!, c: c![j]! }] : []));
    if (candles.length === 0) return none("No complete candles.");
    const lo = Math.min(...candles.map((k) => k.l));
    const hi = Math.max(...candles.map((k) => k.h), lo + 1e-9);
    const pad = (hi - lo) * 0.06;
    const y = (v: number) => 10 + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * 200;
    const left = 64;
    const band = (W - left - 10) / periods.length;
    const x = (j: number) => left + (j + 0.5) * band;
    const w = Math.max(2, Math.min(16, band * 0.6));
    return (
      <figure ref={box} className="bbd-plot bbd-enter">
        <svg viewBox={`0 0 ${W} 236`} className="bbd-plot-wide" role="img" aria-label={`From ${formatValue(candles[0]!.o, props.format)} to ${formatValue(candles.at(-1)!.c, props.format)}; low ${formatValue(lo, props.format)}, high ${formatValue(hi, props.format)}`}>
          {[0, 1 / 3, 2 / 3, 1].map((f) => {
            const v = lo + f * (hi - lo);
            return (
              <g key={f}>
                <line className="bbd-radar-spoke" x1={left} x2={W - 10} y1={y(v)} y2={y(v)} />
                <text className="bbd-plot-axis" x={left - 6} y={y(v) + 3} textAnchor="end">
                  {formatValue(v, props.format)}
                </text>
              </g>
            );
          })}
          {candles.map((k) => (
            <g key={k.j} className="bbd-candle" data-tone={k.c >= k.o ? "good" : "bad"}>
              <title>{`${k.p}: open ${formatValue(k.o, props.format)}, high ${formatValue(k.h, props.format)}, low ${formatValue(k.l, props.format)}, close ${formatValue(k.c, props.format)}`}</title>
              <line className="bbd-candle-wick" x1={x(k.j)} x2={x(k.j)} y1={y(k.h)} y2={y(k.l)} />
              <rect className="bbd-candle-body" x={x(k.j) - w / 2} width={w} y={y(Math.max(k.o, k.c))} height={Math.max(1, Math.abs(y(k.o) - y(k.c)))} rx="1" />
            </g>
          ))}
          {ticks(periods, x, 230)}
        </svg>
      </figure>
    );
  },
});

// ---- Network ----

type Point = { x: number; y: number; vx: number; vy: number };

/**
 * A force layout run to rest: nodes start evenly on a circle (no randomness, so the same data always
 * draws the same picture), push each other apart, and links pull them together.
 */
export function settle(count: number, links: [number, number][], steps = 300): Point[] {
  const nodes = Array.from({ length: count }, (_, i) => ({ x: 100 * Math.cos((2 * Math.PI * i) / count), y: 100 * Math.sin((2 * Math.PI * i) / count), vx: 0, vy: 0 }));
  for (let step = 0; step < steps; step++) {
    const heat = 1 - step / steps;
    for (let i = 0; i < count; i++)
      for (let j = i + 1; j < count; j++) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        const dx = b.x - a.x || 0.01;
        const dy = b.y - a.y || 0.01;
        const f = 900 / Math.max(dx * dx + dy * dy, 25);
        a.vx -= dx * f * 0.05;
        a.vy -= dy * f * 0.05;
        b.vx += dx * f * 0.05;
        b.vy += dy * f * 0.05;
      }
    for (const [i, j] of links) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const f = ((d - 55) / d) * 0.08;
      a.vx += dx * f;
      a.vy += dy * f;
      b.vx -= dx * f;
      b.vy -= dy * f;
    }
    for (const n of nodes) {
      n.vx = (n.vx - n.x * 0.01) * 0.6;
      n.vy = (n.vy - n.y * 0.01) * 0.6;
      n.x += n.vx * heat;
      n.y += n.vy * heat;
    }
  }
  return nodes;
}

export const Network = defineComponent({
  name: "Network",
  props: z.object({ from: z.array(z.string()), to: z.array(z.string()), values: z.array(z.number().nullable()).optional(), groups: z.array(z.string().nullable()).optional() }),
  description:
    'Things and the links between them, laid out so linked ones sit close: Network(["web", "web", "api", "api"], ["api", "auth", "db", "queue"], [120, 40, 300, 80]). Nodes come from from and to; values set link widths; groups (one per link, for its from node) colour the nodes. Up to 60 nodes and 200 links.',
  component: ({ props }) => {
    const [box, W] = useWidth();
    const to = list(props.to).map(text);
    const values = list(props.values).map(num);
    const groups = list(props.groups).map(text);
    const pairs = list(props.from)
      .map((f, i) => ({ from: text(f), to: to[i] ?? "", value: values[i] ?? 1, group: groups[i] ?? "" }))
      .filter((p) => p.from && p.to && p.from !== p.to)
      .slice(0, 200);
    const names = [...new Set(pairs.flatMap((p) => [p.from, p.to]))].slice(0, 60);
    const at = new Map(names.map((n, i) => [n, i]));
    const links = pairs.filter((p) => at.has(p.from) && at.has(p.to));
    const key = JSON.stringify([names, links.map((l) => [l.from, l.to])]);
    // Keyed on the names and links only: the layout's whole input, so a re-render never moves a node.
    const nodes = useMemo(() => settle(names.length, links.map((l) => [at.get(l.from)!, at.get(l.to)!])), [key]);
    if (names.length < 2) return none("No links to draw.");
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const s = Math.min((W - 140) / Math.max(x1 - x0, 1), 220 / Math.max(y1 - y0, 1));
    const px = (i: number) => (W - (x1 - x0) * s) / 2 + (nodes[i]!.x - x0) * s; // centred
    const py = (i: number) => 20 + (nodes[i]!.y - y0) * s;
    const degree = names.map((n) => links.filter((l) => l.from === n || l.to === n).length);
    const groupOf = names.map((n) => links.find((l) => l.from === n && l.group)?.group ?? "");
    const groupNames = [...new Set(groupOf.filter(Boolean))];
    const top = Math.max(...links.map((l) => l.value), 1);
    return (
      <figure ref={box} className="bbd-plot bbd-enter">
        <svg viewBox={`0 0 ${W} 260`} className="bbd-plot-wide" role="img" aria-label={`${names.length} nodes, ${links.length} links: ${links.slice(0, 12).map((l) => `${l.from} to ${l.to}`).join(", ")}${links.length > 12 ? ", …" : ""}`}>
          {links.map((l, k) => (
            <line key={k} className="bbd-net-link" x1={px(at.get(l.from)!)} y1={py(at.get(l.from)!)} x2={px(at.get(l.to)!)} y2={py(at.get(l.to)!)} strokeWidth={1 + (l.value / top) * 4} />
          ))}
          {names.map((n, i) => (
            <g key={n} className="bbd-net-node" data-series={groupOf[i] ? nth(groupNames.indexOf(groupOf[i]!)) : 1}>
              <circle cx={px(i)} cy={py(i)} r={5 + Math.min(degree[i]!, 8) * 1.5}>
                <title>{`${n}: ${degree[i]} link${degree[i] === 1 ? "" : "s"}`}</title>
              </circle>
              <text className="bbd-plot-axis" x={px(i)} y={py(i) - 10 - Math.min(degree[i]!, 8) * 1.5} textAnchor="middle">
                {n}
              </text>
            </g>
          ))}
        </svg>
        {groupNames.length > 0 ? <Legend names={groupNames} /> : null}
      </figure>
    );
  },
});

