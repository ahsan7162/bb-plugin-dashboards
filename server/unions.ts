// Card, Drawer and Box hold some 70 kinds of component, Section, Tab, Collapsible and Pane about 20. Their
// signatures, the guide and the save check write those lists as one short group name, defined once in
// the guide, instead of naming every member each time. scripts/generate.ts and server/validate.ts share this.

type Defs = Record<string, { properties?: Record<string, Record<string, unknown>> }>;

/** Component names a prop's schema accepts: a `$ref` or `anyOf` of `$ref`s, directly or as array items. Data props accept none. */
export function slotOf(defs: Defs, parent: string, prop: string): string[] {
  const schema = defs[parent]?.properties?.[prop];
  return refs((schema?.type === "array" ? schema.items : schema) as Node | undefined);
}

type Node = Record<string, unknown>;

/** The `$ref` names in a schema, through nested `anyOf`s (Pane's items hold the library's own Kpis | Row union). */
function refs(schema: Node | undefined): string[] {
  if (typeof schema?.$ref === "string") return [schema.$ref.split("/").pop()!];
  return Array.isArray(schema?.anyOf) ? (schema.anyOf as Node[]).flatMap(refs) : [];
}

/** Each group, the slot it is named after, and what the guide says it is. */
export const GROUPS = {
  CardItem: { parent: "Card", prop: "content", meaning: "anything a Card holds: every chart, map, Table, Stat, Goal and KeyValues, and each component whose topic puts it in a Card" },
  SectionItem: { parent: "Section", prop: "rows", meaning: "Kpis, Row, or a component whose topic puts it straight in a Section" },
} as const;

/** The members of each group, read from the library's schema. */
export function groupsOf(defs: Defs): Record<string, string[]> {
  return Object.fromEntries(Object.entries(GROUPS).map(([name, { parent, prop }]) => [name, slotOf(defs, parent, prop)]));
}

// A list this long is worth a group name; one that needs more than this many changes to a group is written out.
const MIN_MEMBERS = 8;
const MAX_CHANGES = 4;

/** A long list of component names as a group with a few changes ("CardItem except Drawer"), or null to write it out. */
export function shortList(members: readonly string[], groups: Record<string, readonly string[]>): string | null {
  if (members.length < MIN_MEMBERS) return null;
  let best: { text: string; changes: number } | null = null;
  for (const [name, group] of Object.entries(groups)) {
    const extra = members.filter((m) => !group.includes(m));
    const missing = group.filter((g) => !members.includes(g));
    const changes = extra.length + missing.length;
    if (changes > MAX_CHANGES || (best && changes >= best.changes)) continue;
    best = { text: [...extra, missing.length > 0 ? `${name} except ${missing.join(", ")}` : name].join(" | "), changes };
  }
  return best?.text ?? null;
}
