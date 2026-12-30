// What `bb plugin build` wrote (npm test builds first): a production app bundle with no OpenUI
// devtools, no katex fonts, no network calls and no MCP client; React from bb, not bundled; no React on
// the server, which bundles the MCP SDK (the one dependency added for connections); a host entry that only watches files.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (file: string) => readFileSync(new URL(`./dist/${file}`, import.meta.url), "utf8");

test("app bundle", () => {
  const app = read("app.js");
  expect(app).not.toMatch(/devtools|cdn\.jsdelivr\.net/); // react-lang's development mode loads devtools from a CDN
  expect(app).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|new WebSocket|EventSource/);
  expect(app + read("app.css")).not.toMatch(/KaTeX_/);
  expect(app + read("app.css")).not.toMatch(/data:font/); // bundled typefaces load in chunks of their own, only when a dashboard names one
  expect(JSON.parse(read("app.meta.json")).runtimeSlots).toEqual(expect.arrayContaining(["react", "reactDom"]));
  expect(app).not.toMatch(/notifications\/initialized|modelcontextprotocol/);
  // One copy of the dashboard library, the patched one (vendor/): a second one's contexts would not reach the first's cards.
  expect(app.match(/Try fetching the data again/g)).toHaveLength(1);
});

test("app chunks: only what a dashboard can load, not a file per icon or code language", () => {
  // OpenUI's react-components brings those; stubs/ and package.json's overrides leave them out. Without them it is over 4,000.
  const { chunks, entryChunks } = JSON.parse(read("app.meta.json")) as { chunks: string[]; entryChunks: string[] };
  expect(chunks.length).toBeLessThan(20);
  expect(entryChunks.length).toBeLessThan(5);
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
