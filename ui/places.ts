// Where bb shows a dashboard: its side-panel tab and the Dashboards page. Kept apart from both, so the card and
// app.tsx, which bb loads when it starts, can name them without bringing in what draws a dashboard.
/** The plugin's own icon, registered in app.tsx (and assets/icon.svg for the store): bb has none of a dashboard. */
export const ICON = "bb-dashboards";

export const DASHBOARD_TAB = { id: "dashboard", context: { kind: "thread" }, availability: "action" } as const;

/** The Dashboards page (ui/gallery.tsx), which also shows one dashboard full width at the subPath of its id. */
export const DASHBOARDS_PAGE = { id: "dashboards", title: "Dashboards", icon: ICON, path: "dashboards" } as const;

/** Everything that draws a dashboard, over a megabyte: loaded when one is first shown, or while bb is idle once a card is on screen. */
export const loadPanel = () => import("./panel");
export const loadPage = () => import("./gallery");
