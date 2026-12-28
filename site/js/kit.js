// Small helpers every app page uses: numbers, elements, amounts typed by people.
import { $, calm } from "./common.js";
export const num = (v, dec) => Number(v) / 10 ** dec;
export const show = (n, max = 2, min = 0) => (n !== 0 && Math.abs(n) < 10 ** -max ? n.toPrecision(2) : n.toLocaleString("en-US", { maximumFractionDigits: max, minimumFractionDigits: Math.min(min, max) }));
export const usd = (n) => (Math.abs(n) < 0.005 ? "0.00" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const coin = (n) => (Math.abs(n) < 5e-5 ? "0" : n.toLocaleString("en-US", { maximumFractionDigits: Math.abs(n) < 10 ? 4 : 2 })), signed = (n) => (Math.abs(n) < 0.005 ? "0.00" : `${n < 0 ? "\u2212" : "+"}${usd(Math.abs(n))}`);
export const price = (p) => (p ? p.toLocaleString("en-US", { maximumSignificantDigits: 6, minimumFractionDigits: p > 1 ? 2 : 0 }) : "none");
// "1,000" is a thousand; "100,50" is a hundred and a half, as much of the world writes it.
export const tidy = (t) => { t = t.trim().replace(/\s/g, ""); if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replaceAll(",", ""); else if (/^\d*,\d+$/.test(t)) t = t.replace(",", "."); return /^(\d+\.?\d*|\.\d+)$/.test(t) ? t : null; };
export const parse = (t) => { const s = tidy(t); return s === null ? null : Number(s); };
export const raw = (t, dec) => { const s = tidy(t); if (s === null) return null; const [a, b = ""] = s.split("."); return BigInt(a || 0) * 10n ** BigInt(dec) + BigInt(b.slice(0, dec).padEnd(dec, "0") || 0); };
export const plain = (n, dec = 6) => { const k = 10 ** dec, s = (Math.floor(n * k + 1e-6) / k).toFixed(dec); return s.includes(".") ? s.replace(/\.?0+$/, "") : s; };
export const h = (tag, props, ...kids) => { const e = document.createElement(tag); for (const k in props) k === "style" ? e.style.cssText = props[k] : k in e ? e[k] = props[k] : e.setAttribute(k, props[k]); e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return e; };
export const ink = (k) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), u = document.createElementNS("http://www.w3.org/2000/svg", "use"); s.setAttribute("class", "ink"); s.setAttribute("viewBox", "0 0 100 100"); s.setAttribute("aria-hidden", "true"); u.setAttribute("href", `#i-${k}`); s.append(u); return s; };
// Changes text only when it is different, with a short blur so the eye catches it.
export const put = (id, text, still) => { const e = typeof id === "string" ? $(`#${id}`) : id; if (!e || e.textContent === text) return; e.textContent = text; if (!still && !calm()) { e.classList.remove("fresh"); void e.offsetWidth; e.classList.add("fresh"); } };
export const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };
export const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
export const plainError = (e) => { const m = String(e?.shortMessage ?? e?.message ?? e); return /user rejected|denied/i.test(m) ? "You closed the request in your wallet. Nothing was sent." : /insufficient funds|total cost \(gas/i.test(m) ? "You need a little HYPE in this wallet to pay the network fee." : m.slice(0, 220); };
const NS = "http://www.w3.org/2000/svg"; export const mk = (n, at = {}, t) => { const e = document.createElementNS(NS, n); for (const k in at) k === "style" ? (e.style.cssText = at[k]) : e.setAttribute(k, at[k]); if (t !== undefined) e.textContent = t; return e; };
// One line chart for the whole product. points: [{ v, label }]. Touch or hover to read a value.
export function lineChart(box, { height = 200, unit = (v) => show(v, 4, 4), title = "", color = "var(--sea)" } = {}) {
  let pts = [], lines = null; const draw = (hover = null) => {
    const W = box.clientWidth, H = height; if (!W || pts.length < 2) { box.replaceChildren(); return; } const vs = pts.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = Math.max((hi - lo) * 0.18, Math.abs(hi) * 1e-4, 1e-9), a = lo - pad, b = hi + pad, R = 78, X = (i) => 5 + ((W - R - 5) * i) / (pts.length - 1), Y = (v) => 12 + (H - 44) * (1 - (v - a) / (b - a)), i = hover ?? pts.length - 1, p = pts[i];
    const s = mk("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${title}, from ${unit(vs[0])} to ${unit(vs.at(-1))}` });
    for (const v of hi - lo > 1e-9 ? [lo, hi] : [hi]) s.append(mk("path", { d: `M5 ${Y(v)}H${W - R}`, class: "grid" }), mk("text", { x: W - R + 10, y: Y(v) + 5, class: "soft" }, unit(v)));
    s.append(mk("path", { d: pts.map((q, k) => `${k ? "L" : "M"}${X(k).toFixed(1)} ${Y(q.v).toFixed(1)}`).join(""), fill: "none", style: `stroke:${color}`, "stroke-width": 3.5, "stroke-linejoin": "round", "stroke-linecap": "round" }), mk("circle", { cx: X(i), cy: Y(p.v), r: 7, class: "dotNow" }), mk("text", { x: Math.min(Math.max(X(i), 5), W - R), y: H - 6, "text-anchor": i > pts.length / 2 ? "end" : "start" }, `${unit(p.v)}${p.label ? `, ${p.label}` : ""}`)); lines = W; box.replaceChildren(s);
  };
  const at = (e) => { const r = box.getBoundingClientRect(); draw(Math.min(pts.length - 1, Math.max(0, Math.round(((e.clientX - r.left - 5) / (r.width - 83)) * (pts.length - 1))))); };
  box.addEventListener("pointermove", at); box.addEventListener("pointerdown", at); box.addEventListener("pointerleave", () => draw()); new ResizeObserver(() => box.clientWidth !== lines && draw()).observe(box); return (p) => { pts = p; draw(); };
}
