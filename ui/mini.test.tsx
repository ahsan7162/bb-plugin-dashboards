// @vitest-environment jsdom
// The wall of miniatures on the Dashboards page, with the real plugin server: what each tile draws, that nothing
// is run or refreshed to draw it, and that one that cannot be drawn leaves the page working.
import { fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { LOOKS } from "../looks";
import { FOLDER, PROGRAM, startHost } from "../test/host";
import { DashboardsPage } from "./gallery";
import { worn } from "./worn";

const app = await loadPluginApp(() => import("../app"));
const page = { ...app.navPanels[0]!, component: DashboardsPage };

let near = true; // whether the tiles are on screen
beforeEach(() => {
  near = true;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private seen: (entries: unknown[]) => void) {}
    observe = () => this.seen([{ isIntersecting: near }]);
    disconnect = () => {};
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(private sized: (entries: unknown[]) => void) {}
    observe = (target: Element) => target.classList.contains("bbd-mini") && this.sized([{ contentRect: { width: 430 }, target }]);
    unobserve = () => {};
    disconnect = () => {};
  });
});
afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const host = await startHost(async () => (await import("../server")).default, { [`${FOLDER}/orders.json`]: JSON.stringify({ total: 42 }) });
  const rpc = Object.fromEntries(["read", "list", "source_run", "source_last", "look_add", "delete"].map((m) => [m, (input: unknown) => host.harness.behavior.callRpc(m, input)])) as never;
  const show = (subPath = "") => renderSlot(page, { subPath }, { rpc, sdk: { threads: { list: async () => [] as never } } });
  return { ...host, show };
}
const methods = (slot: ReturnType<typeof renderSlot>) => slot.inspection.rpcCalls.map((c) => c.method);
const LIVE = `root = Dashboard([main])
orders = Query("orders", {}, {total: 0}, 30)
main = Section("Orders", [Row([Card("Total", [KeyValues([KeyValue("Orders", orders.total, "number")])])])])`;

test("a tile holds the dashboard itself, out of reach of the keyboard and screen readers", async () => {
  const { save, show } = await setup();
  await save({ title: "Corner shop sales", program: PROGRAM });
  const slot = show();
  const figure = await slot.findByText("42");
  const mini = figure.closest(".bbd-mini")!;
  expect(mini.getAttribute("aria-hidden")).toBe("true");
  expect(mini.hasAttribute("inert")).toBe(true);
  expect(mini.closest("li")!.querySelector(".bbd-tile-open")!.textContent).toBe("Corner shop sales");
});

test("the sizes and text styles set by hand show in it, without sources too", async () => {
  const { save, show } = await setup();
  const { id } = await save({ title: "Sized", program: `root = Dashboard([main])\nmain = Section("S", [Row([one])])\none = Card("One", [Stat(1, "number")])`, theme: { parts: { one: { width: 60 }, ".openui-dashboard-card-title": { size: 31 } } } });
  expect(id).toBeTruthy();
  const slot = show();
  const card = (await slot.findByText("One")).closest(".openui-dashboard-card")!;
  expect(card.getAttribute("data-bbd-part")).toBe("one");
  const scope = card.closest("[data-bbd-parts]")!.getAttribute("data-bbd-parts")!;
  const sheet = Array.from(document.querySelectorAll<HTMLElement>("style[data-bbd-parts-for]")).find((s) => s.dataset.bbdPartsFor === scope)!;
  expect(sheet.textContent).toContain("font-size:31px");
  slot.unmount();
  expect(sheet.isConnected).toBe(false);
});

test("a source is never run for it: its last kept answer shows, and without one its parts stay grey", async () => {
  const { save, show, harness } = await setup();
  const { id } = await save({ title: "Live orders", program: LIVE, sources: [{ name: "orders", kind: "file", path: "orders.json" }] });
  const before = show();
  await waitFor(() => expect(methods(before)).toContain("source_last"));
  await waitFor(() => expect(before.container.querySelector(".bbd-still")).not.toBeNull());
  expect(before.queryByText("42")).toBeNull();
  expect(before.queryByRole("alert")).toBeNull();
  before.unmount();
  await harness.behavior.callRpc("source_run", { id, version: 1, source: "orders", args: {} }); // as opening it does
  const after = show();
  expect(await after.findByText("42")).toBeTruthy();
  expect([...methods(before), ...methods(after)]).not.toContain("source_run");
});

test("off screen, nothing is read or drawn", async () => {
  near = false;
  const { save, show } = await setup();
  await save({ title: "Corner shop sales", program: PROGRAM });
  const slot = show();
  await slot.findByText("Corner shop sales");
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(methods(slot)).not.toContain("read");
  expect(slot.container.querySelector(".bbd-still")).toBeNull();
});

test("one that cannot be drawn leaves its tile and the others as they are", async () => {
  const { save, show, db } = await setup();
  const { id } = await save({ title: "Broken", program: PROGRAM });
  await save({ title: "Fine", program: PROGRAM });
  db().prepare("UPDATE versions SET program = 'root = Dashboard([main' WHERE dashboard_id = ?").run(id);
  const slot = show();
  expect(await slot.findByText("42")).toBeTruthy();
  fireEvent.click(slot.getByRole("button", { name: "Broken" }));
  expect(slot.inspection.navigateCalls).toEqual([{ method: "toPluginPanel", path: "dashboards", options: { subPath: id } }]);
});

test("Looks: a sample opens full width, becomes the user's own, or goes to an agent as a prompt", async () => {
  const { show, harness } = await setup();
  const wall = show("looks");
  expect(wall.getByRole("list", { name: "Looks" }).children).toHaveLength(LOOKS.length);
  fireEvent.click(wall.getByRole("button", { name: "The Weekly Build" }));
  expect(wall.inspection.navigateCalls).toEqual([{ method: "toPluginPanel", path: "dashboards", options: { subPath: "looks/news" } }]);

  const one = show("looks/news");
  expect(await one.findByText("New checkout goes live two days early")).toBeTruthy();
  fireEvent.click(one.getByRole("button", { name: "Make one like it" }));
  expect(one.inspection.navigateCalls).toEqual([{ method: "toCompose", options: { initialPrompt: expect.stringContaining('topic "look-news"'), focusPrompt: true } }]);
  fireEvent.click(one.getByRole("button", { name: "Add to my dashboards" }));
  await waitFor(() => expect(one.inspection.navigateCalls).toHaveLength(2));
  const { dashboards } = (await harness.behavior.callRpc("list", null)) as { dashboards: { id: string; title: string }[] };
  expect(dashboards.map((d) => d.title)).toEqual(["The Weekly Build"]);
  expect(one.inspection.navigateCalls[1]).toEqual({ method: "toPluginPanel", path: "dashboards", options: { subPath: dashboards[0]!.id } });
});

test("a look with a see-through page and a mode against bb's stands on its own surface: its header can be read", () => {
  const theme = { mode: "light", light: { page: "transparent", surface: "#ffffff", ink: "#141414" } } as never;
  const page = (mode: "light" | "dark") => worn(theme, {}, { mode, series: {} }).provider.lightTheme.page;
  expect(page("dark")).toBe("#ffffff");
  expect(page("light")).toBe("transparent");
});
