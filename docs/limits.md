# Limits and untested areas

This page collects every known limit of bb Dashboards and every part that has not been tested, in one place. Other pages repeat the limits that concern them; this list is the complete one. "Tested" below means one of two things, and each item says which: checked by hand in the real bb app, or covered by the automated test suite only.

## Where it was tested

- Desktop checks used macOS with the Claude Code provider. A separate Linux bb server was tested through the plugin RPCs for restore, Trash, Undo, encrypted saves, key loss, reset and recovery. Windows and Linux desktop checks are still outstanding.
- Only the Claude Code provider was used. Other agent providers are untested, including whether their models write programs that pass the save check.
- Installed from a folder into a clean, separate bb profile (bb 0.52.1), where an agent built a live dashboard, and it opened, refreshed and kept a sorted table's place. A clean copy of the repository, installed with install scripts off and development dependencies left out, builds the same files. Installing through bb's marketplace was not done by hand.
- Restoring an old version and the refusal of a remote `http://` address when adding a connection were checked in the real app. Keeping the newest 100 versions, the `https` rule at import and at call time, refusing other plugins and stopping a run when its approval is withdrawn are covered by the test suite only.
- Added after the last real-app check, and covered by the test suite only: `dashboard_list` and restoring by the agent (not tried with a real agent), editing a connection, the web API connection form and `api` sources, "What changed", Export, `history` sources and agent data per version, and file watching (the host entry ran in bb's in-process harness with a stand-in watcher, not in bb's daemon).
- No capture of real network traffic was made. The claims about outside calls come from tests on the built bundles and a server test that saves and reads many dashboards with the network blocked (see [security-and-privacy.md](security-and-privacy.md)).

## Platforms

- Script sources are not supported on Windows. On Linux the test suite runs real scripts in temporary folders.
- Script sources run only on the machine bb's server runs on. A dashboard made in a thread whose environment is on another machine cannot run scripts, and approval is not offered for it.
- Secrets (connection tokens, secret variables, script secrets) use the operating system's secure store by default. There is no automatic fallback.
  - macOS Keychain: tested for real, by the test suite and in the real app.
  - Windows Credential Manager: untested on a real system. The tests only check the exact commands the plugin would run.
  - Linux Secret Service: untested on a real system, checked the same way. It needs `secret-tool` (from libsecret) and a running keyring such as GNOME Keyring or KWallet.
  - Headless Linux owners can enable the [Linux encrypted store](security-and-privacy.md#headless-linux) with an external key file. Programs running as the same user can still read secrets. Old encrypted values may remain in database backups.
  - Any other system: no secure store, so connections that need a secret cannot be added there.

## Not supported in this version

- Writing anywhere. A program cannot contain `Mutation`, no component submits a form, and only MCP tools the server marks read-only can be called.
- Sharing a dashboard with other people, or exporting one that stays interactive. Export saves a static copy: filters, refresh and links to the agent do not work in it.
- Browser sign-in (OAuth) for the plugin's own MCP connections, the older SSE transport, and servers that get their headers from a helper command.
- Using the agent's own MCP connectors. bb gives plugins no access to them, so the plugin keeps its own connections.
- Opening a row's details from a library table or chart. A click there sets the filter that offers what you clicked, when there is one; details go through the plugin's RecordList or Board and a Drawer (see [components.md](components.md#the-drill-down-pattern)).
- Renaming a connection or changing its kind. Dashboards refer to it by name: remove it and add it again.
- Running scripts for a thread whose environment is on another machine.

## Extra components

- CalendarHeatmap shows only the last 53 weeks of its range. Radar takes 3 to 10 axes and draws up to 4 series. WordCloud shows the 60 heaviest words. Gauge uses at most two thresholds.
- The extras format numbers with their own copy of the library's `Format` presets, because the library does not export its formatter, so a value can read slightly differently from the same value in a library chart.
- Rings nests up to 4 rings, Bump up to 10 series, Streamgraph 8, Ridgeline 12, Waffle 8 parts, Rose 3 to 24 wedges, Podium 10 places, and People's stack shows 6 avatars. Network lays out up to 60 nodes and 200 links. Sunburst, CirclePack and Tree need unique labels; a loop in the parents draws nothing.
- People, Podium, Quote and Timeline show initials only, never photos, because nothing loads from outside.
- Motion: LiquidGauge's wave runs three times (under 5 seconds) when it appears and again on hover. Numbers count up once, in under a second, when they first show, and change at once after that. Cards enter one after another when a view mounts. Entrances end 1.5 seconds after a dashboard opens: content that appears after that (another tab, a new version) shows at once instead of animating again. All of it is off under the system's reduced-motion setting.
- Panes stack below 600 px, and a sticky Pane stops sticking there. A Row or Bento inside a Pane lays out by the dashboard's width, not the Pane's, so a Pane is best given Cards. Four or eight Tiles in a Pane go two by two.
- Bento has 4 columns, 2 on a narrow panel. Its rows are at least 150 px and grow to fit their content.
- Row widths on bb's panel: from 600 to 1100 px wide, cards keep the widths the program gave them, where OpenUI's library would stack thirds and two-thirds full width. A two-thirds card beside a third takes 7 of 12 columns and the third 5, and quarters sit in pairs. Below 600 px every card is full width, as in the library. A horizontal Bars with a label of 17 characters or more keeps its row stacked below 900 px, because its label column has a fixed width; with shorter labels it sits beside its neighbour.

## Validation (the save check)

- OpenUI's parser accepts some malformed text without reporting it, such as a stray line or an extra closing bracket. The save check refuses everything the parser reports, but not what the parser silently accepts.
- An MCP server's read-only mark (`readOnlyHint`) is the server's own claim. The plugin cannot check what a tool really does.

## Data sources

- Files are watched only while a view of the dashboard is shown, through bb's host entry and the daemon's native watcher; each view renews its watch every 4 minutes and a watch nobody renews ends after 10. When the host entry cannot be reached (an older bb, a host that is away), a changed file shows on the next timer tick, Refresh or open, as before. Changes ping the open views at most once every 10 seconds per dashboard, with a last ping for the final change, so a file rewritten every second stays well inside the rate limit. The watch covers the deepest folder holding the files, without `.git` and `node_modules`. Watching was tested with bb's in-process host harness and a stand-in watcher, not in the real app.
- `git_commits` lists the branch's commits since it left its base branch, because bb offers no general commit log. On the base branch itself there are none.
- The plugin sets no time limit of its own on file, git and pull request reads. MCP calls have time limits (15 s to connect, 10 s to list tools, 20 s for the call); scripts have 20 s.
- The refresh cache and the rate limit live in memory and reset when the plugin reloads.
- A Refresh within 10 seconds of the last answer, with the same arguments, gets the cached answer (30 seconds for a script).
- A failed run is not cached, so it can be retried at once, within the rate limit of 20 runs a minute per dashboard and source. For a script this means a failed run can be retried before the 30-second floor.
- File, git, pull request and script sources read through the thread the dashboard was made in. When that thread is deleted, or its environment folder is gone, they fail with a message.
- Data an agent stores for an agent source is kept as the latest result and as the last one stored while each version was the latest. A restore is a new latest version, so it shows the newest data. Versions saved before this was kept show the latest data. Each result is at most 256 KB; with the newest 100 versions kept, one source can hold up to about 100 results.
- A history source records while someone has the dashboard open, or on the timer set for it while closed; otherwise its trend has gaps. Its points live beside the dashboard, not in a version: an old version with the same declaration shows the same points.
- Size caps: 12 sources per dashboard, files up to 1 MB, 100 commits, 200 changed files listed (the totals still count every file), MCP results up to 1 MB, script output up to 1 MB.
- Each refresh of an MCP source makes two requests to the server: it lists the tools to check the read-only mark, then calls the tool.
- Tool listings stop after 20 pages. Tools beyond that can be neither confirmed nor called.
- The pull request source depends on bb's built-in GitHub pull request status plugin, and the git sources on bb's built-in Git plugin.
- When the agent tries a source with `dashboard_sources`, it runs against the agent's current thread, while the saved dashboard reads through the thread it was made in. The two differ when a dashboard is changed from another thread.

## While it is closed

- The timer and the limits run in bb's server: nothing is read or checked while bb is not running or the computer sleeps.
- A limit is set on one of the first four numbers, by its name. When a later version renames that number, the limit stops until you set it again; the bell says so.
- Limits are checked on the timer, not on every change: a number that passes a limit and comes back between two reads is missed.
- Only number parts count (a KPI, tile, stat, gauge, counter or comparison), not a chart's points or a table's cells.

## Connections

- A web API connection sends GET requests only; an API that needs POST to read, or browser sign-in, cannot be used. No real third-party API was used in testing: the tests use an invented one on this machine.
- An `api` source follows no redirect: an API that answers with one fails, with a message.

- "Find existing servers" reads only the top-level server list of Claude Code's user config file, not the per-project entries inside it, and a folder's `.mcp.json` when you give the folder. It was not clicked in the real app; tests cover it with invented config files.
- Importing a local-command server makes every one of its environment variables a secret variable. Values written as `${VAR}` are left for you to set.
- A web connection needs an `https://` address. Plain `http://` is accepted only for this machine (`localhost`, `127.0.0.0/8`, `[::1]`); a local server reached that way gets its token unencrypted, but it never leaves the machine.
- Secrets are at most 2,048 bytes each.
- No real third-party MCP server was used in testing. The real-app check used an invented test server.

## Scripts

- Approving a script and seeing it run was never done in the real app: approval is the user's decision, so Approve was deliberately not clicked during testing. Running after approval, the "Runs a script" badge, withdrawing, the "what changed" view and script secrets are covered by tests, which run real harmless scripts. `python3` is never started by the tests; only its arguments are checked.
- Approval is not a sandbox. An approved script can do anything your user account can, including network access and, on macOS, probably reading the plugin's other Keychain entries with the system's own tool.
- A script that deliberately moves itself to another process group (with `setsid`, for example) can outlive the time limit.
- The flagged-line patterns in the approval dialog are a reading aid and are easy to get around.
- Approving in one open view does not update another open view of the same dashboard until it reloads.
- One run at a time per source. A second run while the first is going is refused, not queued.
- An agent that you allow to run shell commands could approve a script without the dialog, because bb cannot tell the plugin's page from bb's command line. Such an agent can also run commands directly. See [scripts.md](scripts.md).

## Callers of the plugin's functions

- bb reports its own app, its command line and agents as the same kind of caller, so the plugin cannot tell them apart. Anyone who can run bb's command line, including an agent allowed to run shell commands, can call every function the Dashboards page uses: add a connection, set a secret, approve a script, delete a dashboard.
- Only other plugins are refused, on every function, reads included. bb's app, its command line and agents all remain accepted, because they cannot be told apart.

## Edit mode

- By hand you can change words, place, size, text styles and presence, not data, a chart's colours or its type: ask the agent for those. A part made from data, chosen by a condition or used in several places can only be changed by asking.
- Not by dragging: placing a part freely on the page (parts stay in their rows and lists), one KPI tile's own width, a card's width in a Bento, and the width of cards made from data. A text part has a text size, not a box size.
- The words drawn inside a chart (axes, values in the plot) keep their own style. A text made from data is styled together with the others made the same way.
- Text does not shrink with its card: a big number in a card dragged very narrow can reach past its edge.
- At most 200 sizes and text styles per dashboard. Going back to version 0.4.0 of the plugin keeps the dashboard and its theme; the sizes and text styles do not show there.
- Changes by hand that are not saved are lost when bb is closed or reloaded.
- Two identical parts side by side map to the first of them.
- Only the latest version can be edited, with at most 10 changes in one message. Changes not sent yet are lost when the dashboard closes.
- Not selectable: layout rows, a single series or column inside a chart or table, popovers, and anything inside a Frame (the Frame as a whole is selectable).
- From the Dashboards page, a change request goes to the thread the dashboard was made in. When that thread no longer exists, it cannot be sent.

## Colours and themes

- The viewer's Colours control does not change the good, bad and warning colours, the diverging colour ramp, map land, or a few fixed textures inside the charts.
- Colours are adjusted for contrast against a standard white card in light mode and a dark grey card (#1e1e1e) in dark mode, not against the real card colour. A theme with a very different card colour can end up with less contrast than intended.
- The default chart colours depend on whether bb's main colour counts as grey, which is decided by a threshold (OKLCH chroma below 0.04, `NEUTRAL_CHROMA` in `ui/colours.tsx`). A theme whose main colour is only a faint tint is treated as grey, so its charts start from bb's blue accent instead. When the colour cannot be resolved in the browser, charts start from bb's main colour. See [themes-and-colours.md](themes-and-colours.md#layer-1-bbs-theme-the-default).
- Not seen in the real app: dragging the custom colour picker, and a narrow panel.
- The animations and the reduced-motion setting were not watched in the real app.

## Browser storage

- Remembered filter, tab and selection choices and the Colours choices are kept in the browser's local storage on one device. They do not follow you to another device or browser.
- Removing a dashboard for good removes those entries only in the browser where you did it, and not when its 30 days run out.
- Remembered choices are not saved when they exceed 20,000 characters for one dashboard; Colours choices are capped at 500 characters.

## Components

- An AskAgent button shows its label; the message it sends was written by the agent that built the dashboard, and you see it only once it appears in the thread as your message. Each click costs one model turn.
- Markdown text is drawn with bb's own Markdown renderer. Whether that renderer loads a remote image written into Markdown text was not checked.
- A Frame has no network and no links out, shows images only as `data:` URLs, and grows to at most 4,000 pixels high.

## Export

- The copy is the version as it looks at that moment, with the page's styles: no filter, tab, refresh or agent link works in it.
- A Frame becomes a note, a canvas is copied blank, and remote images, fonts and stylesheet addresses are left out; a Content-Security-Policy in the page blocks anything else from loading or running.
- Only the dashboard's visible tab and drawer are in it, as shown. Styles from another origin, which the page cannot read, are left out.
- It was not tried in the real app: the download goes through bb's own download path, which the tests only stub.

## Numbers, CSV and pictures

- A card's numbers are its first chart's or table's lists. A card with several charts gives only the first; a RecordList, a Board or a Frame gives none.
- The numbers view draws the first 200 rows; the CSV file has them all. In the file, text that a spreadsheet could run as a formula gets a leading `'`.
- A picture uses the system's fonts, not a dashboard's bundled typeface, and leaves a Frame out. It was checked in Chromium, which bb Desktop is; other browsers may refuse to make one.

## The Dashboards page

- The page asks bb for thread titles 200 at a time, all at once. When one of those lookups fails, its tiles show no link to their thread.
- A tile is drawn from what the plugin already holds: a dashboard whose sources were never read shows grey parts until it is opened once. A chosen filter or tab is not shown. A Frame in a tile runs, sandboxed as ever, while the tile is on or near the screen.

## Other

- Only the newest 100 versions of a dashboard are kept. A save past that deletes the oldest, for good.
- A version's title is not kept with it: a restored version keeps the dashboard's current title.
- OpenUI's `@openuidev/lang-core` has its own telemetry. Its install-time report runs from an npm install script, which does not run when bb installs the plugin from git (bb installs with scripts off) or in this repository (its `.npmrc` turns them off). Its runtime report in the plugin's server is off unless the machine's owner sets `OPENUI_RUNTIME_TELEMETRY_ENABLED`; see [security-and-privacy.md](security-and-privacy.md).
