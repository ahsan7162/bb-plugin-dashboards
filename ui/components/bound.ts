// Helpers every new component shares: bound state, null-safe lists, and the link guard.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { isReactiveAssign, useStateField, type StateField } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { library as dashboard } from "../../vendor/dashboard-library.mjs";
export { change, formatValue } from "../../format";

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
/** A "YYYY-MM-DD" (or longer ISO) date as UTC midnight in ms, or null. */
export function day(value: unknown): number | null {
  const m = typeof value === "string" ? value.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  if (!m) return null;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(at) ? null : at;
}
export const DAY = 86_400_000;

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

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
