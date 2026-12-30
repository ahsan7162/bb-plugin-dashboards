// Display-only components: Badge, LinkOut, Markdown, Callout, Empty, Log.
import { Markdown as BbMarkdown, UrlLink } from "@get-bb/plugin-sdk/app";
import { useLayoutEffect, useRef } from "react";
import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { None } from "../answers";
import { list, text, tone, webUrl } from "./bound";

export const Badge = defineComponent({
  name: "Badge",
  props: z.object({ text: z.string(), tone: tone.optional() }),
  description: 'A coloured status word, e.g. Badge("Critical", "bad"). tone: "neutral" (default), "good", "bad", "warning" or "info".',
  component: ({ props }) => (
    <span className="bbd-badge bbd-enter" data-tone={props.tone ?? "neutral"}>
      {text(props.text)}
    </span>
  ),
});

export const LinkOut = defineComponent({
  name: "LinkOut",
  props: z.object({ label: z.string(), url: z.string() }),
  description: "A link that opens url in the user's browser, e.g. the item in its home system. Only http and https addresses; any other is refused.",
  component: ({ props }) => {
    const href = webUrl(props.url);
    if (href === null) return <span className="bbd-link-plain">{text(props.label)}</span>;
    return (
      <UrlLink href={href} className="bbd-link">
        {text(props.label)}
        <span aria-hidden="true" className="bbd-link-arrow">
          ↗
        </span>
      </UrlLink>
    );
  },
});

export const Markdown = defineComponent({
  name: "Markdown",
  props: z.object({ text: z.string() }),
  description: "Written explanation in Markdown between the charts: what the numbers mean, what changed, what to look at.",
  // bb's own renderer, so it reads like a chat message.
  component: ({ props }) => (
    <div className="bbd-markdown bbd-enter">
      <BbMarkdown content={text(props.text)} />
    </div>
  ),
});

const CALLOUT_ICON = { info: "i", success: "✓", warning: "!", error: "!" } as const;

export const Callout = defineComponent({
  name: "Callout",
  props: z.object({ text: z.string(), tone: z.enum(["info", "warning", "error", "success"]).optional(), title: z.string().optional() }),
  description: 'A highlighted note, e.g. Callout("Two regions report late; their numbers are a day old.", "warning"). tone: "info" (default), "warning", "error" or "success".',
  component: ({ props }) => {
    const kind = props.tone ?? "info";
    return (
      <div className="bbd-callout bbd-enter" data-tone={kind} role="note">
        <span className="bbd-callout-icon" aria-hidden="true">
          {CALLOUT_ICON[kind] ?? "i"}
        </span>
        <div>
          {props.title ? <p className="bbd-callout-title">{text(props.title)}</p> : null}
          <p className="bbd-callout-text">{text(props.text)}</p>
        </div>
      </div>
    );
  },
});

export const Empty = defineComponent({
  name: "Empty",
  props: z.object({ title: z.string(), reason: z.string().optional() }),
  description: 'What to show when there is nothing to show, with the reason, e.g. Empty("No open incidents", "Nothing has failed in the last 24 hours.").',
  component: ({ props }) => (
    <div className="bbd-empty bbd-enter">
      <p className="bbd-empty-title">{text(props.title)}</p>
      {props.reason ? <p className="bbd-empty-reason">{text(props.reason)}</p> : null}
    </div>
  ),
});

/** A log level's tone: error words are bad, warnings warning, info info, the rest neutral. */
const levelTone = (level: string) => (/^(err|fatal|crit|panic|alert|emerg)/i.test(level) ? "bad" : /^warn/i.test(level) ? "warning" : /^(info|notice)/i.test(level) ? "info" : "neutral");

export const Log = defineComponent({
  name: "Log",
  props: z.object({ lines: z.array(z.string()), levels: z.array(z.string().nullable()).optional(), times: z.array(z.string().nullable()).optional() }),
  description:
    'Log lines in a monospace box that scrolls and keeps to the newest line unless the reader scrolled up: Log(logs.message, logs.level, logs.time). levels colour each line (error, warn, info, debug); times are display text. Filter it with a SearchBox: @Filter(rows, "message", "contains", $q).',
  component: ({ props }) => {
    const lines = list(props.lines);
    const levels = list(props.levels);
    const times = list(props.times);
    const box = useRef<HTMLOListElement>(null);
    const following = useRef(true); // at the end, or not scrolled yet
    // Follow the end, like tail -f, whenever lines arrive; not while the reader has scrolled up.
    useLayoutEffect(() => {
      if (box.current && following.current) box.current.scrollTop = box.current.scrollHeight;
    }, [lines.length]);
    if (lines.length === 0) return <None>No log lines.</None>;
    return (
      <ol
        ref={box}
        className="bbd-log bbd-enter"
        tabIndex={0}
        aria-label="Log"
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
        }}
      >
        {lines.map((line, i) => {
          const level = text(levels[i]);
          return (
            <li key={i} className="bbd-log-line" data-tone={levelTone(level)}>
              {times[i] ? <span className="bbd-log-time">{text(times[i])}</span> : null}
              {level ? <span className="bbd-log-level">{level}</span> : null}
              <span className="bbd-log-text">{text(line)}</span>
            </li>
          );
        })}
      </ol>
    );
  },
});
