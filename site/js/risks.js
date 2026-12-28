// The atlas: on wide screens one stage shows the cloud for whichever risk you are reading, lit from your pointer.
import { Sky, AIR, theme, loop, clamp, mix } from "./sky.js";
import { $, $$, calm, onCalm, onTheme } from "./common.js";
const IMG = new URL("../img/", import.meta.url).href, stage = $(".stage"), wide = matchMedia("(min-width:981px)"), arts = $$("article");
// Down the page the light goes from noon to sunset. The storm keeps its own.
const LIT = { auto: ["storm", "noon", "after", "after", "golden", "golden", "rosy"], day: ["storm", "noon", "after", "noon", "after", "noon", "after"], sunset: ["storm", "peach", "rosy", "peach", "golden", "rosy", "rosy"], night: ["storm", "night", "late", "night", "late", "night", "late"], paper: ["inkstorm", "paper", "wash", "paper", "wash", "paper", "wash"] }, WIDE = { cb: 0.98, cavum: 1.3, asperitas: 1.34, fog: 1.3, contrail: 1.12 };
let started = false;
function start() {
  if (started || !wide.matches) return; const sky = new Sky($("#sky")); if (!sky.ok) return; started = true;
  sky.resize = function () { this.W = stage.clientWidth; this.H = stage.clientHeight; const d = this.density(1.5); this.el.width = Math.round(this.W * d); this.el.height = Math.round(this.H * d); this.unit = Math.min(this.W, this.H * 1.25); this.dirty = true; }; sky.resize();
  sky.horizon = () => 2; sky.clouds = arts.map((a, i) => ({ id: a.id, tex: a.id, x: 0.5, alt: 0, w: WIDE[a.id] ?? 1.05, a: 0, ph: i })); let now = "", mood = structuredClone(AIR.storm), wake = () => {};
  const tick = (dt) => {
    const mid = innerHeight / 2; let best = arts[0], d = 1e9; for (const a of arts) { const b = a.getBoundingClientRect(), q = Math.abs((b.top + b.bottom) / 2 - mid); if (q < d) { d = q; best = a; } }
    if (best.id !== now) { now = best.id; const i = arts.indexOf(best); sky.load([now, arts[i + 1]?.id].filter(Boolean), IMG); if (now === "cb") sky.flash = calm() ? 0 : 0.8; }
    const k = calm() ? 1 : 1 - Math.exp(-3.5 * dt), T = AIR[LIT[theme()][arts.findIndex((a) => a.id === now)]]; for (const n in T) for (let i = 0; i < T[n].length; i++) mood[n][i] = mix(mood[n][i], T[n][i], k); sky.air = mood;
    let moving = false; for (const c of sky.clouds) { const to = c.id === now ? 1 : 0; c.a = mix(c.a, to, k); c.dy = (1 - c.a) * 0.06 * (to ? 1 : -1); if (Math.abs(c.a - to) > 0.004) moving = true; }
    sky.step(dt); sky.draw(); const b = stage.getBoundingClientRect(); const again = !calm() || moving || sky.dirty; sky.dirty = false; return b.bottom > 0 && b.top < innerHeight && again;
  };
  stage.addEventListener("pointermove", (e) => { const b = stage.getBoundingClientRect(); sky.ptr = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; wake(); }); stage.addEventListener("pointerleave", () => { sky.ptr = null; });
  addEventListener("resize", () => { if (wide.matches) { sky.resize(); wake(); } }); addEventListener("scroll", () => wake(), { passive: true }); onTheme(() => { sky.dirty = true; wake(); }); onCalm((v) => { sky.calm = v; wake(); });
  sky.load(["cb", "fractus"], IMG).then(() => { document.documentElement.classList.add("gl"); wake(); }); wake = loop(sky, tick); if (location.hash === "#debug") Object.assign(window, { sky, tick });
}
start(); wide.addEventListener("change", start);
