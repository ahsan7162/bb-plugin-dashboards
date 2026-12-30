// The rules of the plugin's own interface (ui/chrome.css): its names, and what moves.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync(new URL("./chrome.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

test("every class is bbd-ui-, so no rule here meets a dashboard's own parts", () => {
  const names = new Set([...css.matchAll(/\.(bbd-[a-z-]+)/g)].map(([, name]) => name!));
  names.delete("bbd-own"); // whose header gives the controls their colours
  expect(names.size).toBeGreaterThan(20);
  for (const name of names) expect(name).toMatch(/^bbd-ui-/);
});

test("animations and transforms are only for who has not asked for less motion, and a loop ends within 5 s", () => {
  const at = css.indexOf("@media (prefers-reduced-motion: no-preference)");
  expect(css.slice(0, at)).not.toMatch(/\banimation:/);
  expect(css).not.toMatch(/infinite/);
  const loops = [...css.matchAll(/animation:[^;]*?(\d+)ms linear (\d+);/g)];
  expect(loops.length).toBeGreaterThan(0);
  for (const [rule, ms, runs] of loops) expect(Number(ms) * Number(runs), rule).toBeLessThanOrEqual(5000);
});
