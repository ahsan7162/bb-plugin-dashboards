// Secrets in the operating system's secure store (PLAN section 8), through each system's own tool:
// macOS `security`, Windows PowerShell with the Credential Manager vault, Linux `secret-tool`. A secret
// travels only on standard input, base64-encoded (so no quoting, newline or code page can change it), and
// comes back on standard output; arguments carry only the service and account names. Errors are fixed
// sentences: no tool's output is passed on, so a secret cannot ride along in one (`security -i` echoes
// part of an over-long input line on stderr). There is no file fallback: where no store works,
// unavailable() says why.
// childProcess.spawn and fs.existsSync are called through module objects so tests can watch/stub them.
import childProcess from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import fs, { promises as fsp } from "node:fs";
import path from "node:path";

/** The fixed service name of this plugin's entries. */
export const SERVICE = "bb-dashboards";
/** UTF-8 bytes. `security -i` cuts input lines at 4,096 bytes; 2,048 bytes in base64 plus the command stays well under. */
export const MAX_SECRET_BYTES = 2048;
const MAX_SECURITY_LINE = 4000;
/** Service and account names: spliced into `security -i`'s command line and PowerShell's script, so nothing that needs quoting. */
const NAME = /^[A-Za-z0-9_.-]{1,128}$/;
const TIMEOUT_MS = 15_000;

export type SecretStore = {
  /** What the store is called on this system, for messages. */
  label: string;
  /** null when this machine's secure store works, otherwise why not. Checked once. */
  unavailable(): Promise<string | null>;
  set(account: string, value: string): Promise<void>;
  /** The secret, or null when there is no such entry. */
  get(account: string): Promise<string | null>;
  /** Removes the entry; no entry is not an error. */
  delete(account: string): Promise<void>;
};

type Result = { code: number | null; stdout: string; stderr: string; missing: boolean };

function run(command: string, args: string[], stdin = ""): Promise<Result> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    const done = (code: number | null, missing = false) => resolve({ code, stdout, stderr, missing });
    try {
      const child = childProcess.spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, timeout: TIMEOUT_MS, killSignal: "SIGKILL" });
      child.stdout.on("data", (chunk) => (stdout += chunk));
      child.stderr.on("data", (chunk) => (stderr += chunk));
      child.on("error", (error: NodeJS.ErrnoException) => done(null, error.code === "ENOENT"));
      child.on("close", (code) => done(code));
      child.stdin.on("error", () => {}); // a tool that exits without reading its input
      child.stdin.end(stdin);
    } catch {
      done(null);
    }
  });
}

const encode = (value: string) => Buffer.from(value, "utf8").toString("base64");
const decode = (text: string) => (/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text) && text !== "" ? Buffer.from(text, "base64").toString("utf8") : null);

/** One system's tool. get: the stored text, null for no entry, undefined when the tool failed. */
type Backend = {
  label: string;
  probe(): Promise<string | null>;
  set(account: string, encoded: string): Promise<boolean>;
  get(account: string): Promise<string | null | undefined>;
  delete(account: string): Promise<boolean>;
};

const SECURITY = "/usr/bin/security";
const NOT_FOUND = 44; // security's exit code for no such item; the PowerShell scripts use it too

function macos(service: string): Backend {
  return {
    label: "the macOS Keychain",
    probe: async () => (fs.existsSync(SECURITY) ? null : "macOS's security tool is missing."),
    // `security -i` reads commands on stdin, so the value never reaches an argument list.
    set: async (account, encoded) => {
      const line = `add-generic-password -U -s ${service} -a ${account} -w ${encoded}\n`;
      if (line.length > MAX_SECURITY_LINE) return false;
      const r = await run(SECURITY, ["-i"], line);
      return r.code === 0 && r.stderr === "";
    },
    get: async (account) => {
      const r = await run(SECURITY, ["find-generic-password", "-s", service, "-a", account, "-w"]);
      return r.code === 0 ? r.stdout.trim() : r.code === NOT_FOUND ? null : undefined;
    },
    delete: async (account) => [0, NOT_FOUND].includes((await run(SECURITY, ["delete-generic-password", "-s", service, "-a", account])).code ?? -1),
  };
}

function windows(service: string): Backend {
  // Windows PowerShell 5.1 by path: the WinRT PasswordVault type does not load in PowerShell 7.
  const exe = `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
  const vault =
    "$ErrorActionPreference='Stop';[void][Windows.Security.Credentials.PasswordVault,Windows.Security.Credentials,ContentType=WindowsRuntime];$v=New-Object Windows.Security.Credentials.PasswordVault;";
  const ps = (script: string, stdin = "") => run(exe, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(vault + script, "utf16le").toString("base64")], stdin);
  const entry = (account: string) => `'${service}','${account}'`;
  return {
    label: "Windows Credential Manager",
    probe: async () => ((await ps("")).code === 0 ? null : "Windows PowerShell could not open the Credential Manager vault."),
    set: async (account, encoded) =>
      (await ps(`$v.Add((New-Object Windows.Security.Credentials.PasswordCredential(${entry(account)},[Console]::In.ReadToEnd().Trim())))`, encoded)).code === 0,
    get: async (account) => {
      const r = await ps(`try{$c=$v.Retrieve(${entry(account)})}catch{exit ${NOT_FOUND}};$c.RetrievePassword();[Console]::Out.Write($c.Password)`);
      return r.code === 0 ? r.stdout.trim() : r.code === NOT_FOUND ? null : undefined;
    },
    delete: async (account) => [0, NOT_FOUND].includes((await ps(`try{$v.Remove($v.Retrieve(${entry(account)}))}catch{exit ${NOT_FOUND}}`)).code ?? -1),
  };
}

function linux(service: string): Backend {
  const attributes = (account: string) => ["service", service, "account", account];
  // secret-tool exits 1 both for "no such entry" and for "no keyring"; only the second writes to stderr.
  const absent = (r: Result) => r.code === 1 && r.stderr.trim() === "";
  return {
    label: "the Secret Service keyring",
    probe: async () => {
      const r = await run("secret-tool", ["lookup", ...attributes("probe")]);
      if (r.missing) return "secret-tool is not installed (it comes with libsecret).";
      return r.code === 0 || absent(r) ? null : "No Secret Service keyring answered (for example GNOME Keyring or KWallet).";
    },
    set: async (account, encoded) => (await run("secret-tool", ["store", "--label=bb Dashboards", ...attributes(account)], encoded)).code === 0,
    get: async (account) => {
      const r = await run("secret-tool", ["lookup", ...attributes(account)]);
      return r.code === 0 ? r.stdout.trim() : absent(r) ? null : undefined;
    },
    delete: async (account) => {
      const r = await run("secret-tool", ["clear", ...attributes(account)]);
      return r.code === 0 || absent(r);
    },
  };
}

export function createSecretStore({ service = SERVICE, platform = process.platform }: { service?: string; platform?: NodeJS.Platform } = {}): SecretStore {
  if (!NAME.test(service)) throw new Error("A secure-store service name may hold only letters, digits, _ . and -.");
  const backend = platform === "darwin" ? macos(service) : platform === "win32" ? windows(service) : platform === "linux" ? linux(service) : null;
  let checked: Promise<string | null> | undefined;
  const unavailable = (): Promise<string | null> => {
    if (!backend) return Promise.resolve(`This plugin knows no secure store on ${platform}.`);
    if (checked !== undefined) return checked;
    // Cache success only: if a keyring starts or unlocks later, the next check sees it without a reload.
    const probe = backend.probe().then((why) => {
      if (why !== null && checked === probe) checked = undefined;
      return why;
    });
    checked = probe;
    return probe;
  };
  const ready = async (account: string) => {
    if (!NAME.test(account)) throw new Error("A secret's account name may hold only letters, digits, _ . and -.");
    const why = await unavailable();
    if (why !== null || backend === null) throw new Error(`The secure store is not available: ${why}`);
    return backend;
  };
  return {
    label: backend?.label ?? "no secure store",
    unavailable,
    async set(account, value) {
      const bytes = Buffer.byteLength(value, "utf8");
      if (bytes === 0 || bytes > MAX_SECRET_BYTES) throw new Error(`A secret must be 1 to ${MAX_SECRET_BYTES} bytes.`);
      const store = await ready(account);
      if (!(await store.set(account, encode(value)))) {
        await store.delete(account); // a failed write may have left part of the value behind
        throw new Error(`Could not save the secret in ${store.label}.`);
      }
    },
    async get(account) {
      const store = await ready(account);
      const text = await store.get(account);
      if (text === undefined) throw new Error(`Could not read a secret from ${store.label}.`);
      if (text === null) return null;
      const value = decode(text);
      if (value === null) throw new Error(`A secret in ${store.label} is not in the form this plugin writes; set it again.`);
      return value;
    },
    async delete(account) {
      const store = await ready(account);
      if (!(await store.delete(account))) throw new Error(`Could not remove a secret from ${store.label}.`);
    },
  };
}

const KEY_FILE = "secrets.key";
const DATA_FILE = "secrets.enc";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

type EncryptedPayload = { v: 1; iv: string; tag: string; data: string };

/**
 * Opt-in AES-256-GCM encrypted local file store inside bb's 0700 plugin directory, for headless
 * Linux servers and containers without a D-Bus Secret Service keyring. Never used unless the user
 * explicitly enables the plugin's localSecretFile setting.
 */
export function createFileSecretStore({ dir, service = SERVICE }: { dir: string | null; service?: string }): SecretStore {
  if (!NAME.test(service)) throw new Error("A secure-store service name may hold only letters, digits, _ . and -.");
  const label = "an encrypted local file";
  const aad = Buffer.from(`bb-dashboards:secrets:v1:${service}`, "utf8");
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  };

  async function unavailable(): Promise<string | null> {
    if (dir === null || dir.trim() === "") return "The plugin's local directory is not available on this host.";
    try {
      await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
      await fsp.chmod(dir, 0o700).catch(() => {});
      await fsp.access(dir, fs.constants.R_OK | fs.constants.W_OK);
      const keyPath = path.join(dir, KEY_FILE);
      if (fs.existsSync(keyPath)) {
        const key = await fsp.readFile(keyPath);
        if (key.byteLength !== KEY_BYTES) return "The local secret key file is invalid.";
      }
      return null;
    } catch {
      return "The plugin's local directory is not writable.";
    }
  }

  async function ensureKey(root: string): Promise<Buffer> {
    await fsp.mkdir(root, { recursive: true, mode: 0o700 });
    await fsp.chmod(root, 0o700).catch(() => {});
    const keyPath = path.join(root, KEY_FILE);
    try {
      const key = randomBytes(KEY_BYTES);
      await fsp.writeFile(keyPath, key, { flag: "wx", mode: 0o600 });
      await fsp.chmod(keyPath, 0o600).catch(() => {});
      return key;
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException)?.code !== "EEXIST") throw new Error(`Could not initialize the key for ${label}.`);
      const existing = await fsp.readFile(keyPath).catch(() => null);
      if (existing === null || existing.byteLength !== KEY_BYTES) throw new Error(`The key for ${label} could not be read.`);
      return existing;
    }
  }

  async function readMap(root: string, key: Buffer): Promise<Record<string, string>> {
    const dataPath = path.join(root, DATA_FILE);
    let raw: string;
    try {
      raw = await fsp.readFile(dataPath, "utf8");
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException)?.code === "ENOENT") return {};
      throw new Error(`Could not read a secret from ${label}.`);
    }
    try {
      const parsed = JSON.parse(raw) as Partial<EncryptedPayload>;
      if (parsed.v !== 1 || typeof parsed.iv !== "string" || typeof parsed.tag !== "string" || typeof parsed.data !== "string") {
        throw new Error("bad envelope");
      }
      const iv = Buffer.from(parsed.iv, "base64");
      const tag = Buffer.from(parsed.tag, "base64");
      const ciphertext = Buffer.from(parsed.data, "base64");
      if (iv.byteLength !== IV_BYTES || tag.byteLength !== TAG_BYTES) throw new Error("bad lengths");
      const decipher = createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAAD(aad);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
      const entries = JSON.parse(plaintext) as unknown;
      if (typeof entries !== "object" || entries === null || Array.isArray(entries)) throw new Error("bad map");
      return entries as Record<string, string>;
    } catch {
      throw new Error(`Could not decrypt secrets from ${label}.`);
    }
  }

  async function writeMap(root: string, key: Buffer, entries: Record<string, string>): Promise<void> {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(entries), "utf8"), cipher.final()]);
    const payload: EncryptedPayload = { v: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: ciphertext.toString("base64") };
    const tmp = path.join(root, `${DATA_FILE}.${randomBytes(6).toString("hex")}.tmp`);
    try {
      await fsp.writeFile(tmp, JSON.stringify(payload), { mode: 0o600 });
      await fsp.chmod(tmp, 0o600).catch(() => {});
      await fsp.rename(tmp, path.join(root, DATA_FILE));
    } catch {
      await fsp.unlink(tmp).catch(() => {});
      throw new Error(`Could not save the secret in ${label}.`);
    }
  }

  const ready = async (account: string): Promise<string> => {
    if (!NAME.test(account)) throw new Error("A secret's account name may hold only letters, digits, _ . and -.");
    const why = await unavailable();
    if (why !== null || dir === null) throw new Error(`The secure store is not available: ${why}`);
    return dir;
  };

  return {
    label,
    unavailable,
    set: (account, value) =>
      serialize(async () => {
        const bytes = Buffer.byteLength(value, "utf8");
        if (bytes === 0 || bytes > MAX_SECRET_BYTES) throw new Error(`A secret must be 1 to ${MAX_SECRET_BYTES} bytes.`);
        const root = await ready(account);
        const key = await ensureKey(root);
        const map = await readMap(root, key);
        map[account] = value;
        await writeMap(root, key, map);
      }),
    get: (account) =>
      serialize(async () => {
        const root = await ready(account);
        if (!fs.existsSync(path.join(root, KEY_FILE))) return null;
        const key = await ensureKey(root);
        const map = await readMap(root, key);
        const value = Object.hasOwn(map, account) ? map[account] : undefined;
        return typeof value === "string" ? value : null;
      }),
    delete: (account) =>
      serialize(async () => {
        const root = await ready(account);
        if (!fs.existsSync(path.join(root, DATA_FILE)) || !fs.existsSync(path.join(root, KEY_FILE))) return;
        const key = await ensureKey(root);
        const map = await readMap(root, key);
        if (!Object.hasOwn(map, account)) return;
        delete map[account];
        await writeMap(root, key, map);
      }),
  };
}
