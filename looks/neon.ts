import type { Look } from ".";

export default {
  name: "neon",
  title: "Neon grid",
  style: "Neon control room",
  about: "A city's power by district, with a map you can pick from.",
  program: `root = Dashboard([grid])
$sector = "S-06"
grid = Section("", [Box("hud", [head, loadPanel, hexPanel, reactorPanel, alertPanel])])
head = Box("head", [Box("glitch", [Text("g1", "NEON//GRID"), Text("g2", "NEON//GRID"), Text("g3", "NEON//GRID")]), Box("tag", [Text("blink", "LIVE"), Text("sub", "CITY POWER · SECTOR 7 · 23:58")]), Box("big", [Text("bignum", 87), Text("bigu", "% grid load")])])
loadPanel = Box("panel load", [Text("ptitle", "// DISTRICT LOAD"), Box("rows", @Each(districts, "d", Box("row", [Text("dname", d.name), Box("track", [Box("led", [], null, null, {p: d.p, c: d.c})]), Text("dp", d.p + "%")], null, null, {c: d.c})))])
hexPanel = Box("panel hexp", [Text("ptitle", "// SECTOR MAP · PICK ONE"), Box("hexes", @Each(sectors, "s", Box("hex", [Text("hid", s.id), Text("hp", s.p + "%")], $sector, s.id, {c: s.c}))), Box("readout", [Text("rk", sel.id), Text("rv", sel.mw + " MW"), Text("rv", sel.nodes + " nodes"), Text("rv", sel.temp + "°C core")])])
reactorPanel = Box("panel reactor", [Text("ptitle", "// REACTOR 2"), Box("core", [Box("corein", [Text("gw", "1.18"), Text("gwu", "GW")])], null, null, {p: 78}), Box("stats", [Text("stat", "FUEL 64%"), Text("stat", "COOLANT OK"), Text("stat", "UPTIME 412D")])])
alertPanel = Box("panel alerts", [Text("ptitle", "// EVENT LOG"), Box("log", @Each(alerts, "a", Box("line", [Text("lt", a.t), Text("ll", a.lvl), Text("lm", a.msg)], null, null, {c: a.c})))])
sel = @First(@Filter(sectors, "id", "==", $sector == null ? "S-06" : $sector))
districts = [{name: "HARBOUR", p: 94, c: "#ff2bd6"}, {name: "OLD TOWN", p: 81, c: "#f5ff00"}, {name: "LAGOON", p: 47, c: "#00f0ff"}, {name: "FOUNDRY", p: 72, c: "#00f0ff"}, {name: "SOUTH GATE", p: 88, c: "#f5ff00"}, {name: "HILLSIDE", p: 63, c: "#00f0ff"}, {name: "CENTRAL", p: 97, c: "#ff2bd6"}, {name: "DRY LAKE", p: 29, c: "#00f0ff"}]
sectors = [{id: "S-01", p: 62, c: "#00f0ff", mw: 211, nodes: 40, temp: 53}, {id: "S-02", p: 81, c: "#f5ff00", mw: 275, nodes: 47, temp: 58}, {id: "S-03", p: 94, c: "#ff2bd6", mw: 320, nodes: 54, temp: 61}, {id: "S-04", p: 47, c: "#00f0ff", mw: 160, nodes: 61, temp: 49}, {id: "S-05", p: 73, c: "#00f0ff", mw: 248, nodes: 45, temp: 56}, {id: "S-06", p: 99, c: "#ff2bd6", mw: 337, nodes: 52, temp: 62}, {id: "S-07", p: 58, c: "#00f0ff", mw: 197, nodes: 59, temp: 52}, {id: "S-08", p: 88, c: "#f5ff00", mw: 299, nodes: 43, temp: 60}, {id: "S-09", p: 66, c: "#00f0ff", mw: 224, nodes: 50, temp: 54}, {id: "S-10", p: 35, c: "#00f0ff", mw: 119, nodes: 57, temp: 46}, {id: "S-11", p: 77, c: "#f5ff00", mw: 262, nodes: 41, temp: 57}, {id: "S-12", p: 91, c: "#ff2bd6", mw: 309, nodes: 48, temp: 60}, {id: "S-13", p: 54, c: "#00f0ff", mw: 184, nodes: 55, temp: 51}, {id: "S-14", p: 69, c: "#00f0ff", mw: 235, nodes: 62, temp: 55}, {id: "S-15", p: 84, c: "#f5ff00", mw: 286, nodes: 46, temp: 59}]
alerts = [{t: "23:58:41", lvl: "CRIT", msg: "CENTRAL feeder 3 at 97% — shedding non-critical load", c: "#ff2bd6"}, {t: "23:57:02", lvl: "WARN", msg: "HARBOUR transformer T-12 thermal 81°C", c: "#f5ff00"}, {t: "23:55:19", lvl: "INFO", msg: "Reactor 2 output stable at 1.18 GW", c: "#00f0ff"}, {t: "23:51:44", lvl: "WARN", msg: "SOUTH GATE demand spike +14%", c: "#f5ff00"}, {t: "23:49:10", lvl: "INFO", msg: "DRY LAKE solar farm offline for the night", c: "#00f0ff"}]`,
  theme: {
    ...{"mode": "dark", "font": "jetbrains-mono", "display": {"font": "archivo"}, "light": {"page": "transparent", "ink": "#e8f9ff", "inkSecondary": "#9ff7ff", "inkMuted": "#6fb7c4", "surface": "#0b0220", "accent": "#00f0ff", "accentInk": "#07010f", "border": "#1f3550"}},
    css: `:scope{position:relative;color:#e8f9ff;background:linear-gradient(180deg,#07010f 0,#0b0220 60%,#16002b 100%);border-radius:2px;overflow:hidden}
:scope::before{content:'';position:absolute;inset:0;z-index:2;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.28) 0 1px,transparent 1px 3px)}
:scope::after{content:'';position:absolute;left:-20%;right:-20%;bottom:-6%;height:46%;pointer-events:none;background:linear-gradient(rgba(255,43,214,.9) 2px,transparent 2px) 0 0/100% 30px,linear-gradient(90deg,rgba(0,240,255,.8) 2px,transparent 2px) 0 0/56px 100%;transform:perspective(300px) rotateX(55deg);transform-origin:50% 100%;mask:linear-gradient(transparent,#000 60%);opacity:.9}
.bbu-hud{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr) minmax(0,.9fr);grid-template-areas:'head head head' 'load hex reactor' 'alerts alerts alerts';gap:16px;align-items:stretch;padding:24px 24px 120px}
@container openui-dashboard (max-width: 900px){.bbu-hud{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:'head head' 'load hex' 'reactor alerts'}}
@container openui-dashboard (max-width: 560px){.bbu-hud{grid-template-columns:minmax(0,1fr);grid-template-areas:'head' 'load' 'hex' 'reactor' 'alerts'}}
.bbu-head{grid-area:head;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:'glitch big' 'tag big';align-items:end;gap:6px 20px;border-bottom:1px solid rgba(0,240,255,.4);padding-bottom:14px}
.bbu-glitch{grid-area:glitch;position:relative;font-family:var(--bbd-df);font-weight:900;font-stretch:125%;font-size:clamp(44px,8cqi,92px);line-height:.85;letter-spacing:-.02em}
.bbu-g1{position:relative;color:#fff;text-shadow:0 0 18px rgba(0,240,255,.6)}
.bbu-g2,.bbu-g3{position:absolute;left:0;top:0;mix-blend-mode:screen}
.bbu-g2{color:#ff2bd6;clip-path:polygon(0 12%,100% 12%,100% 38%,0 38%);translate:-5px 0;animation:glitch 1.3s steps(2,end) 3}
.bbu-g3{color:#00f0ff;clip-path:polygon(0 58%,100% 58%,100% 80%,0 80%);translate:6px 0;animation:glitch 1.1s steps(2,end) 3 reverse}
.bbu-tag{grid-area:tag;display:flex;align-items:center;gap:12px;font-size:12px;letter-spacing:.18em}
.bbu-blink{padding:2px 8px;background:#ff2bd6;color:#07010f;font-weight:800;animation:blink 1s steps(2,start) 4}
.bbu-sub{color:#7ef9ff}
.bbu-big{grid-area:big;display:flex;flex-direction:column;align-items:flex-end;padding:10px 16px;border:1px solid #f5ff00;clip-path:polygon(14px 0,100% 0,100% calc(100% - 14px),calc(100% - 14px) 100%,0 100%,0 14px);background:rgba(245,255,0,.06)}
.bbu-bignum{font-family:var(--bbd-df);font-weight:900;font-stretch:125%;font-size:64px;line-height:.9;color:#f5ff00;text-shadow:0 0 22px rgba(245,255,0,.7)}
.bbu-bigu{font-size:11px;letter-spacing:.2em;color:#f5ff00}
.bbu-panel{position:relative;padding:16px;background:linear-gradient(135deg,rgba(0,240,255,.08),rgba(255,43,214,.05));border:1px solid rgba(0,240,255,.45);clip-path:polygon(0 0,calc(100% - 18px) 0,100% 18px,100% 100%,18px 100%,0 calc(100% - 18px));display:flex;flex-direction:column;gap:12px;animation:boot .6s steps(6,end) both}
.bbu-load{grid-area:load}
.bbu-hexp{grid-area:hex}
.bbu-reactor{grid-area:reactor}
.bbu-alerts{grid-area:alerts}
.bbu-ptitle{font-size:11.5px;letter-spacing:.22em;color:#00f0ff;text-shadow:0 0 8px rgba(0,240,255,.8)}
.bbu-rows{display:flex;flex-direction:column;gap:10px}
.bbu-row{display:grid;grid-template-columns:120px minmax(0,1fr) 44px;align-items:center;gap:10px;font-size:12px;letter-spacing:.08em}
.bbu-dp{text-align:right;color:var(--c);text-shadow:0 0 8px var(--c)}
.bbu-track{height:14px;background:repeating-linear-gradient(90deg,rgba(255,255,255,.08) 0 8px,transparent 8px 11px)}
.bbu-led{height:100%;width:calc(var(--p) * 1%);background:repeating-linear-gradient(90deg,var(--c) 0 8px,transparent 8px 11px);filter:drop-shadow(0 0 6px var(--c));transform-origin:left;animation:fill 1.1s steps(18,end) both}
.bbu-hexes{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;padding:4px 10% 0 0}
.bbu-hex{aspect-ratio:1/1.08;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%);background:linear-gradient(160deg,var(--c),rgba(0,0,0,.6));opacity:.55;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;color:#07010f;font-weight:800;transition:opacity .15s}
.bbu-hex:nth-child(n+6):nth-child(-n+10){translate:calc(50% + 2px) -22%}
.bbu-hex:nth-child(n+11){translate:0 -44%}
.bbu-hexes{margin-bottom:-12%}
.bbu-hex:hover{opacity:.85}
.bbu-hex[data-picked]{opacity:1;filter:drop-shadow(0 0 10px var(--c))}
.bbu-hid{font-size:10px;letter-spacing:.06em}
.bbu-hp{font-size:13px}
.bbu-readout{display:flex;flex-wrap:wrap;gap:8px;font-size:12px}
.bbu-rk{padding:3px 10px;background:#00f0ff;color:#07010f;font-weight:800}
.bbu-rv{padding:3px 10px;border:1px solid rgba(0,240,255,.5);color:#7ef9ff}
.bbu-core{position:relative;width:170px;height:170px;align-self:center;border-radius:50%;background:conic-gradient(#ff2bd6 0,#00f0ff calc(var(--p) * 3.6deg),rgba(255,255,255,.08) 0);mask:radial-gradient(circle,transparent 60%,#000 61%);animation:spin 2.5s cubic-bezier(.2,.8,.2,1) both}
.bbu-corein{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.bbu-reactor{align-items:stretch}
.bbu-gw{font-family:var(--bbd-df);font-weight:900;font-size:44px;line-height:1;color:#fff;text-shadow:0 0 16px #ff2bd6}
.bbu-gwu{font-size:11px;letter-spacing:.3em;color:#ff2bd6}
.bbu-stats{display:flex;justify-content:space-between;gap:6px;font-size:11px;letter-spacing:.1em;color:#7ef9ff}
.bbu-log{display:flex;flex-direction:column;gap:7px;font-size:11.5px}
.bbu-line{display:grid;grid-template-columns:62px 40px minmax(0,1fr);gap:8px;align-items:baseline;border-left:2px solid var(--c);padding-left:8px}
.bbu-lt{opacity:.6}
.bbu-ll{color:var(--c);font-weight:800;text-shadow:0 0 6px var(--c)}
.bbu-lm{line-height:1.35}
@keyframes glitch{0%{translate:-5px 0}50%{translate:4px -1px}100%{translate:-2px 1px}}
@keyframes blink{50%{opacity:0}}
@keyframes boot{from{opacity:0;filter:brightness(3)}}
@keyframes fill{from{scale:0 1}}
@keyframes spin{from{rotate:-200deg;opacity:0}}
@container openui-dashboard (max-width: 560px){.bbu-head{grid-template-columns:minmax(0,1fr);grid-template-areas:'glitch' 'tag' 'big'}
.bbu-big{flex-direction:row;align-items:baseline;gap:12px;justify-self:start}
.bbu-bignum{font-size:46px}
.bbu-glitch{font-size:9.4cqi}}`,
  },
} satisfies Look;
