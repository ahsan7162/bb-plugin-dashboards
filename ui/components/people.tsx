// People and content: People, Podium, Agenda, Hero, Quote and Tiles, plus the initials Avatar that Timeline
// also uses for its activity feed. Display only; no pictures load (initials only).
import { useContext } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { Loading, WaitingContext, None } from "../answers";
import { change, DAY, day, format, formatValue, goodWhen, list, text, tone, useCountUp, type Tone } from "./bound";
import { Glyph, icon } from "./icons";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const TONES = new Set(["neutral", "good", "bad", "warning", "info"]);
const toneOf = (v: unknown): Tone | null => (TONES.has(v as string) ? (v as Tone) : null);
const none = (message: string) => <None>{message}</None>;

/** "Ines Duarte" → "ID", "mei" → "ME". */
export const initials = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? words[0]![0]! + words.at(-1)![0]! : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
};
/** The same name always gets the same of the 8 series colours. */
const hue = (name: string) => ([...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 8) + 1;

/** A round initials badge; status adds a coloured dot. Hidden from screen readers when the name is written beside it. */
export function Avatar({ name, status, size = 32, hidden = true }: { name: string; status?: Tone | null; size?: number; hidden?: boolean }) {
  return (
    <span className="bbd-avatar" data-series={hue(name)} style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden={hidden || undefined} role={hidden ? undefined : "img"} aria-label={hidden ? undefined : name} title={name}>
      {initials(name)}
      {status ? <span className="bbd-avatar-status" data-tone={status} /> : null}
    </span>
  );
}

// ---- People ----

export const People = defineComponent({
  name: "People",
  props: z.object({ names: z.array(z.string()), roles: z.array(z.string().nullable()).optional(), tones: z.array(z.union([tone, z.literal(null)])).optional(), layout: z.enum(["cards", "stack"]).optional() }),
  description:
    'People as initials avatars (no photos): owners, on-call, a team. People(["Ines Duarte", "Ravi Shah", "Mei Lin"], ["Lead", "On call", "Design"], ["good", "warning", null]). tones put a status dot on each; layout "cards" (default) shows name and role, "stack" overlaps up to 6 avatars with a +N.',
  component: ({ props }) => {
    const names = list(props.names).map(text).filter(Boolean);
    const roles = list(props.roles);
    const tones = list(props.tones);
    if (names.length === 0) return none("No people.");
    if (props.layout === "stack") {
      const shown = names.slice(0, 6);
      return (
        <div className="bbd-people-stack bbd-enter" role="list" aria-label={names.join(", ")}>
          {shown.map((n, i) => (
            <span key={i} role="listitem">
              <Avatar name={n} status={toneOf(tones[i])} size={34} hidden={false} />
            </span>
          ))}
          {names.length > shown.length ? <span className="bbd-avatar bbd-avatar-more">+{names.length - shown.length}</span> : null}
        </div>
      );
    }
    return (
      <ul className="bbd-people bbd-enter">
        {names.map((n, i) => (
          <li key={i} className="bbd-person">
            <Avatar name={n} status={toneOf(tones[i])} size={38} />
            <span className="bbd-person-text">
              <span className="bbd-person-name">{n}</span>
              {roles[i] ? <span className="bbd-person-role">{text(roles[i])}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    );
  },
});

// ---- Podium ----

const MEDAL = ["gold", "silver", "bronze"] as const;

export const Podium = defineComponent({
  name: "Podium",
  props: z.object({ labels: z.array(z.string()), values: z.array(z.number().nullable()), format, lowerIsBetter: z.boolean().optional() }),
  description:
    'The top three on a podium with medals, then the next places as a list (up to 10): Podium(reps.name, reps.deals, "number"). Sorted by value, highest first (lowerIsBetter true for times or costs).',
  component: ({ props }) => {
    const values = list(props.values).map(num);
    const ranked = list(props.labels)
      .map((l, i) => ({ name: text(l), value: values[i] ?? null }))
      .filter((r) => r.name && r.value !== null)
      .sort((a, b) => (props.lowerIsBetter ? a.value! - b.value! : b.value! - a.value!))
      .slice(0, 10);
    if (ranked.length === 0) return none("No one ranked.");
    const top = ranked.slice(0, 3);
    const stage = [top[1], top[0], top[2]].map((r, k) => ({ r, place: [2, 1, 3][k]! })).filter((s) => s.r);
    return (
      <div className="bbd-podium bbd-enter">
        <ol className="bbd-podium-stage" aria-label="Top three">
          {stage.map(({ r, place }) => (
            <li key={place} className="bbd-podium-step" data-place={place} value={place}>
              <Avatar name={r!.name} size={place === 1 ? 46 : 38} />
              <span className="bbd-podium-name">{r!.name}</span>
              <span className="bbd-podium-value">{formatValue(r!.value, props.format)}</span>
              <span className="bbd-podium-block" data-medal={MEDAL[place - 1]}>
                <Glyph name={place === 1 ? "crown" : "medal"} size={16} />
                {place}
              </span>
            </li>
          ))}
        </ol>
        {ranked.length > 3 ? (
          <ol className="bbd-podium-rest" start={4}>
            {ranked.slice(3).map((r, i) => (
              <li key={i}>
                <span className="bbd-podium-place">{i + 4}</span>
                <Avatar name={r.name} size={24} />
                <span className="bbd-podium-restname">{r.name}</span>
                <span className="bbd-podium-value">{formatValue(r.value, props.format)}</span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    );
  },
});

// ---- Agenda ----

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const Agenda = defineComponent({
  name: "Agenda",
  props: z.object({ dates: z.array(z.string()), titles: z.array(z.string()), tones: z.array(z.union([tone, z.literal(null)])).optional(), month: z.string().optional() }),
  description:
    'A month calendar with a dot on each day that has events, today ringed, and that month\'s events listed below: Agenda(events.date, events.title, events.tone). dates are "YYYY-MM-DD". month ("YYYY-MM") picks the month; left out, the month of the next event from today (else the first event).',
  component: ({ props }) => {
    const titles = list(props.titles);
    const tones = list(props.tones);
    const events = list(props.dates)
      .map((d, i) => ({ at: day(d), title: text(titles[i]), tone: toneOf(tones[i]) ?? "info" }))
      .filter((e): e is { at: number; title: string; tone: Tone } => e.at !== null)
      .sort((a, b) => a.at - b.at);
    const today = day(new Date().toISOString())!;
    const pick = day(`${text(props.month)}-01`) ?? (events.find((e) => e.at >= today) ?? events[0])?.at ?? today;
    const first = new Date(pick);
    const start = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1);
    const end = Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1);
    const lead = (new Date(start).getUTCDay() + 6) % 7;
    const days = Math.round((end - start) / DAY);
    const inMonth = events.filter((e) => e.at >= start && e.at < end);
    const title = new Date(start).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    return (
      <div className="bbd-agenda bbd-enter">
        <p className="bbd-agenda-title">{title}</p>
        <div className="bbd-agenda-grid" role="grid" aria-label={title}>
          {WEEKDAYS.map((w) => (
            <span key={w} className="bbd-agenda-weekday" aria-hidden="true">
              {w.slice(0, 2)}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`pad${i}`} />
          ))}
          {Array.from({ length: days }, (_, i) => {
            const at = start + i * DAY;
            const on = inMonth.filter((e) => e.at === at);
            return (
              <span key={at} className="bbd-agenda-day" data-today={at === today || undefined} data-busy={on.length > 0 || undefined} title={on.map((e) => e.title).join(", ") || undefined} aria-label={`${i + 1}${on.length ? `: ${on.map((e) => e.title).join(", ")}` : ""}`}>
                {i + 1}
                <span className="bbd-agenda-dots" aria-hidden="true">
                  {on.slice(0, 3).map((e, k) => (
                    <span key={k} data-tone={e.tone} />
                  ))}
                </span>
              </span>
            );
          })}
        </div>
        {inMonth.length > 0 ? (
          <ul className="bbd-agenda-list">
            {inMonth.map((e, i) => (
              <li key={i} data-tone={e.tone}>
                <time>{new Date(e.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}</time>
                {e.title}
              </li>
            ))}
          </ul>
        ) : (
          <None>Nothing this month.</None>
        )}
      </div>
    );
  },
});

// ---- Hero ----

export const Hero = defineComponent({
  name: "Hero",
  props: z.object({ title: z.string(), subtitle: z.string().optional(), status: z.string().optional(), tone: tone.optional(), icon: icon.optional() }),
  description:
    'A banner across the top of a report: big title, a line under it, and a status pill. Hero("Q3 business review", "All regions · July to September", "On track", "good", "rocket"). It goes straight in a Section\'s or Tab\'s rows.',
  component: ({ props }) => (
    <header className="bbd-hero bbd-enter" data-tone={props.tone ?? "accent"}>
      {props.icon ? (
        <span className="bbd-hero-icon">
          <Glyph name={props.icon} size={26} />
        </span>
      ) : null}
      <span className="bbd-hero-text">
        <span className="bbd-hero-title">{text(props.title)}</span>
        {props.subtitle ? <span className="bbd-hero-subtitle">{text(props.subtitle)}</span> : null}
      </span>
      {props.status ? (
        <span className="bbd-badge bbd-hero-status" data-tone={props.tone ?? "info"}>
          {text(props.status)}
        </span>
      ) : null}
    </header>
  ),
});

// ---- Quote ----

export const Quote = defineComponent({
  name: "Quote",
  props: z.object({ text: z.string(), author: z.string().optional(), source: z.string().optional() }),
  description: 'A large highlighted quote, such as customer feedback: Quote("Setup took ten minutes and support answered in two.", "Priya N.", "NPS survey, March").',
  component: ({ props }) => (
    <figure className="bbd-quote bbd-enter">
      <blockquote>{text(props.text)}</blockquote>
      {props.author || props.source ? (
        <figcaption>
          {props.author ? <Avatar name={text(props.author)} size={26} /> : null}
          <span>
            {props.author ? <b>{text(props.author)}</b> : null}
            {props.author && props.source ? " · " : null}
            {text(props.source)}
          </span>
        </figcaption>
      ) : null}
    </figure>
  ),
});

// ---- Tiles ----

function TileNumber({ value, fmt }: { value: number | string | null; fmt: unknown }) {
  const shown = useCountUp(typeof value === "number" ? value : null);
  const waiting = useContext(WaitingContext);
  if (value === null && waiting === "loading") return <span className="bbd-tile-value"><Loading /></span>;
  if (typeof value !== "number") return <span className="bbd-tile-value">{text(value) || "—"}</span>;
  return (
    <span className="bbd-tile-value">
      <span aria-hidden="true">{formatValue(shown, fmt as never)}</span>
      <span className="bbd-hidden">{formatValue(value, fmt as never)}</span>
    </span>
  );
}

export const Tiles = defineComponent({
  name: "Tiles",
  props: z.object({
    labels: z.array(z.string()),
    values: z.array(z.union([z.number(), z.string(), z.literal(null)])),
    icons: z.array(z.union([icon, z.literal(null)])).optional(),
    format,
    previous: z.array(z.number().nullable()).optional(),
    goodWhen,
  }),
  description:
    'A strip of KPI tiles, each with an icon in a tinted circle and its change: Tiles(["Orders", "Revenue", "Riders"], [1840, 52300, 312], ["cart", "dollar", "users"], "compact", [1610, 48900, 298]). Numbers count up when they appear. It goes in a Card or straight in a Section\'s rows.',
  component: ({ props }) => {
    const values = list(props.values);
    const icons = list(props.icons);
    const previous = list(props.previous);
    const labels = list(props.labels);
    if (labels.length === 0) return none("No tiles.");
    return (
      <ul className="bbd-tiles bbd-enter">
        {labels.map((label, i) => {
          const d = change(values[i], previous[i], props.goodWhen);
          return (
            <li key={i} className="bbd-tile" data-tone="accent" style={{ animationDelay: `calc(${i} * var(--bbd-stagger))` }}>
              {icons[i] ? (
                <span className="bbd-icon-disc">
                  <Glyph name={icons[i]} />
                </span>
              ) : null}
              <span className="bbd-tile-text">
                <span className="bbd-stat-label">{text(label)}</span>
                <TileNumber value={(values[i] as number | string | null) ?? null} fmt={props.format} />
                {d ? (
                  <span className="bbd-badge" data-tone={d.tone}>
                    {d.text}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    );
  },
});
