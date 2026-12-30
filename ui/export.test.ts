// @vitest-environment jsdom
// The static snapshot: the rendered markup and the page's styles, with nothing that runs or loads.
import { afterEach, expect, test } from "vitest";
import { fileName, snapshotHtml } from "./export";

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("class");
});

test("copies the markup and the page's styles, under the title and a note", () => {
  document.documentElement.className = "dark";
  document.head.innerHTML = `<style>:root { --background: #111; } .card { color: red; background: url(https://example.com/x.png); }</style>`;
  document.body.innerHTML = `<div id="view" style="display: contents; --openui-accent: var(--primary)"><section class="card">Orders <b>42</b></section></div>`;
  const html = snapshotHtml(document.getElementById("view")!, "Shop <orders>", "Version 3, a snapshot.");
  expect(html).toMatch(/^<!doctype html>\n<html lang="en" class="dark"/);
  expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`);
  expect(html).toContain("<title>Shop &lt;orders&gt;</title>");
  expect(html).toContain("Version 3, a snapshot.");
  expect(html).toContain(`<section class="card">Orders <b>42</b></section>`);
  expect(html).toContain("--background: #111");
  expect(html).toContain("--openui-accent: var(--primary)");
  expect(html).not.toContain("example.com"); // a remote url() in a rule becomes none
  expect(html).toMatch(/@media print \{[^]*animation: none !important[^]*break-inside: avoid/); // the whole of it on paper; looked at as a PDF from Chrome
});

test("leaves out everything that runs or loads: scripts, frames, remote images, handlers, javascript: links", () => {
  document.body.innerHTML = `<div id="view">
    <script>alert(1)</script>
    <iframe srcdoc="<p>free</p>" sandbox="allow-scripts"></iframe>
    <img src="https://tracker.example.com/p.gif" alt="remote"><img src="data:image/png;base64,AAAA" alt="inline">
    <svg><image href="https://example.com/i.png"></image></svg>
    <a href="javascript:alert(1)">bad</a><a href="https://example.com/ok">ok</a>
    <button onclick="alert(1)">Go</button>
    <div style="background-image: url('https://example.com/bg.png')" inert>styled</div>
    <link rel="stylesheet" href="https://example.com/x.css">
  </div>`;
  const html = snapshotHtml(document.getElementById("view")!, "Shop", "note");
  expect(html).not.toMatch(/<script|<iframe|<link|onclick|javascript:|tracker\.example|bg\.png|i\.png|inert/);
  expect(html).toContain("[Free content (a Frame) is not included in a snapshot.]");
  expect(html).toContain(`<img src="data:image/png;base64,AAAA" alt="inline">`);
  expect(html).toContain(`<img alt="remote">`);
  expect(html).toContain(`<a href="https://example.com/ok">ok</a>`); // a link loads nothing until clicked
  expect(html).toContain("<button>Go</button>");
});

test("names the file after the title and version", () => {
  expect(fileName("Corner shop: orders!", 3)).toBe("corner-shop-orders-v3.html");
  expect(fileName("☕", 1)).toBe("dashboard-v1.html");
});
