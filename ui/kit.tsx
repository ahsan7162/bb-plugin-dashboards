// The plugin's own controls, looks in ui/chrome.css: a popup under its button, one of a few (Track), a list (Picker), a
// number, the tips that name a button, and what is shown when there is nothing. bb runs the chat card and the home
// section when it starts, so those take the classes alone and never this file.
import { CircleAlert, Info, Minus, Plus, type LucideIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `words` in a small tip on hover and keyboard focus (Tips), and as the control's description: for what its name leaves out. */
export const tip = (words: string) => ({ "data-tip": words, "aria-description": words });

/** For the ref of what opens over the page: React takes it away at once, so what leaves softly is a copy of it. */
export function leaves(el: HTMLElement | null) {
  return () => {
    if (!el?.animate || !el.isConnected || el.offsetHeight === 0 || still()) return;
    const copy = el.cloneNode(true) as HTMLElement;
    for (const one of [copy, ...Array.from(copy.querySelectorAll("[id], [name]"))]) for (const name of ["id", "name", "role"]) one.removeAttribute(name);
    copy.inert = true;
    copy.ariaHidden = "true";
    copy.style.animation = "none"; // or it would come in again
    el.after(copy);
    const away = () => copy.remove();
    copy.animate([{ opacity: 1 }, { opacity: 0, scale: el.classList.contains("bbd-ui-pop") ? "0.97" : "1" }], { duration: 120, easing: "ease-out" }).finished.then(away, away);
  };
}

/** A popup hangs from its button's right edge, which in a narrow panel is near the left one: it moves back into its header, and grows out of its button either way. */
function hang(pop: HTMLElement | null) {
  const button = pop?.previousElementSibling?.getBoundingClientRect();
  const header = pop?.closest("header")?.getBoundingClientRect();
  if (!pop || !button || !header) return;
  // Its own box cannot be asked for: it is on its way in, and smaller than it will be.
  const left = pop.dataset.side === "left" ? button.left : Math.max(header.left, button.right - pop.offsetWidth);
  if (pop.dataset.side !== "left") pop.style.right = `${button.right - left - pop.offsetWidth}px`;
  pop.style.transformOrigin = `${button.left + button.width / 2 - left}px 0`;
  return leaves(pop);
}

/** A button and what it opens. A press outside or Escape closes it. */
export function Pop({ button, name, side = "right", onOpen, className = "", children }: {
  /** What the button takes; what is in it goes into `children`. */
  button: ComponentProps<"button"> & { "data-tip"?: string };
  /** The popup's own name. */
  name: string;
  /** The edge of the button it hangs from. */
  side?: "left" | "right";
  onOpen?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    // A dialog opened from the popup is over it, not outside it.
    const away = (e: PointerEvent) => box.current?.contains(e.target as Node) || (e.target as Element).closest?.('[aria-modal="true"]') || setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault(); // bb's own Escape (back to the app) is for when nothing of ours is open
    e.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <div ref={box} className="relative flex" onKeyDown={onKeyDown}>
      <button
        type="button"
        {...button}
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
      />
      {open && (
        <div ref={hang} id={id} role="dialog" aria-label={name} data-side={side} className={`bbd-ui-pop absolute top-full z-40 mt-1.5 ${side === "left" ? "left-0" : "right-0"} ${className}`}>
          {children}
        </div>
      )}
    </div>
  );
}

const listOpen = (select: HTMLSelectElement) => {
  try {
    return select.matches(":open");
  } catch {
    return false; // a browser without :open draws the system's list, which keeps its keys to itself
  }
};

/** A <select> in our look. While its list is open, Escape closes that list and nothing around it. */
export const Picker = ({ className = "", ...props }: ComponentProps<"select">) => <select {...props} className={`bbd-ui-picker ${className}`} onKeyDown={(e) => e.key === "Escape" && listOpen(e.currentTarget) && e.stopPropagation()} />;

/** Puts the mark (.bbd-ui-mark, the box's first child) behind what `chosen` finds in it, and slides it there when that changes. */
export function useMark<T extends HTMLElement>(chosen: string) {
  const box = useRef<T>(null);
  const place = useRef(() => {});
  place.current = () => {
    const mark = box.current?.firstElementChild as HTMLElement | null;
    const on = box.current?.querySelector<HTMLElement>(chosen);
    if (!mark) return;
    const first = mark.style.opacity !== "1";
    if (first) mark.style.transition = "none"; // it begins where it belongs
    Object.assign(mark.style, on ? { translate: `${on.offsetLeft}px 0`, width: `${on.offsetWidth}px`, opacity: "1" } : { opacity: "0" });
    if (first) requestAnimationFrame(() => (mark.style.transition = ""));
  };
  useLayoutEffect(() => place.current());
  useEffect(() => {
    if (!box.current) return;
    const sizes = new ResizeObserver(() => place.current()); // its font arrives, or the panel gets narrower
    sizes.observe(box.current);
    return () => sizes.disconnect();
  }, []);
  return box;
}

/** One of a few, side by side: radio inputs, so the arrow keys work, under a mark that slides. */
export function Track<T extends string>({ label, value, options, onChange, className = "" }: { label: string; value: T; options: { value: T; name: string; icon?: LucideIcon; bare?: true }[]; onChange: (value: T) => void; className?: string }) {
  const group = useId();
  const box = useMark<HTMLDivElement>(":scope > label:has(:checked)");
  return (
    <div ref={box} role="radiogroup" aria-label={label} className={`bbd-ui-track ${className}`}>
      <span className="bbd-ui-mark" aria-hidden="true" />
      {options.map(({ value: own, name, icon: Icon, bare }) => (
        <label key={own} data-tip={bare ? name : undefined}>
          <input type="radio" className="sr-only" name={group} aria-label={bare ? name : undefined} checked={own === value} onChange={() => onChange(own)} />
          {Icon && <Icon aria-hidden="true" />}
          {!bare && name}
        </label>
      ))}
    </div>
  );
}

/** A number to type, or to change by one with the buttons beside it; one outside the limits is taken to the nearest. */
export function NumberField({ label, less, more, value, min, max, onChange }: { label: string; less: string; more: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const take = (raw: string | number) => {
    const next = Number(raw);
    if (raw !== "" && Number.isFinite(next) && next >= min && next !== value) onChange(Math.min(max, next));
  };
  const step = (by: number) => {
    setTyped(null);
    take(Math.round(value) + by);
  };
  return (
    <span className="bbd-ui-number">
      <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label={less} data-tip={less} aria-disabled={value <= min} onClick={() => step(-1)}>
        <Minus aria-hidden="true" />
      </button>
      <input type="number" aria-label={label} data-tip={label} className="bbd-ui-field" min={min} max={max} value={typed ?? value} onChange={(e) => (setTyped(e.target.value), take(e.target.value))} onBlur={() => setTyped(null)} />
      <button type="button" className="bbd-ui-btn bbd-ui-square" aria-label={more} data-tip={more} aria-disabled={value >= max} onClick={() => step(1)}>
        <Plus aria-hidden="true" />
      </button>
    </span>
  );
}

/** A line to be read, in its place on the page; what only happened is a toast. */
export const Note = ({ bad, role = "status", children }: { bad?: boolean; role?: "status" | "alert" | "note"; children: ReactNode }) => (
  <div role={role} className="bbd-ui-note" data-tone={bad ? "bad" : undefined}>
    {bad ? <CircleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}
    <span>{children}</span>
  </div>
);

/** Nothing here: what would be, and what to do about it. */
export const None = ({ icon: Icon, title, children }: { icon: LucideIcon; title?: string; children: ReactNode }) => (
  <div role="status" className="bbd-ui-none">
    <Icon aria-hidden="true" />
    {title && <strong>{title}</strong>}
    <span className="max-w-xl">{children}</span>
  </div>
);

/** --i of .bbd-ui-rise: the place of what arrives. */
export const nth = (i: number) => ({ "--i": i }) as CSSProperties;

const REST_MS = 350;

/** One tip for every [data-tip] in the element this is put in: under it after a moment, at once from one to the next, and on keyboard focus. */
export function Tips() {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const own = tip.current!;
    const root = own.parentElement!;
    if (typeof own.showPopover !== "function") return;
    let on: HTMLElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      on = null;
      if (own.matches(":popover-open")) own.hidePopover();
    };
    const show = () => {
      if (!on?.isConnected) return hide();
      own.textContent = on.dataset.tip!;
      if (!own.matches(":popover-open")) own.showPopover();
      const at = on.getBoundingClientRect();
      const left = Math.max(8, Math.min(at.left + at.width / 2 - own.offsetWidth / 2, innerWidth - own.offsetWidth - 8));
      const under = at.bottom + 6 + own.offsetHeight <= innerHeight - 4;
      own.style.left = `${left}px`;
      own.style.top = `${under ? at.bottom + 6 : at.top - 6 - own.offsetHeight}px`;
      own.style.transformOrigin = `50% ${under ? 0 : 100}%`;
    };
    const over = (e: Event) => {
      let next = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null;
      if (next && next.textContent === next.dataset.tip && next.scrollWidth <= next.clientWidth) next = null; // it is there to read, in full
      if (next === on) return;
      if (e.type === "focusin" && !next?.matches(":focus-visible")) return; // a click asks for no name
      if (e.type === "pointerover" && (e as PointerEvent).pointerType === "touch") return;
      if (root.matches(":active")) return; // nor does a drag, which also moves the focus
      const soon = own.matches(":popover-open");
      clearTimeout(timer);
      on = next;
      if (!next) hide();
      else if (soon) show();
      else timer = setTimeout(show, REST_MS);
    };
    const events = { pointerover: over, focusin: over, pointerleave: hide, pointerdown: hide, focusout: hide, keydown: hide };
    for (const [type, listener] of Object.entries(events)) root.addEventListener(type, listener);
    document.addEventListener("scroll", hide, true);
    return () => {
      hide();
      for (const [type, listener] of Object.entries(events)) root.removeEventListener(type, listener);
      document.removeEventListener("scroll", hide, true);
    };
  }, []);
  // The control has its name and description for who cannot see this.
  return <div ref={tip} popover="manual" aria-hidden="true" className="bbd-ui-tip" />;
}
