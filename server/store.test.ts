// Version listing, restoring and pruning, delete and reading themes saved before font became a fixed choice,
// through bb's fake plugin host, run twice like server.test.ts: from server.ts and from the built dist/server.js.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { PROGRAM, startHost, type Factory } from "../test/host";
import { KEEP_VERSIONS } from "./store";

const BUNDLE = join(fileURLToPath(new URL("../", import.meta.url)), "dist/server.js");
const builds: [string, () => Promise<Factory>][] = [
  ["server.ts", async () => (await import("../server")).default],
  ["dist/server.js", async () => (await import(/* @vite-ignore */ BUNDLE)).default],
];

const LIVE = `root = Dashboard([main])\norders = Query("orders", {}, {rows: []})\nmain = Section("Orders", [Row([Card("Orders", [KeyValues([KeyValue("Orders", @Count(orders.rows), "number")])])])])`;
type Read = { dashboard: { version: number; title: string; program: string; theme: unknown } | null; versions: { version: number; createdAt: number }[] };

describe.each(builds)("%s", (_, load) => {
  test("read lists every version, newest first, whichever version it returns", async () => {
    const { save, harness } = await startHost(load);
    const read = (input: unknown) => harness.behavior.callRpc("read", input) as Promise<Read>;
    expect(await read({ id: "0123456789ab" })).toEqual({ dashboard: null, versions: [] });

    const { id } = await save({ title: "Shop orders", program: PROGRAM });
    expect((await read({ id })).versions).toEqual([{ version: 1, createdAt: expect.any(Number) }]);
    await save({ id, patch: `main = Section("Orders", [])` });
    await save({ id, patch: `main = Section("Orders this week", [])` });

    const latest = await read({ id });
    expect(latest.dashboard!.version).toBe(3);
    expect(latest.versions.map((v) => v.version)).toEqual([3, 2, 1]);
    const first = await read({ id, version: 1 });
    expect(first.dashboard!.version).toBe(1);
    expect(first.versions).toEqual(latest.versions);
    expect(latest.versions[0]!.createdAt).toBeGreaterThanOrEqual(latest.versions[2]!.createdAt);
  });

  test("restore saves an old version's program, theme and sources as the next version, with a save's ping; history is kept", async () => {
    const { save, harness, db } = await startHost(load);
    const read = (input: unknown) => harness.behavior.callRpc("read", input) as Promise<Read>;
    const theme = { light: { accent: "#1f6f43" } };
    const { id } = await save({ title: "Shop orders", program: PROGRAM, theme });
    const restore = (version: number) => harness.behavior.callRpc("restore", { id, version });
    await save({ id, title: "Shop overview", patch: `main = Section("Orders", [])`, theme: null });

    expect(await restore(1)).toEqual({ ok: true, version: 3 });
    const latest = await read({ id });
    expect(latest.dashboard).toMatchObject({ version: 3, program: PROGRAM, theme, title: "Shop overview" }); // the title is not versioned
    expect(latest.versions.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(harness.realtimeSignals.at(-1)).toEqual({ channel: "dashboard-saved", payload: { dashboardId: id, version: 3 } });

    // A program that no longer passes the save check is refused; nothing is stored or published.
    db().prepare("UPDATE versions SET program = ? WHERE dashboard_id = ? AND number = 1").run(`${PROGRAM}\nm = Mutation("delete_order", {})`, id);
    const signals = harness.realtimeSignals.length;
    expect(await restore(1)).toEqual({ ok: false, error: expect.stringMatching(/^Version 1 cannot be restored: it no longer passes the save check\. .*Mutation/) });
    expect(await restore(9)).toEqual({ ok: false, error: "There is no version 9 of this dashboard." });
    expect((await read({ id })).versions).toHaveLength(3);
    expect(harness.realtimeSignals).toHaveLength(signals);
  });

  test("the agent reads an old version with dashboard_get and restores it with dashboard_save, through the same check", async () => {
    const { save, call, harness, db } = await startHost(load);
    const read = (input: unknown) => harness.behavior.callRpc("read", input) as Promise<Read>;
    const { id } = await save({ title: "Shop orders", program: PROGRAM });
    await save({ id, patch: `main = Section("Orders", [])` });

    const old = await call("dashboard_get", { id, version: 1 });
    expect(old.text).toContain(`Dashboard ${id}: "Shop orders", version 1.`);
    expect(old.text).toContain(PROGRAM);
    expect(old.text).toContain(`This is an old version; the latest is 2. To go back to it, dashboard_save with id and restore: 1.`);
    expect((await call("dashboard_get", { id })).text).not.toContain("old version");
    expect(await call("dashboard_get", { id, version: 7 })).toEqual({ text: `Dashboard ${id} has no version 7; dashboard_list shows the latest.`, error: true });
    expect(await call("dashboard_get", { version: 1 })).toEqual({ text: "Give version with the dashboard's id.", error: true });

    const restored = await save({ id, restore: 1 });
    expect(restored.error).toBe(false);
    expect(restored.text).toContain(`Saved version 1 of "Shop orders" again as dashboard ${id}, version 3.`);
    expect(restored.text).toContain("```bb-dashboard\n" + id + "\n```");
    expect((await read({ id })).dashboard).toMatchObject({ version: 3, program: PROGRAM });
    expect(harness.realtimeSignals.at(-1)).toEqual({ channel: "dashboard-saved", payload: { dashboardId: id, version: 3 } });

    expect((await save({ id, restore: 1, title: "x" })).text).toContain("To restore an old version give only id and restore.");
    expect((await save({ restore: 1 })).text).toContain("To restore an old version give only id and restore.");
    expect((await save({ id, restore: 9 })).text).toContain("There is no version 9 of this dashboard.");
    db().prepare("UPDATE versions SET program = ? WHERE dashboard_id = ? AND number = 1").run(`${PROGRAM}\nm = Mutation("delete_order", {})`, id);
    expect((await save({ id, restore: 1 })).text).toMatch(/Version 1 cannot be restored: it no longer passes the save check\. .*Mutation/);
    expect((await read({ id })).versions).toHaveLength(3);
  });

  test(`only the newest ${KEEP_VERSIONS} versions are kept, and numbers go on from the highest: 105 saves keep 6 to 105, the next is 106`, async () => {
    const { save, harness } = await startHost(load);
    const read = (input: unknown) => harness.behavior.callRpc("read", input) as Promise<Read>;
    const { id } = await save({ title: "Shop orders", program: PROGRAM });
    for (let n = 2; n <= 105; n++) await save({ id, patch: `main = Section("Orders ${n}", [])` });
    const numbers = async () => (await read({ id })).versions.map((v) => v.version);
    expect(await numbers()).toEqual(Array.from({ length: KEEP_VERSIONS }, (_, i) => 105 - i));
    expect((await read({ id, version: 5 })).dashboard).toBeNull();
    expect((await read({ id, version: 6 })).dashboard!.program).toContain(`"Orders 6"`);
    expect(await harness.behavior.callRpc("list", null)).toMatchObject({ dashboards: [{ id, version: 105, versions: KEEP_VERSIONS }] });
    expect((await save({ id, patch: `main = Section("Orders 106", [])` })).text).toContain("version 106");
    expect((await numbers()).at(-1)).toBe(7);
  });

  test("removed for good, a dashboard and all its versions go, and only that dashboard", async () => {
    const { save, harness, db } = await startHost(load);
    const { id } = await save({ title: "Shop orders", program: PROGRAM });
    await save({ id, patch: `main = Section("Orders", [])` });
    const { id: other } = await save({ title: "Support queue", program: PROGRAM });

    expect(await harness.behavior.callRpc("delete", { id })).toEqual({ deleted: true });
    expect(await harness.behavior.callRpc("read", { id })).toEqual({ dashboard: null, versions: [] });
    expect(await harness.behavior.callRpc("delete_forever", { id })).toEqual({ ok: true });
    expect(db().prepare("SELECT dashboard_id AS id FROM versions").all()).toEqual([{ id: other }]);
    expect(db().prepare("SELECT id FROM dashboards").all()).toEqual([{ id: other }]);
    expect(((await harness.behavior.callRpc("list", null)) as { dashboards: { id: string }[] }).dashboards.map((a) => a.id)).toEqual([other]);

    expect(await harness.behavior.callRpc("delete", { id })).toEqual({ deleted: false });
    await expect(harness.behavior.callRpc("delete", { id: "../etc" })).rejects.toThrow();
    const again = await save({ id, patch: `main = Section("Orders", [])` });
    expect(again.text).toContain(`There is no dashboard ${id}`);
  });

  test("a deleted dashboard is out of every reader's sight until it is restored, with its versions and data", async () => {
    const { save, call, run, harness, db } = await startHost(load);
    const rpc = (method: string, input: unknown = null) => harness.behavior.callRpc(method, input) as Promise<any>;
    const { id } = await save({ title: "Shop orders", program: LIVE, sources: [{ name: "orders", kind: "agent" }], data: { orders: { rows: [1] } } });
    await save({ id, patch: `main = Section("This week", [Row([Card("Orders", [KeyValues([KeyValue("Orders", @Count(orders.rows), "number")])])])])` });
    expect((await run({ id, version: 2, source: "orders", args: {} })).ok).toBe(true);

    await rpc("delete", { id });
    expect(await rpc("read", { id })).toEqual({ dashboard: null, versions: [] });
    expect(await rpc("card", { id })).toEqual({ title: null, deleted: true, headlines: [], asOf: null });
    expect((await run({ id, version: 2, source: "orders", args: {} })).ok).toBe(false); // nothing of it runs
    expect((await call("dashboard_list", {})).text).not.toContain(id);
    expect((await call("dashboard_get", { id })).error).toBe(true);
    expect((await save({ id, patch: `main = Section("Again", [])` })).error).toBe(true);
    expect(await rpc("rename", { id, title: "New" })).toMatchObject({ ok: false });
    const listed = await rpc("list");
    expect(listed.dashboards).toEqual([]);
    expect(listed.trashed).toEqual([{ id, title: "Shop orders", deletedAt: expect.any(Number) }]);

    expect(await rpc("undelete", { id })).toEqual({ ok: true });
    expect((await rpc("read", { id })).versions).toHaveLength(2);
    expect(await run({ id, version: 2, source: "orders", args: {} })).toMatchObject({ ok: true, data: { rows: [1] } });

    // Only a deleted one can be removed for good, and one deleted over 30 days ago is.
    expect(await rpc("delete_forever", { id })).toMatchObject({ ok: false });
    await rpc("delete", { id });
    db().prepare("UPDATE dashboards SET deleted_at = ? WHERE id = ?").run(Date.now() - 31 * 86_400_000, id);
    expect((await rpc("list")).trashed).toEqual([]);
    expect(db().prepare("SELECT COUNT(*) AS n FROM versions WHERE dashboard_id = ?").get(id)).toEqual({ n: 0 });
  });

  test("rename, keep on top and duplicate: no new version, and a copy is a dashboard of its own", async () => {
    const { save, run, harness } = await startHost(load);
    const rpc = (method: string, input: unknown = null) => harness.behavior.callRpc(method, input) as Promise<any>;
    const { id } = await save({ title: "Shop orders", program: LIVE, theme: { preset: "pastel" }, sources: [{ name: "orders", kind: "agent" }], data: { orders: { rows: [1, 2] } } });
    expect(await rpc("rename", { id, title: "Orders" })).toEqual({ ok: true });
    expect(await rpc("favourite", { id, on: true })).toEqual({ ok: true });
    expect(harness.realtimeSignals.at(-1)!.payload).toEqual({ dashboardId: id, version: 1 }); // open views and the page hear of it
    expect((await rpc("list")).dashboards).toEqual([expect.objectContaining({ id, title: "Orders", version: 1, versions: 1, favourite: true })]);

    const { id: copy } = await rpc("duplicate", { id });
    expect((await rpc("read", { id: copy })).dashboard).toMatchObject({ title: "Orders copy", version: 1, program: (await rpc("read", { id })).dashboard.program, theme: { preset: "pastel" } });
    expect(await run({ id: copy, version: 1, source: "orders", args: {} })).toMatchObject({ ok: true, data: { rows: [1, 2] } });
    await save({ id: copy, patch: `main = Section("Changed", [Row([Card("N", [KeyValues([KeyValue("N", @Count(orders.rows), "number")])])])])` });
    expect((await rpc("read", { id })).dashboard.version).toBe(1); // the original is as it was
    expect(await rpc("duplicate", { id: "0123456789ab" })).toMatchObject({ ok: false });
    await expect(rpc("rename", { id, title: "  " })).rejects.toThrow();
  });

  test("a theme saved with a free-form font still loads, without the font", async () => {
    const { save, harness, db } = await startHost(load);
    const { id } = await save({ title: "Old shop", program: PROGRAM });
    db().prepare("UPDATE versions SET theme = ? WHERE dashboard_id = ?").run(JSON.stringify({ light: { accent: "#1f6f43" }, font: "Georgia, serif" }), id);
    const { dashboard } = (await harness.behavior.callRpc("read", { id })) as Read;
    expect(dashboard!.theme).toEqual({ light: { accent: "#1f6f43" } });
  });

  test("a change by hand is a version of its own, refused when another was saved meanwhile or when it breaks the program", async () => {
    const { save, rpc, harness } = await startHost(load);
    const { id } = await save({ title: "Shop orders", program: PROGRAM });
    const program = PROGRAM.replace('"Orders"', '"Orders today"');
    expect(await rpc("save_by_hand", { id, base: 1, program })).toEqual({ ok: true, version: 2 });
    expect(harness.realtimeSignals.at(-1)).toEqual({ channel: "dashboard-saved", payload: { dashboardId: id, version: 2 } });
    expect((await rpc("read", { id })).versions).toEqual([{ version: 2, createdAt: expect.any(Number), byHand: true }, { version: 1, createdAt: expect.any(Number) }]);
    expect(await rpc("save_by_hand", { id, base: 1, program })).toEqual({ ok: false, error: "Version 2 was saved while you were changing version 1." });
    expect(await rpc("save_by_hand", { id, base: 2, program: `${program}\nx = Mutation("y", {})` })).toEqual({ ok: false, error: expect.stringMatching(/^This cannot be saved: .*Mutation/) });
    expect((await rpc("read", { id })).dashboard.program).toBe(program);
  });

  test("sizes and text styles by hand stay through an agent's changes, as far as they still fit; it can change or clear them", async () => {
    const { save, rpc, harness } = await startHost(load);
    const program = `root = Dashboard([main])\nmain = Section("Orders", [Row([one, two])])\none = Card("One", [Stat(1, "number")])\ntwo = Card("Two", [Stat(2, "number")])`;
    const { id } = await save({ title: "Shop orders", program, theme: { preset: "pastel" } });
    const parts = { one: { width: 70 }, two: { width: 30 }, "one.openui-dashboard-card-title": { size: 30, font: "fraunces" } };
    expect(await rpc("save_by_hand", { id, base: 1, program, parts })).toEqual({ ok: true, version: 2 });
    const theme = async () => (await rpc("read", { id })).dashboard.theme;
    expect(await theme()).toEqual({ preset: "pastel", parts });
    await expect(rpc("save_by_hand", { id, base: 2, program, parts: { "one}": { width: 70 } } })).rejects.toThrow();

    const got = JSON.stringify(await harness.behavior.callAgentTool("dashboard_get", { id }, { threadId: "thread-1", projectId: "project-1" }));
    expect(got).toContain("theme.parts are sizes and text styles the user set by hand");
    await save({ id, theme: { preset: "control-room" } });
    expect(await theme()).toEqual({ preset: "control-room", parts });
    await save({ id, patch: `two = Card("Two", [Stat(2, "number")], "third")\none = Card("One", [Stat(1, "number")], "two-thirds")` }); // widths asked for later
    expect(await theme()).toEqual({ preset: "control-room", parts: { "one.openui-dashboard-card-title": { size: 30, font: "fraunces" } } });
    expect((await save({ id, theme: { parts: { three: { width: 50 } } } })).text).toContain("theme.parts styles three, but the program has no such statement");
    await save({ id, theme: { preset: "control-room", parts: {} } });
    expect(await theme()).toEqual({ preset: "control-room" });
    expect(await rpc("restore", { id, version: 2 })).toMatchObject({ ok: true });
    expect(await theme()).toEqual({ preset: "pastel", parts });
  });

  test("an agent that has not read what the user changed by hand cannot undo it", async () => {
    const { save, rpc, harness } = await startHost(load);
    const { id } = await save({ title: "Shop orders", program: `${PROGRAM.replace("[main]", "[main, more]")}\nmore = Section("More", [])` });
    const current = async () => (await rpc("read", { id })).dashboard.program as string;
    await rpc("save_by_hand", { id, base: 1, program: (await current()).replace('Section("Orders"', 'Section("Orders today"') });
    // Another statement: nothing of theirs is lost.
    expect((await save({ id, patch: `more = Section("Even more", [])` })).error).toBe(false);
    for (const input of [{ patch: `main = Section("Orders", [])` }, { program: PROGRAM }]) {
      const refused = await save({ id, ...input });
      expect(refused.error).toBe(true);
      expect(refused.text).toContain("The user changed this dashboard by hand (version 2; statements main)");
    }
    expect(await current()).toContain("Orders today");
    // Reading it settles it, for that thread only.
    const as = (threadId: string, tool: string, input: unknown) => harness.behavior.callAgentTool(tool, input, { threadId, projectId: "project-1" });
    await as("thread-1", "dashboard_get", { id });
    expect(JSON.stringify(await as("thread-2", "dashboard_save", { id, patch: `main = Section("Other", [])` }))).toContain("by hand");
    expect((await save({ id, patch: `main = Section("Orders of today", [])` })).error).toBe(false);
    expect((await save({ id, title: "Orders" })).error).toBe(false);
  });

  test("0.3.0, gone back to, can delete a dashboard: the tables it does not know clean up after themselves", async () => {
    const { save, db } = await startHost(load);
    const { id } = await save({ title: "Shop orders", program: PROGRAM });
    db().prepare("INSERT INTO last_answers (dashboard_id, key, source, data, fetched_at) VALUES (?, 'k', 'orders', '{}', 1)").run(id);
    db().prepare("INSERT INTO alerts (dashboard_id, label, side, bound, shown, created_at) VALUES (?, 'Orders', 'above', 1, '1', 1)").run(id);
    for (const table of ["versions", "dashboards"]) db().prepare(`DELETE FROM ${table} WHERE ${table === "versions" ? "dashboard_id" : "id"} = ?`).run(id); // as 0.3.0 does
    for (const table of ["last_answers", "alerts"]) expect(db().prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
  });
});
