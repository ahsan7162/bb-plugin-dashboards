// The header's bell: what a dashboard does while no one has it open. Refreshing on a timer (server/background.ts),
// and telling the user when one of its first numbers passes a limit.
import { Bell, BellRing, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { ALERTS_CHANGED, BACKGROUND_MINUTES } from "../shared";
import type { rpcContract } from "../server";
import { Picker, Pop, tip } from "./kit";

type Minutes = (typeof BACKGROUND_MINUTES)[number];
type Watching = {
  minutes: number | null;
  alerts: { id: number; label: string; side: "above" | "below"; shown: string; firing: boolean }[];
  numbers: { label: string; text: string; unit: string }[];
  skipped: string[];
};
const every = (minutes: number) => (minutes === 60 ? "Every hour" : `Every ${minutes} minutes`);

export function WatchControl({ id }: { id: string }) {
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client); // the SDK does not promise a stable client
  rpc.current = client;
  const [now, setNow] = useState<Watching | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  const [side, setSide] = useState<"above" | "below">("above");
  const [bound, setBound] = useState("");

  const load = useCallback(async () => {
    try {
      setNow(await rpc.current.call("watching", { id }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  useRealtime(ALERTS_CHANGED, () => void load());

  const change = async (run: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    try {
      const result = await run();
      setError(result.ok ? null : result.error);
      await load();
      return result.ok;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return false;
    }
  };
  const label = now?.numbers.some((n) => n.label === chosen) ? chosen : (now?.numbers[0]?.label ?? "");
  const number = now?.numbers.find((n) => n.label === label);
  const limit = bound.trim() === "" ? NaN : Number(bound);
  const add = async () => {
    if (Number.isFinite(limit) && (await change(() => rpc.current.call("alert_add", { id, label, side, bound: limit })))) setBound("");
  };
  const firing = now?.alerts.filter((a) => a.firing).length ?? 0;
  const on = now !== null && now.minutes !== null;

  const Icon = firing > 0 && on ? BellRing : Bell;
  return (
    <Pop
      name="While this dashboard is closed"
      onOpen={() => void load()} // its numbers may have changed since it was last open
      className="w-80 space-y-3 p-4"
      button={{
        className: `bbd-ui-btn bbd-ui-square ${firing > 0 && on ? "text-[var(--warning-text)]!" : ""}`,
        "aria-label": firing > 0 && on ? `While it is closed (${firing === 1 ? "a number is" : `${firing} numbers are`} past the limit)` : "While it is closed",
        ...tip("Refresh while it is closed, and tell you when a number passes a limit"),
        children: <Icon aria-hidden="true" className={on ? "fill-current" : undefined} />,
      }}
    >
      {now === null ? (
        <p className="text-muted-foreground">{error ?? "Loading…"}</p>
      ) : (
        <>
          <label className="flex items-center justify-between gap-2 font-semibold whitespace-nowrap">
            Refresh while closed
            <Picker className="w-36 shrink" value={now.minutes ?? ""} onChange={(e) => void change(() => rpc.current.call("background_set", { id, minutes: e.target.value === "" ? null : (Number(e.target.value) as Minutes) }))}>
              <option value="">Off</option>
              {BACKGROUND_MINUTES.map((m) => (
                <option key={m} value={m}>
                  {every(m)}
                </option>
              ))}
            </Picker>
          </label>
          <p className="text-xs text-muted-foreground">
            bb reads its data on this timer while bb runs, so trends have no gaps and it opens up to date. It costs no model call.
            {now.skipped.length > 0 && ` Not read then: ${now.skipped.join(", ")} (scripts and the agent's data).`}
          </p>
          <section aria-label="Limits" className="space-y-2 border-t border-border pt-3">
            <p className="font-semibold">Tell me when a number passes a limit</p>
            {now.alerts.length > 0 && (
              <ul className="space-y-0.5">
                {now.alerts.map((a) => (
                  <li key={a.id} className="flex items-center gap-2">
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                      <span>
                        {a.label} {a.side} {a.shown}
                      </span>
                      {on && a.firing && <span className="bbd-ui-pill" data-tone="warn">past it now</span>}
                      {!now.numbers.some((n) => n.label === a.label) && <span className="bbd-ui-pill">no longer on the dashboard</span>}
                    </span>
                    <button type="button" className="bbd-ui-btn bbd-ui-square bbd-ui-danger" aria-label={`Remove the limit on ${a.label}`} data-tip="Remove this limit" onClick={() => void change(() => rpc.current.call("alert_remove", { id, alert: a.id }))}>
                      <X aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {now.alerts.length > 0 && !on && <p className="text-xs text-muted-foreground">Limits are only checked while the refresh above is on.</p>}
            {number === undefined ? (
              <p className="text-xs text-muted-foreground">There is no number at its top to watch yet.</p>
            ) : (
              <form
                className="flex flex-wrap items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void add();
                }}
              >
                <Picker aria-label="Number" className="basis-full" value={label} onChange={(e) => setChosen(e.target.value)}>
                  {now.numbers.map((n) => (
                    <option key={n.label} value={n.label}>
                      {n.label} (now {n.text})
                    </option>
                  ))}
                </Picker>
                <Picker aria-label="Above or below" value={side} onChange={(e) => setSide(e.target.value as "above" | "below")}>
                  <option value="above">goes above</option>
                  <option value="below">goes below</option>
                </Picker>
                <input aria-label={number.unit ? `Limit, in ${number.unit}` : "Limit"} className="bbd-ui-field w-16! min-h-7! flex-1" type="number" step="any" value={bound} onChange={(e) => setBound(e.target.value)} />
                {number.unit && <span className="text-muted-foreground">{number.unit}</span>}
                <button type="submit" className="bbd-ui-btn bbd-ui-main" disabled={!Number.isFinite(limit)}>
                  <Plus aria-hidden="true" />
                  Add
                </button>
              </form>
            )}
            <p className="text-xs text-muted-foreground">bb's own notification tells you, on your phone too if you set that up in bb.</p>
          </section>
          {error && (
            <p role="alert" className="text-[var(--destructive-text)]">
              {error}
            </p>
          )}
        </>
      )}
    </Pop>
  );
}
