import type { Look } from ".";

export default {
  name: "solar",
  title: "Sunny side up",
  style: "Print shop",
  about: "A roof's solar week as a two-colour print.",
  program: `root = Dashboard([zine])
$day = "Fri"
zine = Section("", [Box("sheet", [mast, sunPanel, weekPanel, mixPanel, ticket, batteryPanel])])
mast = Box("mast", [Box("print", [Text("ink pink", total), Text("ink blue", total), Text("unit", "kWh")]), Box("titles", [Text("kicker", "Solar · issue 50 · Dec 8 to 14"), Text("headline", "Sunny side up."), Text("dek", "The roof made " + total + " kWh this week and the house used " + used + ". The rest went back to the grid.")]), Text("vert", "6.4 kWp roof")])
sunPanel = Box("panel sunp", [Text("label", "Hour by hour, " + dayRow.name), Box("sun", [Box("rays", @Each(dayHours, "h", Box("ray", [], null, null, {i: h.i, p: h.p}))), Box("core", [Text("corev", dayRow.kwh, {type: "number", decimals: 1}), Text("coreu", "kWh"), Text("cored", dayRow.weather)])]), Text("cap", "One ray per hour, noon at the top. Pick a day to redraw it.")])
weekPanel = Box("panel weekp", [Text("label", "Day by day"), Box("days", @Each(days, "d", Box("day", [Box("col", [Box("fill", [], null, null, {p: d.pct})]), Text("dname", d.short), Text("dkwh", d.kwh, {type: "number", decimals: 0})], $day, d.short)))])
mixPanel = Box("panel mixp", [Text("label", "Where it went"), Box("bubbles", @Each(uses, "u", Box("bub", [Text("bv", u.kwh), Text("bn", u.name)], null, null, {s: u.size, c: u.color})))])
ticket = Box("ticket", [Box("stub", [Text("tk", "Saved"), Text("tv", saved, {type: "currency", currency: "EUR", decimals: 2})]), Box("tbody", [Text("tl", "against buying every kWh from the grid"), Box("trow", [Text("tf", "Sold " + exported + " kWh"), Text("tf", "Bought " + imported + " kWh"), Text("tf", co2 + " kg CO2 avoided")])])])
batteryPanel = Box("panel battp", [Text("label", "Battery now"), Box("battery", [Box("cell", [], null, null, {p: battery})]), Box("bline", [Text("bpct", battery, "percent"), Text("bnote", "full by 2 pm at this rate")])])
dayRow = @First(@Filter(days, "short", "==", $day == null ? "Fri" : $day))
dayHours = @Filter(hourly, "day", "==", dayRow.short)
total = 142
used = 118
exported = 41
imported = 17
co2 = 57
saved = 38.4
battery = 78
days = [{short: "Mon", name: "Monday", kwh: 18.4, pct: 67, weather: "Bright and cold"}, {short: "Tue", name: "Tuesday", kwh: 22.6, pct: 83, weather: "Clear all day"}, {short: "Wed", name: "Wednesday", kwh: 7.9, pct: 29, weather: "Grey and drizzly"}, {short: "Thu", name: "Thursday", kwh: 19.8, pct: 73, weather: "Clouds after noon"}, {short: "Fri", name: "Friday", kwh: 27.3, pct: 100, weather: "Cloudless"}, {short: "Sat", name: "Saturday", kwh: 25.1, pct: 92, weather: "Thin haze"}, {short: "Sun", name: "Sunday", kwh: 21.0, pct: 77, weather: "Sunny spells"}]
uses = [{name: "Heat pump", kwh: 41, size: 160, color: "#ff48b0"}, {name: "EV charging", kwh: 33, size: 151, color: "#0078bf"}, {name: "Kitchen", kwh: 18, size: 130, color: "#ffd400"}, {name: "Laundry", kwh: 12, size: 119, color: "#00a95c"}, {name: "Everything else", kwh: 14, size: 123, color: "#ff6c2f"}]
hourly = [{day: "Mon", i: 0, p: 0}, {day: "Mon", i: 1, p: 0}, {day: "Mon", i: 2, p: 0}, {day: "Mon", i: 3, p: 0}, {day: "Mon", i: 4, p: 0}, {day: "Mon", i: 5, p: 0}, {day: "Mon", i: 6, p: 0}, {day: "Mon", i: 7, p: 0}, {day: "Mon", i: 8, p: 5}, {day: "Mon", i: 9, p: 30}, {day: "Mon", i: 10, p: 58}, {day: "Mon", i: 11, p: 81}, {day: "Mon", i: 12, p: 89}, {day: "Mon", i: 13, p: 81}, {day: "Mon", i: 14, p: 58}, {day: "Mon", i: 15, p: 30}, {day: "Mon", i: 16, p: 5}, {day: "Mon", i: 17, p: 0}, {day: "Mon", i: 18, p: 0}, {day: "Mon", i: 19, p: 0}, {day: "Mon", i: 20, p: 0}, {day: "Mon", i: 21, p: 0}, {day: "Mon", i: 22, p: 0}, {day: "Mon", i: 23, p: 0}, {day: "Tue", i: 0, p: 0}, {day: "Tue", i: 1, p: 0}, {day: "Tue", i: 2, p: 0}, {day: "Tue", i: 3, p: 0}, {day: "Tue", i: 4, p: 0}, {day: "Tue", i: 5, p: 0}, {day: "Tue", i: 6, p: 0}, {day: "Tue", i: 7, p: 0}, {day: "Tue", i: 8, p: 7}, {day: "Tue", i: 9, p: 36}, {day: "Tue", i: 10, p: 72}, {day: "Tue", i: 11, p: 99}, {day: "Tue", i: 12, p: 110}, {day: "Tue", i: 13, p: 99}, {day: "Tue", i: 14, p: 72}, {day: "Tue", i: 15, p: 36}, {day: "Tue", i: 16, p: 7}, {day: "Tue", i: 17, p: 0}, {day: "Tue", i: 18, p: 0}, {day: "Tue", i: 19, p: 0}, {day: "Tue", i: 20, p: 0}, {day: "Tue", i: 21, p: 0}, {day: "Tue", i: 22, p: 0}, {day: "Tue", i: 23, p: 0}, {day: "Wed", i: 0, p: 0}, {day: "Wed", i: 1, p: 0}, {day: "Wed", i: 2, p: 0}, {day: "Wed", i: 3, p: 0}, {day: "Wed", i: 4, p: 0}, {day: "Wed", i: 5, p: 0}, {day: "Wed", i: 6, p: 0}, {day: "Wed", i: 7, p: 0}, {day: "Wed", i: 8, p: 2}, {day: "Wed", i: 9, p: 13}, {day: "Wed", i: 10, p: 25}, {day: "Wed", i: 11, p: 35}, {day: "Wed", i: 12, p: 38}, {day: "Wed", i: 13, p: 35}, {day: "Wed", i: 14, p: 25}, {day: "Wed", i: 15, p: 13}, {day: "Wed", i: 16, p: 2}, {day: "Wed", i: 17, p: 0}, {day: "Wed", i: 18, p: 0}, {day: "Wed", i: 19, p: 0}, {day: "Wed", i: 20, p: 0}, {day: "Wed", i: 21, p: 0}, {day: "Wed", i: 22, p: 0}, {day: "Wed", i: 23, p: 0}, {day: "Thu", i: 0, p: 0}, {day: "Thu", i: 1, p: 0}, {day: "Thu", i: 2, p: 0}, {day: "Thu", i: 3, p: 0}, {day: "Thu", i: 4, p: 0}, {day: "Thu", i: 5, p: 0}, {day: "Thu", i: 6, p: 0}, {day: "Thu", i: 7, p: 0}, {day: "Thu", i: 8, p: 8}, {day: "Thu", i: 9, p: 44}, {day: "Thu", i: 10, p: 86}, {day: "Thu", i: 11, p: 120}, {day: "Thu", i: 12, p: 73}, {day: "Thu", i: 13, p: 66}, {day: "Thu", i: 14, p: 47}, {day: "Thu", i: 15, p: 24}, {day: "Thu", i: 16, p: 4}, {day: "Thu", i: 17, p: 0}, {day: "Thu", i: 18, p: 0}, {day: "Thu", i: 19, p: 0}, {day: "Thu", i: 20, p: 0}, {day: "Thu", i: 21, p: 0}, {day: "Thu", i: 22, p: 0}, {day: "Thu", i: 23, p: 0}, {day: "Fri", i: 0, p: 0}, {day: "Fri", i: 1, p: 0}, {day: "Fri", i: 2, p: 0}, {day: "Fri", i: 3, p: 0}, {day: "Fri", i: 4, p: 0}, {day: "Fri", i: 5, p: 0}, {day: "Fri", i: 6, p: 0}, {day: "Fri", i: 7, p: 0}, {day: "Fri", i: 8, p: 8}, {day: "Fri", i: 9, p: 44}, {day: "Fri", i: 10, p: 87}, {day: "Fri", i: 11, p: 120}, {day: "Fri", i: 12, p: 133}, {day: "Fri", i: 13, p: 120}, {day: "Fri", i: 14, p: 87}, {day: "Fri", i: 15, p: 44}, {day: "Fri", i: 16, p: 8}, {day: "Fri", i: 17, p: 0}, {day: "Fri", i: 18, p: 0}, {day: "Fri", i: 19, p: 0}, {day: "Fri", i: 20, p: 0}, {day: "Fri", i: 21, p: 0}, {day: "Fri", i: 22, p: 0}, {day: "Fri", i: 23, p: 0}, {day: "Sat", i: 0, p: 0}, {day: "Sat", i: 1, p: 0}, {day: "Sat", i: 2, p: 0}, {day: "Sat", i: 3, p: 0}, {day: "Sat", i: 4, p: 0}, {day: "Sat", i: 5, p: 0}, {day: "Sat", i: 6, p: 0}, {day: "Sat", i: 7, p: 0}, {day: "Sat", i: 8, p: 7}, {day: "Sat", i: 9, p: 40}, {day: "Sat", i: 10, p: 80}, {day: "Sat", i: 11, p: 110}, {day: "Sat", i: 12, p: 122}, {day: "Sat", i: 13, p: 110}, {day: "Sat", i: 14, p: 80}, {day: "Sat", i: 15, p: 40}, {day: "Sat", i: 16, p: 7}, {day: "Sat", i: 17, p: 0}, {day: "Sat", i: 18, p: 0}, {day: "Sat", i: 19, p: 0}, {day: "Sat", i: 20, p: 0}, {day: "Sat", i: 21, p: 0}, {day: "Sat", i: 22, p: 0}, {day: "Sat", i: 23, p: 0}, {day: "Sun", i: 0, p: 0}, {day: "Sun", i: 1, p: 0}, {day: "Sun", i: 2, p: 0}, {day: "Sun", i: 3, p: 0}, {day: "Sun", i: 4, p: 0}, {day: "Sun", i: 5, p: 0}, {day: "Sun", i: 6, p: 0}, {day: "Sun", i: 7, p: 0}, {day: "Sun", i: 8, p: 6}, {day: "Sun", i: 9, p: 34}, {day: "Sun", i: 10, p: 67}, {day: "Sun", i: 11, p: 92}, {day: "Sun", i: 12, p: 102}, {day: "Sun", i: 13, p: 92}, {day: "Sun", i: 14, p: 67}, {day: "Sun", i: 15, p: 34}, {day: "Sun", i: 16, p: 6}, {day: "Sun", i: 17, p: 0}, {day: "Sun", i: 18, p: 0}, {day: "Sun", i: 19, p: 0}, {day: "Sun", i: 20, p: 0}, {day: "Sun", i: 21, p: 0}, {day: "Sun", i: 22, p: 0}, {day: "Sun", i: 23, p: 0}]`,
  theme: {
    ...{"mode": "light", "font": "jetbrains-mono", "display": {"font": "fraunces", "weight": 900}, "light": {"page": "transparent", "surface": "#f4ecdd", "ink": "#1d1b33", "inkSecondary": "#4a4660", "inkMuted": "#77728a", "accent": "#ff48b0", "accentInk": "#ffffff", "border": "#1d1b33"}},
    css: `:scope{color:#1d1b33;border-radius:4px;background:radial-gradient(rgba(29,27,51,.075) 1px,transparent 1.4px) 0 0/7px 7px,linear-gradient(170deg,#f7f0e3,#efe3cf)}
.bbu-sheet{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) minmax(0,.95fr);grid-template-areas:'mast mast mast' 'sun week mix' 'sun ticket batt';gap:22px 26px;padding:26px 26px 32px}
@container openui-dashboard (max-width: 900px){.bbu-sheet{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:'mast mast' 'sun week' 'sun mix' 'ticket ticket' 'batt batt'}}
@container openui-dashboard (max-width: 560px){.bbu-sheet{grid-template-columns:minmax(0,1fr);grid-template-areas:'mast' 'sun' 'week' 'mix' 'ticket' 'batt';padding:18px}}
.bbu-mast{grid-area:mast;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:end;gap:6px 24px;padding-bottom:18px;border-bottom:4px solid #1d1b33}
.bbu-print{position:relative;font-family:var(--bbd-df);font-weight:900;font-size:clamp(96px,21cqi,210px);line-height:.78;letter-spacing:-.06em;animation:press .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-ink{display:block}
.bbu-pink{color:#ff48b0;mix-blend-mode:multiply}
.bbu-blue{position:absolute;left:0;top:0;color:#0078bf;mix-blend-mode:multiply;transform:translate(7px,6px)}
.bbu-unit{position:absolute;right:-6px;bottom:-4px;font-size:15px;letter-spacing:0;font-weight:700;background:#1d1b33;color:#f4ecdd;padding:2px 7px;rotate:-4deg}
.bbu-titles{display:flex;flex-direction:column;gap:8px;padding-bottom:6px}
.bbu-kicker{font-size:11.5px;text-transform:uppercase;letter-spacing:.12em}
.bbu-headline{font-family:var(--bbd-df);font-weight:900;font-size:clamp(34px,6cqi,62px);line-height:.92;letter-spacing:-.03em}
.bbu-dek{font-size:13px;line-height:1.45;max-width:46ch}
.bbu-vert{writing-mode:vertical-rl;rotate:180deg;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;border-left:2px solid #1d1b33;padding-left:6px}
@container openui-dashboard (max-width: 560px){.bbu-mast{grid-template-columns:minmax(0,1fr)}
.bbu-vert{writing-mode:horizontal-tb;rotate:0deg;border:0;padding:0}}
.bbu-panel{display:flex;flex-direction:column;gap:12px;border-top:3px solid #1d1b33;padding-top:10px;animation:rise .8s cubic-bezier(.2,.8,.2,1) both}
.bbu-label{font-size:11.5px;text-transform:uppercase;letter-spacing:.1em;display:flex;align-items:center;gap:8px}
.bbu-label::before{content:'';width:10px;height:10px;background:#ff48b0;mix-blend-mode:multiply;rotate:45deg}
.bbu-sunp{grid-area:sun;align-items:center}
.bbu-weekp{grid-area:week}
.bbu-mixp{grid-area:mix}
.bbu-battp{grid-area:batt}
.bbu-sun{position:relative;width:min(100%,390px);aspect-ratio:1;margin-block:auto}
.bbu-sun::before{content:'';position:absolute;inset:18%;border-radius:50%;border:2px dashed rgba(29,27,51,.35)}
.bbu-ray{position:absolute;left:calc(50% - 6px);top:50%;width:12px;height:calc(var(--p) * 1.15px + 5px);border-radius:6px;transform-origin:50% 0;transform:rotate(calc(var(--i) * 15deg)) translateY(66px);background:linear-gradient(180deg,#ffd400,#ff48b0);mix-blend-mode:multiply;animation:ray .9s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--i) * 22ms)}
.bbu-core{position:absolute;inset:calc(50% - 58px);border-radius:50%;background:#1d1b33;color:#f4ecdd;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;box-shadow:7px 6px 0 #0078bf}
.bbu-corev{font-family:var(--bbd-df);font-weight:900;font-size:34px;line-height:.9}
.bbu-coreu{font-size:11px;letter-spacing:.1em}
.bbu-cored{font-size:10.5px;opacity:.75;max-width:90px;line-height:1.2;margin-top:3px}
.bbu-cap{font-size:11.5px;opacity:.75;text-align:center}
.bbu-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.bbu-day{display:flex;flex-direction:column;align-items:center;gap:4px;cursor:pointer;padding:4px 0;border-radius:3px}
.bbu-day:hover{background:rgba(255,72,176,.12)}
.bbu-col{width:100%;height:150px;display:flex;align-items:flex-end;border-bottom:3px solid #1d1b33}
.bbu-fill{width:100%;height:calc(var(--p) * 1%);border:2px solid #0078bf;border-bottom:0;background:radial-gradient(#0078bf 1.5px,transparent 1.8px) 0 0/6px 6px;transform-origin:bottom;animation:up .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-day[data-picked] .bbu-fill{border-color:#ff48b0;background:radial-gradient(#ff48b0 1.9px,transparent 2.2px) 0 0/6px 6px,#ffd400}
.bbu-day[data-picked] .bbu-dname{background:#1d1b33;color:#f4ecdd}
.bbu-dname{font-weight:700;font-size:12px;padding:1px 5px;border-radius:2px}
.bbu-dkwh{font-family:var(--bbd-df);font-weight:900;font-size:17px}
.bbu-bubbles{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;padding:14px 10px}
.bbu-bub{width:calc(var(--s) * 1px);height:calc(var(--s) * 1px);margin:-9px;border-radius:50%;background:var(--c);mix-blend-mode:multiply;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;animation:pop .8s cubic-bezier(.3,1.4,.5,1) both}
.bbu-bv{font-family:var(--bbd-df);font-weight:900;font-size:24px;line-height:.9}
.bbu-bn{font-size:10.5px;max-width:80px;line-height:1.15}
.bbu-ticket{grid-area:ticket;position:relative;display:grid;grid-template-columns:auto minmax(0,1fr);background:#ffd400;border-radius:8px;box-shadow:6px 6px 0 #1d1b33;rotate:-1.2deg;animation:rise .8s cubic-bezier(.2,.8,.2,1) both}
.bbu-ticket::before,.bbu-ticket::after{content:'';position:absolute;left:calc(var(--stub, 158px) - 11px);width:22px;height:22px;border-radius:50%;background:#f2e8d6}
.bbu-ticket::before{top:-11px}
.bbu-ticket::after{bottom:-11px}
.bbu-stub{width:158px;padding:14px 16px;border-right:3px dashed #1d1b33;display:flex;flex-direction:column;justify-content:center}
.bbu-tk{font-size:11px;text-transform:uppercase;letter-spacing:.12em}
.bbu-tv{font-family:var(--bbd-df);font-weight:900;font-size:30px;line-height:1}
.bbu-tbody{padding:14px 18px;display:flex;flex-direction:column;gap:8px;justify-content:center}
.bbu-tl{font-size:12.5px}
.bbu-trow{display:flex;flex-wrap:wrap;gap:6px}
.bbu-tf{font-size:11.5px;border:2px solid #1d1b33;padding:2px 8px;border-radius:99px;background:#f4ecdd}
.bbu-battery{position:relative;height:66px;margin-right:12px;border:3px solid #1d1b33;border-radius:10px;padding:5px}
.bbu-battery::after{content:'';position:absolute;right:-13px;top:17px;width:8px;height:24px;background:#1d1b33;border-radius:0 4px 4px 0}
.bbu-cell{height:100%;width:calc(var(--p) * 1%);border-radius:5px;background:repeating-linear-gradient(-45deg,#0078bf 0 9px,#3a9ad9 9px 18px);transform-origin:left;animation:grow 1.1s cubic-bezier(.2,.8,.2,1) both}
.bbu-bline{display:flex;align-items:baseline;gap:10px}
.bbu-bpct{font-family:var(--bbd-df);font-weight:900;font-size:40px;line-height:1}
.bbu-bnote{font-size:12px}
@keyframes press{from{opacity:0;scale:1.06}}
@keyframes rise{from{opacity:0;translate:0 14px}}
@keyframes ray{from{scale:1 0}}
@keyframes up{from{scale:1 0}}
@keyframes grow{from{scale:0 1}}
@keyframes pop{from{scale:.2;opacity:0}}
@container openui-dashboard (max-width: 560px){.bbu-print{justify-self:start}
.bbu-sun{margin-block:34px}}`,
  },
} satisfies Look;
