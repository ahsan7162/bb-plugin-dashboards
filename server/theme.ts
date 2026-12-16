// A dashboard's optional theme, checked when saved: the library's token names only, and values that
// cannot load anything (no url()), because the panel will put them into CSS variables. The font is a
// family the panel applies itself (the library has no font token): a system one or a bundled typeface.
import { z } from "zod";
import { CARD_LOOKS, FONTS, PRESET_NAMES, type FontChoice } from "../shared";
import { THEME_TOKENS } from "./generated";

const cssValue = z
  .string()
  .regex(/^(?!.*url\()[#%(),./\w\s-]{1,120}$/i, "a CSS colour, length or shadow: letters, digits, spaces and #%(),./- only, no url()");
const tokens = z.partialRecord(z.enum(THEME_TOKENS), cssValue);

export const themeSchema = z
  .object({
    light: tokens.optional().describe("Token overrides for light mode, e.g. {accent: \"#1f6f43\", series1: \"#2a9d8f\", radius: \"6px\"}"),
    dark: tokens.optional().describe("Token overrides for dark mode; light applies to both when dark is left out"),
    font: z
      .enum(Object.keys(FONTS) as [FontChoice, ...FontChoice[]])
      .optional()
      .describe("sans, serif, mono or rounded (system families), inter (bb's own), or a bundled typeface: archivo (wide grotesque with a width axis), bricolage (quirky grotesque), fraunces (soft display serif), grotesk (Space Grotesk) or jetbrains-mono; left out, bb's own font"),
    preset: z.enum(PRESET_NAMES).optional().describe(`A whole look in one word: ${PRESET_NAMES.join(", ")}; light, dark, font and look go over it`),
    look: z.enum(CARD_LOOKS).optional().describe(`Every card's look: ${CARD_LOOKS.join(", ")}; a Card's own look goes over it`),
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
