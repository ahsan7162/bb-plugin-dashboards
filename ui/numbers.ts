// The numbers behind a card, as a table: for reading them, and for a CSV file. Charts and tables take their
// data as lists that go together (labels, values, each Series' values, each Column's), so one rule reads them all.
export type Numbers = { columns: string[]; rows: unknown[][] };

type Props = Record<string, unknown>;
type Element = { type: "element"; typeName: string; props: Props };
const isElement = (v: unknown): v is Element => typeof v === "object" && v !== null && (v as { type?: unknown }).type === "element";
const isCell = (v: unknown) => v === null || ["string", "number", "boolean"].includes(typeof v);
const cells = (v: unknown): unknown[] | null => (Array.isArray(v) && v.length > 0 && v.every((x) => isCell(x) || (Array.isArray(x) && x.every(isCell))) ? v : null);
/** "q1s" → "Q1s", "beforeLabel" → "Before label". */
const named = (key: string) => (key === "labels" ? "Label" : key[0]!.toUpperCase() + key.slice(1)).replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);

/** The lists of one part, each a column; null when it has none, or they are not lists that go together. */
function tableOf({ props }: Element): Numbers | null {
  const columns: [string, unknown[]][] = [];
  for (const [key, value] of Object.entries(props)) {
    const list = cells(value);
    if (list) columns.push([named(key), list]);
    else if (Array.isArray(value) && value.some(isElement)) {
      // Series and Column: a label and its own lists.
      for (const part of value.filter(isElement)) {
        const label = Object.values(part.props).find((v): v is string => typeof v === "string") ?? part.typeName; // its first text is its name
        for (const [inner, v] of Object.entries(part.props)) {
          const own = cells(v);
          if (own) columns.push([inner === "values" ? label : `${label} (${inner})`, own]);
        }
      }
    }
  }
  const length = columns[0]?.[1].length ?? 0;
  const together = columns.filter(([, list]) => list.length === length);
  if (length < 2 || together.length < 2) return null;
  return { columns: together.map(([name]) => name), rows: Array.from({ length }, (_, i) => together.map(([, list]) => list[i])) };
}

/** The first part under `content` that has numbers to show. */
export function numbersOf(content: unknown): Numbers | null {
  if (Array.isArray(content)) {
    for (const part of content) {
      const found = numbersOf(part);
      if (found) return found;
    }
    return null;
  }
  if (!isElement(content)) return null;
  return tableOf(content) ?? numbersOf(Object.values(content.props).filter((v) => isElement(v) || (Array.isArray(v) && v.some(isElement))));
}

/** Whether a card may have numbers to show, from the first item of each list: asked on every redraw, so it reads no list through. */
export function hasNumbers(content: unknown): boolean {
  if (Array.isArray(content)) return content.some(hasNumbers);
  if (!isElement(content)) return false;
  const values = Object.values(content.props).filter(Array.isArray);
  return values.some((list) => list.length > 1 && isCell(list[0]) && list[0] !== null) || values.some((list) => list.some(hasNumbers));
}

/** One cell as text: a list (a sparkline's values) joined. */
export const cellText = (value: unknown): string => (value === null || value === undefined ? "" : Array.isArray(value) ? value.map(cellText).join(" ") : String(value));

/**
 * The table as CSV (RFC 4180). Text that a spreadsheet would run as a formula gets a leading quote mark: the
 * data can come from anywhere.
 */
export function csvOf({ columns, rows }: Numbers): string {
  const cell = (value: unknown) => {
    const raw = cellText(value);
    const text = typeof value !== "number" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [columns, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}
