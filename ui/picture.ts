// One card as a PNG: its cleaned copy (ui/export.ts) with the page's styles in an SVG <foreignObject>, painted
// on a canvas. An SVG given as a data: URL that loads nothing leaves the canvas readable in Chromium, which bb
// Desktop is; elsewhere the picture may be refused, and the caller says so.
// shortcut: text uses the fonts the system has, not a bundled typeface; inline those as data: URLs if asked.
import { cleaned, styles } from "./export";

const SCALE = 2; // sharp on a high-density screen
const MARGIN = 12; // room for the card's shadow

export async function pictureOf(card: HTMLElement, doc: Document = document): Promise<Blob> {
  const { width, height } = card.getBoundingClientRect();
  const [w, h] = [Math.ceil(width) + 2 * MARGIN, Math.ceil(height) + 2 * MARGIN];
  const copy = cleaned(card, doc);
  copy.style.width = `${width}px`;
  copy.style.height = `${height}px`;
  copy.style.margin = "0";
  copy.style.animation = "none"; // an entrance would be painted at its start
  const style = doc.createElement("style");
  style.textContent = `${styles(doc)}\n*, *::before, *::after { animation: none !important; transition: none !important; }`;
  const { fontFamily, fontSize, lineHeight, color } = doc.defaultView!.getComputedStyle(card);
  // The styles find a card by what it sits in (the dashboard's root, a look), so its ancestors come too: empty, and without a box.
  let inner: Element = copy;
  for (let el = card.parentElement; el && el !== doc.documentElement; el = el.parentElement) {
    const around = doc.createElement("div");
    for (const name of el.getAttributeNames()) if (name === "class" || name.startsWith("data-")) around.setAttribute(name, el.getAttribute(name)!);
    around.style.display = "contents";
    around.append(inner);
    inner = around;
  }
  const body = doc.createElement("div");
  body.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  body.className = doc.documentElement.className; // light or dark
  body.style.cssText = `padding: ${MARGIN}px; font: ${fontSize} / ${lineHeight} ${fontFamily}; color: ${color}`;
  body.append(style, inner);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * SCALE}" height="${h * SCALE}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${new XMLSerializer().serializeToString(body)}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = doc.createElement("canvas");
  [canvas.width, canvas.height] = [w * SCALE, h * SCALE];
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture came out empty."))), "image/png"));
}
