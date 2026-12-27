// The forecast: the line draws itself up to today.
import { $, calm } from "./common.js";
const w = $("#week"), to = 0.42; if (!calm()) { w.style.setProperty("--done", 0); new IntersectionObserver((es, o) => { if (!es[0].isIntersecting) return; o.disconnect(); const t0 = performance.now(), f = (t) => { const k = Math.min(1, (t - t0) / 1500); w.style.setProperty("--done", to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }, { threshold: 0.1 }).observe(w); }
