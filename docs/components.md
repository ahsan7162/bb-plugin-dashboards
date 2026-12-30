# Components

A dashboard is one [OpenUI Lang](https://www.openui.com) program whose root is `Dashboard`. It can use 104 components: the 45 of OpenUI's dashboard component library (`@openuidev/dashboard-library`, MIT), with their props unchanged except Card's added `look`, and 59 that this plugin adds for tabs, drill-down, search, notes, free-form content, live data, extra charts, trackers, time, stat cards, people and layout. This page lists every one with its signature, as the agent sees it, and a one-line purpose. Signatures here are copied from the plugin's generated file (`server/generated.ts`), which is built from the merged library by `npm run generate`.

<!-- SCREENSHOT components-dark.png (the picture is ready at screenshots/components-dark.png): a support queue dashboard, dark mode: Tabs (Open, Solved), a warning Callout, an AskAgent button, a SearchBox, a Toggle, a RecordList with status Badges and one record picked, and that record's details Drawer with key-values, Markdown notes and a LinkOut. Rules for a replacement: about 1,580 px wide (at least 1,200), PNG under 2 MiB, stock bb theme, invented data only, no thread list or project name. To show it, add this line here: ![A support queue dashboard with tabs, a warning callout, an AskAgent button, search, a toggle, a record list with status badges and the details drawer of the picked record](screenshots/components-dark.png) and, if you want it, this caption on its own line: *The plugin's own components: tabs, a callout, AskAgent, search, a toggle, a record list and the drawer for the picked record.* -->

How to read a signature:

- Arguments are positional. `?` marks an optional one; pass `null` to skip an optional argument before one you need.
- `$binding<type>` takes a `$variable`, which the component reads and writes. That is how filters, tabs and inputs change what other components show, without a model call.
- Three argument types are shared:
  - `Format` = `"number" | "compact" | "currency" | "currency-compact" | "currency-precise" | "percent" | "ratio" | "multiplier" | "duration" | "ms" | "days"`, or `{type, currency?, decimals?, prefix?, suffix?}` to override, for example `{type: "number", suffix: " seats"}`.
  - `Width` = `"quarter" | "third" | "half" | "two-thirds" | "three-quarters" | "full"`.
  - `GoodWhen` = `"up" | "down" | "neutral"`: which direction of change is good news.

Where things go: `Dashboard` holds an optional `FilterBar` first, then `Section`s. A `Section` holds `Kpis` strips, `Row`s, `Bento`s and the plugin's full-width components. A `Row` or `Bento` holds `Card`s only. Every chart, map, `Table`, `Stat`, `Goal` and `KeyValues` goes inside a `Card`. The save check refuses a component placed anywhere its parent does not allow (see [agents.md](agents.md#the-save-check)).

## OpenUI's dashboard library (45)

### Structure

| Component | Purpose |
| --- | --- |
| Dashboard | The root. |
| Section | A titled group of KPI strips and rows of cards; `""` as title for the lead KPI section. |
| Row | Cards side by side on a 12-column grid, all the same height. |
| Card | A titled box holding one visual (often with a `Stat` above it), with optional width, subtitle and its own filter controls. |

```text
Dashboard(children: (FilterBar | Section)[])
Section(title: string, rows: (Kpis | Row | Tabs | Drawer | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | Collapsible | Tiles | Quote | Hero | Bento | Box | Text | Panes)[], description?: string)
Row(items: Card[], height?: 240 | 320 | 400 | 480 | 560 | 640)
Card(title: string, content: (Stat | TimeSeries | SmallMultiples | Bars | Dumbbell | Distribution | Donut | Treemap | Waterfall | Intervals | StatusTimeline | Flow | Scatter | GeoMap | PointMap | Funnel | Cohorts | Heatmap | Table | Leaderboard | Goal | SegmentedBar | KeyValues | Drawer | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | RecordList | Badge | LinkOut | Gauge | Radar | CalendarHeatmap | WordCloud | Tree | Timeline | Steps | Board | Gantt | Countdown | Clock | Log | Icon | SparkCard | Rings | LiquidGauge | Bullet | Counter | Compare | Meter | Sunburst | CirclePack | Chord | Bump | Streamgraph | Ridgeline | Rose | Waffle | Candlestick | Network | People | Podium | Agenda | Tiles | Quote | Box | Text)[], width?: Width, subtitle?: string, controls?: (ChipFilter | SelectFilter)[], look?: "glass" | "gradient" | "tint" | "edge" | "glow")
```

### Filters

| Component | Purpose |
| --- | --- |
| FilterBar | Sticky row of dashboard-wide filters at the top. |
| PeriodPicker | Segmented control for a few date presets such as 7D and 30D. |
| DateRangeFilter | Dropdown of date presets plus a calendar for a custom range. |
| ChipFilter | Pills for 2 to 6 segments, one always selected. |
| SelectFilter | Dropdown for one value out of a longer list. |
| MultiSelectFilter | Dropdown with checkboxes for several values. |
| CompareToggle | Overlays previous-period data on every chart that has it. |

```text
FilterBar(filters: (PeriodPicker | DateRangeFilter | ChipFilter | SelectFilter | MultiSelectFilter | CompareToggle)[])
PeriodPicker(value: $binding<string>, options: {value: string, label?: string}[])
DateRangeFilter(value: $binding<string>, options?: {value: string, label?: string}[], label?: string)
ChipFilter(value: $binding<string>, options: {value: string, label?: string}[], label?: string)
SelectFilter(value: $binding<string>, options: {value: string, label?: string}[], label: string)
MultiSelectFilter(value: $binding<string[]>, options: {value: string, label?: string}[], label: string)
CompareToggle(label?: string, defaultOn?: boolean, value?: $binding<string>, options?: {value: string, label?: string}[])
```

### Metrics

| Component | Purpose |
| --- | --- |
| Kpis | A strip of KPI tiles that lays itself out, up to 6 per row. |
| Kpi | One stat tile: a number with its change against the previous period, or a short text with a status dot. |
| Trend | A Kpi's sparkline. |
| Progress | A Kpi's progress toward a target. |
| Split | What a Kpi's total is made of, up to 3 parts. |
| States | A Kpi's status strip, one dot per period. |
| Stat | A headline number at the top of a Card. |
| KeyValues | Label and value fact rows. |
| KeyValue | One row of KeyValues. |
| Goal | Progress toward a target, with pace; several stack in one Card. |

```text
Kpis(items: Kpi[])
Kpi(label: string, value?: number | string, format?: Format, previous?: number, goodWhen?: GoodWhen, hint?: string, chart?: Trend | Progress | Split | States, tone?: "good" | "bad" | "warning" | "info" | "neutral")
Trend(values: number[], previous?: number[])
Progress(target: number)
Split(labels: string[], values: number[])
States(states: ("good" | "warning" | "bad" | null)[])
Stat(value?: number, format?: Format, previous?: number, goodWhen?: GoodWhen, label?: string)
KeyValues(rows: KeyValue[])
KeyValue(label: string, value: number | string, format?: Format, previous?: number, goodWhen?: GoodWhen)
Goal(label: string, value: number, target: number, format?: Format, pace?: number, goodWhen?: GoodWhen, previous?: number)
```

### Tables

| Component | Purpose |
| --- | --- |
| Table | Sortable, paged table with optional totals row, search text and grouping. |
| Column | One column; its kind decides how cells draw (number, bar, delta, badge, sparkline, chip, date, progress, states, link, person and more). |

```text
Table(columns: Column[], pageSize?: number, totals?: boolean, search?: string, groupBy?: string)
Column(label: string, values: (string | number | null | number[] | string[])[], kind?: "text" | "primary" | "number" | "bar" | "delta" | "badge" | "sparkline" | "chip" | "date" | "progress" | "states" | "link" | "person", format?: Format, tones?: Record<string, "good" | "bad" | "warning" | "info" | "neutral">, goodWhen?: GoodWhen, total?: "sum" | "average")
```

### Trends

| Component | Purpose |
| --- | --- |
| TimeSeries | A metric over time as line, area or bars, with targets, event markers and a forecast. |
| Series | One series of a chart, with optional previous values and a shaded band. |
| Reference | A target or limit line. |
| Marker | An event on a TimeSeries' time axis, such as a deploy. |
| SmallMultiples | A grid of small charts on one shared scale. |
| StatusTimeline | Up, degraded or down per service over time. |

```text
TimeSeries(labels: string[], series: Series[], type?: "line" | "area" | "bar", format?: Format, stacked?: boolean | "percent", references?: Reference[], goodWhen?: GoodWhen, markers?: Marker[], curve?: "smooth" | "linear" | "step", forecastFrom?: string)
Series(name: string, values: number[], previous?: number[], mark?: "line" | "area" | "bar", lows?: number[], highs?: number[])
Reference(label: string, value: number, axis?: "y" | "x")
Marker(label: string, at: string)
SmallMultiples(labels: string[], series: Series[], type?: "area" | "line", format?: Format, columns?: number)
StatusTimeline(labels: string[], periods: string[], states: ("good" | "warning" | "bad" | null)[])
```

### Comparison

| Component | Purpose |
| --- | --- |
| Bars | Values across categories, grouped, stacked or diverging around zero. |
| Leaderboard | A ranked list with inline bars and change against the previous period. |
| Dumbbell | Two values per category joined by a line (before and after). |
| Distribution | One box plot per category. |
| Intervals | Estimates with confidence intervals (a forest plot). |

```text
Bars(labels: string[], series: Series[], format?: Format, orientation?: "horizontal" | "vertical", stacked?: boolean | "percent", goodWhen?: GoodWhen, references?: Reference[], diverging?: string[])
Leaderboard(labels: string[], values: number[], format?: Format, previous?: number[], goodWhen?: GoodWhen, limit?: number)
Dumbbell(labels: string[], before: number[], after: number[], format?: Format, beforeLabel?: string, afterLabel?: string, goodWhen?: GoodWhen)
Distribution(labels: string[], mins: number[], q1s: number[], medians: number[], q3s: number[], maxes: number[], format?: Format)
Intervals(labels: string[], estimates: number[], lows: number[], highs: number[], format?: Format, baseline?: number, baselineLabel?: string, goodWhen?: GoodWhen)
```

### Composition

| Component | Purpose |
| --- | --- |
| Donut | Part of a whole with the total as the headline, up to 8 parts. |
| SegmentedBar | Part of a whole as one bar with a legend, up to 8 parts. |
| Treemap | Many or nested parts as rectangles sized by value. |
| Waterfall | How a total moved through signed changes, with optional subtotals. |

```text
Donut(labels: string[], values: number[], format?: Format, centerLabel?: string, previous?: number[])
SegmentedBar(labels: string[], values: number[], format?: Format, previous?: number[])
Treemap(labels: string[], values: number[], format?: Format, previous?: number[], groups?: string[])
Waterfall(labels: string[], values: number[], format?: Format, endLabel?: string, goodWhen?: GoodWhen, subtotals?: string[])
```

### Flow

| Component | Purpose |
| --- | --- |
| Funnel | Ordered conversion steps with step-to-step conversion; the weakest step is flagged. |
| Flow | A Sankey diagram of a quantity moving between stages. |

```text
Funnel(labels: string[], values: number[], format?: Format, previous?: number[], shape?: "bars" | "funnel", segments?: Series[], basis?: "step" | "start")
Flow(from: string[], to: string[], values: number[], format?: Format, previous?: number[])
```

### Relationships

| Component | Purpose |
| --- | --- |
| Scatter | Two measures per item, with optional size, groups and reference lines. |
| Heatmap | Magnitude across two categories, such as weekday by hour. |
| Cohorts | A retention grid by cohort and period. |

```text
Scatter(labels: string[], xs: number[], ys: number[], xLabel: string, yLabel: string, xFormat?: Format, yFormat?: Format, sizes?: number[], groups?: string[], references?: Reference[], sizeLabel?: string, quadrants?: string[])
Heatmap(rows: string[], columns: string[], values: number[], format?: Format, showValues?: boolean, midpoint?: number, view?: "count" | "total" | "row")
Cohorts(cohorts: string[], periods: string[], values: number[], sizes?: number[], format?: Format, view?: "percent" | "people", showValues?: boolean)
```

### Maps

| Component | Purpose |
| --- | --- |
| GeoMap | A choropleth of values by country or US state, with a ranked list. |
| PointMap | Values at places as sized circles on a world or US map, with a ranked list. |

```text
GeoMap(region: "world" | "us", labels: string[], values: number[], format?: Format, previous?: number[], goodWhen?: GoodWhen, limit?: number, view?: "count" | "total")
PointMap(region: "world" | "us", labels: string[], lats: number[], lons: number[], values: number[], format?: Format, previous?: number[], goodWhen?: GoodWhen, groups?: string[], valueLabel?: string)
```

## The plugin's own components (55)

These were written for this plugin and joined to the library with its `extend` function (`ui/library.tsx`). The first 17 are below; the rest have their own sections: [extras](#extras-charts-trackers-time-and-folds), [stat cards](#stat-cards-big-numbers-rings-tanks-and-meters), [more charts](#more-charts-hierarchies-flows-ranks-and-shapes), [people and content](#people-and-content) and [layout](#layout-bento-card-looks-and-presets). All of them only display data or change what is shown; none can write anywhere. Their animations are short (about 120 to 700 ms) and play once, except LiquidGauge's wave, which runs for under 5 seconds when it appears and again on hover. All motion turns off under the system's reduced-motion setting.

| Component | Purpose |
| --- | --- |
| Tabs | Several views in one Section, one shown at a time. |
| Tab | One view of Tabs: a label and what a Section holds. |
| Drawer | A details panel, shown in place while its `$variable` holds a value; its close button clears it. |
| RecordList | Items from a system (issues, incidents, orders); picking one writes its id to a `$variable`. |
| Record | One item of a RecordList: id, title, status, owner, age and link. |
| SearchBox | A text box that sets a `$variable` for filtering a list or a Table. |
| Toggle | An on/off view option. |
| Slider | A number the user drags, such as a threshold or "top N". |
| Badge | A coloured status word. |
| LinkOut | A link that opens an `http` or `https` address in your browser. |
| Markdown | Written explanation between the charts, drawn by bb's Markdown renderer. |
| Callout | A highlighted note: info, warning, error or success. |
| Empty | What to show, and why, when there is nothing to show. |
| AskAgent | A button that sends a question about the dashboard to the agent (one model turn per click). |
| Frame | Free HTML, CSS and JavaScript in a sandboxed frame with no network. |
| Freshness | When a source last answered and how it refreshes. |
| RefreshButton | Refreshes every source now, or one source. |

```text
Tabs(tabs: Tab[], value?: $binding<string>)
Tab(label: string, rows: (Kpis | Row | Drawer | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | Collapsible | Tiles | Quote | Hero | Bento | Box | Text | Panes)[])
Drawer(title: string, value: $binding<string | number | boolean>, content: (Stat | TimeSeries | SmallMultiples | Bars | Dumbbell | Distribution | Donut | Treemap | Waterfall | Intervals | StatusTimeline | Flow | Scatter | GeoMap | PointMap | Funnel | Cohorts | Heatmap | Table | Leaderboard | Goal | SegmentedBar | KeyValues | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | RecordList | Badge | LinkOut | Gauge | Radar | CalendarHeatmap | WordCloud | Tree | Timeline | Steps | Board | Gantt | Countdown | Clock | Log | Icon | SparkCard | Rings | LiquidGauge | Bullet | Counter | Compare | Meter | Sunburst | CirclePack | Chord | Bump | Streamgraph | Ridgeline | Rose | Waffle | Candlestick | Network | People | Podium | Agenda | Tiles | Quote)[])
RecordList(records: Record[], selected?: $binding<string | number>, tones?: Record<string, "neutral" | "good" | "bad" | "warning" | "info">)
Record(id: string | number, title: string, status?: string, owner?: string, age?: string, link?: string)
SearchBox(value: $binding<string>, placeholder?: string)
Toggle(value: $binding<boolean>, label: string)
Slider(value: $binding<number>, label: string, min: number, max: number, step?: number)
Badge(text: string, tone?: "neutral" | "good" | "bad" | "warning" | "info")
LinkOut(label: string, url: string)
Markdown(text: string)
Callout(text: string, tone?: "info" | "warning" | "error" | "success", title?: string)
Empty(title: string, reason?: string)
AskAgent(label: string, message: string)
Frame(title: string, html: string, data?: any, height?: number, value?: $binding<any>)
Freshness(source: string)
RefreshButton(label?: string, source?: string)
```

Where they go: `Tabs` only in a Section's rows. `Drawer` in a Card's content or in a Section's or Tab's rows. `RecordList`, `Badge` and `LinkOut` only in a Card's or Drawer's content. `Tab` only inside Tabs, `Record` only inside a RecordList or a Board. The rest go in a Card's or Drawer's content, or straight into a Section's, Tab's or Collapsible's rows, where they take the full width. Nothing new goes into a Row.

### Tabs and Tab

`Tabs([Tab("Overview", [...]), Tab("Errors", [...])], $tab)`. A Tab holds the same things a Section holds. Binding `value` to a `$variable` (`$tab = "Overview"`) lets other components read which tab is shown; without it, the first tab shows first. Arrow keys, Home and End move between tabs.

### RecordList, Record and Drawer

A RecordList shows items with a title, a status badge (coloured by `tones`), an owner, an age and, when a `link` is given, a small link that opens the item in its home system. Picking an item writes its id to the bound `$variable`; picking it again clears it. A Drawer bound to the same `$variable` opens in place, where the program puts it, while the `$variable` holds a value. Escape or its close button clears it and returns the focus to the picked item.

### SearchBox, Toggle and Slider

Each sets a `$variable` that other statements read. A SearchBox's text is read with `@Filter(rows, "title", "contains", $q)` (case-sensitive; an empty text keeps every row) or passed as a Table's `search`. A Toggle is read in a ternary: `$failing ? @Filter(rows, "status", "==", "Failing") : rows`. A Slider keeps its value between `min` and `max`.

### Badge, LinkOut, Markdown, Callout and Empty

Display only. LinkOut and a Record's link open only `http` and `https` addresses. A written-in address with another scheme is refused when the dashboard is saved; one that arrives from data does not open (LinkOut shows its label as plain text, and the Record shows no link).

### AskAgent

`AskAgent("Explain this spike", "Why did checkout errors rise on Tuesday?")`. A click sends the message to a thread, prefixed with the dashboard's title and id: the thread whose side panel shows the dashboard, or, on the Dashboards page, the thread it was made in. When bb reports that thread at 150,000 tokens or more, it goes to the dashboard's helper chat instead (see [The helper chat](data-sources.md#the-helper-chat)). Each click costs one model turn, and the button waits up to 30 seconds before it can send again. The button shows only its label; the message was written by the agent that built the dashboard. Old versions cannot send it.

### Frame

`Frame(title, html, data?, height?)` draws what no component can: its HTML, CSS and JavaScript run in two nested sandboxed frames with no network. Nothing loads from outside, images work only as `data:` URLs, and links and navigation inside it are blocked; put a LinkOut beside it instead. `data` is passed in: the frame's script reads `window.frameData` or listens for the `framedata` event (`event.detail`). Its CSS can use the dashboard's colours, which follow light and dark mode: `var(--ink)`, `var(--secondary)`, `var(--muted)`, `var(--accent)`, `var(--border)`, `var(--surface)`, `var(--subtle)`, `var(--page)`, `var(--good)`, `var(--bad)`, `var(--warning)`, `var(--series-1)` to `var(--series-8)` and `var(--radius)`; its fonts are the dashboard's, with `var(--display)` for the theme's display font. With `value` bound to a `$variable`, the script's `frameSet(v)` writes `v` to it (JSON of up to 4 KB, into that one variable only), so a custom widget can pick what other components show. The frame fits its content's height (240 px to start, at most 4,000 px). If code inside it tries to leave the page, the frame is removed and a note says so. See [security-and-privacy.md](security-and-privacy.md#the-frame-sandbox).

### Freshness and RefreshButton

`Freshness("orders")` shows "Updated 2 minutes ago · refreshes itself", or "refresh asks the agent" for an agent source, or why a script source is not running. `RefreshButton()` re-runs every source; `RefreshButton("Refresh incidents", "incidents")` only one. Both learn the times and kinds from the panel, not from the program, so a program cannot make them claim anything. See [data-sources.md](data-sources.md#refresh-freshness-and-the-refresh-button).

## Extras: charts, trackers, time and folds

Thirteen more of the plugin's own, for what dashboards, trackers and status pages often need and the library does not draw. Like the rest, they only show data or change what is shown. The agent finds Timeline, Steps, Board, Gantt, Countdown, Clock and Log in the `plans` topic and the rest in the `extras` topic.

| Component | Purpose |
| --- | --- |
| Gauge | One value on a dial with good, warning and bad zones. |
| Radar | Several items compared across 3 to 10 measures. |
| CalendarHeatmap | A value per day on a calendar of weeks. |
| WordCloud | Words sized by how often they come up. |
| Tree | A hierarchy that folds open, with optional values. |
| Timeline | Dated events down a line, each with a tone. |
| Steps | Ordered stages: done, active, failed or to do. |
| Board | Records in kanban columns by status; picking one writes its id to a `$variable`. |
| Gantt | Tasks as bars from start to end date, with milestones and today. |
| Countdown | Time left until a moment, ticking. |
| Clock | The time now in several time zones. |
| Log | Log lines coloured by level, keeping to the newest. |
| Collapsible | A fold in a Section for detail most readers skip. |

```text
Gauge(label: string, value?: number, min: number, max: number, format?: Format, thresholds?: number[], goodWhen?: GoodWhen)
Radar(axes: string[], series: Series[], format?: Format, max?: number)
CalendarHeatmap(dates: string[], values: number[], format?: Format)
WordCloud(words: string[], weights: number[], format?: Format)
Tree(labels: string[], parents: (string | null)[], values?: number[], format?: Format)
Timeline(dates: string[], titles: string[], details?: string[], tones?: ("neutral" | "good" | "bad" | "warning" | "info" | null)[], people?: string[])
Steps(labels: string[], states: ("done" | "active" | "failed" | "todo" | null)[], notes?: string[])
Board(records: Record[], selected?: $binding<string | number>, columns?: string[], tones?: Record<string, "neutral" | "good" | "bad" | "warning" | "info">)
Gantt(labels: string[], starts: string[], ends: string[], groups?: string[])
Countdown(label: string, to: string, done?: string)
Clock(zones: string[], labels?: string[])
Log(lines: string[], levels?: string[], times?: string[])
Collapsible(title: string, rows: (Kpis | Row | Drawer | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | Tiles | Quote | Hero | Bento | Box | Text | Panes)[], open?: boolean)
```

Where they go: all but Collapsible only in a Card's or Drawer's content, like the library's charts. Collapsible goes in a Section's or Tab's rows and holds what a Section holds, but not another Collapsible or Tabs.

- Dates: CalendarHeatmap and Gantt take `"YYYY-MM-DD"`, Countdown an ISO date or date-time (a bare date is midnight UTC). Timeline and Log show their times as written.
- `format` is the library's `Format`. These components format numbers with their own copy of its presets, because the library does not export its formatter, so an edge case can read slightly differently (for example, the library's `"<0.1%"` for tiny shares).
- Board takes the same `Record`s as RecordList and writes the picked id the same way, so the [drill-down pattern](#the-drill-down-pattern) works with it unchanged. Its `columns` set the order and show empty columns.
- Gauge's one or two `thresholds` split the dial into zones. `goodWhen` orders them (`"up"`, the default: high is good; `"down"` for CPU, latency or errors). The value takes its zone's colour.
- CalendarHeatmap shows the last 53 weeks of its range, Radar up to 4 series, WordCloud the 60 heaviest words. Countdown ticks every second; Clock and Gantt's today line every 15 and 60 seconds. All of them, and Freshness, pause while the dashboard's tab is hidden and catch up when it shows. Log follows its newest line only while you are at the end of it; scroll up to read and it stays where you are.
- Each has a text alternative: a chart's `aria-label` sums it up, Steps says each state in words, and a Log is a scrolling box the keyboard can reach.

## Stat cards: big numbers, rings, tanks and meters

The agent finds these in the `stat-cards` topic.

| Component | Purpose |
| --- | --- |
| SparkCard | A headline number over an area chart of its recent values, with its change. |
| Rings | Progress toward up to 4 targets as nested rings, or one ring with its percent. |
| LiquidGauge | How full something is, as a round tank whose wave rolls for a few seconds. |
| Bullet | Measures against targets, each row on its own scale with poor, fair and good bands. |
| Counter | One big number that counts up, with a caption. |
| Compare | This period against the last: the number, its change and a bar for each. |
| Meter | A segmented bar that fills like a battery. |
| Icon | A built-in icon in a tinted circle, with a label. |

```text
SparkCard(label: string, value?: number, values: number[], format?: Format, previous?: number, goodWhen?: GoodWhen)
Rings(labels: string[], values: number[], targets: number[], format?: Format)
LiquidGauge(label: string, value?: number, max?: number, format?: Format, tone?: "neutral" | "good" | "bad" | "warning" | "info")
Bullet(labels: string[], values: number[], targets: number[], format?: Format, bands?: number[])
Counter(label: string, value?: number, format?: Format, caption?: string)
Compare(label: string, current?: number, previous?: number, format?: Format, goodWhen?: GoodWhen, currentLabel?: string, previousLabel?: string)
Meter(label: string, value?: number, max: number, format?: Format, segments?: number, goodWhen?: GoodWhen)
Icon(name: "activity" | "alert" | "bell" | "branch" | "bug" | "building" | "calendar" | "cart" | "chart" | "check" | "clock" | "cloud" | "code" | "coffee" | "cpu" | "crown" | "database" | "dollar" | "down" | "eye" | "flame" | "gift" | "globe" | "heart" | "info" | "layers" | "leaf" | "lock" | "mail" | "medal" | "message" | "package" | "percent" | "phone" | "pin" | "rocket" | "server" | "shield" | "smile" | "sparkles" | "star" | "target" | "timer" | "trophy" | "truck" | "up" | "user" | "users" | "wallet" | "wifi" | "x" | "zap", label?: string, tone?: "neutral" | "good" | "bad" | "warning" | "info")
```

Where they go: all in a Card's or Drawer's content. Numbers in SparkCard, Counter, Compare and Tiles count up once, in under a second, the first time they show, and change at once after that, so a live refresh never re-counts; screen readers get the final value straight away. Icon names are a fixed list (the save check names them all when one is wrong): activity, alert, bell, branch, bug, building, calendar, cart, chart, check, clock, cloud, code, coffee, cpu, crown, database, dollar, down, eye, flame, gift, globe, heart, info, layers, leaf, lock, mail, medal, message, package, percent, phone, pin, rocket, server, shield, smile, sparkles, star, target, timer, trophy, truck, up, user, users, wallet, wifi, x, zap. Tiles, Hero and Waffle take the same names.

## More charts: hierarchies, flows, ranks and shapes

The agent finds Bump, Streamgraph, Ridgeline and Candlestick in the `time-charts` topic and the rest in the `more-charts` topic.

| Component | Purpose |
| --- | --- |
| Sunburst | A hierarchy as rings around the total. |
| CirclePack | A hierarchy as nested bubbles sized by value. |
| Chord | Amounts moving between groups, as ribbons around a circle. |
| Bump | Ranks over time as lines that cross when places change. |
| Streamgraph | How a mix changes over time, as flowing layers. |
| Ridgeline | Many distributions or profiles stacked as overlapping ridges. |
| Rose | A polar area chart for cycles such as hours or weekdays. |
| Waffle | Shares as 100 squares, or as icons (a pictogram). |
| Candlestick | Open, high, low and close per period. |
| Network | Things and the links between them, laid out by force. |

```text
Sunburst(labels: string[], parents: (string | null)[], values: number[], format?: Format)
CirclePack(labels: string[], parents: (string | null)[], values: number[], format?: Format)
Chord(from: string[], to: string[], values: number[], format?: Format)
Bump(labels: string[], series: Series[], lowerIsBetter?: boolean)
Streamgraph(labels: string[], series: Series[], format?: Format)
Ridgeline(labels: string[], series: Series[])
Rose(labels: string[], values: number[], format?: Format)
Waffle(labels: string[], values: number[], format?: Format, icon?: "activity" | "alert" | "bell" | "branch" | "bug" | "building" | "calendar" | "cart" | "chart" | "check" | "clock" | "cloud" | "code" | "coffee" | "cpu" | "crown" | "database" | "dollar" | "down" | "eye" | "flame" | "gift" | "globe" | "heart" | "info" | "layers" | "leaf" | "lock" | "mail" | "medal" | "message" | "package" | "percent" | "phone" | "pin" | "rocket" | "server" | "shield" | "smile" | "sparkles" | "star" | "target" | "timer" | "trophy" | "truck" | "up" | "user" | "users" | "wallet" | "wifi" | "x" | "zap")
Candlestick(labels: string[], opens: number[], highs: number[], lows: number[], closes: number[], format?: Format)
Network(from: string[], to: string[], values?: number[], groups?: string[])
```

Where they go: all in a Card's or Drawer's content, like the library's charts. Sunburst and CirclePack take labels, parents and values like Tree; a parent's size is the sum of its leaves. Network's layout is worked out from the data alone, so the same data always draws the same picture. The wide ones (Bump, Streamgraph, Ridgeline, Candlestick, Network) measure their card and draw at 1:1, so their text stays small on a wide card.

## People and content

The agent finds these in the `people` topic.

| Component | Purpose |
| --- | --- |
| People | Initials avatars with name, role and a status dot, as cards or a stack. |
| Podium | The top three on a podium with medals, then the next places. |
| Agenda | A month calendar with event days marked and that month's events listed. |
| Hero | A report's title banner with a status pill and an icon. |
| Quote | A large highlighted quote with its author. |
| Tiles | A strip of KPI tiles with icons and changes. |

```text
People(names: string[], roles?: string[], tones?: ("neutral" | "good" | "bad" | "warning" | "info" | null)[], layout?: "cards" | "stack")
Podium(labels: string[], values: number[], format?: Format, lowerIsBetter?: boolean)
Agenda(dates: string[], titles: string[], tones?: ("neutral" | "good" | "bad" | "warning" | "info" | null)[], month?: string)
Hero(title: string, subtitle?: string, status?: string, tone?: "neutral" | "good" | "bad" | "warning" | "info", icon?: "activity" | "alert" | "bell" | "branch" | "bug" | "building" | "calendar" | "cart" | "chart" | "check" | "clock" | "cloud" | "code" | "coffee" | "cpu" | "crown" | "database" | "dollar" | "down" | "eye" | "flame" | "gift" | "globe" | "heart" | "info" | "layers" | "leaf" | "lock" | "mail" | "medal" | "message" | "package" | "percent" | "phone" | "pin" | "rocket" | "server" | "shield" | "smile" | "sparkles" | "star" | "target" | "timer" | "trophy" | "truck" | "up" | "user" | "users" | "wallet" | "wifi" | "x" | "zap")
Quote(text: string, author?: string, source?: string)
Tiles(labels: string[], values: (number | string | null)[], icons?: ("activity" | "alert" | "bell" | "branch" | "bug" | "building" | "calendar" | "cart" | "chart" | "check" | "clock" | "cloud" | "code" | "coffee" | "cpu" | "crown" | "database" | "dollar" | "down" | "eye" | "flame" | "gift" | "globe" | "heart" | "info" | "layers" | "leaf" | "lock" | "mail" | "medal" | "message" | "package" | "percent" | "phone" | "pin" | "rocket" | "server" | "shield" | "smile" | "sparkles" | "star" | "target" | "timer" | "trophy" | "truck" | "up" | "user" | "users" | "wallet" | "wifi" | "x" | "zap" | null)[], format?: Format, previous?: number[], goodWhen?: GoodWhen)
```

Where they go: People, Podium and Agenda in a Card's or Drawer's content; Tiles and Quote there or straight in a Section's, Tab's or Collapsible's rows; Hero only in those rows. Avatars are initials, never photos. Timeline's last argument, `people`, turns it into an activity feed with an avatar per event.

## Layout: Bento, Panes, card looks and presets

The agent finds these in the `layout` topic.

| Component | Purpose |
| --- | --- |
| Bento | Cards of mixed sizes packed on a 4-column grid. |
| Panes | Columns side by side in any proportions, for an app-like layout. |
| Pane | One column of Panes: Cards and anything a Section holds, stacked; can stay in view while the page scrolls. |

```text
Bento(cards: Card[], spans?: string[])
Panes(panes: Pane[], sizes?: number[])
Pane(items: (Card | Kpis | Row | Drawer | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | Tiles | Quote | Hero | Bento | Box | Text)[], sticky?: boolean, height?: 240 | 320 | 400 | 480 | 560 | 640)
Card(title: string, content: (Stat | TimeSeries | SmallMultiples | Bars | Dumbbell | Distribution | Donut | Treemap | Waterfall | Intervals | StatusTimeline | Flow | Scatter | GeoMap | PointMap | Funnel | Cohorts | Heatmap | Table | Leaderboard | Goal | SegmentedBar | KeyValues | Drawer | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | RecordList | Badge | LinkOut | Gauge | Radar | CalendarHeatmap | WordCloud | Tree | Timeline | Steps | Board | Gantt | Countdown | Clock | Log | Icon | SparkCard | Rings | LiquidGauge | Bullet | Counter | Compare | Meter | Sunburst | CirclePack | Chord | Bump | Streamgraph | Ridgeline | Rose | Waffle | Candlestick | Network | People | Podium | Agenda | Tiles | Quote | Box | Text)[], width?: Width, subtitle?: string, controls?: (ChipFilter | SelectFilter)[], look?: "glass" | "gradient" | "tint" | "edge" | "glow")
```

Bento goes straight in a Section's, Tab's or Collapsible's rows and holds Cards only. Each span is `"columns x rows"` (`"2x2"`, `"1x1"` by default); rows are at least 150 px and grow to fit; gaps fill in; on a narrow panel it falls to 2 columns.

Panes goes in the same places and holds Panes; `sizes` are each column's share, 1 to 12 (`[3, 5, 3]` for a list, its detail and a rail). A Pane holds Cards and anything a Section holds, stacked; each Card gets a library cell `height` px tall (320 by default) so its chart has room, and cards of numbers and text fit their content. `sticky` keeps a Pane in view while the page scrolls. Below 600 px the columns stack. Made for a wide screen: in the side panel two columns at most, or open it with Full page.

Card takes one more argument than the library's, `look`: `"glass"` (frosted), `"gradient"` (a soft wash of the accent), `"tint"`, `"edge"` (an accent bar on the left) or `"glow"` (an accent ring that glows). The theme's `look` gives every card one, and its `preset` restyles the whole dashboard in one word (see [themes-and-colours.md](themes-and-colours.md#layer-2-the-dashboards-own-theme)). Cards enter one after another when a view mounts.

## Elements: your own components

The agent finds these in the `elements` topic. When no component draws what a request needs (a race bib, a seat map, a scoreboard), the agent builds it from Boxes and Texts over the data, often with `@Each`, and styles it with the dashboard's own CSS (`theme.css`, see [themes-and-colours.md](themes-and-colours.md)).

| Component | Purpose |
| --- | --- |
| Box | A container with class names for the dashboard's CSS, holding Boxes, Texts and anything a Card holds; optionally a choice that writes a `$variable`. |
| Text | A piece of text or a formatted number with class names. |

```text
Box(class: string, children: (Stat | TimeSeries | SmallMultiples | Bars | Dumbbell | Distribution | Donut | Treemap | Waterfall | Intervals | StatusTimeline | Flow | Scatter | GeoMap | PointMap | Funnel | Cohorts | Heatmap | Table | Leaderboard | Goal | SegmentedBar | KeyValues | SearchBox | Toggle | Slider | Markdown | Callout | Empty | Frame | AskAgent | Freshness | RefreshButton | RecordList | Badge | LinkOut | Gauge | Radar | CalendarHeatmap | WordCloud | Tree | Timeline | Steps | Board | Gantt | Countdown | Clock | Log | Icon | SparkCard | Rings | LiquidGauge | Bullet | Counter | Compare | Meter | Sunburst | CirclePack | Chord | Bump | Streamgraph | Ridgeline | Rose | Waffle | Candlestick | Network | People | Podium | Agenda | Tiles | Quote | Box | Text)[], pick?: $binding<string | number>, value?: string | number, vars?: Record<string, string | number>)
Text(class: string, value?: string | number, format?: Format)
```

A class `court` is rendered as `bbu-court`, so the program's names never meet a class of bb's or the plugin's own (a Box of class `fixed inset-0` stays a plain box); the CSS styles `.bbu-court`. Names are lowercase letters, digits and `-`. `vars` become CSS variables (`{w: "42%"}` gives `--w`), each a number or a short CSS value with nothing that loads. With `pick` (a `$variable`) and `value`, a click or Enter writes the value, a second clears it, and the chosen Box carries `data-picked` and `aria-pressed`. A Card holding only Boxes and Texts fits its content.

## The drill-down pattern

Clicking a chart or a table filters when a filter offers what you clicked. The panel looks at the name under the pointer (a bar's or slice's tooltip title, an axis or row label, a table cell) and, when exactly one ChipFilter, SelectFilter or MultiSelectFilter has an option with that value or label, sets it. A second click sets the filter back to its starting value. The tooltip says "Click to filter" when it will. The program needs nothing for this beyond options named as the data is.

To open the details of one row instead, use the plugin's components:

1. Declare the selection: `$selected = null`.
2. A RecordList writes the picked record's id to it: `RecordList(@Each(rows, "r", Record(r.id, r.title, r.status, r.owner, r.age, r.link)), $selected, tones)`.
3. Look the picked row up with the filter built-ins: `picked = @First(@Filter(rows, "id", "==", $selected))`.
4. A Drawer bound to `$selected` shows its details: `Drawer(picked.title, $selected, [KeyValues([KeyValue("Owner", picked.owner)])])`.

None of this calls the model. The panel remembers `$selected`, like every other `$variable` you changed, in this browser (see [editing.md](editing.md)).

## Example program

An invented bike workshop's repair queue, with written-in data, a filter, a search box, a record list and a drawer. It passes the save check as written.

```text
root = Dashboard([filters, lead, queue])
$status = "all"
$selected = null
$q = ""
filters = FilterBar([ChipFilter($status, [{value: "all", label: "All"}, {value: "Waiting", label: "Waiting"}, {value: "In repair", label: "In repair"}, {value: "Ready", label: "Ready"}], "Status")])
lead = Section("", [Kpis([Kpi("Open jobs", @Count(open), "number"), Kpi("Ready for pickup", @Count(@Filter(jobs, "status", "==", "Ready")), "number"), Kpi("Average quote", @Round(@Avg(jobs.quote), 0), "currency")])])
queue = Section("Repair jobs", [Row([Card("Jobs", [SearchBox($q, "Search bikes"), RecordList(@Each(@Filter(shown, "bike", "contains", $q), "j", Record(j.id, j.bike, j.status, j.mechanic, j.age)), $selected, tones)], "two-thirds"), Card("Jobs by status", [Donut(["Waiting", "In repair", "Ready"], [@Count(@Filter(jobs, "status", "==", "Waiting")), @Count(@Filter(jobs, "status", "==", "In repair")), @Count(@Filter(jobs, "status", "==", "Ready"))], "number", "Jobs")], "third")]), details])
details = Drawer(picked.id + " · " + picked.bike, $selected, [KeyValues([KeyValue("Customer", picked.customer), KeyValue("Mechanic", picked.mechanic), KeyValue("Quote", picked.quote, "currency")]), Markdown(picked.notes)])
shown = $status == "all" ? jobs : @Filter(jobs, "status", "==", $status)
open = @Filter(jobs, "status", "!=", "Ready")
picked = @First(@Filter(jobs, "id", "==", $selected))
tones = {"Waiting": "warning", "In repair": "info", "Ready": "good"}
jobs = [{id: "J-201", bike: "Blue city bike", status: "Waiting", mechanic: "Amara", customer: "Priya Nair", age: "2d", quote: 120, notes: "Rear wheel is bent; a new one is **on order**."}, {id: "J-202", bike: "Red road bike", status: "In repair", mechanic: "Kenji", customer: "Tomás Ruiz", age: "1d", quote: 85, notes: "Gears re-indexed; brake pads next."}, {id: "J-203", bike: "Cargo bike", status: "Ready", mechanic: "Lucía", customer: "Ade Okafor", age: "4 h", quote: 60, notes: "Chain replaced and oiled."}]
```

The same dashboard over live data would replace `jobs` with a `Query` of a declared source; see [data-sources.md](data-sources.md).

## Related pages

- [data-sources.md](data-sources.md): loading data with `Query`.
- [themes-and-colours.md](themes-and-colours.md): how components take their colours.
- [agents.md](agents.md): how the agent finds these signatures (topics on demand).
- [limits.md](limits.md): component limits in one list.
