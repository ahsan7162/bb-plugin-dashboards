// Loads a bundled typeface the first time a dashboard names it: its module (a data: URL, ui/fonts/) is a
// chunk of its own, and one @font-face goes into the document's head. Nothing is fetched from outside.
import { useEffect } from "react";
import { BUNDLED_FONTS, type BundledFont, type FontChoice } from "../shared";

const MODULES: Record<BundledFont, () => Promise<{ default: string }>> = {
  archivo: () => import("./fonts/archivo"),
  bricolage: () => import("./fonts/bricolage"),
  fraunces: () => import("./fonts/fraunces"),
  grotesk: () => import("./fonts/grotesk"),
  "jetbrains-mono": () => import("./fonts/jetbrains-mono"),
};

const loading = new Map<BundledFont, Promise<void>>();

/** The @font-face for a bundled font; its family names start with "bbd " so they never meet bb's own. */
export const fontFace = (choice: BundledFont, url: string) => {
  const font = BUNDLED_FONTS[choice];
  return `@font-face{font-family:"${font.family}";src:url(${url}) format("woff2");font-weight:${font.weight};font-stretch:${font.stretch};font-style:normal;font-display:swap}`;
};

export function loadFont(choice: FontChoice | undefined): Promise<void> {
  if (!choice || !(choice in MODULES)) return Promise.resolve();
  const bundled = choice as BundledFont;
  let done = loading.get(bundled);
  if (!done) {
    done = MODULES[bundled]().then(({ default: url }) => {
      const style = document.createElement("style");
      style.dataset.bbdFont = bundled;
      style.textContent = fontFace(bundled, url);
      document.head.append(style);
    });
    done.catch(() => loading.delete(bundled)); // a failed chunk load may be tried again; the system font shows meanwhile
    loading.set(bundled, done);
  }
  return done;
}

/** Loads the fonts a dashboard names; until one arrives its fallback family shows. */
export function useFonts(...choices: (FontChoice | undefined)[]) {
  const key = choices.join(",");
  useEffect(() => {
    for (const choice of key.split(",")) void loadFont(choice as FontChoice).catch(() => {});
  }, [key]);
}
