// Writes server/generated.ts and the plugin's skill (skills/dashboards/SKILL.md) from the
// merged library (ui/library.tsx): the parser schema; the core authoring guide, which is both the
// skill's body and what dashboard_get returns with no arguments; the detail topics dashboard_get serves
// by name; one signature line per component; and the theme token names. The server imports only
// generated.ts and lang-core, so it never loads React. Run `npm run generate` after upgrading
// @openuidev/* or editing a component or the text below; a test fails while either file is stale.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createLibrary, type Library } from "@openuidev/react-lang";
import { ThemeProvider, componentGroups, examples, promptOptions } from "../vendor/dashboard-library.mjs";
// With their extension: `npm run generate` runs this file in plain Node, which needs one.
import { CARD_LOOKS, FONTS, PRESET_NAMES } from "../shared.ts";
import { GROUPS as ITEM_GROUPS, groupsOf, shortList } from "../server/unions.ts";
import { HISTORY_EVERY, HISTORY_KEEP, MAX_AGENT_BYTES, MAX_HISTORY, MAX_MCP_ARGS, MAX_SCRIPT_CODE, MAX_SCRIPT_OUTPUT, MAX_SOURCES, MIN_REFRESH_SECONDS, RUNNERS, SCRIPT_MIN_REFRESH_SECONDS, SCRIPT_TIMEOUT_MS } from "../server/sources.ts";

const CORE = ["Dashboard", "Section", "Row", "Card"];

/** The guide's definition of each group the long child lists are written as (server/unions.ts). */
export const GROUP_DEFINITIONS = Object.entries(ITEM_GROUPS).map(([name, { meaning }]) => `${name} = ${meaning}.`).join(" ");

/** The skill's folder and frontmatter name; bb's configure selects it by this name. */
export const SKILL_NAME = "dashboards";
/**
 * The only always-on text about the plugin: it decides when an agent loads the skill. It draws the line
 * with inline UI in the reply: what the user keeps, reopens, changes later or wants refreshed is a dashboard.
 */
const SKILL_DESCRIPTION =
  "Use when the user wants a dashboard, report or tracker saved to reopen or refresh later in bb's side panel. Not for one-off charts in a reply.";

/** Exact replacement in stock text; throws when an upgrade changed that text, so it is reviewed again. */
function edit(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`stock text changed, review the guide: ${from}`);
  return text.replace(from, to);
}

/** One "## " section of the stock prompt, heading included; throws when an upgrade renamed it. */
function section(text: string, heading: string): string {
  const start = text.indexOf(`## ${heading}\n`);
  if (start < 0) throw new Error(`stock prompt changed, review the guide: ${heading}`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end < 0 ? undefined : end).trim();
}

const PREAMBLE = [
  "A dashboard (also a report, tracker or small tool) is what the user keeps, reopens in bb's side panel and changes by asking again: one OpenUI Lang program under the Dashboard root, with its data written in or loaded from sources it declares (topic live-data).",
  "Save it with dashboard_save (title and program). On any problem the save stores nothing and lists them: fix them and save again. On success, put the card block it returns in your reply; it opens the dashboard.",
  "To change a dashboard, save its id with a patch of only the new or changed statements (`name = null` removes one; statements root no longer reaches are dropped), or with program to replace it all. Get its program first with dashboard_get (dashboard_list finds the id by title), one at a time, but not again if you saved or read it in this chat: a save stores what you sent, and dashboard_list shows if it moved on.",
].join("\n\n");

// The stock syntax and built-in sections, condensed. generate() checks the stock text is the one this was
// written from (its hash) and that every stock built-in is named, so an upgrade that changes either fails.
const STOCK_SYNTAX_SHA256 = "8010662591fda217637f23c50cd9e8ca191b541d31c660e432bc958eaf79e9ad";
const SYNTAX = `## OpenUI Lang

- One statement per line, \`name = Expression\`, starting with \`root = Dashboard(...)\`.
- Expressions: "strings", numbers, true, false, null, [lists], {objects}, component calls \`Name(arg1, arg2)\` and built-ins. A name can be used before its statement.
- \`$name = default\` declares state; an argument marked \`$binding<type>\` takes a $variable and reads and writes it.
- Operators: + (also joins strings), -, *, /, %, ==, !=, >, <, >=, <=, &&, ||, !, \`cond ? a : b\`, parentheses. \`a.field\` reads a field; on a list, every item's field (a pluck); \`a[0]\` and \`a[key]\` index.`;
const BUILTINS = `## Built-ins

The only functions; never invent others, and compute values instead of writing results in: @Count(list), @First(list), @Last(list), @Sum(numbers), @Avg(numbers), @Min(numbers), @Max(numbers), @Round(n, decimals?), @Abs(n), @Floor(n), @Ceil(n) (n a number or a list), @Sort(list, field, "asc" | "desc"), @Filter(list, field, op, value) with op "==", "!=", ">", "<", ">=", "<=" or "contains", @Each(list, "t", template). They compose: @Count(@Filter(rows, "status", "==", "Late")), @Round(@Avg(rows.score), 1). @Each's loop variable exists only inside its template, so write the template inline, never as its own statement: @Each(rows, "t", Record(t.id, t.title)).`;

/**
 * Every stock rule is matched here or kept as it is in the core guide. text: null drops the rule (they forbid
 * tabs, text blocks and refresh buttons, or teach Query), a string rewrites it for data written into the
 * program; topic moves it out of the core guide into that topic.
 */
const RULES: { match: RegExp; text?: string | null; topic?: string }[] = [
  { match: /Tabs or text and markdown blocks/, text: null },
  { match: /Never write a Mutation, a form or a refresh button/, text: null },
  { match: /^With a data tool, load every number with Query/, text: null },
  { match: /^Previous values are the same measure/, text: "Previous values are the same measure for the period before, in the same unit. When you don't have them, leave them out: never repeat the current values or invent a change." },
  { match: /^Without a data tool, write realistic/, text: "Without a source, write every value into the program as literals: the numbers you gathered, or invented ones only when the user asks for sample data." },
  { match: /^A Goal needs a target above 0/, topic: "metrics" },
  { match: /^A filter is connected only through its first argument/, topic: "filters" },
  {
    match: /^Add a filter only when something can follow it/,
    text: "Add a filter only when something can follow it: you have data for every option it offers. For current counts (open issues, a latest version) add no date filter, and show the previous period with previous values or a comparison card instead. Leave out a filter whose $variable nothing reads, and a FilterBar without filters.",
    topic: "filters",
  },
  { match: /^Only one FilterBar is drawn/, topic: "filters" },
  { match: /^When a filter sets the period/, topic: "filters" },
  { match: /^Write the statements in this order/, text: "Write the statements in this order: root, $variables, Queries, the FilterBar and Sections, then written-in data last." },
];
/** The part of the stock "Without a data tool" rule about filters, for the filters topic. */
const WRITTEN_FILTERS =
  "Without a source, use only PeriodPicker, ChipFilter, SelectFilter and CompareToggle as filters, and give the data an entry for every option value, the default included. Leave out DateRangeFilter and MultiSelectFilter: neither written values nor the built-in sources can follow a free date range or several choices at once.";

/** ui/chartfilter.ts, in the filters topic. */
const CLICKED_FILTERS = "Clicking a name in a chart or table sets the filter offering exactly it, so name options like the data.";

/** The stock rules by where they go: "guide" (the core) or a topic name. */
function rules(): Record<string, string[]> {
  const used = new Set<RegExp>();
  const placed: Record<string, string[]> = { guide: [], filters: [WRITTEN_FILTERS, CLICKED_FILTERS] };
  for (const rule of promptOptions.additionalRules!) {
    const match = RULES.find((r) => r.match.test(rule));
    if (match) used.add(match.match);
    if (match?.text === null) continue;
    (placed[match?.topic ?? "guide"] ??= []).push(match?.text ?? rule);
  }
  const unused = RULES.filter((r) => !used.has(r.match));
  if (unused.length > 0) throw new Error(`stock rules changed, review the guide: ${unused.map((r) => r.match).join(", ")}`);
  return placed;
}

// Group notes, with their Query wording made about written-in rows.
const notes = (group: (typeof componentGroups)[number]) =>
  (group.notes ?? []).flatMap((note) => {
    // The core guide's syntax says what a pluck is; this note's version is about a tool's Query result.
    if (note.startsWith("A pluck reads one column")) return [];
    if (note.includes("that card's Query or data")) return edit(note, "that card's Query or data", "that card's data");
    return note;
  });

const structure = componentGroups.find((g) => g.name === "Structure")!;
/** The chart and filter groups; each is a topic named after it. */
const groups = componentGroups.filter((g) => g !== structure);
const topicOf = (group: (typeof componentGroups)[number]) => group.name.toLowerCase();

// The core guide's one example: static, invented data, composed the way the story order asks (a Hero and
// Tiles lead, cards side by side, one card with a look) and saved with a preset that fits its subject.
const CORE_EXAMPLE = `root = Dashboard([lead, trends, detail])
lead = Section("", [Hero("Fern & Fig · March", "Revenue up on February, led by the web shop", "On track", "good", "leaf"), Tiles(["Revenue", "Orders", "Customers"], [@Sum(revenue), @Sum(orders), 412], ["wallet", "cart", "users"], "compact", [@Sum(previous), 851, 389])])
trends = Section("Trends", [Row([Card("Revenue by week", [TimeSeries(weeks, [Series("Revenue", revenue, previous)], "area", "currency-compact")], "two-thirds", "USD", null, "gradient"), Card("Orders by channel", [Donut(channels, orders, "number", "Orders")], "third")])])
detail = Section("Detail", [Row([Card("Channels", [Table([Column("Channel", channels, "primary"), Column("Orders", orders, "number", "number"), Column("Revenue", sales, "bar", "currency")])], "full")])])
weeks = ["Week 1", "Week 2", "Week 3", "Week 4"]
revenue = [8240, 8610, 8910, 9420]
previous = [7980, 8250, 8370, 8640]
channels = ["Web shop", "Market stall", "Wholesale"]
orders = [590, 214, 80]
sales = [21460, 8940, 4780]`;

// The stock story order stacks a Kpis strip over full-width charts; this one asks for a designed report.
const STOCK_STORY = "Story order: a lead Section with one Kpis strip of 3–6 headline numbers, then trends, then breakdowns, then detail tables. Don't size Kpis: the strip lays them out. A number that needs a chart beside it is a Card with a Stat.";
const STORY = "Story order: open with a Hero whose subtitle is the takeaway (computed from live data) over Tiles or a Kpis strip of 3–6 headline numbers (topic people), then trends, breakdowns and detail, what matters most first. Set cards side by side, not each full width. Reach past bars and lines (topics stat-cards, extras, more-charts), give the card that matters most a look, and pick a fitting theme (topic themes). A number that needs a chart beside it is a Card with a Stat.";
// The stock chart grouping points at groups the core guide no longer lists; the topic list below has them.
const STOCK_GROUPS = "Charts are grouped below by the question they answer: Trends (over time), Comparison (across categories), Composition (part of a whole), Flow (between stages), Relationships (two measures or axes), Maps (by place). Pick the group by the question, then the chart.";
const GROUPS = "Pick a chart by the question it answers: over time (trends), across categories (comparison), part of a whole (composition), between stages (flow), two measures (relationships), by place (maps).";

// What the stock final checks asked for, condensed; the save check refuses a program that breaks them.
const BEFORE_SAVE = `## Before you save

- root = Dashboard(...) is the first statement, and each statement is on its own line.
- Every name you use is defined, and every statement is reached from root; an unreached one never renders.
- Arguments are positional, never name: value.
- Strings use double quotes, with a backslash before a quote or a backslash inside.
- Each $variable is declared with its starting value and read by something.`;

// Where a dashboard ends and inline UI in the reply begins, for chats that also draw UI in the reply.
const INLINE = `## With inline UI in the same reply

If the chat can draw inline UI, the dashboard's card is still its own code block, with the language bb-dashboard, exactly as dashboard_save returns it; never put it inside an openui-lang block. The reply may sum up in plain text or a small inline block, but does not repeat the whole dashboard inline. When the user asks to change something already saved as a dashboard, change the dashboard instead of drawing a new inline chart.`;

const SAFE = `## Read-only and safe

A dashboard only shows data: nothing in it writes anywhere. It gets data only from the program itself or from the sources it declares, each read with its own top-level statement: name = Query("source", {args}, {defaults}, seconds). Links open only http and https addresses. Never put a secret, token or password in a program. You cannot add a connection or approve a script: only the user does, in bb, and you never try by any route (topic scripts).`;

// Stock example 1 builds SQL strings for Query; this one has the same layout with invented shop data written in.
const SHOP = `root = Dashboard([filters, lead, trends, detail])
$range = "30d"
filters = FilterBar([PeriodPicker($range, [{value: "7d", label: "7D"}, {value: "30d", label: "30D"}]), CompareToggle("Previous period", true)])
lead = Section("", [Kpis([Kpi("Revenue", k[$range].revenue, "currency-compact", k[$range].revenuePrev), Kpi("Orders", k[$range].orders, "number", k[$range].ordersPrev)])])
trends = Section("Trends", [Row([Card("Revenue", [TimeSeries(t[$range].labels, [Series("Revenue", t[$range].values, t[$range].previous)], "area", "currency-compact")], "full", "USD")])])
detail = Section("Detail", [Row([Card("Channels", [Table([Column("Channel", ["Web shop", "Market stall", "Wholesale"], "primary"), Column("Revenue", c[$range].revenue, "number", "currency"), Column("Orders", c[$range].orders, "number", "number")], 10, false)], "full")])])
k = {"7d": {revenue: 8420, revenuePrev: 7960, orders: 212, ordersPrev: 198}, "30d": {revenue: 35180, revenuePrev: 33240, orders: 884, ordersPrev: 851}}
t = {"7d": {labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], values: [980, 1040, 1110, 1190, 1320, 1610, 1170], previous: [930, 1010, 1060, 1150, 1240, 1480, 1090]}, "30d": {labels: ["Week 1", "Week 2", "Week 3", "Week 4"], values: [8240, 8610, 8910, 9420], previous: [7980, 8250, 8370, 8640]}}
c = {"7d": {revenue: [5130, 2210, 1080], orders: [141, 52, 19]}, "30d": {revenue: [21460, 8940, 4780], orders: [590, 214, 80]}}`;

// The plugin's own components (ui/components): when to use each, where each goes, the drill-down
// pattern, and one invented-data example that uses Tabs, RecordList and Drawer.
const TICKETS = `root = Dashboard([lead, queue])
$tab = "Open"
$selected = null
$q = ""
lead = Section("", [Kpis([Kpi("Open tickets", @Count(open), "number"), Kpi("Waiting on customer", @Count(@Filter(open, "status", "==", "Waiting")), "number", null, "down")])])
queue = Section("Support queue", [Tabs([Tab("Open", [Row([Card("Open tickets", [SearchBox($q, "Search titles"), RecordList(@Each(@Filter(open, "title", "contains", $q), "t", Record(t.id, t.title, t.status, t.owner, t.age, t.link)), $selected, tones)], "full")])]), Tab("Solved", [Row([Card("Solved this week", [RecordList(@Each(@Filter(tickets, "state", "==", "Solved"), "t", Record(t.id, t.title, t.status, t.owner, t.age, t.link)), $selected, tones)], "full")])])], $tab), details])
details = Drawer(picked.id + " · " + picked.title, $selected, [KeyValues([KeyValue("Customer", picked.customer), KeyValue("Owner", picked.owner), KeyValue("Opened", picked.age)]), Markdown(picked.summary), LinkOut("Open in the help desk", picked.link)])
open = @Filter(tickets, "state", "==", "Open")
picked = @First(@Filter(tickets, "id", "==", $selected))
tones = {"New": "info", "Waiting": "warning", "Escalated": "bad", "Solved": "good"}
tickets = [{id: "T-1042", title: "Refund not received after return", state: "Open", status: "Escalated", owner: "Mina", customer: "Corner Bakery", age: "3d", link: "https://helpdesk.example.com/T-1042", summary: "Return arrived on **Monday**; the refund is still pending in the payment step."}, {id: "T-1047", title: "Cannot change delivery address", state: "Open", status: "Waiting", owner: "Theo", customer: "Blue Kettle Cafe", age: "1d", link: "https://helpdesk.example.com/T-1047", summary: "Asked the customer for the new postcode."}, {id: "T-1051", title: "Invoice shows the wrong tax rate", state: "Open", status: "New", owner: "Mina", customer: "Hilltop Florist", age: "5 h", link: "https://helpdesk.example.com/T-1051", summary: "The rate on the invoice is 19%; the shop's rate is 7%."}, {id: "T-1038", title: "Order arrived damaged", state: "Solved", status: "Solved", owner: "Theo", customer: "Corner Bakery", age: "6d", link: "https://helpdesk.example.com/T-1038", summary: "Replacement sent; the courier opened a claim."}]`;

// Signatures of these are in the views topic; Frame, Freshness and RefreshButton have their own topics.
const VIEWS = ["Tabs", "Tab", "RecordList", "Record", "Drawer", "SearchBox", "Toggle", "Slider", "Badge", "LinkOut", "Markdown", "Callout", "Empty", "AskAgent"];
const FRAME_LINE =
  "Frame: your own HTML, CSS and JS, only for what no component can draw. It has no network: nothing loads from outside, images only as data: URLs. The HTML is one string: use single quotes inside it.";

const OWN = `## Views, drill-down and free content

These components are this plugin's own.
- Tabs, each Tab one view (Overview, Errors, Slow pages), one shown at a time. A Tab holds what a Section holds. Bind Tabs to a $variable ($tab = "Overview") only when something else reads it.
- RecordList of Record items: things from a system (issues, incidents, orders) with title, status, owner, age and link. Picking one writes its id to a $variable.
- Drawer: the details of what was picked, shown while its $variable holds a value; its close button clears it. It holds what a Card holds.
- SearchBox (text), Toggle (on/off) and Slider (a number) set a $variable that filters or limits what others show. Like the filters, they take the $variable first.
- Badge: a coloured status word. LinkOut: a link to the item in its home system (http or https only). Markdown: written explanation. Callout: a note that must not be missed (info, warning, error, success). Empty: what to show, and why, when a list or chart would be empty.
- ${FRAME_LINE} (topic frame)
- AskAgent: a button that asks you about what is on screen. Every click costs a whole agent turn, so use it only for questions the page cannot answer itself.
Where they go: Tabs only in a Section's rows. RecordList, Badge and LinkOut only in a Card's or Drawer's content. The rest in a Card's or Drawer's content, or straight in a Section's or Tab's rows (full width). Nothing new goes in a Row: a Row holds Cards only.

Drill-down: RecordList writes the picked Record's id to $selected, the Drawer reads $selected, and its values are looked up from the rows with the filter builtins: picked = @First(@Filter(rows, "id", "==", $selected)), then picked.owner. Declare $selected = null. A SearchBox narrows a list the same way: @Filter(rows, "title", "contains", $q) (case-sensitive; an empty $q keeps every row), or pass $q as a Table's search.`;

// The plugin's other charts and the fold, and one invented app health page using all of them. Its plans,
// trackers and time components are the plans topic (PLANS below), so a topic stays small enough to read whole.
const EXTRAS = ["Gauge", "Radar", "CalendarHeatmap", "WordCloud", "Tree", "Collapsible"];
const EXTRAS_EXAMPLE = `root = Dashboard([health, code])
health = Section("Health", [Row([Card("Crash-free sessions", [Gauge("Crash-free", 99.2, 95, 100, "percent", [98, 99.5])], "third"), Card("Beta ratings", [Radar(["Speed", "Design", "Stability", "Battery", "Search"], [Series("2.3", [3.4, 3.9, 4.1, 3.2, 3]), Series("2.4 beta", [4.2, 4, 3.8, 3.6, 4.1])], "number", 5)], "third"), Card("Commits per day", [CalendarHeatmap(days.date, days.commits, "number")], "third")]), Row([Card("What testers mention", [WordCloud(["search", "faster", "battery", "dark mode", "crash", "widgets"], [42, 35, 18, 15, 9, 7])], "full")])])
code = Section("Code", [Collapsible("Lines of code by folder", [Row([Card("Folders", [Tree(["app", "ui", "sync", "widgets", "settings"], [null, "app", "app", "ui", "ui"], [21900, 13700, 8200, 9100, 4600], "number")], "full")])], false)])
days = [{date: "2027-01-04", commits: 6}, {date: "2027-01-05", commits: 9}, {date: "2027-01-07", commits: 4}, {date: "2027-01-11", commits: 12}, {date: "2027-01-12", commits: 7}, {date: "2027-01-18", commits: 15}, {date: "2027-01-19", commits: 11}, {date: "2027-01-25", commits: 3}]`;

const EXTRAS_TEXT = (sig: Sig) => `## Extras: dials, calendars, words, trees and folds

These components are this plugin's own. All but Collapsible go in a Card's or Drawer's content, like the library's charts; Collapsible goes in a Section's or Tab's rows.
- Gauge: one value on a dial with good, warning and bad zones (utilisation, an SLO, a score). For progress to a target use Goal; for a number with its change, Kpi.
- Radar: a few items compared across 3 to 10 measures on one scale (vendor scores, team health).
- CalendarHeatmap: a value per day over weeks or months (commits, orders, incidents), dates as "YYYY-MM-DD". For weekday by hour use Heatmap.
- WordCloud: the words that come up most, sized by count.
- Tree: a hierarchy that folds open (org chart, budget, file tree), with optional values. For sizes alone use Treemap.
- Collapsible: a fold for detail most readers skip. It holds what a Section holds.

${sig(EXTRAS)}

Example with invented data:
${EXTRAS_EXAMPLE}`;

// Plans, trackers and time, and one invented release tracker using all of them.
const PLANS_EXAMPLE = `root = Dashboard([lead, plan, beta])
$picked = null
lead = Section("", [Row([Card("Release 2.4", [Steps(["Build", "Test", "Beta", "Store review", "Launch"], ["done", "done", "active", "todo", "todo"], ["12 min", "418 passed", "1,240 testers", null, null])], "two-thirds"), Card("Launch", [Countdown("Store launch", "2027-03-02T09:00:00Z", "Launched")], "third")])])
plan = Section("Plan", [Row([Card("Roadmap", [Gantt(tasks.name, tasks.start, tasks.end, tasks.team)], "full")]), Row([Card("Work", [Board(@Each(work, "w", Record(w.id, w.title, w.status, w.owner, w.age)), $picked, ["To do", "Doing", "Done"], {"Doing": "info", "Done": "good"})], "two-thirds"), Card("Team", [Clock(["Europe/Lisbon", "Asia/Singapore", "America/Toronto"])], "third")]), details])
beta = Section("Beta", [Row([Card("Events", [Timeline(events.when, events.title, events.detail, events.tone)], "half"), Card("Build log", [Log(logs.text, logs.level, logs.time)], "half")])])
details = Drawer(item.id + " · " + item.title, $picked, [KeyValues([KeyValue("Owner", item.owner), KeyValue("Status", item.status), KeyValue("Open for", item.age)])])
item = @First(@Filter(work, "id", "==", $picked))
tasks = [{name: "Design", start: "2027-01-04", end: "2027-01-22", team: "Design"}, {name: "Build", start: "2027-01-18", end: "2027-02-12", team: "Engineering"}, {name: "Beta", start: "2027-02-08", end: "2027-02-24", team: "QA"}, {name: "Store launch", start: "2027-03-02", end: "2027-03-02", team: "Marketing"}]
work = [{id: "H-31", title: "Offline search", status: "Doing", owner: "Ines", age: "4d"}, {id: "H-34", title: "Widget sizes", status: "To do", owner: "Ravi", age: "1d"}, {id: "H-29", title: "Dark mode icons", status: "Done", owner: "Mei", age: "6d"}]
events = [{when: "Feb 8, 09:00", title: "Beta opened", detail: "1,240 testers invited.", tone: "info"}, {when: "Feb 11, 16:40", title: "Crash on older phones", detail: "Fixed in build b3.", tone: "bad"}, {when: "Feb 14, 10:15", title: "Build b4 out to testers", tone: "good"}]
logs = [{time: "10:14:02", level: "info", text: "Uploading build b4"}, {time: "10:14:40", level: "warn", text: "Two strings have no translation"}, {time: "10:15:03", level: "info", text: "Build b4 ready for testers"}]`;

// The stat cards, more charts and people packs: one topic each, with when to pick which and an invented example.
type Pack = { topic: string; title: string; summary: string; names: string[]; where: string; advice: string[]; example: string };
const STATS_EXAMPLE = `root = Dashboard([lead, targets])
lead = Section("", [Tiles(["Members", "Bookings", "Revenue", "Classes"], [2184, 1840, 48210, 236], ["users", "calendar", "dollar", "activity"], "compact", [2090, 1610, 43900, 241]), Row([Card("Revenue this month", [SparkCard("Revenue", 48210, [31200, 33800, 36100, 35400, 39900, 43900, 48210], "currency", 43900)], "half"), Card("Today's goals", [Rings(["Classes", "Check-ins", "Sign-ups"], [18, 342, 9], [20, 400, 12], "number")], "half")]), Row([Card("Lockers", [LiquidGauge("Locker storage used", 72, 100, "percent", "warning")], "third"), Card("Since opening", [Counter("Visits", 128400, "compact", "Across 3 studios")], "third"), Card("Week on week", [Compare("Bookings", 1840, 1610, "number", "up", "This week", "Last week")], "third")])])
targets = Section("Targets", [Row([Card("This quarter", [Bullet(["Revenue (k)", "Memberships", "Classes run"], [131, 410, 236], [150, 400, 260], "number", [60, 90, 110])], "two-thirds"), Card("Booking API quota", [Meter("Calls today", 7400, 10000, "number", 10, "down"), Icon("zap", "Resets at midnight", "info")], "third")])])`;
const CHARTS_EXAMPLE = `root = Dashboard([mix, systems])
mix = Section("Where visits come from", [Row([Card("Sources", [Sunburst(src.name, src.parent, src.visits, "compact")], "half"), Card("Sales by category", [CirclePack(cats.name, cats.parent, cats.sales, "currency-compact")], "half")]), Row([Card("Device share", [Waffle(["Mobile", "Desktop", "Tablet"], [6200, 3100, 700], "number", "user")], "half"), Card("Orders by weekday", [Rose(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], [120, 98, 130, 142, 180, 260, 210], "number")], "half")])])
systems = Section("Systems", [Row([Card("Team handoffs", [Chord(["Sales", "Sales", "Support", "Support", "Product"], ["Support", "Product", "Product", "Sales", "Support"], [120, 45, 80, 30, 25], "number")], "half"), Card("Service map", [Network(["web", "web", "api", "api", "api", "worker"], ["api", "auth", "db", "queue", "auth", "db"], [120, 40, 300, 80, 60, 90], ["edge", "edge", "core", "core", "core", "jobs"])], "half")])])
src = [{name: "Search", parent: null, visits: 0}, {name: "Social", parent: null, visits: 0}, {name: "Direct", parent: null, visits: 2100}, {name: "Organic", parent: "Search", visits: 3400}, {name: "Ads", parent: "Search", visits: 1500}, {name: "Video", parent: "Social", visits: 900}, {name: "Forums", parent: "Social", visits: 600}]
cats = [{name: "Bikes", parent: null, sales: 0}, {name: "Parts", parent: null, sales: 0}, {name: "Road", parent: "Bikes", sales: 42000}, {name: "City", parent: "Bikes", sales: 31000}, {name: "Cargo", parent: "Bikes", sales: 12000}, {name: "Tyres", parent: "Parts", sales: 18000}, {name: "Lights", parent: "Parts", sales: 9000}, {name: "Locks", parent: "Parts", sales: 7000}]`;
const TIME_CHARTS_EXAMPLE = `root = Dashboard([time])
time = Section("Over time", [Row([Card("Traffic mix", [Streamgraph(weeks, [Series("Search", [420, 460, 510, 480, 530, 600, 640, 610]), Series("Social", [180, 220, 260, 340, 300, 280, 310, 360]), Series("Email", [90, 110, 95, 130, 160, 120, 140, 150]), Series("Direct", [260, 250, 270, 290, 280, 300, 320, 330])], "compact")], "full")]), Row([Card("Store ranking by sales", [Bump(["W1", "W2", "W3", "W4", "W5"], [Series("Harbour St", [52, 48, 61, 58, 66]), Series("Mill Rd", [47, 55, 50, 62, 59]), Series("Old Town", [60, 51, 49, 47, 52]), Series("Station", [41, 44, 57, 53, 48])])], "half"), Card("Checkout time by day", [Ridgeline(["0", "100", "200", "300", "400", "500 ms"], [Series("Mon", [2, 14, 30, 12, 4, 1]), Series("Tue", [1, 10, 34, 16, 5, 2]), Series("Wed", [3, 18, 26, 10, 3, 1]), Series("Thu", [1, 8, 22, 24, 9, 3])])], "half")]), Row([Card("Share price", [Candlestick(days.day, days.open, days.high, days.low, days.close, "currency-precise")], "full")])])
weeks = ["Jan 6", "Jan 13", "Jan 20", "Jan 27", "Feb 3", "Feb 10", "Feb 17", "Feb 24"]
days = [{day: "Mon", open: 41.2, high: 42.9, low: 40.8, close: 42.5}, {day: "Tue", open: 42.5, high: 43.1, low: 41.6, close: 41.9}, {day: "Wed", open: 41.9, high: 44.2, low: 41.7, close: 43.8}, {day: "Thu", open: 43.8, high: 44.0, low: 42.2, close: 42.6}, {day: "Fri", open: 42.6, high: 45.3, low: 42.4, close: 45.0}]`;
const PEOPLE_EXAMPLE = `root = Dashboard([top, team])
top = Section("", [Hero("Spring sales push", "Six weeks · all regions", "On track", "good", "trophy"), Tiles(["Deals won", "Pipeline", "Win rate"], [86, 1240000, 31], ["trophy", "wallet", "percent"], "compact", [71, 1100000, 28])])
team = Section("Team", [Row([Card("Leaders", [Podium(reps.name, reps.deals, "number")], "half"), Card("This week", [People(["Ines Duarte", "Ravi Shah", "Mei Lin", "Tomás Ruiz"], ["Lead", "Deals desk", "Solutions", "Support"], ["good", "good", "warning", null])], "half")]), Row([Card("Recent activity", [Timeline(["10:42", "09:15", "Yesterday"], ["closed Harbor Foods", "booked a demo with Lakeside", "moved Northwind to proposal"], [null, null, "Proposal due Friday"], ["good", "info", null], ["Ines Duarte", "Ravi Shah", "Mei Lin"])], "half"), Card("Calendar", [Agenda(["2027-04-06", "2027-04-14", "2027-04-14", "2027-04-29"], ["Kick-off", "Pricing review", "Demo day", "Push ends"], ["info", "warning", "good", "bad"], "2027-04")], "half")]), Row([Card("What customers say", [Quote("Setup took ten minutes and support answered in two.", "Priya N.", "Survey, March")], "full")])])
reps = [{name: "Ines Duarte", deals: 21}, {name: "Ravi Shah", deals: 18}, {name: "Mei Lin", deals: 16}, {name: "Tomás Ruiz", deals: 12}, {name: "Ada Okafor", deals: 9}]`;

const PACKS: Pack[] = [
  {
    topic: "stat-cards",
    title: "Stat cards: big numbers, rings, tanks and meters",
    summary: "big numbers, rings and meters",
    names: ["SparkCard", "Rings", "LiquidGauge", "Bullet", "Counter", "Compare", "Meter", "Icon"],
    where: "All go in a Card's or Drawer's content.",
    advice: [
      "SparkCard: one headline number over an area chart of its recent values, with its change. The showpiece version of a Kpi with a Trend.",
      "Rings: progress toward up to 4 targets as nested rings; one ring shows its percent in the middle. For one target with pace use Goal.",
      "LiquidGauge: how full something is (storage, capacity, a budget spent), as a round tank whose wave rolls for a few seconds, then settles.",
      "Bullet: several measures against their targets in little space, each on its own scale with poor, fair and good bands.",
      "Counter: one big number for a hero card. Compare: this period against the last as two bars and the change.",
      "Meter: a segmented bar like a battery, for a quota or a health score.",
      "Icon: a built-in icon in a tinted circle with a label. Tiles, Hero and Waffle take the same icon names.",
      "Numbers in SparkCard, Counter, Compare and Tiles count up once when they appear; the motion turns off for people who reduce motion.",
    ],
    example: STATS_EXAMPLE,
  },
  {
    topic: "more-charts",
    title: "More charts: hierarchies, shares, cycles and links",
    summary: "hierarchies, shares, cycles and links",
    names: ["Sunburst", "CirclePack", "Chord", "Rose", "Waffle", "Network"],
    where: "All go in a Card's or Drawer's content, like the library's charts.",
    advice: [
      "Sunburst and CirclePack: a hierarchy sized by value, as rings or nested bubbles. They take labels, parents and values like Tree; give leaves their values (a parent's size is the sum of its leaves). For a flat list of sizes use Treemap.",
      "Chord: amounts moving between the same groups both ways (handoffs between teams). For stages that run one way use Flow.",
      "Rose: a value per slot of a cycle (hour, weekday, month). Waffle: shares out of 100, optionally as icons.",
      "Network: things and the links between them, such as services.",
      "Pick these when the shape is the message; when exact values matter, a library chart or a Table reads better. Ranks, mixes and prices over time are in topic time-charts.",
    ],
    example: CHARTS_EXAMPLE,
  },
  {
    topic: "time-charts",
    title: "Time charts: ranks, mixes, spreads and prices over time",
    summary: "ranks, mixes, spreads and prices over time",
    names: ["Bump", "Streamgraph", "Ridgeline", "Candlestick"],
    where: "All go in a Card's or Drawer's content, like the library's charts.",
    advice: [
      "Bump: who ranks where each period, from scores. Streamgraph: how a mix changes over time, as shape. Ridgeline: many distributions or daily profiles stacked to compare their shape.",
      "Candlestick: open, high, low and close per period.",
      "Pick these when the shape is the message; when exact values matter, TimeSeries or a Table reads better.",
    ],
    example: TIME_CHARTS_EXAMPLE,
  },
  {
    topic: "people",
    title: "People and content: avatars, podiums, calendars, banners and tiles",
    summary: "people, banners and tiles",
    names: ["People", "Podium", "Agenda", "Hero", "Quote", "Tiles"],
    where: "People, Podium and Agenda go in a Card's or Drawer's content. Tiles and Quote go there or straight in a Section's, Tab's or Collapsible's rows. Hero goes only in those rows, at the top.",
    advice: [
      "People: owners, a team or who is on call, as initials avatars (never photos) with an optional status dot; layout stack for a compact group.",
      "Podium: the top three of a ranking with medals, the next places below. For a longer ranking with bars use Leaderboard.",
      "Agenda: one month with the days that have events marked and listed. For a plan with durations use Gantt; for a sequence of what happened, Timeline (give it people for an activity feed).",
      "Hero: a report's title banner with a status. Quote: one highlighted quote. Tiles: a row of KPIs with icons and changes; for plain KPIs use Kpis.",
    ],
    example: PEOPLE_EXAMPLE,
  },
];
/** Each preset's character and what it suits, for the layout and themes topics; generate() checks every preset has one. */
const PRESET_HINTS: Record<string, string> = {
  "control-room": "dark navy, neon, glowing cards: operations, live systems",
  pastel: "soft colours, round, tinted cards: shops, people, friendly reports",
  editorial: "paper, serif, accent edges: finance, research, writing",
  terminal: "green on black, monospace: engineering, logs, builds",
  aurora: "deep violet with vivid colours, gradient cards: product, launches, growth",
  sunset: "warm cream and orange, gradient cards: food, travel, marketing",
  mono: "black and white with one signal red, accent edges: executive summaries",
};
const PRESET_LIST = PRESET_NAMES.map((name) => `${name} (${PRESET_HINTS[name]})`).join(", ");
const LAYOUT_EXAMPLE = `root = Dashboard([overview, desk])
overview = Section("", [Hero("Harbor app", "Week 9 · all platforms", "Healthy", "good", "rocket"), Bento([Card("Active users", [SparkCard("Weekly active", 48210, [39100, 40200, 41800, 43900, 45200, 48210], "compact", 45200)], null, null, null, "gradient"), Card("Crash-free", [LiquidGauge("Sessions without a crash", 99.2, 100, "percent", "good")], null, null, null, "glow"), Card("Today", [Rings(["Installs", "Reviews"], [820, 41], [1000, 50], "number")]), Card("Ratings", [Counter("Average rating", 4.7, {type: "number", decimals: 1, suffix: " / 5"})], null, null, null, "tint"), Card("Releases", [Timeline(["Mon", "Wed", "Fri"], ["2.4.0 to beta", "2.4.1 hotfix", "2.4.2 to the stores"], null, ["info", "warning", "good"])], null, null, null, "edge")], ["2x2", "1x2", "1x1", "1x1", "4x1"])])
desk = Section("Support desk", [Panes([Pane([Card("Queue", [Leaderboard(["Billing", "Login", "Sync"], [41, 23, 12], "number")])], true), Pane([Card("Tickets by day", [TimeSeries(["Mon", "Tue", "Wed", "Thu", "Fri"], [Series("Tickets", [64, 58, 71, 49, 52])], "area", "number")]), Card("First reply", [Stat(42, "duration")])], false, 240)], [1, 2])])`;
PACKS.push({
  topic: "layout",
  title: "Layout and looks: Bento, Panes, card looks and presets",
  summary: "mixed sizes, columns, Card's look",
  names: ["Bento", "Panes", "Pane", "Card"],
  where: "Bento and Panes go straight in a Section's, Tab's or Collapsible's rows. Bento holds Cards only; Panes holds Panes, and a Pane holds Cards and anything a Section holds.",
  advice: [
    'Bento: cards of mixed sizes packed on a 4-column grid, for an overview that reads like a landing page. Each span is "columns x rows"; give the most important card the biggest. Use Rows for everything else.',
    "Panes: columns of any proportions, for an app-like layout on a wide screen (Full page): a list | its detail | a rail, as Panes([Pane([...], true), Pane([...]), Pane([...])], [3, 5, 3]). A sticky Pane stays in view while a long one beside it scrolls. Each Pane stacks its own Cards, so they need no Row; a Pane's height sets its chart cards' height. Below 600 px the columns stack, so in the side panel keep two columns at most.",
    'Card\'s last argument, look, sets a card apart: "glass" (frosted), "gradient" (a soft wash of the accent), "tint" (the accent\'s tint), "edge" (an accent bar on the left) or "glow" (an accent ring that glows). Keep it for the one or two cards that matter most.',
    `theme.look gives every card a look, and theme.preset restyles the whole dashboard in one word: ${PRESET_LIST}. Topic themes.`,
    "Cards enter one after another when the dashboard opens; under reduced motion they appear at once.",
  ],
  example: LAYOUT_EXAMPLE,
});
// Elements: the agent's own components, built from Box and Text and styled by the theme's css.
const ELEMENTS_EXAMPLE = `root = Dashboard([main])
$picked = null
main = Section("Courts", [Row([Card("Booked today", [Box("grid", @Each(courts, "c", Box("court", [Text("name", c.name), Text("pct", c.booked, "percent"), Box("track", [Box("fill", [], null, null, {w: c.booked + "%"})])], $picked, c.name)))], "full", "Pick a court")])])
courts = [{name: "Court 1", booked: 92}, {name: "Court 2", booked: 64}, {name: "Court 3", booked: 31}, {name: "Court 4", booked: 78}]`;
PACKS.push({
  topic: "elements",
  title: "Elements: your own components",
  summary: "your own components, styled by the theme's css",
  names: ["Box", "Text"],
  where: "Box and Text go in a Card's or Drawer's content, inside another Box, or straight in a Section's, Tab's, Collapsible's or Pane's rows.",
  advice: [
    "When no component draws what the user asks for (a race bib, a seat map, a scoreboard, a custom tile), build it: Boxes and Texts from the data, often with @Each, styled by the dashboard's own CSS (theme.css, topic themes). Prefer a component when one fits.",
    'A class "court" is styled in the CSS as .bbu-court: the plugin adds bbu- so your names never meet bb\'s own. Several classes are separated by spaces.',
    'vars give data to the CSS: Box("fill", [], null, null, {w: c.booked + "%"}) and .bbu-fill{width: var(--w)}. Values are numbers or short CSS values; nothing that loads.',
    "pick and value make a Box a choice, like a Record: a click writes value to the $variable (a second click clears it), and the CSS styles the chosen one with .bbu-court[data-picked]. Other components read the $variable.",
    'The example\'s theme.css: .bbu-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px} .bbu-court{padding:12px;border:1px solid var(--openui-dashboard-border);border-radius:10px;cursor:pointer} .bbu-court[data-picked]{border-color:var(--openui-dashboard-accent)} .bbu-pct{display:block;font-size:28px;font-weight:800} .bbu-track{height:6px;border-radius:3px;background:var(--openui-dashboard-surface-subtle)} .bbu-fill{height:100%;width:var(--w);border-radius:3px;background:var(--openui-dashboard-accent)}. The dashboard\'s colours are var(--openui-dashboard-<token>), e.g. ink, ink-secondary, accent, surface, border, series-1.',
  ],
  example: ELEMENTS_EXAMPLE,
});
PACKS.push({
  topic: "plans",
  title: "Plans and time: steps, boards, roadmaps, timelines and logs",
  summary: "plans, trackers, time and logs",
  names: ["Timeline", "Steps", "Board", "Gantt", "Countdown", "Clock", "Log"],
  where: "All go in a Card's or Drawer's content.",
  advice: [
    "Timeline: dated events in order (incidents, releases, a changelog).",
    "Steps: ordered stages and where each stands (a release, a pipeline, an onboarding).",
    "Board: Records in kanban columns by status. Picking one writes its id to a $variable, as RecordList does, for a Drawer (topic views).",
    "Gantt: tasks as bars from start to end date, with milestones and today marked (a roadmap, a project plan).",
    "Countdown: time left until a moment, ticking (a launch, a deadline).",
    "Clock: the time now in several time zones (a team or customers spread across them).",
    "Log: log lines with their levels, keeping to the newest; narrow it with a SearchBox.",
    'Gantt takes dates as "YYYY-MM-DD", Countdown an ISO date-time; Timeline and Log show their times as written.',
  ],
  example: PLANS_EXAMPLE,
});
const pack = (p: Pack, sig: Sig) => `## ${p.title}\n\nThese components are this plugin's own. ${p.where}\n${p.advice.map((a) => `- ${a}`).join("\n")}\n\n${sig(p.names)}\n\nExample with invented data:\n${p.example}`;

// Frame: free HTML for what no component draws, and one invented example that reads its data.
const FRAME_EXAMPLE = `root = Dashboard([main])
main = Section("Floor", [Row([Card("Tables now", [Frame("Floor plan", "<div id='plan'></div><style>span{display:inline-block;margin:4px;padding:8px 12px;border:1px solid var(--border);border-radius:6px;color:var(--ink)}.busy{background:var(--accent);color:var(--surface)}</style><script>function draw(d){document.getElementById('plan').innerHTML=d.map(function(t){return '<span class='+(t.busy?'busy':'free')+'>'+t.name+'</span>'}).join('')}if(window.frameData)draw(window.frameData);addEventListener('framedata',function(e){draw(e.detail)})</script>", tables, 120)], "full")])])
tables = [{name: "T1", busy: true}, {name: "T2", busy: false}, {name: "T3", busy: true}, {name: "T4", busy: false}]`;

// Live data: declared sources, Query, Freshness and RefreshButton, and one invented example over a JSON file.
const LIVE_EXAMPLE = `root = Dashboard([lead, list])
orders = Query("orders", {}, {rows: []}, 60)
lead = Section("", [Kpis([Kpi("Orders", @Count(orders.rows), "number"), Kpi("Revenue", @Sum(orders.rows.total), "currency"), Kpi("Late", @Count(@Filter(orders.rows, "status", "==", "Late")), "number", null, "down")]), Freshness("orders")])
list = Section("Orders", [Row([Card("All orders", [Table([Column("Order", orders.rows.id, "primary"), Column("Customer", orders.rows.customer), Column("Status", orders.rows.status), Column("Total", orders.rows.total, "number", "currency")]), RefreshButton()], "full")])])`;

type Sig = (names: string[]) => string;
const live = (sig: Sig) => `## Live data

A dashboard can load its data instead of having it written in. Declare its sources in dashboard_save's sources, a list saved with each version (left out, the current list stays; [] removes them). To change some sources of a saved dashboard, give id and sourcePatch instead: only the new or changed sources, each replacing the one with its name; {name, kind: null} removes one. Each source is {name, kind, ...}: name is a letter, then letters, digits or _ (40 at most), each name once, at most ${MAX_SOURCES} sources. dashboard_sources with no arguments lists every kind with its parameters; with a kind (and a path) it runs that source once so you see the real result before you bind fields.
- file: a JSON or CSV file in this thread's folder: {name: "orders", kind: "file", path: "data/orders.json"}, a relative path with no .. parts ending in .json or .csv; add root: "storage" for the thread's storage folder. A CSV arrives as {rows: [...]}, one object per line keyed by the header.
- git_commits: this branch's commits since it left its base branch, newest first; none on the base branch itself. Args {limit} (1 to 100, default 20).
- git_changes: changed files with lines added and deleted. Args {scope}: "branch" (default: everything since the base branch, uncommitted work included; on the base branch itself, or with no base branch, only the uncommitted work) or "uncommitted".
- pull_request: this branch's pull request with its checks, review and mergeability; exists is false when there is none.
- bb: {name: "threads", kind: "bb", read: "threads"} gives counts (total, waiting, working, failed, idle, unread) and rows of threads; read: "usage", how much of each provider's limits is used.
- agent: data you get with your own tools and hand over: {name: "incidents", kind: "agent", description: "Open incidents from the help desk tool, last 7 days"} (description optional, 300 characters at most: say which tool and query get it: a refresh runs in a new chat). Store each result with dashboard_save's data: {incidents: <JSON>}, at most ${MAX_AGENT_BYTES / 1024} KB per source, holding only the rows and fields the dashboard shows: every refresh sends it again. Saving only id and data stores it and adds no version.
- script: a script the user approved, for data nothing else reaches (topic scripts).
- mcp: a read-only tool of an MCP connection the user added and confirmed on the plugin's Connections page (topic mcp). You cannot add or change a connection: when none serves the data, use an agent source or a script source.
- api: a GET under the address of a web API connection the user added there (topic mcp).
- history: a number from another of the dashboard's sources over time: {name: "failingTrend", kind: "history", of: "pr", value: "checks.failed", every: 600}. value is a dotted path to a number in that source's answer (a list counts as its length; left out, the answer itself). Each time that source answers, one point is kept, at most one every ${HISTORY_EVERY} s by default (every), the newest ${HISTORY_KEEP} by default (keep, at most ${MAX_HISTORY}). Nothing is recorded while it is closed, unless the user turned that on (the bell in its header). It answers {points: [{at, label, value}], latest, error}: TimeSeries(trend.points.label, [Series("Failing checks", trend.points.value)]). Agent data is kept per version too, so an old version shows the data it had.

Read a source with its own top-level statement: name = Query("source", {args}, {defaults}, seconds). defaults is what shows until the first answer, in the result's shape with empty lists and no made-up numbers ({rows: []}). seconds is optional and written in: leave it out to load on open and whenever a $variable in args changes, or give at least ${MIN_REFRESH_SECONDS} to reload on a timer too. Read fields with a pluck and the built-ins: orders.rows.total, @Sum(orders.rows.total). A failing source shows a notice and keeps its defaults.

When a source holds the data, keep the data out of the program: no copied rows or numbers, only the Query and what is computed from it. file, git, pull_request, bb, mcp and api sources refresh themselves; an agent source changes only when you store new data, so the panel says "Refresh asks the agent".
- Freshness("orders") shows when a source last answered and how it refreshes. Put one near what it feeds.
- RefreshButton() re-runs every query now; RefreshButton("Refresh incidents", "incidents") one source. For an agent source it asks an agent in the dashboard's helper chat, naming each source with its description and shape: get the data with your tools and save only id and data, never a new program.
Both go where Markdown goes.

${sig(["Freshness", "RefreshButton"])}

Example with invented data, saved with sources: [{name: "orders", kind: "file", path: "data/orders.json"}], where the file holds {"rows": [{"id": "A-1001", "customer": "Corner Bakery", "status": "Late", "total": 42.5}, ...]}:
${LIVE_EXAMPLE}`;

const MCP = `## MCP and web API connection sources

An mcp source reads a read-only tool of an MCP connection the user added and confirmed on the plugin's Connections page: {name: "stock", kind: "mcp", connection: "widget-shop", tool: "count_widgets", args: {colour: "teal"}, overridable: ["colour"]}. args are fixed (${MAX_MCP_ARGS} characters of JSON at most); a Query's args may set only the names in overridable (20 at most). The result is the tool's structured content, else its text parsed as JSON, else the text. It refreshes itself, with no model call; read it with Query like any source (topic live-data).
dashboard_sources lists the connections with each tool's description and input schema; with connection and tool (and args) it runs one once so you see the real shape. Only the tools the user confirmed as read-only can be called. You cannot add or change a connection: when none serves the data, use an agent source or a script source (topic scripts).

An api source reads a web API connection: {name: "issues", kind: "api", connection: "shop-api", path: "/v1/issues", query: {state: "open"}, overridable: ["state"]}. It makes a GET request for path under the connection's address (dashboard_sources shows it), with the token and headers the user set; path starts with "/" and has no ? or # part. query is the fixed query string (text, numbers, booleans); a Query's args may set only the names in overridable. A JSON answer comes as written, text/csv as {rows: [...]}, other text as a string; up to 1 MB, 20 s, no redirects. dashboard_sources with connection and path (and args for the query string) makes the request once so you see the real shape.`;

// Script sources: when to use one, how to write it, the approval rule, and one invented example.
const SCRIPT_SOURCE = {
  name: "jobs",
  kind: "script",
  runner: "python3",
  why: "Jobs per state from the shop's job queue tool (queuectl, with a read-only token)",
  secrets: ["QUEUE_READ_TOKEN"],
  code: 'import json, subprocess, sys\nargs = json.load(sys.stdin)\nout = subprocess.run(["queuectl", "jobs", "--state", args.get("state", "open"), "--json"], capture_output=True, text=True, check=True).stdout\nprint(json.dumps({"rows": json.loads(out)}))',
};
const SCRIPT_EXAMPLE = `root = Dashboard([filters, main])
$state = "open"
filters = FilterBar([ChipFilter($state, [{value: "open", label: "Open"}, {value: "failed", label: "Failed"}])])
jobs = Query("jobs", {state: $state}, {rows: []}, 60)
main = Section("Jobs", [Row([Card("Jobs", [Table([Column("Job", jobs.rows.id, "primary"), Column("State", jobs.rows.state), Column("Age", jobs.rows.age)])], "full")]), Freshness("jobs")])`;

const SCRIPTS = `## Script sources

Use a script source only when no connection and no built-in source reaches the data. It runs on the user's computer, so it never runs until the user has read and approved it in the dashboard's panel.
- Declare it in sources with name, kind: "script", runner (${RUNNERS.join(", ")}), code (the whole script), why (one line the user reads before approving: what it fetches, from where) and, when it needs any, secrets (names of environment variables).
- The script reads the Query's args as JSON on standard input and prints one JSON value on standard output, nothing else. You never see its error output.
- It runs in this thread's folder on the machine bb's server runs on (not on Windows, not for an environment on another machine), with only bb's tool path and the secret variables it names. Each run gets ${SCRIPT_TIMEOUT_MS / 1000} s and ${MAX_SCRIPT_OUTPUT / 1024 / 1024} MB of output, one at a time; a refresh interval, when given, is at least ${SCRIPT_MIN_REFRESH_SECONDS}.
- Only read-only commands and read-only credentials: never write, delete, send, install or start anything that keeps running. Never put a secret in the code: name it in secrets and read it from the environment; the user enters its value in the panel.
- After the save the source shows "waiting for your approval" and the rest of the dashboard works. Tell the user to read and approve the script in the panel. Never approve a script yourself, by any route: not with a tool, not with bb's command line, not through the plugin's RPC or its database. Changing its runner, code or secret names needs the user's approval again.
- dashboard_sources and dashboard_save never run a script. Check the commands it runs with your own tools where you can, then write the script around them.
- Checked at save: code at most ${MAX_SCRIPT_CODE} characters; why one line of at most 200; at most 10 secret names, each once, made of letters, digits and _ and not starting with a digit, never PATH, BASH_*, NODE_*, PYTHON*, LD_*, DYLD_* or another name that changes how code is loaded; no control, invisible or direction-changing characters in code or why (tabs and line breaks are fine).
- Read it with Query like any source (topic live-data).

Example with an invented queue tool, saved with sources: [${JSON.stringify(SCRIPT_SOURCE)}]:
${SCRIPT_EXAMPLE}`;

const frame = (sig: Sig) => `## Frame

${FRAME_LINE} It goes in a Card's or Drawer's content, or straight in a Section's or Tab's rows (full width).

${sig(["Frame"])}

Example with invented data:
${FRAME_EXAMPLE}`;

/** Theme tokens the themes topic names on their own; generate() checks each is still a token. */
const COMMON_TOKENS = ["accent", "series1", "series8", "page", "surface", "ink", "radius"];
const themes = (tokens: string[]) => `## Themes

dashboard_save's theme gives a dashboard its own look: {light: {token: value, ...}, dark: {token: value, ...}, font: "serif"}. Every part is optional. light applies to both modes when dark is left out. font is sans, serif, mono or rounded (system families), inter (bb's own), or a typeface bundled with the plugin: archivo (wide grotesque; font-stretch up to 125%), bricolage (quirky grotesque), fraunces (soft display serif), grotesk (Space Grotesk) or jetbrains-mono. Left out, bb's own font.\nA dashboard can look like itself instead of like bb: mode \"light\" or \"dark\" fixes its mode whatever bb's (the viewer's Colours choice still goes over it), and with a mode, a preset or its own page colour, its page fills the whole view, header included. density is compact, comfortable (the default) or spacious. display styles section and card titles, the Hero title and big numbers: {font, weight: 100 to 900, width: condensed | normal | wide | extra-wide, case: \"upper\", tracking: tight | normal | wide}; width follows only fonts with a width axis (archivo, bricolage, and the system sans on macOS). E.g. {mode: \"dark\", font: \"inter\", display: {font: \"archivo\", weight: 900, width: \"extra-wide\"}, light: {...}, dark: {...}}.\ncss is the dashboard's own CSS, up to 20,000 characters, for anything the tokens cannot do: it applies only inside the dashboard's content (never its header or bb). Style the library's and the plugin's classes (.openui-dashboard-card, .openui-dashboard-card-title, .openui-dashboard-section-title, .openui-dashboard-kpi-value, .bbd-hero, .bbd-tile, ...) with style rules, @media, @container, @supports and @keyframes. Nothing that loads: no url(), image() or image-set(), no backslash, no <, no other @ rules. An animation that loops settles within 5 seconds; under reduced motion none runs. Left out of a save, the current theme is kept; null follows bb's theme again. parts holds the sizes and text styles the user set by hand in Edit mode, by statement, class or both: {sales: {width: 62.5, height: 420}, "sales.openui-dashboard-card-title": {size: 28, font: "serif"}}. They go over css and stay when a save leaves parts out; change one only when the user asks, parts: {} clears them, and for a look of your own use css. Without a theme a dashboard follows bb's colours.
A value is a CSS colour, length or shadow of at most 120 characters: letters, digits, spaces and #%(),./- only, no url(). A name that is not a token is refused.
preset is a whole look in one word; pick one that fits the subject: ${PRESET_LIST}. The theme's own light, dark, font and look go over it. look gives every card one of ${CARD_LOOKS.join(", ")}; a Card's own look argument goes over it (topic layout).
Example: {light: {accent: "#1f6f43", series1: "#2a9d8f", radius: "6px"}, dark: {accent: "#5fd39a"}, font: "serif"}, or just {preset: "editorial"}
Most looks need only accent, series1 to series8 (chart colours), page, surface, ink and radius.
The ${tokens.length} tokens: ${tokens.join(", ")}.`;

/** The text of server/generated.ts and of the skill's SKILL.md for this library. */
export function generate(library: Library): { server: string; skill: string } {
  if (!examples[0]!.includes("run_sql") || examples.slice(1).some((e) => e.includes("Query("))) throw new Error("stock examples changed, review the guide");
  if (Object.keys(FONTS).join() !== "sans,serif,mono,rounded,inter,archivo,bricolage,fraunces,grotesk,jetbrains-mono") throw new Error("font choices changed, review the themes topic");

  // A long list of what a component holds is written as a group the guide defines once: Card's
  // content as CardItem[], Drawer's as (CardItem except Drawer)[], Tab's as (SectionItem except Tabs)[].
  const itemGroups = groupsOf(library.toJSONSchema().$defs as Parameters<typeof groupsOf>[0]);
  const grouped = (text: string) =>
    text.replace(/\(([A-Z]\w*(?: \| [A-Z]\w*)+)\)\[\]/g, (union, members: string) => {
      const short = shortList(members.split(" | "), itemGroups);
      return short === null ? union : short.includes(" ") ? `(${short})[]` : `${short}[]`;
    });
  const lines = library.prompt({ examples: [] }).split("\n");
  const signatures = Object.fromEntries(
    Object.keys(library.components).map((name) => {
      const line = lines.find((l) => l.startsWith(`${name}(`));
      if (!line) throw new Error(`no signature for ${name}`);
      return [name, grouped(line)];
    }),
  );
  const sig: Sig = (names) => names.map((name) => signatures[name]!).join("\n");

  // The tokens ThemeProvider sets, as the camelCase keys its lightTheme/darkTheme props take.
  const css = renderToStaticMarkup(createElement(ThemeProvider));
  const hinted = Object.keys(PRESET_HINTS);
  if (hinted.length !== PRESET_NAMES.length || PRESET_NAMES.some((name) => !hinted.includes(name))) throw new Error("presets changed, review PRESET_HINTS");
  const tokens = [...css.matchAll(/--openui-dashboard-([a-z0-9-]+):/g)].map((m) => m[1]!.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()));
  const missing = COMMON_TOKENS.filter((t) => !tokens.includes(t));
  if (missing.length > 0) throw new Error(`theme tokens changed, review the themes topic: ${missing.join(", ")}`);

  // The core guide: the language and built-ins (condensed from the stock sections), the four layout
  // components, the rules every program needs, one example, and where the rest is. The stock sections on
  // streaming, examples and final checks are left out: a saved program does not stream, and the save
  // check reports what the final checks would find.
  const core = createLibrary({
    root: library.root,
    components: CORE.map((name) => library.components[name]!),
    componentGroups: [{ ...structure, notes: notes(structure) }],
  });
  const stock = core.prompt({ bindings: promptOptions.bindings, examples: [] });
  const syntaxSha = createHash("sha256").update(section(stock, "Syntax Rules")).digest("hex");
  if (syntaxSha !== STOCK_SYNTAX_SHA256) throw new Error(`stock syntax rules changed (${syntaxSha}), review SYNTAX`);
  const unnamed = [...section(stock, "Built-in Functions").matchAll(/^(@\w+)\(/gm)].map((m) => m[1]!).filter((name) => !BUILTINS.includes(`${name}(`));
  if (unnamed.length > 0) throw new Error(`stock built-ins changed, review BUILTINS: ${unnamed.join(", ")}`);
  const layout = edit(
    section(stock, "Component Signatures"),
    "## Component Signatures\n\nArguments marked with ? are optional. Sub-components can be inline or referenced; prefer references for better streaming.\nProps marked `$binding<type>` accept a `$variable` reference for two-way binding.\n\n### Structure",
    `## Layout components\n\nArguments marked ? are optional. ${GROUP_DEFINITIONS}`,
  );
  const designed = edit(
    edit(edit(edit(layout, STOCK_STORY, STORY), STOCK_GROUPS, GROUPS), ": 400 for charts, 560 for tables, GeoMap and Flow, 480 for PointMap and Cohorts, 320 for summaries (Stat, KeyValues, SegmentedBar).", "."),
    ', e.g. Card("Top sources", [Leaderboard(...)], "half", "Visitors", [ChipFilter($sourceBy, [{value: "channel", label: "Channel"}, {value: "domain", label: "Domain"}])])',
    " (topic filters)",
  );
  // What Section and Card hold is a group defined in the first line, so the always-loaded guide does not
  // grow with each new component; each topic says where its own components go.
  const layoutGuide = grouped(designed);
  const placed = rules();
  const bullets = (list: string[] = []) => list.map((rule) => `- ${rule}`).join("\n");
  const more = [
    ...groups.map((g) => `- ${topicOf(g)}: ${g.components.join(", ")}`),
    `- views: ${VIEWS.join(", ")}: tabs, drill-down, search and notes.`,
    `- extras: ${EXTRAS.join(", ")}: dials, calendars, words, trees and folds.`,
    ...PACKS.map((p) => `- ${p.topic}: ${p.names.join(", ")}: ${p.summary}.`),
    "- frame: Frame, your own sandboxed HTML, CSS and JS.",
    "- live-data: Query over files, git, the pull request or data you fetch; Freshness, RefreshButton.",
    "- mcp: MCP and web API connection sources.",
    "- scripts: script sources, which only the user can approve.",
    "- themes: dashboard_save's theme: colours, fonts, mode, density, card look, presets.",
    "- guide: this text.",
  ];
  const guide = [
    PREAMBLE,
    SYNTAX,
    layoutGuide,
    BUILTINS,
    `## Rules\n\n${bullets(placed.guide)}`,
    SAFE,
    INLINE,
    `## Example\n\nInvented data, saved with theme {preset: "pastel"} for a plant shop:\n${CORE_EXAMPLE}`,
    BEFORE_SAVE,
    `## More components and detail\n\nBefore you use a component beyond these four, get its signature: dashboard_get with components: ["Bars", "Table"], or topic: a group below for all its signatures, which to pick and an example (no need to get those components too).\n${more.join("\n")}`,
  ].join("\n\n");

  // Every static example shown, by topic: the filters, composition and comparison groups (the shop and the
  // two static stock examples), views, the core guide, frame and extras. EXAMPLES keeps that order.
  const groupExamples: Record<string, string> = { filters: SHOP, composition: examples[1]!, comparison: examples[2]! };
  const groupTopic = (g: (typeof groups)[number]) => {
    const topic = topicOf(g);
    const advice = [notes(g).join(" "), bullets(placed[topic])].filter(Boolean).join("\n");
    const example = groupExamples[topic] ? `\n\nExample with invented data:\n${groupExamples[topic]}` : "";
    return [topic, `## ${g.name}\n\n${advice}\n\n${sig(g.components)}${example}`];
  };
  const topics: Record<string, string> = {
    guide,
    ...Object.fromEntries(groups.map(groupTopic)),
    views: `${OWN}\n\n${sig(VIEWS)}\n\nExample with invented data:\n${TICKETS}`,
    extras: EXTRAS_TEXT(sig),
    ...Object.fromEntries(PACKS.map((p) => [p.topic, pack(p, sig)])),
    frame: frame(sig),
    "live-data": live(sig),
    mcp: MCP,
    scripts: SCRIPTS,
    themes: themes(tokens),
  };
  const unplaced = Object.keys(placed).filter((topic) => !(topic in topics));
  if (unplaced.length > 0) throw new Error(`rules for unknown topics: ${unplaced.join(", ")}`);

  const server = [
    "// Generated by scripts/generate.ts from ui/library.tsx. Do not edit: run `npm run generate`.",
    'import type { LibraryJSONSchema } from "@openuidev/lang-core";',
    "",
    `export const ROOT = ${JSON.stringify(library.root)};`,
    `export const SCHEMA: LibraryJSONSchema = JSON.parse(${JSON.stringify(JSON.stringify(library.toJSONSchema()))});`,
    "/** The plugin's one skill (skills/<name>/SKILL.md); its body is GUIDE. */",
    `export const SKILL_NAME = ${JSON.stringify(SKILL_NAME)};`,
    "/** The core authoring guide: the skill's body, and dashboard_get's answer with no arguments. */",
    `export const GUIDE = ${JSON.stringify(guide)};`,
    "/** The detail topics dashboard_get serves by name, guide included; the guide names every one. */",
    `export const TOPICS: Record<string, string> = { guide: GUIDE, ...${JSON.stringify({ ...topics, guide: undefined }, null, 2)} };`,
    "/** Every static example the guide and its topics show: filters, composition, comparison, views, the guide, frame, extras, stat-cards, more-charts, time-charts, people, layout, elements, plans. */",
    `export const EXAMPLES: string[] = ${JSON.stringify([SHOP, examples[1]!, examples[2]!, TICKETS, CORE_EXAMPLE, FRAME_EXAMPLE, EXTRAS_EXAMPLE, ...PACKS.map((p) => p.example)], null, 2)};`,
    "/** The live-data topic's example; it declares one source, orders. */",
    `export const LIVE_EXAMPLE = ${JSON.stringify(LIVE_EXAMPLE)};`,
    "/** The scripts topic's example: the source it declares and its program. */",
    `export const SCRIPT_EXAMPLE = ${JSON.stringify({ source: SCRIPT_SOURCE, program: SCRIPT_EXAMPLE })};`,
    `export const SIGNATURES: Record<string, string> = ${JSON.stringify(signatures, null, 2)};`,
    `export const THEME_TOKENS = ${JSON.stringify(tokens)} as const;`,
    "",
  ].join("\n");
  // JSON-quoted, so the YAML frontmatter cannot break on a colon in the description.
  const skill = `---\nname: ${SKILL_NAME}\ndescription: ${JSON.stringify(SKILL_DESCRIPTION)}\n---\n\n${guide}\n`;
  return { server, skill };
}

/** The skill's file, relative to this one. */
export const SKILL_FILE = new URL(`../skills/${SKILL_NAME}/SKILL.md`, import.meta.url);

if (import.meta.main) {
  // Node loads neither .tsx nor .css, so ui/library.tsx comes through Vite's module runner. Its
  // dependencies stay external (Node's own copies), the same instances this file uses. Styles are
  // stubbed: the schema and prompt don't need them, and Vite's CSS plugin fails under runnerImport.
  const { runnerImport } = await import("vite");
  const entry = fileURLToPath(new URL("../ui/library.tsx", import.meta.url));
  const noCss = { name: "no-css", enforce: "pre" as const, resolveId: (id: string) => (id.endsWith(".css") ? "\0no-css" : null), load: (id: string) => (id === "\0no-css" ? "export {}" : null) };
  const { module } = await runnerImport<typeof import("../ui/library")>(entry, { configFile: false, logLevel: "warn", plugins: [noCss] });
  const { server, skill } = generate(module.library);
  writeFileSync(new URL("../server/generated.ts", import.meta.url), server);
  mkdirSync(new URL(".", SKILL_FILE), { recursive: true });
  writeFileSync(SKILL_FILE, skill);
  console.log(`server/generated.ts and skills/${SKILL_NAME}/SKILL.md written; guide ${skill.length} chars with its frontmatter`);
}
