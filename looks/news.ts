import type { Look } from ".";

export default {
  name: "news",
  title: "The Weekly Build",
  style: "Newspaper",
  about: "A team's week as a front page: the lead story, the numbers and the small print.",
  program: `root = Dashboard([page])
page = Section("", [Box("paper", [top, mast, line, lead, side, foot])])
top = Box("top", [Text("ear", "Late edition"), Text("ear", "Fair, 14 deploys expected"), Text("ear", "Price: one review")])
mast = Text("mast", "The Weekly Build")
line = Box("line", [Text("l", "Vol. 7, No. 50"), Text("l", "Friday, December 11"), Text("l", "All the changes that are fit to merge")])
lead = Box("lead", [Text("over", "Checkout"), Text("headline", "New checkout goes live two days early"), Text("deck", "Orders finish in 41 seconds, down from 68. Refund page follows on Tuesday."), Box("figure", [chart, Text("caption", "Seconds to finish an order, by day. The switch was made on Wednesday morning.")]), Box("cols", [Text("p first", "The new checkout reached every shopper on Wednesday morning, two days ahead of plan, after a quiet night on one shop in ten. By noon the time to finish an order had fallen by a third."), Text("p", "Nobody had to be called in. Two small faults, a missing postcode check and a slow address list, were found and fixed before lunch."), Text("p", "The old page stays ready for a week. After that its 6,200 lines go, along with the last of the coupon rules from three winters ago."), Text("p", "Refunds are next. The team wants them on the same page, and to show the date the money arrives.")])])
chart = TimeSeries(days, [Series("Seconds", seconds)], "bar", "number", null, null, "down")
side = Box("side", [Box("story", [Text("over", "By the numbers"), Box("figures", @Each(figures, "f", Box("fig", [Text("n", f.n), Text("k", f.k)])))]), Box("story", [Text("over", "Search"), Text("small", "Index now rebuilds in nine minutes"), Text("p", "It took fifty. Prices in search are fresh by the time the kettle boils.")]), Box("story", [Text("over", "Standings"), Box("table", @Each(teams, "t", Box("tr", [Text("team", t.name), Text("won", t.done), Text("lost", t.left)])))])])
foot = Box("foot", @Each(notices, "n", Box("notice", [Text("nt", n.title), Text("p", n.text)])))
days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
seconds = [68, 67, 44, 42, 41]
figures = [{n: "14", k: "deploys"}, {n: "0", k: "rolled back"}, {n: "31", k: "merged"}, {n: "2h", k: "to review"}]
teams = [{name: "Checkout", done: "9", left: "2"}, {name: "Search", done: "7", left: "4"}, {name: "Accounts", done: "6", left: "5"}, {name: "Mobile", done: "5", left: "8"}]
notices = [{title: "Lost", text: "One flaky test, last seen near the login page. Finder may keep it."}, {title: "Wanted", text: "Reviewer for a small change to dates. Patience with time zones a plus."}, {title: "Weather", text: "Calm until Monday, then a chance of holiday traffic from the north."}]`,
  theme: {
    mode: "light",
    font: "serif",
    display: { font: "fraunces" },
    light: { page: "transparent", surface: "#f7f3e8", ink: "#1a1814", inkSecondary: "#3f3b33", inkMuted: "#6f695c", accent: "#1a1814", accentInk: "#f7f3e8", border: "#1a1814", grid: "#d8d1bf", series1: "#1a1814" },
    css: `:scope{background:#f7f3e8;color:#1a1814;border-radius:4px}
.bbu-paper{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(0,1fr);gap:0 26px;padding:22px 26px 26px}
.bbu-top,.bbu-mast,.bbu-line,.bbu-foot{grid-column:1/-1}
.bbu-top,.bbu-line{display:flex;justify-content:space-between;gap:16px;font-size:12px}
.bbu-ear{font-style:italic}
.bbu-mast{display:block;text-align:center;font-family:var(--bbd-df);font-weight:900;white-space:nowrap;font-size:clamp(34px,9.9cqi,112px);letter-spacing:-.045em;line-height:.98;padding:6px 0 12px}
.bbu-line{border-block:1px solid;border-top-width:3px;padding:6px 2px;margin-bottom:18px;text-transform:uppercase;letter-spacing:.08em;font-size:11px}
.bbu-over{display:block;font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:#a3271b;margin-bottom:6px}
.bbu-headline{display:block;font-family:var(--bbd-df);font-weight:700;font-size:clamp(30px,5.6cqi,58px);line-height:1.02;letter-spacing:-.03em;text-wrap:balance}
.bbu-deck{display:block;font-size:18px;line-height:1.35;font-style:italic;margin:10px 0 14px;color:#3f3b33;text-wrap:pretty}
.bbu-figure{border-block:1px solid #1a1814;padding:10px 0 8px;margin-bottom:14px}
.bbu-caption{display:block;font-size:12px;font-style:italic;color:#6f695c;padding-top:6px}
.bbu-cols{columns:2;column-gap:22px;column-rule:1px solid #cfc7b3}
.bbu-p{display:block;font-size:14.5px;line-height:1.5;text-wrap:pretty}
.bbu-p + .bbu-p{text-indent:1.4em}
.bbu-first::first-letter{font-family:var(--bbd-df);font-weight:900;font-size:58px;float:left;line-height:.82;padding:5px 8px 0 0}
.bbu-side{border-left:1px solid #1a1814;padding-left:24px;display:flex;flex-direction:column;gap:18px}
.bbu-story + .bbu-story{border-top:1px solid #1a1814;padding-top:14px}
.bbu-small{display:block;font-family:var(--bbd-df);font-weight:700;font-size:24px;line-height:1.08;letter-spacing:-.02em;margin-bottom:8px}
.bbu-figures{display:grid;grid-template-columns:1fr 1fr;gap:12px 14px}
.bbu-n{display:block;font-family:var(--bbd-df);font-weight:800;font-size:38px;line-height:1;letter-spacing:-.04em}
.bbu-k{font-size:12.5px;font-style:italic;color:#6f695c}
.bbu-tr{display:grid;grid-template-columns:1fr 34px 34px;padding:5px 0;border-bottom:1px dotted #a49b86;font-size:14.5px}
.bbu-won,.bbu-lost{text-align:right;font-variant-numeric:tabular-nums}
.bbu-won{font-weight:700}
.bbu-foot{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px;border-top:3px double #1a1814;margin-top:20px;padding-top:12px}
.bbu-nt{display:block;font-weight:700;text-transform:uppercase;letter-spacing:.1em;font-size:11px;margin-bottom:3px}
.bbu-foot .bbu-p{font-size:13.5px}
@container (max-width:640px){.bbu-paper{grid-template-columns:minmax(0,1fr);padding:16px}
.bbu-side{border-left:0;padding:16px 0 0;border-top:1px solid #1a1814;margin-top:16px}
.bbu-cols{columns:1}
.bbu-foot{grid-template-columns:minmax(0,1fr);gap:12px}
.bbu-line > :last-child,.bbu-top > :nth-child(2){display:none}}`,
  },
} satisfies Look;
