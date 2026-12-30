// Stat cards: SparkCard, Rings, LiquidGauge, Bullet, Counter, Compare and Meter. Headline numbers count up
// once (useCountUp); screen readers get the final value at once. Display only.
import { useContext, useState, type CSSProperties } from "react";
import { area, curveMonotoneX, line } from "d3-shape";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { Loading, WaitingContext, None } from "../answers";
import { change, format, formatValue, goodWhen, list, text, tone, useCountUp, type Tone } from "./bound";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
type Fmt = z.infer<typeof format>;

/** A headline number: counts up on screen, the final value for screen readers. */
function Big({ value, fmt, className = "bbd-big" }: { value: number | null; fmt: Fmt; className?: string }) {
  const shown = useCountUp(value);
  const waiting = useContext(WaitingContext);
  if (value === null && waiting === "loading") return <span className={className}><Loading /></span>;
  return (
    <span className={className}>
      <span aria-hidden="true">{formatValue(shown, fmt)}</span>
      <span className="bbd-hidden">{formatValue(value, fmt)}</span>
    </span>
  );
}

function Delta({ current, previous, good }: { current: unknown; previous: unknown; good: unknown }) {
  const d = change(current, previous, good);
  return d ? (
    <span className="bbd-badge" data-tone={d.tone}>
      {d.text}
    </span>
  ) : null;
}

/** good, warning or bad for a share of the way to the top, by goodWhen ("up": high is good). */
const share = (f: number, good: unknown): Tone => {
  if (good === "neutral") return "info";
  const high = good === "down" ? 1 - f : f;
  return high >= 2 / 3 ? "good" : high >= 1 / 3 ? "warning" : "bad";
};

// ---- SparkCard ----

export const SparkCard = defineComponent({
  name: "SparkCard",
  props: z.object({ label: z.string(), value: z.number().nullable(), values: z.array(z.number().nullable()), format, previous: z.number().optional(), goodWhen }),
  description:
    'A headline number over an area chart of its recent values, with its change: SparkCard("Revenue", 48210, weeks.revenue, "currency", 43900). The number counts up when it appears. previous gives the change badge; goodWhen colours it.',
  component: ({ props }) => {
    const values = list(props.values).map(num);
    const points = values.flatMap((v, i) => (v === null ? [] : [[i, v] as const]));
    // The values' own range, not from zero: a spark line shows the trend.
    const lo = Math.min(...points.map((p) => p[1]));
    const hi = Math.max(...points.map((p) => p[1]), lo + 1e-9);
    const x = (i: number) => (values.length > 1 ? (i / (values.length - 1)) * 300 : 150);
    const y = (v: number) => 84 - ((v - lo) / (hi - lo)) * 76;
    const fill = area<readonly [number, number]>().x((p) => x(p[0])).y0(90).y1((p) => y(p[1])).curve(curveMonotoneX)(points);
    const edge = line<readonly [number, number]>().x((p) => x(p[0])).y((p) => y(p[1])).curve(curveMonotoneX)(points);
    return (
      <div className="bbd-spark bbd-enter">
        <span className="bbd-stat-label">{text(props.label)}</span>
        <span className="bbd-spark-row">
          <Big value={num(props.value)} fmt={props.format} />
          <Delta current={props.value} previous={props.previous} good={props.goodWhen} />
        </span>
        {points.length > 1 ? (
          <svg className="bbd-spark-chart" viewBox="0 0 300 90" preserveAspectRatio="none" aria-hidden="true">
            <path className="bbd-spark-area" d={fill ?? ""} />
            <path className="bbd-spark-line" d={edge ?? ""} vectorEffect="non-scaling-stroke" />
          </svg>
        ) : null}
      </div>
    );
  },
});

// ---- Rings ----

export const Rings = defineComponent({
  name: "Rings",
  props: z.object({ labels: z.array(z.string()), values: z.array(z.number().nullable()), targets: z.array(z.number().nullable()), format }),
  description:
    'Progress toward targets as rings, like a fitness watch: one ring shows its percent in the middle; up to 4 nest, with a legend. Rings(["Move", "Exercise", "Stand"], [420, 24, 9], [500, 30, 12], "number"). The rings fill when they appear.',
  component: ({ props }) => {
    const targets = list(props.targets);
    const values = list(props.values);
    const rings = list(props.labels)
      .slice(0, 4)
      .map((label, i) => {
        const value = num(values[i]);
        const target = num(targets[i]);
        return { label: text(label), value, target, f: value !== null && target !== null && target > 0 ? value / target : 0 };
      });
    if (rings.length === 0) return <None>No rings.</None>;
    const pct = (f: number) => `${Math.round(f * 100)}%`;
    return (
      <figure className="bbd-rings bbd-enter" role="img" aria-label={rings.map((r) => `${r.label}: ${formatValue(r.value, props.format)} of ${formatValue(r.target, props.format)} (${pct(r.f)})`).join("; ")}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          {rings.map((r, i) => {
            const radius = 52 - i * 13;
            const c = 2 * Math.PI * radius;
            return (
              <g key={i} data-series={i + 1} className="bbd-ring">
                <circle className="bbd-ring-track" cx="60" cy="60" r={radius} />
                <circle
                  className="bbd-ring-value"
                  cx="60"
                  cy="60"
                  r={radius}
                  strokeDasharray={c}
                  strokeDashoffset={c * (1 - clamp(r.f, 0, 1))}
                  style={{ "--bbd-c": c } as CSSProperties}
                  transform="rotate(-90 60 60)"
                />
              </g>
            );
          })}
          {rings.length === 1 ? (
            <text x="60" y="66" className="bbd-rings-number">
              {rings[0]!.value === null ? "—" : pct(rings[0]!.f)}
            </text>
          ) : null}
        </svg>
        <figcaption className="bbd-rings-legend">
          {rings.map((r, i) => (
            <span key={i} className="bbd-legend-item" data-series={i + 1}>
              <span className="bbd-rings-name">{r.label}</span> {formatValue(r.value, props.format)} / {formatValue(r.target, props.format)}
            </span>
          ))}
        </figcaption>
      </figure>
    );
  },
});

// ---- LiquidGauge ----

export const LiquidGauge = defineComponent({
  name: "LiquidGauge",
  props: z.object({ label: z.string(), value: z.number().nullable(), max: z.number().optional(), format, tone: tone.optional() }),
  description:
    'A round tank filled to value out of max (default 100), its surface rolling in a wave for a few seconds when it appears and again on hover: LiquidGauge("Storage used", 72, 100, "percent", "warning"). tone colours the liquid (default the accent).',
  component: ({ props }) => {
    const [run, setRun] = useState(0); // a new key replays the wave on hover
    const max = num(props.max) !== null && props.max! > 0 ? props.max! : 100;
    const value = num(props.value);
    const f = value === null ? 0 : clamp(value / max, 0, 1);
    return (
      <figure className="bbd-liquid bbd-enter" data-tone={props.tone ?? "accent"} onMouseEnter={() => setRun((n) => n + 1)} role="img" aria-label={`${text(props.label)}: ${formatValue(value, props.format)} of ${formatValue(max, props.format)}`}>
        <div className="bbd-liquid-tank" aria-hidden="true">
          <div className="bbd-liquid-fill" style={{ transform: `translateY(${((1 - f) * 100).toFixed(1)}%)` }}>
            <div key={run} className="bbd-liquid-wave" data-replay={run > 0 || undefined}>
              <svg viewBox="0 0 200 12" preserveAspectRatio="none">
                <path d="M0 6 Q 25 0 50 6 T 100 6 T 150 6 T 200 6 V 12 H 0 Z" />
              </svg>
            </div>
          </div>
          <span className="bbd-liquid-number">{formatValue(value, props.format)}</span>
        </div>
        <figcaption className="bbd-gauge-label">{text(props.label)}</figcaption>
      </figure>
    );
  },
});

// ---- Bullet ----

export const Bullet = defineComponent({
  name: "Bullet",
  props: z.object({ labels: z.array(z.string()), values: z.array(z.number().nullable()), targets: z.array(z.number().nullable()), format, bands: z.array(z.number()).optional() }),
  description:
    'Compact bars against targets, one row each on its own scale: Bullet(["Revenue", "Profit", "New customers"], [270, 22, 1340], [250, 26, 1600], "number", [60, 90, 110]). The tick is the target; bands (up to 3 rising percents of each row\'s target) shade poor, fair and good behind the bar.',
  component: ({ props }) => {
    const values = list(props.values).map(num);
    const targets = list(props.targets).map(num);
    const bands = list(props.bands).filter((b) => num(b) !== null && b > 0).sort((a, b) => a - b).slice(0, 3);
    const labels = list(props.labels);
    if (labels.length === 0) return <None>No rows.</None>;
    return (
      <ul className="bbd-bullets bbd-enter">
        {labels.map((label, i) => {
          const v = values[i] ?? null;
          const t = targets[i] ?? null;
          const top = Math.max(v ?? 0, t ?? 0, ((t ?? 0) * (bands.at(-1) ?? 0)) / 100, 1) * 1.05;
          const pct = (x: number) => `${clamp((x / top) * 100, 0, 100).toFixed(2)}%`;
          return (
            <li key={i} className="bbd-bullet">
              <span className="bbd-bullet-label">{text(label)}</span>
              <span className="bbd-bullet-track" aria-hidden="true">
                {t !== null ? [...bands].reverse().map((b, k) => <span key={k} className="bbd-bullet-range" data-band={bands.length - k} style={{ width: pct((t * b) / 100) }} />) : null}
                {v !== null ? <span className="bbd-bullet-bar" style={{ width: pct(v) }} /> : null}
                {t !== null ? <span className="bbd-bullet-target" style={{ left: pct(t) }} /> : null}
              </span>
              <span className="bbd-bullet-value">
                {formatValue(v, props.format)}
                <span className="bbd-bullet-of"> / {formatValue(t, props.format)}</span>
              </span>
            </li>
          );
        })}
      </ul>
    );
  },
});

// ---- Counter ----

export const Counter = defineComponent({
  name: "Counter",
  props: z.object({ label: z.string(), value: z.number().nullable(), format, caption: z.string().optional() }),
  description: 'One big headline number that counts up from zero when it appears, with a caption: Counter("Riders this year", 1284000, "compact", "Across 14 cities").',
  component: ({ props }) => (
    <div className="bbd-counter bbd-enter">
      <span className="bbd-stat-label">{text(props.label)}</span>
      <Big value={num(props.value)} fmt={props.format} className="bbd-big bbd-big-xl" />
      {props.caption ? <span className="bbd-counter-caption">{text(props.caption)}</span> : null}
    </div>
  ),
});

// ---- Compare ----

export const Compare = defineComponent({
  name: "Compare",
  props: z.object({
    label: z.string(),
    current: z.number().nullable(),
    previous: z.number().nullable(),
    format,
    goodWhen,
    currentLabel: z.string().optional(),
    previousLabel: z.string().optional(),
  }),
  description:
    'This period against the last: the number, its change, and a bar for each. Compare("Orders", 1840, 1610, "number", "up", "This week", "Last week"). Labels default to "Now" and "Before".',
  component: ({ props }) => {
    const cur = num(props.current);
    const prev = num(props.previous);
    const top = Math.max(cur ?? 0, prev ?? 0, 1);
    const bar = (v: number | null, name: string, kind: string) => (
      <span className="bbd-compare-row">
        <span className="bbd-compare-name">{name}</span>
        <span className="bbd-compare-track" aria-hidden="true">
          <span className="bbd-compare-bar" data-kind={kind} style={{ transform: `scaleX(${v === null ? 0 : clamp(v / top, 0, 1)})` }} />
        </span>
        <span className="bbd-compare-value">{formatValue(v, props.format)}</span>
      </span>
    );
    return (
      <div className="bbd-compare bbd-enter">
        <span className="bbd-stat-label">{text(props.label)}</span>
        <span className="bbd-spark-row">
          <Big value={cur} fmt={props.format} />
          <Delta current={cur} previous={prev} good={props.goodWhen} />
        </span>
        {bar(cur, text(props.currentLabel) || "Now", "now")}
        {bar(prev, text(props.previousLabel) || "Before", "before")}
      </div>
    );
  },
});

// ---- Meter ----

export const Meter = defineComponent({
  name: "Meter",
  props: z.object({ label: z.string(), value: z.number().nullable(), max: z.number(), format, segments: z.number().optional(), goodWhen }),
  description:
    'A segmented bar that fills like a battery: Meter("API quota used", 7400, 10000, "number", 10, "down"). segments is 4 to 20 (default 10). The fill is bad, warning or good by how full it is and goodWhen ("up", the default: fuller is better).',
  component: ({ props }) => {
    const max = num(props.max) !== null && props.max > 0 ? props.max : 1;
    const value = num(props.value);
    const f = value === null ? 0 : clamp(value / max, 0, 1);
    const n = Math.round(clamp(num(props.segments) ?? 10, 4, 20));
    const filled = Math.round(f * n);
    return (
      <div className="bbd-meter bbd-enter" data-tone={share(f, props.goodWhen)} role="meter" aria-label={text(props.label)} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? 0} aria-valuetext={`${formatValue(value, props.format)} of ${formatValue(max, props.format)}`}>
        <span className="bbd-meter-head">
          <span className="bbd-stat-label">{text(props.label)}</span>
          <span className="bbd-meter-value">
            {formatValue(value, props.format)} <span className="bbd-bullet-of">/ {formatValue(max, props.format)}</span>
          </span>
        </span>
        <span className="bbd-meter-cells" aria-hidden="true">
          {Array.from({ length: n }, (_, i) => (
            <span key={i} className="bbd-meter-cell" data-on={i < filled || undefined} style={{ animationDelay: `calc(${i} * var(--bbd-stagger))` }} />
          ))}
        </span>
      </div>
    );
  },
});
