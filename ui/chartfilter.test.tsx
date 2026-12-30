// @vitest-environment jsdom
// Clicking what a chart or table names sets the filter that offers it, in the real view with the shipped library.
// jsdom draws no chart, so a chart's tooltip is put in by hand here; the real ones were clicked in a browser.
import { fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { startHost } from "../test/host";
import { DashboardTab } from "./panel";

const PROGRAM = `root = Dashboard([filters, main])
$queue = "all"
$state = []
filters = FilterBar([ChipFilter($queue, [{value: "all", label: "All"}, {value: "mail", label: "Mail room"}, {value: "both"}]), MultiSelectFilter($state, [{value: "failed", label: "Failed"}, {value: "done", label: "Done"}, {value: "both"}], "State")])
main = Section("Jobs", [Row([Card("Rows", [Table([Column("Job", ["a", "b", "c"]), Column("Queue", ["mail", "both", "none"]), Column("State", ["failed", "done", "done"])])]), Card("Now", [Markdown("queue " + $queue + ", " + @Count($state) + " states")]), Card("Chart", [Donut(["Mail room", "Other"], [70, 40])])])])`;

async function opened() {
  const host = await startHost(async () => (await import("../server")).default);
  const { id } = await host.save({ title: "Jobs", program: PROGRAM });
  const slot = renderSlot({ component: DashboardTab }, { threadId: "thread-1", environment: null, params: { dashboardId: id! } }, { rpc: { read: (input: unknown) => host.harness.behavior.callRpc("read", input) } as never });
  await slot.findByText("queue all, 0 states");
  const cell = (text: string) => Array.from(slot.container.querySelectorAll("tbody td")).find((td) => td.textContent === text)!;
  const card = (title: string) => slot.getByText(title).closest(".openui-dashboard-card")!;
  return { ...slot, cell, card };
}
beforeEach(() => {
  localStorage.clear();
});

describe("clicking a chart to filter", () => {
  test("a table's cell sets the filter that offers it, by value; a second click sets it back", async () => {
    const { cell, findByText } = await opened();
    fireEvent.click(cell("mail"));
    await findByText("queue mail, 0 states");
    fireEvent.click(cell("mail"));
    await findByText("queue all, 0 states");
    fireEvent.click(cell("done")); // a filter of several values takes just this one
    await findByText("queue all, 1 states");
    fireEvent.click(cell("done"));
    await findByText("queue all, 0 states");
  });

  test("what no filter offers, or two do, does nothing; nor does a button", async () => {
    const { cell, getByText, getByRole } = await opened();
    for (const text of ["none", "both", "a"]) fireEvent.click(cell(text));
    fireEvent.click(getByRole("button", { name: "Queue" })); // sorts
    expect(getByText("queue all, 0 states")).toBeTruthy();
  });

  test("a chart is read by its tooltip, and the card says a click filters while the pointer is on it", async () => {
    const { card, findByText, container } = await opened();
    const chart = card("Chart");
    const tip = document.createElement("div");
    tip.className = "openui-dashboard-tooltip-title";
    tip.textContent = "Mail room · 70";
    chart.append(tip);
    fireEvent.pointerMove(chart.firstElementChild!);
    await waitFor(() => expect(chart.getAttribute("data-bbd-filters")).toBe("set"));
    fireEvent.click(chart.firstElementChild!);
    await findByText("queue mail, 0 states");
    await waitFor(() => expect(chart.getAttribute("data-bbd-filters")).toBe("back"));
    fireEvent.pointerLeave(container.querySelector("[data-bbd-view] > div")!);
    expect(container.querySelector("[data-bbd-filters]")).toBeNull();
  });
});
