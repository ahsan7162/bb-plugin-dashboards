// @vitest-environment jsdom
// Where numbers come from, in the real view: the header's line lists every source, a card's tool its own, found in
// the parsed program through values and conditions, or says the numbers are written in.
import { fireEvent, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";
import { createStreamingParser } from "@openuidev/react-lang";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { FOLDER, startHost } from "../test/host";
import { library } from "./library";
import { originOf } from "../server/sources";
import { readBy } from "./origin";
import { DashboardTab } from "./panel";

const PROGRAM = `root = Dashboard([main, made])
jobs = Query("jobs", {}, {rows: []}, 60)
late = Query("late_jobs", {}, {rows: []})
notes = Query("notes", {}, {rows: []})
$tab = "a"
open = @Filter(jobs.rows, "state", "==", "open")
main = Section("Jobs", [Row([Card("Open jobs", [Stat(@Count(open), "number")]), Card("Typed in", [Stat(12, "number")]), late.rows.length > 0 ? Card("Late", [Stat(3, "number")]) : Card("Late", [Empty("None")]), sum])])
sum = Card("Both", [Table([Column("Job", jobs.rows.id), Column("Note", notes.rows.text)])])
made = Section("Made", [Row(@Each(notes.rows, "n", Card(n.text, [Stat(1, "number")])))])`;

describe("the sources a card reads", () => {
  const queries = [{ id: "jobs", source: "jobs" }, { id: "late", source: "late_jobs" }, { id: "notes", source: "notes" }];
  const root = createStreamingParser(library.toJSONSchema(), library.root).set(PROGRAM, true).root;
  const known = new Set(Object.keys(library.components));
  test.each([["Open jobs", ["jobs"]], ["Typed in", []], ["Late", ["late_jobs"]], ["Both", ["jobs", "notes"]], ["Call the printer", ["notes"]]])("%s: %j", (title, sources) => {
    expect(readBy(root, title, queries, known)).toEqual(sources);
  });
  test("a card that is not in the program is not said to be written in", () => {
    const plain = createStreamingParser(library.toJSONSchema(), library.root).set(`root = Dashboard([s])\ns = Section("S", [Row([Card("A", [])])])`, true).root;
    expect(readBy(plain, "B", [], known)).toBeNull();
  });
  test("each kind of source in words", () => {
    expect(originOf({ name: "a", kind: "api", path: "/orders", connection: "shop" })).toBe("/orders, from the connection shop");
    expect(originOf({ name: "a", kind: "mcp", tool: "list_orders", connection: "shop" })).toBe("list_orders, a tool of the connection shop");
    expect(originOf({ name: "a", kind: "history", of: "jobs" })).toBe("What this dashboard recorded over time from jobs");
  });
});

describe("in the view", () => {
  beforeEach(() => localStorage.clear());
  test("the header lists every source, a card its own", async () => {
    const host = await startHost(async () => (await import("../server")).default, { [`${FOLDER}/data/jobs.json`]: JSON.stringify({ rows: [{ id: "J-1", state: "open" }, { id: "J-2", state: "done" }] }) });
    const program = `root = Dashboard([main])\njobs = Query("jobs", {}, {rows: []}, 120)\nmain = Section("Jobs", [Row([Card("All jobs", [Stat(@Count(jobs.rows), "number")]), Card("Typed in", [Stat(12, "number")])])])`;
    const { id } = await host.save({ title: "Jobs", program, sources: [{ name: "jobs", kind: "file", path: "data/jobs.json" }] });
    const rpc = Object.fromEntries(["read", "source_run"].map((m) => [m, (input: unknown) => host.harness.behavior.callRpc(m, input)])) as never;
    const slot = renderSlot({ component: DashboardTab }, { threadId: "thread-1", environment: null, params: { dashboardId: id! } }, { rpc });
    fireEvent.click(await slot.findByRole("button", { name: /^Refreshes itself ?· updated just now/ }));
    const all = slot.getByRole("dialog", { name: "Where the data comes from" });
    expect(all.textContent).toBe("jobs: The file data/jobs.jsonUpdated just now · 2 rows · read again every 2 minutes");
    fireEvent.keyDown(all, { key: "Escape" });
    expect(slot.queryByRole("dialog")).toBeNull();
    fireEvent.click(slot.getByRole("button", { name: "Where Typed in comes from" }));
    const own = slot.getByRole("region", { name: "Where Typed in comes from" });
    expect(own.textContent).toContain("Written into the dashboard, not read from a source.");
    await waitFor(() => expect(document.activeElement).toBe(within(own).getByRole("button", { name: "Close" })));
  });
});
