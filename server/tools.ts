// The agent's four tools: dashboard_save (create, replace or patch; sources; agent data), dashboard_get
// (guide, topics, signatures, current program), dashboard_list (find a dashboard's id by title) and
// dashboard_sources (what sources and connections exist; try one). None of them can add, change or remove a connection, and none shows a secret, a variable or
// an address. None of them can approve a script or run one: only the user approves, in the panel
// (server/scripts.ts). Their definitions are kept short because they stay in the agent's context once
// used; the guide lives in the plugin's skill and in dashboard_get, and configure (at the end) gives the
// tools and the skill to every thread.
import { randomBytes } from "node:crypto";
import type { BbPluginApi, PluginAgentToolResult } from "@get-bb/plugin-sdk";
import { mergeStatements, split, tokenize } from "@openuidev/lang-core";
import { z } from "zod";
import { DASHBOARD_DATA, DASHBOARD_SAVED, cardBlock } from "../shared";
import type { ConfirmedTool, Connection, Connections } from "./connections";
import { GUIDE, SIGNATURES, SKILL_NAME, TOPICS } from "./generated";
import type { ScriptSource, Scripts } from "./scripts";
import { ARGS, KINDS, MAX_AGENT_BYTES, MAX_SOURCES, SCRIPT_MIN_REFRESH_SECONDS, SOURCES_HELP, patchSources, runSource, sourcePatchSchema, sourceSchema, type Source } from "./sources";
import type { Dashboard, Origin, Store } from "./store";
import { LOOKS } from "../looks";
import { namesIn, settle, withParts, type PartStyles } from "../parts";
import { themeSchema, type Theme } from "./theme";
import { rootOf, validateProgram } from "./validate";

export const MAX_PROGRAM = 100_000;
export const titleSchema = z.string().trim().min(1).max(120);
export const newId = () => randomBytes(6).toString("hex");
export const idSchema = z.string().regex(/^[0-9a-f]{12}$/, "a dashboard id: 12 characters, 0-9 and a-f");

/** Where the guide is when skills are and are not available: said by dashboard_get, the guide's other home. */
export const SKILL_FIRST = `Load the ${SKILL_NAME} skill first (without skills: dashboard_get topic "guide").`;
/** dashboard_save's version: storing agent data needs no guide, so a refresh helper need not load it. */
export const SKILL_BEFORE_PROGRAM = `Load the ${SKILL_NAME} skill before writing a program (without skills: dashboard_get topic "guide").`;
export const TOOL_NAMES = ["dashboard_save", "dashboard_get", "dashboard_list", "dashboard_sources"];

/**
 * dashboard_save's input, checked first in execute: the same shapes and limits the tool always took. Only a
 * loose outline of it is advertised (SAVE_PARAMETERS); the details are in the guide's topics.
 */
export const saveInput = z.object({
  id: idSchema.optional(),
  title: titleSchema.optional(),
  program: z.string().min(1).max(MAX_PROGRAM).optional(),
  patch: z.string().min(1).max(MAX_PROGRAM).optional(),
  theme: themeSchema.nullable().optional(),
  sources: z.array(sourceSchema).max(MAX_SOURCES).optional(),
  sourcePatch: sourcePatchSchema.optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  restore: z.number().int().positive().optional(),
});
/** What the agent is shown of saveInput: a plain JSON schema, so the host passes the input through for saveInput to check. */
const SAVE_PARAMETERS = {
  type: "object",
  properties: {
    id: { type: "string", description: "Omit to create a dashboard" },
    title: { type: "string" },
    program: { type: "string", description: "Whole OpenUI Lang program" },
    patch: { type: "string", description: "Only new or changed statements" },
    theme: { anyOf: [{ type: "object" }, { type: "null" }], description: "Topic themes; null follows bb" },
    sources: { type: "array", items: { type: "object" }, description: "Topic live-data; [] removes all" },
    sourcePatch: { type: "array", items: { type: "object" }, description: "Only new or changed sources" },
    data: { type: "object", description: "Agent source results by name; with only id, no new version" },
    restore: { type: "integer", description: "With id alone: make this old version the latest" },
  },
} satisfies { type: "object"; properties: Record<keyof z.infer<typeof saveInput>, unknown> };

/** Each problem as `path: message`, as bb's host words a refused tool argument, then the topic that has the shapes. */
function shapeProblems(error: z.ZodError, raw: unknown): string[] {
  const kindAt = (field: PropertyKey, index: unknown) => {
    const sources = typeof raw === "object" && raw !== null ? (raw as Record<PropertyKey, unknown>)[field] : undefined;
    const source = Array.isArray(sources) && typeof index === "number" ? (sources[index] as unknown) : undefined;
    return typeof source === "object" && source !== null ? (source as { kind?: unknown }).kind : undefined;
  };
  const topicOf = ([field, index]: PropertyKey[]) => {
    if (field === "theme") return "themes";
    if (field === "sources" || field === "sourcePatch") {
      const kind = kindAt(field, index);
      return kind === "mcp" || kind === "api" ? "mcp" : kind === "script" ? "scripts" : "live-data";
    }
    return field === "data" ? "live-data" : "guide";
  };
  const topics = [...new Set(error.issues.map((issue) => topicOf(issue.path)))].map((t) => `"${t}"`);
  return [
    ...error.issues.map((issue) => `${issue.path.length > 0 ? issue.path.join(".") : "(input)"}: ${issue.message}`),
    `The shapes are in dashboard_get with topic ${topics.join(" or ")}.`,
  ];
}

const fail = (problems: string[]): PluginAgentToolResult => ({
  content: [{ type: "text", text: `Not saved. Fix these and save again:\n${problems.map((p) => `- ${p}`).join("\n")}` }],
  isError: true,
});

async function originOf(sdk: BbPluginApi["sdk"], threadId: string): Promise<Origin> {
  try {
    const thread = await sdk.threads.get({ threadId, include: "environment" });
    const environment = "environment" in thread ? thread.environment : null;
    return { threadId, environmentId: environment?.id ?? thread.environmentId ?? null, hostId: environment?.hostId ?? null };
  } catch {
    return { threadId, environmentId: null, hostId: null }; // origin is recorded when known
  }
}

/** Every dashboard_sources answer is cut to this many characters, note included; the agent needs the shape, not every row. */
export const MAX_OUTPUT_CHARS = 6_000;

/** The text, or its start and a note that says it was cut and how to ask for less. */
export function capped(text: string, narrow: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  const note = `\n… cut: ${text.length} characters in all, ${MAX_OUTPUT_CHARS} shown. ${narrow}`.trimEnd();
  return text.slice(0, MAX_OUTPUT_CHARS - note.length) + note;
}

/** A list written as a table: at least this many objects that all have the same keys. */
const TABLE_ROWS = 3;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The keys every object in the list shares, in the first one's order, when it is a list to write as a table. */
function tableKeys(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < TABLE_ROWS || !value.every(isRecord)) return null;
  const keys = Object.keys(value[0] as Record<string, unknown>);
  if (keys.length === 0) return null;
  return value.every((row: Record<string, unknown>) => Object.keys(row).length === keys.length && keys.every((key) => Object.hasOwn(row, key))) ? keys : null;
}

/**
 * A source's result for the agent: compact JSON, without indenting, and each list of objects that share their
 * keys written once as a table below it (the keys once, then one line of values per object), so the keys are
 * not repeated on every row.
 */
export function resultText(data: unknown): string {
  const tables: string[] = [];
  const cell = (value: unknown) => JSON.stringify(value) ?? "null";
  const walk = (value: unknown, path: string): unknown => {
    const keys = tableKeys(value);
    if (keys !== null) {
      const rows = value as Record<string, unknown>[];
      const lines = rows.map((row) => `[${keys.map((key) => cell(row[key])).join(",")}]`);
      tables.push(`${path || "The result"}: ${rows.length} objects with the keys ${cell(keys)}; one per line, values in that key order:\n${lines.join("\n")}`);
      return `(${rows.length} rows below)`;
    }
    if (Array.isArray(value)) return value.map((item, i) => walk(item, `${path}[${i}]`));
    if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, walk(item, path ? `${path}.${key}` : key)]));
    return value;
  };
  const top = walk(data, "");
  if (tables.length === 1 && typeof top === "string" && tableKeys(data) !== null) return tables[0]!; // the result is the list itself
  return [cell(top), ...tables].join("\n\n");
}

/** Edit distance between two names, ignoring case. */
function distance(a: string, b: string): number {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
    row = next;
  }
  return row[y.length]!;
}

/** The three names closest to an unknown one: those containing it or contained in it first, then by spelling. */
export function closest(name: string, names: readonly string[]): string[] {
  const score = (other: string) => (other.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(other.toLowerCase()) ? 0 : distance(name, other));
  return [...names].sort((a, b) => score(a) - score(b)).slice(0, 3);
}

/** A tool's description cut to its first line and sentence, at most 120 characters. */
function oneLine(text: string): string {
  const line = text.trim().split("\n")[0]!.trim();
  const sentence = /^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line;
  return sentence.length <= 120 ? sentence : `${sentence.slice(0, 119).trimEnd()}…`;
}

/** The option names in a tool's input schema; ? marks an optional one. */
function optionNames(schema: unknown): string {
  const properties = isRecord(schema) && isRecord(schema.properties) ? Object.keys(schema.properties) : [];
  const required = isRecord(schema) && Array.isArray(schema.required) ? schema.required : [];
  return properties.map((name) => (required.includes(name) ? name : `${name}?`)).join(", ");
}

/**
 * Connections for the agent: name, kind and confirmed tools; for a web API its address, which paths are written
 * against. In the list of all, each tool is its name, options and description's first sentence; for one connection
 * (detail), its whole description and input schema. Never a command, variable or secret, nor an MCP server's address.
 */
function describeConnections(list: Connection[], detail = false): string {
  if (list.length === 0) return "Connections: none. The user adds MCP and web API connections on the plugin's Connections page; until then, use the other kinds.";
  const tool = (t: ConfirmedTool) =>
    detail ? `  - ${t.name}: ${t.description || "no description"} Input schema: ${JSON.stringify(t.inputSchema)}` : `  - ${t.name}(${optionNames(t.inputSchema)}): ${oneLine(t.description) || "no description"}`;
  const lines = list.map((c) => {
    if (c.config.kind === "api") return `- ${c.name} (web API at ${c.config.url}): an api source GETs a path under this address, with the connection's own token and headers.`;
    const head = `- ${c.name} (${c.config.kind === "stdio" ? "local command" : "web server"})`;
    if (c.tools === null) return `${head}: its tools are not confirmed yet; the user confirms them on the Connections page.`;
    if (c.tools.length === 0) return `${head}: no confirmed tools.`;
    return `${head}, confirmed read-only tools:\n${c.tools.map(tool).join("\n")}`;
  });
  const more = !detail && list.some((c) => (c.tools?.length ?? 0) > 0) ? " dashboard_sources with connection gives each tool's whole description and input schema." : "";
  return `Connections (MCP servers and web APIs the user added; only these confirmed read-only tools can be called, and only GET requests under these addresses made):${more}\n${lines.join("\n")}`;
}

type ScriptState = Pick<Scripts, "isApproved">;

function describeSources(a: Dashboard, stored: Record<string, number>, scripts: ScriptState): string {
  if (a.sources.length === 0) return "Sources: none";
  const line = (s: Source) => {
    if (s.kind === "file") return `${s.name}: file ${s.path}${s.root === "storage" ? " (thread storage folder)" : ""}`;
    if (s.kind === "script") {
      const state = scripts.isApproved(a.id, s) ? "approved by the user" : "waiting for the user's approval in the panel";
      return `${s.name}: script (${s.runner}), ${state}${s.secrets?.length ? `; secret variables ${s.secrets.join(", ")}` : ""}. Why: ${s.why}\n  Code:\n\`\`\`\n${s.code}\n\`\`\``;
    }
    if (s.kind !== "agent") return `${s.name}: ${s.kind}`;
    const when = stored[s.name];
    return `${s.name}: agent${s.description ? `, ${s.description}` : ""}; ${when ? `data stored ${new Date(when).toISOString()}` : "no data stored yet"}`;
  };
  return `Sources:\n${a.sources.map((s) => `- ${line(s)}`).join("\n")}`;
}

/** Said when a dashboard has them: css alone would not change what the user set. */
const PARTS_NOTE = "theme.parts are sizes and text styles the user set by hand: they stay when a save leaves parts out, and go over css. Change one only when asked, by giving the whole theme with its parts; parts: {} clears them.\n";
const describe = (a: Dashboard, stored: Record<string, number>, scripts: ScriptState) =>
  `Dashboard ${a.id}: "${a.title}", version ${a.version}.\nTheme: ${a.theme ? JSON.stringify(a.theme) : "none (follows bb's theme)"}\n${a.theme?.parts ? PARTS_NOTE : ""}${describeSources(a, stored, scripts)}\n\n\`\`\`openui-lang\n${a.program}\n\`\`\``;

const isScript = (s: Source): s is ScriptSource => s.kind === "script";
/** Never approve: said after every save that declares a script source. */
export const NEVER_APPROVE =
  "You cannot approve a script and must never try, by any route: no tool, no parameter, not bb's command line, not the plugin's RPC or its database. Tell the user to read and approve it in the dashboard's panel.";

/** Said after a save with script sources: which wait for the user's approval, which carried theirs, and what cannot run. */
async function scriptNote(id: string, origin: Origin, sources: readonly Source[], scripts: Pick<Scripts, "isApproved" | "folder">): Promise<string> {
  const list = sources.filter(isScript);
  if (list.length === 0) return "";
  const quote = (l: ScriptSource[]) => l.map((s) => `"${s.name}"`).join(", ");
  const where = await scripts.folder(origin);
  const waiting = list.filter((s) => !scripts.isApproved(id, s));
  const approved = list.filter((s) => scripts.isApproved(id, s));
  const secrets = [...new Set(list.flatMap((s) => s.secrets ?? []))];
  const lines = [
    !where.ok && `Script sources ${quote(list)} will not run: ${where.error}`,
    where.ok && waiting.length > 0 && `Script sources ${quote(waiting)} will not run until the user reads and approves each in the dashboard's panel. Until then each shows "waiting for your approval" and the rest of the dashboard works.`,
    approved.length > 0 && `Script sources ${quote(approved)} keep the user's approval: runner, code and secret names are unchanged.`,
    secrets.length > 0 && `The user enters the values of ${secrets.join(", ")} in the panel; never put a secret in the code.`,
    NEVER_APPROVE,
  ];
  return `\n\n${lines.filter(Boolean).join(" ")}`;
}

/** Problems with data for agent sources, judged against the sources this save leaves in effect. */
function dataProblems(data: Record<string, unknown>, sources: readonly Source[]): string[] {
  return Object.entries(data).flatMap(([name, value]) => {
    const source = sources.find((s) => s.name === name);
    if (source === undefined) return [`data.${name}: "${name}" is not a declared source. Declare it in sources as {name: "${name}", kind: "agent"}.`];
    if (source.kind !== "agent") return [`data.${name}: "${name}" is a ${source.kind} source, which reads its own data; only agent sources take data.`];
    const bytes = Buffer.byteLength(JSON.stringify(value ?? null));
    return bytes > MAX_AGENT_BYTES ? [`data.${name} is ${Math.ceil(bytes / 1024)} KB; the limit is ${MAX_AGENT_BYTES / 1024} KB per source. Store fewer rows or fields.`] : [];
  });
}

function sourceProblems(sources: readonly Source[]): string[] {
  const names = sources.map((s) => s.name);
  const twice = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  const history = sources.flatMap((s) => {
    if (s.kind !== "history") return [];
    const of = sources.find((o) => o.name === s.of);
    if (of === undefined) return [`Source ${s.name}: "${s.of}" is not a declared source; a history source records one of this dashboard's own.`];
    return of.kind === "history" ? [`Source ${s.name}: "${s.of}" is a history source itself; record the source it reads.`] : [];
  });
  return [...(twice.length > 0 ? [`Source names must be unique; declared more than once: ${twice.join(", ")}.`] : []), ...history];
}

/** An mcp source must name an MCP connection and one of its confirmed read-only tools; an api source a web API connection. */
function mcpProblems(sources: readonly Source[], connections: Pick<Connections, "byName">): string[] {
  return sources.flatMap((s) => {
    if (s.kind !== "mcp" && s.kind !== "api") return [];
    const c = connections.byName(s.connection);
    if (c === null) return [`Source ${s.name}: there is no connection named "${s.connection}". dashboard_sources lists the connections.`];
    if ((c.config.kind === "api") !== (s.kind === "api")) return [`Source ${s.name}: "${s.connection}" is ${c.config.kind === "api" ? "a web API: declare it with kind api and a path" : "an MCP server: declare it with kind mcp and a tool"}.`];
    if (s.kind === "api") return [];
    if (!(c.tools ?? []).some((t) => t.name === s.tool)) return [`Source ${s.name}: "${s.tool}" is not a confirmed read-only tool of "${s.connection}". dashboard_sources with connection: "${s.connection}" lists its tools.`];
    return [];
  });
}

/**
 * The save check on a whole result, for dashboard_save and the panel's restore alike. mcp declarations are
 * checked only when connections is given (sources given), so a later patch does not fail because a connection went away.
 */
export function saveProblems(program: string, sources: readonly Source[], data: Record<string, unknown>, connections: Pick<Connections, "byName"> | null): string[] {
  if (program.length > MAX_PROGRAM) return [`The program is ${program.length} characters; the limit is ${MAX_PROGRAM}.`];
  const floors = Object.fromEntries(sources.filter(isScript).map((s) => [s.name, SCRIPT_MIN_REFRESH_SECONDS]));
  const declaredNow = connections === null ? [] : mcpProblems(sources, connections);
  return [...sourceProblems(sources), ...declaredNow, ...validateProgram(program, sources.map((s) => s.name), floors), ...dataProblems(data, sources)];
}

/** After a new version is stored: the ping that moves open views forward, then approvals and script secrets cut to its scripts. */
export async function afterSave(bb: Pick<BbPluginApi, "realtime" | "log">, store: Store, scripts: Pick<Scripts, "keepApprovals" | "prune" | "withSecrets">, id: string, version: number, sources: readonly Source[], created: boolean) {
  bb.realtime.publish(DASHBOARD_SAVED, { dashboardId: id, version });
  // A source that is no longer a script loses its approval; a secret no script names loses its value
  // (a failure to remove one leaves it for the next save or the dashboard's delete).
  scripts.keepApprovals(id, sources.filter(isScript).map((s) => s.name));
  if (created) return;
  const pruned = await scripts.withSecrets(id, () => {
    // A newer save may have declared the name again while a write was finishing.
    const latest = store.get(id);
    return scripts.prune(id, latest?.sources.filter(isScript).flatMap((s) => s.secrets ?? []) ?? []);
  });
  if (!pruned.ok) bb.log.warn(`dashboard ${id}: a script secret no longer declared could not be removed yet`);
}

/**
 * Saves an old version's program, theme and sources as a new latest version, through the save check; for the
 * panel's restore and dashboard_save's restore alike. Its sources are declared again, so its mcp sources are
 * checked as a save that gives sources. Approvals stay tied to a script's hash: a restored script runs only if
 * exactly that text is approved now.
 */
export async function restoreVersion(
  bb: Pick<BbPluginApi, "realtime" | "log">,
  store: Store,
  connections: Pick<Connections, "byName">,
  scripts: Pick<Scripts, "keepApprovals" | "prune" | "withSecrets">,
  id: string,
  version: number,
): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  const old = store.get(id, version);
  const current = store.get(id);
  if (old === null || current === null) return { ok: false, error: `There is no version ${version} of this dashboard.` };
  const problems = saveProblems(old.program, old.sources, {}, connections);
  if (problems.length > 0) return { ok: false, error: `Version ${version} cannot be restored: it no longer passes the save check. ${problems.join(" ")}` };
  const restored = store.addVersion({ id, title: current.title, program: old.program, theme: old.theme, sources: old.sources, now: Date.now() });
  await afterSave(bb, store, scripts, id, restored, old.sources, false);
  if (store.title(id) === null) return { ok: false, error: `There is no dashboard ${id}. It was deleted during the save.` };
  return { ok: true, version: restored };
}

/**
 * The theme an agent's save leaves. theme.parts are the user's own sizes and text styles: they stay, those that still
 * fit the program, unless the save gives parts of its own.
 */
function themeAfter(current: Dashboard | null, given: Theme | null | undefined, program: string): Theme | null {
  const theme = given === undefined ? (current?.theme ?? null) : given;
  if (given?.parts !== undefined || !current?.theme?.parts) return withParts(theme, theme?.parts);
  return withParts(theme, settle(current.theme.parts, { program: current.program, root: rootOf(current.program) }, { program, root: rootOf(program) }));
}
/** A part no statement names would never show. */
const partProblems = (parts: PartStyles, program: string) => {
  const names = namesIn(program);
  const gone = Object.keys(parts).filter((key) => !key.startsWith(".") && !names.has(key.split(".")[0]!));
  return gone.length > 0 ? [`theme.parts styles ${gone.join(", ")}, but the program has no such statement.`] : [];
};

/** The statements that differ between two programs, by name. */
function changedStatements(before: string, after: string): string[] {
  const texts = (program: string) => new Map(split(tokenize(program)).map((s) => [s.id, program.slice(s.start, s.end)]));
  const [old, now] = [texts(before), texts(after)];
  return [...new Set([...old.keys(), ...now.keys()])].filter((name) => old.get(name) !== now.get(name));
}

/**
 * Saves a program the user changed in Edit mode as a new version, through the save check. `base` is the version they
 * changed: when another was saved meanwhile it says so, and they decide.
 */
export async function saveByHand(
  bb: Pick<BbPluginApi, "realtime" | "log">,
  store: Store,
  scripts: Pick<Scripts, "keepApprovals" | "prune" | "withSecrets">,
  { id, base, program, parts }: { id: string; base: number; program: string; parts?: PartStyles },
): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  const current = store.get(id);
  if (current === null) return { ok: false, error: "There is no such dashboard." };
  if (current.version !== base) return { ok: false, error: `Version ${current.version} was saved while you were changing version ${base}.` };
  const problems = saveProblems(program, current.sources, {}, null);
  if (problems.length > 0) return { ok: false, error: `This cannot be saved: ${problems.join(" ")}` };
  const version = store.addVersion({ id, title: current.title, program, theme: parts === undefined ? current.theme : withParts(current.theme, parts), sources: current.sources, now: Date.now(), byHand: true });
  await afterSave(bb, store, scripts, id, version, current.sources, false);
  if (store.title(id) === null) return { ok: false, error: `There is no dashboard ${id}. It was deleted during the save.` };
  return { ok: true, version };
}

/** Said after a save with agent sources while a connection has confirmed tools; nothing is guessed or switched. */
function connectionHint(sources: readonly Source[], connections: Pick<Connections, "list">): string {
  const agent = sources.filter((s) => s.kind === "agent").map((s) => `"${s.name}"`);
  const ready = connections.list().filter((c) => c.config.kind === "api" || (c.tools?.length ?? 0) > 0).map((c) => c.name);
  if (agent.length === 0 || ready.length === 0) return "";
  return `\n\nThis dashboard has agent sources (${agent.join(", ")}), and the plugin holds connections with confirmed read-only tools or web APIs (${ready.join(", ")}). If one of those serves that data, an mcp or api source would refresh without you: check with dashboard_sources before changing anything. Nothing was switched.`;
}

/** The latest version of a dashboard each thread knows, having read or saved it. Forgotten when bb restarts: then it reads once more. */
const createKnown = () => {
  const known = new Map<string, number>();
  const key = (id: string, thread: string | null | undefined) => `${id} ${thread ?? ""}`;
  return {
    set(id: string, thread: string | null | undefined, version: number) {
      if (known.size > 2_000) known.clear();
      known.set(key(id, thread), version);
    },
    get: (id: string, thread: string | null | undefined) => known.get(key(id, thread)) ?? 0,
  };
};

/** Ends the themes topic: how an agent finds looks/ by itself; the page's "Make one like it" names one in its prompt. */
const SAMPLES = `\n\nWhole samples of how far a look can go, each a program with its theme and css. Read one when the user asks for a striking look or one like these, and build your own from it: ${LOOKS.map((l) => `topic look-${l.name} (${l.style})`).join(", ")}.`;

export function registerTools(bb: BbPluginApi, store: Store, connections: Pick<Connections, "list" | "byName" | "call" | "fetchApi">, scripts: Pick<Scripts, "isApproved" | "folder" | "prune" | "withSecrets" | "keepApprovals">) {
  const known = createKnown();
  /** Why this save would undo what the user changed by hand and this thread has not read, or null. */
  const undoes = (current: Dashboard, thread: string | null | undefined, input: { program?: string; patch?: string }): string | null => {
    if (input.program === undefined && input.patch === undefined) return null;
    const hand = store.byHand(current.id, known.get(current.id, thread));
    const changed = new Set(hand.flatMap((v) => changedStatements(v.before, v.program)));
    const touched = input.patch === undefined ? [...changed] : split(tokenize(input.patch)).map((s) => s.id).filter((name) => changed.has(name));
    if (touched.length === 0) return null;
    return `The user changed this dashboard by hand (version ${hand.map((v) => v.version).join(", ")}; statements ${[...new Set(touched)].join(", ")}), and this save would undo that. Read it as it is now with dashboard_get and its id, then save your change on top of theirs.`;
  };
  bb.agents.registerTool({
    name: "dashboard_save",
    description: `Checks and saves an OpenUI Lang dashboard the user reopens in bb's side panel; returns the card block for your reply. Create: title and program. Change: id and a patch, program, title, theme or sources (each a new version). ${SKILL_BEFORE_PROGRAM}`,
    presentation: { label: { pending: "Saving dashboard", completed: "Saved dashboard" } },
    parameters: SAVE_PARAMETERS,
    async execute(raw, ctx) {
      const parsed = saveInput.safeParse(raw);
      if (!parsed.success) return fail(shapeProblems(parsed.error, raw));
      const input = parsed.data;
      if (input.restore !== undefined) {
        if (input.id === undefined || [input.program, input.patch, input.title, input.theme, input.sources, input.sourcePatch, input.data].some((v) => v !== undefined)) return fail(["To restore an old version give only id and restore."]);
        const restored = await restoreVersion(bb, store, connections, scripts, input.id, input.restore);
        if (!restored.ok) return fail([restored.error]);
        const after = store.get(input.id);
        if (after === null) return fail([`There is no dashboard ${input.id}. It was deleted during the restore.`]);
        return `Saved version ${input.restore} of "${after.title}" again as dashboard ${after.id}, version ${restored.version}. Put this block in your reply exactly as written; it shows a card that opens the dashboard:\n\n${cardBlock(after.id)}${await scriptNote(after.id, after.origin, after.sources, scripts)}`;
      }
      if (input.sourcePatch !== undefined && (input.id === undefined || input.sources !== undefined)) {
        return fail(["sourcePatch changes some sources of a saved dashboard: give it with id, and not with sources (the whole list)."]);
      }
      if (input.id === undefined && (input.title === undefined || input.program === undefined || input.patch !== undefined)) {
        return fail(["To create a dashboard give title and program (a patch needs an id)."]);
      }
      if (input.id !== undefined && input.program !== undefined && input.patch !== undefined) {
        return fail(["To change a dashboard give its id and either program (replace) or patch, not both."]);
      }
      const changes = [input.program, input.patch, input.title, input.theme, input.sources, input.sourcePatch].some((v) => v !== undefined);
      if (input.id !== undefined && !changes && input.data === undefined) {
        return fail(["To change a dashboard give its id and a program, patch, title, theme, sources or sourcePatch; or its id and data alone to store agent results."]);
      }
      const current = input.id === undefined ? null : store.get(input.id);
      if (input.id !== undefined && current === null) return fail([`There is no dashboard ${input.id}. Leave id out to create a new one.`]);
      const now = Date.now();

      if (current !== null && !changes) {
        // Data alone: the agent's refresh of its sources. The program and its versions stay as they are.
        const problems = dataProblems(input.data!, current.sources);
        if (problems.length > 0) return fail(problems);
        store.storeData(current.id, input.data!, now);
        const names = Object.keys(input.data!);
        bb.realtime.publish(DASHBOARD_DATA, { dashboardId: current.id, sources: names });
        return `Stored data for ${names.join(", ")} in dashboard ${current.id}; still version ${current.version}, no new version. Open panels show it now; no card is needed.`;
      }

      const undone = current && undoes(current, ctx.threadId, input);
      if (undone) return fail([undone]);
      const program = current !== null && input.patch !== undefined ? mergeStatements(current.program, input.patch) : (input.program ?? current!.program);
      const patched = current !== null && input.sourcePatch !== undefined ? patchSources(current.sources, input.sourcePatch) : null;
      if (patched !== null && !patched.ok) return fail(patched.problems);
      const sources = patched?.sources ?? input.sources ?? current?.sources ?? [];
      const declared = input.sources !== undefined || patched !== null; // sources given now: their connections are checked
      const problems = saveProblems(program, sources, input.data ?? {}, declared ? connections : null);
      problems.push(...partProblems(input.theme?.parts ?? {}, program));
      if (problems.length > 0) return fail(problems);

      const title = input.title ?? current!.title;
      const theme = themeAfter(current, input.theme, program);
      const id = current?.id ?? newId();
      const origin = current?.origin ?? (await originOf(bb.sdk, ctx.threadId));
      const version = current
        ? store.addVersion({ id, title, program, theme, sources, data: input.data, now })
        : store.create({ id, title, program, theme, sources, data: input.data, now, origin });
      if (input.program !== undefined || known.get(id, ctx.threadId) === current?.version) known.set(id, ctx.threadId, version); // a patch alone shows it nothing of the rest
      await afterSave(bb, store, scripts, id, version, sources, current === null);
      if (store.title(id) === null) return fail([`There is no dashboard ${id}. It was deleted during the save.`]);
      if (input.data !== undefined) bb.realtime.publish(DASHBOARD_DATA, { dashboardId: id, sources: Object.keys(input.data) });
      const card = `Saved "${title}" as dashboard ${id}, version ${version}. Put this block in your reply exactly as written; it shows a card that opens the dashboard:\n\n${cardBlock(id)}`;
      return `${card}${connectionHint(sources, connections)}${await scriptNote(id, origin, sources, scripts)}`;
    },
  });

  bb.agents.registerTool({
    name: "dashboard_get",
    description: `No arguments: the dashboard authoring guide (the skill's text). topic: a detail topic the guide names. components: their signatures. id: a dashboard's current program, theme and sources, for editing. ${SKILL_FIRST}`,
    presentation: { label: { pending: "Reading dashboard docs", completed: "Read dashboard docs" }, suppress: true },
    parameters: z.object({
      topic: z.string().optional(),
      components: z.array(z.string().min(1).max(40)).min(1).max(20).optional(),
      id: idSchema.optional(),
      version: z.number().int().positive().optional(),
    }),
    async execute({ id, version, components, topic }, ctx) {
      if (version !== undefined && id === undefined) return { content: [{ type: "text", text: "Give version with the dashboard's id." }], isError: true };
      if (id === undefined && components === undefined && topic === undefined) return GUIDE;
      const parts: string[] = [];
      let isError = false;
      if (topic !== undefined) {
        const look = LOOKS.find((l) => `look-${l.name}` === topic);
        const text = look ? `The sample "${look.title}" (${look.style}), with invented data. Its program:\n${look.program}\n\nIts theme:\n${JSON.stringify(look.theme)}` : Object.hasOwn(TOPICS, topic) ? TOPICS[topic] + (topic === "themes" ? SAMPLES : "") : undefined;
        if (text === undefined) isError = true;
        parts.push(text ?? `Unknown topic "${topic}". Topics: ${Object.keys(TOPICS).join(", ")}.`);
      }
      if (id !== undefined) {
        const dashboard = store.get(id, version);
        const latest = version === undefined ? dashboard : store.get(id);
        if (dashboard === null) isError = true;
        else if (dashboard.version === latest?.version) known.set(id, ctx.threadId, dashboard.version);
        const old = dashboard !== null && latest !== null && dashboard.version !== latest.version ? ` This is an old version; the latest is ${latest.version}. To go back to it, dashboard_save with id and restore: ${dashboard.version}.` : "";
        parts.push(dashboard ? describe(dashboard, store.dataTimes(id), scripts) + old : version === undefined ? `There is no dashboard ${id}.` : `Dashboard ${id} has no version ${version}; dashboard_list shows the latest.`);
      }
      if (components !== undefined) {
        const unknown = components.filter((name) => !(name in SIGNATURES));
        parts.push(...components.filter((name) => name in SIGNATURES).map((name) => SIGNATURES[name]!));
        if (unknown.length > 0) {
          isError = true;
          // The guide's topic list names every component, so only the nearest few are named here.
          const near = unknown.map((name) => `${name} (closest: ${closest(name, Object.keys(SIGNATURES)).join(", ")})`);
          parts.push(`Unknown components: ${near.join("; ")}. The guide's topic list names every component.`);
        }
      }
      return { content: [{ type: "text", text: parts.join("\n\n") }], isError };
    },
  });

  bb.agents.registerTool({
    name: "dashboard_list",
    description: `Every saved dashboard, last changed first: id, title, latest version, when it changed. search: only titles containing it.`,
    presentation: { label: { pending: "Listing dashboards", completed: "Listed dashboards" }, suppress: true },
    parameters: z.object({ search: z.string().trim().min(1).max(120).optional() }),
    async execute({ search }) {
      const wanted = search?.toLowerCase();
      const found = store.list().filter((d) => wanted === undefined || d.title.toLowerCase().includes(wanted));
      if (found.length === 0) return search === undefined ? "No dashboards are saved yet." : `No dashboard title contains "${search}".`;
      const lines = found.map((d) => `- ${d.id}: "${d.title}", version ${d.version}, changed ${new Date(d.updatedAt).toISOString()}`);
      return capped(lines.join("\n"), "Pass search to narrow by title.");
    },
  });

  bb.agents.registerTool({
    name: "dashboard_sources",
    description: `No arguments: the source kinds a dashboard can declare and the user's connections. kind (path for a file), connection and tool, or connection and path (web API): runs one once; connection alone: its tools. Cut at 6,000 characters.`,
    presentation: { label: { pending: "Reading dashboard sources", completed: "Read dashboard sources" } },
    parameters: z.object({
      kind: z.enum(KINDS).optional(),
      path: z.string().min(1).max(500).optional().describe("File path, relative; web API path; for bb, threads or usage"),
      root: z.enum(["environment", "storage"]).optional(),
      args: z.record(z.string(), z.unknown()).optional().describe("Query args, or the tool's"),
      connection: z.string().min(1).max(40).optional(),
      tool: z.string().min(1).max(128).optional(),
    }),
    async execute({ kind, path, root, args, connection, tool }, ctx) {
      const answer = (text: string, narrow: string, isError = false): PluginAgentToolResult => ({ content: [{ type: "text", text: capped(text, narrow) }], isError });
      const error = (text: string) => answer(text, "", true);
      const fewer = "Pass args that return less, such as a smaller limit or a filter. The panel gets the whole result.";

      if (connection !== undefined || tool !== undefined || kind === "mcp" || kind === "api") {
        if (root !== undefined || (path !== undefined && connection === undefined)) return error("root is for file sources; path goes with a file's kind or a web API's connection.");
        if (connection === undefined) return tool === undefined && args === undefined ? answer(describeConnections(connections.list()), "Call with connection for one connection's tools.") : error("Give connection, a name from the list, with tool.");
        const found = connections.byName(connection);
        if (found === null) return error(`There is no connection named "${connection}". ${describeConnections(connections.list())}`);
        if (found.config.kind === "api") {
          if (tool !== undefined) return error(`"${connection}" is a web API: give path, and args for its query string.`);
          if (path === undefined) return answer(describeConnections([found], true), "Call with path to GET one.");
          const declared = sourceSchema.safeParse({ name: "trial", kind: "api", connection, path });
          if (!declared.success) return error(`Not a valid api path: ${z.prettifyError(declared.error)}`);
          const query = ARGS.api.safeParse(args ?? {});
          if (!query.success) return error(`Wrong args for the query string: ${z.prettifyError(query.error)}`);
          const result = await connections.fetchApi(connection, path, query.data);
          return result.ok ? answer(resultText(result.data), fewer) : error(`The request did not succeed: ${result.error}`);
        }
        if (path !== undefined) return error(`"${connection}" is an MCP server: give tool, not path.`);
        if (tool === undefined) return args === undefined ? answer(describeConnections([found], true), "Call with tool to run one of them.") : error("Give tool with its args.");
        const result = await connections.call(connection, tool, args ?? {});
        return result.ok ? answer(resultText(result.data), fewer) : error(`The tool did not run: ${result.error}`);
      }
      if (kind === undefined) {
        if (path !== undefined || root !== undefined || args !== undefined) return error("Give kind to try a source.");
        // The user's own connections first: when the answer is cut, the general help for each kind is what goes.
        return answer(`${describeConnections(connections.list())}\n\n${SOURCES_HELP}`, "Call with kind for one kind, or with connection for one connection's tools.");
      }
      if (kind === "agent") return answer("An agent source holds what you store with dashboard_save data; there is nothing to run. Fetch the data with your own tools and look at it there.", "");
      if (kind === "history") return answer("A history source records a number from another declared source while the dashboard is open; there is nothing to run on its own. Try the source it records, and pick the path to its number from that answer.", "");
      if (kind === "script") {
        if (path !== undefined || root !== undefined || args !== undefined) return error("A script source is never run from here; declare it in dashboard_save's sources.");
        return answer(`${SOURCES_HELP.split("\n").find((l) => l.startsWith("- script"))}\ndashboard_sources never runs a script, and neither does dashboard_save: a script runs only from the panel, after the user approved it there. ${NEVER_APPROVE}`, "");
      }
      const declared = sourceSchema.safeParse({ name: "trial", kind, ...(path !== undefined && { [kind === "bb" ? "read" : "path"]: path }), ...(root !== undefined && { root }) });
      if (!declared.success) return error(`Not a valid ${kind} source: ${z.prettifyError(declared.error)}`);
      const parsed = ARGS[kind].safeParse(args ?? {});
      if (!parsed.success) return error(`Wrong args for ${kind}: ${z.prettifyError(parsed.error)}`);
      const result = await runSource(bb.sdk, declared.data, parsed.data, ctx.threadId);
      return result.ok ? answer(resultText(result.data), fewer) : error(`The ${kind} source failed: ${result.error}`);
    },
  });

  // Every thread, workers and plugin-run threads included: a dashboard made in a helper thread stays
  // refreshable and changeable from there. The same as having no configure; kept so the selection is explicit.
  bb.agents.configure(() => ({ tools: TOOL_NAMES, skills: [SKILL_NAME] }));
}
