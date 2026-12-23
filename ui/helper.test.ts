// @vitest-environment jsdom
// Where a dashboard's messages go (ui/helper.ts), against a fake of bb's threads API: refreshes to a
// helper chat that is reused while small, questions to the dashboard's thread unless it is very long,
// and the dashboard's thread whenever no helper can start.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { HELPER_RENEW_TOKENS, LONG_CHAT_TOKENS, deliver, deliveredNotice, helperKey } from "./helper";
import { forgetDashboard } from "./panel";

type Fake = { archived?: boolean; tokens?: number | null };

function fakeThreads(chats: Record<string, Fake>, options: { spawnFails?: string; sendFails?: string } = {}) {
  let next = 1;
  const calls: { method: string; args: unknown }[] = [];
  const threads = {
    get: vi.fn(async ({ threadId }: { threadId: string }) => {
      calls.push({ method: "get", args: threadId });
      const chat = chats[threadId];
      if (!chat) throw new Error(`no thread ${threadId}`);
      return { id: threadId, projectId: "project-1", environmentId: "env-1", providerId: "claude", sectionId: "section-1", archivedAt: chat.archived ? 5 : null, deletedAt: null };
    }),
    context: vi.fn(async ({ threadId }: { threadId: string }) => {
      const tokens = chats[threadId]?.tokens ?? null;
      return { usage: tokens === null ? null : { usedTokens: tokens, modelContextWindow: 400_000, estimated: false } };
    }),
    defaultExecutionOptions: vi.fn(async () => ({ model: "opus", reasoningLevel: "high", permissionMode: "auto", serviceTier: "default", source: "client/turn/start" })),
    spawn: vi.fn(async (args: { prompt: string }) => {
      calls.push({ method: "spawn", args: args.prompt });
      if (options.spawnFails) throw new Error(options.spawnFails);
      const id = `helper-${next++}`;
      chats[id] = { tokens: 0 };
      return { id };
    }),
    send: vi.fn(async ({ threadId, input }: { threadId: string; input: { text: string }[] }) => {
      calls.push({ method: "send", args: `${threadId}: ${input[0]!.text}` });
      if (options.sendFails) throw new Error(options.sendFails);
      return { delivery: "sent", ok: true };
    }),
  };
  return { threads: threads as never, calls, mock: threads };
}

const args = (text: string, purpose: "ask" | "refresh") => ({ pluginId: "dashboards", id: "0123456789ab", title: "Help desk", thread: "thread-1", text, purpose });

beforeEach(() => localStorage.clear());

describe("a refresh", () => {
  test("starts a helper chat, then reuses it while it is small", async () => {
    const chats: Record<string, Fake> = { "thread-1": { tokens: 300_000 } };
    const { threads, calls } = fakeThreads(chats);
    expect(await deliver(threads, args("first", "refresh"))).toEqual({ where: "helper" });
    chats["helper-1"]!.tokens = HELPER_RENEW_TOKENS - 1;
    expect(await deliver(threads, args("second", "refresh"))).toEqual({ where: "helper" });
    expect(calls.filter((c) => c.method !== "get")).toEqual([
      { method: "spawn", args: "first" },
      { method: "send", args: "helper-1: second" },
    ]);
  });

  test("starts a new helper when the kept one has grown, was archived, or belongs to another thread", async () => {
    const chats: Record<string, Fake> = { "thread-1": {}, "thread-2": {} };
    const { threads, mock } = fakeThreads(chats);
    await deliver(threads, args("a", "refresh"));
    chats["helper-1"]!.tokens = HELPER_RENEW_TOKENS;
    await deliver(threads, args("b", "refresh"));
    chats["helper-2"]!.archived = true;
    await deliver(threads, args("c", "refresh"));
    await deliver(threads, { ...args("d", "refresh"), thread: "thread-2" });
    expect(mock.spawn).toHaveBeenCalledTimes(4);
    expect(JSON.parse(localStorage.getItem(helperKey("dashboards", "0123456789ab"))!)).toEqual({ owner: "thread-2", helper: "helper-4" });
  });

  test("goes to the dashboard's thread when no helper can start, and the notice says why", async () => {
    const { threads, calls } = fakeThreads({ "thread-1": {} }, { spawnFails: "spawning is turned off" });
    const delivered = await deliver(threads, args("refresh it", "refresh"));
    expect(delivered).toEqual({ where: "thread", because: "spawning is turned off" });
    expect(calls.at(-1)).toEqual({ method: "send", args: "thread-1: refresh it" });
    expect(deliveredNotice(delivered, "message")).toBe("Sent to the dashboard's thread (no helper chat: spawning is turned off).");
  });

  test("rejects when nothing could be sent", async () => {
    const { threads } = fakeThreads({}, { sendFails: "offline" });
    await expect(deliver(threads, args("x", "refresh"))).rejects.toThrow("offline");
  });
});

describe("a question or change request", () => {
  test("goes to the dashboard's thread when its size is unknown or under the limit", async () => {
    for (const tokens of [null, LONG_CHAT_TOKENS - 1]) {
      const { threads, mock } = fakeThreads({ "thread-1": { tokens } });
      expect(await deliver(threads, args("why?", "ask"))).toEqual({ where: "thread" });
      expect(mock.spawn).not.toHaveBeenCalled();
    }
  });

  test("goes to the helper chat once the dashboard's thread is very long", async () => {
    const { threads, mock } = fakeThreads({ "thread-1": { tokens: LONG_CHAT_TOKENS } });
    const delivered = await deliver(threads, args("why?", "ask"));
    expect(delivered).toEqual({ where: "helper", because: "long" });
    expect(mock.send).not.toHaveBeenCalled();
    expect(deliveredNotice(delivered, "change")).toMatch(/^Change request sent to this dashboard's helper chat: the dashboard's thread is very long/);
  });
});

test("deleting a dashboard forgets its helper chat", () => {
  localStorage.setItem(helperKey("dashboards", "0123456789ab"), JSON.stringify({ owner: "thread-1", helper: "helper-1" }));
  forgetDashboard("dashboards", "0123456789ab");
  expect(localStorage.getItem(helperKey("dashboards", "0123456789ab"))).toBeNull();
});
