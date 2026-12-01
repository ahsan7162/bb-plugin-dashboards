// formatValue copies the library's Format presets (its formatter is not exported); this pins where the copy agrees.
import { expect, test } from "vitest";
// @ts-expect-error: the package exports only ".", so this reaches its file directly, for the comparison only
import { formatValue as libraryFormat } from "../../node_modules/@openuidev/dashboard-library/dist/shared/format.mjs";
import { formatValue } from "./bound";

test.each([
  ["number", [0, 7, 1284, 12904, -3.5]],
  ["compact", [950, 1284, 12904, 4_210_000]],
  ["currency", [0, 1284, 12904.4]],
  ["currency-compact", [950, 12900, 4_950_000, 12_400_000]],
  ["currency-precise", [1284.5]],
  ["percent", [3.21, 42, 0]],
  ["ratio", [0.0321, 0.5]],
  ["multiplier", [3.2]],
  ["duration", [0.041, 1.4, 238, 7300, 200_000]],
  ["ms", [238, 1450]],
  ["days", [2.5]],
  [{ type: "number", suffix: " seats", decimals: 0 }, [12.4]],
])("%j matches the library's formatter", (format, values) => {
  for (const v of values) expect(formatValue(v, format), String(v)).toBe(libraryFormat(v, format));
});

test("a missing value is a dash, text stays text", () => {
  expect([formatValue(null, "number"), formatValue("n/a", "number")]).toEqual(["—", "n/a"]);
});
