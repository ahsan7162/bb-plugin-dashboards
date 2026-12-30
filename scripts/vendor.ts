// Writes vendor/dashboard-library.mjs: OpenUI's dashboard library as published, in one file, with the PATCHES below.
// Everything else it uses (react-lang, recharts, the maps) stays an import of the installed package. Run
// `npm run vendor` after upgrading @openuidev/dashboard-library; a patch that no longer fits stops it.
// scripts/vendor.test.ts fails while the file is not what this writes.
import { readFileSync, writeFileSync } from "node:fs";
import { build } from "vite";

const PACKAGE = new URL("../node_modules/@openuidev/dashboard-library/", import.meta.url);
export const TARGET = new URL("../vendor/dashboard-library.mjs", import.meta.url);

/** Each `find` is in its file exactly once. */
const PATCHES: { file: string; why: string; find: string; replace: string }[] = [
  {
    file: "components/shared/States/States.mjs",
    why: "At rest: the same three places as while refreshing, so React keeps a card's content (a table's sort and page, focus) through a refresh.",
    find: `if (!state) return /* @__PURE__ */ jsx(Fragment$1, { children });`,
    replace: `if (!state || state === "old") return /* @__PURE__ */ jsxs(Fragment$1, { children: [children, null, null] });`,
  },
  {
    file: "components/shared/States/States.mjs",
    why: "While refreshing: no element around the content, which would mount it again and hide it from the styles that expect it straight in the card.",
    find: `if (state === "refreshing") return /* @__PURE__ */ jsxs("div", {
		className: "openui-dashboard-state",
		"data-state": "refreshing",
		"data-compact": compact ? "" : void 0,
		"aria-busy": true,
		children: [`,
    replace: `if (state === "refreshing") return /* @__PURE__ */ jsxs(Fragment$1, {
		children: [`,
  },
  {
    file: "components/structure/Card/Card.mjs",
    why: "A card whose data is out of date says so, for styles.css to fade it.",
    find: `		"aria-label": title,
		children: [`,
    replace: `		"aria-label": title,
		"data-old": override === "old" ? "" : void 0,
		children: [`,
  },
  {
    file: "components/metrics/Kpi/Kpi.mjs",
    why: "The same for a number.",
    find: `		"aria-label": props.label,
		children: [`,
    replace: `		"aria-label": props.label,
		"data-old": override === "old" ? "" : void 0,
		children: [`,
  },
  {
    file: "shared/viewState.mjs",
    why: "The part's state can be set from outside (a Kpi whose source has not answered).",
    find: `export { RefreshingContext, STATE_COPY, useViewState };`,
    replace: `export { RefreshingContext, STATE_COPY, ViewStateContext, useViewState };`,
  },
  {
    file: "components/metrics/Kpis/Kpis.mjs",
    why: "On a phone, tiles go two across instead of one, so the first chart is on the first screen (styles.css hides their sparklines there).",
    find: `Math.max(1, Math.min(MAX_PER_ROW, Math.floor(el.clientWidth / MIN_TILE)))`,
    replace: `Math.max(el.clientWidth >= 260 ? 2 : 1, Math.min(MAX_PER_ROW, Math.floor(el.clientWidth / MIN_TILE)))`,
  },
  {
    file: "components/tables/Table/Table.mjs",
    why: "Whether a column holds dates is worked out once per column, not for every cell: the time grew with the square of the rows.",
    find: `function isDateColumn(column) {`,
    replace: `const dateColumns = /* @__PURE__ */ new WeakMap();
function isDateColumn(column) {
	let dates = dateColumns.get(column);
	if (dates === void 0) dateColumns.set(column, dates = holdsDates(column));
	return dates;
}
function holdsDates(column) {`,
  },
];

/** Added to what the library exports, for ui/edit.tsx: the state a part is drawn in, over the one it works out itself. */
const EXPORTS = `\nexport { ViewStateContext } from "./shared/viewState.mjs";`;

/** The patched library as one ES module. */
export async function vendored(): Promise<string> {
  const { version } = JSON.parse(readFileSync(new URL("package.json", PACKAGE), "utf8")) as { version: string };
  const left = new Set(PATCHES);
  const result = await build({
    configFile: false,
    logLevel: "error",
    plugins: [
      {
        name: "patches",
        transform(code, id) {
          let out = code.replaceAll("\r\n", "\n").replace(/\n?\/\/# sourceMappingURL=.*$/m, "").replace(/^"use client";\n/, "");
          for (const patch of PATCHES.filter((p) => id.endsWith(`/dist/${p.file}`))) {
            if (out.split(patch.find).length !== 2) throw new Error(`${patch.file}: this patch no longer fits. ${patch.why}`);
            out = out.replace(patch.find, () => patch.replace);
            left.delete(patch);
          }
          return id.endsWith("/dist/index.mjs") ? out + EXPORTS : out;
        },
      },
    ],
    build: {
      write: false,
      minify: false,
      target: "esnext",
      lib: { entry: new URL("dist/index.mjs", PACKAGE).pathname, formats: ["es"] },
      rolldownOptions: { external: (id) => !/^[./]/.test(id) },
    },
  });
  if (left.size > 0) throw new Error(`Never applied: ${[...left].map((p) => p.file).join(", ")}`);
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => ("output" in r ? r.output : []));
  if (outputs.length !== 1 || outputs[0]!.type !== "chunk") throw new Error(`Expected one file, got ${outputs.map((o) => o.fileName).join(", ")}`);
  return `// Generated by scripts/vendor.ts: @openuidev/dashboard-library ${version} (MIT, https://github.com/thesysdev/openui) with this plugin's patches. Don't edit.\n${outputs[0]!.code}`;
}

if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(TARGET, await vendored());
