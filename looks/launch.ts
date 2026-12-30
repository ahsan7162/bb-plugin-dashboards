import type { Look } from ".";

export default {
  name: "launch",
  title: "Release 5.2 board",
  style: "Clean app",
  about: "A release as a small app: areas on the left, the board in the middle, the picked task on the right.",
  program: `root = Dashboard([app])
$area = "All"
$task = "t6"
app = Section("", [Box("app", [side, main, rail])])
side = Box("side", [Box("brand", [Text("logo", "5.2"), Box("bt", [Text("bn", "Release 5.2"), Text("bs", "Due Dec 18")])]), Box("nav", @Each(areas, "a", Box("item", [Text("dot", ""), Text("an", a.name), Text("ac", a.name == "All" ? @Count(tasks) : @Count(@Filter(tasks, "area", "==", a.name)))], $area, a.name, {c: a.color}))), Box("crew", [Text("cap", "On this release"), Box("faces", @Each(people, "p", Text("face", p)))])])
main = Box("main", [Box("bar", [Box("bh", [Text("h1", $area == "All" || $area == null ? "All work" : $area), Text("sub", @Count(done) + " of " + @Count(shown) + " done")]), Box("prog", [Box("pf", [], null, null, {w: @Round(100 * @Count(done) / @Count(shown)) + "%"})])]), Box("board", @Each(states, "s", Box("col", [Box("ch", [Text("ct", s), Text("cc", @Count(@Filter(shown, "state", "==", s)))]), Box("stack", @Each(@Filter(shown, "state", "==", s), "t", Box("task", [Box("th", [Text("tid", t.key), Text("tag", t.area)]), Text("tt", t.title), Box("tf", [Text("face", t.who), Text("due", t.due), Text("pts", t.points)])], $task, t.id, {c: t.color})))])))])
rail = Box("rail", [Text("cap", sel.key + " · " + sel.state), Text("rt", sel.title), Text("rd", sel.note), Box("facts", [Box("f", [Text("fk", "Owner"), Text("fv", sel.owner)]), Box("f", [Text("fk", "Due"), Text("fv", sel.due)]), Box("f", [Text("fk", "Size"), Text("fv", sel.points + " points")])]), Text("cap", "Left to do, by day"), Box("spark", [burn])])
burn = TimeSeries(days, [Series("Points left", left)], "area", "number")
shown = $area == "All" || $area == null ? tasks : @Filter(tasks, "area", "==", $area)
done = @Filter(shown, "state", "==", "Done")
sel = $task == null ? @First(tasks) : @First(@Filter(tasks, "id", "==", $task))
states = ["To do", "Doing", "In review", "Done"]
areas = [{name: "All", color: "#1c1c21"}, {name: "Checkout", color: "#5b5bd6"}, {name: "Search", color: "#0d9b8a"}, {name: "Accounts", color: "#e5709b"}, {name: "Docs", color: "#e59a1f"}]
people = ["ID", "RS", "ML", "TO", "AK"]
days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
left = [46, 41, 38, 29, 24, 21, 19]
tasks = [{id: "t1", key: "R-101", title: "Show the date a refund arrives", area: "Checkout", color: "#5b5bd6", state: "To do", who: "ML", owner: "Mei Lin", due: "Thu", points: 3, note: "Shoppers ask support for it eleven times a day. The bank sends it with every refund."}, {id: "t2", key: "R-102", title: "Write the upgrade notes", area: "Docs", color: "#e59a1f", state: "To do", who: "AK", owner: "Ada Kern", due: "Fri", points: 2, note: "One page: what changed, what to do, how to go back."}, {id: "t3", key: "R-097", title: "Sign in with a passkey", area: "Accounts", color: "#e5709b", state: "To do", who: "TO", owner: "Tariq Osei", due: "Fri", points: 5, note: "Behind a switch for this release; on for the team only."}, {id: "t4", key: "R-094", title: "Search by order number", area: "Search", color: "#0d9b8a", state: "Doing", who: "RS", owner: "Ravi Shah", due: "Wed", points: 3, note: "Works for whole numbers. Parts of one come next."}, {id: "t5", key: "R-099", title: "Shorter address form", area: "Checkout", color: "#5b5bd6", state: "Doing", who: "ID", owner: "Ines Duarte", due: "Wed", points: 5, note: "Nine fields become four. The rest is looked up from the postcode."}, {id: "t6", key: "R-088", title: "One-page checkout", area: "Checkout", color: "#5b5bd6", state: "In review", who: "ID", owner: "Ines Duarte", due: "Tue", points: 8, note: "Cart, address and payment on one page. On for one shop in ten since Monday with no errors."}, {id: "t7", key: "R-091", title: "Faster index rebuild", area: "Search", color: "#0d9b8a", state: "In review", who: "RS", owner: "Ravi Shah", due: "Tue", points: 5, note: "Nine minutes instead of fifty."}, {id: "t8", key: "R-083", title: "New receipt e-mail", area: "Checkout", color: "#5b5bd6", state: "Done", who: "ML", owner: "Mei Lin", due: "Mon", points: 3, note: "Out since Monday."}, {id: "t9", key: "R-085", title: "Synonyms for 40 products", area: "Search", color: "#0d9b8a", state: "Done", who: "TO", owner: "Tariq Osei", due: "Mon", points: 2, note: "Trainers now finds sneakers."}, {id: "t10", key: "R-080", title: "Delete an account in one step", area: "Accounts", color: "#e5709b", state: "Done", who: "AK", owner: "Ada Kern", due: "Mon", points: 3, note: "It says what goes and what stays before it does."}]`,
  theme: {
    mode: "light",
    font: "inter",
    display: { font: "inter" },
    light: { page: "transparent", surface: "#ffffff", surfaceSubtle: "#f4f4f6", ink: "#1c1c21", inkSecondary: "#5d5d69", inkMuted: "#8b8b98", accent: "#5b5bd6", accentInk: "#ffffff", border: "#e6e6eb", grid: "#ededf1", series1: "#5b5bd6" },
    css: `:scope{background:#e9e9f3;color:#1c1c21;border-radius:12px}
.bbu-app{display:grid;grid-template-columns:190px minmax(0,1fr) 230px;min-height:600px;background:#f4f4f6;border-radius:14px;overflow:hidden;box-shadow:0 0 0 1px #dcdce6,0 30px 60px -40px #2c2c6b}
.bbu-side{padding:18px 12px;display:flex;flex-direction:column;gap:20px;border-right:1px solid #e6e6eb}
.bbu-brand{display:flex;gap:10px;align-items:center;padding:0 6px}
.bbu-logo{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:linear-gradient(140deg,#7a7af0,#4646b8);color:#fff;font-weight:700;font-size:13px;box-shadow:0 4px 12px -4px #5b5bd6}
.bbu-bn{display:block;font-weight:650;font-size:13.5px}
.bbu-bs{font-size:11.5px;color:#8b8b98}
.bbu-nav{display:grid;gap:2px}
.bbu-item{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:8px;font-size:13px;color:#5d5d69;cursor:pointer}
.bbu-item:hover{background:#ebebef}
.bbu-item[data-picked]{background:#fff;color:#1c1c21;font-weight:600;box-shadow:0 1px 2px rgba(20,20,40,.08),0 0 0 1px #e6e6eb}
.bbu-dot{width:9px;height:9px;border-radius:3px;background:var(--c)}
.bbu-an{flex:1}
.bbu-ac{font-size:11.5px;color:#8b8b98;font-variant-numeric:tabular-nums}
.bbu-crew{margin-top:auto;padding:0 6px}
.bbu-cap{display:block;font-size:11.5px;font-weight:600;color:#8b8b98;margin-bottom:8px}
.bbu-faces{display:flex}
.bbu-face{display:grid;place-items:center;width:24px;height:24px;border-radius:50%;background:#e2e2fb;color:#4646b8;font-size:9.5px;font-weight:700}
.bbu-faces .bbu-face{margin-right:-6px;box-shadow:0 0 0 2px #f4f4f6;width:27px;height:27px}
.bbu-main{padding:18px;min-width:0;background:#fbfbfc}
.bbu-bar{display:flex;align-items:center;justify-content:space-between;gap:18px;margin-bottom:16px}
.bbu-h1{display:block;font-size:19px;font-weight:680;letter-spacing:-.02em}
.bbu-sub{font-size:12.5px;color:#8b8b98}
.bbu-prog{width:150px;height:6px;border-radius:9px;background:#e6e6eb;overflow:hidden}
.bbu-pf{height:100%;width:var(--w);border-radius:9px;background:#5b5bd6;transition:width .3s}
.bbu-board{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start}
.bbu-ch{display:flex;justify-content:space-between;font-size:12.5px;font-weight:600;padding:0 4px 8px}
.bbu-cc{color:#8b8b98;font-weight:500}
.bbu-stack{display:grid;gap:8px}
.bbu-task{background:#fff;border-radius:10px;padding:11px;box-shadow:0 1px 2px rgba(20,20,40,.06),0 0 0 1px #e6e6eb;cursor:pointer;transition:transform .15s}
.bbu-task:hover{transform:translateY(-1px)}
.bbu-task[data-picked]{box-shadow:0 0 0 2px #5b5bd6,0 10px 24px -12px #5b5bd6}
.bbu-th{display:flex;justify-content:space-between;gap:6px;align-items:center;font-size:10.5px}
.bbu-tid{color:#8b8b98;font-variant-numeric:tabular-nums}
.bbu-tag{color:var(--c);background:color-mix(in srgb,var(--c) 11%,#fff);border-radius:5px;padding:1px 6px;font-weight:600}
.bbu-tt{display:block;font-size:13px;font-weight:560;line-height:1.35;margin:8px 0 10px;text-wrap:pretty}
.bbu-tf{display:flex;align-items:center;gap:8px;font-size:11.5px;color:#8b8b98}
.bbu-pts{margin-left:auto;border:1px solid #e6e6eb;border-radius:5px;padding:0 6px}
.bbu-rail{padding:20px 18px;background:#fff;border-left:1px solid #e6e6eb;display:flex;flex-direction:column}
.bbu-rt{font-size:18px;font-weight:680;letter-spacing:-.02em;line-height:1.2;text-wrap:balance}
.bbu-rd{font-size:13px;line-height:1.5;color:#5d5d69;margin:8px 0 14px;text-wrap:pretty}
.bbu-facts{border-block:1px solid #ededf1;padding:6px 0;margin-bottom:20px}
.bbu-f{display:flex;justify-content:space-between;font-size:12.5px;padding:5px 0}
.bbu-fk{color:#8b8b98}
.bbu-fv{font-weight:560}
@container (max-width:900px){.bbu-app{grid-template-columns:164px minmax(0,1fr)}
.bbu-rail{grid-column:1/-1;border-left:0;border-top:1px solid #e6e6eb}
.bbu-facts{display:flex;gap:28px}
.bbu-f{gap:8px}
.bbu-board{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:560px){.bbu-app{grid-template-columns:minmax(0,1fr)}
.bbu-side{border-right:0;border-bottom:1px solid #e6e6eb;gap:12px}
.bbu-nav{display:flex;flex-wrap:wrap}
.bbu-ac,.bbu-crew{display:none}}`,
  },
} satisfies Look;
