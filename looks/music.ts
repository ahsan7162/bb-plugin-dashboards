import type { Look } from ".";

export default {
  name: "music",
  title: "Music week",
  style: "Year-in-review",
  about: "A week of listening told in stickers, pills and a record.",
  program: `root = Dashboard([week])
$track = null
week = Section("", [hero, Box("grid", [artistsPanel, genresPanel, nowPanel, hoursPanel, tracksPanel])])
hero = Box("hero", [Text("kicker", "Pulse · week 50 · Dec 8 to 14"), Box("big", [Text("num", minutes, "number"), Text("unit", "minutes of music this week")]), Box("stickers", [Text("sticker s1", "+" + @Round((minutes - lastMinutes) / lastMinutes * 100, 0) + "% on last week"), Text("sticker s2", streak + "-day streak"), Text("sticker s3", newArtists + " new artists")])])
artistsPanel = Box("panel", [Text("h", "Top artists"), Box("list", @Each(artists, "a", Box("artist", [Text("rank", a.rank), Box("avatar", [Text("ini", a.initials)], null, null, {c: a.color}), Box("who", [Text("name", a.name), Text("sub", a.minutes + " min")]), Box("meter", [Box("fill", [], null, null, {w: a.share + "%", c: a.color})])])))])
genresPanel = Box("panel", [Text("h", "Your sound"), Box("pills", @Each(genres, "g", Box("pill", [Text("gname", g.name), Text("gpct", g.share, "percent")], null, null, {w: g.share * 2 + 44 + "%", c: g.color})))])
hoursPanel = Box("panel", [Text("h", "When you listen"), Box("bars", @Each(hours, "h", Box("bar", [], null, null, {p: h.pct}))), Box("axis", [Text("t", "12a"), Text("t", "6a"), Text("t", "12p"), Text("t", "6p"), Text("t", "12a")]), Text("note", "Peak hour: " + peak.label + ", " + peak.v + " minutes on average")])
tracksPanel = Box("panel", [Text("h", "On repeat"), Box("tlist", @Each(tracks, "t", Box("track", [Text("tn", t.rank), Box("tinfo", [Text("title", t.title), Text("by", t.artist)]), Text("plays", t.plays + "×")], $track, t.id)))])
nowPanel = Box("panel now", [Text("h", "Now playing · pick a track"), Box("vinyl", [Box("disc", [], null, null, {c: sel.color})]), Text("nt", sel.title), Text("na", sel.artist + " · " + sel.album), Box("facts", [Box("fact", [Text("fv", sel.plays, "number"), Text("fl", "plays")]), Box("fact", [Text("fv", sel.minutes, "number"), Text("fl", "minutes")]), Box("fact", [Text("fv", sel.firstHeard), Text("fl", "first heard")])])])
sel = $track == null ? @First(tracks) : @First(@Filter(tracks, "id", "==", $track))
peak = @First(@Sort(hours, "v", "desc"))
minutes = 1842
lastMinutes = 1530
streak = 12
newArtists = 23
artists = [{rank: 1, name: "Nova Lake", initials: "NL", minutes: 412, share: 100, color: "#ffd23f"}, {rank: 2, name: "Marlow & Finch", initials: "MF", minutes: 318, share: 77, color: "#7cf5d4"}, {rank: 3, name: "Kiko Sato", initials: "KS", minutes: 265, share: 64, color: "#ff9ad5"}, {rank: 4, name: "Velvet Arcade", initials: "VA", minutes: 201, share: 49, color: "#9db4ff"}, {rank: 5, name: "Ozzie Grey", initials: "OG", minutes: 148, share: 36, color: "#ffb37c"}]
genres = [{name: "Indie", share: 34, color: "#ffd23f"}, {name: "Electronic", share: 26, color: "#7cf5d4"}, {name: "Jazz", share: 18, color: "#ff9ad5"}, {name: "Hip-hop", share: 14, color: "#9db4ff"}, {name: "Ambient", share: 8, color: "#ffb37c"}]
hours = [{label: "12 am", v: 4, pct: 5}, {label: "1 am", v: 2, pct: 2}, {label: "2 am", v: 0, pct: 0}, {label: "3 am", v: 0, pct: 0}, {label: "4 am", v: 0, pct: 0}, {label: "5 am", v: 1, pct: 1}, {label: "6 am", v: 6, pct: 7}, {label: "7 am", v: 22, pct: 25}, {label: "8 am", v: 48, pct: 55}, {label: "9 am", v: 31, pct: 35}, {label: "10 am", v: 18, pct: 20}, {label: "11 am", v: 15, pct: 17}, {label: "12 pm", v: 26, pct: 30}, {label: "1 pm", v: 20, pct: 23}, {label: "2 pm", v: 14, pct: 16}, {label: "3 pm", v: 17, pct: 19}, {label: "4 pm", v: 24, pct: 27}, {label: "5 pm", v: 38, pct: 43}, {label: "6 pm", v: 61, pct: 69}, {label: "7 pm", v: 72, pct: 82}, {label: "8 pm", v: 88, pct: 100}, {label: "9 pm", v: 64, pct: 73}, {label: "10 pm", v: 37, pct: 42}, {label: "11 pm", v: 12, pct: 14}]
tracks = [{id: "t1", rank: 1, title: "Glasshouse Summer", artist: "Nova Lake", album: "Low Tide Radio", plays: 47, minutes: 168, firstHeard: "Oct 2", color: "#ffd23f"}, {id: "t2", rank: 2, title: "Paper Satellites", artist: "Marlow & Finch", album: "Small Hours", plays: 39, minutes: 141, firstHeard: "Nov 19", color: "#7cf5d4"}, {id: "t3", rank: 3, title: "Tangerine Static", artist: "Kiko Sato", album: "Neon Orchard", plays: 33, minutes: 112, firstHeard: "Dec 9", color: "#ff9ad5"}, {id: "t4", rank: 4, title: "Slow Parade", artist: "Velvet Arcade", album: "Halftone", plays: 28, minutes: 104, firstHeard: "Sep 30", color: "#9db4ff"}, {id: "t5", rank: 5, title: "Night Bus Hymn", artist: "Ozzie Grey", album: "Ferry Lights", plays: 24, minutes: 86, firstHeard: "Dec 11", color: "#ffb37c"}]`,
  theme: {
    ...{"mode": "dark", "font": "grotesk", "display": {"font": "archivo"}, "light": {"page": "transparent", "surface": "#22102e", "ink": "#fff4e6", "inkSecondary": "#e6d6f0", "inkMuted": "#b9a6c9", "accent": "#ffd23f", "accentInk": "#16071f", "border": "#3a2350"}},
    css: `:scope{border-radius:18px;overflow:hidden;color:#fff4e6;background:radial-gradient(110% 70% at 0% 0%,#ff5e3a 0,transparent 55%),radial-gradient(80% 60% at 100% 0%,#8b3dff 0,transparent 62%),radial-gradient(90% 80% at 60% 120%,#00c2a8 0,transparent 60%),#16071f}
.bbu-hero{padding:22px 20px 6px;display:flex;flex-direction:column;gap:10px;animation:rise .7s cubic-bezier(.2,.8,.2,1) both}
.bbu-kicker{font-weight:700;font-size:12px;letter-spacing:.08em;opacity:.85}
.bbu-big{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap}
.bbu-num{font-family:var(--bbd-df);font-weight:900;font-stretch:125%;font-size:clamp(64px,15cqi,128px);line-height:.82;letter-spacing:-.045em}
.bbu-unit{font-size:17px;font-weight:600;opacity:.9;max-width:12ch;line-height:1.15}
.bbu-stickers{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.bbu-sticker{padding:7px 13px;border-radius:999px;font-weight:800;font-size:13px;color:#16071f;box-shadow:0 8px 18px -10px rgba(0,0,0,.6)}
.bbu-s1{background:#ffd23f;transform:rotate(-2.5deg)}
.bbu-s2{background:#7cf5d4;transform:rotate(1.5deg)}
.bbu-s3{background:#ff9ad5;transform:rotate(-1deg)}
.bbu-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;padding:14px 16px 20px}
.bbu-now{grid-row:span 2;justify-content:center}
@container openui-dashboard (max-width: 860px){.bbu-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.bbu-now{grid-row:auto;grid-column:span 2}}
@container openui-dashboard (max-width: 520px){.bbu-grid{grid-template-columns:minmax(0,1fr)}
.bbu-now{grid-column:auto}}
.bbu-panel{background:rgba(255,255,255,.075);border:1px solid rgba(255,255,255,.13);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:12px;backdrop-filter:blur(14px);animation:rise .8s cubic-bezier(.2,.8,.2,1) both}
.bbu-h{font-family:var(--bbd-df);font-weight:800;font-stretch:112%;font-size:14px}
.bbu-list{display:flex;flex-direction:column;gap:11px}
.bbu-artist{display:grid;grid-template-columns:16px 34px 1fr;column-gap:10px;row-gap:5px;align-items:center}
.bbu-rank{grid-row:span 2;font-family:var(--bbd-df);font-weight:900;font-size:15px;opacity:.55}
.bbu-avatar{grid-row:span 2;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:var(--c);color:#16071f;font-weight:800;font-size:12px}
.bbu-who{display:flex;justify-content:space-between;align-items:baseline;gap:8px;min-width:0}
.bbu-name{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.bbu-sub{opacity:.7;font-size:12px;white-space:nowrap}
.bbu-meter{height:6px;border-radius:3px;background:rgba(255,255,255,.1);overflow:hidden}
.bbu-fill{height:100%;width:var(--w);border-radius:3px;background:var(--c);transform-origin:left;animation:grow .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-pills{display:flex;flex-direction:column;gap:8px}
.bbu-pill{display:flex;justify-content:space-between;align-items:center;width:min(100%,var(--w));padding:9px 14px;border-radius:999px;background:var(--c);color:#16071f;font-weight:800;transform-origin:left;animation:grow .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-gpct{font-family:var(--bbd-df);font-weight:900}
.bbu-bars{display:grid;grid-template-columns:repeat(24,1fr);align-items:end;gap:3px;height:118px}
.bbu-bar{height:calc(var(--p) * 1%);min-height:3px;border-radius:4px 4px 1px 1px;background:linear-gradient(180deg,#ffd23f,#ff5e3a);transform-origin:bottom;animation:up .9s cubic-bezier(.2,.8,.2,1) both}
.bbu-axis{display:flex;justify-content:space-between;font-size:11px;opacity:.6}
.bbu-note{font-size:13px;opacity:.85}
.bbu-tlist{display:flex;flex-direction:column;gap:4px}
.bbu-track{display:grid;grid-template-columns:22px minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 10px;border-radius:12px;cursor:pointer;transition:background-color .15s,color .15s}
.bbu-track:hover{background:rgba(255,255,255,.09)}
.bbu-track[data-picked]{background:#fff4e6;color:#16071f}
.bbu-tn{font-family:var(--bbd-df);font-weight:900;opacity:.6}
.bbu-tinfo{display:flex;flex-direction:column;min-width:0}
.bbu-title{font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bbu-by{font-size:12px;opacity:.7}
.bbu-plays{font-family:var(--bbd-df);font-weight:800;font-size:13px}
.bbu-now{align-items:center;text-align:center}
.bbu-vinyl{width:180px;height:180px;margin:6px 0;border-radius:50%;display:grid;place-items:center;background:repeating-radial-gradient(circle,#0b0310 0 2px,#22102e 2px 4px);box-shadow:0 18px 40px -16px rgba(0,0,0,.7);animation:spin 3.5s cubic-bezier(.2,.8,.2,1) both}
.bbu-now:hover .bbu-vinyl{animation-name:spinb}
.bbu-disc{width:64px;height:64px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 7px rgba(0,0,0,.25)}
.bbu-nt{font-family:var(--bbd-df);font-weight:900;font-stretch:115%;font-size:22px;line-height:1.05}
.bbu-na{opacity:.75;font-size:13px}
.bbu-facts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;width:100%}
.bbu-fact{background:rgba(255,255,255,.08);border-radius:12px;padding:10px 6px;display:flex;flex-direction:column;gap:2px}
.bbu-fv{font-family:var(--bbd-df);font-weight:900;font-size:18px}
.bbu-fl{font-size:11px;opacity:.7}
@keyframes rise{from{opacity:0;transform:translateY(14px)}}
@keyframes grow{from{transform:scaleX(0)}}
@keyframes up{from{transform:scaleY(0)}}
@keyframes spin{from{transform:rotate(-270deg)}}
@keyframes spinb{from{transform:rotate(-270deg)}}`,
  },
} satisfies Look;
