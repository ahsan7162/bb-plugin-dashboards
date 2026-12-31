// The card bb shows for an ```bb-dashboard block in a reply: the dashboard's title, its first numbers as its sources
// last gave them, and a button that opens it in the side panel, or points to the Dashboards page when bb declines. While streaming,
// or when the body is not a dashboard id, it is bb's own code block.
import { useCallback, useEffect, useRef, useState } from "react";
import { experimental_useAppPanel, useBbNavigate, useRealtime, useRpc, type ExperimentalCodeFenceRendererProps } from "@get-bb/plugin-sdk/app";
import { DASHBOARD_DATA, DASHBOARD_SAVED, dashboardIdFrom } from "../shared";
import type { rpcContract } from "../server";
import { Headlines, type Headline } from "./headlines";
import { DASHBOARD_TAB, DASHBOARDS_PAGE, loadPanel } from "./places";

export function DashboardCard({ code, status, Original }: ExperimentalCodeFenceRendererProps) {
  const id = status === "streaming" ? null : dashboardIdFrom(code);
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client); // the SDK does not promise a stable client; load must not change with it
  rpc.current = client;
  const panel = experimental_useAppPanel();
  const navigate = useBbNavigate();
  const [card, setCard] = useState<{ title: string | null; deleted: boolean; headlines: Headline[]; asOf: number | null } | null>(null); // a null title: no such dashboard
  const [declined, setDeclined] = useState(false);

  const latest = useRef(0); // only the newest request may set state
  const load = useCallback(() => {
    if (id === null) return;
    const request = ++latest.current;
    rpc.current.call("card", { id }).then(
      (next) => request === latest.current && setCard(next),
      () => {}, // the card still opens the panel, which shows the error itself
    );
  }, [id]);
  useEffect(load, [load]);
  const changed = (payload: unknown) => dashboardIdFrom(payload) === id && load();
  useRealtime(DASHBOARD_SAVED, changed);
  useRealtime(DASHBOARD_DATA, changed);

  // The panel's code, fetched while bb has nothing else to do, so the first open does not wait for it.
  useEffect(() => {
    if (id === null) return;
    const load = () => void loadPanel().catch(() => {}); // opening asks again, and shows why it failed
    if (typeof requestIdleCallback !== "function") return void setTimeout(load, 2000);
    const wait = requestIdleCallback(load, { timeout: 10_000 });
    return () => cancelIdleCallback(wait);
  }, [id]);

  if (id === null) return <Original />;
  const title = card?.title;
  if (title === null) {
    return (
      <p className="bbd-ui-card my-2 h-auto! text-muted-foreground!">
        {card?.deleted ? "This dashboard was deleted. The Dashboards page can restore it for a while." : `No dashboard with the id ${id}.`}
      </p>
    );
  }
  const open = () => setDeclined(!panel.openTab({ tab: DASHBOARD_TAB, params: { dashboardId: id }, title: title ?? "Dashboard" }));
  return (
    <div className="bbd-ui-card my-2 h-auto!">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold">{title ?? "Dashboard"}</span>
        <button type="button" className="bbd-ui-btn bbd-ui-lined" onClick={open}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect width="18" height="18" x="3" y="3" rx="2" />
            <path d="M15 3v18" />
          </svg>
          Open in side panel
        </button>
      </div>
      {card && <Headlines headlines={card.headlines} asOf={card.asOf} />}
      {declined && (
        <p role="status" className="pt-2 text-muted-foreground">
          The side panel is not available here. Open it from the{" "}
          <button type="button" className="bbd-ui-link" onClick={() => navigate.toPluginPanel(DASHBOARDS_PAGE.path, { subPath: id })}>
            Dashboards page
          </button>
          .
        </p>
      )}
    </div>
  );
}
