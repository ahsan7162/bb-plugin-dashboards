// A dashboard's miniature: its own program and look, drawn as wide as a side panel and scaled down, for the
// Dashboards page. A still picture: nothing in it can be used, moves, or is asked for. A source shows its last
// kept answer (source_last, which never runs one), so a wall of them starts no script and calls no server; one
// that has none shows as loading. Drawn only while it is on screen or near it, one after another as the browser
// has time, so the page is there at once however many there are.
import { Component, memo, startTransition, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { experimental_usePluginId } from "@get-bb/plugin-sdk/app";
import { Renderer } from "@openuidev/react-lang";
import { LayoutDashboard } from "lucide-react";
import { partFonts, partNames } from "../parts";
import type { Dashboard } from "../server";
import type { RunInput } from "../server/run";
import { ThemeProvider } from "../vendor/dashboard-library.mjs";
import { AnswersContext, waitingQueries } from "./answers";
import { coloursKey, loadChoices } from "./colours";
import { useDashboardCss, usePartsCss } from "./css";
import { NamesContext, editable } from "./edit";
import { useFonts } from "./fonts";
import { library } from "./library";
import { LiveContext, type Live, type SourceState } from "./live";
import { parsed, useBbSeries, worn } from "./worn";

/** What a miniature draws. */
export type Drawn = Pick<Dashboard, "id" | "program" | "theme" | "version" | "sources">;
export type LastKnown = (input: RunInput) => Promise<{ data?: unknown; fetchedAt: number } | null>;
/** As wide as it is laid out, in px, before it is scaled to its tile. */
const WIDTH = 860;
const NEAR = "700px 0px";

const line: (() => void)[] = [];
let drawing = false;
const soon = (run: () => void) => (typeof requestIdleCallback === "function" ? requestIdleCallback(run, { timeout: 300 }) : setTimeout(run, 16));
function next() {
  const draw = line.shift();
  drawing = draw !== undefined;
  draw?.();
  if (drawing) soon(next);
}
/** Runs it after what was asked for before it, one per idle moment; the answer takes it out of the line. */
function inTurn(draw: () => void): () => void {
  line.push(draw);
  if (!drawing) {
    drawing = true;
    soon(next);
  }
  return () => void (line.includes(draw) && line.splice(line.indexOf(draw), 1));
}

/** One that cannot be drawn leaves its tile, and the page it could be deleted from, as they are. */
class Safe extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render = () => (this.state.failed ? <Blank /> : this.props.children);
}
const Blank = () => (
  <span className="bbd-mini-blank">
    <LayoutDashboard size={28} strokeWidth={1.25} />
  </span>
);

/** `load` gives what to draw once it is near; a new `stamp` draws it again. */
export function Miniature({ load, stamp, lastKnown }: { load: () => Promise<Drawn | null>; stamp: string; lastKnown: LastKnown }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [scale, setScale] = useState(0);
  const now = useRef(load);
  now.current = load;
  useEffect(() => {
    if (typeof IntersectionObserver !== "function") return;
    const sight = new IntersectionObserver((seen) => setNear(seen.at(-1)!.isIntersecting), { rootMargin: NEAR });
    const size = new ResizeObserver(([entry]) => setScale(entry!.contentRect.width / WIDTH));
    sight.observe(box.current!);
    size.observe(box.current!);
    return () => {
      sight.disconnect();
      size.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!near) return setDrawn(null); // off screen: its thousand elements go
    let wanted = true;
    let leave = () => {};
    now.current().then(
      (dashboard) => {
        if (wanted) leave = inTurn(() => startTransition(() => setDrawn(dashboard)));
      },
      () => {}, // it stays blank; the page shows its own errors
    );
    return () => {
      wanted = false;
      leave();
    };
  }, [near, stamp]);
  return (
    <div ref={box} className="bbd-mini" aria-hidden="true" inert>
      {drawn && scale > 0 ? (
        <div className="bbd-mini-page" style={{ width: WIDTH, height: `${100 / scale}%`, transform: `scale(${scale})` }}>
          <Safe key={`${drawn.id}-${drawn.version}`}>
            <Drawing dashboard={drawn} lastKnown={lastKnown} still />
          </Safe>
        </div>
      ) : (
        <Blank />
      )}
    </div>
  );
}

/** The dashboard itself with only what it last knew: still in a miniature, else as it would be used (a sample, ui/looks.tsx). */
export const Drawing = memo(function Drawing({ dashboard, lastKnown, still }: { dashboard: Drawn; lastKnown: LastKnown; still?: true }) {
  const { id, program, version, theme, sources } = dashboard;
  const pluginId = experimental_usePluginId();
  const root = useRef<HTMLDivElement>(null);
  const bb = useBbSeries(root, true);
  const wears = useMemo(() => worn(theme, loadChoices(coloursKey(pluginId, id)), bb), [theme, pluginId, id, bb.mode, bb.series]);
  const [states, setStates] = useState<Record<string, SourceState>>({});
  const { queries, root: written } = useMemo(() => parsed(program), [program]);
  const live = useMemo<Live>(
    () => ({ sources, queries, states, rerun: () => {}, runner: { current: () => {} }, visible: !still, still, last: () => undefined }),
    [sources, queries, states, still],
  );
  const answers = useMemo(() => {
    const waiting = waitingQueries(queries, sources, states);
    return waiting && { root: written, waiting };
  }, [queries, written, sources, states]);
  const tools = useMemo(
    () =>
      Object.fromEntries(
        sources.map(({ name }) => [
          name,
          async (args: Record<string, unknown>) => {
            const kept = await lastKnown({ id, version, source: name, args }).catch(() => null);
            if (kept === null) return new Promise(() => {}); // no answer yet: its parts stay grey, with no word of an error
            setStates((s) => ({ ...s, [name]: { fetchedAt: kept.fetchedAt, error: null } }));
            return kept.data;
          },
        ]),
      ),
    [id, version, sources, lastKnown],
  );
  useFonts(theme?.font, theme?.display?.font, ...partFonts(theme?.parts));
  useDashboardCss(id, theme?.css);
  const scope = useId();
  usePartsCss(scope, theme?.parts);
  return (
    <ThemeProvider {...wears.provider}>
      <div ref={root} {...wears.box} className={`${still ? "bbd-still" : ""} ${wears.box.className ?? ""}`}>
        <div className="relative" data-bbd-look={wears.look}>
          <div data-bbd-css={theme?.css ? id : undefined} data-bbd-parts={scope} style={theme?.css ? { contain: "paint", isolation: "isolate" } : undefined}>
            <LiveContext.Provider value={live}>
              <AnswersContext.Provider value={answers}>
               <NamesContext.Provider value={partNames(theme?.parts)}>
                <Renderer response={program} library={sources.length > 0 || theme?.parts ? editable : library /* only the first leaves out what has no answer, and marks the parts that have a size or text style */} toolProvider={tools} queryLoader={<></> /* no spinner: nothing is being asked for */} />
               </NamesContext.Provider>
              </AnswersContext.Provider>
            </LiveContext.Provider>
          </div>
        </div>
      </div>
    </ThemeProvider>
  );
});
