// Things that move through the sky: swifts, rain, rising air and lightning. Draws only while something is there.
import { clamp, mix, ease } from "./sky.js";
export class Air {
  constructor(canvas, sky) { this.el = canvas; this.c = canvas.getContext("2d"); this.sky = sky; this.birds = []; this.drops = []; this.lines = []; this.rise = 0; this.riseTo = 0; this.rain = 0; this.src = [0.7, 0.4, 0.3]; this.reach = 0.42; this.bolt = null; this.blank = true; this.resize(); }
  resize() { this.W = innerWidth; this.H = innerHeight; const d = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4e6 / Math.max(1, this.W * this.H))); this.el.width = this.W * d; this.el.height = this.H * d; this.d = d; }
  // A swift flies in with something, dips into the cloud, and leaves with something else.
  swift(from, brings, takes, done) { if (this.birds.length < 6) this.birds.push({ t: 0, side: from, brings, takes, done, y: 0.12 + Math.random() * 0.2, s: Math.random() * 6 }); }
  pour(sec = 2.4) { this.rain = Math.max(this.rain, sec); }
  // Never more than one flash a second, however fast someone clicks.
  strike(x) { if (this.sky.t - (this.last ?? -9) < 1) return; this.last = this.sky.t; const p = [[x, -0.02]]; let y = 0; while (y < 0.62) { y += 0.03 + Math.random() * 0.05; p.push([p.at(-1)[0] + (Math.random() - 0.5) * 0.06, y]); } this.bolt = { p, a: 1 }; this.sky.flash = 0.7; }
  get busy() { return this.birds.length || this.drops.length || this.rain > 0 || this.rise > 0.01 || this.riseTo > 0 || this.bolt; }
  step(dt) {
    this.rise = mix(this.rise, this.riseTo, 1 - Math.exp(-4 * dt)); const [sx, sy, sw] = this.src, hy = Math.min(1.05, this.sky.horizon());
    this.birds = this.birds.filter((b) => { const was = b.t; b.t += dt / 1.9; if (was < 0.5 && b.t >= 0.5) b.done?.(); return b.t < 1; });
    if (this.rain > 0) { this.rain -= dt; for (let i = 0; i < 3; i++) if (this.drops.length < 150 && Math.random() < dt * 40) this.drops.push({ x: sx + (Math.random() - 0.5) * sw * 1.5, y: sy + 0.04 + Math.random() * 0.05, v: 0.25 }); }
    this.drops = this.drops.filter((p) => { p.v += dt * 1.5; p.y += p.v * dt; if (p.y > hy) { if (hy < 1) this.sky.ripple(p.x, p.y + 0.02 + Math.random() * 0.1); return false; } return p.y < 1.05; });
    if (this.rise > 0.02) while (this.lines.length < 16) this.lines.push({ x: Math.random(), y: Math.random(), v: 0.16 + Math.random() * 0.2, l: 0.05 + Math.random() * 0.09, s: Math.random() * 6 });
    for (const l of this.lines) { l.y -= l.v * dt; if (l.y < -0.1) { l.y = 1; l.x = Math.random(); } l.s += dt * 1.6; }
    if (this.bolt && (this.bolt.a -= dt * 2.6) < 0) this.bolt = null;
  }
  draw(ink) {
    const c = this.c, { W, H } = this; if (!this.busy) { if (!this.blank) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.el.width, this.el.height); this.blank = true; } return; }
    this.blank = false; c.setTransform(this.d, 0, 0, this.d, 0, 0); c.clearRect(0, 0, W, H); const [sx, sy, sw] = this.src;
    if (this.rise > 0.02) { c.lineCap = "round"; c.lineWidth = 2.5; for (const l of this.lines) { const x = (sx + (l.x - 0.5) * sw * 1.15) * W, y0 = (sy + 0.06 + l.y * this.reach) * H, a = Math.sin(clamp(l.y) * 3.1416) * this.rise; c.strokeStyle = `rgba(255,255,255,${a * 0.85})`; c.beginPath(); c.moveTo(x, y0); c.bezierCurveTo(x + Math.sin(l.s) * 9, y0 - l.l * H * 0.35, x - Math.sin(l.s) * 9, y0 - l.l * H * 0.7, x, y0 - l.l * H); c.stroke(); } }
    c.fillStyle = "#3d9fe6"; for (const p of this.drops) { const r = 4.6, x = p.x * W, y = p.y * H; c.beginPath(); c.moveTo(x, y - r * 2.4); c.quadraticCurveTo(x + r * 1.25, y - r * 0.2, x, y + r); c.quadraticCurveTo(x - r * 1.25, y - r * 0.2, x, y - r * 2.4); c.fill(); }
    if (this.bolt) { c.strokeStyle = `rgba(255,248,222,${this.bolt.a})`; c.lineWidth = 3.5; c.lineJoin = "round"; c.shadowColor = "#fff2c4"; c.shadowBlur = 26; c.beginPath(); this.bolt.p.forEach(([x, y], i) => c[i ? "lineTo" : "moveTo"](x * W, y * H)); c.stroke(); c.shadowBlur = 0; }
    for (const b of this.birds) {
      const t = b.t, inn = t < 0.5, k = ease(inn ? t * 2 : (t - 0.5) * 2), out = b.side < 0 ? -0.08 : 1.08, exit = b.side < 0 ? 1.08 : -0.08, x = (inn ? mix(out, sx, k) : mix(sx, exit, k)) * W, y = (inn ? mix(b.y, sy, k) : mix(sy, b.y * 0.8, k)) * H - Math.sin(k * 3.1416) * H * 0.05;
      const dir = b.side < 0 ? 1 : -1, hid = clamp(Math.abs(t - 0.5) * 9 - 0.25), s = clamp(W / 1100, 0.72, 1.15) * 25, load = inn ? b.brings : b.takes, flap = Math.sin(t * 34 + b.s) * (Math.sin(t * 9) > -0.3 ? 1 : 0.25);
      c.save(); c.globalAlpha = hid; c.translate(x, y); c.rotate(dir * (inn ? 0.16 : -0.2)); c.scale(dir, 1); c.fillStyle = ink;
      c.beginPath(); c.moveTo(s * 1.02, 0); c.quadraticCurveTo(s * 0.55, -s * 0.2, 0, -s * 0.12); c.quadraticCurveTo(-s * 0.5, -s * 0.08, -s * 1.12, -s * 0.24); c.lineTo(-s * 0.72, 0); c.lineTo(-s * 1.12, s * 0.2); c.quadraticCurveTo(-s * 0.3, s * 0.22, s * 0.5, s * 0.15); c.closePath(); c.fill(); // body and forked tail
      for (const w of [-1, 0.82]) { c.beginPath(); c.moveTo(s * 0.42, 0); c.quadraticCurveTo(s * 0.1, w * s * (0.62 + flap * 0.4), -s * 0.95, w * s * (1.02 + flap * 0.62)); c.quadraticCurveTo(-s * 0.2, w * s * (0.4 + flap * 0.25), -s * 0.18, 0); c.fill(); } // sickle wings
      if (load) { c.fillStyle = load === "HYPE" ? "#6fe0c4" : "#4aa8ee"; c.beginPath(); c.arc(s * 0.1, s * 0.62, s * 0.36, 0, 7); c.fill(); c.lineWidth = 1.5; c.strokeStyle = "rgba(255,255,255,.85)"; c.stroke(); }
      c.restore();
    }
    c.globalAlpha = 1;
  }
}
