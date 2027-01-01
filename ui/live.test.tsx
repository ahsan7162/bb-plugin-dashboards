// @vitest-environment jsdom
// Live data in the dashboard view, in bb's frontend harness with the real plugin server in its fake
// host: Query data on screen, timer re-runs, the hidden-tab pause, the refresh on showing again,
// failures, Freshness, RefreshButton, the agent-data ping, the mode label and old versions. Only the
// interval timers and the clock are faked; the server's 10-second floor runs on the same clock.
import { act, fireEvent, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { FOLDER, PROGRAM, startHost, type FakeFiles } from "../test/host";
import { DashboardsPage } from "./gallery";
import { DashboardTab, DashboardView, untilAnswered } from "./panel";
import { updatedAgo, refreshMessage, shapeOf } from "./components/live";
import { ASK_GUARD_MS, useAskGuard } from "./live";

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {}); // the library logs a failing query
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const ORDERS = `${FOLDER}/data/orders.json`;
const orders = (customer: string) => JSON.stringify({ rows: [{ id: "A-1001", customer, total: 42.5 }] });
const FILE = [{ name: "orders", kind: "file", path: "data/orders.json" }];
const program = (interval = "", extra = "") => `root = Dashboard([main])
orders = Query("orders", {}, {rows: []}${interval})
first = @First(orders.rows)
main = Section("Orders", [Row([Card("Latest order", [KeyValues([KeyValue("Customer", first.customer)])])]), Freshness("orders"), RefreshButton()${extra}])`;

async function setup(files: FakeFiles = { [ORDERS]: orders("Corner Bakery") }, where?: Parameters<typeof startHost>[2]) {
  const host = await startHost(async () => (await import("../server")).default, files, where);
  const rpc = {
    read: (input: unknown) => host.harness.behavior.callRpc("read", input),
    list: (input: unknown) => host.harness.behavior.callRpc("list", input),
    source_run: (input: unknown) => host.harness.behavior.callRpc("source_run", input),
  } as never;
  const lastPing = () => host.harness.realtimeSignals.at(-1)!;
  return { ...host, rpc, lastPing };
}

type Slot = ReturnType<typeof renderSlot>;
const runs = (slot: Slot) => slot.inspection.rpcCalls.filter((c) => c.method === "source_run");
const advance = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30))); // real time for stray calls to show
const view = (id: string, visible: boolean) => <DashboardView id={id} threadId="thread-1" visible={visible} />;

describe("a Query in the panel", () => {
  test("renders its source's data, and its interval re-runs it", async () => {
    const { save, rpc, files } = await setup();
    const { id } = await save({ title: "Orders", program: program(", 60"), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    expect(await slot.findByText("Corner Bakery")).toBeTruthy();
    expect(runs(slot)).toEqual([{ method: "source_run", input: { id, version: 1, source: "orders", args: {} } }]);

    files[ORDERS] = orders("Blue Kettle Cafe");
    await advance(59_000);
    expect(runs(slot)).toHaveLength(1);
    await advance(1_000);
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy();
    expect(runs(slot)).toHaveLength(2);
  });

  test("a refresh keeps the table the user is reading: its sort, its page and the focus", async () => {
    const rows = (add: number) => JSON.stringify({ rows: Array.from({ length: 40 }, (_, i) => ({ id: `R-${i}`, total: ((i * 7) % 40) + add })) });
    const { save, rpc, files } = await setup({ [ORDERS]: rows(0) });
    const table = `root = Dashboard([main])
orders = Query("orders", {}, {rows: []}, 60)
main = Section("Orders", [Row([Card("All", [Table([Column("Id", orders.rows.id, "primary"), Column("Total", orders.rows.total, "number", "number")])])])])`;
    const { id } = await save({ title: "Orders", program: table, sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("R-0");
    fireEvent.click(slot.getByRole("button", { name: "Total" })); // highest first
    const next = slot.getByRole("button", { name: "Next page" });
    next.focus();
    fireEvent.click(next);
    const shown = () => ({ sort: slot.getByRole("columnheader", { name: /Total/ }).getAttribute("aria-sort"), first: slot.container.querySelector("tbody tr td:last-child")!.textContent });
    expect(shown()).toEqual({ sort: "descending", first: "29" });

    files[ORDERS] = rows(100);
    await advance(60_000);
    await waitFor(() => expect(shown()).toEqual({ sort: "descending", first: "129" }));
    expect(next.isConnected && document.activeElement === next).toBe(true);
  });

  test("while the tab is hidden it fetches nothing and keeps the data; shown again, it refreshes once", async () => {
    const { save, rpc, files } = await setup();
    const { id } = await save({ title: "Orders", program: program(", 30"), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("Corner Bakery");

    slot.lifecycle.rerender(view(id!, false));
    files[ORDERS] = orders("Blue Kettle Cafe");
    await advance(180_000); // six timer ticks, each answered from the last result
    await settle();
    expect(runs(slot)).toHaveLength(1);
    expect(slot.getByText("Corner Bakery")).toBeTruthy();

    slot.lifecycle.rerender(view(id!, true));
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy();
    await settle();
    expect(runs(slot)).toHaveLength(2);
  });

  test("while shown it watches the version's files, renews the watch, stops when hidden; a change ping re-reads the file", async () => {
    const calls: { method: string; input: unknown }[] = [];
    const host = await startHost(async () => (await import("../server")).default, { [ORDERS]: orders("Corner Bakery") }, { callHostRpc: (call) => (calls.push(call), { ok: true }) });
    const rpc = Object.fromEntries(["read", "list", "source_run", "files_watch", "files_unwatch"].map((m) => [m, (input: unknown) => host.harness.behavior.callRpc(m, input)])) as never;
    const { id } = await host.save({ title: "Orders", program: program(), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("Corner Bakery");
    const watched = () => slot.inspection.rpcCalls.filter((c) => c.method === "files_watch");
    await waitFor(() => expect(watched()).toHaveLength(1));
    const view = (watched()[0]!.input as { view: string }).view;
    expect(watched()[0]!.input).toEqual({ id, version: 1, view: expect.stringMatching(/^[0-9a-f]{16}$/) });
    await waitFor(() => expect(calls.map((c) => c.method)).toEqual(["watch"]));

    host.files[ORDERS] = orders("Blue Kettle Cafe");
    await host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:${view}:environment` });
    await slot.behavior.emitRealtime(host.harness.realtimeSignals.at(-1)!.channel, host.harness.realtimeSignals.at(-1)!.payload);
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy(); // before the next timer tick, past the cache floor

    await advance(4 * 60_000);
    expect(watched()).toHaveLength(2); // renewed inside the host's lease
    slot.lifecycle.rerender(<DashboardView id={id!} threadId="thread-1" visible={false} />);
    await waitFor(() => expect(slot.inspection.rpcCalls.filter((c) => c.method === "files_unwatch")).toEqual([{ method: "files_unwatch", input: { id, view } }]));
    await advance(8 * 60_000);
    expect(watched()).toHaveLength(2); // hidden: no renewal
  });

  test("undo renews a file watch even if the panel never saw Trash", async () => {
    const host = await startHost(async () => (await import("../server")).default, { [ORDERS]: orders("Corner Bakery") }, { callHostRpc: () => ({ ok: true }) });
    const rpc = Object.fromEntries(["read", "source_run", "files_watch", "files_unwatch"].map((m) => [m, (input: unknown) => host.rpc(m, input)])) as never;
    const { id } = await host.save({ title: "Orders", program: program(), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("Corner Bakery");
    const watched = () => slot.inspection.rpcCalls.filter((c) => c.method === "files_watch");
    expect(watched()).toHaveLength(1);
    const { view } = watched()[0]!.input as { view: string };
    const signal = () => host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:${view}:environment` });
    await signal();
    const ping = host.harness.realtimeSignals.at(-1)!;
    await slot.behavior.emitRealtime(ping.channel, ping.payload);
    await waitFor(() => expect(runs(slot)).toHaveLength(2));
    await settle();
    host.files[ORDERS] = orders("Blue Kettle Cafe");
    await signal(); // queued behind the refresh floor, then cancelled by Trash
    await host.rpc("delete", { id });
    await host.rpc("undelete", { id });
    const undo = host.harness.realtimeSignals.at(-1)!;
    await slot.behavior.emitRealtime(undo.channel, undo.payload);
    await waitFor(() => expect(watched()).toHaveLength(2));
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy();
  });

  /** A shown dashboard with a file source and no refresh interval, and the host's signal for the watch it started first. */
  async function watchedPanel(starting = () => false, callHostRpc: () => unknown = () => ({ ok: true })) {
    const host = await startHost(async () => (await import("../server")).default, { [ORDERS]: orders("Corner Bakery") }, { callHostRpc });
    const call = (m: string) => async (input: unknown) => {
      if (starting()) throw new Error('plugin "dashboards" is not running (status: starting)');
      return host.rpc(m, input);
    };
    const rpc = Object.fromEntries(["read", "source_run", "files_watch", "files_unwatch"].map((m) => [m, call(m)])) as never;
    const { id } = await host.save({ title: "Orders", program: program(), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("Corner Bakery");
    const watched = () => slot.inspection.rpcCalls.filter((c) => c.method === "files_watch");
    await waitFor(() => expect(watched()).toHaveLength(1));
    const { view } = watched()[0]!.input as { view: string };
    const signal = () => host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:${view}:environment` });
    const lastPing = () => slot.behavior.emitRealtime(host.harness.realtimeSignals.at(-1)!.channel, host.harness.realtimeSignals.at(-1)!.payload);
    return { ...host, id: id!, slot, watched, signal, lastPing };
  }

  test.each([["rename", { title: "Shop orders" }], ["favourite", { on: true }]])("a %s keeps the file watch, so a change just before it still shows", async (method, input) => {
    const { id, files, rpc, slot, watched, signal, lastPing } = await watchedPanel();
    files[ORDERS] = orders("Blue Kettle Cafe");
    await rpc(method, { id, ...input }); // before the host's signal, which waits for the file to settle
    await lastPing();
    await settle();
    await signal();
    await lastPing();
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy();
    expect(watched()).toHaveLength(1);
  });

  test("a reconnect starts the file watch again and reads what changed meanwhile, even within the refresh floor", async () => {
    const { files, slot, watched } = await watchedPanel();
    await slot.behavior.setRealtimeConnectionState("reconnecting");
    files[ORDERS] = orders("Blue Kettle Cafe"); // its signal and ping are lost
    await slot.behavior.setRealtimeConnectionState("connected");
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy();
    expect(watched()).toHaveLength(2);
    await settle();
    expect(runs(slot)).toHaveLength(2);
  });

  test("after a server restart it waits for the plugin to start before it watches and reads the files again", async () => {
    let starting = false;
    const { files, slot, watched } = await watchedPanel(() => starting);
    await slot.behavior.setRealtimeConnectionState("reconnecting");
    files[ORDERS] = orders("Blue Kettle Cafe");
    starting = true; // bb's connection is back before its plugins are
    await slot.behavior.setRealtimeConnectionState("connected");
    expect(await slot.findByText(/^Could not refresh: /)).toBeTruthy();
    expect(watched()).toHaveLength(1);
    starting = false;
    expect(await slot.findByText("Blue Kettle Cafe", {}, { timeout: 3_000 })).toBeTruthy();
    expect(slot.queryByText(/^Could not refresh: /)).toBeNull();
    expect(watched()).toHaveLength(2);
  });

  test("a file watch that fails after a reconnect is tried again, and the files are read once it works", async () => {
    let away = false;
    const { files, slot, watched } = await watchedPanel(undefined, () => (away ? Promise.reject(new Error("host-1 is not connected")) : { ok: true }));
    await slot.behavior.setRealtimeConnectionState("reconnecting");
    away = true; // the machine with the files comes back after bb
    await slot.behavior.setRealtimeConnectionState("connected");
    await waitFor(() => expect(runs(slot)).toHaveLength(2));
    files[ORDERS] = orders("Blue Kettle Cafe"); // nothing watches it
    away = false;
    expect(await slot.findByText("Blue Kettle Cafe", {}, { timeout: 4_000 })).toBeTruthy();
    expect(watched()).toHaveLength(3);
  });

  test("a renewal never overlaps a watch attempt under way, so no retry outlives the one that works", async () => {
    const host = await setup();
    const { id } = await host.save({ title: "Orders", program: program(), sources: FILE });
    const held: ((answer: unknown) => void)[] = [];
    const files_watch = () => new Promise((resolve) => held.push(resolve));
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc: { ...(host.rpc as object), files_watch, files_unwatch: async () => ({ ok: true }) } as never });
    await waitFor(() => expect(held).toHaveLength(1));
    await advance(4 * 60_000); // the renewal comes due while the first attempt still waits
    expect(held).toHaveLength(1);
    await act(async () => held[0]!({ ok: false, error: "host-1 is not connected" }));
    const later = () => act(() => new Promise((resolve) => setTimeout(resolve, 2_300))); // past the first retry; waitFor polls on the faked interval
    await later();
    expect(held).toHaveLength(2);
    slot.lifecycle.unmount();
    held[1]!({ ok: false, error: "host-1 is not connected" });
    await later();
    expect(held).toHaveLength(2); // nothing is watched for a closed view
  });

  test("a renewal that never answers is given up, then tried again with the files read afresh", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    const host = await setup(undefined, { callHostRpc: () => ({ ok: true }) });
    const { id } = await host.save({ title: "Orders", program: program(), sources: FILE });
    const asked: unknown[] = [];
    const files_watch = (input: unknown) => (asked.push(input), asked.length === 2 ? new Promise(() => {}) : host.harness.behavior.callRpc("files_watch", input));
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc: { ...(host.rpc as object), files_watch, files_unwatch: async () => ({ ok: true }) } as never });
    await pass(1_000);
    expect(slot.getByText("Corner Bakery")).toBeTruthy();
    await pass(4 * 60_000);
    expect(asked).toHaveLength(2);
    host.files[ORDERS] = orders("Blue Kettle Cafe");
    await pass(33_000);
    expect(asked.length).toBeGreaterThan(2);
    expect(asked[2]).toEqual({ ...(asked[0] as object), again: true });
    expect(slot.getByText("Blue Kettle Cafe")).toBeTruthy();
    slot.lifecycle.unmount();
    const before = asked.length;
    await pass(10 * 60_000);
    expect(asked).toHaveLength(before);
  });

  test("a reload overtaken by one that fails does not count as the server's answer", async () => {
    const host = await setup();
    const { id } = await host.save({ title: "Orders", program: program(), sources: FILE });
    const held: { resolve(): void; reject(): void }[] = [];
    let hold = false;
    const read = async (input: unknown) => {
      if (hold) await new Promise<void>((resolve, reject) => held.push({ resolve, reject: () => reject(new Error("not running")) }));
      return host.harness.behavior.callRpc("read", input);
    };
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc: { ...(host.rpc as object), read } as never });
    await slot.findByText("Corner Bakery");
    await slot.behavior.setRealtimeConnectionState("reconnecting");
    hold = true;
    await slot.behavior.setRealtimeConnectionState("connected");
    await slot.behavior.emitRealtime("dashboard-saved", { dashboardId: id, version: 1 });
    await waitFor(() => expect(held).toHaveLength(2));
    hold = false;
    await act(async () => held[1]!.reject());
    await act(async () => held[0]!.resolve());
    expect(slot.getByText(/^Could not refresh: /)).toBeTruthy();
    await waitFor(() => expect(slot.queryByText(/^Could not refresh: /)).toBeNull(), { timeout: 3_000 });
  });

  test("opened while the plugin is still starting, it loads once the plugin runs", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Orders", program: program(), sources: FILE });
    let starting = true;
    const { read } = rpc as unknown as { read(input: unknown): Promise<unknown> };
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc: { ...(rpc as object), read: async (input: unknown) => (starting ? Promise.reject(new Error("not running")) : read(input)) } as never });
    expect(await slot.findByText(/^Could not load the dashboard: /)).toBeTruthy();
    starting = false;
    expect(await slot.findByText("Corner Bakery", {}, { timeout: 3_000 })).toBeTruthy();
  });

  test("it keeps asking a server that stays away, less often after the first tries, until stopped", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let up = false;
    const ask = vi.fn(async () => up);
    const answered = vi.fn();
    untilAnswered(ask, answered);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ask.mock.calls.length).toBe(31);
    up = true;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(answered).toHaveBeenCalledTimes(1);
    const asked = ask.mock.calls.length;
    up = false;
    const stop = untilAnswered(ask);
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ask).toHaveBeenCalledTimes(asked + 1);
  });

  test("mounted hidden, it fetches nothing until shown, then once", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Orders", program: program(", 30"), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: false }, { rpc });
    await slot.findByText("Latest order");
    await settle();
    expect(runs(slot)).toEqual([]);
    slot.lifecycle.rerender(view(id!, true));
    expect(await slot.findByText("Corner Bakery")).toBeTruthy();
    await settle();
    expect(runs(slot)).toHaveLength(1);
  });

  test("the side-panel tab passes its visibility; the Dashboards page counts as visible", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Orders", program: program(), sources: FILE });
    const hidden = renderSlot({ component: DashboardTab }, { threadId: "thread-1", environment: null, params: { dashboardId: id! } }, { rpc, tabVisible: false });
    await hidden.findByText("Latest order");
    await settle();
    expect(runs(hidden)).toEqual([]);
    hidden.lifecycle.unmount();

    const page = renderSlot({ component: DashboardsPage }, { subPath: id! }, { rpc, sdk: { threads: { list: async () => [] as never } } });
    expect(await page.findByText("Corner Bakery")).toBeTruthy();
  });

  test("a failure shows the library's notice and a line naming the source and the reason; the dashboard stays", async () => {
    const { save, rpc } = await setup({});
    const { id } = await save({ title: "Orders", program: program(), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    expect(await slot.findByText("Some live data didn’t load")).toBeTruthy();
    expect(slot.getByText("Source orders did not load: data/orders.json (in the thread's environment folder) was not found.")).toBeTruthy();
    expect(slot.getByText("Latest order").closest("[hidden]")).toBeNull();
    expect(slot.getByRole("button", { name: "Refresh" })).toBeTruthy(); // reachable by role: nothing hides it
  });

  test("an old version reads with its own declared sources", async () => {
    const { save, rpc } = await setup({ [`${FOLDER}/a.json`]: orders("Corner Bakery"), [`${FOLDER}/b.json`]: orders("Hilltop Florist") });
    const { id } = await save({ title: "Orders", program: program(), sources: [{ name: "orders", kind: "file", path: "a.json" }] });
    await save({ id, sources: [{ name: "orders", kind: "file", path: "b.json" }] });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    expect(await slot.findByText("Hilltop Florist")).toBeTruthy();
    fireEvent.change(slot.getByLabelText("Version"), { target: { value: "1" } });
    expect(await slot.findByText("Corner Bakery")).toBeTruthy();
    expect(runs(slot).at(-1)!.input).toEqual({ id, version: 1, source: "orders", args: {} });
  });

  test("a new version with a changed source re-reads it in the open view", async () => {
    const { save, rpc, lastPing } = await setup({ [`${FOLDER}/a.json`]: orders("Corner Bakery"), [`${FOLDER}/b.json`]: orders("Hilltop Florist") });
    const { id } = await save({ title: "Orders", program: program(), sources: [{ name: "orders", kind: "file", path: "a.json" }] });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("Corner Bakery");
    await save({ id, sources: [{ name: "orders", kind: "file", path: "b.json" }] });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("Hilltop Florist")).toBeTruthy();
  });
});

describe("Freshness and RefreshButton", () => {
  test("Freshness says when the source answered and moves on without fetching", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Orders", program: program(), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    expect(await slot.findByText("Updated just now · refreshes itself")).toBeTruthy();
    await advance(120_000);
    expect(await slot.findByText("Updated 2 minutes ago · refreshes itself")).toBeTruthy();
    expect(runs(slot)).toHaveLength(1);
  });

  test("the header's Refresh reads again what costs nothing, and is there only for that", async () => {
    const { save, rpc, files } = await setup();
    const { id } = await save({ title: "Orders", program: program(), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("Corner Bakery");
    files[ORDERS] = orders("Blue Kettle Cafe");
    vi.setSystemTime(new Date("2026-01-01T09:00:11Z")); // past the server's 10-second floor
    fireEvent.click(slot.getByRole("button", { name: "Refresh this dashboard" }));
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy();
    slot.lifecycle.unmount();
    for (const input of [{ title: "Fixed", program: PROGRAM }, { title: "Agent", program: program(), sources: [{ name: "orders", kind: "agent" }], data: { orders: { rows: [] } } }]) {
      const { id } = await save(input);
      const other = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
      await other.findByRole("heading", { name: input.title });
      expect(other.queryByRole("button", { name: "Refresh this dashboard" })).toBeNull();
      other.lifecycle.unmount();
    }
  });

  test("RefreshButton re-runs a self-refreshing source now", async () => {
    const { save, rpc, files } = await setup();
    const { id } = await save({ title: "Orders", program: program(), sources: FILE });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByText("Corner Bakery");
    files[ORDERS] = orders("Blue Kettle Cafe");
    await advance(11_000); // past the server's floor
    fireEvent.click(slot.getByRole("button", { name: "Refresh" }));
    expect(await slot.findByText("Blue Kettle Cafe")).toBeTruthy();
    expect(runs(slot)).toHaveLength(2);
    expect(slot.getByText("Updated just now · refreshes itself")).toBeTruthy();
    expect(slot.inspection.sdkCalls).toEqual([]); // no agent turn
  });

  test("for an agent source, RefreshButton asks the agent in a helper chat instead of fetching; stored data then shows without a new version", async () => {
    const send = vi.fn(async () => ({ delivery: "sent" as const, ok: true as const }));
    const owner = { id: "thread-1", projectId: "project-1", environmentId: null, providerId: "claude", sectionId: null, archivedAt: null, deletedAt: null };
    const spawn = vi.fn(async () => ({ id: "helper-1" }) as never);
    const threads = { send, spawn, get: async () => owner as never, defaultExecutionOptions: async () => null };
    const { save, rpc, lastPing } = await setup({});
    const agentProgram = `root = Dashboard([main])
incidents = Query("incidents", {}, {rows: []})
main = Section("Incidents", [Row([Card("Open", [KeyValues([KeyValue("Open incidents", @Count(incidents.rows), "number")])])]), Freshness("incidents"), RefreshButton("Refresh incidents", "incidents")])`;
    const { id } = await save({ title: "Help desk", program: agentProgram, sources: [{ name: "incidents", kind: "agent", description: "Open incidents from the help desk tool" }], data: { incidents: { rows: [{ id: "INC-31" }] } } });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc, sdk: { threads } });
    expect(await slot.findByText("Updated just now · refresh asks the agent")).toBeTruthy();
    expect(slot.getByText("Refresh asks the agent")).toBeTruthy(); // the mode label
    const before = runs(slot).length;

    fireEvent.click(slot.getByRole("button", { name: "Refresh incidents" }));
    expect(await slot.findByText("Sent to this dashboard's helper chat, so the long thread is not re-read.")).toBeTruthy();
    expect(send).not.toHaveBeenCalled(); // the dashboard's thread is not woken
    expect(spawn).toHaveBeenCalledWith({
      projectId: "project-1",
      environment: { type: "project-default" },
      providerId: "claude",
      lifecycleOwnerThreadId: "thread-1",
      sectionId: null,
      title: "Dashboard helper: Help desk",
      prompt: `About dashboard "Help desk" (${id}): ${refreshMessage([{ name: "incidents", description: "Open incidents from the help desk tool", shape: "{rows: [{id: text}]}" }])}`,
    });
    expect(runs(slot)).toHaveLength(before);
    // Until the data comes back, the button waits: more clicks would only queue more agent turns.
    const waiting = slot.getByRole("button", { name: "Asked the agent…" }) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    fireEvent.click(waiting);
    expect(spawn).toHaveBeenCalledTimes(1);

    await advance(180_000);
    await save({ id, data: { incidents: { rows: [{ id: "INC-31" }, { id: "INC-32" }, { id: "INC-33" }] } } });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    await waitFor(() => expect(slot.getByText("Open incidents").closest("div")!.parentElement!.textContent).toContain("3"));
    expect(runs(slot)).toHaveLength(before + 1);
    expect(slot.getByText("Updated just now · refresh asks the agent")).toBeTruthy();
    expect((slot.getByLabelText("Version") as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("Latest: version 1");
    expect((slot.getByRole("button", { name: "Refresh incidents" }) as HTMLButtonElement).disabled).toBe(false); // the new data ended the wait
  });

  test("a refresh that could not be sent frees the button at once", async () => {
    const send = vi.fn(async () => Promise.reject(new Error("bb is offline")));
    const { save, rpc } = await setup({});
    const { id } = await save({ title: "Help desk", program: `root = Dashboard([Section("Incidents", [RefreshButton("Refresh incidents", "incidents")])])`, sources: [{ name: "incidents", kind: "agent" }], data: { incidents: [] } });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc, sdk: { threads: { send } } });
    fireEvent.click(await slot.findByRole("button", { name: "Refresh incidents" }));
    expect(await slot.findByText("Not sent: bb is offline")).toBeTruthy();
    expect((slot.getByRole("button", { name: "Refresh incidents" }) as HTMLButtonElement).disabled).toBe(false);
  });

  test("useAskGuard: busy from the click until the send fails, the awaited data changes or the time runs out", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pending = () => new Promise<string | null>(() => {});
    const { result, rerender } = renderHook(({ done }) => useAskGuard(done), { initialProps: { done: "1" } });
    act(() => result.current.start(Promise.resolve(null))); // sent: wait
    await act(async () => {});
    expect(result.current.busy).toBe(true);
    act(() => void vi.advanceTimersByTime(ASK_GUARD_MS - 1));
    expect(result.current.busy).toBe(true);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current.busy).toBe(false);

    act(() => result.current.start(pending()));
    rerender({ done: "2" }); // new data
    expect(result.current.busy).toBe(false);

    act(() => result.current.start(Promise.resolve("Not sent: no thread")));
    await act(async () => {});
    expect(result.current.busy).toBe(false);
  });

  test("the refresh message says what each agent source holds and its shape, so the agent need not read the dashboard first", () => {
    expect(refreshMessage([{ name: "incidents", description: "Open incidents from the help desk tool", shape: "{rows: [{id: text}]}" }])).toBe(
      'Refresh the agent source "incidents" (Open incidents from the help desk tool; shape {rows: [{id: text}]}): get the data again with your tools, then call dashboard_save with this dashboard\'s id and data: {"incidents": <the new result>}. Keep that shape. Do not change the program.',
    );
    const two = refreshMessage([{ name: "a" }, { name: "b", shape: "[number]" }]);
    expect(two).toContain('sources "a", "b" (shape [number]):');
    expect(two).toContain("dashboard_get with this id shows it"); // only when a shape is not known
    expect(refreshMessage([{ name: "a", description: "x".repeat(400), shape: "[]" }])).toContain(`(${"x".repeat(300)}; shape [])`); // a description is 300 characters at most
  });

  test("shapeOf keeps the structure and drops the values", () => {
    expect(shapeOf({ rows: [{ id: "A-1", total: 4.5, open: true, owner: null }], "next page": "x" })).toBe('{rows: [{id: text, total: number, open: true/false, owner: null}], "next page": text}');
    expect(shapeOf([])).toBe("[]");
    expect(shapeOf([[[[[1]]]]])).toBe("[[[[[…]]]]]");
    expect(shapeOf(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`field${i}`, { nested: [{ deep: i }] }]))).length).toBeLessThanOrEqual(300);
  });

  test("updatedAgo words", () => {
    const t = Date.parse("2026-01-01T09:00:00Z");
    expect([0, 59_999, 60_000, 119_999, 3_600_000, 7_200_000, 86_400_000, 3 * 86_400_000].map((ms) => updatedAgo(t, t + ms))).toEqual([
      "Updated just now",
      "Updated just now",
      "Updated 1 minute ago",
      "Updated 1 minute ago",
      "Updated 1 hour ago",
      "Updated 2 hours ago",
      "Updated 1 day ago",
      "Updated 3 days ago",
    ]);
    expect(updatedAgo(t + 5_000, t)).toBe("Updated just now"); // a clock a little behind
  });
});

describe("the mode label", () => {
  test.each([
    ["no sources", [], PROGRAM, null],
    ["only self-refreshing sources", [...FILE, { name: "pr", kind: "pull_request" }], program(), "Refreshes itself · updated just now"],
    ["an agent source", [...FILE, { name: "incidents", kind: "agent" }], program(), "Refresh asks the agent · updated just now"],
  ])("with %s", async (_, sources, body, label) => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Shop", program: body, sources });
    const slot = renderSlot({ component: DashboardView }, { id: id!, threadId: "thread-1", visible: true }, { rpc });
    await slot.findByRole("heading", { name: "Shop" });
    await waitFor(() => expect(slot.container.querySelector("header")!.textContent).toBe(`Shop${label ?? ""}EditLatest: version 1`)); // the other controls are icons
  });
});
