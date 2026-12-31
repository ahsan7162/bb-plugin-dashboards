// The one library dashboards render with: OpenUI's dashboard library (45 components) plus this
// plugin's own view components, added with the library's extend into Card.content and Section.rows
// (and into Tab.rows, Collapsible.rows and Drawer.content, which reuse those two unions). Nothing new goes in a Row,
// which holds Cards only. scripts/generate.ts builds the save check's schema and the guide from it.
// The Dashboard root keeps its schema and gains the live-data Bridge (ui/live.tsx), so every program
// carries it inside the Renderer.
import { library as dashboard } from "../vendor/dashboard-library.mjs";
import { useEffect, useState } from "react";
import type { ComponentRenderProps } from "@openuidev/react-lang";
import { Bridge, useLive } from "./live";
import { SETTLE_MS, Settled } from "./components/bound";
import { AskAgent, SearchBox, Slider, Toggle } from "./components/inputs";
import { Freshness, RefreshButton } from "./components/live";
import { RecordItem, RecordList } from "./components/records";
import { Badge, Callout, Empty, LinkOut, Log, Markdown } from "./components/text";
import { CalendarHeatmap, Gauge, Radar, Tree, WordCloud } from "./components/charts";
import { Board, Clock, Countdown, Gantt, Steps, Timeline } from "./components/plans";
import { Icon } from "./components/icons";
import { Bullet, Compare, Counter, LiquidGauge, Meter, Rings, SparkCard } from "./components/stats";
import { Bump, Candlestick, Chord, CirclePack, Network, Ridgeline, Rose, Streamgraph, Sunburst, Waffle } from "./components/plots";
import { Agenda, Hero, People, Podium, Quote, Tiles } from "./components/people";
import { Bars, Bento, Card, Pane, Panes } from "./components/layout";
import { Box, Text } from "./components/elements";
import { Frame } from "./components/frame";
import { Collapsible, Drawer, Tab, Tabs } from "./components/views";
import "./components/styles.css";
import "./chrome.css";

const CARD = ["Card.content", "Drawer.content", "Box.children"]; // inside a card, or a drawer or Box, which hold what a card holds
const SECTION = ["Section.rows", "Tab.rows", "Collapsible.rows", "Pane.items"]; // full width between Rows, or in a tab, fold or pane, which hold what a section holds

const Dashboard = dashboard.components.Dashboard!;
function DashboardWithBridge(props: ComponentRenderProps) {
  // Settled: entrances are over, so what mounts later (another tab, a changed part) does not play them.
  const [settled, setSettled] = useState(useLive().still === true);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="bbd-root" data-bbd-settled={settled ? "" : undefined}>
      <Bridge />
      <Settled.Provider value={settled}>
        <Dashboard.component {...props} />
      </Settled.Provider>
    </div>
  );
}

export const library = dashboard.extend({
  components: {
    override: [{ ...Dashboard, component: DashboardWithBridge }, Card, Bars], // Card gains an optional look; Bars a long-label marker
    add: [
      { component: Tabs, slots: ["Section.rows"] },
      Tab, // only inside Tabs
      { component: Drawer, slots: ["Card.content", ...SECTION] },
      ...[SearchBox, Toggle, Slider, Markdown, Callout, Empty, Frame, AskAgent, Freshness, RefreshButton].map((component) => ({ component, slots: [...CARD, ...SECTION] })),
      ...[RecordList, Badge, LinkOut].map((component) => ({ component, slots: CARD })),
      RecordItem, // only inside RecordList and Board
      // Charts, trackers and time: like the library's charts, only inside a Card (or a Drawer).
      ...[Gauge, Radar, CalendarHeatmap, WordCloud, Tree, Timeline, Steps, Board, Gantt, Countdown, Clock, Log].map((component) => ({ component, slots: CARD })),
      { component: Collapsible, slots: ["Section.rows", "Tab.rows"] }, // a fold in a Section or Tab, never inside another
      // Stat cards, more charts, people: in a Card; Tiles and Quote also full width; Hero only full width.
      ...[Icon, SparkCard, Rings, LiquidGauge, Bullet, Counter, Compare, Meter].map((component) => ({ component, slots: CARD })),
      ...[Sunburst, CirclePack, Chord, Bump, Streamgraph, Ridgeline, Rose, Waffle, Candlestick, Network].map((component) => ({ component, slots: CARD })),
      ...[People, Podium, Agenda].map((component) => ({ component, slots: CARD })),
      ...[Tiles, Quote].map((component) => ({ component, slots: [...CARD, ...SECTION] })),
      { component: Hero, slots: SECTION },
      { component: Bento, slots: SECTION }, // cards of mixed sizes, beside the library's Rows
      Pane, // only inside Panes
      ...[Box, Text].map((component) => ({ component, slots: [...CARD, ...SECTION] })), // the agent's own components: in a card, a Box or full width
      { component: Panes, slots: ["Section.rows", "Tab.rows", "Collapsible.rows"] }, // columns of any widths; never inside a Pane
    ],
  },
});
