// My sky: what you have, what to do next, the price, and the sun on its way down.
import { $, $$, calm, onTheme } from "./common.js";
import { S, busy, account, on, live, locked, act, entry, connect } from "./desk.js";
import { usd, coin, signed, put, h, ink, lineChart, price, clock } from "./kit.js";
import { today } from "./feed.js";

const hello = $("#hello"), sun = $$(".arc img"), skip = $("#skip"), firsts = $("#firsts");
if (live) firsts.remove();
const greet = (p) => (document.documentElement.dataset.theme === "night" ? "Good evening" : p < 0.36 ? "Good morning" : p < 0.68 ? "Good afternoon" : p < 0.9 ? "Good evening" : "Nearly sunset");
const li = (e) => { const [k, t, n] = entry(e); return h("li", {}, ink(k), h("b", {}, t), h("span", { className: "n" }, n), h("span", { className: "when" }, e.when)); };

// The price chart: a real day from Hyperliquid, or what this page has seen since you opened it.
const chart = lineChart($("#pxChart"), { height: 210, unit: (v) => `$${price(v)}`, title: "HYPE's price", color: "var(--leaf)" }); let past = null, seen = [], drawn = 0;
const hour = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const load = () => today().then((c) => { past = c.length > 2 ? c : null; paint(true); }).catch(() => {}); load(); setInterval(() => document.hidden || load(), 3e5);
function paint(force) {
  if (!S?.price.mid) return; const mid = S.price.mid, now = Date.now(), use = past && S.price.src !== "gust" && (S.price.real || live);
  if (seen.at(-1)?.v !== mid) seen.push({ v: mid, label: hour(now) }); if (seen.length > 200) seen.shift(); if (!force && now - drawn < 4000) return; drawn = now;
  const pts = use ? [...past.map((x) => ({ v: x.v, label: hour(x.at) })), { v: mid, label: "now" }] : seen; chart(pts); put("pxT", use ? "HYPE today" : "HYPE since you opened this page", true);
  const d = pts.length > 1 ? (mid / pts[0].v - 1) * 100 : 0; put("pxSub", `$${price(mid)} now${pts.length > 1 ? `, ${Math.abs(d) < 0.05 ? "about where it started" : `${d > 0 ? "up" : "down"} ${Math.abs(d).toFixed(1)}%`}` : ""}. ${use ? "Real price from Hyperliquid, last 24 hours." : S.price.real ? "Real price from Hyperliquid." : "A made-up price."}`, true);
}
let logAt = null;
on((s) => {
  const m = s.me, d = s.day, open = live && !m;
  put("hello", greet(d.p), true);
  put("helloSub", open ? "Connect a wallet to see what is yours." : m.shares * s.pps + m.pendIn + m.pendOut < 0.01 ? `You have $${usd(m.cash)}${live ? "" : " of practice money"} and nothing in the cloud yet.` : `You own ${m.part < 0.01 ? "a sliver" : `${m.part.toFixed(m.part < 1 ? 2 : 1)}%`} of the cloud.`, true);
  put("inCloud", m ? `$${usd(m.worth)}` : "-"); put("inCloudSub", m ? (m.shares ? `At $${s.pps.toFixed(4)} a share` : "Nothing yet") : "", true);
  put("inPocket", m ? `$${usd(m.cash)}` : "-"); put("inPocketSub", m ? `and ${coin(m.hype)} HYPE` : "", true);
  put("onWay", m ? `$${usd(m.pendIn + m.pendOut)}` : "-"); put("onWaySub", m ? (m.pendIn && m.pendOut ? "Going in and coming out" : m.pendIn ? "Going in" : m.pendOut ? "Coming out" : "Nothing on its way") : "", true);
  if (live) $("#gain").closest("div").hidden = true; else { put("gain", m.gain === null ? "$0.00" : signed(m.gain).replace(/^([+\u2212]?)/, "$1$")); $("#gain").className = m.gain > 0.005 ? "gainUp" : m.gain < -0.005 ? "gainDown" : ""; put("gainSub", m.gain === null ? "Starts when you put money in" : "Practice gain or loss", true); }
  if (!live) { for (const k of ["ask", "in", "swap", "out"]) $(`#f-${k}`).classList.toggle("done", !!m.done[k]); firsts.hidden = ["ask", "in", "swap", "out"].every((k) => m.done[k]); }
  // the sun on its arc
  const t = Math.min(1, Math.max(0, d.p)), x = ((1 - t) ** 2 * 14 + 2 * t * (1 - t) * 150 + t * t * 286) / 3, y = (((1 - t) ** 2 * 118 - 2 * t * (1 - t) * 62 + t * t * 118) / 130) * 100; for (const i of sun) { i.style.left = `${x}%`; i.style.top = `${y}%`; }
  const waiting = s.pendIn + s.pendOut;
  put("sunT", live ? "Sunset" : d.left < 1.6 ? "Sunset" : `Sunset in ${clock(d.left)}`, true); skip.textContent = live ? "Serve everyone now" : "Skip to sunset"; skip.disabled = busy || (live ? locked || !account || !s.flags.settle || !!s.missing || waiting < 0.005 : d.left < 1.6);
  if (live && !account) { skip.textContent = "Connect a wallet"; skip.disabled = busy; }
  if (s.log && s.log[0]?.id !== logAt) { logAt = s.log[0]?.id; const mine = s.log.filter((e) => e.mine || (e.kind === "sunset" && !live)).slice(0, 5); $("#mineLog").replaceChildren(...(mine.length ? mine.map(li) : [h("li", { className: "none" }, "Nothing yet. What you do will show up here.")])); }
  paint();
});
onTheme(() => S && put("hello", greet(S.day.p), true));
if (live) $("#sunP").textContent = "There is no clock on a real cloud. When it serves people, everyone waiting is let in or paid out at one price. Anyone may ring the bell.";
skip.addEventListener("click", () => (live && !account ? connect() : act.sunset()));
addEventListener("sunset", () => { const f = $("#flyer"); if (calm()) return; f.classList.remove("go"); void f.offsetWidth; f.classList.add("go"); });
