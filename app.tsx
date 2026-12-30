// bb-plugin-dashboards frontend: the card in replies, the dashboard's side-panel tab and the Dashboards page.
// bb runs this file when it starts, for everyone and every day, so what draws a dashboard is in files of its own:
// bb downloads those in the background after startup, and they run when a dashboard is first shown (React's
// lazy: the SDK's own is newer than the bb this plugin supports).
import { Suspense, lazy, type ComponentType } from "react";
import { definePluginApp, type ExperimentalThreadTabProps, type JsonValue, type PluginNavPanelProps } from "@get-bb/plugin-sdk/app";
import { CARD_LANGUAGE } from "./shared";
import { DashboardCard } from "./ui/card";
import { HomeDashboards, useAlertBadge } from "./ui/home";
import { DASHBOARD_TAB, DASHBOARDS_PAGE, ICON, loadPage, loadPanel } from "./ui/places";
import { Skeleton } from "./ui/skeleton";

function later<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  // An update of the plugin replaces its files: a window opened before it asks for ones that are gone.
  const failed = () => <p role="alert" className="p-3 text-sm">Dashboards did not load. Reload this window to try again.</p>;
  const Part = lazy(async () => ({ default: await load().catch(() => failed) })) as unknown as ComponentType<P>;
  return (props) => (
    <Suspense fallback={<Skeleton />}>
      <Part {...props} />
    </Suspense>
  );
}
const DashboardTab = later<ExperimentalThreadTabProps & { params: JsonValue | null }>(async () => (await loadPanel()).DashboardTab);
const DashboardsPage = later<PluginNavPanelProps>(async () => (await loadPage()).DashboardsPage);

/** assets/icon.svg. */
const Icon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="7" height="9" rx="1" />
    <rect x="14" y="3" width="7" height="5" rx="1" />
    <rect x="14" y="12" width="7" height="9" rx="1" />
    <rect x="3" y="16" width="7" height="5" rx="1" />
  </svg>
);

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: ICON, component: Icon });
  app.slots.experimental_tab({ ...DASHBOARD_TAB, title: "Dashboard", icon: ICON, component: DashboardTab });
  app.slots.experimental_codeFenceRenderer({ id: "dashboard-card", languages: [CARD_LANGUAGE], component: DashboardCard });
  app.slots.navPanel({ ...DASHBOARDS_PAGE, component: DashboardsPage, experimental_useBadge: useAlertBadge });
  app.slots.homepageSection({ id: "home-dashboards", title: "Dashboards", component: HomeDashboards });
});
