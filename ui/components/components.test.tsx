// @vitest-environment jsdom
// The plugin's own components, each rendered from an OpenUI Lang program through Renderer with the
// merged library that ships. Mounted with bb's renderSlot so the SDK's Markdown and UrlLink work.
import { readFileSync } from "node:fs";
import { useState } from "react";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import { ThemeProvider } from "../../vendor/dashboard-library.mjs";
import { EXAMPLES } from "../../server/generated";
import { library } from "../library";
import { LiveContext } from "../live";
import { BOOT, FRAME_CSP, MAX_SET, MESSAGE, RELAY, WRAPPER_CSP, innerDocument, wrapperDocument } from "./frame";
import { hundredths, settle } from "./plots";

function Harness({ program, onAction, mode }: { program: string; onAction?: (event: ActionEvent) => void; mode?: "light" | "dark" }) {
  return (
    <ThemeProvider mode={mode}>
      <Renderer response={program} library={library} onAction={onAction} />
    </ThemeProvider>
  );
}

function show(program: string) {
  const actions: ActionEvent[] = [];
  const slot = renderSlot({ component: Harness }, { program, onAction: (e) => actions.push(e) }, { openUrl: () => true });
  return Object.assign(slot, { actions });
}

/** A program whose one Section holds `rows`, plus a Card that shows `readout` (an expression) as text. */
const page = (state: string, rows: string, readout = `""`, data = "") =>
  `root = Dashboard([main])\n${state}\nmain = Section("Page", [${rows}, Row([Card("Readout", [KeyValues([KeyValue("Now", ${readout})])], "full")])])${data ? `\n${data}` : ""}`;
const readout = (slot: ReturnType<typeof show>) => slot.getByText("Now").closest("div")!.parentElement!.textContent!.replace("Now", "");

describe("Tabs and Tab", () => {
  const program = page(`$tab = "Overview"`, `Tabs([Tab("Overview", [Callout("Overview body")]), Tab("Errors", [Callout("Errors body")])], $tab)`, "$tab");

  test("shows one tab; a click switches it and writes its label to the bound $variable", async () => {
    const slot = show(program);
    expect(await slot.findByText("Overview body")).toBeTruthy();
    expect(slot.queryByText("Errors body")).toBeNull();
    const [overview, errors] = slot.getAllByRole("tab");
    expect(overview!.getAttribute("aria-selected")).toBe("true");
    expect(slot.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(overview!.id);

    fireEvent.click(errors!);
    expect(await slot.findByText("Errors body")).toBeTruthy();
    expect(slot.queryByText("Overview body")).toBeNull();
    expect(errors!.getAttribute("aria-selected")).toBe("true");
    expect(readout(slot)).toBe("Errors");
  });

  test("arrow keys, Home and End move between tabs with a roving tabindex", async () => {
    const slot = show(program);
    await slot.findByText("Overview body");
    const [overview, errors] = slot.getAllByRole("tab");
    expect([overview!.tabIndex, errors!.tabIndex]).toEqual([0, -1]);
    fireEvent.keyDown(overview!, { key: "ArrowRight" });
    expect(await slot.findByText("Errors body")).toBeTruthy();
    expect(document.activeElement).toBe(errors);
    expect([overview!.tabIndex, errors!.tabIndex]).toEqual([-1, 0]);
    fireEvent.keyDown(errors!, { key: "ArrowRight" }); // wraps
    expect(await slot.findByText("Overview body")).toBeTruthy();
    fireEvent.keyDown(overview!, { key: "End" });
    expect(await slot.findByText("Errors body")).toBeTruthy();
  });

  test("works without a $variable, and a null list of tabs draws nothing", async () => {
    const slot = show(page("", `Tabs([Tab("A", [Callout("A body")]), Tab("B", [Callout("B body")])]), Tabs(missing.tabs)`, `""`, "missing = {tabs: null}"));
    fireEvent.click(await slot.findByRole("tab", { name: "B" }));
    expect(await slot.findByText("B body")).toBeTruthy();
    expect(slot.getAllByRole("tablist")).toHaveLength(1);
  });
});

describe("RecordList, Record and Drawer: the drill-down", () => {
  const program = `root = Dashboard([main])
$selected = ""
main = Section("Orders", [Row([Card("Orders", [RecordList(@Each(rows, "r", Record(r.id, r.title, r.status, r.owner, r.age, r.link)), $selected, {"Late": "bad"})], "full")]), details, Row([Card("Readout", [KeyValues([KeyValue("Now", "[" + $selected + "]")])], "full")])])
details = Drawer("Order " + picked.id, $selected, [KeyValues([KeyValue("Customer", picked.customer)])])
picked = @First(@Filter(rows, "id", "==", $selected))
rows = [{id: "A-1001", title: "Corner Bakery order", status: "Late", owner: "Kim", age: "2d", customer: "Corner Bakery", link: "https://shop.example.com/A-1001"}, {id: 1002, title: "Blue Kettle Cafe order", status: "Packed", customer: "Blue Kettle Cafe", link: "javascript:alert(1)"}]`;

  test("click a Record: the Drawer shows its details; close clears the $variable and the Drawer goes", async () => {
    const slot = show(program);
    const bakery = await slot.findByRole("button", { name: /Corner Bakery order/ });
    expect(slot.container.querySelector(".bbd-drawer")).toBeNull(); // library Cards are regions too
    expect(bakery.getAttribute("aria-pressed")).toBe("false");
    expect(slot.getByText("Late").getAttribute("data-tone")).toBe("bad");
    expect(slot.getByText("Packed").getAttribute("data-tone")).toBe("neutral");

    bakery.focus(); // a browser focuses a clicked button; jsdom's click does not
    fireEvent.click(bakery);
    const drawer = await slot.findByRole("region", { name: "Order A-1001" });
    expect(drawer.textContent).toContain("Corner Bakery");
    expect(bakery.getAttribute("aria-pressed")).toBe("true");
    expect(readout(slot)).toBe("[A-1001]");

    fireEvent.click(slot.getByRole("button", { name: "Close Order A-1001" }));
    expect(readout(slot)).toBe("[]");
    expect(bakery.getAttribute("aria-pressed")).toBe("false");
    expect(document.activeElement).toBe(bakery); // focus goes back to the record that opened it
    expect(drawer.getAttribute("data-state")).toBe("closed"); // sliding out, still showing what it showed
    expect(drawer.textContent).toContain("Corner Bakery");
    // jsdom runs no animation (and React listens for a prefixed animationend there): the 400 ms fallback ends it.
    await waitFor(() => expect(slot.container.querySelector(".bbd-drawer")).toBeNull(), { timeout: 1000 });
  });

  test("under reduced motion the Drawer closes at once, with no exit phase", async () => {
    const reduce = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query.includes("reduce"), media: query }) as MediaQueryList);
    try {
      const slot = show(program);
      fireEvent.click(await slot.findByRole("button", { name: /Corner Bakery order/ }));
      fireEvent.click(await slot.findByRole("button", { name: "Close Order A-1001" }));
      expect(slot.container.querySelector(".bbd-drawer")).toBeNull();
    } finally {
      reduce.mockRestore();
    }
  });

  test("a numeric id is written as a number, so @Filter finds the row; picking again clears it; Escape closes", async () => {
    const slot = show(program);
    const kettle = await slot.findByRole("button", { name: /Blue Kettle Cafe order/ });
    fireEvent.click(kettle);
    const drawer = await slot.findByRole("region", { name: "Order 1002" });
    expect(drawer.textContent).toContain("Blue Kettle Cafe");
    fireEvent.click(kettle);
    expect(readout(slot)).toBe("[]");
    fireEvent.click(kettle);
    fireEvent.keyDown(await slot.findByRole("region", { name: "Order 1002" }), { key: "Escape" });
    expect(readout(slot)).toBe("[]");
  });

  test("a Record's link opens only http(s), next to the pick button, through bb's openUrl", async () => {
    const slot = show(program);
    const link = await slot.findByRole("link", { name: "Open Corner Bakery order" });
    expect(link.getAttribute("href")).toBe("https://shop.example.com/A-1001");
    expect(link.closest("button")).toBeNull();
    fireEvent.click(link);
    expect(slot.inspection.navigateCalls).toEqual([{ method: "openUrl", url: "https://shop.example.com/A-1001" }]);
    expect(slot.queryByRole("link", { name: "Open Blue Kettle Cafe order" })).toBeNull(); // javascript: is not a link
  });

  test("a null list draws a quiet line; a Drawer without a $variable value stays shut", async () => {
    const slot = show(`root = Dashboard([main])\nmain = Section("x", [Row([Card("c", [RecordList(none.rows), Drawer("Never", "", [Markdown("hidden")])])])])\nnone = {rows: null}`);
    expect(await slot.findByText("No items.")).toBeTruthy();
    expect(slot.queryByText("hidden")).toBeNull();
  });
});

describe("SearchBox, Toggle and Slider", () => {
  test("SearchBox writes what is typed; a RecordList filtered on it follows", async () => {
    const slot = show(
      page(`$q = ""`, `Row([Card("Shops", [SearchBox($q, "Search shops"), RecordList(@Each(@Filter(rows, "title", "contains", $q), "r", Record(r.id, r.title)))], "full")])`, "$q", `rows = [{id: 1, title: "Corner Bakery"}, {id: 2, title: "Hilltop Florist"}]`),
    );
    const box = await slot.findByRole("searchbox", { name: "Search shops" });
    expect(slot.getByText("Hilltop Florist")).toBeTruthy();
    fireEvent.change(box, { target: { value: "Bakery" } });
    await waitFor(() => expect(slot.queryByText("Hilltop Florist")).toBeNull());
    expect(slot.getByText("Corner Bakery")).toBeTruthy();
    expect(readout(slot)).toBe("Bakery");
  });

  test("Toggle is a switch; a ternary on its $variable follows", async () => {
    const slot = show(page(`$failing = false`, `Toggle($failing, "Only failing")`, `$failing ? "only failing" : "all"`));
    const toggle = await slot.findByRole("switch", { name: "Only failing" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(readout(slot)).toBe("all");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(readout(slot)).toBe("only failing");
  });

  test("Slider writes a number within min and max", async () => {
    const slot = show(page(`$top = 5`, `Slider($top, "Show top", 3, 20, 1)`, `$top * 2`));
    const slider = await slot.findByRole("slider", { name: "Show top" });
    expect([slider.getAttribute("min"), slider.getAttribute("max"), slider.getAttribute("step"), (slider as HTMLInputElement).value]).toEqual(["3", "20", "1", "5"]);
    fireEvent.change(slider, { target: { value: "12" } });
    expect(readout(slot)).toBe("24");
  });

  test("each keeps state of its own when given a plain value instead of a $variable", async () => {
    const slot = show(page("", `Toggle(false, "One"), Toggle(false, "Two"), SearchBox("", "Find"), Slider(4, "Size", 1, 9)`));
    fireEvent.click(await slot.findByRole("switch", { name: "One" }));
    expect(slot.getByRole("switch", { name: "One" }).getAttribute("aria-checked")).toBe("true");
    expect(slot.getByRole("switch", { name: "Two" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.change(slot.getByRole("searchbox", { name: "Find" }), { target: { value: "abc" } });
    expect((slot.getByRole("searchbox", { name: "Find" }) as HTMLInputElement).value).toBe("abc");
    fireEvent.change(slot.getByRole("slider", { name: "Size" }), { target: { value: "7" } });
    expect((slot.getByRole("slider", { name: "Size" }) as HTMLInputElement).value).toBe("7");
  });
});

describe("Badge, LinkOut, Markdown, Callout, Empty", () => {
  test("Badge is a coloured word", async () => {
    const slot = show(page("", `Row([Card("c", [Badge("Critical", "bad"), Badge("Plain")])])`));
    expect((await slot.findByText("Critical")).getAttribute("data-tone")).toBe("bad");
    expect(slot.getByText("Plain").getAttribute("data-tone")).toBe("neutral");
  });

  test("LinkOut opens http(s) through bb's openUrl; any other scheme is plain text", async () => {
    const slot = show(page("", `Row([Card("c", [LinkOut("Issue tracker", "https://tracker.example.com/T-1"), LinkOut("Sneaky", bad), LinkOut("Data", "data:text/html,hi")])])`, `""`, `bad = "javascript:alert(1)"`));
    const link = await slot.findByRole("link", { name: /Issue tracker/ });
    expect(link.getAttribute("href")).toBe("https://tracker.example.com/T-1");
    fireEvent.click(link);
    expect(slot.inspection.navigateCalls).toEqual([{ method: "openUrl", url: "https://tracker.example.com/T-1" }]);
    for (const name of ["Sneaky", "Data"]) {
      expect(slot.getByText(name).tagName).toBe("SPAN");
      expect(slot.getByText(name).closest("a")).toBeNull();
    }
  });

  test("Markdown goes through bb's own Markdown component", async () => {
    const slot = show(page("", `Markdown("Checkout errors **doubled** on Tuesday.")`));
    expect((await slot.findByTestId("bb-markdown")).textContent).toBe("Checkout errors **doubled** on Tuesday.");
  });

  test("Callout is a note with a tone and an optional title; Empty gives its reason", async () => {
    const slot = show(page("", `Callout("Two regions report late.", "warning", "Late data"), Callout("Plain note"), Empty("No open incidents", "Nothing failed today.")`));
    const [warning, plain] = await slot.findAllByRole("note");
    expect(warning!.getAttribute("data-tone")).toBe("warning");
    expect(warning!.textContent).toContain("Late data");
    expect(plain!.getAttribute("data-tone")).toBe("info");
    expect(slot.getByText("No open incidents")).toBeTruthy();
    expect(slot.getByText("Nothing failed today.")).toBeTruthy();
  });
});

describe("Frame", () => {
  const program = (data: string) => page(`$n = 1`, `Frame("Sparkline", "<div id='out'></div><script>addEventListener('framedata', e => out.textContent = e.detail.n)</script>", ${data}, 120), Slider($n, "N", 1, 9)`);
  const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");
  const THEME = { "color-scheme": "dark", "--ink": "#eee" };

  test('two levels, each exactly sandbox="allow-scripts" with its CSP first; the wrapper adds frame-src \'none\' and holds only our code', async () => {
    const slot = show(program(`{n: $n}`));
    const outer = (await slot.findByTitle("Sparkline")) as HTMLIFrameElement;
    expect(outer.getAttribute("sandbox")).toBe("allow-scripts");
    expect(outer.style.height).toBe("120px");

    const wrapper = parse(outer.getAttribute("srcdoc")!);
    expect(wrapper.head.firstElementChild!.outerHTML).toBe(`<meta http-equiv="Content-Security-Policy" content="${WRAPPER_CSP}">`);
    expect(WRAPPER_CSP).toBe(`${FRAME_CSP}; frame-src 'none'`);
    const frames = wrapper.querySelectorAll("iframe");
    expect(frames).toHaveLength(1);
    expect(frames[0]!.getAttributeNames().sort()).toEqual(["id", "sandbox", "srcdoc", "title"]);
    expect(frames[0]!.getAttribute("sandbox")).toBe("allow-scripts");
    expect(Array.from(wrapper.querySelectorAll("script"), (el) => el.textContent)).toEqual([RELAY]);
    expect(wrapper.body.textContent).not.toContain("framedata"); // the program's HTML is only inside srcdoc

    const inner = parse(frames[0]!.getAttribute("srcdoc")!);
    expect(inner.head.firstElementChild!.outerHTML).toBe(`<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">`);
    expect(FRAME_CSP).toMatch(/^default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;/);
    expect(inner.querySelector("script")!.textContent).toBe(BOOT);
    expect(inner.querySelector("#out")).not.toBeNull();
  });

  test("the program's HTML cannot break out of srcdoc: quotes, </iframe>, </script> and &quot; stay inside", () => {
    const html = `<p title="a" data-x='b'>&quot;quoted&quot; &amp; done</p></iframe></script><script>parent.parent.postMessage("x", "*")</script><iframe srcdoc="<b>x</b>"></iframe>"'>`;
    const wrapper = parse(wrapperDocument(html, THEME, 240, `A "title" </iframe>`));
    expect(wrapper.querySelectorAll("iframe")).toHaveLength(1);
    expect(Array.from(wrapper.querySelectorAll("script"), (el) => el.textContent)).toEqual([RELAY]);
    const frame = wrapper.querySelector("iframe")!;
    expect(frame.getAttribute("srcdoc")).toBe(innerDocument(html, THEME)); // round-trips exactly
    expect(frame.getAttribute("title")).toBe(`A "title" </iframe>`);
    expect(innerDocument(html, THEME)).toContain(html);
    expect(parse(innerDocument(html, THEME)).querySelector("p")!.textContent).toBe(`"quoted" & done`);
  });

  test("data and theme are posted in on load; new data goes in again with no reload", async () => {
    const slot = show(program(`{n: $n}`));
    const frame = (await slot.findByTitle("Sparkline")) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    fireEvent.load(frame);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: MESSAGE.theme }), "*");
    expect(post).toHaveBeenLastCalledWith({ type: MESSAGE.data, data: { n: 1 } }, "*");
    expect(frame.hasAttribute("data-loaded")).toBe(true);
    const srcdoc = frame.getAttribute("srcdoc");
    fireEvent.change(slot.getByRole("slider", { name: "N" }), { target: { value: "4" } });
    await waitFor(() => expect(post).toHaveBeenLastCalledWith({ type: MESSAGE.data, data: { n: 4 } }, "*"));
    expect(frame.getAttribute("srcdoc")).toBe(srcdoc);
  });

  test("frameSet writes only into the Frame's own $variable, only from its frame, and only a small JSON value", async () => {
    const slot = show(page("$pick = null", `Frame("Seat map", "<p>seats</p>", null, 120, $pick)`, "$pick"));
    const frame = (await slot.findByTitle("Seat map")) as HTMLIFrameElement;
    const send = (data: unknown, source: MessageEventSource | null) => act(() => void window.dispatchEvent(new MessageEvent("message", { data, source })));
    send({ type: MESSAGE.set, value: "A7" }, window); // another window: ignored
    expect(readout(slot)).toBe("—");
    send({ type: MESSAGE.set, value: "A7" }, frame.contentWindow);
    expect(readout(slot)).toBe("A7");
    send({ type: MESSAGE.set, value: "x".repeat(MAX_SET) }, frame.contentWindow); // over 4 KB as JSON: ignored
    expect(readout(slot)).toBe("A7");
  });

  test("a Frame without a $variable takes no value from its frame", async () => {
    const slot = show(page("$pick = null", `Frame("Seat map", "<p>seats</p>", null, 120)`, "$pick"));
    const frame = (await slot.findByTitle("Seat map")) as HTMLIFrameElement;
    act(() => void window.dispatchEvent(new MessageEvent("message", { data: { type: MESSAGE.set, value: "A7" }, source: frame.contentWindow })));
    expect(readout(slot)).toBe("—");
  });

  test("only the wrapper's height and left messages are taken; a blocked navigation shows a note", async () => {
    const slot = show(program(`null`));
    const frame = (await slot.findByTitle("Sparkline")) as HTMLIFrameElement;
    const send = (data: unknown, source: MessageEventSource | null) => act(() => void window.dispatchEvent(new MessageEvent("message", { data, source })));
    send({ type: MESSAGE.height, height: 300 }, window); // another window: ignored
    send({ type: MESSAGE.left }, window);
    expect(frame.style.height).toBe("120px");
    expect(frame.isConnected).toBe(true);
    send({ type: MESSAGE.height, height: "300" }, frame.contentWindow); // not a number: ignored
    expect(frame.style.height).toBe("120px");
    send({ type: MESSAGE.height, height: 310.2 }, frame.contentWindow);
    expect(frame.style.height).toBe("311px");
    send({ type: MESSAGE.height, height: 1e9 }, frame.contentWindow);
    expect(frame.style.height).toBe("4000px");
    send({ type: MESSAGE.left }, frame.contentWindow);
    expect((await slot.findByText("This frame tried to leave the page and was stopped.")).getAttribute("role")).toBe("status");
    expect(slot.queryByTitle("Sparkline")).toBeNull();
  });

  test("follows the dashboard's mode: written into both documents, then updated by message without a reload", async () => {
    const slot = show(program(`null`));
    const frame = (await slot.findByTitle("Sparkline")) as HTMLIFrameElement;
    const srcdoc = frame.getAttribute("srcdoc")!;
    expect(srcdoc).toContain("html{color-scheme:light}");
    expect(parse(srcdoc).querySelector("iframe")!.getAttribute("srcdoc")).toMatch(/html\{color-scheme:light;[^}]*--ink:[^;]+;[^}]*\}html,body\{[^}]*background:transparent/);
    const post = vi.spyOn(frame.contentWindow!, "postMessage");
    slot.lifecycle.rerender(<Harness program={program(`null`)} mode="dark" />);
    await waitFor(() => expect(post).toHaveBeenCalledWith({ type: MESSAGE.theme, theme: expect.objectContaining({ "color-scheme": "dark" }), fonts: "" }, "*"));
    expect(frame.getAttribute("srcdoc")).toBe(srcdoc);
  });
});

describe("Frame's own scripts, run with fake windows", () => {
  /** The wrapper's relay, with the page, the inner frame and its load event faked. */
  function relay() {
    const listeners: ((e: { data: unknown; source: unknown }) => void)[] = [];
    let load = () => {};
    const inner = { postMessage: vi.fn() };
    const frame = { contentWindow: inner, style: { height: "" }, remove: vi.fn(), addEventListener: (_: string, fn: () => void) => (load = fn) };
    const root = { style: { colorScheme: "" } };
    const page = { postMessage: vi.fn() };
    new Function("document", "parent", "addEventListener", RELAY)({ getElementById: () => frame, documentElement: root }, page, (_: string, fn: (typeof listeners)[number]) => listeners.push(fn));
    const message = (data: unknown, source: unknown) => listeners.forEach((fn) => fn({ data, source }));
    return { inner, frame, root, page, message, load: () => load() };
  }

  test("the relay passes a set value outward only from the inner frame, as nothing but the value", () => {
    const r = relay();
    r.load();
    r.message({ type: MESSAGE.set, value: 1 }, r.page); // from the page: not echoed back
    expect(r.page.postMessage).not.toHaveBeenCalled();
    r.message({ type: MESSAGE.set, value: { seat: "A7" }, extra: 1 }, r.inner);
    expect(r.page.postMessage).toHaveBeenLastCalledWith({ type: MESSAGE.set, value: { seat: "A7" } }, "*");
  });

  test("the relay passes data and theme inward only from the page, and only once the inner frame has loaded", () => {
    const r = relay();
    r.message({ type: MESSAGE.data, data: { n: 1 }, extra: "dropped" }, r.page);
    r.message({ type: MESSAGE.theme, theme: { "color-scheme": "dark" } }, r.page);
    expect(r.inner.postMessage).not.toHaveBeenCalled(); // kept until the inner frame loads
    expect(r.root.style.colorScheme).toBe("dark");
    r.load();
    expect(r.inner.postMessage.mock.calls).toEqual([
      [{ type: MESSAGE.theme, theme: { "color-scheme": "dark" } }, "*"],
      [{ type: MESSAGE.data, data: { n: 1 } }, "*"],
    ]);
    r.message({ type: MESSAGE.data, data: { n: 2 } }, r.inner); // from the inner frame: ignored
    r.message({ type: MESSAGE.data, data: { n: 3 } }, {}); // from any other window: ignored
    r.message("not an object", r.page);
    expect(r.inner.postMessage).toHaveBeenCalledTimes(2);
    r.message({ type: MESSAGE.data, data: { n: 4 } }, r.page);
    expect(r.inner.postMessage).toHaveBeenLastCalledWith({ type: MESSAGE.data, data: { n: 4 } }, "*");
  });

  test("the relay passes only the inner frame's numeric height outward, clamped, and nothing else", () => {
    const r = relay();
    r.load();
    r.message({ type: MESSAGE.height, height: 500 }, r.page); // from the page: ignored
    r.message({ type: MESSAGE.height, height: "500" }, r.inner);
    r.message({ type: MESSAGE.left }, r.inner); // the inner frame cannot claim it left
    r.message({ type: MESSAGE.data, data: 1 }, r.inner);
    expect(r.page.postMessage).not.toHaveBeenCalled();
    r.message({ type: MESSAGE.height, height: 99.5, extra: 1 }, r.inner);
    expect(r.page.postMessage).toHaveBeenLastCalledWith({ type: MESSAGE.height, height: 100 }, "*");
    expect(r.frame.style.height).toBe("100px");
    r.message({ type: MESSAGE.height, height: 1e9 }, r.inner);
    expect(r.page.postMessage).toHaveBeenLastCalledWith({ type: MESSAGE.height, height: 4000 }, "*");
  });

  test("a second load of the inner frame (it navigated) removes it and tells the page; nothing is sent in after", () => {
    const r = relay();
    r.load();
    r.load();
    expect(r.frame.remove).toHaveBeenCalled();
    expect(r.page.postMessage).toHaveBeenLastCalledWith({ type: MESSAGE.left }, "*");
    r.message({ type: MESSAGE.data, data: 1 }, r.page);
    r.message({ type: MESSAGE.height, height: 10 }, r.inner);
    expect(r.inner.postMessage).not.toHaveBeenCalled();
    expect(r.page.postMessage).toHaveBeenCalledTimes(1);
  });

  test("the inner bootstrap takes data and theme only from its parent and reports its content's height", () => {
    const listeners: ((e: { data: unknown; source: unknown }) => void)[] = [];
    const wrapper = { postMessage: vi.fn() };
    const set = vi.fn();
    const root = { style: { setProperty: set }, getBoundingClientRect: () => ({ height: 87 }) };
    const win: Record<string, unknown> = {};
    const events: unknown[] = [];
    let observed: (() => void) | null = null;
    class FakeObserver {
      constructor(fn: () => void) {
        observed = fn;
      }
      observe() {}
    }
    new Function("document", "parent", "window", "addEventListener", "dispatchEvent", "CustomEvent", "ResizeObserver", BOOT)(
      { documentElement: root },
      wrapper,
      win,
      (_: string, fn: (typeof listeners)[number]) => listeners.push(fn),
      (e: { detail: unknown }) => events.push(e.detail),
      class {
        detail: unknown;
        constructor(_: string, init: { detail: unknown }) {
          this.detail = init.detail;
        }
      },
      FakeObserver,
    );
    const message = (data: unknown, source: unknown) => listeners.forEach((fn) => fn({ data, source }));
    message({ type: MESSAGE.data, data: { n: 5 } }, {}); // not from the parent: ignored
    message({ type: MESSAGE.data, data: { n: 6 } }, wrapper);
    message({ type: MESSAGE.theme, theme: { "--ink": "#fff" } }, wrapper);
    expect(win.frameData).toEqual({ n: 6 });
    expect(events).toEqual([{ n: 6 }]);
    expect(set).toHaveBeenCalledWith("--ink", "#fff");
    observed!();
    expect(wrapper.postMessage).toHaveBeenCalledWith({ type: MESSAGE.height, height: 87 }, "*");
  });
});

describe("AskAgent", () => {
  test("raises a continue_conversation action with its message and nothing else", async () => {
    const slot = show(page(`$region = "North"`, `AskAgent("Explain this spike", "Why did errors rise on Tuesday?")`));
    fireEvent.click(await slot.findByRole("button", { name: /Explain this spike/ }));
    expect(slot.actions).toHaveLength(1);
    expect(slot.actions[0]).toMatchObject({ type: "continue_conversation", humanFriendlyMessage: "Why did errors rise on Tuesday?", params: {} });
    expect(slot.inspection.sdkCalls).toEqual([]);
    expect(slot.inspection.navigateCalls).toEqual([]);
  });

  test("in the panel it sends through the panel and waits, so a second click sends nothing", async () => {
    const toAgent = vi.fn(async () => null);
    const program = page(`$region = "North"`, `AskAgent("Explain this spike", "Why did errors rise on Tuesday?")`);
    function InPanel() {
      return (
        <LiveContext.Provider value={{ sources: [], queries: [], states: {}, rerun: () => {}, runner: { current: () => {} }, visible: true, last: () => undefined, toAgent }}>
          <Harness program={program} />
        </LiveContext.Provider>
      );
    }
    const slot = renderSlot({ component: InPanel }, {}, {});
    fireEvent.click(await slot.findByRole("button", { name: /Explain this spike/ }));
    const waiting = (await slot.findByRole("button", { name: "Asked the agent…" })) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    fireEvent.click(waiting);
    expect(toAgent.mock.calls).toEqual([["Why did errors rise on Tuesday?", "ask"]]);
  });
});

describe("motion", () => {
  test("a redraw with changed data keeps the same element, so its entrance does not replay", async () => {
    const slot = show(page(`$q = ""`, `SearchBox($q, "Type"), Callout("You typed: " + $q, "info"), Markdown("Also: " + $q), Badge("Seen " + $q)`));
    const callout = await slot.findByRole("note");
    const markdown = slot.getByTestId("bb-markdown").parentElement!;
    const badge = slot.getByText("Seen").closest(".bbd-badge")!;
    fireEvent.change(slot.getByRole("searchbox", { name: "Type" }), { target: { value: "abc" } });
    await waitFor(() => expect(callout.textContent).toContain("You typed: abc"));
    // Same nodes, still in the page: the CSS entrance on .bbd-enter runs only when a node is inserted.
    expect(slot.getByRole("note")).toBe(callout);
    expect(slot.getByTestId("bb-markdown").parentElement).toBe(markdown);
    expect(slot.getByText("Seen abc")).toBe(badge);
    for (const node of [callout, markdown, badge]) expect(node.isConnected && node.classList.contains("bbd-enter")).toBe(true);
  });

  test("switching tabs mounts a new panel (it fades in), while a redraw of the same tab keeps it", async () => {
    const slot = show(page(`$tab = "A"\n$on = false`, `Tabs([Tab("A", [Toggle($on, "Flip"), Callout($on ? "on" : "off")]), Tab("B", [Callout("B body")])], $tab)`));
    const panel = await slot.findByRole("tabpanel");
    fireEvent.click(slot.getByRole("switch", { name: "Flip" }));
    await waitFor(() => expect(panel.textContent).toContain("on"));
    expect(slot.getByRole("tabpanel")).toBe(panel);
    fireEvent.click(slot.getByRole("tab", { name: "B" }));
    await slot.findByText("B body");
    expect(slot.getByRole("tabpanel")).not.toBe(panel);
  });
});

describe("the guide's example (Tabs, RecordList, Drawer, SearchBox) as a model would copy it", () => {
  test("pick a ticket, search, switch tabs", async () => {
    const slot = show(EXAMPLES[3]!);
    fireEvent.click(await slot.findByRole("button", { name: /Cannot change delivery address/ }));
    const drawer = await slot.findByRole("region", { name: "T-1047 · Cannot change delivery address" });
    expect(drawer.textContent).toContain("Blue Kettle Cafe");
    expect(slot.getByText("Asked the customer for the new postcode.")).toBeTruthy(); // the Markdown summary

    fireEvent.change(slot.getByRole("searchbox", { name: "Search titles" }), { target: { value: "Invoice" } });
    await waitFor(() => expect(slot.queryByRole("button", { name: /Refund not received/ })).toBeNull());
    expect(slot.getByRole("button", { name: /Invoice shows the wrong tax rate/ })).toBeTruthy();

    fireEvent.click(slot.getByRole("tab", { name: "Solved" }));
    expect(await slot.findByRole("button", { name: /Order arrived damaged/ })).toBeTruthy();
    expect(slot.queryByRole("button", { name: /Invoice shows the wrong tax rate/ })).toBeNull();
  });
});

describe("links the save check cannot see", () => {
  test("a link computed from parts renders as plain text", async () => {
    const slot = show(page("", `Row([Card("c", [LinkOut("Joined", "java" + "script:alert(1)")])])`));
    expect((await slot.findByText("Joined")).closest("a")).toBeNull();
  });
});

describe("card-fit (styles.css)", () => {
  test("matches a Card holding only these components, not one that also holds a library component or nothing", async () => {
    const css = readFileSync("ui/components/styles.css", "utf8"); // vitest runs from the repo root; import.meta.url is not a file URL under jsdom
    const selector = css.match(/card-fit:[\s\S]*?\*\/\s*([^{]+)\{\s*min-height: auto;/)![1]!.trim();
    const slot = show(`root = Dashboard([Section("x", [Row([Card("Ours", [RecordList([Record("a", "First")]), Empty("None", "Why")]), Card("Mixed", [Badge("x"), KeyValues([KeyValue("k", 1, "number")])]), Card("Bare", []), Card("Built", [Box("grid", [Text("n", 4)])])])])])`);
    const card = async (name: string) => (await slot.findByRole("region", { name })) as HTMLElement;
    expect((await card("Ours")).matches(selector)).toBe(true);
    expect((await card("Built")).matches(selector)).toBe(true); // the agent's own Boxes fit too
    expect((await card("Mixed")).matches(selector)).toBe(false);
    expect((await card("Bare")).matches(selector)).toBe(false);
  });
});

/** `items` in one full-width Card, with the readout below. */
const inCard = (state: string, items: string, readoutOf = `""`, data = "") => page(state, `Row([Card("Extras", [${items}], "full")])`, readoutOf, data);

describe("Gauge", () => {
  test("colours the value by its zone, ordered by goodWhen, and says value and scale", async () => {
    const slot = show(inCard("", `Gauge("CPU", 72, 0, 100, "percent", [85, 60], "down"), Gauge("Score", 9, 0, 10, null, [5])`));
    const cpu = await slot.findByRole("img", { name: "CPU: 72%, on a scale of 0% to 100%" });
    expect(cpu.getAttribute("data-tone")).toBe("warning"); // 60–85 is the middle zone
    expect(Array.from(cpu.querySelectorAll(".bbd-gauge-zone")).map((z) => z.getAttribute("data-tone"))).toEqual(["good", "warning", "bad"]);
    expect(slot.getByRole("img", { name: /^Score: 9,/ }).getAttribute("data-tone")).toBe("good");
  });

  test("a missing value shows a dash and no value arc; without thresholds it takes the accent", async () => {
    const slot = show(inCard("", `Gauge("Load", data.v, 0, 1)`, `""`, "data = {v: null}"));
    const gauge = await slot.findByRole("img", { name: /^Load: —/ });
    expect(gauge.getAttribute("data-tone")).toBe("accent");
    expect(gauge.querySelector(".bbd-gauge-value")).toBeNull();
  });
});

describe("Radar", () => {
  test("draws one shape per series on shared spokes, with a legend and a text alternative", async () => {
    const slot = show(inCard("", `Radar(["Speed", "Cost", "Docs"], [Series("Vendor A", [4, 2, 5]), Series("Vendor B", [3, 5, 1])], "number", 5)`));
    const chart = await slot.findByRole("img", { name: "Vendor A: Speed 4, Cost 2, Docs 5; Vendor B: Speed 3, Cost 5, Docs 1" });
    expect(chart.querySelectorAll(".bbd-radar-shape")).toHaveLength(2);
    expect(slot.getByText("Vendor B").getAttribute("data-series")).toBe("2");
  });

  test("fewer than 3 axes says what it needs", async () => {
    const slot = show(inCard("", `Radar(["a", "b"], [Series("s", [1, 2])])`));
    expect(await slot.findByText("Needs at least 3 axes and one series.")).toBeTruthy();
  });
});

describe("CalendarHeatmap", () => {
  test("puts each day in its week from Monday, shades by value, and sums it up for screen readers", async () => {
    const slot = show(inCard("", `CalendarHeatmap(["2026-01-05", "2026-01-07", "2026-01-07", "2026-01-14"], [3, 2, 4, 1], "number")`));
    const grid = await slot.findByRole("img", { name: "Daily values from 2026-01-05 to 2026-01-14: 10 in all; the busiest day was 2026-01-07 with 6." });
    expect(grid.querySelector('[title="2026-01-07: 6"]')!.getAttribute("data-level")).toBe("9");
    expect(grid.querySelector('[title="2026-01-06: 0"]')!.getAttribute("data-level")).toBe("0");
    expect(grid.querySelectorAll(".bbd-cal-month")).toHaveLength(2); // two weeks, Jan 5 (a Monday) to Jan 18
    expect(grid.textContent).toBe("Jan");
  });

  test("a range over 53 weeks shows its end, and shades and sums only the days shown", async () => {
    const slot = show(inCard("", `CalendarHeatmap(["2024-01-01", "2026-01-05", "2026-01-06"], [500, 4, 2])`));
    const grid = await slot.findByRole("img", { name: /: 6 in all; the busiest day was 2026-01-05 with 4\.$/ });
    expect(grid.querySelector('[title="2026-01-05: 4"]')!.getAttribute("data-level")).toBe("9");
  });

  test("no usable dates says so", async () => {
    const slot = show(inCard("", `CalendarHeatmap(["soon"], [1])`));
    expect(await slot.findByText("No days.")).toBeTruthy();
  });
});

describe("WordCloud", () => {
  test("sizes words by weight with the heaviest in the middle, and drops empty ones", async () => {
    const slot = show(inCard("", `WordCloud(["slow", "crash", "login", "", "zero", "crash"], [5, 12, 10, 3, 0, 8])`));
    const words = (await slot.findByRole("list", { name: "Words by weight" })).querySelectorAll("li");
    expect(Array.from(words).map((w) => w.firstChild!.textContent)).toEqual(["login", "crash", "slow"]);
    const size = (i: number) => parseFloat((words[i] as HTMLElement).style.fontSize);
    expect(size(1)).toBeGreaterThan(size(0));
    expect(size(0)).toBeGreaterThan(size(2));
    expect(words[1]!.textContent).toBe("crash (20)");
  });
});

describe("Tree", () => {
  test("nests items under their parents, top level open, with values; a loop is not drawn twice", async () => {
    const slot = show(inCard("", `Tree(["Company", "Sales", "EMEA", "Support", "A", "B"], [null, "Company", "Sales", "Company", "B", "A"], [120, 70, 30, 50, null, null], "currency")`));
    const top = (await slot.findByText("Company")).closest("details")!;
    expect(top.open).toBe(true);
    const sales = slot.getByText("Sales").closest("details")!;
    expect(sales.open).toBe(false);
    expect(sales.contains(slot.getByText("EMEA"))).toBe(true);
    expect(slot.getByText("$120")).toBeTruthy();
    expect(slot.queryByText("A")).toBeNull(); // A and B are each other's parent: neither is reached
  });
});

describe("Timeline", () => {
  test("lists events with their time, detail and tone", async () => {
    const slot = show(inCard("", `Timeline(["09:00", "09:40"], ["Alert fired", "Fixed"], ["Error rate 4%", null], ["bad", "good"])`));
    const fired = (await slot.findByText("Alert fired")).closest("li")!;
    expect(fired.getAttribute("data-tone")).toBe("bad");
    expect(fired.textContent).toBe("09:00Alert firedError rate 4%");
    expect(slot.getByText("Fixed").closest("li")!.querySelector(".bbd-timeline-detail")).toBeNull();
  });
});

describe("Steps", () => {
  test("marks each stage's state, the active one as the current step, and says the state in words", async () => {
    const slot = show(inCard("", `Steps(["Build", "Test", "Ship", "Tell"], ["done", "failed", "active", null], ["4 min"])`));
    const steps = (await slot.findByText("4 min")).closest("ol")!.querySelectorAll("li");
    expect(Array.from(steps).map((s) => s.getAttribute("data-state"))).toEqual(["done", "failed", "active", "todo"]);
    expect(steps[2]!.getAttribute("aria-current")).toBe("step");
    expect(steps[0]!.textContent).toBe("✓Build: done4 min");
    expect(steps[3]!.textContent).toBe("4Tell: not started");
  });
});

describe("Board", () => {
  const board = `Board([Record("C-1", "Fix login", "Doing", "Kim", "2d", "https://example.com/C-1"), Record(2, "Write docs", "To do"), Record("C-3", "Ship", "Done"), Record("C-4", "Untriaged")], $sel, ["To do", "Doing", "Review", "Done"], {"Done": "good"})`;

  test("puts records in their status's column, in the given order with empty ones, then the rest", async () => {
    const slot = show(inCard(`$sel = ""`, board));
    await slot.findByText("Fix login");
    const columns = slot.container.querySelectorAll(".bbd-board-column");
    expect(Array.from(columns).map((c) => c.getAttribute("aria-label"))).toEqual(["To do, 1", "Doing, 1", "Review, 0", "Done, 1", "No status, 1"]);
    expect(columns[3]!.querySelector(".bbd-board-head")!.getAttribute("data-tone")).toBe("good");
    expect(slot.getByRole("link", { name: "Open Fix login" }).getAttribute("href")).toBe("https://example.com/C-1");
  });

  test("picking a card writes its id to the $variable, as the data has it; picking it again clears it", async () => {
    const slot = show(inCard(`$sel = ""`, board, `"[" + $sel + "]"`));
    const docs = await slot.findByRole("button", { name: /Write docs/ });
    fireEvent.click(docs);
    expect(readout(slot)).toBe("[2]");
    expect(docs.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(docs);
    expect(readout(slot)).toBe("[]");
  });
});

describe("time-based components (Gantt, Countdown, Clock)", () => {
  const at = (iso: string) => vi.useFakeTimers({ toFake: ["Date"], now: new Date(iso) });
  afterEach(() => vi.useRealTimers());

  test("Gantt draws a bar per task and a diamond per milestone, coloured by group, with today marked", async () => {
    at("2026-01-10T12:00:00Z");
    const slot = show(inCard("", `Gantt(["Design", "Build", "Launch", "No dates"], ["2026-01-05", "2026-01-12", "2026-02-02", "later"], ["2026-01-16", "2026-01-30", "2026-02-02", ""], ["Design", "Eng", "Eng"])`));
    await slot.findByText("Design", { selector: ".bbd-gantt-label" });
    const bars = slot.container.querySelectorAll<HTMLElement>(".bbd-gantt-bar");
    expect(bars).toHaveLength(2);
    expect(bars[0]!.getAttribute("title")).toBe("Design: Jan 5 – Jan 16");
    expect([bars[0]!.dataset.series, bars[1]!.dataset.series]).toEqual(["1", "2"]);
    expect(bars[0]!.style.left).toBe("0%");
    expect(slot.container.querySelector(".bbd-gantt-milestone")!.getAttribute("title")).toBe("Launch: Feb 2");
    expect(slot.queryByText("No dates")).toBeNull();
    expect(slot.container.querySelectorAll(".bbd-gantt-today").length).toBe(3); // one segment per row
    expect(slot.getByText("Feb", { selector: ".bbd-gantt-axis span" })).toBeTruthy();
  });

  test("Countdown shows the time left, then the done text and how long ago", async () => {
    at("2026-03-01T06:57:00Z");
    const slot = show(inCard("", `Countdown("Launch", "2026-03-02T09:00:00Z", "Launched"), Countdown("Review", "2026-03-01T07:00:00Z"), Countdown("Old", "2026-02-28T06:57:00Z"), Countdown("Bad", "someday")`));
    expect((await slot.findByRole("timer", { name: "Launch" })).textContent).toContain("1d 02h 03m");
    expect(slot.getByRole("timer", { name: "Review" }).textContent).toContain("00h 03m 00s");
    const old = slot.getByRole("timer", { name: "Old" });
    expect(old.textContent).toContain("Passed");
    expect(old.textContent).toContain("1d 00h 00m ago");
    expect(slot.getByText("Bad: no date.")).toBeTruthy();
  });

  test("Countdown stops ticking while the tab is hidden and catches up when shown", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date("2026-03-01T06:57:00Z") });
    const program = inCard("", `Countdown("Review", "2026-03-01T07:00:00Z")`);
    function Hideable() {
      const [visible, setVisible] = useState(false);
      return (
        <LiveContext.Provider value={{ sources: [], queries: [], states: {}, rerun: () => {}, runner: { current: () => {} }, visible, last: () => undefined }}>
          <button onClick={() => setVisible(true)}>Show</button>
          <Harness program={program} />
        </LiveContext.Provider>
      );
    }
    const slot = renderSlot({ component: Hideable }, {}, {});
    const timer = await slot.findByRole("timer", { name: "Review" });
    expect(timer.textContent).toContain("00h 03m 00s");
    act(() => void vi.advanceTimersByTime(5000));
    expect(timer.textContent).toContain("00h 03m 00s"); // hidden: no re-render
    fireEvent.click(slot.getByRole("button", { name: "Show" }));
    expect(timer.textContent).toContain("00h 02m 55s");
    act(() => void vi.advanceTimersByTime(1000));
    expect(timer.textContent).toContain("00h 02m 54s");
  });

  test("Clock shows each zone's time and weekday, dims night hours, and names an unknown zone", async () => {
    at("2026-03-02T22:30:00Z"); // a Monday
    const slot = show(inCard("", `Clock(["Asia/Tokyo", "America/New_York", "Mars/Olympus"], [null, "NYC"])`));
    const tokyo = (await slot.findByText("Tokyo")).closest("li")!;
    expect(tokyo.textContent).toMatch(/7:30/);
    expect(tokyo.textContent).toContain("Tue");
    expect(tokyo.hasAttribute("data-night")).toBe(false);
    const nyc = slot.getByText("NYC").closest("li")!;
    expect(nyc.textContent).toMatch(/5:30/);
    expect(nyc.hasAttribute("data-night")).toBe(false);
    expect(slot.getByText("Olympus").closest("li")!.textContent).toContain("Unknown time zone");
  });
});

describe("Log", () => {
  test("colours lines by level and keeps to the newest line", async () => {
    const slot = show(inCard("", `Log(["starting", "disk at 91%", "write failed"], ["INFO", "warn", "Error"], ["10:00:01", null, "10:00:09"])`));
    const log = await slot.findByRole("list", { name: "Log" });
    expect(Array.from(log.querySelectorAll("li")).map((l) => l.getAttribute("data-tone"))).toEqual(["info", "warning", "bad"]);
    expect(log.querySelectorAll("li")[2]!.textContent).toBe("10:00:09Errorwrite failed");
    expect(log.tabIndex).toBe(0); // a scrolling box the keyboard can reach
  });

  test("follows new lines only while the reader is at the end", async () => {
    const slot = show(inCard(`$more = false`, `Toggle($more, "More"), Log($more ? ["a", "b", "c", "d"] : ["a", "b", "c"])`));
    const log = await slot.findByRole("list", { name: "Log" });
    Object.defineProperties(log, { scrollHeight: { get: () => 500 }, clientHeight: { get: () => 100 } }); // jsdom lays nothing out
    const more = slot.getByRole("switch", { name: "More" });
    fireEvent.click(more);
    await waitFor(() => expect(log.querySelectorAll("li")).toHaveLength(4));
    expect(log.scrollTop).toBe(500); // at the end: follows
    log.scrollTop = 120; // scrolled up to read
    fireEvent.scroll(log);
    fireEvent.click(more);
    await waitFor(() => expect(log.querySelectorAll("li")).toHaveLength(3));
    expect(log.scrollTop).toBe(120); // left where the reader is
    log.scrollTop = 400; // back at the end
    fireEvent.scroll(log);
    fireEvent.click(more);
    await waitFor(() => expect(log.querySelectorAll("li")).toHaveLength(4));
    expect(log.scrollTop).toBe(500);
  });
});

describe("Collapsible", () => {
  test("folds what a Section holds; open false starts it closed", async () => {
    const slot = show(page("", `Collapsible("Raw numbers", [Row([Card("Inside", [Callout("Folded body")])])], false), Collapsible("Open one", [Callout("Shown body")])`));
    const closed = (await slot.findByText("Raw numbers")).closest("details")!;
    expect(closed.open).toBe(false);
    expect(closed.textContent).toContain("Folded body"); // rendered, only hidden until opened
    expect(slot.getByText("Open one").closest("details")!.open).toBe(true);
  });
});

describe("stat cards", () => {
  /** The number a sighted user sees (the counting one), not the screen-reader copy. */
  const visible = (el: Element) => el.querySelector('[aria-hidden="true"]')!.textContent;

  test("Counter counts up to its value, gives screen readers the final value at once, and never re-counts on a change", async () => {
    const slot = show(inCard(`$on = false`, `Toggle($on, "More"), Counter("Visits", $on ? 2000 : 1000, "number", "All studios")`));
    const counter = (await slot.findByText("All studios")).closest(".bbd-counter")!;
    expect(counter.querySelector(".bbd-hidden")!.textContent).toBe("1,000");
    await waitFor(() => expect(visible(counter)).toBe("1,000"), { timeout: 4000 }); // under 1 s; more on a busy computer
    fireEvent.click(slot.getByRole("switch", { name: "More" }));
    await waitFor(() => expect(counter.querySelector(".bbd-hidden")!.textContent).toBe("2,000"));
    expect(visible(counter)).toBe("2,000"); // straight to the new value
  });

  test("once the dashboard has settled, a number that mounts with its value (a refresh remounts content) shows it at once", async () => {
    const slot = show(inCard(`$on = false`, `Toggle($on, "Show"), $on ? Counter("Late", 5000, "number") : Empty("Hidden")`));
    await slot.findByText("Hidden");
    await waitFor(() => expect(slot.container.querySelector("[data-bbd-settled]")).toBeTruthy(), { timeout: 2500 });
    fireEvent.click(slot.getByRole("switch", { name: "Show" }));
    expect(visible((await slot.findByText("Late")).closest(".bbd-counter")!)).toBe("5,000");
  });

  test("under reduced motion a number shows its value at once", async () => {
    const reduce = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: query.includes("reduce"), media: query }) as MediaQueryList);
    try {
      const slot = show(inCard("", `Counter("Visits", 1234, "number")`));
      expect(visible((await slot.findByText("Visits")).closest(".bbd-counter")!)).toBe("1,234");
    } finally {
      reduce.mockRestore();
    }
  });

  test("SparkCard draws its values under the number, with the change coloured by goodWhen", async () => {
    const slot = show(inCard("", `SparkCard("Revenue", 110, [80, 95, 110], "currency", 100), SparkCard("Errors", 110, [1, 2], "number", 100, "down"), SparkCard("One", 5, [5])`));
    const [revenue, errors, one] = Array.from((await slot.findByText("Revenue")).closest(".openui-dashboard-card-body")!.querySelectorAll(".bbd-spark"));
    expect(revenue!.querySelector(".bbd-badge")!.textContent).toBe("+10.0%");
    expect(revenue!.querySelector(".bbd-badge")!.getAttribute("data-tone")).toBe("good");
    expect(errors!.querySelector(".bbd-badge")!.getAttribute("data-tone")).toBe("bad");
    expect(revenue!.querySelector(".bbd-spark-area")!.getAttribute("d")).toMatch(/^M/);
    expect(one!.querySelector("svg")).toBeNull(); // one point is no chart
  });

  test("Rings nest up to 4 rings with a legend; one ring shows its percent", async () => {
    const slot = show(inCard("", `Rings(["Move", "Exercise"], [250, 30], [500, 30], "number"), Rings(["Quota"], [3, 9], [4])`));
    const pair = await slot.findByRole("img", { name: "Move: 250 of 500 (50%); Exercise: 30 of 30 (100%)" });
    expect(pair.querySelectorAll(".bbd-ring-value")).toHaveLength(2);
    expect(slot.getByRole("img", { name: /^Quota:/ }).querySelector(".bbd-rings-number")!.textContent).toBe("75%");
  });

  test("LiquidGauge fills to its share and replays its wave on hover", async () => {
    const slot = show(inCard("", `LiquidGauge("Storage", 72, 100, "percent", "warning")`));
    const tank = await slot.findByRole("img", { name: "Storage: 72% of 100%" });
    expect(tank.getAttribute("data-tone")).toBe("warning");
    expect((tank.querySelector(".bbd-liquid-fill") as HTMLElement).style.transform).toBe("translateY(28%)");
    const wave = tank.querySelector(".bbd-liquid-wave");
    fireEvent.mouseEnter(tank);
    expect(tank.querySelector(".bbd-liquid-wave")).not.toBe(wave); // a new element plays its animation again
  });

  test("Bullet puts each row on its own scale, with the target tick and bands from the target", async () => {
    const slot = show(inCard("", `Bullet(["Revenue", "Profit"], [270, 22], [250, 26], "number", [50, 100])`));
    const rows = (await slot.findByText("Revenue")).closest("ul")!.querySelectorAll("li");
    const style = (row: Element, cls: string) => (row.querySelector(cls) as HTMLElement).style;
    expect(style(rows[0]!, ".bbd-bullet-bar").width).toBe("95.24%"); // 270 of 283.5
    expect(style(rows[1]!, ".bbd-bullet-target").left).toBe("95.24%"); // 26 of 27.3
    expect(rows[0]!.querySelectorAll(".bbd-bullet-range")).toHaveLength(2);
    expect(rows[1]!.textContent).toBe("Profit22 / 26");
  });

  test("Compare shows the change and a bar for each period; Meter fills its cells and says its value", async () => {
    const slot = show(inCard("", `Compare("Orders", 120, 100, "number", "up", "This week"), Meter("Quota", 8, 10, "number", 5, "down")`));
    const compare = (await slot.findByText("Orders")).closest(".bbd-compare")!;
    expect(compare.querySelector(".bbd-badge")!.textContent).toBe("+20.0%");
    expect(compare.textContent).toContain("This week");
    expect(compare.textContent).toContain("Before");
    const meter = slot.getByRole("meter", { name: "Quota" });
    expect(meter.getAttribute("aria-valuetext")).toBe("8 of 10");
    expect(meter.querySelectorAll(".bbd-meter-cell[data-on]")).toHaveLength(4);
    expect(meter.getAttribute("data-tone")).toBe("bad"); // fuller is worse with goodWhen down
  });

  test("Icon draws a named icon with its label", async () => {
    const slot = show(inCard("", `Icon("rocket", "Launch week", "info")`));
    const icon = (await slot.findByText("Launch week")).closest(".bbd-icon")!;
    expect(icon.getAttribute("data-tone")).toBe("info");
    expect(icon.querySelector("svg")).toBeTruthy();
  });
});

describe("more charts", () => {
  test("Sunburst and CirclePack size a hierarchy by its leaves and sum it up; a loop draws nothing", async () => {
    const tree = `["Web", "Search", "Social", "Ads", "Organic"], [null, "Web", "Web", "Search", "Search"], [0, 0, 300, 500, 200]`;
    const slot = show(inCard("", `Sunburst(${tree}, "number"), CirclePack(${tree}), Sunburst(["A", "B"], ["B", "A"], [1, 1])`));
    const [sun, packed] = await slot.findAllByRole("img", { name: "1,000 in all: Web 1,000" });
    expect(sun!.querySelectorAll(".bbd-sun-slice")).toHaveLength(5);
    expect(packed!.querySelectorAll(".bbd-pack-circle[data-leaf]")).toHaveLength(3);
    expect(slot.getByText("No hierarchy to draw.")).toBeTruthy();
  });

  test("Chord draws a ribbon per flow and an arc per group", async () => {
    const slot = show(inCard("", `Chord(["Sales", "Support", "Sales"], ["Support", "Product", "Sales"], [10, 5, 3])`));
    const chart = await slot.findByRole("img", { name: "Sales to Support: 10; Support to Product: 5" }); // a flow to itself is dropped
    expect(chart.querySelectorAll(".bbd-chord-ribbon")).toHaveLength(2);
    expect(chart.querySelectorAll(".bbd-chord-group")).toHaveLength(3);
  });

  test("Bump ranks scores each period, highest first or, with lowerIsBetter, lowest", async () => {
    const slot = show(inCard("", `Bump(["W1", "W2"], [Series("Ana", [5, 9]), Series("Ben", [7, 3])]), Bump(["W1", "W2"], [Series("Cy", [5, 9]), Series("Di", [7, 3])], true)`));
    expect(await slot.findByRole("img", { name: "Ana: W1 #2, W2 #1; Ben: W1 #1, W2 #2" })).toBeTruthy();
    expect(slot.getByRole("img", { name: "Cy: W1 #1, W2 #2; Di: W1 #2, W2 #1" })).toBeTruthy();
  });

  test("Streamgraph, Ridgeline and Rose draw a layer, ridge or wedge each", async () => {
    const slot = show(inCard("", `Streamgraph(["a", "b", "c"], [Series("x", [1, 2, 3]), Series("y", [3, 2, 1])]), Ridgeline(["a", "b"], [Series("Mon", [1, 4]), Series("Tue", [2, 2]), Series("Wed", [0, 1])]), Rose(["N", "E", "S", "W"], [1, 4, 9, 16])`));
    await slot.findByText("Mon");
    const body = slot.container;
    expect(body.querySelectorAll(".bbd-stream-layer")).toHaveLength(2);
    expect(body.querySelectorAll(".bbd-ridge-area")).toHaveLength(3);
    expect(body.querySelectorAll(".bbd-rose-wedge")).toHaveLength(4);
  });

  test("Waffle shares out exactly 100 cells by largest remainder, as squares or icons", async () => {
    expect(hundredths([1, 1, 1])).toEqual([34, 33, 33]);
    expect(hundredths([0, 0])).toEqual([0, 0]);
    const slot = show(inCard("", `Waffle(["Mobile", "Desktop"], [2, 1]), Waffle(["Yes", "No"], [7, 3], "number", "user")`));
    const [squares, icons] = await slot.findAllByRole("img");
    expect(squares!.getAttribute("aria-label")).toBe("Mobile 67%, Desktop 33%");
    expect(squares!.querySelectorAll(".bbd-waffle-cell")).toHaveLength(100);
    expect(icons!.querySelectorAll(".bbd-waffle-cell svg")).toHaveLength(100);
  });

  test("Candlestick colours rising candles good and falling ones bad, and skips incomplete ones", async () => {
    const slot = show(inCard("", `Candlestick(["Mon", "Tue", "Wed"], [10, 12, null], [13, 12.5, 4], [9, 10, 3], [12, 10.5, 4], "number")`));
    await slot.findByText("Mon");
    const chart = slot.container.querySelector(".bbd-plot svg")!;
    expect(chart.getAttribute("aria-label")).toBe("From 10 to 11; low 9, high 13"); // "number" rounds from 10 up
    expect(Array.from(chart.querySelectorAll(".bbd-candle")).map((c) => c.getAttribute("data-tone"))).toEqual(["good", "bad"]);
  });

  test("Network lays the same data out the same way every time, and colours nodes by group", async () => {
    expect(settle(4, [[0, 1], [1, 2], [2, 3]])).toEqual(settle(4, [[0, 1], [1, 2], [2, 3]]));
    const slot = show(inCard("", `Network(["web", "api", "api"], ["api", "db", "queue"], [5, 10, 1], ["edge", "core", "core"])`));
    const chart = await slot.findByRole("img", { name: "4 nodes, 3 links: web to api, api to db, api to queue" });
    expect(chart.querySelectorAll(".bbd-net-node")).toHaveLength(4);
    expect(chart.querySelector(".bbd-net-node")!.getAttribute("data-series")).toBe("1");
    expect(slot.getByText("core")).toBeTruthy(); // the legend
  });
});

describe("people and content", () => {
  test("People shows initials avatars with name, role and status; stack overlaps 6 and counts the rest", async () => {
    const slot = show(inCard("", `People(["Ines Duarte", "mei"], ["Lead"], ["good"]), People(["A B", "C D", "E F", "G H", "I J", "K L", "M N", "O P"], null, null, "stack")`));
    const ines = (await slot.findByText("Ines Duarte")).closest("li")!;
    expect(ines.querySelector(".bbd-avatar")!.firstChild!.textContent).toBe("ID");
    expect(ines.querySelector(".bbd-avatar-status")!.getAttribute("data-tone")).toBe("good");
    expect(slot.getByText("ME")).toBeTruthy();
    const stack = slot.getByRole("list", { name: "A B, C D, E F, G H, I J, K L, M N, O P" });
    expect(stack.querySelectorAll('[role="listitem"]')).toHaveLength(6);
    expect(stack.textContent).toContain("+2");
  });

  test("Podium puts 2nd, 1st and 3rd on the stage and the rest below", async () => {
    const slot = show(inCard("", `Podium(["Ana", "Ben", "Cy", "Di", "Ed"], [3, 9, 5, 1, 7], "number")`));
    const stage = await slot.findByRole("list", { name: "Top three" });
    expect(Array.from(stage.querySelectorAll(".bbd-podium-name")).map((n) => n.textContent)).toEqual(["Ed", "Ben", "Cy"]);
    expect(Array.from(slot.container.querySelectorAll(".bbd-podium-restname")).map((n) => n.textContent)).toEqual(["Ana", "Di"]);
  });

  test("Agenda shows the given month from Monday, marks event days and lists that month's events", async () => {
    const slot = show(inCard("", `Agenda(["2026-03-02", "2026-03-02", "2026-03-18", "2026-04-01"], ["Kick-off", "Review", "Launch", "Later"], ["info", "warning", "good", null], "2026-03")`));
    const grid = await slot.findByRole("grid", { name: "March 2026" });
    expect(grid.querySelectorAll(".bbd-agenda-day")).toHaveLength(31);
    expect(grid.querySelector('[aria-label="2: Kick-off, Review"]')!.querySelectorAll(".bbd-agenda-dots > span")).toHaveLength(2);
    expect(Array.from(slot.container.querySelectorAll(".bbd-agenda-list li")).map((l) => l.textContent)).toEqual(["Mar 2Kick-off", "Mar 2Review", "Mar 18Launch"]);
  });

  test("Hero, Quote and Tiles go straight in a Section; Tiles count up, show icons and changes, and keep text values", async () => {
    const slot = show(page("", `Hero("Q3 review", "All regions", "On track", "good", "rocket"), Quote("Fast setup.", "Priya N.", "Survey"), Tiles(["Orders", "Plan"], [120, "Pro"], ["cart", null], "number", [100])`));
    expect((await slot.findByText("Q3 review")).closest(".bbd-hero")!.querySelector(".bbd-badge")!.textContent).toBe("On track");
    expect(slot.getByText("Fast setup.").tagName).toBe("BLOCKQUOTE");
    const [orders, plan] = Array.from(slot.container.querySelectorAll(".bbd-tile"));
    expect(orders!.querySelector("svg")).toBeTruthy();
    expect(orders!.querySelector(".bbd-badge")!.textContent).toBe("+20.0%");
    expect(plan!.querySelector(".bbd-tile-value")!.textContent).toBe("Pro");
  });

  test("Timeline with people is an activity feed: an avatar and the name per event", async () => {
    const slot = show(inCard("", `Timeline(["10:42"], ["closed a deal"], null, ["good"], ["Ines Duarte"])`));
    const event = (await slot.findByText("closed a deal")).closest("li")!;
    expect(event.querySelector(".bbd-avatar")!.firstChild!.textContent).toBe("ID");
    expect(event.querySelector(".bbd-timeline-title")!.textContent).toBe("Ines Duarte closed a deal");
  });
});

describe("elements: Box and Text", () => {
  test("classes get the bbu- prefix (never bb's own), vars become CSS variables with nothing that loads, Text formats numbers", async () => {
    const slot = show(`root = Dashboard([s])\ns = Section("S", [Box("tile fixed inset-0 Bad!", [Text("pct", 42, "percent"), Text("name", "Court 1")], null, null, {w: "42%", n: 3, bg: "url(https://example.com/x)", "bad name": "1px"})])`);
    const pct = await slot.findByText("42%");
    expect(pct.className).toBe("bbu-pct");
    const box = pct.parentElement!;
    expect(box.className).toBe("bbu-tile bbu-fixed bbu-inset-0"); // "Bad!" is not a class name and is left out
    expect([box.style.getPropertyValue("--w"), box.style.getPropertyValue("--n"), box.style.getPropertyValue("--bg")]).toEqual(["42%", "3", ""]);
    expect(box.getAttribute("role")).toBeNull(); // not a choice without pick and value
  });

  test("with pick and value a Box is a choice: a click writes the value, a second clears it, the chosen one is marked", async () => {
    const slot = show(page("$picked = null", `Box("court", [Text("name", "Court 1")], $picked, "c1"), Box("court", [Text("name", "Court 2")], $picked, "c2")`, "$picked"));
    const [one, two] = (await slot.findAllByRole("button", { name: /Court/ })) as HTMLElement[];
    fireEvent.click(two!);
    expect(readout(slot)).toBe("c2");
    expect([one!.hasAttribute("data-picked"), two!.getAttribute("aria-pressed")]).toEqual([false, "true"]);
    fireEvent.keyDown(two!, { key: "Enter" });
    expect(readout(slot)).toBe("—"); // cleared
  });
});

describe("layout: Card looks and Bento", () => {
  test("horizontal Bars with a long label carry the marker that keeps their row stacked on a narrow panel; short or vertical ones do not", async () => {
    const bars = (labels: string, orientation = "") => `root = Dashboard([s])\ns = Section("S", [Row([Card("A", [Bars(${labels}, [Series("N", [3, 2])]${orientation})], "two-thirds"), Card("B", [Stat(4)], "third")])])`;
    for (const [program, marked] of [
      [bars(`["Holiday Lighthouse Blend", "Decaf"]`), 1],
      [bars(`["Blend", "Decaf"]`), 0],
      [bars(`["Holiday Lighthouse Blend", "Decaf"]`, `, null, "vertical"`), 0],
    ] as const) {
      const slot = show(program);
      await slot.findByText("A");
      expect(slot.container.querySelectorAll(".bbd-long-labels")).toHaveLength(marked);
      slot.unmount();
    }
  });
  test("a Card's look is a hidden marker in its body, which the styles find; without one the card is the library's", async () => {
    const slot = show(page("", `Row([Card("Plain", [Stat(1)]), Card("Glowing", [Stat(2)], "half", null, null, "glow")])`));
    const glowing = await slot.findByRole("region", { name: "Glowing" });
    const marker = glowing.querySelector(".openui-dashboard-card-body .bbd-look")!;
    expect(marker.getAttribute("data-look")).toBe("glow");
    expect((marker as HTMLElement).hidden).toBe(true);
    expect(slot.getByRole("region", { name: "Plain" }).querySelector(".bbd-look")).toBeNull();
  });

  test("Bento puts each card in a cell spanning its columns and rows, with the row height its card sizes from", async () => {
    const slot = show(page("", `Bento([Card("Big", [Stat(1)]), Card("Small", [Stat(2)]), Card("Odd", [Stat(3)])], ["2x2", "1x1", "9x9"])`));
    await slot.findByRole("region", { name: "Big" });
    const cells = Array.from(slot.container.querySelectorAll<HTMLElement>(".bbd-bento > .bbd-bento-cell"));
    expect(cells.map((c) => [c.dataset.cols, c.style.gridRow, c.style.getPropertyValue("--openui-dashboard-row-h")])).toEqual([
      ["2", "span 2", "312px"],
      ["1", "span 1", "150px"],
      ["1", "span 1", "150px"], // a span it cannot read is 1x1
    ]);
    expect(cells[0]!.classList.contains("openui-dashboard-cell")).toBe(true);
  });
});
