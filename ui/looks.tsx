// Samples to start from (looks/): a wall of them as they look, each to try full width, to add to the user's own
// dashboards or to have an agent make one like it; and the ideas of ui/starters.ts, whose prompts need no sample.
import { ArrowLeft, Plus, WandSparkles } from "lucide-react";
import { useState } from "react";
import { LOOKS, type Look } from "../looks";
import { Drawing, Miniature } from "./mini";
import { STARTERS } from "./starters";

/** What the wall and the sample itself draw: a dashboard that is in no database. Its id is only its CSS scope. */
const drawn = (look: Look) => ({ id: LOOKS.indexOf(look).toString(16).padStart(12, "0"), version: 1, sources: [], program: look.program, theme: look.theme });
const nothing = async () => null;
const promptFor = ({ name, title }: Look) =>
  `Build me a dashboard in the style of the sample "${title}": read it with dashboard_get, topic "look-${name}", and reuse its layout, theme and CSS with my data instead of its own. What it should show: `;
const button = "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 hover:bg-accent disabled:opacity-60";

export function Looks({ chosen, add, open, start }: {
  /** The look shown full width, if any. */
  chosen?: string;
  /** Saves it as one of the user's dashboards. */
  add: (name: string) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;
  open: (subPath: string) => void;
  start: (prompt: string) => void;
}) {
  const look = LOOKS.find((l) => l.name === chosen);
  if (look) return <Sample key={look.name} look={look} add={add} open={open} start={start} />;
  return (
    <div className="space-y-5">
      <p className="text-muted-foreground">Every one is a dashboard this plugin draws, with made-up numbers. Open one to try it, or have an agent make yours like it.</p>
      <ul aria-label="Looks" className="bbd-wall">
        {LOOKS.map((l) => (
          <li key={l.name} className="bbd-tile-card">
            <Miniature load={async () => drawn(l)} stamp={l.name} lastKnown={nothing} />
            <div className="px-0.5 pt-2">
              <button type="button" className="bbd-tile-open max-w-full truncate text-left font-medium text-foreground outline-none" onClick={() => open(`looks/${l.name}`)}>
                {l.title}
              </button>
              <p className="truncate text-xs text-muted-foreground">{l.style}</p>
            </div>
          </li>
        ))}
      </ul>
      <section aria-label="Start from an idea" className="space-y-2">
        <h2 className="font-medium text-foreground">Or start from an idea</h2>
        <ul className="flex flex-wrap gap-2">
          {STARTERS.map((s) => (
            <li key={s.title}>
              <button type="button" className={`${button} rounded-full`} title={s.about} onClick={() => start(s.prompt)}>
                {s.title}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Sample({ look, add, open, start }: { look: Look } & Omit<Parameters<typeof Looks>[0], "chosen">) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const own = async () => {
    setAdding(true);
    const result = await add(look.name).catch((cause: unknown) => ({ ok: false as const, error: cause instanceof Error ? cause.message : String(cause) }));
    if (result.ok) return open(result.id);
    setAdding(false);
    setError(result.error);
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} onClick={() => open("looks")}>
          <ArrowLeft size={14} aria-hidden="true" />
          All looks
        </button>
        <div className="min-w-40 flex-1">
          <h2 className="truncate font-medium text-foreground">{look.title}</h2>
          <p className="truncate text-xs text-muted-foreground">{look.about}</p>
        </div>
        <button type="button" className={button} disabled={adding} onClick={() => void own()}>
          <Plus size={14} aria-hidden="true" />
          Add to my dashboards
        </button>
        <button type="button" className={`${button} border-transparent bg-primary text-primary-foreground hover:bg-primary hover:opacity-90`} onClick={() => start(promptFor(look))}>
          <WandSparkles size={14} aria-hidden="true" />
          Make one like it
        </button>
      </div>
      {error && <p role="alert" className="text-destructive">Could not add it: {error}</p>}
      <Drawing dashboard={drawn(look)} lastKnown={nothing} />
    </div>
  );
}
