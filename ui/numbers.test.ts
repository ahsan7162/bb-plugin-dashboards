import { expect, test } from "vitest";
import { csvOf, hasNumbers, numbersOf } from "./numbers";

const el = (typeName: string, props: object) => ({ type: "element", typeName, props });

test("a chart's lists, its series and a table's columns become one table", () => {
  const bars = el("Bars", { labels: ["Mail", "Images"], series: [el("Series", { label: "Jobs", values: [40, 70], previous: [35, null] })], format: "number" });
  expect(numbersOf([el("Markdown", { text: "x" }), bars])).toEqual({ columns: ["Label", "Jobs", "Jobs (previous)"], rows: [["Mail", 40, 35], ["Images", 70, null]] });
  expect(numbersOf([el("Table", { columns: [el("Column", { label: "Id", values: ["a", "b"] }), el("Column", { label: "Trend", values: [[1, 2], [3]], tones: { a: "good" } })], pageSize: 10 })])).toEqual({ columns: ["Id", "Trend"], rows: [["a", [1, 2]], ["b", [3]]] });
  expect(numbersOf([el("Dumbbell", { labels: ["a", "b"], before: [1, 2], after: [3, 4], beforeLabel: "Then" })])!.columns).toEqual(["Label", "Before", "After"]);
  expect(numbersOf([el("Drawer", { content: [bars] })])!.rows).toHaveLength(2); // inside another part
});

test("a part without lists that go together has none", () => {
  for (const content of [[], [el("Stat", { value: 4 })], [el("Donut", { labels: ["a", "b"], values: [] })], [el("Icon", { names: ["one"] })], null]) {
    expect(numbersOf(content)).toBeNull();
  }
  expect(hasNumbers([el("Stat", { value: 4 })])).toBe(false);
  expect(hasNumbers([el("Bars", { labels: ["a", "b"], series: [] })])).toBe(true);
});

test("CSV: quotes what needs it, and text never runs as a spreadsheet formula", () => {
  const csv = csvOf({ columns: ["Name", "Value"], rows: [['Said "hi", twice', -4.5], ["=HYPERLINK(\"x\")", 1], ["@cmd", 2], ["-2+3", 3], ["two\nlines", null], [[1, 2], true]] });
  expect(csv).toBe(['Name,Value', '"Said ""hi"", twice",-4.5', "\"'=HYPERLINK(\"\"x\"\")\",1", "'@cmd,2", "'-2+3,3", '"two\nlines",', "1 2,true"].join("\r\n"));
});
