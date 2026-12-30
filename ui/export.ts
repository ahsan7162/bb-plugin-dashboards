// A dashboard as a static web page: a copy of its rendered markup with the page's styles, for keeping or
// sending on. Nothing in it runs or loads from elsewhere: no script, no frame, no remote image, font or
// stylesheet, and a Content-Security-Policy that blocks them all again should anything slip through.
// shortcut: a canvas is copied blank and a Frame becomes a note (no library component draws on a canvas
// today); draw them as images if a component ever needs it.

/**
 * On paper (printing the page, or saving it as PDF): every card is drawn at once and in its colours, none is cut by
 * a page's end where it fits on one, a title stays with what follows it, and what scrolls shows in full.
 */
const PRINT = `
@page { margin: 12mm; }
@media print {
  body { padding: 0 !important; }
  *, ::before, ::after { animation: none !important; transition: none !important; content-visibility: visible !important; box-shadow: none !important; print-color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }
  .openui-dashboard-card, .openui-dashboard-kpis, tr { break-inside: avoid; }
  h1, h2, h3, .openui-dashboard-section-head { break-after: avoid; }
  .openui-dashboard-filterbar { position: static !important; }
  .openui-dashboard-scroll-body { flex: 1 1 auto !important; max-height: none !important; overflow: visible !important; padding-bottom: 0 !important; }
  .openui-dashboard-scroll-fade, .openui-dashboard-scroll-step { display: none !important; }
}`;
const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";
const REMOTE_URL = /url\(\s*(?!['"]?data:)[^)]*\)/gi;
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[c]};`);
const isData = (value: string | null) => value === null || value.trim().toLowerCase().startsWith("data:");

/** The page's own style rules, without fonts, imports or anything that loads from a remote address. */
export function styles(doc: Document): string {
  const rules: string[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        if (rule.constructor.name === "CSSFontFaceRule" || rule.constructor.name === "CSSImportRule") continue;
        rules.push(rule.cssText.replace(REMOTE_URL, "none"));
      }
    } catch {
      // a stylesheet from another origin cannot be read; its rules stay out
    }
  }
  return rules.join("\n").replaceAll("</style", "<\\/style");
}

/** The custom properties `el` sees, written onto it, for engines that list them in its computed style. */
function variables(el: HTMLElement, doc: Document): string {
  const computed = doc.defaultView?.getComputedStyle(el);
  if (!computed) return "";
  const names = Array.from({ length: computed.length }, (_, i) => computed.item(i)).filter((name) => name.startsWith("--"));
  return names.map((name) => `${name}: ${computed.getPropertyValue(name).replace(REMOTE_URL, "none")};`).join(" ");
}

/** A copy of `view` that holds nothing that runs or loads, with the variables it sees written onto it. */
export function cleaned(view: HTMLElement, doc: Document = document): HTMLElement {
  const copy = view.cloneNode(true) as HTMLElement;
  for (const frame of Array.from(copy.querySelectorAll("iframe, object, embed"))) {
    const p = doc.createElement("p");
    p.textContent = "[Free content (a Frame) is not included in a snapshot.]";
    frame.replaceWith(p);
  }
  for (const el of Array.from(copy.querySelectorAll("script, link, base, meta, video, audio, source, .bbd-tools"))) el.remove();
  for (const el of Array.from(copy.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const url = ["src", "srcset", "poster", "xlink:href"].includes(name) || (name === "href" && el.tagName.toLowerCase() === "image");
      if (name.startsWith("on") || name === "inert" || (url && !isData(attr.value)) || (name === "href" && /^\s*javascript:/i.test(attr.value))) el.removeAttribute(attr.name);
      else if (name === "style") el.setAttribute("style", attr.value.replace(REMOTE_URL, "none"));
    }
  }
  copy.setAttribute("style", [copy.getAttribute("style"), variables(view, doc)].filter(Boolean).join("; "));
  return copy;
}

/** The whole page, as text: `view` copied with its styles under `heading` and a `note` line. */
export function snapshotHtml(view: HTMLElement, heading: string, note: string, doc: Document = document): string {
  const copy = cleaned(view, doc);
  const html = doc.documentElement;
  const htmlClass = html.getAttribute("class") ?? "";
  const htmlStyle = (html.getAttribute("style") ?? "").replace(REMOTE_URL, "none");
  return [
    "<!doctype html>",
    `<html lang="${escape(html.lang || "en")}" class="${escape(htmlClass)}" style="${escape(htmlStyle)}">`,
    `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(heading)}</title>`,
    `<style>${styles(doc)}${PRINT}</style></head>`,
    `<body class="${escape(doc.body.getAttribute("class") ?? "")}" style="padding: 16px; background: var(--background); color: var(--foreground)">`,
    `<h1 style="font-size: 16px; margin: 0 0 4px">${escape(heading)}</h1><p style="font-size: 12px; margin: 0 0 12px; opacity: 0.7">${escape(note)}</p>`,
    copy.outerHTML,
    "</body></html>",
  ].join("\n");
}

/** A title as part of a file name: letters, digits and dashes. */
export const slug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "dashboard";
export const fileName = (title: string, version: number) => `${slug(title)}-v${version}.html`;
