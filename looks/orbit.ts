import type { Look } from ".";

export default {
  name: "orbit",
  title: "Orbit-7 telemetry",
  style: "Green terminal",
  about: "A satellite's health on an old phosphor screen.",
  program: `root = Dashboard([term])
$pass = "HARTEBEEST"
term = Section("", [Box("crt", [head, orbitPanel, subsPanel, sigPanel, logPanel])])
head = Box("head", [Text("prompt", "orbit7@ground:~$ telemetry --live"), Box("titleline", [Text("title", "ORBIT-7"), Text("cursor", "█")]), Text("meta", "LEO 547 KM · INC 97.6° · REV 6,118 · ALL SYSTEMS NOMINAL EXCEPT COMMS")])
orbitPanel = Box("panel orbitp", [Text("ph", "[ ORBIT ]  NEXT PASS · PICK ONE"), Box("orbit", [Box("earth", []), Box("ring", []), Box("arm", [], null, null, {deg: p.deg})]), Box("passes", @Each(passes, "x", Box("pass", [Text("pst", x.st), Text("paos", "AOS " + x.aos), Text("pel", "EL " + x.el + "°")], $pass, x.st)))])
subsPanel = Box("panel subsp", [Text("ph", "[ SUBSYSTEMS ]"), Box("subs", @Each(subs, "s", Box("sub", [Text("sname", s.name), Box("meter", [Box("blocks", [], null, null, {p: s.p, c: s.c})]), Text("sst", "[" + s.st + "]")], null, null, {c: s.c})))])
sigPanel = Box("panel sigp", [Text("ph", "[ S-BAND SIGNAL ]  LAST PASS"), Box("wave", @Each(wave, "w", Box("w", [], null, null, {p: w.p}))), Box("sigline", [Text("sv", "PEAK -71 dBm"), Text("sv", "DOPPLER ±48 kHz"), Text("sv", "MARGIN 3.1 dB")])])
logPanel = Box("panel logp", [Text("ph", "[ EVENTS ]"), Box("log", @Each(log, "l", Box("ln", [Text("lt", l.t), Text("lm", l.m)])))])
p = @First(@Filter(passes, "st", "==", $pass == null ? "HARTEBEEST" : $pass))
passes = [{st: "SVALBARD", aos: "04:12", el: 41, deg: 72}, {st: "FAIRBANKS", aos: "05:47", el: 18, deg: 140}, {st: "HARTEBEEST", aos: "07:20", el: 62, deg: 215}, {st: "SANTIAGO", aos: "08:55", el: 33, deg: 290}, {st: "KOUROU", aos: "10:31", el: 9, deg: 340}]
subs = [{name: "POWER", st: "OK", p: 92, c: "#4dff88"}, {name: "THERMAL", st: "OK", p: 64, c: "#4dff88"}, {name: "ADCS", st: "OK", p: 99, c: "#4dff88"}, {name: "COMMS", st: "WARN", p: 47, c: "#ffcc33"}, {name: "PAYLOAD", st: "OK", p: 81, c: "#4dff88"}, {name: "PROPULSION", st: "IDLE", p: 38, c: "#4dff88"}]
log = [{t: "T+412:08:31", m: "DOWNLINK  1.84 GB  SVALBARD  BER 1e-7"}, {t: "T+412:07:02", m: "ECLIPSE EXIT  BATT 71%  CHARGING"}, {t: "T+412:05:44", m: "WARN  S-BAND MARGIN 3.1 dB  (< 4.0)"}, {t: "T+412:04:10", m: "ATTITUDE HOLD  NADIR  ERR 0.02°"}, {t: "T+412:02:57", m: "PAYLOAD  12 FRAMES  TILE 34N-018E"}]
wave = [{p: 3}, {p: 5}, {p: 9}, {p: 14}, {p: 22}, {p: 31}, {p: 42}, {p: 55}, {p: 67}, {p: 78}, {p: 88}, {p: 95}, {p: 99}, {p: 96}, {p: 89}, {p: 80}, {p: 69}, {p: 57}, {p: 45}, {p: 34}, {p: 24}, {p: 16}, {p: 10}, {p: 6}]`,
  theme: {
    ...{"mode": "dark", "font": "jetbrains-mono", "display": {"font": "jetbrains-mono"}, "light": {"page": "transparent", "ink": "#4dff88", "inkSecondary": "#4dff88", "inkMuted": "#1f8a45", "surface": "#031208", "accent": "#4dff88", "accentInk": "#031208", "border": "#1f8a45"}},
    css: `:scope{position:relative;color:#4dff88;background:radial-gradient(ellipse at center,#06200f 0,#031208 70%,#000 100%);border-radius:22px;overflow:hidden;text-shadow:0 0 6px rgba(77,255,136,.55);animation:power 1s ease-out both}
:scope::before{content:'';position:absolute;inset:0;z-index:3;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.35) 0 2px,transparent 2px 4px)}
:scope::after{content:'';position:absolute;inset:0;z-index:3;pointer-events:none;border-radius:22px;box-shadow:inset 0 0 90px rgba(0,0,0,.85),inset 0 0 18px rgba(77,255,136,.15)}
.bbu-crt{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:'head head' 'orbit subs' 'orbit sig' 'log log';gap:18px;padding:28px 30px 32px}
@container openui-dashboard (max-width: 700px){.bbu-crt{grid-template-columns:minmax(0,1fr);grid-template-areas:'head' 'orbit' 'subs' 'sig' 'log';padding:18px}}
.bbu-head{grid-area:head;display:flex;flex-direction:column;gap:6px;border-bottom:1px dashed #1f8a45;padding-bottom:14px}
.bbu-prompt{font-size:13px;color:#1f8a45}
.bbu-titleline{display:flex;align-items:baseline;gap:6px}
.bbu-title{font-family:var(--bbd-df);font-weight:800;font-size:clamp(44px,8cqi,80px);line-height:.9;letter-spacing:.04em;text-shadow:0 0 18px rgba(77,255,136,.9)}
.bbu-cursor{font-size:44px;animation:blink 1s steps(2,start) 4}
.bbu-meta{font-size:12px;letter-spacing:.08em}
.bbu-panel{display:flex;flex-direction:column;gap:12px;padding:14px;border:1px solid #1f8a45;background:rgba(77,255,136,.03)}
.bbu-orbitp{grid-area:orbit}
.bbu-subsp{grid-area:subs}
.bbu-sigp{grid-area:sig}
.bbu-logp{grid-area:log}
.bbu-ph{font-size:12px;letter-spacing:.12em;color:#4dff88}
.bbu-orbit{position:relative;width:min(100%,280px);aspect-ratio:1;align-self:center}
.bbu-earth{position:absolute;inset:32%;border-radius:50%;border:2px solid #4dff88;background:repeating-linear-gradient(0deg,rgba(77,255,136,.25) 0 1px,transparent 1px 9px),repeating-linear-gradient(90deg,rgba(77,255,136,.25) 0 1px,transparent 1px 9px);box-shadow:0 0 22px rgba(77,255,136,.4)}
.bbu-ring{position:absolute;inset:8%;border-radius:50%;border:1px dashed #4dff88;opacity:.7}
.bbu-arm{position:absolute;left:50%;top:50%;width:42%;height:1px;transform-origin:0 50%;rotate:calc(var(--deg) * 1deg - 90deg);background:linear-gradient(90deg,transparent,rgba(77,255,136,.6));transition:rotate .8s cubic-bezier(.2,.8,.2,1)}
.bbu-arm::after{content:'';position:absolute;right:-7px;top:-7px;width:14px;height:14px;background:#ffcc33;box-shadow:0 0 14px #ffcc33;clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}
.bbu-passes{display:flex;flex-direction:column;gap:2px;font-size:12.5px}
.bbu-pass{display:grid;grid-template-columns:minmax(0,1fr) 90px 64px;gap:8px;padding:4px 8px;cursor:pointer}
.bbu-pass:hover{background:rgba(77,255,136,.1)}
.bbu-pass[data-picked]{background:#4dff88;color:#031208;text-shadow:none}
.bbu-subs{display:flex;flex-direction:column;gap:9px;font-size:12.5px}
.bbu-sub{display:grid;grid-template-columns:96px minmax(0,1fr) 60px;align-items:center;gap:10px;color:var(--c)}
.bbu-meter{height:12px;background:repeating-linear-gradient(90deg,rgba(77,255,136,.12) 0 7px,transparent 7px 9px)}
.bbu-blocks{height:100%;width:calc(var(--p) * 1%);background:repeating-linear-gradient(90deg,var(--c) 0 7px,transparent 7px 9px);box-shadow:0 0 10px var(--c);transform-origin:left;animation:type 1.2s steps(14,end) both}
.bbu-sst{text-align:right}
.bbu-wave{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));align-items:center;gap:3px;height:110px}
.bbu-w{height:calc(var(--p) * 1%);background:#4dff88;box-shadow:0 0 8px #4dff88;transform-origin:center;animation:sig .9s steps(8,end) both}
.bbu-sigline{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:12px}
.bbu-sv{color:#4dff88}
.bbu-log{display:flex;flex-direction:column;gap:4px;font-size:12.5px}
.bbu-ln{display:grid;grid-template-columns:120px minmax(0,1fr);gap:14px}
.bbu-lt{color:#1f8a45}
.bbu-ln:nth-child(3) .bbu-lm{color:#ffcc33;text-shadow:0 0 6px rgba(255,204,51,.6)}
@keyframes power{0%{opacity:0;filter:brightness(4) saturate(0)}30%{opacity:1}100%{filter:none}}
@keyframes blink{50%{opacity:0}}
@keyframes type{from{scale:0 1}}
@keyframes sig{from{scale:1 0}}`,
  },
} satisfies Look;
