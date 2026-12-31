// The Connections section of the plugin's page: the plugin's own MCP and web API connections with their status.
// Add one, or edit its settings (not its name, which dashboards use); set its secrets in write-only fields that show only "set" or "not set" and are emptied after
// saving; list the server's read-only tools and confirm them; remove it. "Find existing servers" reads
// Claude Code's user config and a folder's .mcp.json only on a click, shows names and kinds, and
// imports a server only on a second click. A Limits note says plainly what this page cannot stop.
import { ListChecks, Pencil, Plug, Plus, Search, ShieldAlert, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import type { ConnectionView, rpcContract } from "../server";
import { None, Note, Picker } from "./kit";

type Rpc = ReturnType<typeof useRpc<typeof rpcContract>>;
type Check = { readOnly: { name: string; description: string }[]; others: number; confirmed: string[] };
type Found = { source: "user" | "project"; name: string; kind: string; importable: boolean; reason: string | null };

type Kind = ConnectionView["kind"];
const KIND_LABEL: Record<Kind, string> = { stdio: "local command", http: "web server", api: "web API" };
const button = "bbd-ui-btn bbd-ui-lined";
const field = "bbd-ui-field";
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));
const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const failed = (cause: unknown) => ({ ok: false as const, error: message(cause) });
export const CONNECTIONS_LIMIT =
  "Limits: connections are meant to be changed only here, by you. That protects against a change by mistake and against agents that cannot run shell commands. An agent you allow to run shell commands could add, change or remove a connection, or set its secrets, without this page, and could also run commands directly.";

function status(c: ConnectionView): string {
  const missing = c.secrets.filter((s) => s.required && !s.set).map((s) => s.label);
  if (missing.length > 0) return `Not ready: ${missing.join(", ")} not set.`;
  if (c.kind === "api") return "Ready: api sources can GET paths under this address.";
  if (c.tools === null) return "Tools not confirmed yet.";
  if (c.tools.length === 0) return "No tools confirmed.";
  return `Ready: ${c.tools.length === 1 ? "1 read-only tool" : `${c.tools.length} read-only tools`} confirmed (${c.tools.join(", ")}).`;
}

export function ConnectionsSection() {
  const client = useRpc<typeof rpcContract>();
  const rpc = useRef(client); // the SDK does not promise a stable client
  rpc.current = client;
  const [data, setData] = useState<{ store: { label: string; unavailable: string | null; encrypted?: boolean; locked?: boolean }; connections: ConnectionView[] } | undefined>(undefined);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Per connection: its listed tools to confirm, or a sentence (in progress, or why listing failed).
  const [checks, setChecks] = useState<Record<string, Check | string>>({});

  const load = useCallback(async () => {
    try {
      setData(await rpc.current.call("connections_list", null));
      setError(null);
    } catch (cause) {
      setError(message(cause));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const reset = async () => {
    const result = await rpc.current.call("encrypted_secrets_reset", { confirm: true }).catch(failed);
    setResetting(false);
    await load();
    if (!result.ok) setError(result.error);
  };

  const check = async (id: string) => {
    setChecks((c) => ({ ...c, [id]: "Listing the server's tools…" }));
    const result = await rpc.current.call("connection_check", { id }).catch(failed);
    setChecks((c) => ({ ...c, [id]: result.ok ? result : `Could not list its tools: ${result.error}` }));
  };
  const added = async (id: string, kind: Kind = "stdio") => {
    await load();
    if (kind !== "api") await check(id); // the user sees and confirms the read-only tools right away
  };

  if (data === undefined) return error ? <Note bad role="alert">Could not load the connections: {error}</Note> : <p className="bbd-ui-panel bbd-ui-wait p-4 text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground">
        MCP servers and web APIs this plugin reaches by itself, so a dashboard refreshes without the agent. Only MCP tools the server marks read-only and you confirm here can be called; a web API gets only GET requests under its address.{" "}
        {data.store.encrypted || data.store.locked
          ? `New secrets go to ${data.store.label}. Existing secrets stay in their original store.`
          : `Secrets are kept in ${data.store.label}, never in the plugin's database.`}
      </p>
      <div role="note" className="bbd-ui-note items-start! px-3.5! py-3!">
        <ShieldAlert aria-hidden="true" className="mt-0.5" />
        <p className="text-xs text-muted-foreground">{CONNECTIONS_LIMIT}</p>
      </div>
      {data.store.locked && (
        <Note bad role="alert">
          Can’t unlock saved secrets. Restore the original key or{" "}
          {resetting ? (
            <span role="group" aria-label="Confirm reset">
              permanently clear all encrypted connection and script secrets? You’ll need to enter them again. OS keyring entries will stay.
              <button type="button" className="bbd-ui-btn bbd-ui-danger" data-sure="" onClick={() => void reset()}>Reset encrypted secrets</button>
              <button type="button" className="bbd-ui-btn" onClick={() => setResetting(false)}>Cancel</button>
            </span>
          ) : (
            <button type="button" className={button} onClick={() => setResetting(true)}>Reset encrypted secrets…</button>
          )}
        </Note>
      )}
      {data.store.unavailable && !(data.store.locked && data.store.encrypted) && (
        <Note bad>The secure store is not available on this machine: {data.store.unavailable} Connections that need a token or other secret cannot be added here.</Note>
      )}
      {error && <Note bad role="alert">{error}</Note>}
      {data.connections.length === 0 ? (
        <None icon={Plug}>No connections yet. Add one below, or find servers you already set up for Claude Code.</None>
      ) : (
        <ul className="bbd-ui-panel divide-y divide-border">
          {data.connections.map((c) => (
            <ConnectionRow key={c.id} connection={c} rpc={rpc.current} check={checks[c.id]} onCheck={() => void check(c.id)} onChanged={load} />
          ))}
        </ul>
      )}
      <AddForm rpc={rpc.current} onAdded={added} />
      <Discover rpc={rpc.current} onImported={added} />
    </div>
  );
}

function ConnectionRow(props: { connection: ConnectionView; rpc: Rpc; check: Check | string | undefined; onCheck: () => void; onChanged: () => Promise<void> }) {
  const { connection: c, rpc, check, onCheck, onChanged } = props;
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);

  const confirm = async (names: string[]) => {
    const result = await rpc.call("connection_confirm", { id: c.id, tools: names }).catch(failed);
    setNote(result.ok ? `Confirmed: ${result.tools.length === 0 ? "no tools" : result.tools.join(", ")}.` : result.error);
    await onChanged();
  };
  const remove = async () => {
    setConfirming(false);
    const result = await rpc.call("connection_remove", { id: c.id }).catch(failed);
    if (!result.ok) setNote(result.error);
    await onChanged();
  };

  return (
    <li className="space-y-2 px-4 py-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <p className="font-medium text-foreground">
            {c.name} <span className="bbd-ui-pill ml-1 align-middle">{KIND_LABEL[c.kind]}</span>
          </p>
          <p className="break-all font-mono text-xs text-muted-foreground">{c.target}</p>
          {c.variables.length > 0 && <p className="break-all font-mono text-xs text-muted-foreground">{c.variables.map((v) => `${v.name}=${v.value}`).join(" ")}</p>}
          <p className="text-xs text-foreground">
            <span aria-hidden="true" className={`mr-1.5 inline-block size-1.5 rounded-full align-middle ${status(c).startsWith("Ready") ? "bg-[var(--success)]" : "bg-[var(--warning-text)]"}`} />
            {status(c)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {c.kind !== "api" && (
            <button type="button" className={button} onClick={onCheck} aria-label={`List and confirm the tools of ${c.name}`}>
              <ListChecks aria-hidden="true" />
              {c.tools === null ? "List tools" : "Test and confirm tools"}
            </button>
          )}
          <button type="button" className={button} aria-label={`Edit ${c.name}`} onClick={() => setEditing(true)} disabled={editing}>
            <Pencil aria-hidden="true" />
            Edit
          </button>
          {confirming ? (
            <span className="flex flex-wrap items-center gap-2 text-xs" role="group" aria-label={`Confirm removing ${c.name}`}>
              Remove it and its secrets?
              <button type="button" className="bbd-ui-btn bbd-ui-danger" data-sure="" onClick={() => void remove()}>
                Remove
              </button>
              <button type="button" className="bbd-ui-btn" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </span>
          ) : (
            <button type="button" className="bbd-ui-btn bbd-ui-danger" aria-label={`Remove ${c.name}`} onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden="true" />
              Remove
            </button>
          )}
        </div>
      </div>
      {editing && (
        <ConnectionForm
          rpc={rpc}
          editing={c}
          onCancel={() => setEditing(false)}
          onEdited={async (reconfirm) => {
            setEditing(false);
            setNote(reconfirm ? "Saved. It may reach another server now, so confirm its tools again." : "Saved.");
            await onChanged();
          }}
        />
      )}
      {c.secrets.map((s) => (
        <SecretField
          key={s.slot}
          label={s.label}
          optional={!s.required}
          set={s.set}
          save={async (value) => {
            const result = await rpc.call("connection_secret", { id: c.id, slot: s.slot, value }).catch(failed);
            setNote(result.ok ? null : result.error);
            await onChanged();
          }}
        />
      ))}
      {typeof check === "string" && <p role="status" className="text-xs text-muted-foreground">{check}</p>}
      {typeof check === "object" && <ToolConfirm key={JSON.stringify(check)} check={check} onConfirm={(names) => void confirm(names)} />}
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </li>
  );
}

/** Write-only: the value goes to the server on Save and is cleared here at once; only "set" or "not set" comes back. null clears it. */
export function SecretField(props: { label: string; optional?: boolean; set: boolean; save: (value: string | null) => Promise<void> }) {
  const { label, optional = false, set } = props;
  const [value, setValue] = useState("");
  const save = async (next: string | null) => {
    setValue("");
    await props.save(next);
  };
  return (
    <form
      className="flex flex-wrap items-center gap-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        if (value !== "") void save(value);
      }}
    >
      <span className="min-w-28">
        {label}
        {optional ? " (optional)" : ""}: <span className={set ? "text-foreground" : "text-muted-foreground"}>{set ? "set" : "not set"}</span>
      </span>
      <input
        type="password"
        autoComplete="off"
        aria-label={`New value for ${label}`}
        placeholder={set ? "Replace" : "Enter"}
        className={`${field} max-w-56`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button type="submit" className={button} disabled={value === ""}>
        Save
      </button>
      {set && (
        <button type="button" className={button} onClick={() => void save(null)} aria-label={`Clear ${label}`}>
          Clear
        </button>
      )}
    </form>
  );
}

function ToolConfirm({ check, onConfirm }: { check: Check; onConfirm: (names: string[]) => void }) {
  const before = check.confirmed.length > 0;
  // Tools confirmed before stay ticked; a tool new since then waits for the user. Never confirmed: all ticked, for the user to review.
  const [chosen, setChosen] = useState(() => new Set(check.readOnly.map((t) => t.name).filter((name) => !before || check.confirmed.includes(name))));
  const toggle = (name: string) =>
    setChosen((s) => {
      const next = new Set(s);
      if (!next.delete(name)) next.add(name);
      return next;
    });
  return (
    <fieldset className="bbd-ui-panel space-y-1.5 p-3">
      <legend className="px-1 text-xs font-medium text-foreground">Read-only tools the server offers</legend>
      {check.readOnly.length === 0 && <p className="text-xs text-muted-foreground">The server marks no tool read-only, so none can be used.</p>}
      {check.readOnly.map((t) => (
        <label key={t.name} className="flex cursor-pointer items-start gap-2 text-xs">
          <input type="checkbox" className="bbd-ui-check" checked={chosen.has(t.name)} onChange={() => toggle(t.name)} />
          <span>
            <span className="font-mono">{t.name}</span>
            {before && !check.confirmed.includes(t.name) && " (new)"}
            {t.description && <span className="text-muted-foreground"> · {t.description}</span>}
          </span>
        </label>
      ))}
      {check.others > 0 && (
        <p className="text-xs text-muted-foreground">
          {check.others === 1 ? "1 other tool is" : `${check.others} other tools are`} not marked read-only and can never be called.
        </p>
      )}
      <button type="button" className="bbd-ui-btn bbd-ui-main mt-1" onClick={() => onConfirm([...chosen])}>
        Confirm these tools
      </button>
    </fieldset>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function AddForm({ rpc, onAdded }: { rpc: Rpc; onAdded: (id: string, kind: Kind) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="bbd-ui-btn bbd-ui-main bbd-ui-big" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        Add a connection
      </button>
    );
  }
  return <ConnectionForm rpc={rpc} onCancel={() => setOpen(false)} onAdded={async (id, kind) => (setOpen(false), await onAdded(id, kind))} />;
}

/** Adds a connection, or with editing changes one's settings: then its name and kind stay, and secrets are set in their own fields. */
function ConnectionForm(props: { rpc: Rpc; editing?: ConnectionView; onCancel: () => void; onAdded?: (id: string, kind: Kind) => Promise<void>; onEdited?: (reconfirm: boolean) => Promise<void> }) {
  const { rpc, editing, onCancel } = props;
  const initial = (() => {
    const config = editing?.config;
    if (config === undefined) return { name: "", command: "", args: "", variables: "", secretVariables: "", url: "", token: "", headers: "" };
    const join = (l: string[]) => l.join("\n");
    return config.kind === "stdio"
      ? { name: "", command: config.command, args: join(config.args), variables: join(Object.entries(config.env).map(([k, v]) => `${k}=${v}`)), secretVariables: join(config.secretEnv), url: "", token: "", headers: "" }
      : { name: "", command: "", args: "", variables: "", secretVariables: "", url: config.url, token: "", headers: join(config.secretHeaders) };
  })();
  const [kind, setKind] = useState<Kind>(editing?.kind ?? "stdio");
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof initial) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const title = editing ? `Edit ${editing.name}` : "Add a connection";

  const submit = async () => {
    const env = Object.fromEntries(lines(form.variables).map((l) => (l.includes("=") ? [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1)] : [l, ""])));
    const config = kind === "stdio" ? { kind, command: form.command, args: lines(form.args), env, secretEnv: lines(form.secretVariables) } : { kind, url: form.url.trim(), secretHeaders: lines(form.headers) };
    if (editing) {
      const result = await rpc.call("connection_edit", { id: editing.id, config }).catch(failed);
      if (!result.ok) return setError(result.error);
      return props.onEdited?.(result.reconfirm);
    }
    const token = form.token;
    setForm((f) => ({ ...f, token: "" })); // the token is not kept in the page
    const result = await rpc.call("connection_add", { name: form.name.trim(), config, ...(kind !== "stdio" && token !== "" && { secrets: { token } }) }).catch(failed);
    if (!result.ok) return setError(result.error);
    setError(null);
    await props.onAdded?.(result.id, kind);
  };

  return (
    <form
      className="bbd-ui-panel space-y-3 p-4"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="font-medium text-foreground">{title}</p>
      {editing ? (
        <p className="text-xs text-muted-foreground">Its name stays: dashboards refer to it by name. Changing the command, arguments, variables or address means confirming its tools again.</p>
      ) : (
        <>
          <Labeled label="Kind">
            <Picker className="h-[30px]! w-full" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="stdio">Local command (stdio)</option>
              <option value="http">Web server (streamable HTTP)</option>
              <option value="api">Web API (GET requests for JSON)</option>
            </Picker>
          </Labeled>
          <Labeled label="Name (letters, digits, _ . -)">
            <input className={field} value={form.name} onChange={set("name")} />
          </Labeled>
        </>
      )}
      {kind === "stdio" ? (
        <>
          <Labeled label="Command">
            <input className={field} value={form.command} onChange={set("command")} />
          </Labeled>
          <Labeled label="Arguments, one per line">
            <textarea className={field} rows={2} value={form.args} onChange={set("args")} />
          </Labeled>
          <Labeled label="Plain variables, NAME=value per line (shown here; no secrets)">
            <textarea className={field} rows={2} value={form.variables} onChange={set("variables")} />
          </Labeled>
          <Labeled label={`Secret variables, one name per line (values are set ${editing ? "in their own fields" : "after adding"})`}>
            <textarea className={field} rows={2} value={form.secretVariables} onChange={set("secretVariables")} />
          </Labeled>
        </>
      ) : (
        <>
          <Labeled label={kind === "api" ? "Address the API's paths go under (https, or http on this machine)" : "Address (https, or http on this machine)"}>
            <input className={field} value={form.url} onChange={set("url")} />
          </Labeled>
          {!editing && (
            <Labeled label="Token, sent as a bearer header (optional)">
              <input className={field} type="password" autoComplete="off" value={form.token} onChange={set("token")} />
            </Labeled>
          )}
          <Labeled label={`Secret headers, one name per line (values are set ${editing ? "in their own fields" : "after adding"})`}>
            <textarea className={field} rows={2} value={form.headers} onChange={set("headers")} />
          </Labeled>
        </>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="bbd-ui-btn bbd-ui-main">
          {editing ? "Save changes" : "Add"}
        </button>
        <button type="button" className="bbd-ui-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Discover({ rpc, onImported }: { rpc: Rpc; onImported: (id: string) => Promise<void> }) {
  const [folder, setFolder] = useState("");
  const [found, setFound] = useState<{ folder: string | null; servers: Found[]; notes: string[] } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({}); // per server: imported, or why not
  const [error, setError] = useState<string | null>(null);
  const key = (s: Found) => `${s.source}:${s.name}`;

  const find = async () => {
    const searched = folder.trim() === "" ? null : folder.trim();
    try {
      setFound({ folder: searched, ...(await rpc.call("discover", { folder: searched })) });
      setNotes({});
      setError(null);
    } catch (cause) {
      setError(message(cause));
    }
  };
  const importServer = async (s: Found) => {
    const result = await rpc.call("discover_import", { source: s.source, folder: s.source === "project" ? found!.folder : null, name: s.name }).catch(failed);
    setNotes((n) => ({ ...n, [key(s)]: result.ok ? "Imported." : result.error }));
    if (result.ok) await onImported(result.id);
  };

  return (
    <div className="bbd-ui-panel space-y-2.5 p-4">
      <p className="font-medium text-foreground">Find existing servers</p>
      <p className="text-xs text-muted-foreground">Reads Claude Code's user config file and, if you give a folder, its .mcp.json. Only names and kinds are shown; nothing is imported until you click Import.</p>
      <div className="flex flex-wrap gap-2">
        <input className={`${field} max-w-md`} aria-label="Project folder (optional)" placeholder="Project folder (optional, absolute path)" value={folder} onChange={(e) => setFolder(e.target.value)} />
        <button type="button" className={button} onClick={() => void find()}>
          <Search aria-hidden="true" />
          Find existing servers
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {found && (
        <>
          {found.notes.map((n) => (
            <p key={n} className="text-xs text-muted-foreground">
              {n}
            </p>
          ))}
          {found.servers.length === 0 ? (
            <p className="text-xs text-muted-foreground">No servers found.</p>
          ) : (
            <ul className="bbd-ui-panel divide-y divide-border" aria-label="Servers found">
              {found.servers.map((s) => (
                <li key={key(s)} className="flex flex-wrap items-center justify-between gap-2 p-2 text-xs">
                  <span>
                    <span className="font-medium text-foreground">{s.name}</span> <span className="text-muted-foreground">{s.kind} · {s.source === "user" ? "Claude Code user config" : "the folder's .mcp.json"}</span>
                    {!s.importable && <span className="block text-muted-foreground">Not importable: {s.reason}</span>}
                    {notes[key(s)] && <span className="block" role="status">{notes[key(s)]}</span>}
                  </span>
                  {s.importable && !notes[key(s)]?.startsWith("Imported") && (
                    <button type="button" className={button} aria-label={`Import ${s.name}`} onClick={() => void importServer(s)}>
                      Import
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
