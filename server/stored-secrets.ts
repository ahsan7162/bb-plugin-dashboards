// A set marker without an encrypted row belongs to the OS store, including every pre-upgrade
// secret. The owner's setting chooses the destination only for a new secret. Never try another
// store when a read fails, or move a value implicitly when the setting changes.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { MAX_SECRET_BYTES, SERVICE, type SecretStore } from "./secrets";

type Db = ReturnType<BbPluginApi["storage"]["database"]>;
type Row = { account: string; nonce: Buffer; ciphertext: Buffer; tag: Buffer };
const KEY_ERROR = "The Linux secret store needs a readable 32-byte key file outside bb’s data directory.";
const LOCKED = "Can’t unlock saved secrets. Restore the original key or reset encrypted secrets in Connections.";

function inside(root: string, file: string) {
  const relative = path.relative(root, file);
  return relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function readKey(file: string | undefined, dataDir: string): Buffer {
  try {
    if (!file || !path.isAbsolute(file) || inside(dataDir, file)) throw new Error();
    const resolved = realpathSync(file);
    if (inside(realpathSync(dataDir), resolved)) throw new Error();
    const stat = statSync(resolved);
    if (!stat.isFile() || stat.size !== 32) throw new Error();
    const key = readFileSync(resolved);
    if (key.length === 32) return key;
  } catch {
    // Never put the path, file contents or a system error into a response.
  }
  throw new Error(KEY_ERROR);
}

const aad = (account: string) => Buffer.from(`${SERVICE}\0${account}`);
function decrypt(row: Row, key: Buffer) {
  try {
    const cipher = createDecipheriv("aes-256-gcm", key, row.nonce, { authTagLength: 16 });
    cipher.setAAD(aad(row.account));
    cipher.setAuthTag(row.tag);
    return Buffer.concat([cipher.update(row.ciphertext), cipher.final()]).toString("utf8");
  } catch {
    throw new Error(LOCKED);
  }
}

export function storedSecrets(db: Db, os: SecretStore, dataDir: string, keyFile: string | undefined, platform = process.platform) {
  const file = platform === "linux" ? keyFile : undefined;
  const row = db.prepare("SELECT * FROM encrypted_secrets WHERE account = ?");
  const all = db.prepare("SELECT * FROM encrypted_secrets");
  const any = db.prepare("SELECT 1 FROM encrypted_secrets LIMIT 1");
  const save = db.prepare("INSERT OR REPLACE INTO encrypted_secrets (account, nonce, ciphertext, tag) VALUES (?, ?, ?, ?)");
  const remove = db.prepare("DELETE FROM encrypted_secrets WHERE account = ?");
  const scriptSet = db.prepare("SELECT 1 FROM script_secrets WHERE dashboard_id = ? AND name = ?");
  const addScript = db.prepare("INSERT OR IGNORE INTO script_secrets (dashboard_id, name) VALUES (?, ?)");
  const dropScript = db.prepare("DELETE FROM script_secrets WHERE dashboard_id = ? AND name = ?");
  const slots = db.prepare("SELECT secrets FROM connections WHERE id = ?");
  const update = db.prepare("UPDATE connections SET secrets = ?, updated_at = ? WHERE id = ?");

  // These are the existing keyring account names. A connection slot can itself contain a dot.
  function marker(account: string) {
    const [first, ...rest] = account.split(".");
    if (first === "dashboard") {
      const [id, name] = rest;
      return {
        set: !!scriptSet.get(id, name),
        mark(on: boolean) { (on ? addScript : dropScript).run(id, name); },
      };
    }
    const slot = rest.join(".");
    const current = slots.get(first) as { secrets: string } | undefined;
    const names = new Set<string>(current ? JSON.parse(current.secrets) : []);
    return {
      set: names.has(slot),
      mark(on: boolean) {
        if (on) names.add(slot);
        else names.delete(slot);
        update.run(JSON.stringify([...names]), Date.now(), first);
      },
    };
  }

  // A changed key must not start a second set of unreadable rows. Check before every
  // write and again on reset, in case the owner restored the file while the page was open.
  function checkedKey(rows: Row[]) {
    const key = readKey(file, dataDir);
    for (const entry of rows) decrypt(entry, key);
    return key;
  }
  function problem(rows: Row[]) {
    try {
      checkedKey(rows);
      return null;
    } catch {
      return rows.length ? LOCKED : KEY_ERROR;
    }
  }
  const label = file === undefined ? os.label : "encrypted rows in the plugin’s database";
  const unavailable = () => file === undefined ? os.unavailable() : Promise.resolve(problem(all.all() as Row[]));
  const erase = db.transaction((account: string) => {
    remove.run(account);
    marker(account).mark(false);
  });
  const encrypt = db.transaction((account: string, value: string) => {
    const key = checkedKey(all.all() as Row[]);
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(aad(account));
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    save.run(account, nonce, ciphertext, cipher.getAuthTag());
    marker(account).mark(true);
  });
  return {
    label,
    unavailable,
    async status() {
      const unavailableNow = await unavailable();
      const locked = (file === undefined || unavailableNow !== null) && !!any.get();
      return { label, unavailable: unavailableNow, ...(file !== undefined && { encrypted: true }), ...(locked && { locked: true }) };
    },
    async get(account: string) {
      const entry = row.get(account) as Row | undefined;
      if (!entry) return os.get(account);
      if (file === undefined) throw new Error(LOCKED);
      return decrypt(entry, readKey(file, dataDir));
    },
    async set(account: string, value: string) {
      const bytes = Buffer.byteLength(value);
      if (!bytes || bytes > MAX_SECRET_BYTES) throw new Error(`A secret must be 1 to ${MAX_SECRET_BYTES} bytes.`);
      if (row.get(account) || (file !== undefined && !marker(account).set)) {
        if (file === undefined) throw new Error(LOCKED);
        encrypt(account, value);
      } else {
        await os.set(account, value);
        marker(account).mark(true);
      }
    },
    async delete(account: string) {
      if (row.get(account)) erase(account);
      else if (marker(account).set) {
        await os.delete(account);
        marker(account).mark(false);
      } else if (file === undefined && (await os.unavailable()) === null) {
        // Preserve the keyring cleanup for a write interrupted before its marker was saved.
        await os.delete(account);
      }
    },
    reset: db.transaction(() => {
      const rows = all.all() as Row[];
      if (!rows.length || problem(rows) === null) return null;
      const dashboards = new Map<string, Set<string>>();
      const connections = new Set<string>();
      for (const { account } of rows) {
        const [owner, id, name] = account.split(".");
        if (owner === "dashboard") {
          const names = dashboards.get(id) ?? new Set<string>();
          names.add(name);
          dashboards.set(id, names);
        } else connections.add(owner);
        erase(account);
      }
      return { dashboards, connections };
    }),
  };
}
