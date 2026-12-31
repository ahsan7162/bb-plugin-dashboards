# Getting started

This page takes you from installing bb Dashboards to a dashboard you keep: you ask an agent for a dashboard in a thread, the agent saves it, the reply shows a card, and the card opens the dashboard in bb's side panel. You then change it by asking again, use it with no model calls, and reopen it later from the card or from the Dashboards page. Nothing needs to be set up before the first prompt: the agent builds the first version with the tools it already has.

## Requirements

- bb 0.49 or later (the plugin's `engines` field; plugin SDK 0.6.132 or later).
- An agent provider in bb. Only the Claude Code provider has been tried.
- For a path install: git, npm and bb's command line.

Optional, only for the features that use them:

- Git and pull request sources use bb's built-in Git and GitHub pull request status plugins.
- Connections with a token need the operating system's secure store (tested on macOS only) or the optional [Linux encrypted store](security-and-privacy.md#headless-linux).
- Script sources need macOS (Linux is supported by the code but untested; Windows is not supported), the thread's environment on the machine bb's server runs on, and the runner (`sh`, `bash`, `python3` or `node`) on bb's tool path.

## Install

From a local checkout of the repository:

```sh
cd bb-plugin-dashboards
npm ci                # install scripts stay off (see development.md)
bb plugin install .   # register this folder with bb; bb builds it
```

From bb's plugin store, search for "bb Dashboards", or run:

```sh
bb plugin install dashboards@bb-community
```

After installing, bb shows a Dashboards page in its navigation, and agents in every thread get the `dashboards` skill and the four `dashboard_*` tools.

## Your first dashboard

1. Open a thread and ask for something you want to keep. For example:

   > Build me a dashboard of this week's orders by channel for a small online bakery, with made-up numbers.

2. The agent loads the skill, gathers or invents the data as asked, and saves the dashboard with `dashboard_save`. If the save check finds a problem, the agent gets the list, fixes it and saves again; nothing is stored until the program passes.
3. The reply shows a card with the dashboard's title and an "Open in side panel" button.

   <img width="3200" height="2000" alt="A prompt in a thread, and the blueprint dashboard the agent made from it, open beside the chat" src="../screenshots/ask-and-open.webp" />

4. Click "Open in side panel". The dashboard opens in its own tab in the thread's side panel. If bb cannot open the side panel there, the card says so and links to the Dashboards page instead. "Full page" in its header opens it full width in bb's main area, where a layout made for a wide screen has room.

What works now with no model call: filters, tabs, search boxes, toggles and sliders; picking an item in a list to open its details; switching versions; the Colours button.

A chart or table that only answers your current question stays in the reply. The skill makes a dashboard when you want to keep, reopen, change later or refresh what you asked for.

## Live data

A dashboard can load its data instead of having numbers written in. Ask for it:

> Make a dashboard of the test results in reports/results.json and the files changed on this branch. Keep it updating.

The agent declares sources (here a file and the branch's changed files) and reads them with `Query` statements. The panel header then says "Refreshes itself", and the dashboard reloads its data on open, when a filter it passes to a source changes, on its timer (every 10 seconds at the shortest) and when you press Refresh, all without a model call. For data only the agent can reach, the header says "Refresh asks the agent", and Refresh sends one message to the thread. See [data-sources.md](data-sources.md).

## The edit loop

Three ways to change a dashboard:

- Ask in the thread: "add a chart by region", "make it dark green", "change Feb to 140". The agent sends only the statements that change; the plugin checks the whole result and saves it as the next version. The open panel redraws, keeping your filter choices.
- Edit mode: click Edit in the dashboard's header and click the part you mean. Drag its edges to resize it, change its text's font, size or colour, its title or its place, or remove it, and press Save, or type what should change and press Send. The message names the part and quotes its piece of the program, so the agent changes only that.
- Colours: pick an accent, chart colours or a light or dark look for yourself. This is kept in your browser, costs no model call and makes no version.

The newest 100 versions stay available in the header's version list, read-only, and an old one can be restored as the new latest version. See [editing.md](editing.md) and [themes-and-colours.md](themes-and-colours.md).

## Reopening a dashboard

- Click its card again in the thread where it was made.
- Or open the Dashboards page from bb's navigation. It shows every dashboard as it looks, with when it changed and a link to the thread it was made in. Click one to open it on the page; "All dashboards" goes back. Drawing the page runs no script and calls no server.

On the page you can also:

- search by the dashboard's or its thread's title, and sort by last changed, newest or name;
- keep a dashboard on top with its star, rename it, or duplicate it. A copy starts at version 1 and is changed on its own; it does not take over script approvals or secrets;
- delete a dashboard. Undo brings it back at once, and "Deleted" keeps it for 30 days, with all its versions. "Remove for good" does not wait;
- open "Looks" for eleven samples in very different styles, all with invented data. Open one to try it, add it to your dashboards, or choose "Make one like it": bb's New thread screen opens with a prompt, and the agent reuses that layout and style with your data;
- start from an idea, under the looks: each opens the New thread screen with a prompt ready to read, change and send.

<img width="3200" height="2000" alt="The Dashboards page: every dashboard shown as it looks" src="../screenshots/dashboards-page.webp" />

Your remembered filter, tab and selection choices come back when you reopen a dashboard in the same browser.

## Prompts to try

Invented examples, each with the prompt you would type.

- **Reviewing your own branch.** "Make a dashboard for this branch: its pull request with checks and review state, the commits since main and the changed files with lines added and removed. Keep it refreshing." The dashboard reads the `pull_request`, `git_commits` and `git_changes` sources and refreshes itself while you work.
- **A benchmark or test run.** "Read bench/results.json from the last benchmark run and build a dashboard comparing p50 and p95 latency per endpoint with the previous run, worst regressions first." A `file` source; each new run that rewrites the file shows on the next refresh.
- **Incidents from a connected system.** After adding an invented help-desk server on the Connections page and confirming its read-only tools: "Using the helpdesk connection, build an incident board: open incidents by severity, a list I can click for details, and a link to each one." An `mcp` source refreshes on a timer with no model call; a `RecordList` and a `Drawer` give the drill-down.
- **A weekly numbers report.** "Each Monday I save the shop's weekly sales to exports/weekly.csv. Build a report with revenue, orders and refunds against the previous week, and a chart by product." A CSV `file` source arrives as rows keyed by the header.
- **A what-if tool.** "Build a small pricing tool for a café: sliders for the price of a coffee, cups sold per day and monthly rent, showing monthly profit and how many cups a day it takes to break even." No data source at all: `Slider`s set `$variables` and the numbers are computed in the program.

## Next

- [components.md](components.md): everything a dashboard can contain.
- [connections.md](connections.md) and [scripts.md](scripts.md): refreshing data from outside systems without the agent.
- [limits.md](limits.md): what is not supported and what is untested.
