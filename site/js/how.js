// How it works: the marked cloud, and one trade drawn second by second.
import { $, $$, calm, fill } from "./common.js";
const parts = $$(".partlist details"), dots = $$(".dot"), show = (k) => dots.forEach((d) => d.setAttribute("aria-pressed", d.dataset.part === k));
parts.forEach((d) => d.addEventListener("toggle", () => { if (d.open) { show(d.id.slice(2)); parts.forEach((o) => { if (o !== d) o.open = false; }); } }));
dots.forEach((b) => b.addEventListener("click", () => { $(`#p-${b.dataset.part}`).open = true; show(b.dataset.part); })); show("vault");

const svg = $("#plot"), time = $("#time"), T1 = 1, T2 = 2.4, T3 = 3.1, END = 8, NS = "http://www.w3.org/2000/svg";
const BEATS = [[0, "The price is up. The pot holds 40 HYPE, and the counterweight is also 40, so it is level."], [T1, "Someone sells it 10 HYPE. It now holds 50, but the counterweight is still 40. Ten coins have nothing to balance them yet."], [T2, "The cloud sees the difference and sends an order to Hyperliquid."], [T3, "The order goes through. The counterweight is 50 as well, and the pot is level again."]];
const el = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) k === "style" ? (e.style.cssText = a[k]) : e.setAttribute(k, a[k]); if (t !== undefined) e.textContent = t; return e; };
function draw() {
  const W = svg.clientWidth, H = svg.clientHeight; if (!W) return; const s = +time.value, small = W < 560, L = 4, R = small ? 12 : 172, B = 34, Y = (v) => 26 + (H - B - 26) * (1 - (v - 36.5) / 17), X = (t) => L + ((W - L - R) * t) / END, x = X(s);
  const held = s < T1 ? `M${X(0)} ${Y(40)}H${x}` : `M${X(0)} ${Y(40)}H${X(T1)}V${Y(50)}H${x}`, short = s < T3 ? `M${X(0)} ${Y(40)}H${x}` : `M${X(0)} ${Y(40)}H${X(T3)}V${Y(50)}H${x}`, now = s < T1 ? 40 : 50, sh = s < T3 ? 40 : 50;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.replaceChildren(); const add = (...a) => svg.append(el(...a));
  for (const v of [40, 50]) { add("path", { d: `M${L} ${Y(v)}H${W - R}`, class: "grid" }); add("text", { x: L, y: Y(v) + (v > 45 ? -10 : 23), class: "soft" }, `${v} HYPE`); }
  for (let t = 0; t <= END; t += small ? 2 : 1) add("text", { x: X(t), y: H - 6, class: "soft", "text-anchor": t ? "middle" : "start" }, `${t} s`);
  if (s > T1) add("rect", { x: X(T1), y: Y(50), width: Math.max(0, X(Math.min(s, T3)) - X(T1)), height: Y(40) - Y(50), fill: "#ff7a5c", opacity: 0.34 });
  if (s > T1 + 0.5 && X(Math.min(s, T3)) - X(T1) > 84) add("text", { x: (X(T1) + X(Math.min(s, T3))) / 2, y: (Y(40) + Y(50)) / 2 + 5, style: "fill:var(--badT)", "text-anchor": "middle" }, "not balanced");
  const same = now === sh, o = same ? 3 : 0; add("path", { d: short, fill: "none", style: "stroke:var(--sea)", "stroke-width": 5, "stroke-linejoin": "round", transform: `translate(0 ${o})` }); add("path", { d: held, fill: "none", style: "stroke:var(--leaf)", "stroke-width": 5, "stroke-linejoin": "round", transform: `translate(0 ${-o})` });
  add("circle", { cx: x, cy: Y(sh) + o, r: 7, style: "fill:var(--sea);stroke:var(--ground)", "stroke-width": 2 }); add("circle", { cx: x, cy: Y(now) - o, r: 7, style: "fill:var(--leaf);stroke:var(--ground)", "stroke-width": 2 });
  time.style.width = `${W - L - R + 34}px`; time.setAttribute("aria-valuetext", `${s.toFixed(1)} seconds. HYPE in the pot ${now}, counterweight ${sh}`); const tx = small ? Math.min(x, W - 120) : x + 16; add("text", { x: tx, y: Y(now) - (small ? 18 : same ? 8 : -5), style: "fill:var(--leaf)" }, small ? "In the pot" : `In the pot ${now}`); add("text", { x: tx, y: Y(sh) + (small ? 28 : same ? 22 : 5), style: "fill:var(--link)" }, small ? "Counterweight" : `Counterweight ${sh}`);
  $("#timeO").textContent = `${s.toFixed(1)} s`; const b = BEATS.findLast((q) => s >= q[0])[1]; if ($("#beat").textContent !== b) $("#beat").textContent = b;
}
const play = $("#play"); let id = 0; const stop = () => { cancelAnimationFrame(id); id = 0; play.textContent = +time.value >= END ? "Play again" : "Play"; };
play.addEventListener("click", () => { if (id) return stop(); if (+time.value >= END) time.value = 0; if (calm()) { time.value = END; fill(time); draw(); return stop(); } play.textContent = "Pause"; let last = performance.now(), v = +time.value; const f = (t) => { v += (t - last) / 1000; last = t; time.value = Math.min(END, v); fill(time); draw(); if (v < END) id = requestAnimationFrame(f); else stop(); }; id = requestAnimationFrame(f); });
time.addEventListener("input", () => { if (id) stop(); draw(); }); time.value = 4.2; fill(time); new ResizeObserver(draw).observe(svg); draw();
