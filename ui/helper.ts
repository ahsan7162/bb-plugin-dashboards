// Where a message from a dashboard goes. Every model turn re-reads its whole chat, and the chat a
// dashboard was made in is often long, so an agent source's refresh goes to a small helper chat of the
// dashboard's own instead: a visible chat in the same project, section and folder, with the same model,
// owned by the dashboard's chat (archiving or deleting that chat does the same to the helper). It has the
// plugin's tools and connections like any chat, and the refresh message carries what it needs (ui/components/live.tsx).
// AskAgent questions and Edit requests stay in the dashboard's chat, unless bb says that chat is already
// very long. The helper is reused until it grows past HELPER_RENEW_TOKENS, then a new one starts.
// Reading a chat's size (threads.context) costs no model call.
import type { useSdk } from "@get-bb/plugin-sdk/app";
import type { AgentPurpose } from "./live";

type Threads = ReturnType<typeof useSdk>["threads"];

/** From this size, AskAgent and Edit messages go to the helper chat instead of the dashboard's chat. */
export const LONG_CHAT_TOKENS = 150_000;
/** A helper chat this size is left alone and a new one starts with the next message. */
export const HELPER_RENEW_TOKENS = 50_000;

export const helperKey = (pluginId: string, id: string) => `${pluginId}:helper:${id}`;
export const helperTitle = (title: string) => `Dashboard helper: ${title}`.slice(0, 120);

/** Delivered: to the dashboard's chat ("thread") or its helper chat, and why the helper when that is not the plan. */
export type Delivered = { where: "thread" | "helper"; because?: "long" | string };

/** The chat's size in tokens as bb last counted it, null when unknown. Never throws. */
export async function chatTokens(threads: Threads, threadId: string): Promise<number | null> {
  try {
    return (await threads.context({ threadId })).usage?.usedTokens ?? null;
  } catch {
    return null;
  }
}

function kept(pluginId: string, id: string, thread: string): string | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(helperKey(pluginId, id)) ?? "null");
    if (typeof value !== "object" || value === null) return null;
    const { owner, helper } = value as { owner?: unknown; helper?: unknown };
    return owner === thread && typeof helper === "string" ? helper : null;
  } catch {
    return null;
  }
}

function keep(pluginId: string, id: string, thread: string, helper: string) {
  try {
    localStorage.setItem(helperKey(pluginId, id), JSON.stringify({ owner: thread, helper }));
  } catch {
    // blocked storage: the next message starts another helper
  }
}

/** The kept helper chat when it still exists, is not archived and is small enough; else null. */
async function reusable(threads: Threads, helper: string | null): Promise<string | null> {
  if (helper === null) return null;
  try {
    const found = await threads.get({ threadId: helper });
    if (found.archivedAt !== null || found.deletedAt !== null) return null;
  } catch {
    return null;
  }
  const used = await chatTokens(threads, helper);
  return used !== null && used >= HELPER_RENEW_TOKENS ? null : helper;
}

const input = (text: string) => [{ type: "text" as const, text, mentions: [] }];

/** Sends to the dashboard's helper chat, starting one when there is none to reuse. Rejects when it cannot. */
export async function toHelper(threads: Threads, args: { pluginId: string; id: string; title: string; thread: string; text: string }): Promise<void> {
  const { pluginId, id, title, thread, text } = args;
  const helper = await reusable(threads, kept(pluginId, id, thread));
  if (helper !== null) {
    await threads.send({ threadId: helper, mode: "queue-if-active", input: input(text) });
    return;
  }
  const owner = await threads.get({ threadId: thread });
  const options = await (async () => threads.defaultExecutionOptions({ threadId: thread }))().catch(() => null); // unknown: bb's defaults
  const spawned = await threads.spawn({
    projectId: owner.projectId,
    // The same folder as the dashboard's chat, so its sources and tools see the same files.
    environment: owner.environmentId ? { type: "reuse", environmentId: owner.environmentId } : { type: "project-default" },
    providerId: owner.providerId,
    ...(options ? { model: options.model, reasoningLevel: options.reasoningLevel, permissionMode: options.permissionMode } : {}),
    lifecycleOwnerThreadId: thread, // no parent: its turns never wake the long chat
    sectionId: owner.sectionId,
    title: helperTitle(title),
    prompt: text,
  });
  keep(pluginId, id, thread, spawned.id);
}

/**
 * Sends one message about a dashboard. refresh: to the helper chat, or the dashboard's chat when no
 * helper can start. ask: to the dashboard's chat, or the helper when that chat is LONG_CHAT_TOKENS or more.
 */
export async function deliver(threads: Threads, args: { pluginId: string; id: string; title: string; thread: string; text: string; purpose: AgentPurpose }): Promise<Delivered> {
  const toThread = () => threads.send({ threadId: args.thread, mode: "queue-if-active", input: input(args.text) });
  const long = args.purpose === "ask" && ((await chatTokens(threads, args.thread)) ?? 0) >= LONG_CHAT_TOKENS;
  if (args.purpose === "ask" && !long) {
    await toThread();
    return { where: "thread" };
  }
  try {
    await toHelper(threads, args);
    return long ? { where: "helper", because: "long" } : { where: "helper" };
  } catch (cause) {
    await toThread(); // a failure here rejects: nothing was sent
    return { where: "thread", because: cause instanceof Error ? cause.message : String(cause) };
  }
}

/** What the panel says after a delivery. */
export function deliveredNotice(delivered: Delivered, what: "message" | "change"): string {
  const sent = what === "change" ? "Change request sent" : "Sent";
  if (delivered.where === "helper") {
    return delivered.because === "long"
      ? `${sent} to this dashboard's helper chat: the dashboard's thread is very long, and every reply there re-reads all of it.`
      : `${sent} to this dashboard's helper chat, so the long thread is not re-read.`;
  }
  return delivered.because ? `${sent} to the dashboard's thread (no helper chat: ${delivered.because}).` : `${sent} to the dashboard's thread.`;
}
