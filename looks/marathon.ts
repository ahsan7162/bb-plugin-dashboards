import type { Look } from ".";

export default {
  name: "marathon",
  title: "Marathon results",
  style: "Swiss type",
  about: "Finish times and winners in black, white and one red.",
  program: `root = Dashboard([poster])
poster = Section("", [Box("swiss", [mast, histPanel, menPanel, womenPanel, facts, vert])])
mast = Box("mast", [Text("kick", "Harbour City Marathon 2026 · Results"), Box("giant", [Text("num", 41288, "number"), Text("numl", "finishers out of 43,017 starters")]), Text("lede", "Cool, still and fast: 1,904 personal bests, a course record in the women's race, and the median runner home in 3:51.")])
histPanel = Box("block hist", [Text("h", "Finish times"), Box("bars", @Each(bins, "b", Box(b.median ? "bar median" : "bar", [Text("bl", b.label)], null, null, {p: b.p}))), Box("axis", [Text("ax", "2:00"), Text("ax", "3:00"), Text("ax", "4:00"), Text("ax", "5:00"), Text("ax", "6:00")]), Text("note", "Median 3:51 · in red")])
menPanel = Box("block men", [Text("h", "Men"), Box("table", @Each(men, "r", Box("tr", [Text("rk", r.rank), Text("nm", r.name), Text("nat", r.nat), Text("tm", r.time)])))])
womenPanel = Box("block women", [Text("h", "Women · course record"), Box("table", @Each(women, "r", Box("tr", [Text("rk", r.rank), Text("nm", r.name), Text("nat", r.nat), Text("tm", r.time)])))])
facts = Box("facts", [Box("fact", [Text("fv", "11.2°"), Text("fl", "at the start")]), Box("fact", [Text("fv", "1,904"), Text("fl", "personal bests")]), Box("fact", [Text("fv", "2:51"), Text("fl", "fastest km")]), Box("fact", [Text("fv", "86"), Text("fl", "nations")])])
vert = Text("vert", "Results")
bins = [{label: "2:00", n: 12, p: 0, median: false}, {label: "2:10", n: 48, p: 1, median: false}, {label: "2:20", n: 160, p: 3, median: false}, {label: "2:30", n: 410, p: 9, median: false}, {label: "2:40", n: 880, p: 18, median: false}, {label: "2:50", n: 1540, p: 32, median: false}, {label: "3:00", n: 2380, p: 49, median: false}, {label: "3:10", n: 3290, p: 68, median: false}, {label: "3:20", n: 4120, p: 86, median: false}, {label: "3:30", n: 4680, p: 97, median: false}, {label: "3:40", n: 4810, p: 100, median: true}, {label: "3:50", n: 4520, p: 94, median: false}, {label: "4:00", n: 3940, p: 82, median: false}, {label: "4:10", n: 3210, p: 67, median: false}, {label: "4:20", n: 2470, p: 51, median: false}, {label: "4:30", n: 1820, p: 38, median: false}, {label: "4:40", n: 1290, p: 27, median: false}, {label: "4:50", n: 860, p: 18, median: false}, {label: "5:00", n: 560, p: 12, median: false}, {label: "5:10", n: 340, p: 7, median: false}, {label: "5:20", n: 200, p: 4, median: false}, {label: "5:30", n: 110, p: 2, median: false}, {label: "5:40", n: 60, p: 1, median: false}, {label: "5:50", n: 30, p: 1, median: false}]
men = [{rank: "1", name: "Juma Karo", nat: "KEN", time: "2:06:41"}, {rank: "2", name: "Tomás Rivera", nat: "ESP", time: "2:07:12"}, {rank: "3", name: "Dawit Alem", nat: "ETH", time: "2:07:58"}, {rank: "4", name: "Jonas Weber", nat: "GER", time: "2:09:03"}, {rank: "5", name: "Kenji Arai", nat: "JPN", time: "2:09:47"}, {rank: "6", name: "Luca Moretti", nat: "ITA", time: "2:10:30"}, {rank: "7", name: "Samir Haddad", nat: "MAR", time: "2:11:02"}, {rank: "8", name: "Owen Clarke", nat: "GBR", time: "2:11:44"}]
women = [{rank: "1", name: "Nia Wanjala", nat: "KEN", time: "2:19:20"}, {rank: "2", name: "Mei Tanaka", nat: "JPN", time: "2:20:05"}, {rank: "3", name: "Sara Lind", nat: "SWE", time: "2:21:48"}]`,
  theme: {
    ...{"mode": "light", "font": "inter", "display": {"font": "archivo"}, "light": {"page": "transparent", "ink": "#0d0d0d", "inkSecondary": "#3a3a3a", "inkMuted": "#6b6b6b", "surface": "#f3f2ec", "accent": "#e4002b", "accentInk": "#ffffff", "border": "#0d0d0d"}},
    css: `:scope{color:#0d0d0d;background:#f3f2ec;border-radius:0}
.bbu-swiss{position:relative;display:grid;grid-template-columns:repeat(12,minmax(0,1fr));grid-template-areas:'mast mast mast mast mast mast mast mast mast mast mast vert' 'hist hist hist hist hist hist hist men men men men vert' 'facts facts facts facts facts facts facts women women women women vert';gap:26px 22px;padding:30px 30px 36px}
@container openui-dashboard (max-width: 900px){.bbu-swiss{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:'mast mast' 'hist hist' 'men women' 'facts facts'}
.bbu-vert{display:none}}
@container openui-dashboard (max-width: 560px){.bbu-swiss{grid-template-columns:minmax(0,1fr);grid-template-areas:'mast' 'hist' 'men' 'women' 'facts';padding:18px}}
.bbu-mast{grid-area:mast;display:flex;flex-direction:column;gap:10px;border-top:10px solid #0d0d0d;padding-top:12px}
.bbu-kick{font-weight:700;font-size:14px}
.bbu-giant{display:flex;align-items:flex-end;gap:18px;flex-wrap:wrap}
.bbu-num{font-family:var(--bbd-df);font-weight:800;font-stretch:62%;font-size:clamp(110px,24cqi,250px);line-height:.74;letter-spacing:-.03em;color:#e4002b;animation:slide .8s cubic-bezier(.2,.8,.2,1) both}
.bbu-numl{font-weight:700;font-size:16px;max-width:14ch;line-height:1.15;padding-bottom:8px}
.bbu-lede{margin-top:30px;font-size:18px;line-height:1.35;max-width:52ch;font-weight:500}
.bbu-block{display:flex;flex-direction:column;gap:12px;border-top:3px solid #0d0d0d;padding-top:10px;animation:slide .8s cubic-bezier(.2,.8,.2,1) both}
.bbu-hist{grid-area:hist}
.bbu-men{grid-area:men}
.bbu-women{grid-area:women}
.bbu-h{font-weight:800;font-size:15px}
.bbu-bars{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));align-items:end;gap:3px;height:190px}
.bbu-bar{position:relative;height:calc(var(--p) * 1%);min-height:2px;background:#0d0d0d;transform-origin:bottom;animation:up .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-median{background:#e4002b}
.bbu-bl{display:none}
.bbu-axis{display:flex;justify-content:space-between;font-size:12px;font-weight:600;border-top:2px solid #0d0d0d;padding-top:4px}
.bbu-note{font-size:12px;color:#e4002b;font-weight:700}
.bbu-table{display:flex;flex-direction:column}
.bbu-tr{display:grid;grid-template-columns:34px minmax(0,1fr) 40px 70px;align-items:baseline;gap:8px;padding:7px 0;border-bottom:1px solid #0d0d0d}
.bbu-tr:first-child .bbu-rk,.bbu-tr:first-child .bbu-tm{color:#e4002b}
.bbu-rk{font-family:var(--bbd-df);font-weight:800;font-stretch:62%;font-size:28px;line-height:.8}
.bbu-nm{font-weight:700;font-size:14px}
.bbu-nat{font-size:12px;font-weight:600;opacity:.6}
.bbu-tm{font-variant-numeric:tabular-nums;font-weight:700;text-align:right}
.bbu-facts{grid-area:facts;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;border-top:3px solid #0d0d0d}
.bbu-fact{padding:10px 12px 0 0;border-right:1px solid #0d0d0d;margin-right:12px}
.bbu-fact:last-child{border-right:0}
.bbu-fv{display:block;font-family:var(--bbd-df);font-weight:800;font-stretch:62%;font-size:58px;line-height:.9}
.bbu-fl{font-size:12.5px;font-weight:600}
.bbu-vert{grid-area:vert;writing-mode:vertical-rl;justify-self:end;font-family:var(--bbd-df);font-weight:800;font-stretch:62%;font-size:100px;line-height:.8;align-self:start;color:#0d0d0d;letter-spacing:-.02em}
@keyframes slide{from{opacity:0;translate:-18px 0}}
@keyframes up{from{scale:1 0}}
@container openui-dashboard (max-width: 560px){.bbu-facts{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 0}
.bbu-fact:nth-child(2){border-right:0}}`,
  },
} satisfies Look;
