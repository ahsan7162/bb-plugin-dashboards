import type { Look } from ".";

export default {
  name: "market",
  title: "Market desk",
  style: "Trading screen",
  about: "Prices, an order book and a watchlist, packed as tight as a dealer likes it. Made-up companies.",
  program: `root = Dashboard([desk])
$pick = "KELP"
desk = Section("", [Box("desk", [tape, quote, chartBox, book, watchBox, heat, news])])
tape = Box("tape", @Each(watch, "w", Box(w.d < 0 ? "tick dn" : "tick up", [Text("tt", w.t), Text("tp", w.px, {type: "number", decimals: 2}), Text("td", w.d, {type: "number", decimals: 1, suffix: "%"})])))
quote = Box("quote", [Box("qn", [Text("qt", sel.t), Text("qs", sel.n)]), Text("qp", sel.px, {type: "number", decimals: 2}), Box(sel.d < 0 ? "qd dn" : "qd up", [Text("arrow", sel.d < 0 ? "▼" : "▲"), Text("qv", sel.d, {type: "number", decimals: 2, suffix: "%"})]), Box("qf", [Text("fk", "Open"), Text("fv", "412.00"), Text("fk", "High"), Text("fv", "425.53"), Text("fk", "Low"), Text("fv", "399.95"), Text("fk", "Volume"), Text("fv", "1.84M")])])
chartBox = Box("panel chart", [Text("pt", "KELP · 15 min"), Candlestick(at, open, high, low, close, "number")])
book = Box("panel book", [Text("pt", "Order book"), Box("side asks", @Each(asks, "a", Box("lv", [Text("px", a.px), Text("q", a.q)], null, null, {w: a.w}))), Text("mid", "424.60"), Box("side bids", @Each(bids, "b", Box("lv", [Text("px", b.px), Text("q", b.q)], null, null, {w: b.w})))])
watchBox = Box("panel watch", [Text("pt", "Watchlist · pick one"), Box("rows", @Each(watch, "w", Box(w.d < 0 ? "row dn" : "row up", [Text("rt", w.t), Text("rn", w.n), Text("rp", w.px, {type: "number", decimals: 2}), Text("rd", w.d, {type: "number", decimals: 1, suffix: "%"})], $pick, w.t)))])
heat = Box("panel heat", [Text("pt", "Turnover today, by sector"), Treemap(sectors.name, sectors.v, "currency-compact")])
news = Box("panel news", [Text("pt", "Wire"), Box("wire", @Each(wire, "n", Box("wl", [Text("wt", n.t), Text("wm", n.m)])))])
sel = $pick == null ? @First(watch) : @First(@Filter(watch, "t", "==", $pick))
at = ["9:00", "9:15", "9:30", "9:45", "10:00", "10:15", "10:30", "10:45", "11:00", "11:15", "11:30", "11:45", "12:00", "12:15", "12:30", "12:45", "13:00", "13:15", "13:30", "13:45", "14:00", "14:15", "14:30", "14:45", "15:00", "15:15"]
open = [412.0, 408.56, 406.83, 407.48, 403.87, 407.06, 405.9, 403.51, 403.36, 403.52, 404.57, 401.71, 402.27, 410.74, 408.11, 408.44, 406.58, 411.62, 412.17, 415.12, 417.17, 419.56, 419.21, 420.44, 419.55, 421.52]
high = [412.45, 410.16, 408.8, 408.32, 408.23, 410.14, 407.26, 403.93, 404.35, 406.72, 404.78, 403.2, 410.8, 411.09, 408.89, 409.12, 412.23, 413.32, 415.27, 417.34, 420.12, 420.23, 420.69, 421.65, 423.33, 425.53]
low = [407.37, 406.75, 405.37, 403.31, 403.75, 405.55, 403.4, 403.29, 402.05, 402.68, 399.95, 401.46, 401.26, 407.32, 407.99, 405.6, 405.75, 410.9, 410.66, 414.19, 415.2, 418.6, 418.99, 419.08, 418.38, 420.68]
close = [408.56, 406.83, 407.48, 403.87, 407.06, 405.9, 403.51, 403.36, 403.52, 404.57, 401.71, 402.27, 410.74, 408.11, 408.44, 406.58, 411.62, 412.17, 415.12, 417.17, 419.56, 419.21, 420.44, 419.55, 421.52, 424.6]
asks = [{px: "424.90", q: "4,200", w: "70%"}, {px: "424.85", q: "5,800", w: "96%"}, {px: "424.80", q: "2,900", w: "48%"}, {px: "424.75", q: "1,500", w: "25%"}, {px: "424.70", q: "1,700", w: "28%"}, {px: "424.65", q: "500", w: "8%"}]
bids = [{px: "424.55", q: "1,700", w: "28%"}, {px: "424.50", q: "400", w: "6%"}, {px: "424.45", q: "2,100", w: "35%"}, {px: "424.40", q: "5,900", w: "98%"}, {px: "424.35", q: "5,500", w: "91%"}, {px: "424.30", q: "4,100", w: "68%"}]
watch = [{t: "KELP", n: "Kelp & Sons", px: 424.6, d: 3.06}, {t: "ORBT", n: "Orbit Freight", px: 88.14, d: 1.9}, {t: "FERN", n: "Fern Foods", px: 31.72, d: -0.8}, {t: "GLAS", n: "Glasswork", px: 204.5, d: 3.4}, {t: "TIDE", n: "Tidal Power", px: 57.06, d: 0.6}, {t: "MOSS", n: "Moss Mobile", px: 12.88, d: -2.7}, {t: "LUMN", n: "Lumen Labs", px: 146.3, d: 1.1}, {t: "PINE", n: "Pine Paper", px: 44.95, d: -0.3}]
sectors = [{name: "Shipping", v: 4200000}, {name: "Food", v: 3100000}, {name: "Power", v: 2600000}, {name: "Glass", v: 1900000}, {name: "Paper", v: 1200000}, {name: "Mobile", v: 900000}, {name: "Labs", v: 700000}]
wire = [{t: "15:12", m: "Kelp & Sons lifts its year forecast after a strong harvest"}, {t: "14:47", m: "Glasswork wins the harbour tower order, 40,000 panes"}, {t: "14:05", m: "Moss Mobile delays its spring phone by six weeks"}, {t: "13:30", m: "Tidal Power switches on its third turbine"}]`,
  theme: {
    mode: "dark",
    font: "jetbrains-mono",
    display: { font: "jetbrains-mono" },
    dark: { page: "transparent", surface: "#11100b", surfaceSubtle: "#1a160a", ink: "#e9e4d4", inkSecondary: "#c2b48a", inkMuted: "#8f7430", accent: "#ffb000", accentInk: "#0a0a08", border: "#2b220a", grid: "#221b08", good: "#3ddc84", bad: "#ff5a4f", series1: "#ffb000", series2: "#c98a00", series3: "#8f6a10", series4: "#e9c46a", series5: "#6b5312", series6: "#d9a441", series7: "#a67c1b", radius: "2px" },
    css: `:scope{background:#0a0a08;color:#ffb000;border-radius:6px;overflow:hidden}
.bbu-desk{display:grid;grid-template-columns:minmax(0,2.3fr) minmax(0,1fr) minmax(0,1.25fr);gap:6px;padding:8px}
.bbu-tape,.bbu-quote{grid-column:1/-1}
.bbu-tape{display:flex;gap:18px;overflow:hidden;white-space:nowrap;font-size:11.5px;padding:3px 6px 6px;border-bottom:1px solid #3a2c06}
.bbu-tick{display:flex;gap:7px}
.bbu-tt{color:#e9e4d4;font-weight:700}
.bbu-up{--d:#3ddc84}
.bbu-dn{--d:#ff5a4f}
.bbu-td,.bbu-rd,.bbu-qv,.bbu-arrow{color:var(--d)}
.bbu-quote{display:flex;align-items:center;gap:22px;flex-wrap:wrap;padding:8px 8px 10px}
.bbu-qt{display:inline-block;background:#ffb000;color:#0a0a08;font-weight:800;font-size:17px;padding:3px 9px;margin-right:10px}
.bbu-qs{color:#e9e4d4;font-size:14px}
.bbu-qp{font-size:40px;font-weight:700;letter-spacing:-.05em;line-height:1;color:#fff8e6}
.bbu-qd{display:flex;gap:7px;font-size:17px;font-weight:700}
.bbu-qf{margin-left:auto;display:grid;grid-template-columns:repeat(4,auto);gap:2px 14px;font-size:11.5px}
.bbu-fk{color:#8f7430}
.bbu-fv{color:#e9e4d4}
.bbu-panel{background:#11100b;border:1px solid #2b220a;padding:8px 10px;min-width:0;display:flex;flex-direction:column}
.bbu-pt{display:block;font-size:11px;font-weight:700;color:#ffb000;padding-bottom:7px;margin-bottom:7px;border-bottom:1px solid #2b220a}
.bbu-heat{grid-column:1/3}
.bbu-watch{grid-column:3;grid-row:3}
.bbu-side{display:grid;gap:1px}
.bbu-lv{display:flex;justify-content:space-between;font-size:11.5px;line-height:17px;padding:0 6px;color:#e9e4d4;background:linear-gradient(90deg,transparent calc(100% - var(--w)),var(--s) 0)}
.bbu-asks{--s:rgba(255,90,79,.2)}
.bbu-asks .bbu-px{color:#ff5a4f}
.bbu-bids{--s:rgba(61,220,132,.18)}
.bbu-bids .bbu-px{color:#3ddc84}
.bbu-mid{display:block;text-align:center;font-size:19px;font-weight:700;color:#fff8e6;padding:6px 0}
.bbu-row{display:grid;grid-template-columns:44px minmax(0,1fr) auto 50px;gap:8px;align-items:center;font-size:12px;padding:6px;border-bottom:1px solid #1e190a;cursor:pointer}
.bbu-row:hover{background:#1a160a}
.bbu-row[data-picked]{background:#2b220a;box-shadow:inset 2px 0 #ffb000}
.bbu-rt{font-weight:700;color:#fff8e6}
.bbu-rn{color:#8f7430;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bbu-rp{color:#e9e4d4;text-align:right}
.bbu-rd{text-align:right}
.bbu-wl{display:grid;grid-template-columns:44px 1fr;gap:8px;font-size:12px;line-height:1.4;padding:5px 0}
.bbu-wt{color:#8f7430}
.bbu-wm{color:#e9e4d4}
@container (max-width:980px){.bbu-row{grid-template-columns:44px minmax(0,1fr) 50px}
.bbu-rn{display:none}}
@container (max-width:720px){.bbu-desk{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.bbu-chart,.bbu-heat,.bbu-news{grid-column:1/-1}
.bbu-watch{grid-column:auto;grid-row:auto}
.bbu-qf{margin-left:0}}
@container (max-width:460px){.bbu-desk{grid-template-columns:minmax(0,1fr)}}`,
  },
} satisfies Look;
