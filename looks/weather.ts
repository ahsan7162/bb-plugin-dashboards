import type { Look } from ".";

export default {
  name: "weather",
  title: "Harbour weather",
  style: "Frosted glass",
  about: "Today, the next hours and the week over a soft sky.",
  program: `root = Dashboard([sky])
$day = "Sat"
sky = Section("", [Box("glass-grid", [now, hourly, week, air, sun, wind])])
now = Box("pane now", [Text("place", "Harbour City · " + d.name), Box("temp", [Text("deg", d.hi), Text("unit", "°")]), Text("cond", d.icon + "  " + d.cond), Box("hilo", [Text("chip", "High " + d.hi + "°"), Text("chip", "Low " + d.lo + "°"), Text("chip", "Rain " + d.rain + "%")])])
hourly = Box("pane hourly", [Text("label", "Next 16 hours"), Box("hours", @Each(hours, "h", Box("hour", [Text("ht", h.t), Text("hi", h.icon), Box("stem", [Box("dot", [], null, null, {h: h.h})]), Text("hv", h.temp + "°")])))])
week = Box("pane week", [Text("label", "This week · pick a day"), Box("days", @Each(days, "w", Box("day", [Text("dn", w.short), Text("di", w.icon), Text("dlo", w.lo + "°"), Box("range", [Box("span", [], null, null, {l: w.left, w: w.width})]), Text("dhi", w.hi + "°")], $day, w.short)))])
air = Box("pane air", [Text("label", "Air quality"), Box("gauge", [Box("ring", [], null, null, {a: 32}), Box("ringv", [Text("aqi", 32), Text("aqil", "Good")])]), Text("small", "Ozone is the main pollutant. A good day to air the house.")])
sun = Box("pane sun", [Text("label", "Sun"), Box("arc", [Box("arm", [], null, null, {t: 62})]), Box("sunrow", [Text("small", "Rise 07:41"), Text("small", "Set 17:16")])])
wind = Box("pane wind", [Text("label", "Wind"), Box("compass", [Text("n", "N"), Box("needle", [], null, null, {deg: d.wind}), Box("wv", [Text("wspeed", 14), Text("small", "km/h")])])])
d = @First(@Filter(days, "short", "==", $day == null ? "Sat" : $day))
days = [{short: "Mon", name: "Monday", lo: 11, hi: 18, icon: "☀️", cond: "Clear and crisp", rain: 12, wind: 260, left: 17, width: 58}, {short: "Tue", name: "Tuesday", lo: 12, hi: 19, icon: "🌤️", cond: "Mostly sunny", rain: 18, wind: 240, left: 25, width: 58}, {short: "Wed", name: "Wednesday", lo: 13, hi: 17, icon: "🌧️", cond: "Showers by noon", rain: 34, wind: 200, left: 33, width: 33}, {short: "Thu", name: "Thursday", lo: 10, hi: 15, icon: "⛈️", cond: "Thunder late", rain: 41, wind: 190, left: 8, width: 42}, {short: "Fri", name: "Friday", lo: 9, hi: 16, icon: "🌥️", cond: "Grey, drying out", rain: 22, wind: 300, left: 0, width: 58}, {short: "Sat", name: "Saturday", lo: 12, hi: 20, icon: "☀️", cond: "Warm and bright", rain: 9, wind: 280, left: 25, width: 67}, {short: "Sun", name: "Sunday", lo: 14, hi: 21, icon: "🌤️", cond: "Light breeze", rain: 14, wind: 250, left: 42, width: 58}]
hours = [{t: "Now", temp: 16, icon: "☀️", h: 70}, {t: "2 pm", temp: 17, icon: "☀️", h: 80}, {t: "4 pm", temp: 18, icon: "🌤️", h: 90}, {t: "6 pm", temp: 16, icon: "🌤️", h: 70}, {t: "8 pm", temp: 14, icon: "🌙", h: 50}, {t: "10 pm", temp: 12, icon: "🌙", h: 30}, {t: "12 am", temp: 11, icon: "☁️", h: 20}, {t: "2 am", temp: 10, icon: "☁️", h: 10}]`,
  theme: {
    ...{"mode": "dark", "font": "inter", "display": {"font": "inter"}, "light": {"page": "transparent", "ink": "#ffffff", "inkSecondary": "#e9e6ff", "inkMuted": "#c9c3f0", "surface": "#2a2160", "accent": "#ffffff", "accentInk": "#1a1440", "border": "#5a4fa0"}},
    css: `:scope{position:relative;color:#fff;border-radius:28px;overflow:hidden;background:radial-gradient(40% 50% at 15% 20%,#ff7ac6 0,transparent 70%),radial-gradient(45% 55% at 85% 15%,#7a5cff 0,transparent 70%),radial-gradient(50% 60% at 70% 85%,#19d3c5 0,transparent 70%),radial-gradient(40% 40% at 20% 85%,#3b8bff 0,transparent 70%),#1a1440}
.bbu-glass-grid{display:grid;grid-template-columns:1.3fr 1fr 1fr;grid-template-areas:'now hourly hourly' 'now week week' 'air sun wind';gap:16px;padding:22px}
@container openui-dashboard (max-width: 860px){.bbu-glass-grid{grid-template-columns:1fr 1fr;grid-template-areas:'now now' 'hourly hourly' 'week week' 'air sun' 'wind wind'}}
.bbu-pane{position:relative;padding:18px;border-radius:24px;background:linear-gradient(160deg,rgba(255,255,255,.26),rgba(255,255,255,.08));border:1px solid rgba(255,255,255,.35);box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 20px 40px -20px rgba(10,0,40,.6);backdrop-filter:blur(22px) saturate(160%);display:flex;flex-direction:column;gap:12px;animation:float .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-now{grid-area:now;justify-content:center}
.bbu-hourly{grid-area:hourly}
.bbu-week{grid-area:week}
.bbu-air{grid-area:air}
.bbu-sun{grid-area:sun}
.bbu-wind{grid-area:wind}
.bbu-label{font-size:12px;font-weight:600;opacity:.8}
.bbu-place{font-weight:600;font-size:15px;opacity:.9}
.bbu-temp{display:flex;align-items:flex-start;line-height:.8}
.bbu-deg{font-family:var(--bbd-df);font-weight:200;font-size:150px;letter-spacing:-.06em}
.bbu-unit{font-weight:200;font-size:64px;margin-top:6px}
.bbu-cond{font-size:20px;font-weight:500}
.bbu-hilo{display:flex;flex-wrap:wrap;gap:8px}
.bbu-chip{padding:6px 12px;border-radius:99px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.3);font-size:13px;font-weight:600}
.bbu-hours{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px}
.bbu-hour{display:flex;flex-direction:column;align-items:center;gap:6px;padding:10px 0;border-radius:18px;background:rgba(255,255,255,.08)}
.bbu-ht{font-size:11.5px;opacity:.8}
.bbu-hi{font-size:22px}
.bbu-hv{font-weight:600}
.bbu-stem{position:relative;width:4px;height:48px;border-radius:2px;background:rgba(255,255,255,.15)}
.bbu-dot{position:absolute;left:50%;bottom:calc(var(--h) * 1%);width:12px;height:12px;margin:0 0 -6px -6px;border-radius:50%;background:#fff;box-shadow:0 0 12px #fff}
.bbu-days{display:flex;flex-direction:column;gap:4px}
.bbu-day{display:grid;grid-template-columns:44px 30px 36px minmax(0,1fr) 36px;align-items:center;gap:10px;padding:7px 10px;border-radius:14px;cursor:pointer;transition:background-color .2s}
.bbu-day:hover{background:rgba(255,255,255,.1)}
.bbu-day[data-picked]{background:rgba(255,255,255,.24);box-shadow:inset 0 0 0 1px rgba(255,255,255,.45)}
.bbu-dn{font-weight:600}
.bbu-di{font-size:20px}
.bbu-dlo{opacity:.7;text-align:right}
.bbu-dhi{font-weight:600}
.bbu-range{position:relative;height:6px;border-radius:3px;background:rgba(255,255,255,.15)}
.bbu-span{position:absolute;top:0;bottom:0;left:calc(var(--l) * 1%);width:calc(var(--w) * 1%);border-radius:3px;background:linear-gradient(90deg,#8fd3ff,#ffe27a,#ff9a6b)}
.bbu-gauge{position:relative;width:150px;height:150px;align-self:center}
.bbu-ring{position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 225deg,#7cf5d4 0deg,#c6ff7a calc(var(--a) * 2.7deg),rgba(255,255,255,.16) 0 270deg,transparent 0);mask:radial-gradient(circle,transparent 58%,#000 59%)}
.bbu-ringv{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.bbu-aqi{font-family:var(--bbd-df);font-weight:300;font-size:46px;line-height:1}
.bbu-aqil{font-size:12px;font-weight:600}
.bbu-small{font-size:12.5px;opacity:.85}
.bbu-arc{position:relative;width:min(100%,240px);aspect-ratio:2/1;align-self:center;margin-top:10px;border:2px dashed rgba(255,255,255,.45);border-bottom:0;border-radius:999px 999px 0 0}
.bbu-arm{position:absolute;left:50%;bottom:0;width:50%;height:2px;transform-origin:0 50%;transform:rotate(calc(180deg + var(--t) * 1.8deg))}
.bbu-arm::after{content:'';position:absolute;right:-13px;top:-12px;width:26px;height:26px;border-radius:50%;background:radial-gradient(circle,#fff6b0,#ffc83d);box-shadow:0 0 24px #ffd84a}
.bbu-sunrow{display:flex;justify-content:space-between}
.bbu-compass{position:relative;width:150px;height:150px;align-self:center;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:repeating-conic-gradient(rgba(255,255,255,.35) 0 1.5deg,transparent 1.5deg 30deg)}
.bbu-n{position:absolute;top:6px;left:50%;translate:-50% 0;font-size:11px;font-weight:700}
.bbu-needle{position:absolute;left:50%;top:50%;width:4px;height:58px;margin-left:-2px;transform-origin:50% 0;transform:rotate(calc(var(--deg) * 1deg + 180deg));border-radius:2px;background:linear-gradient(#fff,#ff7ac6)}
.bbu-wv{position:absolute;inset:38px;border-radius:50%;background:rgba(255,255,255,.18);backdrop-filter:blur(8px);display:flex;flex-direction:column;align-items:center;justify-content:center}
.bbu-wspeed{font-family:var(--bbd-df);font-weight:300;font-size:30px;line-height:1}
@keyframes float{from{opacity:0;translate:0 18px;scale:.98}}`,
  },
} satisfies Look;
