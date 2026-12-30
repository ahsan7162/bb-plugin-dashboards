// @vitest-environment jsdom
// What shows a dashboard's numbers without waiting for its sources, in bb's frontend harness with the real plugin
// server: the last known values when it is opened, the card in a reply, the home page, the badge and the header's bell.
import { fireEvent, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { ALERTS_CHANGED } from "../shared";
import { FOLDER, startHost, type FakeFiles } from "../test/host";
import { DashboardsPage } from "./gallery";
import { useAlertBadge } from "./home";
import { DashboardView } from "./panel";

const app = await loadPluginApp(() => import("../app"));
const ORDERS = `${FOLDER}/data/orders.json`;
const orders = (open: number) => JSON.stringify({ open, before: 8 });
const PROGRAM = `root = Dashboard([main])
orders = Query("orders", {}, {open: 0, before: 0})
main = Section("Orders", [Kpis([Kpi("Open orders", orders.open, "number", orders.before, "down")]), Row([Card("Written in", [Markdown("Nothing here waits.")])])])`;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {}); // the library logs a failing query
});

async function setup(files: FakeFiles = { [ORDERS]: orders(4) }) {
  const host = await startHost(async () => (await import("../server")).default, files);
  host.harness.sdk.stub("plugins.callRpc", (async () => null) as never);
  const { id } = await host.save({ title: "Shop", program: PROGRAM, sources: [{ name: "orders", kind: "file", path: "data/orders.json" }] });
  const call = (method: string) => (input: unknown) => host.harness.behavior.callRpc(method, input);
  /** Holds source_run back until let go, for a source that takes its time. */
  const hold = { until: Promise.resolve() as Promise<void> };
  const rpc = {
    ...Object.fromEntries(host.harness.registrations.rpcMethods.map((m) => [m, call(m)])),
    source_run: async (input: unknown) => (await hold.until, call("source_run")(input)),
  } as never;
  const tick = () => host.harness.behavior.runSchedule("background-refresh");
  return { ...host, id: id!, rpc, hold, tick };
}
const message = { id: "msg-1", threadId: "thread-1", turnId: "turn-1", projectId: "project-1" };
const fence = (code: string) => ({ code, language: "bb-dashboard", status: "closed" as const, index: 0, message, Original: () => <pre>raw fence</pre> });

describe("opening a dashboard whose source takes its time", () => {
  test("shows the last known values, faded and dated, then the new ones", async () => {
    const { id, rpc, run, files, hold } = await setup();
    await run({ id, version: 1, source: "orders", args: {} });
    files[ORDERS] = orders(6);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3 * 3_600_000);
    let go = () => {};
    hold.until = new Promise((resolve) => (go = resolve));
    const slot = renderSlot({ component: DashboardView }, { id, threadId: "thread-1", visible: true }, { rpc });
    const kpi = await slot.findByRole("group", { name: "Open orders" }).catch(() => slot.findByLabelText("Open orders"));
    await waitFor(() => expect(kpi.textContent).toContain("4"));
    expect(kpi.closest("[data-old]")).not.toBeNull();
    expect(slot.getByText("Nothing here waits.").closest("[data-old]")).toBeNull();
    expect(slot.container.querySelector("header")!.textContent).toContain("updated 3 hours ago, reading again…");
    go();
    await waitFor(() => expect(slot.getByLabelText("Open orders").textContent).toContain("6"));
    expect(slot.container.querySelector("[data-old]")).toBeNull();
    expect(slot.container.querySelector("header")!.textContent).toContain("updated just now");
    expect(slot.inspection.rpcCalls.filter((c) => c.method === "source_run")).toHaveLength(1); // the answer it waited for is the one it shows
    vi.useRealTimers();
  });

  test("when the source then fails, the last values stay with the reason and their age", async () => {
    const { id, rpc, run, files, hold } = await setup();
    await run({ id, version: 1, source: "orders", args: {} });
    delete files[ORDERS];
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3_600_000);
    hold.until = new Promise((resolve) => setTimeout(resolve, 300));
    const slot = renderSlot({ component: DashboardView }, { id, threadId: "thread-1", visible: true }, { rpc });
    expect((await slot.findByText(/Source orders did not load/)).textContent).toContain("What shows is its last answer. Updated 1 hour ago.");
    expect(slot.getByLabelText("Open orders").textContent).toContain("4");
    expect(slot.container.querySelector("[data-old]")).not.toBeNull();
    vi.useRealTimers();
  });

  test("with no last answer it waits as before", async () => {
    const { id, rpc, hold } = await setup();
    hold.until = new Promise((resolve) => setTimeout(resolve, 300));
    const slot = renderSlot({ component: DashboardView }, { id, threadId: "thread-1", visible: true }, { rpc });
    await waitFor(() => expect(slot.inspection.rpcCalls.some((c) => c.method === "source_last")).toBe(true));
    expect(slot.getByLabelText("Open orders").textContent).not.toMatch(/\d/);
    await waitFor(() => expect(slot.getByLabelText("Open orders").textContent).toContain("4"));
  });
});

describe("outside the dashboard", () => {
  test("the card in a reply shows its numbers, and new ones when they come", async () => {
    const { id, rpc, files, harness, tick } = await setup();
    const slot = renderSlot(app.codeFenceRenderers[0]!, fence(id), { rpc });
    await slot.findByText("Open orders");
    await waitFor(() => expect(harness.realtimeSignals.at(-1)?.channel).toBe("dashboard-data"));
    const ping = async () => slot.behavior.emitRealtime(harness.realtimeSignals.at(-1)!.channel, harness.realtimeSignals.at(-1)!.payload);
    await ping();
    expect(await slot.findByText("4")).toBeTruthy();
    expect(slot.getByText("−50.0%").className).toContain("success");
    expect(slot.getByText(/^As of /)).toBeTruthy();
    files[ORDERS] = orders(12);
    await harness.behavior.callRpc("background_set", { id, minutes: 5 });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 60_000);
    await tick();
    vi.useRealTimers();
    await ping();
    expect(await slot.findByText("12")).toBeTruthy();
  });

  test("the home page shows dashboards with their numbers and opens them; with none, where to start", async () => {
    const { id, rpc, harness } = await setup();
    const home = app.homepageSections[0]!;
    const slot = renderSlot(home, { projectId: null }, { rpc });
    fireEvent.click(await slot.findByRole("button", { name: /^Shop/ }));
    expect(slot.inspection.navigateCalls.at(-1)).toEqual({ method: "toPluginPanel", path: "dashboards", options: { subPath: id } });
    await harness.behavior.callRpc("delete", { id });
    await slot.behavior.emitRealtime(harness.realtimeSignals.at(-1)!.channel, harness.realtimeSignals.at(-1)!.payload);
    fireEvent.click(await slot.findByRole("button", { name: "start from an idea" }));
    expect(slot.inspection.navigateCalls.at(-1)).toMatchObject({ method: "toPluginPanel", path: "dashboards" });
  });

  test("a passed limit shows as a badge and on the Dashboards page", async () => {
    const { id, rpc, files, tick, harness } = await setup();
    await harness.behavior.callRpc("alert_add", { id, label: "Open orders", side: "above", bound: 10 });
    const Badge = () => <output>{JSON.stringify(useAlertBadge())}</output>;
    const badge = renderSlot({ component: Badge }, {}, { rpc });
    await waitFor(() => expect(badge.inspection.rpcCalls).toHaveLength(1));
    expect(badge.getByRole("status").textContent).toBe("null");
    files[ORDERS] = orders(12);
    await tick();
    await badge.behavior.emitRealtime(ALERTS_CHANGED, null);
    await waitFor(() => expect(JSON.parse(badge.getByRole("status").textContent!)).toEqual({ count: 1, tone: "warning", label: "1 number is past its limit" }));
    const page = renderSlot({ component: DashboardsPage }, { subPath: "" }, { rpc, sdk: { threads: { list: async () => [] as never } } });
    expect(await page.findByText("Past its limit: Open orders is above 10")).toBeTruthy();
  });
});

describe("the bell in the header", () => {
  test("sets the timer and a limit, shows it, and removes it", async () => {
    const { id, rpc } = await setup();
    const slot = renderSlot({ component: DashboardView }, { id, threadId: "thread-1", visible: true }, { rpc });
    const bell = await slot.findByRole("button", { name: "While it is closed" });
    await waitFor(() => expect(slot.getByLabelText("Open orders").textContent).toContain("4"));
    fireEvent.click(bell);
    const pop = within(await slot.findByRole("dialog", { name: "While this dashboard is closed" }));
    const every = (await pop.findByLabelText("Refresh while closed")) as HTMLSelectElement;
    fireEvent.change(every, { target: { value: "15" } });
    await waitFor(() => expect(every.value).toBe("15"));
    await waitFor(() => expect(pop.getByRole("option", { name: "Open orders (now 4)" })).toBeTruthy());
    const add = pop.getByRole("button", { name: "Add" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(pop.getByLabelText("Limit"), { target: { value: "2" } });
    fireEvent.click(add);
    expect(await pop.findByText(/Open orders above 2/)).toBeTruthy();
    expect((pop.getByLabelText("Limit") as HTMLInputElement).value).toBe("");
    expect(every.value).toBe("15"); // a limit keeps the timer the user chose
    fireEvent.change(every, { target: { value: "" } });
    expect(await pop.findByText("Limits are only checked while the refresh above is on.")).toBeTruthy();
    fireEvent.click(pop.getByRole("button", { name: "Remove the limit on Open orders" }));
    await waitFor(() => expect(pop.queryByText(/Open orders above 2/)).toBeNull());
    fireEvent.keyDown(every, { key: "Escape" });
    expect(slot.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(bell);
  });
});
