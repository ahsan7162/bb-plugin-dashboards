// vendor/dashboard-library.mjs is what scripts/vendor.ts writes now, so nobody edits it by hand and an upgrade of the package is not missed.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { TARGET, vendored } from "./vendor";

test("the patched dashboard library is up to date (npm run vendor)", async () => {
  expect((await vendored()) === readFileSync(TARGET, "utf8")).toBe(true); // half a megabyte: no diff on a failure
});
