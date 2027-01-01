// Live data through bb's fake plugin host: each source kind with its refusals, source_run's checks,
// cache floor and rate limit, dashboard_save's sources and data, dashboard_sources, and the CSV parser.
// Folders, files, commits and pull requests are invented; git and pull requests are stubbed answers
// from bb's built-in plugins, shaped like theirs.
import { afterEach, describe, expect, test, vi } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { deferred, FOLDER, STORAGE, startHost, type FakeFiles } from "../test/host";
import { RATE_LIMIT } from "./run";
import { MAX_AGENT_BYTES, MAX_FILE_BYTES, MIN_REFRESH_SECONDS, SOURCES_HELP, inside, parseCsv } from "./sources";
import { MAX_OUTPUT_CHARS, resultText } from "./tools";

const load = async () => (await import("../server")).default;
type Host = Awaited<ReturnType<typeof startHost>>;

afterEach(() => vi.useRealTimers());

/** A program reading each named source with a plain Query. */
const reading = (...names: string[]) =>
  `root = Dashboard([main])\n${names.map((n) => `${n} = Query("${n}", {}, {rows: []})`).join("\n")}\nmain = Section("Live", [Kpis([${names.map((n) => `Kpi("${n}", @Count(${n}.rows), "number")`).join(", ")}])])`;

async function withSources(files: FakeFiles, sources: unknown[], names = sources.map((s) => (s as { name: string }).name)) {
  const host = await startHost(load, files);
  const saved = await host.save({ title: "Corner shop", program: reading(...names), sources });
  expect(saved.error, saved.text).toBe(false);
  return { ...host, id: saved.id! };
}

const ORDERS_JSON = JSON.stringify({ rows: [{ id: "A-1001", customer: "Corner Bakery", total: 42.5 }] });

// bb--git and bb--github-pr-status answers, invented.
const COMMITS = [
  { sha: "1a2b3c4d5e", shortSha: "1a2b3c4", subject: "Add tax table", authorName: "Mina", authoredAt: 1_767_225_600_000 },
  { sha: "9f8e7d6c5b", shortSha: "9f8e7d6", subject: "Round tax per line", authorName: "Theo", authoredAt: 1_767_312_000_000 },
];
const workspace = (branch: string | null, base: string | null) => ({
  checkout: { kind: "branch", branchName: branch, headSha: "9f8e7d6c5b" },
  branch: { currentBranch: branch, defaultBranch: "main" },
  workingTree: { insertions: 3, deletions: 1, lineStatsComplete: true, fileCount: 1, files: [], hasUncommittedChanges: true, state: "dirty_uncommitted" },
  mergeBase: base === null ? null : { mergeBaseBranch: base, baseRef: null, aheadCount: 2, behindCount: 1, squashMergeCheckComplete: true, hasCommittedUnmergedChanges: true, commits: COMMITS, insertions: 30, deletions: 7, lineStatsComplete: true, fileCount: 2, files: [] },
  allChanges: { insertions: 33, deletions: 8, lineStatsComplete: true, fileCount: 3 },
});
const FILES = [
  { path: "src/tax.ts", previousPath: null, changeKind: "modified", additions: 24, deletions: 6, binary: false, origin: "tracked", loadMode: "auto", revision: "r1" },
  { path: "src/rates.json", previousPath: null, changeKind: "added", additions: 9, deletions: 0, binary: false, origin: "untracked", loadMode: "auto", revision: "r2" },
];
const PULL_REQUEST = {
  number: 128,
  title: "Round tax per line",
  url: "https://git.example.com/shop/pull/128",
  state: "open",
  baseRefName: "main",
  headRefName: "feature/checkout-tax",
  updatedAt: "2026-01-01T09:30:00Z",
  autoMerge: false,
  inMergeQueue: null,
  checks: { state: "failing", totalCount: 5, passedCount: 4, failedCount: 1, pendingCount: 0 },
  review: { state: "approved", reviewRequestCount: 0 },
  mergeability: { state: "mergeable", mergeStateStatus: "CLEAN", mergeable: "MERGEABLE" },
  attention: "checks_failed",
};

type Rpc = { pluginId: string; method: string; input: unknown; outputSchema: { parse(v: unknown): unknown } };
/** Answers bb's built-in plugins' read methods; anything else throws (and fails the test). */
function plugins(host: Host, answers: Record<string, (input: never) => unknown>) {
  host.harness.sdk.stub("plugins.callRpc", (async ({ pluginId, method, input, outputSchema }: Rpc) => {
    const answer = answers[`${pluginId}.${method}`];
    if (answer === undefined) throw new Error(`unexpected call ${pluginId}.${method}`);
    return outputSchema.parse(await answer(input as never));
  }) as never);
}
const gitAnswers = (branch: string | null = "feature/checkout-tax", base: string | null = "main") => ({
  "bb--git.status": () => ({ "env-1": { outcome: "available", workspace: workspace(branch, base) } }),
  "bb--git.files": () => ({ outcome: "available", files: FILES, truncated: false, shortstat: "", mergeBaseRef: null, initialPatches: [] }),
  "bb--github-pr-status.pullRequests": () => ({ "env-1": { outcome: "available", pullRequest: PULL_REQUEST } }),
});
const noEnvironment = (host: Host) =>
  host.harness.sdk.stub("threads.get", (async () => ({ ...makeThreadResponse({ id: "thread-1", environmentId: null }), environment: null })) as never);

describe("file source", () => {
  test("a JSON file in the thread's environment folder, read with that folder as bb's root", async () => {
    const host = await withSources({ [`${FOLDER}/data/orders.json`]: ORDERS_JSON }, [{ name: "orders", kind: "file", path: "data/orders.json" }]);
    expect(await host.run({ id: host.id, version: 1, source: "orders", args: {} })).toEqual({ ok: true, data: JSON.parse(ORDERS_JSON), fetchedAt: expect.any(Number) });
    expect(host.harness.sdk.callsTo("files.read")).toEqual([[{ path: `${FOLDER}/data/orders.json`, rootPath: FOLDER, hostId: "host-1" }]]);
  });

  test("a CSV file in the thread's storage folder becomes {rows}", async () => {
    const csv = 'id,customer,total\nA-1001,"Corner Bakery, Main St",42.5\nA-1002,Blue Kettle Cafe,007\n';
    const host = await withSources({ [`${STORAGE}/exports/orders.csv`]: csv }, [{ name: "orders", kind: "file", path: "exports/orders.csv", root: "storage" }]);
    const answer = await host.run({ id: host.id, version: 1, source: "orders", args: {} });
    expect(answer.data).toEqual({ rows: [{ id: "A-1001", customer: "Corner Bakery, Main St", total: 42.5 }, { id: "A-1002", customer: "Blue Kettle Cafe", total: "007" }] });
    expect(host.harness.sdk.callsTo("files.read")[0]).toEqual([{ path: `${STORAGE}/exports/orders.csv`, rootPath: STORAGE, hostId: "host-1" }]);
  });

  test.each([
    ["a .. part", "../secrets.json", "no .. parts"],
    ["a .. part in the middle", "data/../../x.json", "no .. parts"],
    ["an absolute path", "/etc/hosts.json", "relative to the folder"],
    ["a Windows absolute path", "C:\\data\\x.json", "relative to the folder"],
    ["another file type", "data/orders.txt", "a .json or .csv file"],
  ])("a path with %s is refused at save", async (_, path, message) => {
    const host = await startHost(load);
    const { text, error } = await host.call("dashboard_save", { title: "x", program: reading("orders"), sources: [{ name: "orders", kind: "file", path }] });
    expect(error).toBe(true);
    expect(text).toMatch(new RegExp(`- sources\\.0\\.path: .*${message}`));
    expect(text).toContain('The shapes are in dashboard_get with topic "live-data".');
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM dashboards").get()).toEqual({ n: 0 });
  });

  test("the name check behind the save check: inside the folder or not", () => {
    expect(inside(FOLDER, `${FOLDER}/data/orders.json`)).toBe(true);
    expect(inside(FOLDER, `${FOLDER}/../corner-shop-2/x.json`)).toBe(false);
    expect(inside(FOLDER, "/etc/hosts")).toBe(false);
    expect(inside(FOLDER, `${FOLDER}/..data/x.json`)).toBe(true); // a name starting with two dots is still inside
  });

  test("a link out of the folder is refused (bb resolves links when given the root)", async () => {
    const host = await withSources({ [`${FOLDER}/data/orders.json`]: { escape: true } }, [{ name: "orders", kind: "file", path: "data/orders.json" }]);
    const answer = await host.run({ id: host.id, version: 1, source: "orders", args: {} });
    expect(answer).toEqual({ ok: false, error: "data/orders.json (in the thread's environment folder) leads outside its folder through a link; only files inside it can be read." });
  });

  test.each([
    ["too large", { size: MAX_FILE_BYTES + 1 }, "is 1025 KB, over the 1 MB limit"],
    ["not JSON", "{rows: [", "is not valid JSON"],
    ["missing", undefined, "data/orders.json (in the thread's environment folder) was not found."],
  ])("a file that is %s is a clear error value", async (_, file, message) => {
    const host = await withSources(file === undefined ? {} : { [`${FOLDER}/data/orders.json`]: file }, [{ name: "orders", kind: "file", path: "data/orders.json" }]);
    const answer = await host.run({ id: host.id, version: 1, source: "orders", args: {} });
    expect(answer.ok).toBe(false);
    expect(answer.error).toContain(message);
  });

  test("a CSV with an unclosed quote is not valid CSV", async () => {
    const host = await withSources({ [`${FOLDER}/orders.csv`]: 'id,note\n1,"open' }, [{ name: "orders", kind: "file", path: "orders.csv" }]);
    expect((await host.run({ id: host.id, version: 1, source: "orders", args: {} })).error).toContain("is not valid CSV: a quoted field is not closed");
  });

  test("no environment folder, or the thread gone", async () => {
    const host = await withSources({}, [{ name: "orders", kind: "file", path: "data/orders.json" }]);
    noEnvironment(host);
    expect((await host.run({ id: host.id, version: 1, source: "orders", args: {} })).error).toBe("The thread this dashboard was made in has no environment folder.");
    host.harness.sdk.stub("threads.get", (async () => Promise.reject(new Error("no such thread"))) as never);
    expect((await host.run({ id: host.id, version: 1, source: "orders", args: {} })).error).toBe("The thread this dashboard was made in no longer exists.");
  });
});

describe("git and pull request sources", () => {
  const sources = [
    { name: "commits", kind: "git_commits" },
    { name: "changes", kind: "git_changes" },
    { name: "pr", kind: "pull_request" },
  ];

  test("git_commits: the branch's commits since its base, newest first, bounded by limit", async () => {
    const host = await withSources({}, sources);
    plugins(host, gitAnswers());
    expect((await host.run({ id: host.id, version: 1, source: "commits", args: { limit: 1 } })).data).toEqual({
      branch: "feature/checkout-tax",
      base: "main",
      ahead: 2,
      behind: 1,
      commits: [{ sha: "9f8e7d6c5b", shortSha: "9f8e7d6", subject: "Round tax per line", author: "Theo", authoredAt: 1_767_312_000_000 }],
      total: 2,
    });
    expect(host.harness.sdk.callsTo("plugins.callRpc").map(([c]) => [(c as Rpc).pluginId, (c as Rpc).method, (c as Rpc).input])).toEqual([["bb--git", "status", { keys: ["env-1"] }]]);
  });

  test("git_changes: the branch's files since its base by default, uncommitted when asked or on the base branch", async () => {
    const host = await withSources({}, sources);
    plugins(host, gitAnswers());
    const branch = await host.run({ id: host.id, version: 1, source: "changes", args: {} });
    expect(branch.data).toEqual({
      scope: "branch",
      branch: "feature/checkout-tax",
      base: "main",
      files: [
        { path: "src/tax.ts", previousPath: null, kind: "modified", additions: 24, deletions: 6, binary: false },
        { path: "src/rates.json", previousPath: null, kind: "added", additions: 9, deletions: 0, binary: false },
      ],
      totals: { files: 2, additions: 33, deletions: 6 },
      truncated: false,
    });
    await host.run({ id: host.id, version: 1, source: "changes", args: { scope: "uncommitted" } });
    const targets = host.harness.sdk.callsTo("plugins.callRpc").flatMap(([c]) => ((c as Rpc).method === "files" ? [((c as Rpc).input as { target: unknown }).target] : []));
    expect(targets).toEqual([{ type: "all", mergeBaseBranch: "main" }, { type: "uncommitted" }]);

    const onMain = await withSources({}, sources);
    plugins(onMain, gitAnswers("main", "main"));
    expect(((await onMain.run({ id: onMain.id, version: 1, source: "changes", args: {} })).data as { scope: string }).scope).toBe("uncommitted");
  });

  test("bb: its threads with what waits for the user, and its usage limits without the account's address; needs no thread of its own", async () => {
    const both = [{ name: "threads", kind: "bb", read: "threads" }, { name: "usage", kind: "bb", read: "usage" }];
    const host = await withSources({}, both);
    noEnvironment(host);
    const thread = (t: object) => ({ ...makeThreadResponse({ id: "t" }), environmentBranchName: null, hasPendingInteraction: false, ...t });
    const { sdk } = host.harness;
    sdk.stub("threads.list", (async () => [
      thread({ projectId: "p1", title: "Fix the till", status: "idle", hasPendingInteraction: true, latestAttentionAt: 5, lastReadAt: 1 }),
      thread({ projectId: "p2", title: null, titleFallback: "count stock", status: "active", latestAttentionAt: 1, lastReadAt: 1 }),
      thread({ projectId: "p1", title: "Old", status: "error", latestAttentionAt: 1, lastReadAt: null }),
    ]) as never);
    sdk.stub("projects.list", (async () => [{ id: "p1", name: "Corner shop" }]) as never);
    const ask = (source: string) => host.run({ id: host.id, version: 1, source, args: {} });
    const threads = (await ask("threads")).data as { rows: unknown[] };
    expect(threads).toMatchObject({ total: 3, waiting: 1, working: 1, failed: 1, idle: 0, unread: 2 });
    expect(threads.rows.slice(0, 2)).toMatchObject([{ title: "Fix the till", project: "Corner shop", state: "waiting", unread: true }, { title: "count stock", project: null, state: "working", unread: false }]);

    sdk.stub("system.usageLimits", (async () => ({
      codex: { status: "ok", accountEmail: "someone@shop.example", planLabel: "Pro", windows: [{ label: "Weekly", usedPercent: 40, resetsAt: "2026-01-05T00:00:00Z" }] },
      other: { status: "unauthenticated" },
    })) as never);
    const usage = await ask("usage");
    expect(usage.data).toEqual({ rows: [{ provider: "codex", limit: "Weekly", usedPercent: 40, resetsAt: "2026-01-05T00:00:00Z" }], notRead: [{ provider: "other", why: "unauthenticated" }] });
    expect((await host.call("dashboard_sources", { kind: "bb", path: "threads" })).text).toContain("Fix the till");
    expect((await host.call("dashboard_sources", { kind: "bb" })).error).toBe(true);
    sdk.stub("threads.list", (async () => Promise.reject(new Error("bb is starting"))) as never);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + MIN_REFRESH_SECONDS * 1000);
    expect(await ask("threads")).toEqual({ ok: false, error: 'Could not read "threads": bb is starting' });
  });

  test("pull_request: checks, review and mergeability; a clear value when there is none; an error when bb cannot tell", async () => {
    const host = await withSources({}, sources);
    plugins(host, gitAnswers());
    expect((await host.run({ id: host.id, version: 1, source: "pr", args: {} })).data).toEqual({
      exists: true,
      number: 128,
      title: "Round tax per line",
      url: "https://git.example.com/shop/pull/128",
      state: "open",
      base: "main",
      head: "feature/checkout-tax",
      updatedAt: "2026-01-01T09:30:00Z",
      checks: { state: "failing", passed: 4, failed: 1, pending: 0, total: 5 },
      review: { state: "approved", requests: 0 },
      mergeability: "mergeable",
      attention: "checks_failed",
    });
    plugins(host, { "bb--github-pr-status.pullRequests": () => ({ "env-1": { outcome: "absent" } }) });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + MIN_REFRESH_SECONDS * 1000); // past the cache floor
    expect(await host.run({ id: host.id, version: 1, source: "pr", args: {} })).toEqual({ ok: true, data: { exists: false, message: "No pull request for this branch." }, fetchedAt: expect.any(Number) });
    plugins(host, { "bb--github-pr-status.pullRequests": () => ({ "env-1": { outcome: "unavailable", message: "GitHub CLI is not signed in" } }) });
    vi.setSystemTime(Date.now() + MIN_REFRESH_SECONDS * 1000);
    expect(await host.run({ id: host.id, version: 1, source: "pr", args: {} })).toEqual({ ok: false, error: "GitHub CLI is not signed in" });
  });

  test("not a git checkout, and no environment", async () => {
    const host = await withSources({}, sources);
    plugins(host, { "bb--git.status": () => ({ "env-1": { outcome: "not_applicable", reason: "non_git_environment", message: "Not a git repository" } }) });
    expect((await host.run({ id: host.id, version: 1, source: "commits", args: {} })).error).toBe("The thread's environment is not a git checkout.");
    expect((await host.run({ id: host.id, version: 1, source: "changes", args: {} })).error).toBe("The thread's environment is not a git checkout.");
    noEnvironment(host);
    for (const source of ["commits", "pr"]) expect((await host.run({ id: host.id, version: 1, source, args: {} })).error).toBe("The thread this dashboard was made in has no environment.");
  });
});

describe("agent source", () => {
  test("answers with what the agent stored and when; a clear error before anything is stored", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
    const host = await withSources({}, [{ name: "incidents", kind: "agent", description: "Open incidents from the help desk tool" }]);
    expect(await host.run({ id: host.id, version: 1, source: "incidents", args: {} })).toEqual({ ok: false, error: expect.stringContaining('No data stored yet for "incidents"') });
    const stored = await host.save({ id: host.id, data: { incidents: { rows: [{ id: "INC-31", severity: "high" }] } } });
    expect(stored.text).toBe(`Stored data for incidents in dashboard ${host.id}; still version 1, no new version. Open panels show it now; no card is needed.`);
    expect(await host.run({ id: host.id, version: 1, source: "incidents", args: {} })).toEqual({ ok: true, data: { rows: [{ id: "INC-31", severity: "high" }] }, fetchedAt: Date.parse("2026-01-01T09:00:00Z") });
  });

  test("each version shows the data stored while it was the latest; a restore and the latest show the newest; removing it for good removes it all", async () => {
    const host = await withSources({}, [{ name: "incidents", kind: "agent" }]);
    const rows = async (version: number) => ((await host.run({ id: host.id, version, source: "incidents", args: {} })) as { data: { rows: string[] } }).data.rows;
    await host.save({ id: host.id, data: { incidents: { rows: ["v1 data"] } } });
    await host.save({ id: host.id, patch: `main = Section("Live", [])\nincidents = null` }); // version 2: no data stored while it is the latest
    await host.save({ id: host.id, program: reading("incidents") }); // version 3
    await host.save({ id: host.id, data: { incidents: { rows: ["v3 data"] } } });
    await host.save({ id: host.id, data: { incidents: { rows: ["v3 newer"] } } });
    expect(await rows(1)).toEqual(["v1 data"]);
    expect(await rows(3)).toEqual(["v3 newer"]);
    expect(await host.rpc("restore", { id: host.id, version: 1 })).toEqual({ ok: true, version: 4 });
    expect(await rows(4)).toEqual(["v3 newer"]); // agent data is fetched, not part of the layout a restore brings back
    expect(await rows(1)).toEqual(["v1 data"]);
    await host.rpc("delete", { id: host.id });
    await host.rpc("delete_forever", { id: host.id });
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM agent_data_versions").get()).toEqual({ n: 0 });
  });

  test(`past the kept versions, only the data the oldest kept version reads is kept`, async () => {
    const host = await withSources({}, [{ name: "incidents", kind: "agent" }]);
    await host.save({ id: host.id, data: { incidents: { rows: ["one"] } } });
    await host.save({ id: host.id, title: "Corner shop 2" }); // version 2
    await host.save({ id: host.id, data: { incidents: { rows: ["two"] } } });
    for (let n = 3; n <= 105; n++) await host.save({ id: host.id, title: `Corner shop ${n}` }); // keeps 6 to 105
    expect(host.db().prepare("SELECT version FROM agent_data_versions").all()).toEqual([{ version: 2 }]);
    expect(((await host.run({ id: host.id, version: 6, source: "incidents", args: {} })) as { data: unknown }).data).toEqual({ rows: ["two"] });
  });
});

describe("file watching", () => {
  test.each(["late", "rejected", "renewed", "overlapping", "unwatch"])("cancellation during watch registration (%s)", async (outcome) => {
    const gate = deferred<{ ok: true }>();
    const started = deferred<void>();
    const calls: string[] = [];
    const next = deferred<{ ok: true }>();
    const host = await startHost(load, {}, { callHostRpc: ({ method }) => {
      calls.push(method);
      if (calls.length === 2 && outcome === "overlapping") return next.promise;
      if (calls.length > 1) return { ok: true };
      started.resolve();
      return gate.promise;
    } });
    const sources = [{ name: "orders", kind: "file", path: "orders.json" }, { name: "notes", kind: "file", path: "notes.csv", root: "storage" }];
    const { id } = await host.save({ title: "Shop", program: reading("orders", "notes"), sources });
    const watch = () => host.rpc("files_watch", { id, version: 1, view: "panel" });
    const registering = watch();
    await started.promise;
    if (outcome === "unwatch") await host.rpc("files_unwatch", { id, view: "panel" });
    else await host.rpc("delete", { id });
    const restored = outcome === "renewed" || outcome === "overlapping";
    let renewed;
    if (restored) {
      await host.rpc("undelete", { id });
      renewed = watch();
      if (outcome === "overlapping") await vi.waitFor(() => expect(calls).toHaveLength(2));
      else await renewed;
    }
    if (outcome === "rejected") gate.reject(new Error("timeout"));
    else gate.resolve({ ok: true });
    expect((await registering).ok).toBe(false);
    next.resolve({ ok: true });
    if (restored) expect((await renewed).watching).toBe(2);
    expect(calls).toEqual(restored ? ["watch", "watch", "watch"] : ["watch", "unwatch"]);
    await host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:panel:environment` });
    expect(host.harness.realtimeSignals.filter((s) => s.channel === "dashboard-data")).toHaveLength(restored ? 1 : 0);
  });

  test("trash cancels a trailing ping and restore respects the previous ping's floor", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const host = await startHost(load, {}, { callHostRpc: () => ({ ok: true }) });
    const { id } = await host.save({ title: "Shop", program: reading("orders"), sources: [{ name: "orders", kind: "file", path: "orders.json" }] });
    const watch = () => host.rpc("files_watch", { id, version: 1, view: "v" });
    const signal = () => host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:v:environment` });
    const count = () => host.harness.realtimeSignals.filter((s) => s.channel === "dashboard-data").length;
    await watch();
    await signal();
    await signal();
    await host.rpc("delete", { id });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(count()).toBe(1);
    await host.rpc("undelete", { id });
    await watch();
    await signal();
    await signal();
    await host.rpc("delete", { id });
    await host.rpc("undelete", { id });
    await watch();
    await signal();
    expect(count()).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(count()).toBe(3);
  });

  test("an open view's watch reaches the host entry; a change drops the cached answer and pings the views; unwatch stops it", async () => {
    const calls: { method: string; input: unknown; hostId: string }[] = [];
    const files = { [`${FOLDER}/data/orders.json`]: ORDERS_JSON, [`${STORAGE}/notes.csv`]: "id\n1\n" };
    const host = await startHost(load, files, { callHostRpc: (call) => (calls.push(call), { ok: true }) });
    const sources = [{ name: "orders", kind: "file", path: "data/orders.json" }, { name: "notes", kind: "file", path: "notes.csv", root: "storage" }, { name: "pr", kind: "pull_request" }];
    const { id } = await host.save({ title: "Corner shop", program: reading("orders", "notes"), sources });
    expect(await host.rpc("files_watch", { id, version: 1, view: "view-1" })).toEqual({ ok: true, watching: 2 });
    expect(calls.map(({ method, input, hostId }) => ({ method, input, hostId }))).toEqual([
      { method: "watch", input: { key: `${id}:view-1:environment`, root: FOLDER, files: [`${FOLDER}/data/orders.json`] }, hostId: "host-1" },
      { method: "watch", input: { key: `${id}:view-1:storage`, root: STORAGE, files: [`${STORAGE}/notes.csv`] }, hostId: "host-1" },
    ]);

    const rows = async () => ((await host.run({ id, version: 1, source: "orders", args: {} })) as { data: { rows: unknown[] } }).data.rows.length;
    expect(await rows()).toBe(1);
    host.files[`${FOLDER}/data/orders.json`] = JSON.stringify({ rows: [{ id: 1 }, { id: 2 }] });
    expect(await rows()).toBe(1); // within the cache floor
    await host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:view-1:environment` });
    expect(host.harness.realtimeSignals.at(-1)).toEqual({ channel: "dashboard-data", payload: { dashboardId: id, sources: ["orders"] } });
    expect(await rows()).toBe(2); // the change dropped the cached answer

    await host.rpc("files_unwatch", { id, view: "view-1" });
    expect(calls.slice(2).map((c) => [c.method, c.input])).toEqual([
      ["unwatch", { key: `${id}:view-1:environment` }],
      ["unwatch", { key: `${id}:view-1:storage` }],
    ]);
    const signals = host.harness.realtimeSignals.length;
    await host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:view-1:environment` });
    expect(host.harness.realtimeSignals).toHaveLength(signals); // a late signal for a stopped watch does nothing
  });

  test("a newer request for a view replaces one still under way, which then leaves the new watch alone", async () => {
    const gate = deferred<{ ok: true }>();
    const calls: string[] = [];
    const host = await startHost(load, {}, { callHostRpc: ({ method }) => (calls.push(method), calls.length === 1 ? gate.promise : { ok: true }) });
    const sources = [{ name: "orders", kind: "file", path: "orders.json" }, { name: "notes", kind: "file", path: "notes.csv", root: "storage" }];
    const { id } = await host.save({ title: "Shop", program: reading("orders", "notes"), sources });
    const watch = () => host.rpc("files_watch", { id, version: 1, view: "panel" });
    const stalled = watch();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(await watch()).toEqual({ ok: true, watching: 2 });
    gate.resolve({ ok: true });
    expect((await stalled).ok).toBe(false);
    expect(calls).toEqual(["watch", "watch", "watch"]); // the stalled one starts and stops nothing more
    await host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:panel:environment` });
    expect(host.harness.realtimeSignals.at(-1)).toMatchObject({ channel: "dashboard-data" });
  });

  test("one view leaving keeps the cached answer other views share; a view that missed changes drops it", async () => {
    const host = await startHost(load, { [`${FOLDER}/data/orders.json`]: ORDERS_JSON }, { callHostRpc: () => ({ ok: true }) });
    const { id } = await host.save({ title: "Corner shop", program: reading("orders"), sources: [{ name: "orders", kind: "file", path: "data/orders.json" }] });
    const rows = async () => ((await host.run({ id, version: 1, source: "orders", args: {} })) as { data: { rows: unknown[] } }).data.rows.length;
    expect(await rows()).toBe(1);
    host.files[`${FOLDER}/data/orders.json`] = JSON.stringify({ rows: [{ id: 1 }, { id: 2 }] });
    await host.rpc("files_watch", { id, version: 1, view: "other" });
    await host.rpc("files_unwatch", { id, view: "other" });
    expect(await rows()).toBe(1); // within the cache floor
    await host.rpc("files_watch", { id, version: 1, view: "other", again: true });
    expect(await rows()).toBe(2);
  });

  test("a file rewritten every second pings its views once per refresh floor, with a trailing ping for the last change, never near the rate limit", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
    const host = await startHost(load, { [`${FOLDER}/data/orders.json`]: ORDERS_JSON }, { callHostRpc: () => ({ ok: true }) });
    const { id } = await host.save({ title: "Corner shop", program: reading("orders"), sources: [{ name: "orders", kind: "file", path: "data/orders.json" }] });
    await host.rpc("files_watch", { id, version: 1, view: "view-1" });
    const pings = () => host.harness.realtimeSignals.filter((s) => s.channel === "dashboard-data").length;
    let runs = 0;
    for (let second = 0; second < 60; second++) {
      host.files[`${FOLDER}/data/orders.json`] = JSON.stringify({ rows: Array.from({ length: second + 1 }, (_, n) => ({ id: n })) });
      await host.harness.behavior.experimental_emitHostSignal("host-1", "changed", { key: `${id}:view-1:environment` });
      if (pings() > runs) {
        runs = pings();
        expect((await host.run({ id, version: 1, source: "orders", args: {} })).ok).toBe(true); // an open view reads it again
      }
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(pings()).toBeLessThanOrEqual(7); // one per 10 s, and never the 20 runs a minute that would refuse
    await vi.advanceTimersByTimeAsync(10_000);
    const last = (await host.run({ id, version: 1, source: "orders", args: {} })) as { data: { rows: unknown[] } };
    expect(last.data.rows).toHaveLength(60); // the trailing ping brought the last change
  });

  test("without file sources nothing is watched; a host that cannot watch is a value, not a crash", async () => {
    const host = await startHost(load, { [`${FOLDER}/data/orders.json`]: ORDERS_JSON }, { callHostRpc: () => Promise.reject(new Error("host-1 is not connected")) });
    const { id: plain } = await host.save({ title: "Plain", program: reading("pr"), sources: [{ name: "pr", kind: "pull_request" }] });
    expect(await host.rpc("files_watch", { id: plain, version: 1, view: "v" })).toEqual({ ok: true, watching: 0 });
    const { id } = await host.save({ title: "Files", program: reading("orders"), sources: [{ name: "orders", kind: "file", path: "data/orders.json" }] });
    expect(await host.rpc("files_watch", { id, version: 1, view: "v" })).toEqual({ ok: false, error: expect.stringContaining("The files could not be watched: ") });
    expect(await host.rpc("files_watch", { id, version: 9, view: "v" })).toEqual({ ok: false, error: "There is no version 9 of this dashboard." });
    await expect(host.rpc("files_watch", { id, version: 1, view: "../../x" })).rejects.toThrow();
  });
});

describe("history source", () => {
  const files = { [`${FOLDER}/data/orders.json`]: ORDERS_JSON };
  const program = `root = Dashboard([main])\ntrend = Query("trend", {}, {points: []})\nmain = Section("Trend", [Row([Card("Orders over time", [TimeSeries(trend.points.label, [Series("Orders", trend.points.value)])])])])`;
  const sources = [{ name: "orders", kind: "file", path: "data/orders.json" }, { name: "trend", kind: "history", of: "orders", value: "rows", every: 60, keep: 3 }];

  test("a late history read cannot record or return points after trash", async () => {
    const host = await startHost(load, files);
    const { id } = await host.save({ title: "Trend", program, sources });
    const started = deferred<void>();
    const gate = deferred<void>();
    host.harness.sdk.stub("files.read", (async () => {
      started.resolve();
      await gate.promise;
      return { content: ORDERS_JSON, contentEncoding: "utf8", path: "orders.json", sha256: "0", sizeBytes: ORDERS_JSON.length };
    }) as never);
    const trend = host.run({ id, version: 1, source: "trend", args: {} });
    await started.promise;
    await host.rpc("delete", { id });
    gate.resolve();
    expect((await trend).ok).toBe(false);
    expect(host.db().prepare("SELECT * FROM source_history").all()).toEqual([]);
  });

  test("records the number (a list's length) when its source answers, at most one point per every seconds, keeping the newest", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
    const host = await startHost(load, files);
    const { id } = await host.save({ title: "Trend", program, sources });
    const trend = async () => (await host.run({ id, version: 1, source: "trend", args: {} })) as { ok: true; data: { points: { at: number; label: string; value: number }[]; latest: number | null; error: string | null } };
    expect((await trend()).data).toEqual({ points: [{ at: Date.parse("2026-01-01T09:00:00Z"), label: expect.any(String), value: 1 }], latest: 1, error: null });
    vi.setSystemTime(Date.now() + 30_000); // a new answer, but within every: no point
    expect((await trend()).data.points).toHaveLength(1);
    for (let i = 2; i <= 5; i++) {
      host.files[`${FOLDER}/data/orders.json`] = JSON.stringify({ rows: Array.from({ length: i }, (_, n) => ({ id: n })) });
      vi.setSystemTime(Date.now() + 60_000);
      await trend();
    }
    const { data } = await trend();
    expect(data.points.map((p) => p.value)).toEqual([3, 4, 5]); // keep: 3
    expect(data.latest).toBe(5);
  });

  test("a failing source keeps the points and says why; a missing number adds none; another declaration is another series", async () => {
    const host = await startHost(load, files);
    const { id } = await host.save({ title: "Trend", program, sources });
    await host.run({ id, version: 1, source: "trend", args: {} });
    delete host.files[`${FOLDER}/data/orders.json`];
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 120_000);
    const failing = (await host.run({ id, version: 1, source: "trend", args: {} })) as { ok: true; data: { points: unknown[]; error: string } };
    expect(failing.data.points).toHaveLength(1);
    expect(failing.data.error).toContain("was not found");
    host.files[`${FOLDER}/data/orders.json`] = ORDERS_JSON;
    const { id: other } = await host.save({ id, sources: [sources[0], { ...sources[1], value: "missing" }] });
    vi.setSystemTime(Date.now() + 120_000);
    const none = (await host.run({ id: other!, version: 2, source: "trend", args: {} })) as { ok: true; data: { points: unknown[]; error: string } };
    expect(none.data).toEqual({ points: [], latest: null, error: '"orders" has no number at missing.' });
  });

  test("the save check: of names a declared source that is not a history source", async () => {
    const host = await startHost(load, files);
    const refused = async (list: unknown[], message: string) => expect((await host.save({ title: "Trend", program, sources: list })).text).toContain(message);
    await refused([{ name: "trend", kind: "history", of: "orders" }], 'Source trend: "orders" is not a declared source');
    await refused([sources[0], { name: "trend", kind: "history", of: "again" }, { name: "again", kind: "history", of: "orders" }], 'Source trend: "again" is a history source itself');
    await refused([sources[0], { ...sources[1], every: 5 }], "sources.1.every");
    expect((await host.call("dashboard_sources", { kind: "history" })).text).toContain("there is nothing to run on its own");
  });
});

describe("source_run", () => {
  const ORDERS = [{ name: "orders", kind: "file", path: "data/orders.json" }];

  test("refuses a name the version does not declare, a version that does not exist, and wrong args", async () => {
    const host = await withSources({ [`${FOLDER}/data/orders.json`]: ORDERS_JSON }, [...ORDERS, { name: "commits", kind: "git_commits" }]);
    expect(await host.run({ id: host.id, version: 1, source: "customers", args: {} })).toEqual({ ok: false, error: '"customers" is not a source of version 1 of this dashboard.' });
    expect(await host.run({ id: host.id, version: 2, source: "orders", args: {} })).toEqual({ ok: false, error: `There is no version 2 of dashboard ${host.id}.` });
    expect((await host.run({ id: host.id, version: 1, source: "commits", args: { limit: 1000 } })).error).toContain('Wrong arguments for "commits" (git_commits)');
    expect(host.harness.sdk.callsTo("files.read")).toEqual([]);
  });

  test("nothing the browser sends can change the path or the thread", async () => {
    const host = await withSources({ [`${FOLDER}/data/orders.json`]: ORDERS_JSON, "/etc/passwd": "root" }, ORDERS);
    const tries = [{ path: "/etc/passwd" }, { root: "storage" }, { threadId: "thread-2" }, { file: "../../etc/passwd" }];
    for (const args of tries) expect((await host.run({ id: host.id, version: 1, source: "orders", args })).error).toContain('Wrong arguments for "orders" (file)');
    await expect(host.run({ id: host.id, version: 1, source: "orders", args: {}, threadId: "thread-2" })).rejects.toThrow();
    await expect(host.run({ id: host.id, version: 1, source: "orders", args: {}, path: "/etc/passwd" })).rejects.toThrow();
    await host.run({ id: host.id, version: 1, source: "orders", args: {} });
    expect(host.harness.sdk.callsTo("files.read")).toEqual([[{ path: `${FOLDER}/data/orders.json`, rootPath: FOLDER, hostId: "host-1" }]]);
    expect(host.harness.sdk.callsTo("threads.get").every(([a]) => (a as { threadId: string }).threadId === "thread-1")).toBe(true);
  });

  test("an old version reads with its own declared sources", async () => {
    const host = await withSources({ [`${FOLDER}/a.json`]: '{"rows": [1]}', [`${FOLDER}/b.json`]: '{"rows": [1, 2]}' }, [{ name: "orders", kind: "file", path: "a.json" }]);
    const v2 = await host.save({ id: host.id, sources: [{ name: "orders", kind: "file", path: "b.json" }] });
    expect(v2.text).toContain("version 2");
    expect((await host.run({ id: host.id, version: 1, source: "orders", args: {} })).data).toEqual({ rows: [1] });
    expect((await host.run({ id: host.id, version: 2, source: "orders", args: {} })).data).toEqual({ rows: [1, 2] });
  });

  test(`asked again within ${MIN_REFRESH_SECONDS} s, it answers from its cache; failures are not cached`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
    const files: FakeFiles = { [`${FOLDER}/data/orders.json`]: ORDERS_JSON };
    const host = await withSources(files, ORDERS);
    const reads = () => host.harness.sdk.callsTo("files.read").length;
    const first = await host.run({ id: host.id, version: 1, source: "orders", args: {} });
    vi.setSystemTime(Date.now() + MIN_REFRESH_SECONDS * 1000 - 1);
    expect(await host.run({ id: host.id, version: 1, source: "orders", args: {} })).toEqual(first); // same fetchedAt
    expect(reads()).toBe(1);
    vi.setSystemTime(Date.now() + 1);
    const third = await host.run({ id: host.id, version: 1, source: "orders", args: {} });
    expect(reads()).toBe(2);
    expect(third.fetchedAt).toBeGreaterThan(first.fetchedAt!);

    delete files[`${FOLDER}/data/orders.json`];
    vi.setSystemTime(Date.now() + MIN_REFRESH_SECONDS * 1000);
    expect((await host.run({ id: host.id, version: 1, source: "orders", args: {} })).ok).toBe(false);
    files[`${FOLDER}/data/orders.json`] = ORDERS_JSON;
    expect((await host.run({ id: host.id, version: 1, source: "orders", args: {} })).ok).toBe(true); // retried at once
    expect(reads()).toBe(4);
  });

  test(`at most ${RATE_LIMIT.runs} real runs a minute per dashboard and source`, async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
    const host = await withSources({}, [{ name: "commits", kind: "git_commits" }, { name: "changes", kind: "git_changes" }]);
    plugins(host, gitAnswers());
    for (let limit = 1; limit <= RATE_LIMIT.runs; limit++) expect((await host.run({ id: host.id, version: 1, source: "commits", args: { limit } })).ok).toBe(true);
    const refused = await host.run({ id: host.id, version: 1, source: "commits", args: { limit: 99 } });
    expect(refused).toEqual({ ok: false, error: `"commits" refreshed too often: at most ${RATE_LIMIT.runs} times a minute. Try again in 60 s.` });
    expect((await host.run({ id: host.id, version: 1, source: "commits", args: { limit: 1 } })).ok).toBe(true); // a cache answer is not a run
    expect((await host.run({ id: host.id, version: 1, source: "changes", args: {} })).ok).toBe(true); // another source has its own count
    vi.setSystemTime(Date.now() + RATE_LIMIT.windowMs);
    expect((await host.run({ id: host.id, version: 1, source: "commits", args: { limit: 99 } })).ok).toBe(true);
  });
});

describe("dashboard_save with sources and data", () => {
  const INCIDENTS = { name: "incidents", kind: "agent" };

  test("a declared Query passes; sources are saved with the version and kept when left out", async () => {
    const host = await withSources({}, [INCIDENTS]);
    await host.save({ id: host.id, patch: `main = Section("Incidents", [Kpis([Kpi("Open", @Count(incidents.rows), "number")])])` });
    const rows = host.db().prepare("SELECT number, sources FROM versions ORDER BY number").all() as { number: number; sources: string }[];
    expect(rows.map((r) => [r.number, JSON.parse(r.sources)])).toEqual([
      [1, [INCIDENTS]],
      [2, [INCIDENTS]],
    ]);
    const read = (await host.harness.behavior.callRpc("read", { id: host.id })) as { dashboard: { sources: unknown } };
    expect(read.dashboard.sources).toEqual([{ name: "incidents", kind: "agent", reads: "Stored by the agent" }]);
  });

  test("the panel gets what each source reads in words, and an agent source's description, for its refresh message, never the declaration itself", async () => {
    const host = await withSources({}, [{ ...INCIDENTS, description: "Open incidents from the help desk tool" }, { name: "orders", kind: "file", path: "data/orders.json" }]);
    const read = (await host.harness.behavior.callRpc("read", { id: host.id })) as { dashboard: { sources: unknown } };
    expect(read.dashboard.sources).toEqual([
      { name: "incidents", kind: "agent", reads: "Stored by the agent: Open incidents from the help desk tool", description: "Open incidents from the help desk tool" },
      { name: "orders", kind: "file", reads: "The file data/orders.json" },
    ]);
  });

  test("storing data alone adds no version and publishes a data ping, not a save ping", async () => {
    const host = await withSources({}, [INCIDENTS]);
    const signals = host.harness.realtimeSignals.length;
    await host.save({ id: host.id, data: { incidents: { rows: [] } } });
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM versions").get()).toEqual({ n: 1 });
    expect(host.harness.realtimeSignals.slice(signals)).toEqual([{ channel: "dashboard-data", payload: { dashboardId: host.id, sources: ["incidents"] } }]);
    expect(((await host.harness.behavior.callRpc("list", null)) as { dashboards: { version: number }[] }).dashboards[0]!.version).toBe(1);
  });

  test("data with a new program is stored with that version", async () => {
    const host = await startHost(load);
    const saved = await host.save({ title: "Incidents", program: reading("incidents"), sources: [INCIDENTS], data: { incidents: { rows: [{ id: "INC-31" }] } } });
    expect(saved.error).toBe(false);
    expect((await host.run({ id: saved.id, version: 1, source: "incidents", args: {} })).data).toEqual({ rows: [{ id: "INC-31" }] });
    expect(host.harness.realtimeSignals.map((s) => s.channel)).toEqual(["dashboard-saved", "dashboard-data"]);
  });

  test("data for a source that is not an agent source, undeclared, or over the cap is refused, and nothing is stored", async () => {
    const host = await withSources({}, [INCIDENTS, { name: "commits", kind: "git_commits" }]);
    const big = { rows: "x".repeat(MAX_AGENT_BYTES) };
    const refused = await host.save({ id: host.id, data: { commits: [], customers: [], incidents: big } });
    expect(refused.error).toBe(true);
    expect(refused.text).toContain('data.commits: "commits" is a git_commits source, which reads its own data; only agent sources take data.');
    expect(refused.text).toContain('data.customers: "customers" is not a declared source.');
    expect(refused.text).toContain("data.incidents is 257 KB; the limit is 256 KB per source.");
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM agent_data").get()).toEqual({ n: 0 });
    const withProgram = await host.save({ id: host.id, patch: `main = Section("x", [])`, data: { incidents: big } });
    expect(withProgram.error).toBe(true);
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM versions").get()).toEqual({ n: 1 });
  });

  test("an undeclared Query, a duplicate source name, and a Query left behind when its source goes are refused", async () => {
    const host = await startHost(load);
    expect((await host.save({ title: "x", program: reading("orders"), sources: [INCIDENTS] })).text).toContain('Query("orders") at line 2: "orders" is not a declared source. Declared: incidents.');
    expect((await host.save({ title: "x", program: reading("incidents"), sources: [INCIDENTS, INCIDENTS] })).text).toContain("Source names must be unique; declared more than once: incidents.");
    const { id } = await host.save({ title: "x", program: reading("incidents"), sources: [INCIDENTS] });
    expect((await host.save({ id, sources: [] })).text).toContain('"incidents" is not a declared source. No sources are declared.');
  });

  test("sourcePatch changes one source by name, adds one or removes one, and keeps the rest and their order", async () => {
    const ORDERS = { name: "orders", kind: "file", path: "data/orders.json" };
    const host = await withSources({}, [INCIDENTS, ORDERS, { name: "commits", kind: "git_commits" }], ["incidents", "orders"]);
    const sourcesOf = () => (host.db().prepare("SELECT sources FROM versions ORDER BY number DESC LIMIT 1").get() as { sources: string }).sources;
    const changed = await host.save({ id: host.id, sourcePatch: [{ ...ORDERS, path: "data/orders-2026.json" }, { name: "pr", kind: "pull_request" }, { name: "commits", kind: null }] });
    expect(changed.error, changed.text).toBe(false);
    expect(changed.text).toContain("version 2");
    expect(JSON.parse(sourcesOf())).toEqual([INCIDENTS, { ...ORDERS, path: "data/orders-2026.json" }, { name: "pr", kind: "pull_request" }]);
    const programs = host.db().prepare("SELECT program FROM versions ORDER BY number").all() as { program: string }[];
    expect(programs[1]!.program).toBe(programs[0]!.program); // the program stays
  });

  test("sourcePatch needs an id and no sources; it cannot remove an unknown source, one the program reads, or go over the limit", async () => {
    const host = await withSources({}, [INCIDENTS]);
    const refused = (text: string) => ({ text: expect.stringContaining(text), error: true });
    const alone = "sourcePatch changes some sources of a saved dashboard: give it with id, and not with sources (the whole list).";
    expect(await host.save({ title: "x", program: reading("incidents"), sourcePatch: [INCIDENTS] })).toMatchObject(refused(alone));
    expect(await host.save({ id: host.id, sources: [INCIDENTS], sourcePatch: [INCIDENTS] })).toMatchObject(refused(alone));
    expect(await host.save({ id: host.id, sourcePatch: [{ name: "orders", kind: null }] })).toMatchObject(refused('sourcePatch: there is no source named "orders" to remove. Sources: incidents.'));
    expect(await host.save({ id: host.id, sourcePatch: [{ name: "incidents", kind: null }] })).toMatchObject(refused('"incidents" is not a declared source. No sources are declared.'));
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `s${i}`, kind: "agent" }));
    expect(await host.save({ id: host.id, sourcePatch: many })).toMatchObject(refused("sourcePatch leaves 13 sources; the limit is 12."));
    const shape = await host.save({ id: host.id, sourcePatch: [{ name: "orders", kind: "file" }] });
    expect(shape).toMatchObject(refused("sourcePatch.0.path:"));
    expect(shape.text).toContain('dashboard_get with topic "live-data"');
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM versions").get()).toEqual({ n: 1 });
  });

  test("removing the dashboard for good removes its stored data", async () => {
    const host = await withSources({}, [INCIDENTS]);
    await host.save({ id: host.id, data: { incidents: [] } });
    await host.harness.behavior.callRpc("delete", { id: host.id });
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM agent_data").get()).toEqual({ n: 1 }); // it can still be restored
    await host.harness.behavior.callRpc("delete_forever", { id: host.id });
    expect(host.db().prepare("SELECT COUNT(*) AS n FROM agent_data").get()).toEqual({ n: 0 });
  });

  test("dashboard_get shows the sources and when agent data was stored", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T09:00:00Z"));
    const host = await withSources({}, [{ name: "orders", kind: "file", path: "data/orders.json" }, { ...INCIDENTS, description: "Open incidents from the help desk tool" }, { name: "pr", kind: "pull_request" }]);
    expect((await host.call("dashboard_get", { id: host.id })).text).toContain(
      "Sources:\n- orders: file data/orders.json\n- incidents: agent, Open incidents from the help desk tool; no data stored yet\n- pr: pull_request",
    );
    await host.save({ id: host.id, data: { incidents: [] } });
    expect((await host.call("dashboard_get", { id: host.id })).text).toContain("- incidents: agent, Open incidents from the help desk tool; data stored 2026-01-01T09:00:00.000Z");
  });
});

describe("dashboard_sources", () => {
  test("with no arguments: every kind with its parameters, how to try one first, and invented samples only for kinds it cannot run", async () => {
    const host = await startHost(load);
    const { text, error } = await host.call("dashboard_sources", {});
    expect(error).toBe(false);
    for (const kind of ["file", "git_commits", "git_changes", "pull_request", "bb", "agent", "mcp"]) expect(text).toContain(`- ${kind} (`);
    expect(text).toContain("on the base branch itself, or with no base branch, only the uncommitted work");
    expect(text).toContain("Connections: none.");
    expect(text).toContain(`at least ${MIN_REFRESH_SECONDS}`);
    expect(text).not.toContain('"customer":"Corner Bakery"'); // a file is tried for real, so it has no invented sample
    for (const kind of ["agent", "script", "history"]) expect(text.split("\n").find((l) => l.startsWith(`- ${kind} (`))).toContain("Sample result (invented)");
    expect(text.indexOf("dashboard_sources with kind")).toBeLessThan(text.indexOf("- file ("));
    expect(host.harness.sdk.calls).toEqual([]); // ran nothing
  });

  test("the kinds' help leaves at least 1,000 of the 6,000 characters for the user's connections", () => {
    expect(SOURCES_HELP.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS - 1_000);
  });

  test("with a kind: runs it once for the calling thread and returns the real result, shortened", async () => {
    const big = JSON.stringify({ rows: Array.from({ length: 400 }, (_, i) => ({ id: `A-${1000 + i}`, customer: "Corner Bakery" })) });
    const host = await startHost(load, { [`${FOLDER}/data/orders.json`]: ORDERS_JSON, [`${FOLDER}/data/big.json`]: big });
    plugins(host, gitAnswers());
    expect((await host.call("dashboard_sources", { kind: "file", path: "data/orders.json" })).text).toBe(ORDERS_JSON); // compact JSON, not indented
    expect(JSON.parse((await host.call("dashboard_sources", { kind: "git_commits", args: { limit: 1 } })).text).commits).toHaveLength(1);
    expect(JSON.parse((await host.call("dashboard_sources", { kind: "pull_request" })).text).number).toBe(128);
    const shortened = (await host.call("dashboard_sources", { kind: "file", path: "data/big.json" })).text;
    expect(shortened.length).toBeLessThan(MAX_OUTPUT_CHARS + 1);
    expect(shortened).toMatch(/… cut: \d+ characters in all, 6000 shown\. Pass args that return less/);
  });

  test("a list of objects with the same keys comes as a table: the keys once, then one line of values per object", async () => {
    const rows = Array.from({ length: 40 }, (_, i) => ({ id: `A-${1001 + i}`, customer: "Corner Bakery", total: 20 + i }));
    const host = await startHost(load, { [`${FOLDER}/data/rows.json`]: JSON.stringify({ source: "till", rows }), [`${FOLDER}/data/list.json`]: JSON.stringify(rows.slice(0, 3)) });
    const { text } = await host.call("dashboard_sources", { kind: "file", path: "data/rows.json" });
    expect(text.split("\n").slice(0, 5)).toEqual([
      '{"source":"till","rows":"(40 rows below)"}',
      "",
      'rows: 40 objects with the keys ["id","customer","total"]; one per line, values in that key order:',
      '["A-1001","Corner Bakery",20]',
      '["A-1002","Corner Bakery",21]',
    ]);
    expect(text.length).toBeLessThan(JSON.stringify({ source: "till", rows }).length * 0.7); // and well under half the indented JSON it was
    expect(text.length).toBeLessThan(JSON.stringify({ source: "till", rows }, null, 2).length / 2);
    expect((await host.call("dashboard_sources", { kind: "file", path: "data/list.json" })).text).toBe(
      'The result: 3 objects with the keys ["id","customer","total"]; one per line, values in that key order:\n["A-1001","Corner Bakery",20]\n["A-1002","Corner Bakery",21]\n["A-1003","Corner Bakery",22]',
    );
  });

  test("lists that are short or whose objects differ stay as JSON", () => {
    expect(resultText({ rows: [{ a: 1 }, { a: 2 }] })).toBe('{"rows":[{"a":1},{"a":2}]}');
    expect(resultText([{ a: 1 }, { b: 2 }, { a: 3 }])).toBe('[{"a":1},{"b":2},{"a":3}]');
    expect(resultText([1, 2, 3])).toBe("[1,2,3]");
    expect(resultText("plain text")).toBe('"plain text"');
    expect(resultText(undefined)).toBe("null");
    expect(resultText({ a: [{ x: 1, y: [1] }, { y: [2], x: 2 }, { x: 3, y: null }] })).toBe('{"a":"(3 rows below)"}\n\na: 3 objects with the keys ["x","y"]; one per line, values in that key order:\n[1,[1]]\n[2,[2]]\n[3,null]');
  });

  test("a long changed-file list is cut to 6,000 characters too, with how to ask for less", async () => {
    const host = await startHost(load);
    const many = Array.from({ length: 450 }, (_, i) => ({ ...FILES[0]!, path: `src/module-${i}/component-${i}.tsx` }));
    plugins(host, { ...gitAnswers(), "bb--git.files": () => ({ outcome: "available", files: many, truncated: false, shortstat: "", mergeBaseRef: null, initialPatches: [] }) });
    const { text } = await host.call("dashboard_sources", { kind: "git_changes" });
    expect(text.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS);
    expect(text).toMatch(/\n… cut: \d{5} characters in all, 6000 shown\. Pass args that return less, such as a smaller limit or a filter\. The panel gets the whole result\.$/);
  });

  test("refuses a bad path, bad args and a failing source with the reason; an agent source has nothing to run", async () => {
    const host = await startHost(load);
    expect(await host.call("dashboard_sources", { kind: "file", path: "../x.json" })).toEqual({ text: expect.stringContaining("no .. parts"), error: true });
    expect(await host.call("dashboard_sources", { kind: "git_commits", args: { since: "yesterday" } })).toEqual({ text: expect.stringContaining("Wrong args for git_commits"), error: true });
    expect(await host.call("dashboard_sources", { kind: "file", path: "missing.json" })).toEqual({ text: expect.stringContaining("was not found"), error: true });
    expect((await host.call("dashboard_sources", { kind: "agent" })).text).toContain("there is nothing to run");
    const script = await host.call("dashboard_sources", { kind: "script" }); // the kind and its rules; nothing runs
    expect(script.error).toBe(false);
    expect(script.text).toContain("dashboard_sources never runs a script");
    expect(script.text).toContain("You cannot approve a script and must never try");
  });
});

describe("parseCsv", () => {
  const rows = (text: string) => {
    const result = parseCsv(text);
    if (!result.ok) throw new Error(result.error);
    return result.rows;
  };

  test("a header line names the columns; quoted fields hold commas, newlines and doubled quotes", () => {
    expect(rows('name,note\n"Corner Bakery, Main St","said ""hi""\nthen left"\n')).toEqual([{ name: "Corner Bakery, Main St", note: 'said "hi"\nthen left' }]);
  });

  test("numbers only when they parse cleanly", () => {
    expect(rows("a,b,c,d,e,f,g,h\n42,-3.5,007,1e3,12.50, 5,,0\n")).toEqual([{ a: 42, b: -3.5, c: "007", d: "1e3", e: "12.50", f: " 5", g: "", h: 0 }]);
  });

  test("CRLF line ends, a byte order mark, blank lines, short and long rows, no trailing newline", () => {
    expect(rows("\uFEFFid,qty\r\n1,2\r\n\r\n3\r\n4,5,6")).toEqual([
      { id: 1, qty: 2 },
      { id: 3, qty: "" },
      { id: 4, qty: 5 },
    ]);
  });

  test("an empty file or a header alone has no rows; an unclosed quote is an error", () => {
    expect(rows("")).toEqual([]);
    expect(rows("id,qty\n")).toEqual([]);
    expect(parseCsv('id\n"1')).toEqual({ ok: false, error: "a quoted field is not closed" });
  });

  test("a quote inside an unquoted field is kept as it is", () => {
    expect(rows('size\n12" pizza\n')).toEqual([{ size: '12" pizza' }]);
  });
});
