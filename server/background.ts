// What happens while no one has a dashboard open, for those the user turned it on for: every so many minutes its
// unattended sources are read (UNATTENDED: never a script, never the agent), which keeps its history, its card and
// its first view up to date, and its alerts are checked. An alert tells once when its number passes the limit, and
// again only after it came back; a number that could not be read changes nothing. bb runs this, so only while bb runs.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { ALERTS_CHANGED, DASHBOARD_DATA, UNATTENDED } from "../shared";
import { asked, headlines, type Headline } from "./headline";
import type { createSourceRun } from "./run";
import type { Dashboard, Store } from "./store";

type SourceRun = ReturnType<typeof createSourceRun>;
export type Background = ReturnType<typeof createBackground>;

export function createBackground(bb: Pick<BbPluginApi, "background" | "sdk" | "realtime" | "log">, store: Store, run: SourceRun) {
  const unattended = (d: Dashboard, source: string) => UNATTENDED.includes(d.sources.find((s) => s.name === source)?.kind ?? "");

  /** Reads a dashboard's unattended sources, as they are before anyone touches a filter; the Query statements that failed. */
  async function refresh(d: Dashboard): Promise<Set<string>> {
    const failed = new Set<string>();
    const sources = new Set<string>();
    for (const q of asked(d.program)) {
      if (!unattended(d, q.source)) continue;
      const answer = await run({ id: d.id, version: d.version, source: q.source, args: q.args });
      if (answer.ok) sources.add(q.source);
      else failed.add(q.id);
    }
    if (sources.size > 0) bb.realtime.publish(DASHBOARD_DATA, { dashboardId: d.id, sources: [...sources] }); // its card and the home page show it
    return failed;
  }

  /** Its headline numbers from the last answers, and the time of the oldest of those. */
  function numbers(d: Dashboard, without: ReadonlySet<string> = new Set()): { headlines: Headline[]; asOf: number | null } {
    const last = new Map(asked(d.program).flatMap((q) => {
      const answer = without.has(q.id) ? null : run.last(d, q.source, q.args);
      return answer === null ? [] : [[q.id, answer] as const];
    }));
    return { headlines: headlines(d.program, (id) => last.get(id)?.data), asOf: last.size > 0 ? Math.min(...[...last.values()].map((a) => a.fetchedAt)) : null };
  }

  async function check(d: Dashboard, failed: ReadonlySet<string>): Promise<void> {
    const now = numbers(d, failed).headlines;
    for (const alert of store.alerts(d.id)) {
      const found = now.find((h) => h.label === alert.label);
      if (found !== undefined && typeof found.value !== "number") continue; // not read this time
      const value = found?.value as number | undefined; // undefined: a later version has no such number
      const past = value !== undefined && (alert.side === "above" ? value > alert.bound : value < alert.bound);
      if (past === alert.firing) continue;
      store.setFiring(alert.id, past);
      bb.realtime.publish(ALERTS_CHANGED, null);
      if (past) await tell(d, `${alert.label}: ${found!.text}`, `${alert.side === "above" ? "Above" : "Below"} your limit of ${alert.shown} in "${d.title}"`);
    }
  }

  /** Through bb's own notifications: open windows, the desktop, and phones set up for it. */
  async function tell(d: Dashboard, title: string, body: string) {
    try {
      await bb.sdk.plugins.callRpc({
        pluginId: "push-notifications",
        method: "notifications.send",
        input: { title, body, ...(d.origin.threadId && { threadId: d.origin.threadId }) },
        outputSchema: z.unknown(),
      });
    } catch (cause) {
      bb.log.warn(`dashboard ${d.id}: an alert could not be sent (${cause instanceof Error ? cause.message : String(cause)}); it shows on the Dashboards page`);
    }
  }

  async function tick() {
    for (const id of store.dueBackground(Date.now())) {
      const d = store.get(id);
      if (d === null) continue;
      store.ranBackground(id, Date.now());
      await check(d, await refresh(d));
    }
  }
  bb.background.schedule("background-refresh", "* * * * *", tick);

  /** Dashboards being read for the first time, so that a card shown twice asks once. */
  const starting = new Set<string>();
  return {
    numbers,
    /** For a card: reads the sources that never answered, once, so that a dashboard just built shows its numbers without being opened. */
    start(d: Dashboard) {
      const fresh = asked(d.program).some((q) => unattended(d, q.source) && run.last(d, q.source, q.args) === null);
      const key = `${d.id}:${d.version}`;
      if (!fresh || starting.has(key)) return;
      if (starting.size > 500) starting.clear();
      starting.add(key);
      void refresh(d).catch(() => {}); // each failure is a value; the panel says why
    },
  };
}
