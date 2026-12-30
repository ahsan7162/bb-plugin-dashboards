// What one version changed from another, in words: which parts it added, took out or changed, by the name the
// user sees. The changed lines of the program are there too, for who reads them (ui/panel.tsx).
import { createStreamingParser } from "@openuidev/react-lang";
import { partsIn, type Known } from "./answers";
import { labelOf } from "./edit";
import { library } from "./library";

type Props = Record<string, unknown>;
type Found = { name: string; own: string; within: string };

/** What a part is called in a sentence; the rest go by their component's name in small letters. */
const CALLED: Record<string, string> = {
  Kpi: "number", Stat: "number", Counter: "number", SparkCard: "number", Kpis: "row of numbers", Tiles: "row of numbers", KeyValue: "fact", KeyValues: "facts",
  TimeSeries: "chart", Bars: "chart", Donut: "chart", Series: "line", FilterBar: "filters", ChipFilter: "filter", SelectFilter: "filter", MultiSelectFilter: "filter",
  DateRangeFilter: "date filter", PeriodPicker: "date filter", RecordList: "list", Record: "list item", AskAgent: "button", RefreshButton: "refresh button", LinkOut: "link",
};
const SKIPPED = new Set(["Dashboard", "Row", "Column", "Series", "KeyValue", "Record", "Trend", "Progress", "Split", "States", "Reference", "Marker"]); // layout, and pieces told as their parent's change
const called = (type: string) => CALLED[type] ?? type.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** Every part of the program: its name, what is written in it apart from the parts below, and the card or section it sits in. */
function partsOf(program: string): Found[] {
  const known = library.components as unknown as Known;
  const root = createStreamingParser(library.toJSONSchema(), library.root).set(program, true).root as { typeName: string; props: Props } | null;
  const found: Found[] = [];
  const walk = (type: string, props: Props, within: string) => {
    const label = labelOf(props);
    const below = Object.values(props).flatMap((v) => partsIn(v, known));
    const inner = below.filter((p) => !SKIPPED.has(p.name) || p.name === "Row");
    if (!SKIPPED.has(type)) {
      // Pieces such as a Series count as the part's own; parts with a line of their own do not.
      const own = JSON.stringify(props, (_, v: unknown) => (typeof v === "object" && v !== null && inner.some((p) => p.props === (v as { props?: unknown }).props || p.props === (v as { mappedProps?: unknown }).mappedProps) ? 0 : v));
      found.push({ name: label ? `${called(type)} "${label}"` : called(type), own, within });
    }
    for (const part of inner) walk(part.name, part.props, (type === "Card" || type === "Section") && label ? `"${label}"` : within);
  };
  if (root) walk(root.typeName, root.props, "");
  return found;
}

export type Changes = { added: string[]; removed: string[]; changed: string[] };

/** Compared by name and place, so a part that moved within its card counts as the same one. */
export function changesBetween(before: string, after: string): Changes {
  const say = (p: Found) => (p.within ? `${p.name} in ${p.within}` : p.name);
  const old = new Map<string, Found[]>();
  for (const p of partsOf(before)) old.set(say(p), [...(old.get(say(p)) ?? []), p]);
  const out: Changes = { added: [], removed: [], changed: [] };
  for (const p of partsOf(after)) {
    const was = old.get(say(p))?.shift();
    if (was === undefined) out.added.push(say(p));
    else if (was.own !== p.own) out.changed.push(say(p));
  }
  out.removed = [...old.values()].flat().map(say);
  return out;
}
