// theme.parts: the style sheet it becomes, and what of it is left once the program changed.
import { describe, expect, test } from "vitest";
import { PART_KEY, partNames, partsCss, settle, withParts, without, type PartStyles } from "./parts";
import { partsSchema } from "./server/theme";
import { rootOf } from "./server/validate";

const read = (program: string) => ({ program, root: rootOf(program) });
const PROGRAM = `root = Dashboard([main])
main = Section("Orders", [Row([one, two], 320), Row([Card("Three", [Stat(3, "number")], "full")])])
one = Card("One", [Stat(1, "number")], "two-thirds")
two = Card("Two", [Stat(2, "number")], "third")`;

describe("the style sheet", () => {
  test("a card's width is its share of its row where cards stand side by side, its height the row's, on screen only", () => {
    const css = partsCss({ one: { width: 62.5, height: 300 } }, "v1");
    expect(css.startsWith('@scope ([data-bbd-parts="v1"]){')).toBe(true);
    const wide = css.slice(css.indexOf("@container"));
    expect(wide).toContain("(100% + var(--openui-dashboard-space-md)) * 0.625");
    expect(css.slice(0, css.indexOf("@container"))).not.toContain("* 0.625"); // under each other each is as wide as the panel
    expect(css).not.toMatch(/:has\([^{]*\*\{/); // slow on a big page: see high() there
    for (const at of css.matchAll(/height:300px/g)) expect(css.slice(0, at.index).lastIndexOf("@media screen")).toBeGreaterThan(-1);
  });
  test("a text is styled in one part or everywhere, over the dashboard's own css, an !important one too", () => {
    const css = partsCss({ "one.openui-dashboard-card-title": { size: 40, font: "fraunces" }, ".bbu-day": { color: "#112233", align: "center", weight: 700 } }, "v1");
    expect(css).toMatch(/\[data-bbd-part~="one"\]:not\(#_\) \.openui-dashboard-card-title,[^{]+\{font-family:[^;}]*Fraunces[^;}]*!important;font-size:40px!important\}/);
    expect(css).toContain(".bbu-day:not(#_){font-weight:700!important;text-align:center!important;color:#112233!important;-webkit-text-fill-color:#112233!important}");
  });
  test("a key can only be a statement, a class of ours, or both", () => {
    for (const key of ["one", "one.openui-dashboard-card-title", ".bbu-day", "card_1.bbd-kpi"]) expect(PART_KEY.test(key), key).toBe(true);
    for (const key of ["", ".", "one.title", "one .bbu-day", 'one"]', ".bbu-day{}", "one,two", ".sidebar"]) expect(PART_KEY.test(key), key).toBe(false);
    expect(partsSchema.safeParse({ one: { color: "red;}" } }).success).toBe(false);
    expect(partsSchema.safeParse({ one: { width: 101 } }).success).toBe(false);
  });
});

test("the styles are put over a theme, taken off it, and named", () => {
  expect(withParts({ preset: "pastel" } as object, { one: { width: 40 } })).toEqual({ preset: "pastel", parts: { one: { width: 40 } } });
  expect(withParts(null, { one: { width: 40 } })).toEqual({ parts: { one: { width: 40 } } });
  expect(withParts({ parts: { one: { width: 40 } } }, {})).toBeNull();
  expect(without({ one: { width: 40, size: 20 }, two: { width: 60 } }, ["one", "two"], ["width", "height"])).toEqual({ one: { size: 20 } });
  expect(partNames({ one: {}, "one.bbu-x": {}, ".bbu-y": {}, two: {} })).toBe("one two");
});

describe("after the program changed", () => {
  const parts: PartStyles = { one: { width: 80, height: 300, size: 20 }, two: { width: 20 }, "two.openui-dashboard-card-title": { size: 30 }, ".bbu-x": { size: 9 } };
  const after = (from: string, to: string) => settle(parts, read(PROGRAM), read(PROGRAM.replace(from, to)));
  test("another card's content, a title or the cards' order changes nothing", () => {
    expect(after("Stat(1,", "Stat(11,")).toEqual(parts);
    expect(after('"One"', '"First"')).toEqual(parts);
    expect(after("[one, two]", "[two, one]")).toEqual(parts);
  });
  test("a width written in the program takes the place of the dragged ones, as does a card that came or went", () => {
    const left = { one: { height: 300, size: 20 }, "two.openui-dashboard-card-title": { size: 30 }, ".bbu-x": { size: 9 } };
    expect(after('"two-thirds"', '"half"')).toEqual(left);
    expect(after("[one, two]", '[one, two, Card("New", [])]')).toEqual(left);
  });
  test("a height written for the row takes the place of the dragged one; what is gone takes its styles with it", () => {
    expect(after("320)", "480)")).toEqual({ ...parts, one: { width: 80, size: 20 } });
    expect(after("[one, two]", "[one]")!["two"]).toBeUndefined();
    expect(settle(parts, read(PROGRAM), read('root = Dashboard([main])\nmain = Section("Orders", [])'))).toEqual({ ".bbu-x": { size: 9 } });
    expect(settle({ one: { size: 9 } }, read(PROGRAM), read('root = Dashboard([main])\nmain = Section("Orders", [])'))).toBeUndefined();
  });
});
