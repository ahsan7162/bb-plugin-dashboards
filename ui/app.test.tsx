// @vitest-environment jsdom
// The card, the panel and the Dashboards page in bb's frontend harness, with their RPC answered by the
// real plugin server running in bb's fake host, and dashboards rendered through the same library and
// Renderer that ship.
import { createRequire } from "node:module";
import { fireEvent, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { EXAMPLES } from "../server/generated";
import { PROGRAM, startHost } from "../test/host";
import { DashboardsPage } from "./gallery";
import { DashboardTab } from "./panel";

const app = await loadPluginApp(() => import("../app"));
const card = app.codeFenceRenderers[0]!;
const tab = { component: DashboardTab }; // app.tabs[0]'s registration union is wider than renderSlot takes
const page = app.navPanels[0]!;

beforeEach(() => localStorage.clear());

async function setup() {
  const host = await startHost(async () => (await import("../server")).default);
  const rpc = {
    read: (input: unknown) => host.harness.behavior.callRpc("read", input),
    card: (input: unknown) => host.harness.behavior.callRpc("card", input),
    list: (input: unknown) => host.harness.behavior.callRpc("list", input),
    ...Object.fromEntries(["delete", "undelete", "delete_forever", "rename", "favourite", "duplicate"].map((m) => [m, (input: unknown) => host.harness.behavior.callRpc(m, input)])),
    restore: (input: unknown) => host.harness.behavior.callRpc("restore", input),
  } as never;
  const lastPing = () => host.harness.realtimeSignals.at(-1)!;
  return { ...host, rpc, lastPing };
}

const message = { id: "msg-1", threadId: "thread-1", turnId: "turn-1", projectId: "project-1" };
const fence = (code: string, status: "streaming" | "closed" = "closed") => ({ code, language: "bb-dashboard", status, index: 0, message, Original: () => <pre>raw fence</pre> });
const tabProps = (dashboardId: string) => ({ threadId: "thread-1", environment: null, params: { dashboardId } });
const chosenVersion = (slot: ReturnType<typeof renderSlot>) => (slot.getByLabelText("Version") as HTMLSelectElement).selectedOptions[0]!.textContent;
const card2 = (title: string) => `main = Section("Orders", [Row([Card("${title}", [KeyValues([KeyValue("Orders", 7, "number")])])])])`;

describe("registrations", () => {
  test("a fence renderer for bb-dashboard, a thread action tab and the Dashboards page", () => {
    expect(card.languages).toEqual(["bb-dashboard"]);
    expect(app.tabs).toHaveLength(1);
    expect(app.tabs[0]).toMatchObject({ id: "dashboard", context: { kind: "thread" }, availability: "action" });
    expect(app.navPanels).toEqual([expect.objectContaining({ id: "dashboards", title: "Dashboards", path: "dashboards" })]);
  });

  test("the tab and the page load what draws a dashboard when they are first shown", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot({ component: app.tabs[0]!.component as typeof DashboardTab }, tabProps(id!), { rpc });
    expect(await slot.findByText("Today")).toBeTruthy();
    const list = renderSlot(page, { subPath: "" }, { rpc, sdk: { threads: { list: async () => [] as never } } });
    expect(await list.findByRole("button", { name: "Corner shop sales" })).toBeTruthy();
  });
});

describe("card", () => {
  test("shows the dashboard's title and opens the side-panel tab with its id", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(card, fence(`${id}\n`), { rpc, experimental_panel: { openTab: () => true } });
    expect(await slot.findByText("Corner shop sales")).toBeTruthy();
    expect(slot.inspection.rpcCalls).toEqual([{ method: "card", input: { id } }]); // not the whole dashboard
    fireEvent.click(slot.getByRole("button", { name: "Open in side panel" }));
    expect(slot.inspection.experimental_panelCalls).toEqual([
      { method: "openTab", options: { tab: { id: "dashboard", context: { kind: "thread" }, availability: "action" }, params: { dashboardId: id }, title: "Corner shop sales" } },
    ]);
    expect(slot.queryByRole("status")).toBeNull();
  });

  test("when bb declines to open the panel, it says so and points to the Dashboards page", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(card, fence(id!), { rpc }); // no experimental_panel: every call declines
    await slot.findByText("Corner shop sales");
    fireEvent.click(slot.getByRole("button"));
    expect((await slot.findByRole("status")).textContent).toBe("The side panel is not available here. Open it from the Dashboards page.");
    fireEvent.click(slot.getByRole("button", { name: "Dashboards page" }));
    expect(slot.inspection.navigateCalls.at(-1)).toEqual({ method: "toPluginPanel", path: "dashboards", options: { subPath: id } });
  });

  test.each([
    ["still streaming", fence("0123456789ab", "streaming")],
    ["not a dashboard id", fence('<img src=x onerror="alert(1)">')],
  ])("stays bb's code block while %s", async (_, props) => {
    const { rpc } = await setup();
    const slot = renderSlot(card, props, { rpc });
    expect((await slot.findByText("raw fence")).tagName).toBe("PRE");
    expect(slot.queryByRole("button")).toBeNull();
    expect(slot.inspection.rpcCalls).toEqual([]);
  });

  test("an id with no dashboard says so", async () => {
    const { rpc } = await setup();
    const slot = renderSlot(card, fence("0123456789ab"), { rpc });
    expect(await slot.findByText("No dashboard with the id 0123456789ab.")).toBeTruthy();
  });
});

describe("panel", () => {
  test("renders the saved dashboard and redraws on its own ping", async () => {
    const { save, rpc, lastPing } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    expect(await slot.findByText("Today")).toBeTruthy(); // a Card title from the program
    expect(slot.getByText("Corner shop sales")).toBeTruthy();
    expect(chosenVersion(slot)).toBe("Latest: version 1");

    await save({ id, patch: `main = Section("Orders", [Row([Card("This week", [KeyValues([KeyValue("Orders", 310, "number")])])])])` });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("This week")).toBeTruthy();
    expect(chosenVersion(slot)).toBe("Latest: version 2");
    expect(slot.queryByText("Today")).toBeNull();
  });

  test("ignores another dashboard's ping", async () => {
    const { save, rpc, lastPing } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ title: "Other", program: PROGRAM });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    const calls = slot.inspection.rpcCalls.length;
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload); // the second dashboard's ping
    expect(slot.inspection.rpcCalls).toHaveLength(calls);
  });

  test("reloads when the realtime connection comes back (missed pings are not replayed)", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    await slot.behavior.setRealtimeConnectionState("reconnecting");
    await save({ id, patch: `main = Section("Orders", [Row([Card("Saved while offline", [KeyValues([KeyValue("Orders", 7, "number")])])])])` });
    expect(slot.queryByText("Saved while offline")).toBeNull();
    await slot.behavior.setRealtimeConnectionState("connected");
    expect(await slot.findByText("Saved while offline")).toBeTruthy();
  });

  test("an unknown id gets a clear message", async () => {
    const { rpc } = await setup();
    const slot = renderSlot(tab, tabProps("0123456789ab"), { rpc });
    expect((await slot.findByRole("alert")).textContent).toContain("There is no dashboard with the id 0123456789ab.");
  });

  test.each([
    [1, ["Channels", "Web shop", "Revenue"]],
    [2, ["Revenue by channel", "Average order"]],
    [3, ["Where tickets come from", "Priya", "Slowest queues"]],
    [5, ["Revenue by week", "Market stall", "Orders by channel"]],
    [7, ["Crash-free sessions", "Beta ratings", "Commits per day", "What testers mention"]],
    [8, ["Revenue this month", "Locker storage used", "Calls today"]],
    [9, ["Sources", "Team handoffs", "Service map"]],
    [10, ["Traffic mix", "Store ranking by sales", "Share price"]],
    [11, ["Spring sales push", "Leaders", "April 2027", "What customers say"]],
    [12, ["Harbor app", "Active users", "Crash-free", "Releases"]],
    [14, ["Release 2.4", "Offline search", "Roadmap", "Build log"]],
  ])("renders guide example %i (static data: the shop, the stock examples, the core guide's, the extras') through the shipped library", async (n, texts) => {
    const { save, rpc } = await setup();
    const { id, error } = await save({ title: `Example ${n}`, program: EXAMPLES[n - 1] });
    expect(error).toBe(false);
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    for (const text of texts) await waitFor(() => expect(slot.getAllByText(text).length).toBeGreaterThan(0));
  });

  test("the library under test uses the katex stand-in that ships (stubs/katex)", () => {
    const fromComponents = createRequire(createRequire(import.meta.url).resolve("@openuidev/react-components"));
    expect(fromComponents.resolve("katex").replaceAll("\\", "/")).toMatch(/\/stubs\/katex\/index\.cjs$/);
  });
});

/** The view's font and the --openui-dashboard-* variables ThemeProvider put on its wrapper, around the whole view. */
const looks = (slot: ReturnType<typeof renderSlot>) => {
  const wrapper = slot.container.querySelector<HTMLElement>("[data-dashboard-mode]")!;
  const token = (name: string) => wrapper.style.getPropertyValue(`--openui-dashboard-${name}`);
  return { font: wrapper.querySelector<HTMLElement>(":scope > [style*='font-family']")!.style.fontFamily, token }; // the view, inside the tokens' wrapper
};

describe("theme", () => {

  test("without a theme: bb's variables, the chart palette's first four on bb's hues, bb's font", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    const { font, token } = looks(slot);
    expect(font).toBe("var(--font-sans)");
    expect([token("page"), token("accent"), token("series-1"), token("series-2"), token("series-3"), token("series-4")]).toEqual([
      "var(--background)",
      "var(--primary)",
      "var(--primary)",
      "var(--timeline-accent)",
      "var(--pr-merged)",
      "var(--attention)",
    ]);
    expect(token("series-5")).toBe("#3894ff"); // the library's own
  });

  test("a stored theme overrides bb's mapping and sets the font, in light and in dark mode", async () => {
    const { save, rpc } = await setup();
    const theme = { light: { page: "#fdf6e3", accent: "#1f6f43", series1: "#2a9d8f" }, font: "serif" };
    const { id } = await save({ title: "Green shop", program: PROGRAM, theme });
    const light = renderSlot(tab, tabProps(id!), { rpc });
    await light.findByText("Today");
    expect(looks(light).font).toBe("ui-serif, serif");
    expect(["page", "accent", "series-1", "ink"].map(looks(light).token)).toEqual(["#fdf6e3", "#1f6f43", "#2a9d8f", "var(--foreground)"]);
    light.lifecycle.unmount();

    const dark = renderSlot(tab, tabProps(id!), { rpc, codeTheme: { mode: "dark" } });
    await dark.findByText("Today");
    expect(dark.container.querySelector<HTMLElement>("[data-dashboard-mode]")!.dataset.dashboardMode).toBe("dark");
    expect(looks(dark).token("accent")).toBe("#1f6f43"); // no dark overrides: light's apply to both
    dark.lifecycle.unmount();

    await save({ id, patch: card2("Today"), theme: { ...theme, dark: { accent: "#0b3d2e" }, font: "mono" } });
    const darkOwn = renderSlot(tab, tabProps(id!), { rpc, codeTheme: { mode: "dark" } });
    await darkOwn.findByText("Today");
    expect(looks(darkOwn).token("accent")).toBe("#0b3d2e");
    expect(looks(darkOwn).token("page")).toBe("var(--background)");
    expect(looks(darkOwn).font).toBe("ui-monospace, monospace");
  });
});

describe("a look of its own", () => {
  test("a fixed mode beats bb's and fills the view with its page; density sets the spacing; display marks titles and numbers", async () => {
    const { save, rpc } = await setup();
    const theme = { mode: "dark", density: "compact", display: { font: "archivo", weight: 900, width: "extra-wide", case: "upper" } };
    const { id } = await save({ title: "Night shop", program: PROGRAM, theme });
    const slot = renderSlot(tab, tabProps(id!), { rpc }); // bb in light mode
    await slot.findByText("Today");
    const provider = slot.container.querySelector<HTMLElement>("[data-dashboard-mode]")!;
    expect(provider.dataset.dashboardMode).toBe("dark");
    const view = provider.firstElementChild as HTMLElement;
    expect(view.classList.contains("bbd-own")).toBe(true);
    expect(view.querySelector("header")).not.toBeNull(); // the header sits in the dashboard's own page
    expect([looks(slot).token("space-sm"), looks(slot).token("space-2xl")]).toEqual(["8px", "24px"]);
    expect(["data-bbd-df", "data-bbd-dw", "data-bbd-ds", "data-bbd-dc", "data-bbd-dt"].map((a) => view.hasAttribute(a))).toEqual([true, true, true, true, false]);
    expect([view.style.getPropertyValue("--bbd-df"), view.style.getPropertyValue("--bbd-dw"), view.style.getPropertyValue("--bbd-ds")]).toEqual(['"bbd Archivo", system-ui, sans-serif', "900", "125%"]);
  });

  test("its own CSS goes into the page scoped to the content, which is contained; the header is outside it", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Styled", program: PROGRAM, theme: { css: ".bbd-root { letter-spacing: 0.01em }" } });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    const style = document.head.querySelector<HTMLStyleElement>(`style[data-bbd-css-for="${id}"]`)!;
    expect(style.textContent).toContain(`@scope ([data-bbd-css="${id}"]){.bbd-root { letter-spacing: 0.01em; }}`);
    const scope = slot.container.querySelector<HTMLElement>(`[data-bbd-css="${id}"]`)!;
    expect([scope.style.contain, scope.style.isolation]).toEqual(["paint", "isolate"]);
    expect(scope.contains(slot.container.querySelector("header"))).toBe(false);
    slot.lifecycle.unmount();
    expect(document.head.querySelector(`style[data-bbd-css-for="${id}"]`)).toBeNull(); // gone with its view
  });

  test("without a look of its own the view stays on bb's page", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Plain", program: PROGRAM, theme: { light: { accent: "#1f6f43" } } });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    expect(slot.container.querySelector("[data-dashboard-mode] > .bbd-own")).toBeNull();
  });
});

describe("theme presets and card looks", () => {
  test("a preset gives tokens, font and every card's look; the theme's own tokens and look go over it", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Paper", program: PROGRAM, theme: { preset: "editorial" } });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    expect(looks(slot).font).toBe("ui-serif, serif");
    expect(["page", "accent", "radius"].map(looks(slot).token)).toEqual(["#f6f1e7", "#b4432a", "3px"]);
    expect(slot.container.querySelector("[data-bbd-look]")!.getAttribute("data-bbd-look")).toBe("edge");
    slot.lifecycle.unmount();

    await save({ id, theme: { preset: "editorial", look: "glow", light: { accent: "#1f6f43" }, font: "mono" } });
    const own = renderSlot(tab, tabProps(id!), { rpc });
    await own.findByText("Today");
    expect(looks(own).token("accent")).toBe("#1f6f43");
    expect(looks(own).token("page")).toBe("#f6f1e7"); // still the preset's
    expect(looks(own).font).toBe("ui-monospace, monospace");
    expect(own.container.querySelector("[data-bbd-look]")!.getAttribute("data-bbd-look")).toBe("glow");
  });

  test("a dark-only preset (control-room) applies its colours in light mode too", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Ops", program: PROGRAM, theme: { preset: "control-room" } });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    expect(["page", "accent"].map(looks(slot).token)).toEqual(["#060a12", "#22d3ee"]);
  });
});

describe("versions", () => {
  const select = (slot: ReturnType<typeof renderSlot>, value: string) => fireEvent.change(slot.getByLabelText("Version"), { target: { value } });

  test("an old version is a read-only view, with a way back to the latest", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ id, patch: card2("Version two") });
    await save({ id, patch: card2("Version three") });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Version three");
    expect(Array.from((slot.getByLabelText("Version") as HTMLSelectElement).options, (o) => o.textContent)).toEqual([
      "Latest: version 3",
      expect.stringMatching(/^Version 2, /),
      expect.stringMatching(/^Version 1, /),
    ]);

    select(slot, "1");
    expect(await slot.findByText("Today")).toBeTruthy();
    expect(slot.queryByText("Version three")).toBeNull();
    expect(slot.getByText("Version 1 of 3, read-only.")).toBeTruthy();
    expect(slot.inspection.rpcCalls.at(-1)).toEqual({ method: "read", input: { id, version: 1 } });

    fireEvent.click(slot.getByRole("button", { name: "Back to latest" }));
    expect(await slot.findByText("Version three")).toBeTruthy();
    expect(slot.queryByText(/read-only/)).toBeNull();
    expect(chosenVersion(slot)).toBe("Latest: version 3");
  });

  test("a ping moves a view on the latest forward, and only adds a notice to a view on an old version", async () => {
    const { save, rpc, lastPing } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ id, patch: card2("Version two") });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Version two");

    await save({ id, patch: card2("Version three") });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("Version three")).toBeTruthy();

    select(slot, "1");
    await slot.findByText("Today");
    await save({ id, patch: card2("Version four") });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("Version 1 of 4, read-only. Version 4 was saved while you were viewing this one.")).toBeTruthy();
    expect(slot.getByText("Today")).toBeTruthy();
    expect(slot.queryByText("Version four")).toBeNull();
    fireEvent.click(slot.getByRole("button", { name: "Back to latest" }));
    expect(await slot.findByText("Version four")).toBeTruthy();
  });

  test("What changed shows the statements, theme and sources a version changed from the one before it", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ id, patch: card2("Version two"), theme: { light: { accent: "#1f6f43" } }, sources: [{ name: "incidents", kind: "agent" }] });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Version two");
    fireEvent.click(slot.getByRole("button", { name: "What changed" }));
    const changes = await slot.findByRole("region", { name: "What version 2 changed" });
    expect(await within(changes).findByText("Version 2 against version 1")).toBeTruthy();
    expect(changes.textContent).toMatch(/Added: card "Version two" in "Orders"/); // in words first; the lines are under a fold
    expect(changes.textContent).toMatch(/Taken out: card "Today" in "Orders"/);
    const lines = within(changes).getByLabelText("Changed statements").textContent!;
    expect(lines).toContain(`- main = Section("Orders", [Row([Card("Today"`);
    expect(lines).toContain(`+ ${card2("Version two")}`);
    expect(lines).not.toContain("root = Dashboard"); // unchanged lines are left out
    expect(changes.textContent).toContain("The theme changed.");
    expect(changes.textContent).toContain("New sources: incidents");

    select(slot, "1"); // the oldest kept version has nothing before it
    await slot.findByText("Version 1 of 2, read-only.");
    expect((slot.getByRole("button", { name: "What changed" }) as HTMLButtonElement).disabled).toBe(true);
    expect(slot.queryByRole("region", { name: /What version/ })).toBeNull();
  });

  test("Export saves the shown version as a static web page through bb's download", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Today");
    fireEvent.click(slot.getByRole("button", { name: "Export" }));
    expect(await slot.findByText(/^Saved a static copy of this version as a web page\./)).toBeTruthy();
  });

  test("a card shows the numbers behind it, saves them as CSV, and Escape closes them", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: `root = Dashboard([main])\nmain = Section("Orders", [Row([Card("By channel", [Bars(["Web", "Shop"], [Series("Orders", [31, 12])])], "half"), Card("Today", [Stat(7, "number")], "half")])])` });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    fireEvent.click(await slot.findByRole("button", { name: "Show the numbers of By channel" }));
    const numbers = slot.getByRole("region", { name: "Numbers of By channel" });
    expect(Array.from(numbers.querySelectorAll("tr"), (row) => row.textContent)).toEqual(["LabelOrders", "Web31", "Shop12"]);
    fireEvent.keyDown(numbers, { key: "Escape" });
    expect(slot.queryByRole("region", { name: "Numbers of By channel" })).toBeNull();
    fireEvent.click(slot.getByRole("button", { name: "Save the numbers of By channel as CSV" }));
    expect(await slot.findByText("Saved")).toBeTruthy();
    expect(slot.queryByRole("button", { name: "Show the numbers of Today" })).toBeNull(); // one number: nothing to list
    expect(slot.getByRole("button", { name: "Copy Today as a picture" })).toBeTruthy();
  });

  test("Restore this version saves the old one as the latest, and the view follows it", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ id, patch: card2("Version two") });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Version two");
    select(slot, "1");
    await slot.findByText("Version 1 of 2, read-only.");

    const button = slot.getByRole("button", { name: "Restore this version" });
    button.focus(); // a plain button: reached with Tab, pressed with Enter or Space
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(await slot.findByText("Version 1 restored as version 3.")).toBeTruthy();
    await waitFor(() => expect(chosenVersion(slot)).toBe("Latest: version 3"));
    expect(await slot.findByText("Today")).toBeTruthy();
    expect(slot.queryByText(/read-only/)).toBeNull();
    expect(slot.inspection.rpcCalls).toContainEqual({ method: "restore", input: { id, version: 1 } });
  });

  test("a view on a version a later save deleted (only the newest are kept) moves to the latest and says why", async () => {
    const { save, rpc, lastPing, db } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ id, patch: card2("Version two") });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Version two");
    select(slot, "1");
    await slot.findByText("Version 1 of 2, read-only.");
    db().prepare("DELETE FROM versions WHERE dashboard_id = ? AND number = 1").run(id); // as a save past the newest 100 does
    await save({ id, patch: card2("Version three") });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("Version 1 is no longer kept, so the latest version is shown.")).toBeTruthy();
    expect(await slot.findByText("Version three")).toBeTruthy();
    expect(chosenVersion(slot)).toBe("Latest: version 3");
  });
});

describe("remembered $variable values", () => {
  const FILTERED = `root = Dashboard([filters, main])
$range = "7d"
filters = FilterBar([PeriodPicker($range, [{value: "7d", label: "7D"}, {value: "30d", label: "30D"}])])
main = Section("Orders", [Row([Card("Orders in " + $range, [KeyValues([KeyValue("Orders", 42, "number")])])])])`;
  const key = (id: string) => `test-plugin:remembered:${id}`;

  test("survive a new version and reopening, kept in this browser", async () => {
    const { save, rpc, lastPing } = await setup();
    const { id } = await save({ title: "Orders", program: FILTERED });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    expect(await slot.findByText("Orders in 7d")).toBeTruthy();
    fireEvent.click(slot.getAllByRole("radio", { name: "30D" })[0]!);
    expect(await slot.findByText("Orders in 30d")).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(key(id!))!)).toEqual({ $range: "30d" });

    // The new version declares another $variable too: the Renderer then re-applies its initial state.
    await save({ id, patch: `main = Section("Orders", [Row([Card("Orders over " + $range, [KeyValues([KeyValue($label, 42, "number")])])])])\n$label = "Orders placed"` });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("Orders placed")).toBeTruthy();
    expect(slot.getByText("Orders over 30d")).toBeTruthy();
    slot.lifecycle.unmount();

    const reopened = renderSlot(tab, tabProps(id!), { rpc });
    expect(await reopened.findByText("Orders over 30d")).toBeTruthy();
    fireEvent.click(reopened.getAllByRole("radio", { name: "7D" })[0]!);
    await reopened.findByText("Orders over 7d");
    expect(JSON.parse(localStorage.getItem(key(id!))!)).toEqual({}); // back on the default: nothing to remember
  });

  test("a value a new version no longer fits gives way to the new default", async () => {
    const { save, rpc, lastPing } = await setup();
    const { id } = await save({ title: "Orders", program: FILTERED });
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    await slot.findByText("Orders in 7d");
    fireEvent.click(slot.getAllByRole("radio", { name: "30D" })[0]!);
    await slot.findByText("Orders in 30d");

    await save({ id, program: `root = Dashboard([main])\n$range = 14\nmain = Section("Orders", [Row([Card("Last " + $range + " days", [KeyValues([KeyValue("Orders", 42, "number")])])])])` });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("Last 14 days")).toBeTruthy();
  });

  test.each([
    ["not JSON", "{oops"],
    ["not an object", "[1, 2]"],
    ["wrong types", JSON.stringify({ $range: 42, $unknown: "x" })],
    ["null", "null"],
  ])("junk in storage (%s) does not break rendering", async (_, junk) => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Orders", program: FILTERED });
    localStorage.setItem(key(id!), junk);
    const slot = renderSlot(tab, tabProps(id!), { rpc });
    expect(await slot.findByText("Orders in 7d")).toBeTruthy();
  });
});

describe("Dashboards page", () => {
  const threads = (...found: { id: string; title: string }[]) => ({ threads: { list: async () => found as never } });

  test("every dashboard has a tile with its last change, version count and origin thread", async () => {
    const { save, rpc } = await setup();
    const { id: first } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ id: first, patch: card2("This week") });
    await new Promise((resolve) => setTimeout(resolve, 5)); // last changed first: give the second a later time
    await save({ title: "Support queue", program: PROGRAM });
    const slot = renderSlot(page, { subPath: "" }, { rpc, sdk: threads({ id: "thread-1", title: "Shop numbers" }) });
    const rows = within(await slot.findByRole("list", { name: "Your dashboards" })).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector(".bbd-tile-open")!.textContent)).toEqual(["Support queue", "Corner shop sales"]);
    expect(rows[1]!.textContent).toBe("Corner shop salesjust now·Shop numbers");
    expect(within(rows[1]!).getByText("just now").title).toMatch(/^Changed .+, 2 versions kept$/);
    expect(within(rows[0]!).getByText("just now").title).toContain("1 version kept");
    expect(slot.inspection.sdkCalls).toEqual([{ method: "threads.list", args: [{ threadIds: ["thread-1"], includeHidden: true }] }]);

    fireEvent.click(within(rows[1]!).getByRole("button", { name: "Shop numbers" }));
    fireEvent.click(within(rows[1]!).getByRole("button", { name: "Corner shop sales" }));
    expect(slot.inspection.navigateCalls).toEqual([
      { method: "toThread", threadId: "thread-1" },
      { method: "toPluginPanel", path: "dashboards", options: { subPath: first } },
    ]);
  });

  test("past 200 origin threads, their titles are asked for in pages of 200, and every row keeps its link", async () => {
    const { rpc } = await setup();
    const dashboards = Array.from({ length: 201 }, (_, i) => ({ id: i.toString(16).padStart(12, "0"), title: `Board ${i}`, version: 1, versions: 1, createdAt: 1, updatedAt: 1_000_000 - i, threadId: `thread-${i}`, favourite: false }));
    const list = async ({ threadIds }: { threadIds: string[] }) => threadIds.map((id) => ({ id, title: `Thread of ${id}` }));
    const slot = renderSlot(page, { subPath: "" }, { rpc: { ...(rpc as object), list: async () => ({ dashboards, trashed: [] }) } as never, sdk: { threads: { list: list as never } } });
    const rows = within(await slot.findByRole("list", { name: "Your dashboards" })).getAllByRole("listitem");
    expect(rows).toHaveLength(201);
    expect(slot.inspection.sdkCalls.map((c) => (c.args[0] as { threadIds: string[] }).threadIds.length)).toEqual([200, 1]);
    expect(within(rows[200]!).getByRole("button", { name: "Thread of thread-200" })).toBeTruthy();
  });

  test("an origin thread that no longer exists has no link", async () => {
    const { save, rpc } = await setup();
    await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(page, { subPath: "" }, { rpc, sdk: threads() });
    expect((await slot.findByRole("list", { name: "Your dashboards" })).textContent).toBe("Corner shop salesjust now");
  });

  test("a selected dashboard shows in the side panel's own view, with a way back", async () => {
    const { save, rpc } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    const slot = renderSlot(page, { subPath: id! }, { rpc, sdk: threads() });
    expect(await slot.findByText("Today")).toBeTruthy();
    expect(chosenVersion(slot)).toBe("Latest: version 1");
    fireEvent.click(slot.getByRole("button", { name: "All dashboards" }));
    expect(slot.inspection.navigateCalls).toEqual([{ method: "toPluginPanel", path: "dashboards", options: { subPath: "" } }]);
  });

  test("delete can be undone; removing it for good asks first and forgets what this browser kept", async () => {
    const { save, rpc, db } = await setup();
    const { id } = await save({ title: "Corner shop sales", program: PROGRAM });
    await save({ id, patch: card2("This week") });
    await save({ title: "Support queue", program: PROGRAM });
    localStorage.setItem(`test-plugin:remembered:${id}`, JSON.stringify({ $range: "30d" }));
    const slot = renderSlot(page, { subPath: "" }, { rpc, sdk: threads() });
    fireEvent.click(await slot.findByRole("button", { name: "Delete Corner shop sales" }));
    expect((await slot.findByRole("status")).textContent).toContain('Deleted "Corner shop sales". It can be restored for 30 days.');
    expect(slot.queryByRole("button", { name: "Corner shop sales" })).toBeNull();
    const card = renderSlot(app.codeFenceRenderers[0]!, fence(id!), { rpc });
    expect(await card.findByText(/This dashboard was deleted/)).toBeTruthy();

    fireEvent.click(slot.getByRole("button", { name: "Undo" }));
    expect(await slot.findByRole("button", { name: "Corner shop sales" })).toBeTruthy();
    expect(slot.queryByRole("status")).toBeNull();
    expect(localStorage.getItem(`test-plugin:remembered:${id}`)).not.toBeNull(); // as it was left

    fireEvent.click(slot.getByRole("button", { name: "Delete Corner shop sales" }));
    fireEvent.click(await slot.findByRole("button", { name: "Deleted (1)" }));
    expect(slot.inspection.navigateCalls.at(-1)).toEqual({ method: "toPluginPanel", path: "dashboards", options: { subPath: "deleted" } });
    const bin = renderSlot(page, { subPath: "deleted" }, { rpc, sdk: threads() });
    fireEvent.click(await bin.findByRole("button", { name: "Remove Corner shop sales for good" }));
    const confirm = bin.getByRole("group", { name: "Confirm removing Corner shop sales" });
    expect(confirm.textContent).toContain("This cannot be undone.");
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(bin.inspection.rpcCalls.map((c) => c.method)).not.toContain("delete_forever");
    fireEvent.click(bin.getByRole("button", { name: "Remove Corner shop sales for good" }));
    fireEvent.click(within(bin.getByRole("group", { name: /^Confirm removing/ })).getByRole("button", { name: "Remove for good" }));
    expect(await bin.findByText(/Nothing here/)).toBeTruthy();
    expect(db().prepare("SELECT COUNT(*) AS n FROM versions WHERE dashboard_id = ?").get(id)).toEqual({ n: 0 });
    await waitFor(() => expect(localStorage.getItem(`test-plugin:remembered:${id}`)).toBeNull());
  });

  test("search, sort, keep on top, rename and duplicate", async () => {
    const { save, rpc } = await setup();
    for (const title of ["Zebra crossings", "Corner shop sales", "Support queue"]) {
      await save({ title, program: PROGRAM });
      await new Promise((resolve) => setTimeout(resolve, 3));
    }
    const slot = renderSlot(page, { subPath: "" }, { rpc, sdk: threads({ id: "thread-1", title: "Shop numbers" }) });
    const names = () => slot.getAllByRole("listitem").flatMap((row) => row.querySelector(".bbd-tile-open")?.textContent ?? []);
    await slot.findByText("Zebra crossings");
    expect(names()).toEqual(["Support queue", "Corner shop sales", "Zebra crossings"]);

    fireEvent.change(slot.getByLabelText("Sort by"), { target: { value: "name" } });
    expect(names()).toEqual(["Corner shop sales", "Support queue", "Zebra crossings"]);
    fireEvent.click(slot.getByRole("button", { name: "Keep Zebra crossings on top" }));
    await waitFor(() => expect(names()[0]).toBe("Zebra crossings"));

    fireEvent.change(slot.getByLabelText("Search dashboards"), { target: { value: "SHOP S" } });
    expect(names()).toEqual(["Corner shop sales"]);
    fireEvent.change(slot.getByLabelText("Search dashboards"), { target: { value: "shop num" } }); // its thread's title
    expect(names()).toHaveLength(3);
    fireEvent.change(slot.getByLabelText("Search dashboards"), { target: { value: "nothing" } });
    expect(slot.getByRole("status").textContent).toBe('No dashboard matches "nothing".');
    fireEvent.change(slot.getByLabelText("Search dashboards"), { target: { value: "" } });

    fireEvent.click(slot.getByRole("button", { name: "Rename Support queue" }));
    const name = slot.getByLabelText("New name for Support queue");
    fireEvent.change(name, { target: { value: "  Help desk " } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(await slot.findByText("Help desk")).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: "Rename Help desk" }));
    fireEvent.change(slot.getByLabelText("New name for Help desk"), { target: { value: "Other" } });
    fireEvent.keyDown(slot.getByLabelText("New name for Help desk"), { key: "Escape" });
    expect(slot.getByText("Help desk")).toBeTruthy(); // Escape keeps the old name
    expect(slot.inspection.rpcCalls.filter((c) => c.method === "rename")).toHaveLength(1);

    fireEvent.click(slot.getByRole("button", { name: "Duplicate Help desk" }));
    expect(await slot.findByText("Help desk copy")).toBeTruthy();
  });

  test("an idea opens the New thread screen with its prompt, to read and send", async () => {
    const { rpc } = await setup();
    const slot = renderSlot(page, { subPath: "" }, { rpc, sdk: threads() });
    fireEvent.click(await slot.findByRole("button", { name: /^Branch health/ }));
    expect(slot.inspection.navigateCalls).toEqual([{ method: "toCompose", options: { initialPrompt: expect.stringMatching(/^Build a dashboard for this branch/), focusPrompt: true } }]);
  });

  test("with no dashboards, it explains how to make one", async () => {
    const { rpc } = await setup();
    const slot = renderSlot(page, { subPath: "" }, { rpc, sdk: threads() });
    expect(await slot.findByText("No dashboards yet")).toBeTruthy();
    expect(slot.getByText(/Ask an agent in any thread for a dashboard/)).toBeTruthy();
    expect(slot.inspection.sdkCalls).toEqual([]); // no threads to look up
  });

  test("a new dashboard appears on its ping", async () => {
    const { save, rpc, lastPing } = await setup();
    const slot = renderSlot(page, { subPath: "" }, { rpc, sdk: threads() });
    await slot.findByText("No dashboards yet");
    await save({ title: "Corner shop sales", program: PROGRAM });
    await slot.behavior.emitRealtime(lastPing().channel, lastPing().payload);
    expect(await slot.findByText("Corner shop sales")).toBeTruthy();
  });
});
