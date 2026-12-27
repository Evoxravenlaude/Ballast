// The sky: one WebGL2 canvas that draws air, sea and sculpted clouds. Each cloud is a small sheet of four grey
// panels (light from the left, from the right, from above, and cover), so any sun position costs one cheap lookup.
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const ease = (t) => t * t * (3 - 2 * t);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const P = (top, bot, lit, shadeTop, shadeLow, seaFar, seaNear, sun, glow = 0.5) => ({ top: rgb(top), bot: rgb(bot), lit: rgb(lit), shadeTop: rgb(shadeTop), shadeLow: rgb(shadeLow), seaFar: rgb(seaFar), seaNear: rgb(seaNear), sun, glow: [glow] });
export const AIR = {
  noon: P("#3d9deb", "#c9e9fb", "#fffaf0", "#8fb3ea", "#b3c8f0", "#9fd6ee", "#2f86b8", [0.24, 0.16], 0.45),
  high: P("#2f8fe2", "#b5dff9", "#fffdf6", "#86ade8", "#a9c3ef", "#9fd6ee", "#2f86b8", [0.62, 0.12], 0.4),
  dawn: P("#74bdf2", "#ffdfcd", "#fff4e8", "#a7b8e6", "#d9c1da", "#f7d9cf", "#5fa3c9", [0.78, 0.5], 0.75),
  morning: P("#56b0f2", "#dcf1fb", "#fffbf2", "#97b9ec", "#bccff2", "#bfe3ef", "#3b90bd", [0.3, 0.2], 0.5),
  storm: P("#1c2249", "#6f7ba8", "#cdd4ec", "#343c6b", "#4a5383", "#59658f", "#222a54", [0.2, 0.08], 0.05),
  rain: P("#7c9ec6", "#d3dfea", "#f3f6fb", "#8296bd", "#a4b3d1", "#b3c4d6", "#46708f", [0.4, 0.1], 0.18),
  dusk: P("#6fb4ec", "#ffcdb8", "#fff1e4", "#a9a9dc", "#e0b3c9", "#ffc9b6", "#3f7ea9", [0.28, 0.4], 0.8),
};
const KEYS = ["top", "bot", "lit", "shadeTop", "shadeLow", "seaFar", "seaNear", "sun", "glow"];

const QUAD = `#version 300 es
layout(location=0) in vec2 q; uniform vec4 box; out vec2 uv; out vec2 sp;
void main(){ uv = q; sp = box.xy + q*box.zw; gl_Position = vec4(sp.x*2.-1., 1.-sp.y*2., 0, 1); }`;
const AIR_FS = `#version 300 es
precision highp float; in vec2 sp; out vec4 o;
uniform vec3 top, bot, seaFar, seaNear, rip[6]; uniform vec2 sun, res; uniform float hy, t, glow, flash;
void main(){
  vec2 u = sp, a = vec2(res.x/res.y, 1.); float k = smoothstep(-.05, 1.05, u.y / max(hy, .75));
  vec3 c = mix(top, bot, k), w = vec3(1., .95, .84); float d = distance(u*a, sun*a);
  c += w * glow * (.42*exp(-d*3.2) + .55*exp(-d*13.)); c = mix(c, vec3(1.,.99,.95), smoothstep(.046,.036,d) * clamp(glow*2.4, 0., 1.));
  if (u.y > hy) {
    float q = (u.y-hy)/max(1.-hy, .12), z = 1./(q+.05), x = (u.x-.5)*a.x; vec2 p = vec2(x*z*1.6, z*2.2); float rp = 0.;
    for (int i = 0; i < 6; i++) { if (rip[i].z < 0.) continue; float g = rip[i].z, L = length((u-rip[i].xy)*a*vec2(1., 3.2)), f = g*.16; rp += sin((L-f)*110.)*exp(-abs(L-f)*20.)*exp(-g*1.5); }
    float s = sin(p.x*2.3+t*.35+sin(p.y*1.7-t*.4)*1.3)*sin(p.y*4.1+t*.9+p.x*.6) + .6*sin(p.x*5.1-t*.6+p.y*2.)*sin(p.y*8.3-t*1.1);
    vec3 e = mix(seaFar, seaNear, smoothstep(0., .85, q)); e += s*.05*smoothstep(0., .25, q) + rp*.13;
    float path = exp(-abs(u.x-sun.x+s*.02)*a.x*(9.-5.*q)); e += w*path*(.18 + .5*smoothstep(.55, 1.5, s))*glow*(1.-q*.7);
    c = mix(bot*.55+seaFar*.45, e, smoothstep(0., .05, q));
  }
  c += flash*vec3(.5,.53,.66)*(1.-.5*u.y); c += (fract(sin(dot(sp*res, vec2(12.9898,78.233)))*43758.5453)-.5)/160.;
  o = vec4(c, 1.);
}`;
const CLOUD_FS = `#version 300 es
precision highp float; in vec2 uv, sp; out vec4 o;
uniform sampler2D sheet; uniform vec4 box; uniform vec3 lit, shadeTop, shadeLow, haze; uniform vec2 sun, res; uniform float t, ph, flip, al, far, glow, flash, hy, mir;
void main(){
  vec2 q = uv; if (mir > .5) { q.y = 1.-q.y; float w = (sp.y-hy); q.x += sin(sp.y*150.-t*1.7+sin(sp.y*47.+t)*2.)*(.002+.03*w); q.y += sin(sp.y*90.+t*1.3)*.012; }
  q += vec2(sin(q.y*8.+t*.33+ph), cos(q.x*9.+t*.27+ph*1.7))*.0035; if (flip > .5) q.x = 1.-q.x;
  q = clamp(q, .004, .996); vec2 h = q*.5; float A = texture(sheet, h+vec2(.5,.5)).r; A = smoothstep(.02, .98, A)*al; if (A < .003) discard;
  float L = texture(sheet, h).r, R = texture(sheet, h+vec2(.5,0.)).r, T = texture(sheet, h+vec2(0.,.5)).r; if (flip > .5) { float s = L; L = R; R = s; }
  vec2 a = vec2(res.x/res.y, 1.), c = box.xy+box.zw*.5; if (mir > .5) c.y = 2.*hy-c.y; vec2 d = (sun-c)*a; d /= length(d)+.22;
  float wl = max(0., -d.x), wr = max(0., d.x), wt = max(0., -d.y)*1.05+.3, l = (L*wl+R*wr+T*wt)/(wl+wr+wt);
  l = clamp(l*1.24, 0., 1.); l = l*l*(3.-2.*l)*.45+l*.55; float amb = T*.35+(L+R)*.16;
  vec3 sh = mix(shadeTop, shadeLow, smoothstep(.25, .95, q.y))*(.9+amb*.28), k = mix(sh, lit, l);
  k += lit*glow*.34*(1.-A)*A*4.*exp(-distance(sp*a, sun*a)*2.6); k += flash*vec3(.42,.45,.58)*(.35+T); k = mix(k, haze, far);
  if (mir > .5) { float f = smoothstep(.0,.02,sp.y-hy)*(1.-smoothstep(.0,.34,sp.y-hy)); A *= .46*f; }
  o = vec4(k*A, A);
}`;

export class Sky {
  constructor(canvas) {
    this.el = canvas; this.t = 0; this.cam = 0; this.flash = 0; this.rips = []; this.buf = new Float32Array(18); this.tex = {}; this.clouds = []; this.q = 1; this.ok = false; this.calm = false;
    this.air = structuredClone(AIR.noon); this.ptr = null; this.sun = [...AIR.noon.sun]; this.names = []; this.base = "img/"; this.resize();
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: false });
    if (!gl) return; this.gl = gl;
    try { this.init(); this.ok = true; } catch (e) { console.warn("Sky falls back to pictures:", e.message); return; }
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.ok = false; document.documentElement.classList.remove("gl"); });
    canvas.addEventListener("webglcontextrestored", () => { this.tex = {}; this.init(); this.ok = true; this.load([...this.names]).then(() => { document.documentElement.classList.add("gl"); this.stir?.(); }); });
  }
  init() {
    const gl = this.gl, make = (fs) => {
      const p = gl.createProgram(); for (const [k, src] of [[gl.VERTEX_SHADER, QUAD], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) || "shader");
      const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n.replace("[0]", "")] = gl.getUniformLocation(p, n); } return { p, u };
    };
    this.pAir = make(AIR_FS); this.pCloud = make(CLOUD_FS);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }
  // Clouds fade in as their sheets arrive. A sheet that fails to load is simply not drawn.
  load(names, base = this.base) {
    this.base = base; const get = async (url) => { for (const cache of ["default", "reload"]) { try { const r = await fetch(url, { cache }); if (r.ok) return await r.blob(); } catch {} } throw 0; }; // one retry: a slow line can drop the first try
    return Promise.all(names.filter((n) => !(n in this.tex)).map(async (n) => {
      this.tex[n] = null; if (!this.names.includes(n)) this.names.push(n);
      try {
        const im = await createImageBitmap(await get(`${base}${n}.webp`), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
        const gl = this.gl, x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, im);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        this.tex[n] = { x, ar: im.width / im.height, in: this.calm ? 1 : 0 }; im.close?.(); this.dirty = true;
      } catch { delete this.tex[n]; }
    }));
  }
  resize() {
    this.W = innerWidth; this.H = innerHeight; this.tall = this.W < 820 && this.H > this.W; const small = Math.min(this.W, this.H) < 600;
    const d = this.density(small ? 1.4 : 1.5); this.el.width = Math.round(this.W * d); this.el.height = Math.round(this.H * d); this.unit = this.tall ? this.W * 1.32 : Math.min(this.W, this.H * 1.62); this.dirty = true;
  }
  density(most) { return Math.min(Math.min(devicePixelRatio || 1, most) * this.q, Math.sqrt(3e6 / Math.max(1, this.W * this.H))); } // never more than 3 million pixels
  blend(a, b, t) { for (const k of KEYS) for (let i = 0; i < a[k].length; i++) this.air[k][i] = mix(a[k][i], b[k][i], t); }
  ripple(x, y) { if (this.calm) return; this.rips.push([x, y, 0]); if (this.rips.length > 6) this.rips.shift(); }
  horizon() { return 0.5 + this.cam; } // sea level is altitude 0
  box(c) { // where a cloud sits on screen, 0..1
    const T = this.tex[c.tex], ar = T?.ar ?? 1.6, w = (c.w * this.unit) / this.W, h = (c.w * this.unit) / ar / this.H, p = c.par ?? 1;
    return [c.x - w / 2 + (c.dx ?? 0), 0.5 - (c.alt - this.cam) * p - h / 2 + (c.dy ?? 0), w, h];
  }
  step(dt) {
    if (!this.calm) this.t += dt; const e = 1 - Math.exp(-4 * dt), low = Math.min(0.4, this.horizon() - 0.12), s = this.ptr ? [this.ptr[0], Math.min(this.ptr[1] * 0.5, low)] : this.air.sun, f = this.ptr ? 0.72 : 1; // the sun follows the pointer but stays high, out of the text
    for (const i of [0, 1]) this.sun[i] += (mix(this.air.sun[i], s[i], f) - this.sun[i]) * (this.calm ? 1 : e);
    this.flash *= Math.exp(-6 * dt); this.rips = this.rips.filter((r) => (r[2] += dt) < 3);
    for (const n in this.tex) if (this.tex[n]) this.tex[n].in = Math.min(1, this.tex[n].in + dt * 1.6);
  }
  draw() {
    if (!this.ok) return; const gl = this.gl, A = this.air, hy = this.horizon(); gl.viewport(0, 0, this.el.width, this.el.height);
    let { p, u } = this.pAir; gl.useProgram(p); gl.disable(gl.BLEND); gl.uniform4f(u.box, 0, 0, 1, 1);
    gl.uniform3fv(u.top, A.top); gl.uniform3fv(u.bot, A.bot); gl.uniform3fv(u.seaFar, A.seaFar); gl.uniform3fv(u.seaNear, A.seaNear); gl.uniform2fv(u.sun, this.sun); gl.uniform2f(u.res, this.W, this.H);
    gl.uniform1f(u.hy, hy); gl.uniform1f(u.t, this.t); gl.uniform1f(u.glow, A.glow[0]); gl.uniform1f(u.flash, this.flash); this.buf.fill(-1); this.rips.forEach((r, i) => this.buf.set(r, i * 3)); gl.uniform3fv(u.rip, this.buf); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    ({ p, u } = this.pCloud); gl.useProgram(p); gl.enable(gl.BLEND); gl.uniform1i(u.sheet, 0);
    gl.uniform3fv(u.lit, A.lit); gl.uniform3fv(u.shadeTop, A.shadeTop); gl.uniform3fv(u.shadeLow, A.shadeLow); gl.uniform3fv(u.haze, A.bot); gl.uniform2fv(u.sun, this.sun); gl.uniform2f(u.res, this.W, this.H); gl.uniform1f(u.t, this.t); gl.uniform1f(u.glow, A.glow[0]); gl.uniform1f(u.flash, this.flash); gl.uniform1f(u.hy, hy);
    for (const c of this.clouds) {
      const T = this.tex[c.tex], al = (c.a ?? 1) * (T?.in ?? 0); if (!T || al < 0.004) continue; const b = this.box(c); if (b[0] > 1 || b[0] + b[2] < 0) continue;
      gl.bindTexture(gl.TEXTURE_2D, T.x); gl.uniform1f(u.ph, c.ph ?? 0); gl.uniform1f(u.flip, c.flip ? 1 : 0); gl.uniform1f(u.al, al); gl.uniform1f(u.far, c.far ?? 0);
      if (c.mirror && hy < 1) { gl.uniform4f(u.box, b[0], 2 * hy - b[1] - b[3], b[2], b[3]); gl.uniform1f(u.mir, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      if (b[1] < 1 && b[1] + b[3] > 0) { gl.uniform4f(u.box, ...b); gl.uniform1f(u.mir, 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    }
  }
}

// Runs only while the page is visible and something can move. Lowers resolution on slow devices instead of dropping frames.
export function loop(sky, tick) {
  // After three quiet seconds it draws every other frame. It stops behind the menu and in hidden tabs.
  let last = performance.now(), avg = 16, n = 0, id = 0, until = 0, skip = false; const root = document.documentElement, off = () => document.hidden || root.classList.contains("menu-open");
  const f = (now) => {
    id = 0; const quiet = now > until; if (quiet && avg < 20 && (skip = !skip)) { id = requestAnimationFrame(f); return; } const raw = now - last; last = now; const dt = Math.min(0.05, raw / 1000);
    if (raw < 250 && !quiet) { avg = mix(avg, raw, 0.05); if (++n > 90 && avg > 40 && sky.q > 0.5) { sky.q *= 0.75; n = 0; avg = 16; sky.resize(); } } // before drawing: changing the size clears the canvas
    const active = tick(dt) !== false;
    if (active && !off()) id = requestAnimationFrame(f);
  };
  const wake = () => { until = performance.now() + 3000; if (!id && !off()) { last = performance.now(); id = requestAnimationFrame(f); } };
  document.addEventListener("visibilitychange", wake); addEventListener("menuclosed", wake); sky.stir = wake; wake(); return wake;
}
