// On bb's home page: the dashboards kept on top (the star on the Dashboards page), or else the last changed, with
// their first numbers, and in
// the sidebar a badge while a number is past its limit. bb runs this file when it starts, so it stays small.
import { useCallback, useEffect, useRef, useState } from "react";
import { useBbNavigate, useRealtime, useRpc, type ExperimentalBadge } from "@get-bb/plugin-sdk/app";
import { ALERTS_CHANGED, DASHBOARD_DATA, DASHBOARD_SAVED } from "../shared";
import type { rpcContract } from "../server";
import { Headlines, type Headline } from "./headlines";
import { DASHBOARDS_PAGE } from "./places";

type Shown = { id: string; title: string; headlines: Headline[]; asOf: number | null };

export function HomeDashboards() {
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client); // the SDK does not promise a stable client
  rpc.current = client;
  const navigate = useBbNavigate();
  const [dashboards, setDashboards] = useState<Shown[] | null>(null);
  const load = useCallback(() => void rpc.current.call("home", null).then((r) => setDashboards(r.dashboards), () => {}), []); // the page itself shows what went wrong
  useEffect(load, [load]);
  useRealtime(DASHBOARD_SAVED, load);
  useRealtime(DASHBOARD_DATA, load);
  if (dashboards === null) return null;
  if (dashboards.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        None yet. Ask for one in any thread, or{" "}
        <button type="button" className="underline hover:text-foreground" onClick={() => navigate.toPluginPanel(DASHBOARDS_PAGE.path)}>
          start from an idea
        </button>
        .
      </p>
    );
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {dashboards.map((d) => (
        <li key={d.id}>
          <button type="button" className="h-full w-full rounded-md border border-border bg-card p-3 text-left text-sm hover:bg-accent" onClick={() => navigate.toPluginPanel(DASHBOARDS_PAGE.path, { subPath: d.id })}>
            <span className="font-medium text-foreground">{d.title}</span>
            <Headlines headlines={d.headlines} asOf={d.asOf} />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function useAlertBadge(): ExperimentalBadge | null {
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client);
  rpc.current = client;
  const [firing, setFiring] = useState(0);
  const load = useCallback(() => void rpc.current.call("alerts_firing", null).then((r) => setFiring(r.firing.length), () => {}), []);
  useEffect(load, [load]);
  useRealtime(ALERTS_CHANGED, load);
  return firing === 0 ? null : { count: firing, tone: "warning", label: firing === 1 ? "1 number is past its limit" : `${firing} numbers are past their limit` };
}
