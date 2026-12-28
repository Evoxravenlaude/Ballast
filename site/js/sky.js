// The sky: one WebGL2 canvas that draws air, sea and sculpted clouds. Each cloud is a small sheet of four grey
// panels (light from the left, from the right, from above, and cover), so any sun position costs one cheap lookup.
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const mix = (a, b, t) => a + (b - a) * t;
export const ease = (t) => t * t * (3 - 2 * t);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
// A palette: sky top, middle and low, sunlit cloud, cloud shade high and low, far sea, near sea, sun position, glow, then extras.
const P = (top, mid, bot, lit, shadeTop, shadeLow, seaFar, seaNear, sun, glow, { sunc = "#fff3cf", face = ["#ffe39a", "#ffc36e"], star = 0, disc = 0.04, solid = -1 } = {}) => ({ top: rgb(top), mid: rgb(mid), bot: rgb(bot), lit: rgb(lit), shadeTop: rgb(shadeTop), shadeLow: rgb(shadeLow), seaFar: rgb(seaFar), seaNear: rgb(seaNear), sunc: rgb(sunc), faceA: rgb(face[0]), faceB: rgb(face[1]), sun, more: [glow, star, disc, solid < 0 ? Math.min(1, glow * 2.4) : solid] });
export const AIR = {
  // one day, in order
  morning: P("#4aa6ee", "#9dd3f7", "#fdeedd", "#fffaf0", "#93b4e8", "#c3cdee", "#d3e6ec", "#4b9cc6", [0.2, 0.3], 0.6, { sunc: "#fff0cf", face: ["#ffd07c", "#ffa463"], disc: 0.046 }),
  noon: P("#3d9deb", "#85c5f4", "#c9e9fb", "#fffaf0", "#8fb3ea", "#b3c8f0", "#9fd6ee", "#2f86b8", [0.4, 0.13], 0.45, { face: ["#fff0b0", "#ffdc85"] }),
  after: P("#3f9ae6", "#90c9f3", "#e2f0f3", "#fffaea", "#8eb0e6", "#b8c7ec", "#b7dcea", "#3485b5", [0.6, 0.14], 0.5, { face: ["#ffe9a0", "#ffcd74"] }),
  golden: P("#74a7e8", "#ecd2d6", "#ffcf98", "#fff0cd", "#9ba9d9", "#dcc0c8", "#ffe0b4", "#5a93b4", [0.82, 0.27], 0.75, { sunc: "#ffecc0", face: ["#ffc061", "#ff9058"], disc: 0.052 }),
  storm: P("#1c2249", "#3d4678", "#7f78a4", "#cdd4ec", "#343c6b", "#4d5284", "#59658f", "#222a54", [0.2, 0.08], 0.05, { solid: 0 }),
  rain: P("#86a3d3", "#cdd2e6", "#ffdcc8", "#fff3e8", "#8d9ac6", "#c6b6d0", "#e6cfd0", "#5f7fa8", [0.9, 0.17], 0.4, { sunc: "#ffe6cc", face: ["#ffbe72", "#ff8f68"], disc: 0.052 }),
  sunset: P("#7c97de", "#f2b9bb", "#ffb873", "#ffe4cd", "#8f8ec9", "#e59fa8", "#ffb585", "#3d5d99", [0.5, 0.42], 1, { sunc: "#ffd49a", face: ["#ffb24c", "#ff6e50"], disc: 0.1 }),
  // the sunset theme
  rosy: P("#91adea", "#ffd3c8", "#ffc993", "#ffeadb", "#9e9bd3", "#e4abb6", "#ffcba4", "#5f83b2", [0.74, 0.3], 0.8, { sunc: "#ffe2b8", face: ["#ffb968", "#ff8560"], disc: 0.06 }),
  peach: P("#a2b2e8", "#ffd0c9", "#ffd2a0", "#ffeadb", "#a19ed4", "#e6b0b8", "#ffcfa9", "#6485b2", [0.3, 0.2], 0.7, { sunc: "#ffe6bf", face: ["#ffc27a", "#ff9066"], disc: 0.054 }),
  // the night theme
  night: P("#0e1440", "#212b66", "#47528f", "#6072b2", "#1c2555", "#323e7a", "#46548f", "#131a46", [0.72, 0.17], 0.26, { sunc: "#dfe7ff", face: ["#ffffff", "#ccd5f5"], star: 1, disc: 0.042, solid: 1 }),
  late: P("#0b1036", "#1b2459", "#39447f", "#586aa9", "#19214e", "#2c3771", "#3b4881", "#10163c", [0.34, 0.15], 0.24, { sunc: "#dfe7ff", face: ["#ffffff", "#ccd5f5"], star: 1, disc: 0.042, solid: 1 }),
  // the paper theme: an ink wash with one painted sun
  paper: P("#e3e7ed", "#eff1f4", "#fafafa", "#ffffff", "#8a94b1", "#b7bfd0", "#dfe4ea", "#a9b4c8", [0.47, 0.18], 0, { sunc: "#ff7a5c", face: ["#ff9468", "#ff6a4f"], disc: 0.062, solid: 1 }),
  wash: P("#dfe4eb", "#ebeef2", "#f8f9f9", "#ffffff", "#838daa", "#afb8cc", "#dbe1e8", "#9ca9c0", [0.3, 0.2], 0, { sunc: "#ff7a5c", face: ["#ff9468", "#ff6a4f"], disc: 0.062, solid: 1 }),
  inkstorm: P("#2a3052", "#4a5273", "#8d94ab", "#d9dde8", "#3b4261", "#575f7f", "#737b95", "#2b3150", [0.2, 0.08], 0, { sunc: "#ff7a5c", face: ["#ff9468", "#ff6a4f"], disc: 0.03, solid: 0 }),
};
// Which light each scene gets. "auto" is the real story: morning at the top of the page, sunset at the bottom.
export const LIGHT = {
  auto: { top: "morning", sea: "morning", gather: "noon", trade: "after", weight: "golden", storm: "storm", rain: "rain", home: "sunset" },
  day: { top: "noon", sea: "morning", gather: "noon", trade: "after", weight: "noon", storm: "storm", rain: "after", home: "after" },
  sunset: { top: "rosy", sea: "peach", gather: "peach", trade: "rosy", weight: "golden", storm: "storm", rain: "rosy", home: "sunset" },
  night: { top: "night", sea: "late", gather: "late", trade: "night", weight: "night", storm: "storm", rain: "late", home: "night" },
  paper: { top: "paper", sea: "wash", gather: "wash", trade: "paper", weight: "paper", storm: "inkstorm", rain: "wash", home: "paper" },
};
export const theme = () => document.documentElement.dataset.theme || "auto";
const KEYS = ["top", "mid", "bot", "lit", "shadeTop", "shadeLow", "seaFar", "seaNear", "sunc", "faceA", "faceB", "sun", "more"];

const QUAD = `#version 300 es
layout(location=0) in vec2 q; uniform vec4 box; out vec2 uv; out vec2 sp;
void main(){ uv = q; sp = box.xy + q*box.zw; gl_Position = vec4(sp.x*2.-1., 1.-sp.y*2., 0, 1); }`;
const AIR_FS = `#version 300 es
precision highp float; in vec2 sp; out vec4 o;
uniform vec3 top, mid, bot, seaFar, seaNear, sunc, faceA, faceB, rip[6]; uniform vec4 more; uniform vec2 sun, res; uniform float hy, t, flash;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
void main(){ float glow = more.x;
  vec2 u = sp, a = vec2(res.x/res.y, 1.); float k = smoothstep(-.05, 1.05, u.y / max(hy, .75));
  vec3 c = mix(mix(top, mid, smoothstep(0., .62, k)), bot, smoothstep(.45, 1., k)), w = sunc; vec2 v = (u-sun)*a; float d = length(v);
  if (more.y > .01) { vec2 g = u*a*46., id = floor(g), f = fract(g)-.5; float h = hash(id), z = hash(id+7.); vec2 o = vec2(z-.5, hash(id+3.)-.5)*.7; float s = smoothstep(.09*(.4+z), 0., length(f-o))*step(.86, h)*(.55+.45*sin(t*(.6+z*1.4)+h*40.)); c += s*more.y*(1.-k*.85)*vec3(.9, .94, 1.); }
  if (d < 1.5) c = mix(c, w, min(1., glow*(.5*exp(-d*3.2) + .5*exp(-d*12.)))); // light spreads by tinting, so a blue sky never turns green
  if (d < more.z*1.08 && more.w > .001) { float y = v.y/more.z*8.+v.x/more.z*.5, r0 = floor(y), pull = mix(hash(vec2(r0, 3.)), hash(vec2(r0+1., 3.)), smoothstep(.25, .75, y-r0)), rim = more.z*(.985+.05*pull); // the disc is painted: flat strokes, each a little longer or shorter than the last
  c = mix(c, mix(faceA, faceB, clamp(v.y/more.z*.5+.5, 0., 1.)) + (pull-.5)*.05, smoothstep(rim+.004, rim-.004, d) * more.w); }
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
    if (!this.calm) this.t += dt; const e = 1 - Math.exp(-4 * dt), low = Math.min(0.4, this.horizon() - 0.12), s = this.ptr ? [this.ptr[0], Math.min(this.ptr[1] * 0.5, low)] : this.air.sun, f = this.ptr ? 0.72 * (this.pull ?? 1) : 1; // the sun follows the pointer but stays high, out of the text
    for (const i of [0, 1]) this.sun[i] += (mix(this.air.sun[i], s[i], f) - this.sun[i]) * (this.calm ? 1 : e);
    this.flash *= Math.exp(-6 * dt); this.rips = this.rips.filter((r) => (r[2] += dt) < 3);
    for (const n in this.tex) if (this.tex[n]) this.tex[n].in = Math.min(1, this.tex[n].in + dt * 1.6);
  }
  draw() {
    if (!this.ok) return; const gl = this.gl, A = this.air, hy = this.horizon(); gl.viewport(0, 0, this.el.width, this.el.height);
    let { p, u } = this.pAir; gl.useProgram(p); gl.disable(gl.BLEND); gl.uniform4f(u.box, 0, 0, 1, 1);
    gl.uniform3fv(u.top, A.top); gl.uniform3fv(u.mid, A.mid); gl.uniform3fv(u.sunc, A.sunc); gl.uniform3fv(u.faceA, A.faceA); gl.uniform3fv(u.faceB, A.faceB); gl.uniform4fv(u.more, A.more); gl.uniform3fv(u.bot, A.bot); gl.uniform3fv(u.seaFar, A.seaFar); gl.uniform3fv(u.seaNear, A.seaNear); gl.uniform2fv(u.sun, this.sun); gl.uniform2f(u.res, this.W, this.H);
    gl.uniform1f(u.hy, hy); gl.uniform1f(u.t, this.t); gl.uniform1f(u.flash, this.flash); this.buf.fill(-1); this.rips.forEach((r, i) => this.buf.set(r, i * 3)); gl.uniform3fv(u.rip, this.buf); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    ({ p, u } = this.pCloud); gl.useProgram(p); gl.enable(gl.BLEND); gl.uniform1i(u.sheet, 0);
    gl.uniform3fv(u.lit, A.lit); gl.uniform3fv(u.shadeTop, A.shadeTop); gl.uniform3fv(u.shadeLow, A.shadeLow); gl.uniform3fv(u.haze, A.bot.map((v, i) => mix(v, A.mid[i], 0.5))); gl.uniform2fv(u.sun, this.sun); gl.uniform2f(u.res, this.W, this.H); gl.uniform1f(u.t, this.t); gl.uniform1f(u.glow, A.more[0]); gl.uniform1f(u.flash, this.flash); gl.uniform1f(u.hy, hy);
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
