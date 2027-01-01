import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { createPlugin } from "../server";
import { memorySecrets, PROGRAM, startHost, TEST_PATH } from "../test/host";
import { storedSecrets } from "./stored-secrets";

const config = { kind: "api", url: "https://example.com", secretHeaders: ["X-Shop"] };
const token = "invented-connection-token";
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const dispose of cleanup.splice(0)) await dispose();
});

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "dashboards-test-"));
  const dataDir = join(dir, "bb");
  mkdirSync(dataDir);
  const file = join(dir, "key");
  const key = randomBytes(32);
  writeFileSync(file, key);
  vi.stubEnv("BB_DASHBOARDS_KEY_FILE", file);
  const os = memorySecrets();
  const h = await startHost(async () => createPlugin({ secrets: os, platform: "linux", toolPath: async () => TEST_PATH }), {}, { dataDir, folder: dir });
  cleanup.push(async () => {
    await h.harness.lifecycle.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  const db = h.db();
  const open = (path: string | undefined, platform: NodeJS.Platform = "linux") => storedSecrets(db, os, dataDir, path, platform);
  const rows = () => db.prepare("SELECT * FROM encrypted_secrets").all() as { account: string; nonce: Buffer; ciphertext: Buffer }[];
  const { id } = await h.rpc("connection_add", { name: "shop", config });
  const write = (value: string | null) => h.rpc("connection_secret", { id, slot: "token", value });
  return { ...h, dir, db, rows, file, key, dataDir, os, open, id, write };
}

test("fresh nonces, authenticated names, and no plaintext or key in the saved rows", async () => {
  const h = await setup();
  const store = h.open(h.file);
  expect(await h.write(token)).toEqual({ ok: true });
  const [first] = h.rows();
  expect(await h.write(token)).toEqual({ ok: true });
  expect(h.rows()).toHaveLength(1);
  const [next] = h.rows();
  expect(next.nonce).toHaveLength(12);
  expect(next.nonce).not.toEqual(first.nonce);
  expect(next.ciphertext).not.toEqual(first.ciphertext);
  expect(next.ciphertext.includes(Buffer.from(token))).toBe(false);
  expect(await store.get(next.account)).toBe(token);
  expect(h.os.entries.size).toBe(0);
  expect(JSON.stringify(await h.rpc("connections_list"))).not.toContain(token);
  const swapped = `${h.id}.header.X-Shop`;
  h.db.prepare("UPDATE encrypted_secrets SET account = ?").run(swapped);
  await expect(store.get(swapped)).rejects.toThrow(/unlock/);
  expect((await h.rpc("connections_list")).store.locked).toBe(true);
});

test("no automatic fallback or key creation, including a key reached through a link inside bb data", async () => {
  const h = await setup();
  const inside = join(h.dataDir, "key");
  writeFileSync(inside, h.key);
  unlinkSync(h.file);
  expect((await h.write(token)).ok).toBe(false);
  expect(existsSync(h.file)).toBe(false);
  if (process.platform !== "win32") symlinkSync(inside, h.file);
  for (const path of [inside, h.file, "relative", ""]) {
    expect(await h.open(path).unavailable()).toMatch(/32-byte/);
  }
  if (process.platform !== "win32") unlinkSync(h.file);
  writeFileSync(h.file, "short");
  expect((await h.write(token)).ok).toBe(false);
  expect(readFileSync(h.file, "utf8")).toBe("short");
  expect(h.rows()).toHaveLength(0);
  expect(h.os.entries.size).toBe(0);
});

test("each secret stays in its original store across opt-in, opt-out and restart", async () => {
  const h = await setup();
  const os = h.open(undefined);
  const linux = h.open(h.file);
  const original = `${h.id}.token`;
  const second = `${h.id}.header.X-Shop`;
  await os.set(original, token);
  await linux.set(original, "updated");
  expect(h.os.entries.get(original)).toBe("updated");
  await linux.set(second, "encrypted");
  expect(await h.open(h.file).get(second)).toBe("encrypted");
  for (const off of [os, h.open(h.file, "darwin"), h.open(h.file, "win32")]) {
    expect(await off.status()).toMatchObject({ label: h.os.label, locked: true });
    await expect(off.get(second)).rejects.toThrow(/unlock/);
    await expect(off.set(second, token)).rejects.toThrow(/unlock/);
    expect(await off.get(original)).toBe("updated");
  }
  await os.delete(second);
  expect(h.rows()).toEqual([]);
  await linux.delete(original);
  expect(h.os.entries.size).toBe(0);
});

test("an aborted marker update rolls back both the encrypted write and the delete", async () => {
  const h = await setup();
  const block = () => h.db.exec("CREATE TRIGGER fail_mark BEFORE UPDATE OF secrets ON connections BEGIN SELECT RAISE(ABORT, 'blocked'); END");
  block();
  expect((await h.write(token)).ok).toBe(false);
  expect(h.rows()).toEqual([]);
  h.db.exec("DROP TRIGGER fail_mark");
  await h.write(token);
  block();
  expect((await h.write(null)).ok).toBe(false);
  expect(h.rows()).toHaveLength(1);
  expect((await h.rpc("connections_list")).connections[0].secrets[0].set).toBe(true);
});

test("a wrong key blocks writes, a restored key prevents a stale reset, removal needs no key", async () => {
  const h = await setup();
  await h.write(token);
  writeFileSync(h.file, randomBytes(32));
  expect((await h.write("replacement")).ok).toBe(false);
  expect((await h.rpc("connections_list")).store.locked).toBe(true);
  writeFileSync(h.file, h.key);
  expect((await h.rpc("encrypted_secrets_reset", { confirm: true })).ok).toBe(false);
  expect(await h.open(h.file).get(`${h.id}.token`)).toBe(token);
  unlinkSync(h.file);
  expect(await h.rpc("connection_remove", { id: h.id })).toEqual({ ok: true });
  expect(h.rows()).toEqual([]);
  expect(existsSync(h.file)).toBe(false);
});

test("reset clears only encrypted connection and script values and their markers", async () => {
  const h = await setup();
  const old = `${h.id}.header.X-Shop`;
  await h.open(undefined).set(old, "in-keyring");
  await h.write(token);
  const sources = [{ name: "jobs", kind: "script", runner: "sh", code: "echo '{}'", why: "Test", secrets: ["REGION", "TOKEN"] }];
  const { id } = await h.save({ title: "Jobs", program: PROGRAM, sources });
  await h.open(undefined).set(`dashboard.${id}.REGION`, "original");
  expect(await h.rpc("script_secret", { id, name: "TOKEN", value: token })).toEqual({ ok: true });
  expect(h.rows()).toHaveLength(2);
  unlinkSync(h.file);
  await expect(h.rpc("encrypted_secrets_reset", { confirm: false })).rejects.toThrow();
  expect(await h.rpc("encrypted_secrets_reset", { confirm: true })).toEqual({ ok: true });
  expect(h.rows()).toEqual([]);
  expect(h.os.entries.size).toBe(2);
  expect((await h.rpc("connections_list")).connections[0].secrets).toMatchObject([{ set: false }, { set: true }]);
  expect((await h.rpc("scripts", { id })).sources[0].secrets).toEqual([{ name: "REGION", set: true }, { name: "TOKEN", set: false }]);
});

test("editing a connection and trashing a dashboard remove encrypted values without a key", async () => {
  const h = await setup();
  const sources = [{ name: "jobs", kind: "script", runner: "sh", code: "echo '{}'", why: "Test", secrets: ["TOKEN"] }];
  const { id } = await h.save({ title: "Jobs", program: PROGRAM, sources });
  await h.rpc("script_secret", { id, name: "TOKEN", value: token });
  await h.rpc("connection_secret", { id: h.id, slot: "header.X-Shop", value: token });
  expect(h.rows()).toHaveLength(2);
  unlinkSync(h.file);
  expect((await h.rpc("connection_edit", { id: h.id, config: { ...config, secretHeaders: [] } })).ok).toBe(true);
  expect(h.rows()).toHaveLength(1);
  expect(await h.rpc("delete", { id })).toEqual({ deleted: true });
  expect(h.rows()).toEqual([]);
  expect(existsSync(h.file)).toBe(false);
});

const jobs = { name: "jobs", kind: "script", runner: "sh", code: "echo '{}'", why: "Test", secrets: ["TOKEN"] };

test("missing keyring values are reported correctly after opting in", async () => {
  const h = await setup();
  const { id } = await h.save({ title: "Jobs", program: PROGRAM, sources: [jobs] });
  const os = h.open(undefined);
  await os.set(`${h.id}.token`, token);
  await os.set(`dashboard.${id}.TOKEN`, token);
  h.os.entries.clear();
  const api = await h.call("dashboard_sources", { connection: "shop", path: "/report" });
  expect(api.text).toContain("no longer in its secret store");
  const { sources } = await h.rpc("scripts", { id });
  await h.rpc("script_approve", { id, source: jobs.name, hash: sources[0].hash });
  expect((await h.run({ id, version: 1, source: jobs.name, args: {} })).error).toContain("no longer in its secret store");
});

test.skipIf(process.platform === "win32")("reset stops only scripts using the cleared values and explains why", async () => {
  const h = await setup();
  const sources = [
    { ...jobs, code: `[ "$TOKEN" = "${token}" ] || exit 1; touch started; sleep 10` },
    { ...jobs, name: "other", secrets: [], code: "touch other; while [ ! -f done ]; do sleep 0.05; done; echo 42" },
    { ...jobs, name: "completed", code: "echo 1" },
  ];
  const { id } = await h.save({ title: "Jobs", program: PROGRAM, sources });
  await h.rpc("script_secret", { id, name: "TOKEN", value: token });
  for (const s of (await h.rpc("scripts", { id })).sources) {
    expect(await h.rpc("script_approve", { id, source: s.name, hash: s.hash })).toEqual({ ok: true });
  }
  const input = (source: string) => ({ id, version: 1, source, args: {} });
  expect(await h.run(input("completed"))).toMatchObject({ ok: true, data: 1 });
  expect(await h.rpc("source_last", input("completed"))).toMatchObject({ data: 1 });
  const running = h.run(input("jobs"));
  const other = h.run(input("other"));
  await vi.waitFor(() => {
    expect(existsSync(join(h.dir, "started"))).toBe(true);
    expect(existsSync(join(h.dir, "other"))).toBe(true);
  });
  unlinkSync(h.file);
  expect(await h.rpc("encrypted_secrets_reset", { confirm: true })).toEqual({ ok: true });
  writeFileSync(join(h.dir, "done"), "");
  expect(await running).toMatchObject({ ok: false, error: expect.stringContaining("reset") });
  expect(await other).toMatchObject({ ok: true, data: 42 });
  expect(await h.rpc("source_last", input("completed"))).toBeNull();
  expect((await h.run(input("completed"))).error).toContain("not set");
});

test("a partial edit keeps settings and marks only the secrets that remain", async () => {
  const h = await setup();
  const headers = ["X-Shop", "X-Other"];
  await h.rpc("connection_edit", { id: h.id, config: { ...config, secretHeaders: headers } });
  await h.rpc("connection_secret", { id: h.id, slot: "header.X-Shop", value: token });
  await h.open(undefined).set(`${h.id}.header.X-Other`, "original");
  vi.spyOn(h.os, "delete").mockRejectedValueOnce(new Error("Keyring offline."));
  const edit = await h.rpc("connection_edit", { id: h.id, config: { ...config, secretHeaders: [] } });
  expect(edit).toMatchObject({ ok: false, error: expect.stringContaining("Some secrets may already have been removed") });
  expect(h.rows()).toEqual([]);
  expect((await h.rpc("connections_list")).connections[0].secrets).toMatchObject([{ set: false }, { set: false }, { set: true }]);
});

test("a save during keyring cleanup cannot strand an encrypted row after permanent deletion", async () => {
  const h = await setup();
  const { id } = await h.save({ title: "Jobs", program: PROGRAM, sources: [{ ...jobs, secrets: ["REGION", "TOKEN"] }] });
  await h.open(undefined).set(`dashboard.${id}.REGION`, "original");
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const remove = vi.spyOn(h.os, "delete").mockImplementationOnce(async (account) => {
    await wait;
    h.os.entries.delete(account);
  });
  const deleting = h.rpc("delete", { id });
  await vi.waitFor(() => expect(remove).toHaveBeenCalled());
  const saving = h.rpc("script_secret", { id, name: "TOKEN", value: token });
  await new Promise((resolve) => setImmediate(resolve));
  release();
  const [result, saved] = await Promise.allSettled([deleting, saving]);
  if (result.status === "rejected") {
    expect(String(result.reason)).toMatch(/try again/i);
    expect(saved).toMatchObject({ status: "fulfilled", value: { ok: true } });
    expect(await h.rpc("delete", { id })).toEqual({ deleted: true });
  } else {
    expect(result.value).toEqual({ deleted: true });
    expect(saved).toMatchObject({ status: "fulfilled", value: { ok: false } });
  }
  expect(await h.rpc("delete_forever", { id })).toEqual({ ok: true });
  expect(h.rows()).toEqual([]);
  expect(h.os.entries.size).toBe(0);
});

test("reset discards both cached and saved API answers from the old headers", async () => {
  const h = await setup();
  const request = vi.fn(async () => Response.json({ count: 3 }));
  vi.stubGlobal("fetch", request);
  try {
    await h.rpc("connection_secret", { id: h.id, slot: "header.X-Shop", value: token });
    const sources = [{ name: "orders", kind: "api", connection: "shop", path: "/orders" }];
    const { id } = await h.save({ title: "Orders", program: PROGRAM, sources });
    const input = { id, version: 1, source: "orders", args: {} };
    expect(await h.run(input)).toMatchObject({ ok: true, data: { count: 3 } });
    expect(request).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ headers: expect.objectContaining({ "X-Shop": token }) }));
    expect(await h.rpc("source_last", input)).toMatchObject({ data: { count: 3 } });
    unlinkSync(h.file);
    expect(await h.rpc("encrypted_secrets_reset", { confirm: true })).toEqual({ ok: true });
    expect(await h.rpc("source_last", input)).toBeNull();
    expect((await h.run(input)).error).toContain("not set");
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
