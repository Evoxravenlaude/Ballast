// The story page: one day. Scrolling moves the clock from morning to sunset, and the camera between the sea and the storm.
import { Sky, AIR, LIGHT, theme, loop, clamp, mix, ease } from "./sky.js";
import { Air } from "./air.js";
import { $, $$, calm, onCalm, onTheme, money } from "./common.js";

const root = document.documentElement, body = document.body, sky = new Sky($("#sky")), air = new Air($("#air"), sky), IMG = new URL("../img/", import.meta.url).href;
// How high the camera flies in each act, and what time it is there. Night runs its own clock.
const SETTING = { top: [2.0], sea: [0.14], gather: [0.95], trade: [2.0], weight: [2.08], storm: [3.4], rain: [1.0], home: [-0.02] };
const HOUR = { top: [490, 1230], sea: [540, 1290], gather: [640, 1370], trade: [780, 1460], weight: [950, 1550], storm: [1040, 1600], rain: [1085, 1680], home: [1120, 1780] };
const acts = $$("[data-act]").map((el) => ({ el, id: el.dataset.act, alt: SETTING[el.dataset.act][0], air: AIR.noon })), at = Object.fromEntries(acts.map((a, i) => [a.id, i]));

// Where the main clouds stand in each act: [x, y, width]. Wide screens first, tall phones second.
const SPOT = {
  hero: { top: [[0.67, 0.4, 0.8], [0.5, 0.29, 0.78]], trade: [[0.29, 0.44, 0.62], [0.47, 0.27, 0.66]], weight: [[0.7, 0.4, 0.62], [0.52, 0.24, 0.62]] },
  puff: { gather: [[0.7, 0.45, 0.6], [0.5, 0.27, 0.66]], rain: [[0.3, 0.3, 0.62], [0.5, 0.2, 0.72]] },
};
const pick = (o, id) => o[id][sky.tall ? 1 : 0];
const hero = { tex: "hero", par: 1, dy: 0 }, puff = { tex: "cu1", par: 1, ph: 2 }, storm = { tex: "cb", ph: 4 }, word = { tex: "word", mirror: true, x: 0.5, ph: 1 };
const far = [
  { tex: "cu3", x: 0.06, alt: 2.36, w: 0.3, par: 0.7, far: 0.3, ph: 3 }, { tex: "cu2", x: 0.96, alt: 1.6, w: 0.44, par: 1.25, ph: 5 }, { tex: "cu1", x: 0.1, alt: 1.32, w: 0.52, par: 1.3, flip: 1, ph: 6 },
  { tex: "cu2", x: 0.86, alt: 0.52, w: 0.34, par: 0.75, far: 0.25, ph: 7 }, { tex: "cu3", x: -0.01, alt: 0.66, w: 0.28, par: 0.8, far: 0.22, ph: 8 }, { tex: "cu3", x: 0.92, alt: 2.72, w: 0.4, par: 1.1, flip: 1, ph: 9 },
  { tex: "cu1", x: 0.08, alt: 3.05, w: 0.56, par: 1.1, ph: 10 }, { tex: "cu2", x: 0.98, alt: 3.55, w: 0.6, par: 1.15, flip: 1, ph: 11 }, { tex: "cu2", x: 0.16, alt: 3.72, w: 0.5, par: 0.9, ph: 12 },
  { tex: "cu2", x: 0.2, alt: 0.16, w: 0.15, par: 0.5, far: 0.5, ph: 13, low: 1 }, { tex: "cu3", x: 0.86, alt: 0.2, w: 0.12, par: 0.5, far: 0.55, ph: 14, low: 1 }];
sky.clouds = [...far.filter((c) => c.par < 1), storm, puff, hero, word, ...far.filter((c) => c.par >= 1)];

// ------------------------------------------------------------------ scroll to camera
let marks = [], cam = SETTING.top[0], pos = 0, now = "", idle = 0;
const under = $("footer .under");
const holds = $$(".hold");
const measure = () => { const svh = parseFloat(getComputedStyle(holds[0]).minHeight) || innerHeight; holds.forEach((h) => { h.style.top = short.matches ? "" : `${Math.min(0, svh - h.offsetHeight)}px`; }); // words taller than the screen scroll first, then pin at their end
  const H = innerHeight, max = root.scrollHeight - H; SETTING.home[0] = acts[at.home].alt = clamp((H - under.offsetHeight) / H, 0.2, 0.48) - 0.5; // the shoreline sits just above the footer text
  low(); marks = acts.map((a) => { const t = a.el.getBoundingClientRect().top + scrollY; return { a: Math.min(t, max), b: Math.min(max, Math.max(t, t + a.el.offsetHeight - H)) }; }); };
// The light for each act comes from the chosen theme. In the last act the sun touches the sea.
const low = () => { const L = LIGHT[theme()]; for (const a of acts) a.air = AIR[L[a.id]]; const h = acts[at.home]; if (h.air === AIR.sunset) h.air = { ...AIR.sunset, sun: [0.5, 0.5 + SETTING.home[0] - 0.012] }; };
const where = () => { // position along the acts: 2.0 is act two, 2.5 is halfway to act three
  const s = scrollY; for (let i = marks.length - 1; i >= 0; i--) if (s >= marks[i].a) { const m = marks[i], n = marks[i + 1]; return !n || s <= m.b ? i : i + clamp((s - m.b) / Math.max(1, n.a - m.b)); } return 0;
};
// Turning a phone changes how long every act is. Remember the act and how far into it, and go back there.
const short = matchMedia("(max-height:600px)"); let seat = [0, 0, 0], wasW = innerWidth, wasShort = short.matches;
const sit = () => { const p = where(), i = Math.floor(p), m = marks[i]; seat = [i, p - i, m ? clamp((scrollY - m.a) / Math.max(1, m.b - m.a)) : 0]; };
const reseat = () => { const [i, f, u] = seat, m = marks[i], n = marks[i + 1]; if (m) scrollTo({ top: f && n ? mix(m.b, n.a, f) : mix(m.a, m.b, u), behavior: "instant" }); };
const near = (id) => clamp(1 - Math.abs(pos - at[id]) * 1.6); // 1 inside an act, fading to 0 on the way out
const between = (spots, order) => { // blend a cloud's place between the acts that use it
  const ids = order.filter((k) => spots[k]); let a = ids[0], b = a, t = 0;
  for (let i = 0; i < ids.length; i++) { if (pos >= at[ids[i]]) { a = ids[i]; b = ids[i + 1] ?? a; } } if (a !== b) t = ease(clamp(pos - (at[b] - 1)));
  const p = pick(spots, a), q = pick(spots, b); return p.map((v, i) => mix(v, q[i], t));
};
const ORDER = acts.map((a) => a.id);
const enter = {
  sea: () => sky.ripple(0.6, sky.horizon() + 0.12), storm: () => { idle = 0.7; }, rain: () => air.pour(3), home: () => { sky.load(["word"], IMG); },
};

// ------------------------------------------------------------------ the shop and the scales
let share = 1, hype = 40, sold = 0, bought = 0, coming = 0, move = -20, held = false, lift = 0, liftV = 0, push = 0, pushV = 0, grabbed = null;
const mine = $("#mine"), rest = $("#rest"), deal = $("#deal");
const gather = () => { const m = +mine.value, r = +rest.value, p = (m / (m + r)) * 100; $("#mineO").textContent = `$${m.toLocaleString("en-US")}`; $("#restO").textContent = `$${r.toLocaleString("en-US")}`; $("#own").textContent = p > 99.95 ? "all" : `${p.toFixed(1)}%`; mine.setAttribute("aria-valuetext", `$${m}. You own ${p.toFixed(1)}%`); rest.setAttribute("aria-valuetext", `$${r}. You own ${p.toFixed(1)}%`); share = 0.5 + 0.62 * Math.sqrt((m + r) / 6000); wake(); };
mine.addEventListener("input", gather); rest.addEventListener("input", gather);

const board = (t) => { deal.textContent = t; $("#kept").textContent = `$${(Math.min(sold, bought) * 0.05).toFixed(2)}`; weigh(); };
const visit = (kind) => {
  const row = $(kind === "sell" ? "#bid" : "#ask"); row.classList.add("hit"); setTimeout(() => row.classList.remove("hit"), 900);
  if (kind === "buy" && hype - coming <= 0) return board("Nothing left on board. Sell it some first.");
  if (air.birds.length >= 6 && !calm()) return; if (kind === "buy") coming++;
  const done = () => { if (kind === "buy") coming--; if (kind === "sell") { hype++; sold++; } else { hype--; bought++; } push += kind === "sell" ? 0.03 : -0.03; board(`${hype} HYPE on board.`); };
  if (calm()) done(); else { air.swift(Math.random() < 0.5 ? -1 : 1, kind === "sell" ? "HYPE" : "usd", kind === "sell" ? "usd" : "HYPE", done); wake(); }
};
$("#sell").addEventListener("click", () => visit("sell")); $("#buy").addEventListener("click", () => visit("buy"));

const px = $("#px"), airOn = $("#airOn");
const weigh = () => {
  move = +px.value; held = airOn.checked; const coins = Math.round((hype * 30 * move) / 100), short = held ? -coins : 0;
  $("#pxO").textContent = `${move > 0 ? "+" : move < 0 ? "−" : ""}${Math.abs(move)}%`; $("#sCoins").textContent = money(coins); $("#sShort").textContent = held ? money(short) : "None"; $("#sNet").textContent = money(coins + short); px.setAttribute("aria-valuetext", `HYPE ${move < 0 ? "down" : "up"} ${Math.abs(move)}%. Together ${money(coins + short)}`); wake();
};
px.addEventListener("input", weigh); airOn.addEventListener("change", weigh);
const tell = (id, t) => { const e = $(id); e.textContent = ""; requestAnimationFrame(() => { e.textContent = t; }); }; // cleared first, so a repeat is read out again
$("#pour").addEventListener("click", () => { if (!calm()) air.pour(3); tell("#poured", "Your slice is back with you as digital dollars."); wake(); });

// ------------------------------------------------------------------ touching the sky
const nudged = () => { $("#nudged").textContent = "It drifts back this time. A real counterweight can slip, and then the cloud loses money."; };
$("#nudge").addEventListener("click", () => { pushV = 1.5; nudged(); wake(); });
const over = (x, y) => { const b = sky.box(hero); return near("top") > 0.6 && x > b[0] + b[2] * 0.14 && x < b[0] + b[2] * 0.86 && y > b[1] + b[3] * 0.14 && y < b[1] + b[3] * 0.84; };
const free = (e) => !e.target.closest("a,button,input,label,.txt,header,dialog,footer .under");
addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; sky.ptr = [e.clientX / sky.W, e.clientY / sky.H]; if (grabbed !== null) push = clamp((e.clientY - grabbed) / sky.H, -0.25, 0.4); else body.style.cursor = free(e) && over(...sky.ptr) ? "grab" : ""; if (sky.ptr[1] > sky.horizon() + 0.02 && Math.random() < 0.12) sky.ripple(...sky.ptr); wake(); }, { passive: true });
document.addEventListener("pointerleave", () => { sky.ptr = null; });
addEventListener("pointerdown", (e) => {
  if (!free(e)) return; const x = e.clientX / sky.W, y = e.clientY / sky.H;
  if (over(x, y)) { if (e.pointerType === "mouse") { grabbed = e.clientY; body.style.cursor = "grabbing"; e.preventDefault(); } else pushV = 1.5; nudged(); }
  else if (near("storm") > 0.5 && !calm()) air.strike(x); if (y > sky.horizon()) sky.ripple(x, y); wake();
});
addEventListener("pointerup", () => { if (grabbed !== null) { grabbed = null; body.style.cursor = ""; } });

// ------------------------------------------------------------------ your drop
const you = $("#you"), YOU = { top: [0.5, 1.12], sea: [0.68, 0.7], storm: [0.8, 0.36], rain: [0.34, 0.6], home: [0.5, 0.6] }, YOUT = { top: [0.5, 1.12], sea: [0.62, 0.42], storm: [0.5, 0.3], rain: [0.56, 0.42], home: [0.5, 0.6] };
const dropAt = (id) => { if (id === "gather") { const b = sky.box(puff); return [b[0] + b[2] * 0.56, b[1] + b[3] * 0.62]; } if (id === "trade" || id === "weight") { const b = sky.box(hero); return [b[0] + b[2] * 0.52, b[1] + b[3] * 0.6]; } const p = [...(sky.tall ? YOUT : YOU)[id]]; if (id === "sea") p[1] = sky.horizon() + (sky.tall ? -0.035 : 0.05); return p; };
let yx = 0.5, yy = 1.1;
const drop = (dt) => {
  const i = Math.floor(pos), t = ease(pos - i), a = dropAt(ORDER[i]), b = dropAt(ORDER[Math.min(i + 1, ORDER.length - 1)]), k = calm() ? 1 : 1 - Math.exp(-7 * dt), bob = calm() ? 0 : Math.sin(sky.t * 1.6) * 0.007;
  yx = mix(yx, mix(a[0], b[0], t), k); yy = mix(yy, mix(a[1], b[1], t) + bob, k); const end = clamp((at.home - pos) * 3), s = mix(0.85, 1.15, near("sea")); if (pos > at.home - 0.05 && !drop.in) { drop.in = true; sky.ripple(yx, sky.horizon() + 0.16); } else if (pos < at.home - 0.3) drop.in = false;
  you.style.transform = `translate(${(yx * sky.W).toFixed(1)}px,${(yy * sky.H).toFixed(1)}px) scale(${s.toFixed(3)})`; you.style.opacity = (clamp(pos * 3) * end).toFixed(2);
};

// ------------------------------------------------------------------ every frame
const clockText = $("#alt"), words = acts.map((a) => $(".txt", a.el)), seen = []; let shown = "", dark = false;
function tick(dt) {
  pos = where(); const i = Math.floor(pos), t = ease(pos - i), A = acts[i], B = acts[Math.min(i + 1, acts.length - 1)], still = calm();
  sky.cam = cam = still ? mix(A.alt, B.alt, t) : mix(cam, mix(A.alt, B.alt, t), 1 - Math.exp(-11 * dt)); sky.blend(A.air, B.air, t); sky.pull = A.id === "home" ? 0 : B.id === "home" ? 1 - t : 1;
  const id = acts[Math.round(pos)].id; if (id !== now) { now = id; if (!still) enter[id]?.(); else if (id === "home") enter.home(); }
  // springs: a nudge from the visitor, and the pull of the market
  if (grabbed === null) { pushV += (-26 * push - 3.4 * pushV) * dt; push += pushV * dt; if (still) push = pushV = 0; }
  const want = near("weight") * clamp((hype * 30 * move * (held ? 0 : 1)) / 100 / -2200, -0.17, 0.2); liftV += (30 * (want - lift) - 6.5 * liftV) * dt; lift += liftV * dt; if (still) { lift = want; liftV = 0; }
  const spot = between(SPOT.hero, ORDER); hero.x = spot[0]; hero.alt = (pos < at.trade - 0.6 ? SETTING.top[0] : mix(SETTING.trade[0], SETTING.weight[0], ease(clamp(pos - at.trade)))) + 0.5 - spot[1]; hero.w = spot[2]; hero.dy = push + lift; hero.a = pos > at.storm + 0.5 ? 0 : 1;
  const g = between(SPOT.puff, ORDER); puff.x = g[0]; puff.w = g[2] * mix(share, 1.12, ease(clamp(pos - at.gather - 1))); puff.alt = (pos < at.storm ? SETTING.gather[0] : SETTING.rain[0]) + 0.5 - g[1];
  storm.x = sky.tall ? 0.5 : 0.5; storm.alt = SETTING.storm[0] + (sky.tall ? 0.18 : 0.02); storm.w = sky.tall ? 0.95 : 0.92; storm.a = near("storm") > 0 ? 1 : 0;
  word.w = Math.min(sky.tall ? 0.74 : 0.86, ((0.5 + SETTING.home[0]) * sky.H * 2.93) / (0.8 * sky.unit)); // never taller than the sky above the sea
  word.alt = (sky.box(word)[3] || 0) * 0.27; word.a = near("home"); for (const c of far) { c.dx = still ? 0 : Math.sin(sky.t * 0.05 + c.ph) * 0.02; if (c.low) c.a = 1 - word.a; }
  const src = near("rain") > 0.4 ? puff : hero, b = sky.box(src); air.src = [b[0] + b[2] / 2, b[1] + b[3] * 0.6, b[2] * 0.6]; air.reach = sky.tall ? 0.16 : 0.42; air.riseTo = held && !still ? near("weight") * clamp(0.35 + Math.abs(move) / 34) : 0;
  if (near("storm") > 0.75 && !still && (idle -= dt) < 0) { idle = 4.5 + Math.random() * 4; air.strike(0.2 + Math.random() * 0.6); }
  sky.step(dt); air.step(dt); sky.draw(); air.draw(near("storm") > 0.5 || theme() === "night" ? "#fff" : "#1b2150"); drop(dt);
  const d = near("storm") > 0.45; if (d !== dark) { dark = d; body.classList.toggle("dark", d); }
  words.forEach((w, k) => { const o = clamp(1.7 - Math.abs(pos - k) * 5).toFixed(2); if (w && o !== seen[k]) { seen[k] = o; w.style.opacity = o; w.style.pointerEvents = +o ? "" : "none"; } }); // gone before the light changes
  const h = theme() === "night" ? 1 : 0, mins = Math.round(mix(HOUR[A.id][h], HOUR[B.id][h], pos - i) / 5) * 5 % 1440, m = `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`; if (m !== shown) { shown = m; clockText.textContent = m; }
  const again = !still || air.busy || sky.dirty; sky.dirty = false; return again;
}
let wake = () => {};
const ready = () => { const turned = innerWidth !== wasW || short.matches !== wasShort; wasW = innerWidth; wasShort = short.matches; measure(); if (turned) { reseat(); drop.in = false; } sky.resize(); air.resize(); wake(); };
addEventListener("resize", ready); addEventListener("scroll", () => { if (innerWidth === wasW && short.matches === wasShort) sit(); sky.dirty = true; wake(); }, { passive: true }); new ResizeObserver(measure).observe(body); document.fonts?.ready.then(measure);
const see = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.closest(".act").classList.add("in")), { threshold: 0.15 }); $$(".act .txt").forEach((t) => see.observe(t));

gather(); weigh(); measure(); sit(); body.classList.add("gl-story"); if (location.hash === "#debug") Object.assign(window, { sky, air, tick });
onCalm((v) => { sky.calm = v; sky.dirty = true; wake(); }); onTheme(() => { low(); sky.dirty = true; wake(); });
if (sky.ok) { sky.load(["hero"], IMG).then(() => { if (sky.tex.hero) root.classList.add("gl"); wake(); const more = () => sky.load(["cu1", "cu2", "cu3"], IMG).then(() => sky.load(["cb"], IMG)).then(wake); "requestIdleCallback" in window ? requestIdleCallback(more, { timeout: 1200 }) : setTimeout(more, 400); }); }
else { body.classList.remove("gl-story"); const l = document.createElement("link"); l.rel = "stylesheet"; l.href = new URL("../css/still.css", import.meta.url).href; document.head.append(l); }
wake = loop(sky, tick);
