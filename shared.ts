// Used by both server.ts and the browser code; imports nothing, so neither side pulls in the other.

/** Realtime channel; each save publishes `{ dashboardId, version }` on it. */
export const DASHBOARD_SAVED = "dashboard-saved";
/** Realtime channel; storing agent data publishes `{ dashboardId, sources }` on it (no new version). */
export const DASHBOARD_DATA = "dashboard-data";
/** The shortest refresh interval of a script source, in seconds: refused below it at save, answered from the cache when asked sooner. */
export const SCRIPT_MIN_REFRESH_SECONDS = 30;
/** Code-fence language of the card block. No other plugin claims it; a duplicate claim falls back to a plain code block. */
export const CARD_LANGUAGE = "bb-dashboard";

const DASHBOARD_ID = /^[0-9a-f]{12}$/;

/** A fence body, tab params or ping payload is untrusted: only a well-formed id gets through. */
export function dashboardIdFrom(value: unknown): string | null {
  const id = typeof value === "object" && value !== null && "dashboardId" in value ? value.dashboardId : value;
  return typeof id === "string" && DASHBOARD_ID.test(id.trim()) ? id.trim() : null;
}

/** The block the agent puts in its reply; bb renders it as the dashboard's card. */
export const cardBlock = (id: string) => "```" + CARD_LANGUAGE + "\n" + id + "\n```";

/** The theme's font choices: generic families only, so the browser never fetches a font. */
export const FONTS = {
  sans: "system-ui, sans-serif",
  serif: "ui-serif, serif",
  mono: "ui-monospace, monospace",
} as const;
export type FontChoice = keyof typeof FONTS;

/** Card looks: a Card's own (its look argument) or the whole dashboard's (theme.look, or its preset's). */
export const CARD_LOOKS = ["glass", "gradient", "tint", "edge", "glow"] as const;
export type CardLook = (typeof CARD_LOOKS)[number];

type Tokens = Record<string, string>;
/**
 * The plugin's own skin, under bb's mapping, a preset, the theme and the viewer's colours: solid bars and
 * donut rings (no texture ink), a clear gradient under area lines, and cards that sit off the page.
 * A theme can still set any of these tokens.
 */
export const SKIN: { light: Tokens; dark: Tokens } = {
  light: { barInk: "0", texInk: "0", areaDot: "0", areaWash: "0.22", shadow: "0 1px 2px rgba(15, 15, 30, 0.05), 0 12px 28px -16px rgba(15, 15, 30, 0.18)" },
  dark: { barInk: "0", texInk: "0", areaDot: "0", areaWash: "0.32", shadow: "inset 0 1px 0 rgba(255, 255, 255, 0.04), 0 14px 32px -18px rgba(0, 0, 0, 0.75)" },
};
const ramp = (s: string[]) => Object.fromEntries(s.map((c, i) => [`series${i + 1}`, c]));
/**
 * Theme presets: whole looks in one word (theme.preset). Light tokens apply to dark mode too when a preset
 * has no dark set (the control room and the terminal are dark either way). A saved theme's own tokens,
 * font and look go over its preset's.
 */
export const PRESETS: Record<string, { light: Tokens; dark?: Tokens; font?: FontChoice; look?: CardLook }> = {
  "control-room": {
    light: {
      page: "#060a12", surface: "#0b1220", surfaceSubtle: "#101a2c", border: "#1b2a42", borderStrong: "#27405f", ink: "#e6f0ff", inkSecondary: "#a9bbd6", inkMuted: "#6f86a6",
      grid: "#16243a", accent: "#22d3ee", accentInk: "#04121a", good: "#34d399", bad: "#fb7185", warning: "#fbbf24", info: "#60a5fa", radius: "12px", radiusMd: "10px", radiusSm: "6px",
      ...ramp(["#22d3ee", "#a78bfa", "#34d399", "#f472b6", "#fbbf24", "#60a5fa", "#fb7185", "#a3e635"]),
    },
    look: "glow",
  },
  pastel: {
    light: {
      page: "#faf7f5", surface: "#ffffff", surfaceSubtle: "#f6f1ee", border: "#ece4df", borderStrong: "#ddd2cb", ink: "#2b2430", inkSecondary: "#5f5566", inkMuted: "#8f8597",
      grid: "#efe8e3", accent: "#8b7cf6", accentInk: "#ffffff", radius: "18px", radiusMd: "14px", radiusSm: "10px",
      ...ramp(["#8b7cf6", "#f59fb0", "#6cc7b6", "#f7c873", "#7fb2f0", "#c49be8", "#f2a07b", "#9ad27d"]),
    },
    dark: {
      page: "#1b1820", surface: "#24202b", surfaceSubtle: "#2b2633", border: "#362f40", borderStrong: "#463d52", ink: "#f3eef7", inkSecondary: "#c6bdd0", inkMuted: "#8f869a",
      grid: "#30293a", accent: "#a99cff", accentInk: "#1b1820", radius: "18px", radiusMd: "14px", radiusSm: "10px",
      ...ramp(["#a99cff", "#f7b1c0", "#7fd6c5", "#f9d48a", "#93c0f5", "#d1afee", "#f5b291", "#acdc93"]),
    },
    look: "tint",
  },
  editorial: {
    light: {
      page: "#f6f1e7", surface: "#fffdf8", surfaceSubtle: "#f3ede1", border: "#e4dccb", borderStrong: "#cfc4ad", ink: "#1f1b16", inkSecondary: "#4d463c", inkMuted: "#847b6d",
      grid: "#ebe4d6", accent: "#b4432a", accentInk: "#ffffff", radius: "3px", radiusMd: "3px", radiusSm: "2px",
      ...ramp(["#b4432a", "#2f5d7c", "#c99a2e", "#5b7f4a", "#7a4e7e", "#3d7a78", "#c46b4c", "#6e6a5e"]),
    },
    dark: {
      page: "#171512", surface: "#1f1c18", surfaceSubtle: "#26221d", border: "#332e27", borderStrong: "#463f35", ink: "#f2ece2", inkSecondary: "#c9c0b2", inkMuted: "#8f8676",
      grid: "#2b2620", accent: "#e0734f", accentInk: "#171512", radius: "3px", radiusMd: "3px", radiusSm: "2px",
      ...ramp(["#e0734f", "#6fa3c7", "#ddb553", "#8db574", "#b083b4", "#6fb3b0", "#e0916f", "#a8a290"]),
    },
    font: "serif",
    look: "edge",
  },
  terminal: {
    light: {
      page: "#050805", surface: "#0a0f0a", surfaceSubtle: "#0f170f", border: "#1a2b1a", borderStrong: "#24402a", ink: "#c8f7cf", inkSecondary: "#8fd19a", inkMuted: "#5c8f66",
      grid: "#132013", accent: "#39ff88", accentInk: "#021006", good: "#39ff88", bad: "#ff5f7e", warning: "#ffb000", info: "#4fd1ff", radius: "2px", radiusMd: "2px", radiusSm: "0px",
      ...ramp(["#39ff88", "#ffb000", "#4fd1ff", "#ff5f7e", "#d0ff5c", "#b28cff", "#ff9a3c", "#7dffe1"]),
    },
    font: "mono",
  },
};
export const PRESET_NAMES = Object.keys(PRESETS) as [string, ...string[]];
