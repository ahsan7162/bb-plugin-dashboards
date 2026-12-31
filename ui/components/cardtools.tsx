// What every card offers on hover or focus: the numbers behind it, where they come from, those as a CSV file, and
// the card as a picture. Nothing is worked out until it is asked for. An export leaves them out (ui/export.ts).
import { Database, Download, Image as Picture, Table2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { experimental_saveFile } from "@get-bb/plugin-sdk/app";
import { slug } from "../export";
import { useLive } from "../live";
import { cellText, csvOf, hasNumbers, numbersOf } from "../numbers";
import { Origins } from "../origin";
import { pictureOf } from "../picture";

const NOTHING = "No numbers to show";
/** Rows drawn in the numbers view; the CSV file has them all. */
const SHOWN = 200;

function Tool({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="bbd-tool" aria-label={label} data-tip={label} onClick={onClick}>
      {children}
    </button>
  );
}

export function CardTools({ title: written, content }: { title: string; content: unknown }) {
  const title = written || "this card";
  const [open, setOpen] = useState<"numbers" | "origin" | null>(null);
  const { from } = useLive();
  const [said, setSaid] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const numbers = useMemo(() => (open === "numbers" ? numbersOf(content) : null), [open, content]); // follows a refresh while it is open
  useEffect(() => {
    if (said === "") return;
    const timer = setTimeout(() => setSaid(""), 3000);
    return () => clearTimeout(timer);
  }, [said]);
  useEffect(() => {
    if (open) close.current?.focus();
  }, [open]);

  const save = async (ending: string, blob: Blob) => ((await experimental_saveFile({ fileName: `${slug(title)}.${ending}`, blob })) === "started" ? "Saved" : ""); // on failure bb shows its own message
  const csv = async () => {
    const all = numbersOf(content);
    setSaid(all === null ? NOTHING : await save("csv", new Blob([`\uFEFF${csvOf(all)}`], { type: "text/csv" }))); // the mark tells Excel it is UTF-8
  };
  const show = () => (numbersOf(content) === null ? setSaid(NOTHING) : setOpen("numbers"));
  const picture = async () => {
    const card = root.current?.closest<HTMLElement>(".openui-dashboard-card");
    if (!card) return;
    const png = pictureOf(card);
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]); // called in the click, as browsers want
      setSaid("Copied");
    } catch {
      // no clipboard for pictures here: a file instead
      setSaid(await png.then((blob) => save("png", blob), () => "No picture could be made here"));
    }
  };
  const shut = () => {
    setOpen(null);
    root.current?.querySelector<HTMLElement>(".bbd-tool")?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault(); // bb's own Escape is for when nothing of ours is open
    e.stopPropagation();
    shut();
  };

  return (
    <div ref={root} className="bbd-tools" onKeyDown={onKeyDown}>
      <div className="bbd-tool-row" role="group" aria-label={`${title}: numbers and picture`}>
        <span className="bbd-tool-said" role="status">{said}</span>
        {hasNumbers(content) && (
          <>
            <Tool label={`Show the numbers of ${title}`} onClick={show}><Table2 size={13} aria-hidden="true" /></Tool>
            <Tool label={`Save the numbers of ${title} as CSV`} onClick={() => void csv()}><Download size={13} aria-hidden="true" /></Tool>
          </>
        )}
        {from && <Tool label={`Where ${title} comes from`} onClick={() => setOpen("origin")}><Database size={13} aria-hidden="true" /></Tool>}
        <Tool label={`Copy ${title} as a picture`} onClick={() => void picture()}><Picture size={13} aria-hidden="true" /></Tool>
      </div>
      {open === "origin" && from && (
        <div className="bbd-numbers" role="region" aria-label={`Where ${title} comes from`}>
          <div className="bbd-numbers-head">
            <span>Where it comes from</span>
            <button type="button" className="bbd-tool" ref={close} aria-label="Close" data-tip="Close" onClick={shut}><X size={13} aria-hidden="true" /></button>
          </div>
          <div className="bbd-numbers-body text-xs" tabIndex={0} role="group" aria-label="Sources">
            <Origins names={from(written)} />
          </div>
        </div>
      )}
      {open === "numbers" && numbers && (
        <div className="bbd-numbers" role="region" aria-label={`Numbers of ${title}`}>
          <div className="bbd-numbers-head">
            <span>{numbers.rows.length > SHOWN ? `First ${SHOWN} of ${numbers.rows.length} rows` : `${numbers.rows.length} rows`}</span>
            <button type="button" className="bbd-tool" ref={close} aria-label="Close the numbers" data-tip="Close the numbers" onClick={shut}><X size={13} aria-hidden="true" /></button>
          </div>
          <div className="bbd-numbers-body" tabIndex={0} role="group" aria-label="Rows">
            <table>
              <thead>
                <tr>{numbers.columns.map((name, i) => <th key={i} scope="col" data-number={typeof numbers.rows[0]![i] === "number" ? "" : undefined}>{name}</th>)}</tr>
              </thead>
              <tbody>
                {numbers.rows.slice(0, SHOWN).map((row, i) => (
                  <tr key={i}>{row.map((value, k) => <td key={k} data-number={typeof value === "number" ? "" : undefined}>{cellText(value) || "—"}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
