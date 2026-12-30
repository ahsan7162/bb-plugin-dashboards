// What `bb plugin build` wrote (npm test builds first): a production app bundle with no OpenUI
// devtools, no katex fonts, no network calls and no MCP client; React from bb, not bundled; no React on
// the server, which bundles the MCP SDK (the one dependency added for connections); a host entry that only watches files.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (file: string) => readFileSync(new URL(`./dist/${file}`, import.meta.url), "utf8");

const meta = () => JSON.parse(read("app.meta.json")) as { chunks: string[]; entryChunks: string[]; runtimeSlots: string[]; chunkRuntimeSlots: string[] };
/** What bb runs when it starts, for everyone: app.js and the chunks it imports. It downloads the other chunks after that, without running them. */
const atStart = () => ["app.js", ...meta().entryChunks].map(read).join("\n");
/** The chunk that draws a dashboard, loaded when one is shown. */
const panel = () => meta().chunks.map(read).find((chunk) => chunk.includes("Try fetching the data again"))!;

test("what bb runs at startup is the card and the slots, not what draws a dashboard", () => {
  expect(atStart().length).toBeLessThan(40_000); // it was 1.35 MB
  expect(atStart()).not.toContain("Try fetching the data again");
  expect(meta().entryChunks.length).toBeLessThan(5);
});

test("app bundle", () => {
  const app = atStart() + panel();
  expect(app).not.toMatch(/devtools|cdn\.jsdelivr\.net/); // react-lang's development mode loads devtools from a CDN
  expect(app).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|new WebSocket|EventSource/);
  expect(app + read("app.css")).not.toMatch(/KaTeX_/);
  expect(app + read("app.css")).not.toMatch(/data:font/); // bundled typefaces load in chunks of their own, only when a dashboard names one
  expect([...meta().runtimeSlots, ...meta().chunkRuntimeSlots]).toEqual(expect.arrayContaining(["react", "reactDom"])); // from bb, not bundled
  expect(app).not.toMatch(/notifications\/initialized|modelcontextprotocol/);
  // One copy of the dashboard library, the patched one (vendor/): a second one's contexts would not reach the first's cards.
  expect(meta().chunks.map(read).join().match(/Try fetching the data again/g)).toHaveLength(1);
});

test("app chunks: only what a dashboard can load, not a file per icon or code language", () => {
  // OpenUI's react-components brings those; stubs/ and package.json's overrides leave them out. Without them it is over 4,000.
  expect(meta().chunks.length).toBeLessThan(20);
});

test("server bundle", () => {
  const server = read("server.js");
  expect(server).not.toMatch(/from\s*"react|require\("react/);
  // Two direct fetch( calls: lang-core's parser carries usage telemetry that runs only with
  // OPENUI_RUNTIME_TELEMETRY_ENABLED set (and neither DO_NOT_TRACK nor OPENUI_TELEMETRY_DISABLED), and the
  // plugin's api source GETs a path under the address of a web API connection the user added.
  expect(server.match(/fetch\(/g)).toHaveLength(2);
  expect(server).toMatch(/method: ?"GET",.{0,40}redirect: ?"error"/); // the api source's one request: a GET that follows no redirect
  expect(server).toContain("OPENUI_RUNTIME_TELEMETRY_ENABLED");
  // The MCP SDK is bundled: its client handshake and its streamable HTTP transport, whose fetch calls
  // (written as `(this._fetch??fetch)(`) reach only a web connection's own address. Its OAuth code is
  // bundled too but runs only with an auth provider, which the plugin never passes.
  expect(server).toContain("notifications/initialized");
  expect(server).toContain("Streamable HTTP error");
});

test("host bundle: only the watcher, with no network call and no React", () => {
  const host = read("host.js");
  expect(host).not.toMatch(/fetch\(|XMLHttpRequest|new WebSocket|child_process|from\s*"react|require\("react/);
  expect(host).toContain("experimental_watch");
  expect(JSON.parse(read("host.meta.json"))).toMatchObject({ sdkVersion: expect.any(String) });
});

test("the store page fits what bb's store takes", () => {
  expect(readFileSync(new URL("./PLUGIN_OVERVIEW.md", import.meta.url), "utf8").length).toBeLessThan(4_000);
});
