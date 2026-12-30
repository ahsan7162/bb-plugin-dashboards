// Helpers every new component shares: bound state, null-safe lists, and the link guard.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { isReactiveAssign, useStateField, type StateField } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { library as dashboard } from "../../vendor/dashboard-library.mjs";

/**
 * A `$binding` prop's state, the way the library's filters do it (spikes/openui-lib/src/pickList.tsx):
 * the bound $variable, or for a plain value a field of the component's own. That field is named by
 * kind and statement (or label), never by tree position, so a remembered value finds its component
 * again after a patch.
 */
export function useBound<T>(value: unknown, kind: string, name: unknown): StateField<T> {
  return useStateField(isReactiveAssign(value) ? value.target : `${kind}:${String(name ?? "")}`, value) as StateField<T>;
}

/** A prop can arrive as null before its data is ready (a pluck of a Query default, a missing field). */
export const list = <T>(value: readonly T[] | null | undefined): T[] => (Array.isArray(value) ? [...value] : []);

/** Text for display: data fields can be null or numbers. */
export const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));

/** True when the bound value counts as set: not null, empty or false. */
export const isSet = (value: unknown) => value !== null && value !== undefined && value !== "" && value !== false;

/** Only http and https open; anything else (javascript:, data:, file:, a bare word) is not a link. server/validate.ts refuses the same at save. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const { protocol } = new URL(value.trim());
    return protocol === "http:" || protocol === "https:" ? value.trim() : null;
  } catch {
    return null;
  }
}

/** The library's status tones (Column's tones use the same words). */
export const tone = z.enum(["neutral", "good", "bad", "warning", "info"]);
export type Tone = z.infer<typeof tone>;

// The library's Format and GoodWhen schemas, taken from its Stat, so a signature reads `format?: Format`.
const stat = dashboard.components.Stat!.props.shape;
export const format = stat.format;
export const goodWhen = stat.goodWhen;
type Format = string | { type?: string; currency?: string; decimals?: number; prefix?: string; suffix?: string } | null | undefined;

/**
 * A number as a Format says, for this plugin's components.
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

/** A "YYYY-MM-DD" (or longer ISO) date as UTC midnight in ms, or null. */
export function day(value: unknown): number | null {
  const m = typeof value === "string" ? value.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  if (!m) return null;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(at) ? null : at;
}
export const DAY = 86_400_000;

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The change from previous to current as "+12.4%" and its tone by goodWhen, or null without a previous value. */
export function change(current: unknown, previous: unknown, good: unknown): { text: string; tone: Tone } | null {
  if (typeof current !== "number" || typeof previous !== "number" || !Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  const better = good === "down" ? pct < 0 : pct > 0;
  return { text: `${sign}${Math.abs(pct).toFixed(1)}%`, tone: pct === 0 || good === "neutral" ? "neutral" : better ? "good" : "bad" };
}

/** Milliseconds after a dashboard opens when its entrance is over. */
export const SETTLE_MS = 1500;
/**
 * True once a dashboard has settled: what mounts after that (another tab, a new version's part) shows at
 * once, so entrance effects check this instead of their own mount.
 */
export const Settled = createContext(false);

/**
 * A number that counts up from 0 the first time it shows (about 700 ms, eased), then follows its value
 * at once, so a live refresh never re-counts. Instant under reduced motion or without animation frames.
 */
export function useCountUp(target: number | null): number | null {
  const settled = useContext(Settled);
  // Mounted into a settled dashboard with a value already there: a tab shown again, not a first look.
  const animates = typeof requestAnimationFrame === "function" && !reducedMotion() && !(settled && target !== null);
  const [shown, setShown] = useState(animates && target !== null ? 0 : target);
  const counted = useRef(!animates && target !== null);
  useEffect(() => {
    if (target === null || counted.current) return void setShown(target);
    counted.current = true;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, now - start) / 700); // a frame can carry a time from before the start
      setShown(target * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => {
      cancelAnimationFrame(frame);
      setShown(target);
    };
  }, [target]);
  return shown;
}
