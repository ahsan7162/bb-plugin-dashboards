// @vitest-environment jsdom
// No part shows a value worked out from a source that has not answered: in the real view, with the real
// server in its fake host, answers held back or failing.
import { act, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { FOLDER, startHost } from "../test/host";
import { DashboardView } from "./panel";

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {}); // the library logs a failing query
});
afterEach(() => vi.restoreAllMocks());

const JSON_ROWS = JSON.stringify({ rows: [{ status: "ok", total: 42 }, { status: "failed", total: 58 }] });
const SOURCES = [{ name: "fast", kind: "file", path: "data/fast.json" }, { name: "slow", kind: "file", path: "data/slow.json" }];
const STATEMENTS = { fast: `fast = Query("fast", {}, {rows: []})`, slow: `slow = Query("slow", {}, {rows: []})`, bad: `bad = @Filter(slow.rows, "status", "==", "failed")` };

/** Shows the program; each source answers once `answer(name)` is called. */
async function show(main: string, sources: unknown[] = SOURCES, files: Record<string, string> = { fast: JSON_ROWS, slow: JSON_ROWS }) {
  const host = await startHost(async () => (await import("../server")).default, Object.fromEntries(Object.entries(files).map(([name, body]) => [`${FOLDER}/data/${name}.json`, body])));
  const gates: Record<string, () => void> = {};
  const held = Object.fromEntries(["fast", "slow"].map((name) => [name, new Promise<void>((resolve) => (gates[name] = resolve))]));
  const call = (method: string) => (input: unknown) => host.harness.behavior.callRpc(method, input);
  const rpc = {
    read: call("read"), list: call("list"), scripts: call("scripts"),
    source_run: async (input: { source: string }) => (await held[input.source], call("source_run")(input)),
  } as never;
  const { id, text } = await host.save({ title: "Checks", program: [`root = Dashboard([main])`, `main = Section("Checks", ${main})`, ...Object.entries(STATEMENTS).flatMap(([name, line]) => (main.includes(name) || (name === "slow" && main.includes("bad")) ? [line] : []))].join("\n"), sources });
  if (!id) throw new Error(text);
  const slot = renderSlot({ component: DashboardView }, { id, threadId: "thread-1", visible: true }, { rpc });
  await waitFor(() => expect(slot.container.querySelector("[data-bbd-view]")).toBeTruthy());
  const answer = (name: string) => act(async () => { gates[name]!(); await new Promise((r) => setTimeout(r, 30)); });
  const body = () => slot.container.querySelector("[data-bbd-view]")!.textContent!;
  return { slot, answer, body };
}
const tile = (slot: { container: Element }, label: string) => Array.from(slot.container.querySelectorAll(".bbd-tile")).find((t) => t.textContent!.includes(label))!;

const PARTS = `[Tiles(["Fast", "Slow", "Goal"], [@Sum(fast.rows.total), @Sum(slow.rows.total), 500], ["cart", "cart", "cart"], "number"), Kpis([Kpi("Library", @Sum(slow.rows.total), "number")]), Row([Card("One", [Counter("Counted", @Count(slow.rows), "number")], "half"), Card("Two", [Gauge("Dial", @Count(slow.rows), 0, 10)], "half")])]`;

test("while a source loads, its numbers say so; a source that answered, and a number written in, show", async () => {
  const { slot, answer, body } = await show(PARTS);
  expect(tile(slot, "Slow").querySelector("[role=status]")!.textContent).toBe("Loading");
  expect(tile(slot, "Goal").textContent).toContain("500");
  expect(body()).not.toMatch(/Counted0|Fast0|Slow0/);
  expect(slot.container.querySelector('.openui-dashboard-kpi [data-state="loading"]')).toBeTruthy();

  await answer("fast");
  await waitFor(() => expect(tile(slot, "Fast").textContent).toContain("100"));
  expect(tile(slot, "Slow").querySelector("[role=status]")).toBeTruthy(); // still loading: the fast one did not wait for it

  await answer("slow");
  await waitFor(() => expect(tile(slot, "Slow").textContent).toContain("100"));
  expect(slot.container.querySelector(".bbd-loading, [data-state=loading]")).toBeNull();
  expect(body()).toMatch(/Library100/);
});

test("a real zero still shows as 0", async () => {
  const { slot, answer } = await show(PARTS, SOURCES, { fast: JSON.stringify({ rows: [] }), slow: JSON_ROWS });
  await answer("fast");
  await waitFor(() => expect(tile(slot, "Fast").textContent).toMatch(/Fast00$/)); // the number on screen, then for screen readers
});

test("a source that failed gives a dash, never a 0", async () => {
  const { slot, answer, body } = await show(PARTS, SOURCES, { fast: JSON_ROWS }); // no slow.json
  await answer("fast");
  await answer("slow");
  await waitFor(() => expect(tile(slot, "Slow").textContent).toBe("Slow—"));
  expect(body()).toMatch(/Library—/);
  expect(body()).toMatch(/Counted——/);
  expect(tile(slot, "Fast").textContent).toContain("100");
});

test("a script waiting for approval gives a dash", async () => {
  const { slot, answer } = await show(PARTS, [SOURCES[0], { name: "slow", kind: "script", runner: "sh", why: "Invented jobs", code: "echo '{\"rows\": []}'" }]);
  await answer("fast");
  await waitFor(() => expect(tile(slot, "Slow").textContent).toBe("Slow—"));
});

test("text and status worked out from it wait too, and good news that is only an empty list is left out", async () => {
  const words = `[Hero("Nightly run", @Count(bad) + " failing", @Count(bad) > 0 ? "Broken" : "All fine", @Count(bad) > 0 ? "bad" : "good"), Row([Card("Failures", [@Count(bad) == 0 ? Callout("success", "All good", "Nothing failed") : Counter("Failing", @Count(bad), "number")])])]`;
  const { slot, answer, body } = await show(words);
  expect(body()).not.toMatch(/All fine|All good|0 failing/);
  expect(body()).toContain("Nightly run");
  await answer("slow");
  await waitFor(() => expect(body()).toMatch(/1 failing/));
  expect(body()).toMatch(/Broken/);
  expect(slot.queryByText("All good")).toBeNull();
  const failed = await show(words, SOURCES, { fast: JSON_ROWS });
  await failed.answer("slow");
  await waitFor(() => expect(failed.body()).toContain("This needs slow, which has not loaded."));
  expect(failed.body()).not.toMatch(/All fine|All good/);
});

test("rows of facts, and a list that has not loaded, never say there is nothing", async () => {
  const lists = `[Row([Card("Facts", [KeyValues([KeyValue("Open", @Count(slow.rows), "number"), KeyValue("Limit", 7, "number")])], "half"), Card("Jobs", [RecordList(@Each(slow.rows, "r", Record(r.status, r.status)))], "half")])]`;
  const { answer, body } = await show(lists);
  expect(body()).toMatch(/Open—Limit7/);
  expect(body()).toContain("Loading…");
  await answer("slow");
  await waitFor(() => expect(body()).toMatch(/Open2Limit7/));
  expect(body()).not.toContain("Loading…");
  const failed = await show(lists, SOURCES, { fast: JSON_ROWS });
  await failed.answer("slow");
  await waitFor(() => expect(failed.body()).toContain("No data yet: its source has not loaded."));
  const empty = await show(lists, SOURCES, { fast: JSON_ROWS, slow: JSON.stringify({ rows: [] }) });
  await empty.answer("slow");
  await waitFor(() => expect(empty.body()).toMatch(/Open0Limit7/)); // answered, and really none
  expect(empty.body()).toContain("No items.");
});
