// Small interactions shared by every page. Each one respects the "calm" switch and reduced motion.
const root = document.documentElement;
export const calm = () => root.classList.contains("calm");
const NS = "http://www.w3.org/2000/svg", clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

// Numbers: only the digits that changed pop in, one after another. Words never break in the middle.
export function roll(el, text) {
  text = String(text); const old = el.dataset.v ?? "", now = performance.now(), quick = now - (el._t ?? -999) < 160;
  if (old === text) return; el.dataset.v = text; el._t = now;
  if (calm() || quick) { el.textContent = text; return; }
  let n = 0, i = 0;
  el.replaceChildren(...text.split(/( )/).map((word) => {
    if (word === " ") { i++; return document.createTextNode(" "); }
    const w = document.createElement("span"); w.className = "wd1";
    for (const ch of word) {
      const s = document.createElement("span"); s.textContent = ch;
      if (old[old.length - (text.length - i)] !== ch) { s.className = "dg"; s.style.animationDelay = `${n++ * 32}ms`; }
      w.append(s); i++;
    }
    return w;
  }));
}

// Text on a button melts from one state into the next.
export function swap(btn, text) {
  let s = btn.querySelector(".sw"); if (!s) { s = document.createElement("span"); s.className = "sw"; s.append(...btn.childNodes); btn.append(s); }
  if (btn._next === text || (!btn._next && s.textContent === text)) return; btn._next = text; clearTimeout(btn._w);
  if (calm()) { s.textContent = text; btn._next = null; return; }
  s.classList.add("out"); btn._w = setTimeout(() => { s.textContent = text; s.classList.remove("out"); btn._next = null; }, 170);
}

export function shake(el) { if (calm()) return; el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); }

// Drops jump out of a button. Some of them land back on it and sit there for a moment.
let cv, parts = [], raf = 0;
export function spray(btn, n = 22) {
  if (calm()) return;
  if (!cv) { cv = document.createElement("canvas"); cv.id = "spray"; cv.setAttribute("aria-hidden", "true"); document.body.append(cv); }
  const b = btn.getBoundingClientRect();
  for (let i = 0; i < n; i++) parts.push({ x: b.left + b.width / 2 + (Math.random() - 0.5) * b.width * 0.5, y: b.top + 6, vx: (Math.random() - 0.5) * 480, vy: -320 - Math.random() * 520, r: 4 + Math.random() * 4.5, c: ["#4aa8f0", "#7cc4ff", "#ffffff", "#6fe0c4"][i % 4], stick: Math.random() < 0.5, b: btn, a: 1, dx: 0 });
  if (!raf) { let last = performance.now(); const go = (t) => { const dt = Math.min(0.033, (t - last) / 1000); last = t; draw(dt); raf = parts.length ? requestAnimationFrame(go) : 0; }; raf = requestAnimationFrame(go); }
}
function draw(dt) {
  const d = Math.min(2, devicePixelRatio || 1); cv.width = innerWidth * d; cv.height = innerHeight * d; const c = cv.getContext("2d"); c.scale(d, d);
  for (const p of parts) {
    const b = p.b.isConnected ? p.b.getBoundingClientRect() : null;
    if (p.on) { p.a -= dt * (p.a > 0.9 ? 0.12 : 1.6); if (b) { p.x = b.left + p.dx; p.y = b.top - p.r * 0.3; } }
    else {
      p.vy += 1500 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      if (b && p.stick && p.vy > 0 && p.x > b.left + 16 && p.x < b.right - 16 && p.y > b.top - p.r && p.y < b.top + 20) { p.on = true; p.dx = p.x - b.left; }
    }
    const tall = p.on ? 0.62 : 1.5, wide = p.on ? 1.35 : 1; c.globalAlpha = clamp(p.a, 0, 1); c.fillStyle = p.c;
    c.beginPath(); c.moveTo(p.x, p.y - p.r * tall); c.quadraticCurveTo(p.x + p.r * 1.25 * wide, p.y + p.r * 0.2, p.x, p.y + p.r * 0.9); c.quadraticCurveTo(p.x - p.r * 1.25 * wide, p.y + p.r * 0.2, p.x, p.y - p.r * tall); c.fill();
  }
  parts = parts.filter((p) => p.a > 0 && p.y < innerHeight + 40);
}

// Clearing a field: what was typed evaporates.
export function evaporate(input) {
  const text = input.value; input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); input.focus();
  if (!text || calm()) return;
  const g = document.createElement("span"); g.className = "vapour"; g.setAttribute("aria-hidden", "true"); g.style.left = `${input.offsetLeft + 20}px`; g.style.top = `${input.offsetTop + 12}px`;
  [...text].forEach((ch, i) => { const s = document.createElement("i"); s.textContent = ch; s.style.animationDelay = `${i * 24}ms`; g.append(s); });
  input.parentElement.append(g); setTimeout(() => g.remove(), 1200 + text.length * 24);
}

// A panel with a real cloud outline: uneven puffs, a shaded underside, and room for a pearl sheen.
let uid = 0;
function outline(w, h, b, r, pad) {
  const pts = [], side = (x0, y0, x1, y1) => {
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / b)), ws = Array.from({ length: n }, () => 0.68 + r() * 0.7), sum = ws.reduce((a, c) => a + c, 0); let u = 0;
    for (const q of ws) { pts.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u]); u += q / sum; }
    pts.push([x1, y1]);
  }, k = b * 0.42;
  side(k, 0, w - k, 0); side(w, k, w, h - k); side(w - k, h, k, h); side(0, h - k, 0, k);
  let d = `M${pts[0][0] + pad} ${pts[0][1] + pad}`;
  for (let i = 1; i <= pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i % pts.length], c = Math.hypot(x1 - x0, y1 - y0); if (c < 0.5) continue;
    const corner = x0 !== x1 && y0 !== y1, R = c * (corner ? 0.62 : 0.56);
    d += `A${R.toFixed(1)} ${R.toFixed(1)} 0 ${corner ? 1 : 0} 1 ${(x1 + pad).toFixed(1)} ${(y1 + pad).toFixed(1)}`;
  }
  return d + "Z";
}
export function cloudify(el) {
  if (el._puff) return; const id = `pf${uid++}`, seed = uid * 37 + 5, pad = 46;
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "puffy"); svg.setAttribute("aria-hidden", "true"); el._puff = svg; el.classList.add("puffed");
  svg.innerHTML = `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" r="260"><stop offset="0" stop-color="#ffd3e8"/><stop offset=".35" stop-color="#d5e2ff"/><stop offset=".65" stop-color="#cdf8ec"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><path fill="#b9cbf2"/><path fill="#fff" transform="translate(0 -8)"/><path class="sheen" fill="url(#${id})" transform="translate(0 -8)"/>`;
  el.prepend(svg);
  const fit = () => {
    const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return;
    const d = outline(w, h, clamp(Math.min(w, h) * 0.34, 44, 78), rng(seed), pad);
    svg.setAttribute("viewBox", `0 0 ${w + pad * 2} ${h + pad * 2}`); svg.style.cssText = `left:${-pad}px;top:${-pad}px;width:${w + pad * 2}px;height:${h + pad * 2}px`;
    svg.querySelectorAll("path").forEach((p) => p.setAttribute("d", d));
  };
  new ResizeObserver(fit).observe(el); fit();
  el._sheen = (x, y) => { const g = svg.querySelector("radialGradient"); g.setAttribute("cx", x + pad); g.setAttribute("cy", y + pad); };
}

// Tilt towards the pointer, with the sheen under it. On touch screens the sheen follows the scroll instead.
export function tilt(el, deg = 9) {
  const fine = matchMedia("(hover:hover) and (pointer:fine)").matches;
  if (fine) {
    el.addEventListener("pointermove", (e) => {
      if (calm()) return; const b = el.getBoundingClientRect(), u = (e.clientX - b.left) / b.width, v = (e.clientY - b.top) / b.height;
      el.style.setProperty("--rx", `${(0.5 - v) * deg}deg`); el.style.setProperty("--ry", `${(u - 0.5) * deg}deg`); el.style.setProperty("--gx", `${u * 100}%`); el.style.setProperty("--gy", `${v * 100}%`); el.classList.add("lit"); el._sheen?.(u * el.offsetWidth, v * el.offsetHeight);
    });
    el.addEventListener("pointerleave", () => { el.classList.remove("lit"); el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); });
    return () => {};
  }
  const f = () => { const v = el.getBoundingClientRect().top / innerHeight; el.style.setProperty("--gx", `${v * 100}%`); el.style.setProperty("--gy", `${v * 60}%`); };
  addEventListener("scroll", f, { passive: true }); f(); return () => removeEventListener("scroll", f);
}

// A headline that floats: letters bob on a slow swell and slide out of the pointer's way like buoys.
export function buoys(h, sky) {
  const text = h.textContent.trim(); h.setAttribute("aria-label", text); const ls = [];
  h.replaceChildren(...text.split(" ").flatMap((w, i) => {
    const s = document.createElement("span"); s.className = "wd1"; s.setAttribute("aria-hidden", "true");
    for (const ch of w) { const l = document.createElement("span"); l.className = "ltr"; l.textContent = ch; s.append(l); ls.push({ el: l, x: 0, y: 0, vx: 0, vy: 0, r: 0 }); }
    return i ? [" ", s] : [s];
  }));
  const measure = () => { const b = h.getBoundingClientRect(); for (const l of ls) { l.el.style.transform = ""; } for (const l of ls) { const q = l.el.getBoundingClientRect(); l.ox = q.left - b.left + q.width / 2; l.oy = q.top - b.top + q.height / 2; } };
  measure(); document.fonts?.ready.then(measure); const ro = new ResizeObserver(measure); ro.observe(h);
  const off = sky.on("frame", (dt) => {
    if (calm()) { if (!h._still) { h._still = true; ls.forEach((l) => { l.el.style.transform = ""; }); } return; } h._still = false;
    const b = h.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight) return;
    for (const l of ls) {
      const dx = b.left + l.ox - sky.ptr.x, dy = b.top + l.oy - sky.ptr.y, d = Math.hypot(dx, dy) + 1, f = 38 * (sky.stir ?? 0) * Math.exp(-(d * d) / 9800), swell = Math.sin(sky.t * 1.25 - l.ox * 0.011) * 3.4;
      l.vx += (120 * ((dx / d) * f - l.x) - 9 * l.vx) * dt; l.vy += (120 * ((dy / d) * f * 0.9 + swell - l.y) - 9 * l.vy) * dt; l.x += l.vx * dt; l.y += l.vy * dt;
      l.el.style.transform = `translate(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px) rotate(${(l.x * 0.35).toFixed(1)}deg)`;
    }
  });
  return () => { off(); ro.disconnect(); };
}
