// Trackers and time: Timeline, Steps, Board, Gantt, Countdown and Clock. Display only; Board's pick writes
// a $variable the way RecordList does, so the same Drawer drill-down works from it.
import { UrlLink } from "@get-bb/plugin-sdk/app";
import { defineComponent, reactive } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { DAY, day, isSet, list, text, tone, useBound, webUrl, type Tone } from "./bound";
import { useTick } from "./live";
import { Avatar } from "./people";
import { RecordItem } from "./records";

const TONES = new Set(["neutral", "good", "bad", "warning", "info"]);
const toneOf = (value: unknown): Tone => (TONES.has(value as string) ? (value as Tone) : "neutral");
const short = (at: number) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// ---- Timeline ----

export const Timeline = defineComponent({
  name: "Timeline",
  props: z.object({
    dates: z.array(z.string()),
    titles: z.array(z.string()),
    details: z.array(z.string().nullable()).optional(),
    tones: z.array(z.union([tone, z.literal(null)])).optional(),
    people: z.array(z.string().nullable()).optional(),
  }),
  description:
    'Dated events down a line, newest where you put them (incidents, releases, a changelog): Timeline(events.when, events.title, events.detail, events.tone). dates is display text ("Mar 3, 14:20", "2 h ago"); details and tones (good, bad, warning, info, neutral) are optional, one per event. people (who did it) turns it into an activity feed with an initials avatar per event.',
  component: ({ props }) => {
    const titles = list(props.titles);
    const dates = list(props.dates);
    const details = list(props.details);
    const tones = list(props.tones);
    const people = list(props.people).map(text);
    if (titles.length === 0) return <p className="bbd-records-none">No events.</p>;
    return (
      <ol className="bbd-timeline bbd-enter">
        {titles.map((title, i) => (
          <li key={i} className="bbd-timeline-event" data-tone={toneOf(tones[i])} data-person={people[i] ? "" : undefined}>
            {people[i] ? <Avatar name={people[i]!} size={26} /> : <span className="bbd-timeline-dot" aria-hidden="true" />}
            <time className="bbd-timeline-when">{text(dates[i])}</time>
            <p className="bbd-timeline-title">
              {people[i] ? <b>{people[i]} </b> : null}
              {text(title)}
            </p>
            {details[i] ? <p className="bbd-timeline-detail">{text(details[i])}</p> : null}
          </li>
        ))}
      </ol>
    );
  },
});

// ---- Steps ----

const stepState = z.enum(["done", "active", "failed", "todo"]);
const MARK = { done: "✓", failed: "✕", active: "", todo: "" } as const;
const SAID = { done: "done", active: "in progress", failed: "failed", todo: "not started" } as const;

export const Steps = defineComponent({
  name: "Steps",
  props: z.object({ labels: z.array(z.string()), states: z.array(z.union([stepState, z.literal(null)])), notes: z.array(z.string().nullable()).optional() }),
  description:
    'Ordered stages and where things stand: a release, a pipeline, an onboarding. Steps(["Build", "Test", "Stage", "Release"], ["done", "done", "active", "todo"], ["4 min", "212 passed", "Deploying", ""]). Each state is "done", "active", "failed" or "todo" (null counts as todo); notes are optional.',
  component: ({ props }) => {
    const labels = list(props.labels);
    const states = list(props.states);
    const notes = list(props.notes);
    if (labels.length === 0) return <p className="bbd-records-none">No steps.</p>;
    return (
      <ol className="bbd-steps bbd-enter">
        {labels.map((label, i) => {
          const state = stepState.safeParse(states[i]).data ?? "todo";
          return (
            <li key={i} className="bbd-step" data-state={state} aria-current={state === "active" ? "step" : undefined}>
              <span className="bbd-step-mark" aria-hidden="true">
                {MARK[state] || i + 1}
              </span>
              <span className="bbd-step-label">
                {text(label)}
                <span className="bbd-hidden">: {SAID[state]}</span>
              </span>
              {notes[i] ? <span className="bbd-step-note">{text(notes[i])}</span> : null}
            </li>
          );
        })}
      </ol>
    );
  },
});

// ---- Board ----

type RecordProps = z.infer<typeof RecordItem.props>;
const id = z.union([z.string(), z.number()]);

export const Board = defineComponent({
  name: "Board",
  props: z.object({ records: z.array(RecordItem.ref), selected: reactive(id.optional()), columns: z.array(z.string()).optional(), tones: z.record(z.string(), tone).optional() }),
  description:
    'A kanban board: Records in one column per status. Board(@Each(rows, "r", Record(r.id, r.title, r.status, r.owner, r.age, r.link)), $selected, ["To do", "Doing", "Done"], {"Done": "good"}). columns sets their order and shows empty ones (left out, statuses in the order they come). Picking a card writes its id to selected, like RecordList, for a Drawer.',
  component: ({ props, statementId }) => {
    const records = list(props.records).flatMap((r) => (r?.props ? [r.props as RecordProps] : []));
    const field = useBound<string | number>(props.selected, "board", statementId ?? records.map((r) => r.id).join("|"));
    const tones: Partial<Record<string, Tone>> = props.tones ?? {};
    const status = (r: RecordProps) => text(r.status) || "No status";
    const columns = [...new Set([...list(props.columns).map(text), ...records.map(status)])];
    if (columns.length === 0) return <p className="bbd-records-none">No items.</p>;
    return (
      <div className="bbd-board bbd-enter">
        {columns.map((column) => {
          const cards = records.filter((r) => status(r) === column);
          return (
            <section key={column} className="bbd-board-column" aria-label={`${column}, ${cards.length}`}>
              <header className="bbd-board-head" data-tone={tones[column] ?? "neutral"}>
                <span className="bbd-board-name">{column}</span>
                <span className="bbd-board-count">{cards.length}</span>
              </header>
              <ul className="bbd-board-cards">
                {cards.map((record, i) => {
                  const picked = isSet(field.value) && String(field.value) === String(record.id);
                  const href = webUrl(record.link);
                  return (
                    <li key={`${String(record.id)}:${i}`} className="bbd-record">
                      <button type="button" className="bbd-record-pick bbd-board-card" aria-pressed={picked} onClick={() => field.setValue(picked ? "" : record.id)}>
                        <span className="bbd-record-title">{text(record.title)}</span>
                        <span className="bbd-record-meta">
                          {record.owner ? <span>{text(record.owner)}</span> : null}
                          {record.age ? <span>{text(record.age)}</span> : null}
                        </span>
                      </button>
                      {href ? (
                        <UrlLink href={href} className="bbd-record-link" aria-label={`Open ${text(record.title)}`}>
                          ↗
                        </UrlLink>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    );
  },
});

// ---- Gantt ----

export const Gantt = defineComponent({
  name: "Gantt",
  props: z.object({ labels: z.array(z.string()), starts: z.array(z.string()), ends: z.array(z.string()), groups: z.array(z.string().nullable()).optional() }),
  description:
    'A roadmap or project plan: one bar per task from its start to its end date, with today marked. Gantt(tasks.name, tasks.start, tasks.end, tasks.team). Dates are "YYYY-MM-DD"; a task whose start and end are the same day is a milestone (a diamond). groups colours bars by team or phase.',
  component: ({ props }) => {
    useTick(60_000);
    const starts = list(props.starts);
    const ends = list(props.ends);
    const groups = list(props.groups).map(text);
    const tasks = list(props.labels).flatMap((label, i) => {
      const from = day(starts[i]);
      const to = day(ends[i]) ?? from;
      return from === null || to === null ? [] : [{ label: text(label), from: Math.min(from, to), to: Math.max(from, to), group: groups[i] ?? "" }];
    });
    if (tasks.length === 0) return <p className="bbd-records-none">No tasks with dates.</p>;
    const lo = Math.min(...tasks.map((t) => t.from));
    const hi = Math.max(...tasks.map((t) => t.to)) + DAY; // an end date is inclusive
    const x = (at: number) => `${(((at - lo) / (hi - lo)) * 100).toFixed(3)}%`;
    const names = [...new Set(tasks.map((t) => t.group).filter(Boolean))];
    // Month starts inside the range, at most about 12 labels.
    const first = new Date(lo);
    const months: number[] = [];
    for (let k = first.getUTCDate() === 1 ? 0 : 1; ; k++) {
      const m = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + k, 1);
      if (m >= hi) break;
      months.push(m);
    }
    const every = Math.ceil(months.length / 12);
    const now = Date.now();
    const today = now >= lo && now < hi ? <span className="bbd-gantt-today" style={{ left: x(now) }} title={`Today, ${short(now)}`} aria-hidden="true" /> : null;
    return (
      <figure className="bbd-gantt bbd-enter">
        <div className="bbd-gantt-row" aria-hidden="true">
          <span className="bbd-gantt-label" />
          <span className="bbd-gantt-axis">
            {months
              .filter((_, k) => k % every === 0)
              .map((m) => (
                <span key={m} style={{ left: x(m) }}>
                  {new Date(m).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}
                </span>
              ))}
          </span>
        </div>
        <ul className="bbd-gantt-rows">
          {tasks.map((t, i) => {
            const milestone = t.from === t.to;
            const when = milestone ? short(t.from) : `${short(t.from)} – ${short(t.to)}`;
            const series = names.indexOf(t.group) % 8;
            return (
              <li key={i} className="bbd-gantt-row">
                <span className="bbd-gantt-label">{t.label}</span>
                <span className="bbd-gantt-track">
                  <span
                    className={milestone ? "bbd-gantt-milestone" : "bbd-gantt-bar"}
                    data-series={series >= 0 ? series + 1 : 1}
                    style={milestone ? { left: x(t.from + DAY / 2) } : { left: x(t.from), width: x(lo + (t.to + DAY - t.from)) }}
                    title={`${t.label}: ${when}`}
                  />
                  <span className="bbd-hidden">
                    {t.group ? `${t.group}, ` : ""}
                    {when}
                  </span>
                  {today}
                </span>
              </li>
            );
          })}
        </ul>
        {names.length > 0 ? (
          <figcaption className="bbd-legend">
            {names.map((name, k) => (
              <span key={name} className="bbd-legend-item" data-series={(k % 8) + 1}>
                {name}
              </span>
            ))}
          </figcaption>
        ) : null}
      </figure>
    );
  },
});

// ---- Countdown ----

/** "3d 04h 12m 09s" from ms. */
function left(ms: number): string {
  const s = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [d, h, m, r] = [Math.floor(s / 86_400), Math.floor((s % 86_400) / 3600), Math.floor((s % 3600) / 60), s % 60];
  return d > 0 ? `${d}d ${pad(h)}h ${pad(m)}m` : `${pad(h)}h ${pad(m)}m ${pad(r)}s`;
}

export const Countdown = defineComponent({
  name: "Countdown",
  props: z.object({ label: z.string(), to: z.string(), done: z.string().optional() }),
  description:
    'Time left until a moment, ticking: Countdown("Launch", "2026-03-01T09:00:00Z", "Launched"). to is an ISO date or date-time (with Z or an offset; a bare date is midnight UTC). Once it passes, shows done (default "Passed") and how long ago.',
  component: ({ props }) => {
    useTick(1000);
    const to = Date.parse(text(props.to));
    const label = text(props.label);
    if (Number.isNaN(to)) return <p className="bbd-records-none">{label}: no date.</p>;
    const ms = to - Date.now();
    const when = new Date(to).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    return (
      <div className="bbd-countdown bbd-enter" data-passed={ms <= 0 || undefined} role="timer" aria-label={label}>
        <span className="bbd-countdown-label">{label}</span>
        <span className="bbd-countdown-left">{ms > 0 ? left(ms) : text(props.done) || "Passed"}</span>
        <span className="bbd-countdown-when">{ms > 0 ? when : `${when} · ${left(-ms)} ago`}</span>
      </div>
    );
  },
});

// ---- Clock ----

/** The zone's wall clock now, or null for a zone Intl does not know. */
function wall(zone: string, now: Date) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", weekday: "short", hour: "2-digit", minute: "2-digit" }).formatToParts(now).map((p) => [p.type, p.value]));
    const time = new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(now);
    return { time, weekday: parts.weekday!, hour: Number(parts.hour) };
  } catch {
    return null;
  }
}

export const Clock = defineComponent({
  name: "Clock",
  props: z.object({ zones: z.array(z.string()), labels: z.array(z.string().nullable()).optional() }),
  description:
    'The time now in several places, for a team or customers across time zones: Clock(["Europe/London", "Asia/Dubai", "America/New_York"], ["London", "Dubai", "New York"]). zones are IANA names; labels default to the city in the name. Night hours (before 7 or from 20) are dimmed.',
  component: ({ props }) => {
    useTick(15_000);
    const now = new Date();
    const labels = list(props.labels);
    const zones = list(props.zones).map(text);
    if (zones.length === 0) return <p className="bbd-records-none">No time zones.</p>;
    return (
      <ul className="bbd-clocks bbd-enter">
        {zones.map((zone, i) => {
          const at = wall(zone, now);
          const label = text(labels[i]) || zone.split("/").pop()!.replaceAll("_", " ");
          return (
            <li key={`${zone}:${i}`} className="bbd-clock" data-night={at !== null && (at.hour < 7 || at.hour >= 20) ? "" : undefined}>
              <span className="bbd-clock-label">{label}</span>
              <span className="bbd-clock-time">{at ? at.time : "—"}</span>
              <span className="bbd-clock-day">{at ? at.weekday : "Unknown time zone"}</span>
            </li>
          );
        })}
      </ul>
    );
  },
});
