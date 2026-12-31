// Where a dashboard's numbers come from: for a card (its tools, ui/components/cardtools.tsx) and for the whole
// dashboard (the header's line). It says what each source reads, when it last answered and how much, or that the
// numbers are written into the program. All of it comes from the parsed program and the panel's own live state,
// never from what the program says about itself.
import { Database } from "lucide-react";
import { isObject, partsIn, readsOf, type Known, type Written } from "../ast";
import { updatedAgo, useTick } from "./components/live";
import { Pop, tip } from "./kit";
import { useLive, type QueryInfo, type SourceInfo } from "./live";

/** The sources the card with this title reads: directly, through values worked out from them, or by whether it shows at all; null when no such card is found. */
export function readBy(root: unknown, title: string, queries: readonly QueryInfo[], known: Known): string[] | null {
  const cards: Written[] = [];
  const walk = (value: unknown) => {
    for (const part of partsIn(value, known)) {
      if (part.name === "Card") cards.push(part);
      else walk(Object.values(part.props));
    }
  };
  walk(root);
  const written = ({ props }: Written) => (isObject(props.title) ? (props.title.k === "Str" ? props.title.v : null) : (props.title ?? ""));
  const same = cards.filter((card) => written(card) === title);
  const found = same.length > 0 ? same : cards.filter((card) => written(card) === null); // a title made from data
  if (found.length === 0) return null;
  const reads = found.flatMap((card) => [...card.chosenBy, ...readsOf(Object.values(card.props), known, true)]);
  return [...new Set(queries.filter((q) => reads.includes(q.id)).map((q) => q.source))];
}

/** "150 rows", when the answer is a list or holds one. */
function sizeOf(answer: unknown): string | null {
  const list = Array.isArray(answer) ? answer : isObject(answer) ? (Array.isArray(answer.rows) ? answer.rows : Object.values(answer).filter(Array.isArray).at(0)) : undefined;
  return Array.isArray(list) ? `${list.length.toLocaleString()} ${list.length === 1 ? "row" : "rows"}` : null;
}
const every = (seconds: number) => (seconds % 3600 === 0 ? [seconds / 3600, "hour"] : seconds % 60 === 0 ? [seconds / 60, "minute"] : [seconds, "second"]);

/** One entry per source. */
export function Origins({ names }: { names: readonly string[] | null }) {
  useTick(15_000);
  const { sources, states, queries, last } = useLive();
  if (names === null) return <p>This could not be worked out. The line under the dashboard's title lists all its sources.</p>;
  if (names.length === 0) return <p>Written into the dashboard, not read from a source. It stays as it is until you or an agent change it.</p>;
  return (
    <ul className="space-y-3">
      {names.flatMap((name) => {
        const source = sources.find((s) => s.name === name);
        if (!source) return [];
        const state = states[name];
        const [n, unit] = every(Math.min(...queries.flatMap((q) => (q.source === name && q.refresh ? [q.refresh] : []))));
        const facts = [
          source.waiting ?? (state?.fetchedAt == null ? "Not loaded yet" : updatedAgo(state.fetchedAt, Date.now())),
          state?.fetchedAt == null ? null : sizeOf(last(name)),
          source.kind === "agent" ? "refresh asks the agent" : Number.isFinite(n) ? `read again every ${n === 1 ? unit : `${n} ${unit}s`}` : null,
        ];
        return (
          <li key={name}>
            <p>
              <span className="font-semibold">{name}</span>: {source.reads}
            </p>
            <p className="text-muted-foreground">{facts.filter(Boolean).join(" · ")}</p>
            {state?.error && <p className="text-destructive">The last try failed: {state.error}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** The header's line on how the dashboard refreshes; a click tells where everything comes from. */
export function SourcesControl({ children }: { children: React.ReactNode }) {
  const { sources } = useLive();
  return (
    <Pop name="Where the data comes from" side="left" className="max-h-80 w-80 max-w-[80vw] overflow-y-auto p-4" button={{ className: "bbd-ui-btn -ml-1.5 h-6! px-1.5! text-xs! font-normal!", ...tip("Where the data comes from"), children: <>{children}<Database aria-hidden="true" className="size-3!" /></> }}>
      <Origins names={sources.map((s) => s.name)} />
    </Pop>
  );
}
