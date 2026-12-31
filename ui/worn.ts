// What a dashboard wears and what its program declares, for the two places that draw one: its view (ui/panel.tsx)
// and its miniature on the Dashboards page (ui/mini.tsx).
import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";
import { experimental_useCodeTheme } from "@get-bb/plugin-sdk/app";
import { createStreamingParser } from "@openuidev/react-lang";
import type { ThemeProviderProps } from "../vendor/dashboard-library.mjs";
import { DENSITY, DISPLAY_TRACKING, DISPLAY_WIDTHS, FONTS, PRESETS, SKIN } from "../shared";
import type { Dashboard } from "../server";
import { bbSeries, resolveColour, viewerTokens, type Choices } from "./colours";
import { library } from "./library";
import type { QueryInfo } from "./live";

// The library's tokens pointed at bb's own CSS variables, so a dashboard follows bb's palette in both
// modes. bb has no chart palette (no --chart-* variables): series 1 to 4 take bb's main colour and the
// three other hues bb themes, leaving out its good/bad colours; when bb's main colour is a grey (its
// stock theme), its blue accent leads instead (bbSeries, ui/colours.tsx). 5 to 8, the sequential and
// diverging ramps keep the library's. The library has no font token; the view sets the font on its wrapper.
const BB_THEME: NonNullable<ThemeProviderProps["lightTheme"]> = {
  page: "var(--background)",
  surface: "var(--card)",
  surfaceSubtle: "var(--muted)",
  border: "var(--border)",
  borderStrong: "var(--input)",
  grid: "var(--border)",
  ink: "var(--foreground)",
  inkSecondary: "var(--muted-foreground)",
  inkMuted: "var(--subtle-foreground)",
  accent: "var(--primary)",
  accentInk: "var(--primary-foreground)",
  good: "var(--success)",
  bad: "var(--destructive-text)",
  warning: "var(--warning-text)",
  radius: "var(--radius)",
};

/**
 * bb's chart series, decided from bb's resolved main colour. Checked again when bb's mode or palette changes
 * (and a frame later, should bb apply its variables after telling us); only tokens change, nothing remounts.
 */
export function useBbSeries(at: RefObject<Element | null>, loaded: boolean) {
  const { mode, name } = experimental_useCodeTheme(); // bb's current light or dark mode and palette
  const [series, setSeries] = useState(() => bbSeries(null, true));
  useLayoutEffect(() => {
    const check = () => {
      const inside = at.current ?? document.documentElement;
      const next = bbSeries(resolveColour(inside, "--primary"), getComputedStyle(inside).getPropertyValue("--timeline-accent").trim() !== "");
      setSeries((before) => (JSON.stringify(before) === JSON.stringify(next) ? before : next));
    };
    check();
    const frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [mode, name, loaded, at]);
  return { mode, series };
}

/** A dashboard's theme over bb's colours, with the viewer's own choices over both: what ThemeProvider and the element inside it take. */
export function worn(theme: Dashboard["theme"], colours: Choices, bb: { mode: "light" | "dark"; series: Record<string, string> }) {
  const preset = theme?.preset ? PRESETS[theme.preset] : undefined; // under the theme's own tokens, font and look
  const font = theme?.font ?? preset?.font;
  const mode = colours.look ?? theme?.mode ?? bb.mode; // the viewer's choice, then the dashboard's own mode, then bb's
  const density = theme?.density ? DENSITY[theme.density] : {};
  const display = theme?.display;
  // bb's variables hold bb's own mode, here and in the library's popovers (portals, outside this tree):
  // a look against bb's mode takes the library's colours for that mode instead, and bb's radius.
  const over = (tokens: Record<string, string | undefined>) => (mode !== bb.mode && tokens.page === "transparent" ? { ...tokens, page: tokens.surface } : tokens); // bb's page would show under the header, dark under dark words
  const base = mode === bb.mode ? { ...BB_THEME, ...bb.series } : { radius: BB_THEME.radius };
  return {
    provider: {
      mode,
      lightTheme: over({ ...SKIN.light, ...base, ...preset?.light, ...density, ...theme?.light, ...viewerTokens(colours, "light") }),
      darkTheme: over({ ...SKIN.dark, ...base, ...(preset?.dark ?? preset?.light), ...density, ...(theme?.dark ?? theme?.light), ...viewerTokens(colours, "dark") }),
    },
    // One attribute per display property (styles.css), so a property the theme leaves out keeps each title's own.
    box: {
      // A look of its own (a preset, a fixed mode, its own page colour, or the viewer's look): its page fills the view, header included.
      className: colours.look || preset || theme?.mode || theme?.light?.page || theme?.dark?.page ? "bbd-own" : undefined,
      style: {
        fontFamily: font ? FONTS[font] : "var(--font-sans)",
        ...(display && {
          "--bbd-df": display.font ? FONTS[display.font] : undefined,
          "--bbd-dw": display.weight,
          "--bbd-ds": display.width ? DISPLAY_WIDTHS[display.width] : undefined,
          "--bbd-dt": display.tracking ? DISPLAY_TRACKING[display.tracking] : undefined,
        }),
      } as CSSProperties,
      ...(display && {
        "data-bbd-df": display.font ? "" : undefined,
        "data-bbd-dw": display.weight ? "" : undefined,
        "data-bbd-ds": display.width ? "" : undefined,
        "data-bbd-dc": display.case === "upper" ? "" : undefined,
        "data-bbd-dt": display.tracking ? "" : undefined,
      }),
    },
    look: theme?.look ?? preset?.look,
  };
}

/** The program's $variables, its Queries and its parsed root. The streaming parser, not createParser: that one carries lang-core's opt-in usage report. */
export function parsed(program: string): { declared: Record<string, unknown>; queries: QueryInfo[]; root: unknown } {
  const { queryStatements, stateDeclarations, root } = createStreamingParser(library.toJSONSchema(), library.root).set(program, true);
  const queries = queryStatements.flatMap((q) => (q.toolAST?.k === "Str" ? [{ id: q.statementId, source: q.toolAST.v, refresh: q.refreshAST?.k === "Num" ? q.refreshAST.v : null }] : []));
  return { declared: stateDeclarations, queries, root };
}
