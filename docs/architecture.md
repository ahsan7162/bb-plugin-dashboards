# Architecture

bb Dashboards has two halves. The server half runs inside bb's server: it holds the agent tools, the save check, the plugin's SQLite database, the source readers, the MCP client and the script runner, and it talks to the operating system's secure store. The browser half runs in bb's window: it draws the card in a reply, the dashboard in a side-panel tab and the Dashboards page, renders programs with OpenUI's React renderer, and asks the server for data through one function, `source_run`. The two halves share a few constants and nothing else. Some server files are generated from the browser's component library. This page describes each part, the rendering path, realtime updates, the generated files and the repository layout.

## Overview

```mermaid
flowchart LR
  U["You"] -->|"prompt"| A["Agent"]
  A -->|"dashboard_save, dashboard_get, dashboard_list, dashboard_sources"| S["Plugin server"]
  S --> DB[("Plugin database")]
  S --> K[("OS secure store")]
  S -->|"realtime notice"| P["Side panel or Dashboards page"]
  P -->|"RPC: read, source_run, ..."| S
  S --> B["bb: files, Git, pull request status"]
  S --> M["MCP connections, read-only tools"]
  S --> X["Approved scripts"]
  P -->|"AskAgent, agent refresh, Edit mode"| A
```

## Server

| File | What it does |
| --- | --- |
| `server.ts` | The plugin factory: opens the store, the secure store, connections and scripts, registers the agent tools and the RPC functions the browser calls, and refuses other plugins on every function. |
| `server/tools.ts` | The four agent tools and the agent configuration that offers them and the skill in every thread. |
| `server/validate.ts` | The save check on a whole program. |
| `server/store.ts` | The plugin's SQLite database and its migrations (append-only); keeps the newest 100 versions of each dashboard. |
| `server/theme.ts` | The shape of a dashboard's theme. |
| `server/sources.ts` | Source declarations and their arguments, the file, git and pull request readers, the CSV parser, and the source help the agent reads. |
| `server/run.ts` | `source_run`: looks up the declaration, checks arguments, applies the refresh floor, the cache and the rate limit, and sends the run to the right reader. |
| `server/background.ts` | What happens while a dashboard is closed: the timer that reads its unattended sources, the limits and their notifications, and the numbers for its card and the home page. |
| `server/headline.ts` | A dashboard's first numbers, worked out from its program and its sources' last answers without drawing it. |
| `ast.ts`, `format.ts` | Reading a parsed program, and numbers as text: used by both halves. |
| `server/connections.ts` | The plugin's MCP and web API connections: records, secrets, open clients, the read-only filter, and the `api` source's GET. |
| `server/watch.ts` | File watching for open views: asks the host entry to watch a version's file sources, and on a change drops their cached answers and pings the views. |
| `server/watch-contract.ts` | The contract between the server and the host entry: `watch`, `unwatch` and the `changed` signal. |
| `host.ts` | The host entry (`bb.host`), run by bb's daemon on the machine that holds the files: watches the folders through the daemon's native watcher and signals a change. Each watch ends after 10 minutes unless the open view renews it. |
| `server/mcp.ts` | The MCP client side: starting a local server with an exact environment, reaching a web server, listing tools, reading results. |
| `server/discover.ts` | "Find existing servers" and importing one. |
| `server/secrets.ts` | The secure store through each system's own tool. |
| `server/stored-secrets.ts` | Routes each secret to its original store and commits encrypted values and markers together. |
| `server/scripts.ts` | Script approvals, script secrets and the script runner. |
| `server/generated.ts` | Generated: the parser schema, the guide, topics, signatures and theme token names. |
| `shared.ts` | Constants used by both halves: realtime channel names, the card's block language, the script refresh floor, the id check and the font choices. It imports nothing. |

The server imports only `server/generated.ts`, `ast.ts`, `format.ts` and OpenUI's `@openuidev/lang-core` from the component side, so it never loads React.

RPC functions (36): `read`, `card`, `home`, `source_last`, `watching`, `background_set`, `alert_add`, `alert_remove`, `alerts_firing`, `list`, `rename`, `favourite`, `duplicate`, `look_add`, `delete`, `undelete`, `delete_forever`, `restore`, `save_by_hand`, `source_run`, `files_watch`, `files_unwatch`, `scripts`, `script_approve`, `script_withdraw`, `script_secret`, `connections_list`, `encrypted_secrets_reset`, `connection_add`, `connection_edit`, `connection_secret`, `connection_check`, `connection_confirm`, `connection_remove`, `discover`, `discover_import`. Each checks its input with a strict schema. Who may call which is in [security-and-privacy.md](security-and-privacy.md#who-can-call-the-plugins-functions).

## Browser

| File | What it does |
| --- | --- |
| `app.tsx` | Registers the surfaces: the side-panel tab, the renderer for `bb-dashboard` blocks, the Dashboards page with its badge, and the section on bb's home page. bb runs it at startup, so it holds only these, the card and the home section (about 20 KB). What draws a dashboard is in files of its own: bb downloads them in the background right after startup, and they run when a dashboard is first shown, or while bb is idle once a card is on screen. |
| `ui/places.ts` | The tab's and the page's names, and how their code loads. |
| `ui/card.tsx` | The card in a reply: the dashboard's title, its first numbers (`ui/headlines.tsx`) and "Open in side panel". If bb declines to open the panel, it points to the Dashboards page. |
| `ui/panel.tsx` | One dashboard's view, shared by the tab and the page: loading, the version list and restoring, theme layers, remembered choices, the two actions a program may raise, script notices and the header controls. |
| `ui/home.tsx` | The section on bb's home page and the sidebar badge. |
| `ui/kit.tsx`, `ui/chrome.css` | The plugin's own controls, which look and move like those of its sibling plugins: buttons, a popup under its button, a styled `<select>`, a switch between a few, a number field, tips, notes and empty places. Classes start with `bbd-ui-`, so they never meet a dashboard's own parts. The chat card and the home section use the classes alone, because bb runs those when it starts. |
| `ui/watch.tsx` | The bell: the timer while closed, and the limits. |
| `ui/live.tsx` | Live data: one function per declared source, the last known answer while the first one is on its way, the pause while the tab is hidden, and the re-run hook. |
| `ui/answers.tsx` | What no source has answered yet: works out from the parsed program which values depend on it, and leaves them out at the root. |
| `ui/library.tsx` | The component library: OpenUI's dashboard library extended with the plugin's own components. |
| `ui/components/` | The plugin's 59 components, its Card with a look, and their styles. |
| `ui/gallery.tsx` | The Dashboards page: the wall of dashboards, and the switch to its other sections. |
| `ui/mini.tsx` | A dashboard's miniature on that wall: its own program and look, scaled down and still. It asks only `source_last`, never `source_run`, and is drawn only while on or near the screen. |
| `ui/worn.ts` | What a dashboard wears (its theme over bb's colours) and what its program declares, for the view and the miniature. |
| `ui/looks.tsx`, `looks/` | The samples of the Looks section, each a program and a theme with invented data. |
| `ui/numbers.ts`, `ui/picture.ts` | A card's numbers as a table and as CSV, and the card as a PNG; `ui/components/cardtools.tsx` offers them. |
| `ui/changes.ts` | What one version changed from another, in words. |
| `ui/starters.ts` | The prompts to start from, on that page. |
| `ui/connections.tsx` | The Connections section. |
| `ui/scripts.tsx`, `ui/flags.ts` | The approval dialog, its flagged-line patterns, script notices and the "Runs a script" badge. |
| `ui/colours.tsx` | The viewer's Colours control and its colour maths. |
| `ui/edit.tsx` | Edit mode: finding parts, placing them in the program, changing them by hand, and the change message. |
| `ui/restyle.tsx`, `parts.ts` | Edit mode's grips and text controls; the sizes and text styles they give (`theme.parts`), the style sheet these become, and which of them still hold after the program changed. |
| `ui/origin.tsx` | Where the numbers come from, for a card and for the whole dashboard. |
| `ui/chartfilter.ts` | A click on a chart or table cell sets the filter that offers what it names. |
| `ui/program.ts` | Changes by hand to the program's text (rename, move, width, remove, a name for a part), everything else kept as written. |

## Storage

- The plugin's database is bb's per-plugin SQLite database. Its tables hold dashboards, versions, agent data, sources' last answers, limits, connections, script approvals and script secret names. Only the [Linux encrypted store](security-and-privacy.md#headless-linux) adds encrypted values. Migrations are append-only.
- Sizes and text styles set by hand are `theme.parts`, stored in a column of their own beside the theme: 0.4.0 refuses a theme with a key it does not know, and so still reads the rest.
- The browser's local storage holds remembered `$variable` values and Colours choices, per dashboard.
- By default the operating system's secure store holds secret values, under the service `bb-dashboards`.

Details in [security-and-privacy.md](security-and-privacy.md#what-is-stored-where).

## The rendering path

1. The card or the Dashboards page opens the dashboard view with an id.
2. The view calls `read` for the latest version (or a chosen older one) and every kept version's number.
3. It parses the program in the browser with OpenUI's streaming parser, only to learn the `$variable` defaults and the `Query` statements.
4. It renders the program with OpenUI's `Renderer`, the plugin's library (each component wrapped so Edit mode can find it), and:
   - a `ThemeProvider` with bb's mapping, the dashboard's theme and the viewer's Colours, for each mode;
   - `initialState`: the remembered values that still fit the program's defaults;
   - a `toolProvider`: one function per declared source, each calling `source_run` for the shown version;
   - an action handler that accepts only two kinds: opening an `http` or `https` link, and sending a message to the thread. Every other action is ignored.
5. Queries run on open, when their arguments change, on their timer and on Refresh, and answer from their last result while the tab is hidden.

A new version of the dashboard redraws in the same renderer, so filter choices and live state are kept. A viewer's colour change re-renders with the same key and the same data, so nothing restarts and nothing is fetched again.

## Realtime

- Each save, and each restore of an old version, publishes the dashboard's id and new version on one realtime channel; storing agent data, or a change to a watched file, publishes the id and the source names on another, without a new version.
- A limit passed, met again, added or removed publishes an empty notice on a third, for the badge, the bell and the Dashboards page.
- An open view of that dashboard loads it again, or re-runs the queries that read those sources. Its cards in replies and the home page read its numbers again. The Dashboards page reloads its list.
- Notices carry only ids, a version number and source names. They are not replayed if missed, so a view loads again whenever its realtime connection returns.

## Generated files

`scripts/generate.ts` writes `server/generated.ts` and the skill file `skills/dashboards/SKILL.md` from the merged library in `ui/library.tsx`:

- the parser schema the save check uses, and the root name;
- the core guide (the skill's body) and the detail topics, condensed from OpenUI's library prompt with the plugin's own sections;
- one signature line per component, and the 88 theme token names.

It loads `ui/library.tsx` through Vite's module runner, because plain Node loads neither `.tsx` nor CSS. Run `npm run generate` after upgrading `@openuidev/*` or editing a component or the guide's text; a test fails while either generated file is stale. See [development.md](development.md#the-generator).

## Repository layout

```text
app.tsx                 browser entry: the tab, the card renderer and the Dashboards page
server.ts               server entry: store, tools, RPC functions
host.ts                 host entry: watches the folders of open dashboards' file sources
shared.ts               constants used by both halves
server/                 server modules and their tests; generated.ts is generated
ui/                     browser modules and their tests
ui/components/          the plugin's own components and styles.css
looks/                  the samples of the Dashboards page's Looks section
scripts/generate.ts     writes server/generated.ts and the skill
skills/dashboards/      SKILL.md, generated
vendor/                 OpenUI's dashboard library with this plugin's patches, written by scripts/vendor.ts (see development.md)
stubs/                  stand-ins for katex, lucide-react's icon map and react-syntax-highlighter (see development.md)
test/                   the fake bb host, test setup and an invented MCP server
spikes/                 early experiments, kept for reference; not part of the build or the tests
build.test.ts           checks on the built bundles in dist/
docs/                   this documentation
dist/                   build output, not committed
```

## Related pages

- [data-sources.md](data-sources.md): what `source_run` reads.
- [security-and-privacy.md](security-and-privacy.md): what each part may do.
- [development.md](development.md): building, testing and generating.
