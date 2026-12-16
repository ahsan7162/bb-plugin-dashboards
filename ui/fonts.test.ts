// @vitest-environment jsdom
// Bundled typefaces: each one's @font-face, and that it loads once, only when named.
import { afterEach, expect, test } from "vitest";
import { BUNDLED_FONTS, FONTS } from "../shared";
import { fontFace, loadFont } from "./fonts";

afterEach(() => document.head.querySelectorAll("style[data-bbd-font]").forEach((s) => s.remove()));

test("each bundled typeface is a font choice whose family matches its @font-face", () => {
  for (const [choice, font] of Object.entries(BUNDLED_FONTS)) {
    expect(FONTS[choice as keyof typeof FONTS]).toContain(`"${font.family}"`);
    expect(fontFace(choice as keyof typeof BUNDLED_FONTS, "data:font/woff2;base64,AA")).toBe(
      `@font-face{font-family:"${font.family}";src:url(data:font/woff2;base64,AA) format("woff2");font-weight:${font.weight};font-stretch:${font.stretch};font-style:normal;font-display:swap}`,
    );
  }
});

test("a bundled font loads once, as a data: URL, and a system font loads nothing", async () => {
  await Promise.all([loadFont("grotesk"), loadFont("grotesk"), loadFont("serif"), loadFont(undefined)]);
  const styles = document.head.querySelectorAll("style[data-bbd-font]");
  expect(styles).toHaveLength(1);
  expect(styles[0]!.textContent).toMatch(/^@font-face\{font-family:"bbd Space Grotesk";src:url\(data:font\/woff2;base64,d09GMg/);
});
