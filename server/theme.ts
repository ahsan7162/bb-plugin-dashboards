// A dashboard's optional theme, checked when saved: the library's token names only, and values that
// cannot load anything (no url()), because the panel will put them into CSS variables. The font is a
// family the panel applies itself (the library has no font token): a system one or a bundled typeface.
import { z } from "zod";
import { CARD_LOOKS, DENSITY, DISPLAY_TRACKING, DISPLAY_WIDTHS, FONTS, PRESET_NAMES, type FontChoice } from "../shared";
import { ALIGNS, LIMITS, MAX_PARTS, PART_KEY } from "../parts";
import { THEME_TOKENS } from "./generated";

const cssValue = z
  .string()
  .regex(/^(?!.*url\()[#%(),./\w\s-]{1,120}$/i, "a CSS colour, length or shadow: letters, digits, spaces and #%(),./- only, no url()");
const tokens = z.partialRecord(z.enum(THEME_TOKENS), cssValue);
const font = z.enum(Object.keys(FONTS) as [FontChoice, ...FontChoice[]]);

export const MAX_CSS = 20_000;
const AT_RULES = ["media", "container", "supports", "keyframes"];
/**
 * What a dashboard's own CSS may not hold, as sentences for the agent. It goes into bb's document (scoped
 * and contained by ui/css.ts, which checks again after the browser parses it), so nothing in it may load,
 * hide what it loads behind an escape, or be a global rule (a font, a layer, an import).
 */
export function cssProblems(css: string): string[] {
  const problems: string[] = [];
  if (/url\s*\(|image-set\s*\(|image\s*\(|src\s*\(|expression\s*\(/i.test(css)) problems.push("nothing that loads: no url(), image(), image-set() or src(); use gradients, colours and the bundled fonts");
  if (css.includes("\\")) problems.push("no backslash: escapes could hide what the CSS loads");
  if (css.includes("<")) problems.push("no <");
  const atRules = [...new Set([...css.matchAll(/@([a-z-]+)/gi)].map((m) => m[1]!.toLowerCase()))].filter((name) => !AT_RULES.includes(name));
  if (atRules.length > 0) problems.push(`only @media, @container, @supports and @keyframes; not @${atRules.join(", @")}`);
  return problems;
}
const between = ([min, max]: readonly [number, number]) => z.number().min(min).max(max);
/** The user's own sizes and text styles (parts.ts). Kept beside the theme in the database (server/store.ts). */
export const partsSchema = z
  .record(
    z.string().regex(PART_KEY, 'a part\'s key is its statement, a class (".openui-dashboard-card-title"), or both ("sales.openui-dashboard-card-title")'),
    z
      .object({
        width: between(LIMITS.width).optional(),
        height: between(LIMITS.height).optional(),
        font: font.optional(),
        size: between(LIMITS.size).optional(),
        weight: z.number().int().min(100).max(900).multipleOf(100).optional(),
        align: z.enum(ALIGNS).optional(),
        color: z.string().regex(/^#[0-9a-f]{6}$/i, "a colour like #1f6f43").optional(),
      })
      .strict(),
  )
  .refine((parts) => Object.keys(parts).length <= MAX_PARTS, `at most ${MAX_PARTS} parts`);
const names = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export const themeSchema = z
  .object({
    light: tokens.optional().describe("Token overrides for light mode, e.g. {accent: \"#1f6f43\", series1: \"#2a9d8f\", radius: \"6px\"}"),
    dark: tokens.optional().describe("Token overrides for dark mode; light applies to both when dark is left out"),
    font: font
      .optional()
      .describe("sans, serif, mono or rounded (system families), inter (bb's own), or a bundled typeface: archivo (wide grotesque with a width axis), bricolage (quirky grotesque), fraunces (soft display serif), grotesk (Space Grotesk) or jetbrains-mono; left out, bb's own font"),
    preset: z.enum(PRESET_NAMES).optional().describe(`A whole look in one word: ${PRESET_NAMES.join(", ")}; light, dark, font and look go over it`),
    look: z.enum(CARD_LOOKS).optional().describe(`Every card's look: ${CARD_LOOKS.join(", ")}; a Card's own look goes over it`),
    mode: z.enum(["light", "dark"]).optional().describe("Always light or always dark, whatever bb's mode; left out, follows bb. The viewer's Colours choice still goes over it"),
    density: z.enum(names(DENSITY)).optional().describe("compact, comfortable (the default) or spacious: the space between and inside cards"),
    display: z
      .object({
        font: font.optional(),
        weight: z.number().int().min(100).max(900).multipleOf(100).optional(),
        width: z.enum(names(DISPLAY_WIDTHS)).optional(),
        case: z.enum(["none", "upper"]).optional(),
        tracking: z.enum(names(DISPLAY_TRACKING)).optional(),
      })
      .strict()
      .optional()
      .describe("Titles and big numbers: font, weight 100-900, width (condensed, normal, wide, extra-wide), case and tracking (tight, normal, wide)"),
    css: z
      .string()
      .min(1)
      .max(MAX_CSS)
      .superRefine((css, ctx) => cssProblems(css).forEach((message) => ctx.addIssue({ code: "custom", message })))
      .optional()
      .describe("The dashboard's own CSS, scoped to its content: style rules, @media, @container, @supports and @keyframes; nothing that loads"),
    parts: partsSchema.optional().describe("The sizes and text styles of single parts, set by the user in Edit mode; they go over css"),
  })
  .strict();

export type Theme = z.infer<typeof themeSchema>;

/** A theme as read back from the database. One saved before font became a fixed choice keeps its colours and loses its font. */
export function storedTheme(raw: unknown): Theme | null {
  const theme = themeSchema.safeParse(raw);
  if (theme.success) return theme.data;
  const { font: _font, ...rest } = raw as Record<string, unknown>;
  return themeSchema.safeParse(rest).data ?? null;
}
