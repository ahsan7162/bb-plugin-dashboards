// A dashboard while no one has it open, through bb's fake plugin host: refreshing on its timer, limits that tell once
// per crossing, headline numbers for the card and the home page, and the last answers kept for opening it again.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FOLDER, startHost, type FakeFiles } from "../test/host";
import { headlines } from "./headline";

const ORDERS = `${FOLDER}/data/orders.json`;
const FILE = [{ name: "orders", kind: "file", path: "data/orders.json" }];
const PROGRAM = `root = Dashboard([main])
orders = Query("orders", {}, {open: 0, before: 0, late: 0, week: []})
main = Section("Orders", [Kpis([Kpi("Open orders", orders.open, "number", orders.before, "down"), Kpi("Late share", orders.late, "ratio")])])`;
const orders = (open: number, late = 0.4) => JSON.stringify({ open, before: 8, late, week: [3, 5, open] });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
});
afterEach(() => vi.useRealTimers());
const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

async function setup(files: FakeFiles = { [ORDERS]: orders(4) }) {
  const host = await startHost(async () => (await import("../server")).default, files);
  const sent: { title: string; body: string }[] = [];
  host.harness.sdk.stub("plugins.callRpc", (async ({ method, input }: { method: string; input: { title: string; body: string } }) => void (method === "notifications.send" && sent.push(input))) as never);
  const { id } = await host.save({ title: "Shop", program: PROGRAM, sources: FILE });
  const tick = () => host.harness.behavior.runSchedule("background-refresh");
  const reads = () => host.harness.sdk.callsTo("files.read").length;
  return { ...host, id: id!, sent, tick, reads };
}

describe("refreshing while it is closed", () => {
  test("off until the user turns it on, then once per interval, never for a deleted dashboard", async () => {
    const { id, tick, reads, rpc, harness } = await setup();
    await tick();
    expect(reads()).toBe(0);
    expect(await rpc("background_set", { id, minutes: 15 })).toEqual({ ok: true });
    await tick();
    expect(reads()).toBe(1);
    expect(harness.realtimeSignals.at(-1)).toEqual({ channel: "dashboard-data", payload: { dashboardId: id, sources: ["orders"] } });
    pass(14);
    await tick();
    expect(reads()).toBe(1);
    pass(1);
    await tick();
    expect(reads()).toBe(2);
    await rpc("delete", { id });
    pass(60);
    await tick();
    expect(reads()).toBe(2);
    await expect(rpc("background_set", { id, minutes: 7 })).rejects.toThrow(); // only the intervals offered
    expect(await rpc("background_set", { id: "0123456789ab", minutes: 5 })).toMatchObject({ ok: false });
  });

  test("a script is never run and the agent never asked: they are named as left out", async () => {
    const { rpc, save, tick, harness } = await setup();
    const script = { name: "jobs", kind: "script", runner: "sh", why: "Counts jobs in the invented queue", code: "echo '{}'" };
    const program = `root = Dashboard([main])\njobs = Query("jobs", {}, {n: 0})\nnotes = Query("notes", {}, {n: 0})\nmain = Section("Q", [Kpis([Kpi("Jobs", jobs.n), Kpi("Notes", notes.n)])])`;
    const { id } = await save({ title: "Queue", program, sources: [script, { name: "notes", kind: "agent" }] });
    await rpc("background_set", { id, minutes: 5 });
    const signals = harness.realtimeSignals.length;
    await tick();
    expect(harness.realtimeSignals).toHaveLength(signals);
    expect((await rpc("watching", { id })).skipped).toEqual(["jobs", "notes"]);
  });
});

describe("a limit on a number", () => {
  test("tells once when the number passes it, again only after it came back, and not on a failed read", async () => {
    const { id, files, tick, rpc, sent } = await setup();
    await tick();
    await rpc("card", { id }); // reads it for the first time
    expect(await rpc("alert_add", { id, label: "Open orders", side: "above", bound: 10 })).toEqual({ ok: true });
    expect((await rpc("watching", { id })).minutes).toBe(5); // nothing else would check it
    const next = async (text: string | undefined) => {
      if (text === undefined) delete files[ORDERS];
      else files[ORDERS] = text;
      pass(5);
      await tick();
      return sent.length;
    };
    expect(await next(orders(10))).toBe(0); // at the limit is not past it
    expect(await next(orders(12))).toBe(1);
    expect(sent[0]).toMatchObject({ title: "Open orders: 12", body: 'Above your limit of 10 in "Shop"', threadId: "thread-1" });
    expect((await rpc("alerts_firing")).firing).toEqual([{ id, title: "Shop", label: "Open orders", side: "above", shown: "10" }]);
    expect(await next(orders(15))).toBe(1);
    expect(await next(undefined)).toBe(1); // not read: neither back nor past it again
    expect((await rpc("alerts_firing")).firing).toHaveLength(1);
    expect(await next(orders(3))).toBe(1);
    expect((await rpc("alerts_firing")).firing).toEqual([]);
    expect(await next(orders(11))).toBe(2);
    // No longer looked at: nothing says it is past its limit now.
    await rpc("background_set", { id, minutes: null });
    expect((await rpc("alerts_firing")).firing).toEqual([]);
  });

  test("is typed in the number's own unit, ends with the number, and can be removed", async () => {
    const { id, files, tick, rpc, save, sent } = await setup();
    await rpc("background_set", { id, minutes: 5 });
    await tick();
    expect((await rpc("watching", { id })).numbers).toEqual([{ label: "Open orders", text: "4", unit: "" }, { label: "Late share", text: "40%", unit: "%" }]);
    await rpc("alert_add", { id, label: "Late share", side: "above", bound: 50 });
    expect(await rpc("alert_add", { id, label: "Revenue", side: "above", bound: 50 })).toMatchObject({ ok: false });
    files[ORDERS] = orders(4, 0.6);
    pass(5);
    await tick();
    expect(sent).toMatchObject([{ title: "Late share: 60%", body: 'Above your limit of 50% in "Shop"' }]);
    const [alert] = (await rpc("watching", { id })).alerts;
    expect(alert).toMatchObject({ label: "Late share", side: "above", shown: "50%", firing: true });
    await save({ id, patch: `main = Section("Orders", [Kpis([Kpi("Open orders", orders.open)])])` });
    pass(5);
    await tick();
    expect((await rpc("alerts_firing")).firing).toEqual([]); // the number is gone
    expect(await rpc("alert_remove", { id, alert: alert.id })).toEqual({ ok: true });
    expect(await rpc("alert_remove", { id, alert: alert.id })).toMatchObject({ ok: false });
    for (let i = 0; i < 10; i++) expect(await rpc("alert_add", { id, label: "Open orders", side: "below", bound: i })).toEqual({ ok: true });
    expect(await rpc("alert_add", { id, label: "Open orders", side: "below", bound: 11 })).toMatchObject({ ok: false });
  });

  test("a notification bb cannot send is logged, and the limit still shows as passed", async () => {
    const { id, harness, tick, rpc } = await setup({ [ORDERS]: orders(12) });
    harness.sdk.stub("plugins.callRpc", (async () => Promise.reject(new Error("no such plugin"))) as never);
    await rpc("alert_add", { id, label: "Open orders", side: "above", bound: 10 });
    await tick();
    expect((await rpc("alerts_firing")).firing).toHaveLength(1);
  });
});

describe("numbers outside the dashboard", () => {
  test("a card reads a dashboard no one opened, once, and then shows its numbers", async () => {
    const { id, rpc, reads, harness, save } = await setup();
    const empty = { value: null, text: "—", delta: null, trend: [] };
    expect(await rpc("card", { id })).toEqual({ title: "Shop", deleted: false, asOf: null, headlines: [{ label: "Open orders", ...empty }, { label: "Late share", ...empty }] });
    await vi.waitFor(() => expect(harness.realtimeSignals.at(-1)?.channel).toBe("dashboard-data"));
    const card = await rpc("card", { id });
    expect(card).toEqual({
      title: "Shop",
      deleted: false,
      asOf: expect.any(Number),
      headlines: [
        { label: "Open orders", value: 4, text: "4", delta: { text: "−50.0%", tone: "good" }, trend: [] },
        { label: "Late share", value: 0.4, text: "40%", delta: null, trend: [] },
      ],
    });
    await rpc("card", { id });
    expect(reads()).toBe(1);
    // The home page holds the last changed, until one is kept on top.
    const shown = async () => (await rpc("home")).dashboards.map((d: { title: string }) => d.title);
    expect(await rpc("home")).toEqual({ dashboards: [{ id, title: "Shop", headlines: card.headlines, asOf: card.asOf }] });
    for (const title of ["Two", "Three"]) {
      vi.setSystemTime(Date.now() + 1000);
      await save({ title, program: PROGRAM, sources: FILE });
    }
    expect(await shown()).toEqual(["Three", "Two"]);
    await rpc("favourite", { id, on: true });
    expect(await shown()).toEqual(["Shop"]);
  });

  test("headlines: tiles, a card's one big number, a trend, conditions and texts; at most four, never a number nobody gave", () => {
    const program = `root = Dashboard([main])
a = Query("a", {}, {n: 0, rows: []})
b = Query("b", {}, {n: 0})
main = Section("S", [Kpis([Kpi("Rows", @Count(a.rows), "number", null, "up", null, Trend(a.rows.v)), Kpi("B", b.n)]), Row([Card("Big", [Stat(a.n * 2, "currency")])]), Kpis([Kpi("Word", "steady"), Kpi("Fifth", a.n)])])`;
    const answers: Record<string, unknown> = { a: { n: 21, rows: [{ v: 1 }, { v: 4 }] } };
    const found = headlines(program, (id) => answers[id]);
    expect(found.map((h) => [h.label, h.value, h.text])).toEqual([["Rows", 2, "2"], ["B", null, "—"], ["Big", 42, "$42"], ["Word", "steady", "steady"]]);
    expect(found[0]!.trend).toEqual([1, 4]);
  });
});

describe("the last answer of a source", () => {
  test("is kept for the next opening, and goes with the dashboard or when its script's approval is withdrawn", async () => {
    const { id, rpc, run, files, db } = await setup();
    const last = (version = 1) => rpc("source_last", { id, version, source: "orders", args: {} });
    expect(await last()).toBeNull();
    await run({ id, version: 1, source: "orders", args: {} });
    const at = Date.now();
    pass(3);
    files[ORDERS] = orders(9);
    expect(await last()).toEqual({ data: JSON.parse(orders(4)), fetchedAt: at });
    expect(await rpc("source_last", { id, version: 1, source: "nothing", args: {} })).toBeNull();
    await rpc("delete", { id });
    expect(db().prepare("SELECT COUNT(*) AS n FROM last_answers").get()).toEqual({ n: 0 });
  });

  test("from a connection goes when the connection, its secrets or its tools change", async () => {
    const { id, rpc, db } = await setup();
    const { id: connection } = await rpc("connection_add", { name: "shop-api", config: { kind: "api", url: "https://api.shop.example", secretHeaders: [] } });
    const kept = () => (db().prepare("SELECT COUNT(*) AS n FROM last_answers WHERE connection = 'shop-api'").get() as { n: number }).n;
    const changes: [string, object][] = [["connection_secret", { slot: "token", value: null }], ["connection_confirm", { tools: [] }], ["connection_edit", { config: { kind: "api", url: "https://api2.shop.example", secretHeaders: [] } }], ["connection_remove", {}]];
    for (const [method, input] of changes) {
      db().prepare("INSERT OR REPLACE INTO last_answers (dashboard_id, key, source, connection, data, fetched_at) VALUES (?, 'k', 'stock', 'shop-api', '1', 1)").run(id);
      expect(kept()).toBe(1);
      await rpc(method, { id: connection, ...input });
      expect(kept(), method).toBe(0);
    }
  });

  test("one too long to keep is not kept, and takes the older one with it", async () => {
    const { id, rpc, run, files } = await setup();
    await run({ id, version: 1, source: "orders", args: {} });
    pass(3);
    files[ORDERS] = JSON.stringify({ text: "x".repeat(300_000) });
    expect((await run({ id, version: 1, source: "orders", args: {} })).ok).toBe(true);
    expect(await rpc("source_last", { id, version: 1, source: "orders", args: {} })).toBeNull();
  });
});
