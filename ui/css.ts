// A dashboard's own CSS (theme.css), made safe to put into bb's document. The server refuses anything that can
// load or escape first (server/theme.ts); here, the second line: the browser parses the CSS on its own (a stray
// "}" cannot end anything), only style rules, @media, @container, @supports and @keyframes survive, keyframes
// are renamed per dashboard, and every rule goes inside @scope of the dashboard's content element, which the
// panel contains (contain: paint) so nothing paints over bb. Under reduced motion it animates nothing.
import { useCallback, useEffect, useInsertionEffect, useRef } from "react";
import { partsCss, type PartStyles } from "../parts";

const scopeOf = (id: string) => `@scope ([data-bbd-css="${id}"])`;
const has = (name: string) => typeof (globalThis as Record<string, unknown>)[name] === "function";
const isA = (rule: CSSRule, name: string) => has(name) && rule instanceof ((globalThis as unknown as Record<string, new () => CSSRule>)[name] as new () => CSSRule);

/** The CSS as it goes into the document, or "" when nothing safe is left. */
export function scopedCss(css: string, id: string): string {
  if (!/^[0-9a-f]{12}$/.test(id) || typeof CSSStyleSheet !== "function") return "";
  const sheet = new CSSStyleSheet();
  try {
    sheet.replaceSync(css); // ignores @import; a syntax error drops only its own rule
  } catch {
    return "";
  }
  // Every keyframes name, at any depth, so the animations that use them follow the rename.
  const names = new Set<string>();
  const collect = (rules: CSSRuleList): void =>
    Array.from(rules).forEach((rule) => (isA(rule, "CSSKeyframesRule") ? names.add((rule as CSSKeyframesRule).name) : "cssRules" in rule && collect((rule as CSSGroupingRule).cssRules)));
  collect(sheet.cssRules);
  const own = (name: string) => `bbu-${id}-${name}`;
  const renamed = (name: string) => (names.has(name) ? own(name) : name);
  const rename = (rule: CSSRule) => {
    if (!isA(rule, "CSSStyleRule")) return;
    const style = (rule as CSSStyleRule).style;
    const animation = style.getPropertyValue("animation-name");
    if (animation) style.setProperty("animation-name", animation.split(",").map((n) => renamed(n.trim())).join(", "));
    Array.from((rule as CSSStyleRule).cssRules ?? []).forEach(rename); // CSS nesting
  };
  const keyframes: string[] = [];
  const walk = (rules: CSSRuleList): string =>
    Array.from(rules)
      .map((rule) => {
        if (isA(rule, "CSSStyleRule")) {
          rename(rule);
          return rule.cssText;
        }
        if (isA(rule, "CSSMediaRule")) return `@media ${(rule as CSSMediaRule).conditionText}{${walk((rule as CSSMediaRule).cssRules)}}`;
        if (isA(rule, "CSSSupportsRule")) return `@supports ${(rule as CSSSupportsRule).conditionText}{${walk((rule as CSSSupportsRule).cssRules)}}`;
        if (isA(rule, "CSSContainerRule")) return `@container ${(rule as CSSConditionRule).conditionText}{${walk((rule as CSSConditionRule).cssRules)}}`;
        if (isA(rule, "CSSKeyframesRule")) {
          const frames = rule as CSSKeyframesRule;
          keyframes.push(`@keyframes ${own(frames.name)}{${Array.from(frames.cssRules).map((k) => k.cssText).join("")}}`);
        }
        return ""; // @font-face, @import, @layer, @property, @page and the rest: dropped
      })
      .join("");
  const body = walk(sheet.cssRules);
  const out = `${keyframes.join("")}${scopeOf(id)}{${body}}@media (prefers-reduced-motion: reduce){${scopeOf(id)}{*,*::before,*::after{animation:none!important;transition:none!important}}}`;
  // The parser has undone any escape: whatever could load is refused here once more, all or nothing.
  return /url\s*\(|image-set\s*\(|image\s*\(|src\s*\(|<|\\/i.test(out) ? "" : out;
}

/** Puts a dashboard's CSS into the document while its view is shown. */
export function useDashboardCss(id: string, css: string | undefined) {
  useEffect(() => {
    if (!css) return;
    const text = scopedCss(css, id);
    if (!text) return;
    const style = document.createElement("style");
    style.dataset.bbdCssFor = id;
    style.textContent = text;
    document.head.append(style);
    return () => style.remove();
  }, [id, css]);
}

/**
 * The style sheet of theme.parts, for the content that carries data-bbd-parts={scope}. Gives what shows other styles at
 * once, without drawing the dashboard again: a part follows the pointer while it is dragged (ui/restyle.tsx).
 */
export function usePartsCss(scope: string, parts: PartStyles | undefined): (parts: PartStyles | undefined) => void {
  const style = useRef<HTMLStyleElement>(null);
  const show = useCallback((next: PartStyles | undefined) => void (style.current!.textContent = next && Object.keys(next).length > 0 ? partsCss(next, scope) : ""), [scope]);
  // Insertion effects: the sheet is there before Edit mode measures the parts.
  useInsertionEffect(() => {
    const el = document.createElement("style");
    el.dataset.bbdPartsFor = scope;
    style.current = document.head.appendChild(el);
    return () => el.remove();
  }, [scope]);
  useInsertionEffect(() => show(parts), [show, parts]);
  return show;
}
