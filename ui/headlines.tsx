// A dashboard's first numbers outside it: in the card in a reply and on bb's home page. The server works them out
// (server/headline.ts); this only draws them. bb runs this file when it starts, so it stays small.
export type Headline = { label: string; text: string; delta: { text: string; tone: "neutral" | "good" | "bad" } | null; trend: number[] };
const TONES = { good: "text-[var(--success)]", bad: "text-[var(--destructive-text)]", neutral: "text-muted-foreground" };

function Spark({ values }: { values: number[] }) {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 64},${high === low ? 9 : 17 - ((v - low) / (high - low)) * 16}`).join(" ");
  return (
    <svg className="mt-1 h-[18px] w-16 text-muted-foreground" viewBox="0 0 64 18" fill="none" aria-hidden="true">
      <polyline points={points} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Headlines({ headlines, asOf }: { headlines: Headline[]; asOf: number | null }) {
  if (headlines.length === 0) return null;
  return (
    <>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-3">
        {headlines.map((h) => (
          <div key={h.label} className="min-w-0">
            <dt className="max-w-48 truncate text-xs text-muted-foreground" title={h.label}>{h.label}</dt>
            <dd className="flex items-baseline gap-1.5">
              <span className="max-w-64 truncate text-lg font-medium tabular-nums text-foreground">{h.text}</span>
              {h.delta && <span className={`text-xs tabular-nums ${TONES[h.delta.tone]}`}>{h.delta.text}</span>}
            </dd>
            {h.trend.length > 1 && <dd><Spark values={h.trend} /></dd>}
          </div>
        ))}
      </dl>
      {asOf !== null && <p className="mt-2 text-xs text-muted-foreground">As of {new Date(asOf).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</p>}
    </>
  );
}
