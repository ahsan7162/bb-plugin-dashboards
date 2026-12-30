// The card bb shows for an ```bb-dashboard block in a reply: the dashboard's title and a button
// that opens it in the side panel, or points to the Dashboards page when bb declines. While streaming,
// or when the body is not a dashboard id, it is bb's own code block.
import { useEffect, useRef, useState } from "react";
import { experimental_useAppPanel, useBbNavigate, useRpc, type ExperimentalCodeFenceRendererProps } from "@get-bb/plugin-sdk/app";
import { dashboardIdFrom } from "../shared";
import type { rpcContract } from "../server";
import { DASHBOARD_TAB, DASHBOARDS_PAGE, loadPanel } from "./places";

export function DashboardCard({ code, status, Original }: ExperimentalCodeFenceRendererProps) {
  const id = status === "streaming" ? null : dashboardIdFrom(code);
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client); // the SDK does not promise a stable client; the title loads once per id
  rpc.current = client;
  const panel = experimental_useAppPanel();
  const navigate = useBbNavigate();
  const [title, setTitle] = useState<string | null | undefined>(undefined); // null: no such dashboard
  const [deleted, setDeleted] = useState(false);
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    if (id === null) return;
    let live = true;
    rpc.current.call("card", { id }).then(
      (card) => {
        if (!live) return;
        setTitle(card.title);
        setDeleted(card.deleted);
      },
      () => {}, // the card still opens the panel, which shows the error itself
    );
    return () => {
      live = false;
    };
  }, [id]);

  // The panel's code, fetched while bb has nothing else to do, so the first open does not wait for it.
  useEffect(() => {
    if (id === null) return;
    const load = () => void loadPanel().catch(() => {}); // opening asks again, and shows why it failed
    if (typeof requestIdleCallback !== "function") return void setTimeout(load, 2000);
    const wait = requestIdleCallback(load, { timeout: 10_000 });
    return () => cancelIdleCallback(wait);
  }, [id]);

  if (id === null) return <Original />;
  if (title === null) {
    return (
      <p className="my-2 rounded-md border border-border p-3 text-sm text-muted-foreground">
        {deleted ? "This dashboard was deleted. The Dashboards page can restore it for a while." : `No dashboard with the id ${id}.`}
      </p>
    );
  }
  const open = () => setDeclined(!panel.openTab({ tab: DASHBOARD_TAB, params: { dashboardId: id }, title: title ?? "Dashboard" }));
  return (
    <div className="my-2 rounded-md border border-border bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-foreground">{title ?? "Dashboard"}</span>
        <button type="button" className="rounded-md border border-border px-2 py-1 hover:bg-accent" onClick={open}>
          Open in side panel
        </button>
      </div>
      {declined && (
        <p role="status" className="pt-2 text-muted-foreground">
          The side panel is not available here. Open it from the{" "}
          <button type="button" className="underline hover:text-foreground" onClick={() => navigate.toPluginPanel(DASHBOARDS_PAGE.path, { subPath: id })}>
            Dashboards page
          </button>
          .
        </p>
      )}
    </div>
  );
}
