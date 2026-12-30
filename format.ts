// Numbers as text, for the browser and the server alike. Imports nothing.
export type Format = string | { type?: string; currency?: string; decimals?: number; prefix?: string; suffix?: string } | null | undefined;

/**
 * A number as a Format says, for this plugin's components and, on the server, a dashboard's headline numbers.
 * shortcut: a copy of the library's formatter (en-US, USD, no axis variants; bound.test.ts pins where they agree),
 * which the package does not export; switch to it if it ever does.
 */
export function formatValue(value: unknown, f: Format): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return value === null || value === undefined || value === "" ? "—" : String(value);
  const { type = "number", currency = "USD", decimals, prefix = "", suffix = "" } = typeof f === "string" ? { type: f } : (f ?? {});
  const n = (v: number, o: Intl.NumberFormatOptions) => new Intl.NumberFormat("en-US", o).format(v);
  const digits = (fallback: number) => ({ maximumFractionDigits: decimals ?? fallback });
  const abs = Math.abs(value);
  const compact = digits((abs >= 1e6 && abs < 1e7) || (abs >= 1e9 && abs < 1e10) ? 2 : abs >= 1e3 ? 1 : 0); // 4.21M, 12.9K, 950
  const out = ({
    number: () => n(value, digits(Math.abs(value) < 10 ? 2 : 0)),
    compact: () => n(value, { notation: "compact", ...compact }),
    currency: () => n(value, { style: "currency", currency, ...digits(0) }),
    "currency-compact": () => n(value, { style: "currency", currency, notation: "compact", minimumFractionDigits: 0, ...compact }),
    "currency-precise": () => n(value, { style: "currency", currency, minimumFractionDigits: decimals ?? 2, maximumFractionDigits: decimals ?? 2 }),
    percent: () => `${n(value, digits(1))}%`,
    ratio: () => `${n(value * 100, digits(1))}%`,
    multiplier: () => `${n(value, digits(1))}x`,
    duration: () => duration(value),
    ms: () => (Math.abs(value) < 1000 ? `${n(value, digits(0))} ms` : `${n(value / 1000, digits(2))} s`),
    days: () => `${n(value, digits(1))}d`,
  } as Record<string, () => string>)[type];
  return `${prefix}${out ? out() : n(value, digits(2))}${suffix}`;
}

/** What someone types for a number in this format: its unit, and how many of those one of the value is (0.4 as a ratio is typed as 40). */
export function typedAs(f: Format): { unit: string; times: number } {
  const { type = "number", currency = "USD", suffix = "" } = typeof f === "string" ? { type: f } : (f ?? {});
  if (type === "ratio") return { unit: "%", times: 100 };
  const unit = type.startsWith("currency") ? currency : ({ percent: "%", duration: "seconds", ms: "ms", days: "days", multiplier: "x" } as Record<string, string>)[type];
  return { unit: unit ?? suffix.trim(), times: 1 };
}

/** Seconds as "41ms", "1.4s", "3m 58s", "2h 5m" or "3d 4h". */
function duration(seconds: number): string {
  const sign = seconds < 0 ? "-" : "";
  const abs = Math.abs(seconds);
  if (abs > 0 && abs < 0.1) return `${sign}${Math.round(abs * 1000)}ms`;
  if (abs < 10) return `${sign}${Math.round(abs * 10) / 10}s`;
  const s = Math.round(abs);
  if (s >= 172_800) {
    const hours = Math.round(s / 3600); // two days or more: whole hours
    return sign + [`${Math.floor(hours / 24)}d`, hours % 24 && `${hours % 24}h`].filter(Boolean).join(" ");
  }
  const [h, m, r] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
  const parts = h ? [`${h}h`, m && `${m}m`] : m ? [`${m}m`, r && `${r}s`] : [`${r}s`];
  return sign + parts.filter(Boolean).join(" ");
}

type Change = "neutral" | "good" | "bad";
/** The change from previous to current as "+12.4%" and its tone by goodWhen, or null without a previous value. */
export function change(current: unknown, previous: unknown, good: unknown): { text: string; tone: Change } | null {
  if (typeof current !== "number" || typeof previous !== "number" || !Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  const better = good === "down" ? pct < 0 : pct > 0;
  return { text: `${sign}${Math.abs(pct).toFixed(1)}%`, tone: pct === 0 || good === "neutral" ? "neutral" : better ? "good" : "bad" };
}
