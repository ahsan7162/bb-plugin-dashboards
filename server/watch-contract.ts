// The contract between the server (server/watch.ts) and the plugin's host entry (host.ts), which watches
// the folders a dashboard's file sources live in on the host that holds them. Plugin-local on purpose:
// the host artifact may import only public SDK entrypoints.
import { defineRpcContract, type ExperimentalHostSignals } from "@get-bb/plugin-sdk";
import { z } from "zod";

/** A watch ends by itself after this long unless watch is called again for its key; an open panel renews it sooner. */
export const WATCH_LEASE_MS = 10 * 60_000;
export const MAX_WATCHED_FILES = 12;

const key = z.string().regex(/^[0-9a-f]{12}:[A-Za-z0-9_-]{1,40}:(environment|storage)$/, "a watch key");
const absolute = z.string().min(1).max(4096).refine((p) => p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p), "an absolute path");

export const hostContract = defineRpcContract({
  /** Starts, or renews, watching `files` (absolute) under `root`; a change to one of them sends `changed` with the key. */
  watch: {
    input: z.object({ key, root: absolute, files: z.array(absolute).min(1).max(MAX_WATCHED_FILES) }).strict(),
    output: z.object({ ok: z.literal(true) }).strict(),
  },
  /** Stops a watch; no such watch is not an error. */
  unwatch: {
    input: z.object({ key }).strict(),
    output: z.object({ ok: z.literal(true) }).strict(),
  },
});

export const hostSignals = {
  changed: { payload: z.object({ key }).strict() },
} satisfies ExperimentalHostSignals;
