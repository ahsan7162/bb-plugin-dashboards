import { expect, test } from "vitest";
import { changesBetween } from "./changes";

const program = (cards: string, extra = "") => `root = Dashboard([main])\nmain = Section("Orders", [Row([${cards}])])${extra}`;
const BARS = `Card("By channel", [Bars(["Web", "Shop"], [Series("Orders", [31, 12])])], "half")`;

test("says what was added, taken out and changed by the names on screen", () => {
  const before = program(`${BARS}, Card("Today", [Stat(7, "number")], "half")`);
  expect(changesBetween(before, before)).toEqual({ added: [], removed: [], changed: [] });
  expect(changesBetween(before, program(`${BARS.replace("31", "40")}, card`, `\ncard = Card("By day", [TimeSeries(["Mon", "Tue"], [Series("Orders", [3, 4])])], "half")`))).toEqual({
    added: ['card "By day" in "Orders"', 'chart "Orders" in "By day"'],
    removed: ['card "Today" in "Orders"', 'number in "Today"'],
    changed: ['chart "Orders" in "By channel"'],
  });
  expect(changesBetween(before, before.replace('"half")])])', '"third")])])')).changed).toEqual(['card "Today" in "Orders"']); // its width, not the chart beside it
});

test("a piece of a number or a chart is told as that part's change, not as a part of its own", () => {
  const kpis = (extra: string) => `root = Dashboard([main])\nmain = Section("", [Kpis([Kpi("Failed", 60, "number"${extra})])])`;
  expect(changesBetween(kpis(""), kpis(', null, "down", null, States(["bad"])'))).toEqual({ added: [], removed: [], changed: ['number "Failed"'] });
});
