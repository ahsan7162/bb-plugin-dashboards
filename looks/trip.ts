import type { Look } from ".";

export default {
  name: "trip",
  title: "Forty days around",
  style: "Travel journal",
  about: "A long trip on one page: the route, today, the money and what is still to pack.",
  program: `root = Dashboard([cover, plan])
$stop = null
cover = Section("", [Box("cover", [Box("words", [Text("kick", "Travel journal"), Text("title", "Forty days around"), Text("lede", "Six cities, five night trains and one very small backpack.")]), Box("stamp", [Text("s1", "Day"), Text("s2", 17), Text("s3", "of 40")]), Box("route", @Each(stops, "s", Box(s.state, [Text("city", s.name), Text("when", s.days)], $stop, s.name)))])])
plan = Section("", [Box("plan", [map, here, next, money, bag, card])])
map = Box("panel map", [Text("pt", "The route"), Text("ps", "Circles are nights"), PointMap("world", stops.name, stops.lat, stops.lon, stops.nights, "number", null, null, null, "Nights")])
here = Box("panel", [Text("pt", sel.name), Text("ps", sel.days), Box("today", [Text("deg", sel.deg), Text("sky", sel.sky), Text("tip", sel.tip)])])
next = Box("panel", [Text("pt", "Next up"), Timeline(["Tonight, 21:40", "Tomorrow", "Thursday"], ["Night train to the coast", "Swim, then nothing at all", "Spice market with Aunt Noor"], ["Coach 7, top bunk", null, "Bring the big bag"], ["info", "good", "neutral"])])
money = Box("panel", [Text("pt", "Money"), Donut(["Trains", "Beds", "Food", "Seeing things"], [840, 1120, 610, 290], "currency", "Spent")])
bag = Box("panel", [Text("pt", "In the bag"), Meter("Packed", 31, 36, "number", 12), Box("list", @Each(things, "t", Box(t.in ? "thing in" : "thing", [Text("tick", t.in ? "✓" : ""), Text("what", t.name)])))])
card = Box("post", [Text("dear", "Dear all,"), Text("letter", "The mountains are real. So is the soup. I have learned to say thank you and too much, and use both at every meal."), Text("sign", "Love, N."), Box("mark", [Text("m1", "42.7° N"), Text("m2", "44.8° E")])])
things = [{name: "Passport and tickets", in: true}, {name: "Rain jacket", in: true}, {name: "Good shoes", in: true}, {name: "Plug for every wall", in: false}, {name: "A second pen", in: false}]
sel = $stop == null ? @First(@Filter(stops, "state", "==", "now")) : @First(@Filter(stops, "name", "==", $stop))
stops = [{name: "Lisbon", days: "Day 1 to 6", nights: 6, state: "past", lat: 38.7, lon: -9.1, deg: "17°", sky: "Bright, windy", tip: "Best custard tart: the one nearest the ferry."}, {name: "Istanbul", days: "Day 7 to 13", nights: 7, state: "past", lat: 41, lon: 29, deg: "12°", sky: "Low cloud", tip: "The ferry is the cheapest cruise in the world."}, {name: "Tbilisi", days: "Day 14 to 20", nights: 7, state: "now", lat: 41.7, lon: 44.8, deg: "9°", sky: "Clear and cold", tip: "Baths at eight, before the tour groups."}, {name: "Delhi", days: "Day 21 to 26", nights: 6, state: "next", lat: 28.6, lon: 77.2, deg: "21°", sky: "Hazy sun", tip: "Book the slow train. It has the better window."}, {name: "Hanoi", days: "Day 27 to 33", nights: 7, state: "next", lat: 21, lon: 105.8, deg: "20°", sky: "Soft rain", tip: "Cross the road slowly and never stop."}, {name: "Kyoto", days: "Day 34 to 40", nights: 7, state: "next", lat: 35, lon: 135.8, deg: "8°", sky: "First frost", tip: "Temples open at six. So should I."}]`,
  theme: {
    mode: "light",
    font: "bricolage",
    display: { font: "fraunces", weight: 700, tracking: "tight" },
    density: "comfortable",
    light: { page: "#f3e7d3", surface: "#fffaf0", surfaceSubtle: "#f6ead6", ink: "#2b2118", inkSecondary: "#6b5846", inkMuted: "#927d67", accent: "#c8502b", accentInk: "#fffaf0", border: "#e4d2b6", borderStrong: "#cdb591", grid: "#eadcc3", good: "#2f7d5b", radius: "16px", series1: "#c8502b", series2: "#1f7a77", series3: "#e2a02c", series4: "#7a4a6d", seq1: "#f8dcc8", seq2: "#f0b693", seq3: "#e2895f", seq4: "#c8502b", seq5: "#8f3418" },
    css: `:scope{background:#f3e7d3;border-radius:16px}
.bbu-cover{position:relative;overflow:hidden;border-radius:20px;padding:30px 30px 22px;color:#fff6e6;background:radial-gradient(60% 90% at 84% 12%,#ffcf7a 0,transparent 60%),linear-gradient(165deg,#e8743b 0,#c8472f 38%,#7c2f4e 72%,#3a2350 100%)}
.bbu-cover::after{content:"";position:absolute;right:7%;top:26px;width:104px;height:104px;border-radius:50%;background:#ffe3a3;opacity:.9}
.bbu-words{position:relative;z-index:1;max-width:min(560px,74%)}
.bbu-kick{font-size:13px;font-weight:600;opacity:.9}
.bbu-title{display:block;font-family:var(--bbd-df);font-weight:800;font-size:clamp(38px,8.4cqi,84px);line-height:.95;letter-spacing:-.045em;margin:6px 0 10px;text-wrap:balance}
.bbu-lede{display:block;font-size:16px;max-width:38ch;line-height:1.4}
.bbu-stamp{position:absolute;z-index:2;right:calc(7% + 8px);top:34px;width:88px;height:88px;border-radius:50%;border:2px dashed #7c2f4e;color:#7c2f4e;display:flex;flex-direction:column;align-items:center;justify-content:center;transform:rotate(-9deg);line-height:1}
.bbu-s1,.bbu-s3{font-size:11px;font-weight:700}
.bbu-s2{font-family:var(--bbd-df);font-weight:900;font-size:38px;letter-spacing:-.05em}
.bbu-route{position:relative;z-index:1;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));margin-top:34px}
.bbu-route > *{position:relative;padding-top:18px;cursor:pointer}
.bbu-route > *::before{content:"";position:absolute;left:0;right:0;top:6px;border-top:2px dashed rgba(255,246,230,.55)}
.bbu-route > :last-child::before{display:none}
.bbu-route > *::after{content:"";position:absolute;left:0;top:0;width:13px;height:13px;border-radius:50%;background:#fff6e6}
.bbu-next::after{background:transparent;box-shadow:inset 0 0 0 2px #fff6e6}
.bbu-now::after{background:#ffcf4d;box-shadow:0 0 0 5px rgba(255,207,77,.35)}
.bbu-city{display:block;font-weight:700;font-size:15px}
.bbu-when{font-size:12px;opacity:.85}
.bbu-route > [data-picked] .bbu-city{text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:2px}
.bbu-plan{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.bbu-panel{background:#fffaf0;border:1px solid #e4d2b6;border-radius:16px;padding:18px 20px;min-width:0;display:flex;flex-direction:column;gap:10px;box-shadow:0 14px 30px -24px #7c2f4e}
.bbu-pt{font-family:var(--bbd-df);font-weight:700;font-size:17px;letter-spacing:-.02em;line-height:1.1}
.bbu-ps{font-size:12.5px;color:#927d67;margin-top:-6px}
.bbu-map{grid-column:span 2;grid-row:span 2}
.bbu-list{display:grid;gap:9px;margin-top:4px}
.bbu-thing{display:flex;gap:10px;align-items:center;font-size:14px}
.bbu-tick{display:grid;place-items:center;width:18px;height:18px;border-radius:6px;border:1.5px solid #cdb591;font-size:11px;font-weight:800}
.bbu-in .bbu-tick{background:#2f7d5b;border-color:#2f7d5b;color:#fffaf0}
.bbu-in .bbu-what{color:#927d67;text-decoration:line-through}
.bbu-post{position:relative;background:#1f7a77;color:#f3fbf5;border-radius:16px;padding:22px 22px 18px;display:flex;flex-direction:column;font-family:var(--bbd-df);overflow:hidden}
.bbu-dear{font-size:27px;font-weight:700;letter-spacing:-.02em}
.bbu-letter{font-size:17px;line-height:1.45;margin:8px 0 14px;text-wrap:pretty}
.bbu-sign{font-size:19px;font-weight:700;font-style:italic}
.bbu-mark{margin:auto 0 0 auto;border:1.5px solid currentColor;border-radius:50%;width:82px;height:82px;display:grid;place-content:center;text-align:center;transform:rotate(12deg);opacity:.75;font-size:12px;font-weight:700}
.bbu-today{display:grid;grid-template-columns:auto 1fr;gap:0 16px;align-items:center}
.bbu-deg{font-family:var(--bbd-df);font-weight:800;font-size:58px;letter-spacing:-.05em;line-height:1;color:#c8502b;grid-row:span 2}
.bbu-sky{font-weight:700;font-size:15px;align-self:end}
.bbu-tip{font-size:13.5px;color:#6b5846;line-height:1.4;align-self:start;text-wrap:pretty}
@container (max-width:780px){.bbu-plan{grid-template-columns:repeat(2,minmax(0,1fr))}
.bbu-map{grid-row:auto}}
@container (max-width:560px){.bbu-plan{grid-template-columns:minmax(0,1fr)}
.bbu-map{grid-column:auto}
.bbu-cover{padding:20px 18px 16px}
.bbu-route{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 0}
.bbu-words{max-width:100%;padding-top:96px}
.bbu-cover::after{right:18px;top:16px}
.bbu-stamp{right:26px;top:24px}}`,
  },
} satisfies Look;
