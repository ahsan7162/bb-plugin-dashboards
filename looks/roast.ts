import type { Look } from ".";

export default {
  name: "roast",
  title: "Roast week",
  style: "Bauhaus poster",
  about: "A coffee roaster's week in circles, squares and one big number.",
  program: `root = Dashboard([board])
$origin = "Ethiopia"
board = Section("", [Box("bauhaus", [poster, originsPanel, curvePanel, beansPanel])])
poster = Box("poster", [Box("disc", [Text("kg", 689), Text("kgl", "kg roasted")]), Box("moon", []), Box("bar1", []), Box("pyramid", []), Box("titlebox", [Text("t1", "Roast"), Text("t2", "week 50"), Text("t3", "Harbour Roasters · 6 origins · 38 batches")])])
originsPanel = Box("panel origins", [Text("h", "Origins · pick a shape"), Box("shapes", @Each(origins, "o", Box("shape " + o.shape, [Text("sn", o.name), Text("sk", o.kg + " kg")], $origin, o.name, {c: o.c, s: o.s}))), Text("picked", o2.name + ": " + o2.kg + " kg, " + @Round(o2.kg / 689 * 100, 0) + "% of the week")])
curvePanel = Box("panel curve", [Text("h", "Roast curve · batch 31"), Box("cols", @Each(curve, "k", Box("colw", [Box("col", [], null, null, {p: k.p, c: k.c}), Text("cm", k.m)]))), Text("small", "Bean temperature °C per minute · first crack at 9:40")])
beansPanel = Box("panel beans", [Text("h", "On the bar"), Box("list", @Each(beans, "b", Box("bean", [Box("mark", [], null, null, {c: b.c}), Box("bt", [Text("bn", b.name), Text("bnotes", b.notes)]), Text("br", b.roast)])))])
o2 = @First(@Filter(origins, "name", "==", $origin == null ? "Ethiopia" : $origin))
origins = [{name: "Ethiopia", kg: 184, shape: "circle", c: "#d7261e", s: 160}, {name: "Colombia", kg: 152, shape: "half", c: "#1f4e9c", s: 152}, {name: "Brazil", kg: 131, shape: "square", c: "#f2b705", s: 146}, {name: "Kenya", kg: 96, shape: "quarter", c: "#141414", s: 135}, {name: "Guatemala", kg: 74, shape: "tri", c: "#d7261e", s: 127}, {name: "Sumatra", kg: 52, shape: "half", c: "#f2b705", s: 118}]
curve = [{m: 1, t: 182, p: 52, c: "#d7261e"}, {m: 2, t: 160, p: 25, c: "#1f4e9c"}, {m: 3, t: 148, p: 10, c: "#f2b705"}, {m: 4, t: 152, p: 15, c: "#d7261e"}, {m: 5, t: 161, p: 26, c: "#1f4e9c"}, {m: 6, t: 172, p: 40, c: "#f2b705"}, {m: 7, t: 183, p: 54, c: "#d7261e"}, {m: 8, t: 193, p: 66, c: "#1f4e9c"}, {m: 9, t: 201, p: 76, c: "#f2b705"}, {m: 10, t: 208, p: 85, c: "#d7261e"}, {m: 11, t: 213, p: 91, c: "#1f4e9c"}, {m: 12, t: 217, p: 96, c: "#f2b705"}]
beans = [{name: "Yirgacheffe Kochere", roast: "light", notes: "Bergamot, peach", c: "#d7261e"}, {name: "Huila Pink Bourbon", roast: "medium", notes: "Red apple, cocoa", c: "#1f4e9c"}, {name: "Cerrado Natural", roast: "medium-dark", notes: "Hazelnut, molasses", c: "#f2b705"}, {name: "Nyeri AA", roast: "light", notes: "Blackcurrant, lime", c: "#141414"}]`,
  theme: {
    ...{"mode": "light", "font": "grotesk", "display": {"font": "bricolage"}, "light": {"page": "transparent", "ink": "#141414", "inkSecondary": "#3d3a33", "inkMuted": "#6d675a", "surface": "#efe6d2", "accent": "#d7261e", "accentInk": "#efe6d2", "border": "#141414"}},
    css: `:scope{color:#141414;background:#efe6d2;border-radius:0}
.bbu-bauhaus{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);grid-template-areas:'poster origins' 'curve beans';gap:24px;padding:26px}
@container openui-dashboard (max-width: 760px){.bbu-bauhaus{grid-template-columns:minmax(0,1fr);grid-template-areas:'poster' 'origins' 'curve' 'beans';padding:16px}}
.bbu-poster{grid-area:poster;position:relative;min-height:380px;background:#efe6d2;border:4px solid #141414;overflow:hidden}
.bbu-disc{position:absolute;left:8%;top:10%;width:min(58%,250px);aspect-ratio:1;border-radius:50%;background:#d7261e;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#efe6d2;z-index:2;animation:pop .9s cubic-bezier(.3,1.4,.5,1) both}
.bbu-kg{font-family:var(--bbd-df);font-weight:800;font-size:clamp(54px,9cqi,92px);line-height:.85}
.bbu-kgl{font-weight:700;font-size:14px;letter-spacing:.04em}
.bbu-moon{position:absolute;right:-6%;top:-14%;width:52%;aspect-ratio:1;border-radius:50%;background:#1f4e9c;clip-path:inset(0 0 50% 0);rotate:-90deg;animation:pop 1s .1s cubic-bezier(.3,1.4,.5,1) both}
.bbu-bar1{position:absolute;left:0;right:0;bottom:30%;height:22px;background:#141414;rotate:-8deg;transform-origin:left;animation:sweep .9s .2s cubic-bezier(.2,.8,.2,1) both}
.bbu-pyramid{position:absolute;right:8%;bottom:6%;width:34%;aspect-ratio:1;background:#f2b705;clip-path:polygon(50% 0,100% 100%,0 100%);animation:pop 1s .3s cubic-bezier(.3,1.4,.5,1) both}
.bbu-titlebox{position:absolute;left:6%;bottom:6%;z-index:3;display:flex;flex-direction:column;gap:2px;max-width:55%}
.bbu-t1{font-family:var(--bbd-df);font-weight:800;font-size:clamp(48px,8cqi,78px);line-height:.85;letter-spacing:-.03em}
.bbu-t2{font-family:var(--bbd-df);font-weight:800;font-size:28px;line-height:1;color:#1f4e9c}
.bbu-t3{font-size:12px;font-weight:600;margin-top:6px}
.bbu-panel{display:flex;flex-direction:column;gap:14px;padding:16px;border:4px solid #141414;background:#f6eedd;animation:rise .8s cubic-bezier(.2,.8,.2,1) both}
.bbu-origins{grid-area:origins}
.bbu-curve{grid-area:curve}
.bbu-beans{grid-area:beans}
.bbu-h{font-family:var(--bbd-df);font-weight:800;font-size:20px;letter-spacing:-.01em}
.bbu-shapes{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:center;gap:14px}
.bbu-shape{width:calc(var(--s) * 1px);height:calc(var(--s) * 1px);background:var(--c);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#efe6d2;cursor:pointer;transition:scale .2s,outline-color .2s;outline:4px solid transparent;outline-offset:4px}
.bbu-shape:hover{scale:1.05}
.bbu-shape[data-picked]{outline-color:#141414}
.bbu-circle{border-radius:50%}
.bbu-half{border-radius:999px 999px 0 0;height:calc(var(--s) * .55px);justify-content:flex-end;padding-bottom:6px}
.bbu-quarter{border-radius:100% 0 0 0;align-items:flex-end;justify-content:flex-end;padding:0 10px 8px 0}
.bbu-square{color:#141414}
.bbu-tri{clip-path:polygon(50% 0,100% 100%,0 100%);justify-content:flex-end;padding-bottom:8px}
.bbu-sn{font-weight:800;font-size:13px}
.bbu-sk{font-size:11.5px;font-weight:600}
.bbu-picked{font-weight:700;font-size:14px;border-top:4px solid #141414;padding-top:8px}
.bbu-cols{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));align-items:end;gap:6px;height:170px}
.bbu-colw{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;height:100%}
.bbu-col{width:100%;height:calc(var(--p) * 1%);background:var(--c);border-radius:999px 999px 0 0;transform-origin:bottom;animation:up .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-cm{font-size:11px;font-weight:700}
.bbu-small{font-size:12px;font-weight:600}
.bbu-list{display:flex;flex-direction:column;gap:10px}
.bbu-bean{display:grid;grid-template-columns:28px minmax(0,1fr) auto;align-items:center;gap:12px;padding-bottom:10px;border-bottom:2px solid #141414}
.bbu-mark{width:28px;height:28px;background:var(--c);border-radius:50% 0 50% 50%}
.bbu-bt{display:flex;flex-direction:column}
.bbu-bn{font-weight:800}
.bbu-bnotes{font-size:12.5px}
.bbu-br{font-size:11px;font-weight:800;padding:3px 8px;background:#141414;color:#efe6d2}
@keyframes pop{from{scale:0}}
@keyframes sweep{from{scale:0 1}}
@keyframes rise{from{opacity:0;translate:0 16px}}
@keyframes up{from{scale:1 0}}
@container openui-dashboard (max-width: 760px){.bbu-bar1{bottom:44%;height:16px}
.bbu-disc{top:5%;width:min(50%,200px)}}`,
  },
} satisfies Look;
