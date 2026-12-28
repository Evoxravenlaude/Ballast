// The cloud: is it level, what does it hold, how has a share done.
import { $, $$, calm } from "./common.js";
import { S, on, live, act } from "./desk.js";
import { usd, coin, put, h, mk, lineChart, show } from "./kit.js";

if (live) { $("#gusts").remove(); }
const beam = $("#beam"), arm = mk("g", { class: "arm" }), text = (x, y, c) => mk("text", { x, y, class: c }), L = [text(130, 0, "big"), text(130, 0, "")], R = [text(470, 0, "big"), text(470, 0, "")]; let tilt = 0, to = 0, v = 0, id = 0;
// Drawn with the same loose line as the rest of the ink: a post, an arm, a sack of coins and a balloon pulling the other way.
beam.append(mk("path", { d: "M301 118C299 168 303 224 300 292M250 297C276 291 326 292 352 296", fill: "none", style: "stroke:var(--ink)", "stroke-width": 7, "stroke-linecap": "round" }), arm); arm.append(mk("path", { d: "M128 119C190 114 246 121 300 117S412 121 472 116", fill: "none", style: "stroke:var(--ink)", "stroke-width": 8, "stroke-linecap": "round" }), mk("circle", { cx: 300, cy: 117, r: 11, class: "dab" }));
const hang = [mk("g"), mk("g")]; beam.append(...hang);
const line = (d, w = 4) => mk("path", { d, fill: "none", style: "stroke:var(--ink)", "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round" });
hang[0].append(line("M0 2C-1 14 1 26 0 40"), mk("path", { d: "M-40 62C-46 44-22 38 0 40S46 44 40 62C50 92 36 112 0 112S-50 92-40 62Z", style: "fill:var(--leaf)" })); hang[1].append(line("M0 2C-1 14 1 26 0 40"), mk("path", { d: "M-40 62C-46 44-22 38 0 40S46 44 40 62C50 92 36 112 0 112S-50 92-40 62Z", style: "fill:var(--sea)" }));
hang[0].append(...L); hang[1].append(...R); for (const t of [...L, ...R]) t.setAttribute("x", 0); [L, R].forEach((g) => { g[0].setAttribute("y", 146); g[1].setAttribute("y", 170); });
const place = () => { const r = (tilt * Math.PI) / 180, w = 172, c = Math.cos(r) * w, s = Math.sin(r) * w; arm.setAttribute("transform", `rotate(${tilt.toFixed(2)} 300 117)`); hang[0].setAttribute("transform", `translate(${(300 - c).toFixed(1)} ${(118 - s).toFixed(1)})`); hang[1].setAttribute("transform", `translate(${(300 + c).toFixed(1)} ${(118 + s).toFixed(1)})`); };
const swing = () => { if (id) return; let last = performance.now(); const f = (t) => { const dt = Math.min(0.05, (t - last) / 1000); last = t; v += (46 * (to - tilt) - 5 * v) * dt; tilt += v * dt; if (calm() || (Math.abs(v) < 0.02 && Math.abs(to - tilt) < 0.02)) { tilt = to; v = 0; id = 0; return place(); } place(); id = requestAnimationFrame(f); }; id = requestAnimationFrame(f); }; place();

const NAMES = [["On Elysium", "Used for swaps and for paying people out"], ["On Hyperliquid", "Stands behind the counterweight"], ["On its way between the two", "This trip takes about a day on a real network"]];
$("#places").append(...NAMES.map(([t, d], i) => h("div", { className: `k${i}` }, h("dt", {}, t), h("dd", { id: `pl${i}` }), h("dd", { className: "note" }, d)))); $("#split").append(...NAMES.map((_, i) => h("i", { className: `c${i}`, id: `sp${i}` })));
const hist = lineChart($("#hist"), { height: 230, unit: (x) => `$${x.toFixed(4)}`, title: "Price of one share" }); let past = "";
$$("[data-gust]").forEach((b) => b.addEventListener("click", () => { act.gust(+b.dataset.gust); if (!calm()) { v += -40 * Math.sign(+b.dataset.gust); swing(); } })); $("#crowd")?.addEventListener("click", () => act.crowd());
on((s) => {
  const off = s.held - s.short, level = Math.abs(off) <= Math.max(1.2, s.held * 0.05), none = !s.hasHedge || (s.held < 0.01 && Math.abs(s.short) < 0.01);
  const mood = s.missing ? s.missing : s.unread ? "Its counterweight can't be read right now." : none ? "It holds no HYPE at the moment, so there is nothing to balance." : level ? "Calm. The counterweight matches the coins." : off > 0 ? "A little heavy. The counterweight is catching up." : "A little light. The counterweight is catching up.";
  put("helloSub", mood, true); put("hello", s.missing ? "Hazy" : none || level ? "Fair weather" : "A breeze", true);
  put("nav", `$${usd(s.nav)}`); put("navSub", s.missing ? "At the last sunset" : "Coins, dollars and the counterweight together", true); put("pps", `$${s.pps.toFixed(4)}`); const ch = (s.pps / s.lastPps - 1) * 100; put("ppsSub", !s.lastPps || Math.abs(ch) < 0.005 ? "Same as the last sunset" : `${ch > 0 ? "Up" : "Down"} ${Math.abs(ch).toFixed(2)}% since the last sunset`, true);
  put("cap", s.room === Infinity ? "No limit" : `$${show(Math.floor(s.room))}`); put("capSub", s.cap ? `It stops at $${show(s.cap)}` : "", true); put("queue", `$${usd(s.pendIn + s.pendOut)}`); put("queueSub", `$${usd(s.pendIn)} going in, $${usd(s.pendOut)} coming out`, true);
  L[0].textContent = `${coin(s.held)} HYPE`; L[1].textContent = "in the pot"; R[0].textContent = s.unread ? "Not known" : `${coin(s.short)} HYPE`; R[1].textContent = "counterweight"; to = s.unread || none ? 0 : -Math.max(-13, Math.min(13, (off / Math.max(12, s.held)) * 70)); swing();
  beam.setAttribute("aria-label", `A balance: ${coin(s.held)} HYPE in the pot, ${s.unread ? "counterweight not known" : `${coin(s.short)} HYPE of counterweight`}`); const g = s.gust, m = (x) => `${x < 0 ? "lost" : "made"} $${usd(Math.abs(x))}`; put("beamSay", g && Math.abs(g.by) > 0.004 && level ? `HYPE ${g.by < 0 ? "fell" : "rose"} ${Math.abs(g.by * 100).toFixed(1)}%. The coins ${m(g.coins)}. The counterweight ${m(g.weight)}.` : none ? "Nothing to balance." : s.unread ? "" : level ? "Level. If HYPE's price moves now, one side makes about what the other loses." : off > 0 ? `${coin(off)} HYPE has no counterweight yet.` : `The counterweight is ${coin(-off)} HYPE too big. It will shrink.`, true);
  const sum = s.places.reduce((a, b) => a + b, 0) || 1; s.places.forEach((x, i) => { put(`pl${i}`, `$${usd(x)}`, true); $(`#sp${i}`).style.flexGrow = x / sum; $(`#sp${i}`).hidden = x < 0.005; });
  const key = s.past.length + ":" + s.past.at(-1)?.v; if (key !== past) { past = key; hist(s.past.length > 1 ? s.past : []); put("histSub", s.past.length > 1 ? `${live ? "" : "Practice numbers. "}It can go down as well as up.` : "The line starts after the next sunset.", true); }
});
