// @vitest-environment jsdom
// A dashboard's own CSS: parsed on its own, scoped to its content, renamed keyframes, nothing that loads.
import { expect, test } from "vitest";
import { cssProblems } from "../server/theme";
import { scopedCss } from "./css";

const ID = "0123456789ab";
const SCOPE = `@scope ([data-bbd-css="${ID}"])`;
/** The part before the reduced-motion block: keyframes, then the one scoped block. */
const main = (out: string) => out.slice(0, out.indexOf("@media (prefers-reduced-motion"));

test("every rule lands inside the dashboard's @scope, a stray } breaks nothing out", () => {
  const out = scopedCss("} body { display: none } .bib { color: red } @media (min-width: 600px) { .bib { color: blue } }", ID);
  // The parser drops the stray } with the rule it swallowed; what is left is one scoped block, nothing outside it.
  expect(main(out)).toBe(`${SCOPE}{.bib { color: red; }@media (min-width: 600px){.bib { color: blue; }}}`);
  const plain = scopedCss("body { display: none }", ID); // a rule for bb's page is kept only inside the scope, where it finds nothing
  expect(main(plain)).toBe(`${SCOPE}{body { display: none; }}`);
  expect(out).toContain(`@media (prefers-reduced-motion: reduce){${SCOPE}{*,*::before,*::after{animation:none!important;transition:none!important}}}`);
});

test("keyframes are renamed for the dashboard at any depth, and the animations that use them follow", () => {
  const out = scopedCss("@keyframes enter { to { opacity: 0 } } @media (min-width: 1px) { @keyframes spin { to { opacity: 1 } } } .a { animation: enter 1s } .b { animation-name: spin, fade }", ID);
  expect(out).toContain(`@keyframes bbu-${ID}-enter{`);
  expect(out).toContain(`@keyframes bbu-${ID}-spin{`);
  expect(out).not.toMatch(/@keyframes (enter|spin)\b/); // never a global name that could replace bb's
  expect(out).toContain(`bbu-${ID}-enter`);
  expect(out).toMatch(new RegExp(`animation-name: bbu-${ID}-spin, fade`));
});

test("global at-rules are dropped, and anything that loads empties it all, even behind an escape", () => {
  const out = scopedCss("@font-face { font-family: x } @layer a { .x { color: red } } @property --x { syntax: '*' } .ok { color: green }", ID);
  expect(out).not.toMatch(/@font-face|@layer|@property/);
  expect(out).toContain(".ok { color: green; }");
  expect(scopedCss(".a { background: u\\72l(https://example.com/x.png) }", ID)).toBe("");
  expect(scopedCss(".a { color: red }", "not-an-id")).toBe("");
});

test("the server refuses what loads, escapes, < and global at-rules, with a sentence each", () => {
  expect(cssProblems(".a { color: red } @media (min-width: 1px) { .b { color: blue } } @keyframes k { to { opacity: 1 } }")).toEqual([]);
  expect(cssProblems(".a { background: url(x.png) }")[0]).toMatch(/^nothing that loads/);
  expect(cssProblems(".a { background: image-set('x' 1x) }")[0]).toMatch(/^nothing that loads/);
  expect(cssProblems(".a { background: u\\72l(x) }")).toEqual(["no backslash: escapes could hide what the CSS loads"]);
  expect(cssProblems("</style><script>")).toContain("no <");
  expect(cssProblems("@import 'x'; @font-face { } @layer a;")).toEqual(["only @media, @container, @supports and @keyframes; not @import, @font-face, @layer"]);
});
