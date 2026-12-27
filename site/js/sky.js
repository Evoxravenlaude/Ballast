// The living sky behind every page. WebGL2 draws the air, the sea and the clouds (soft lit puffs, instanced);
// a 2D canvas on top draws Nim's face, the rope, the stone, coins, rain and kites. No libraries.

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const C = (top, mid, bot, lit, shade) => ({ top: hex(top), mid: hex(mid), bot: hex(bot), lit: hex(lit), shade: hex(shade) });
export const AIR = {
  dawn: C("#86c3f4", "#c9e7f9", "#ffdcc8", "#ffffff", "#a9bdea"),
  noon: C("#5fb4f3", "#a5dafa", "#e3f5fd", "#ffffff", "#9dbcec"),
  gust: C("#7ea6d6", "#b3cae6", "#dfe6f1", "#fbfcff", "#8b9fcb"),
  sea: C("#74bdf0", "#a9ddf2", "#dcf3f0", "#ffffff", "#9cc0e4"),
  storm: C("#20264f", "#3b4379", "#666da3", "#b9bfe4", "#353c70"),
  dusk: C("#74b9ec", "#ffdcc4", "#ffb9a6", "#fff8f1", "#dba3c4"),
  night: C("#0f1640", "#262d70", "#5a539c", "#c3c9f6", "#41478f"),
  fog: C("#b9c9d8", "#d3dde6", "#e8edf1", "#f7f9fb", "#b4c2d2"),
};

const QUAD = `#version 300 es
layout(location=0) in vec2 q; out vec2 uv; void main(){ uv = q*.5+.5; uv.y = 1.-uv.y; gl_Position = vec4(q,0,1); }`;
const AIR_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform vec3 top, mid, bot, top2, mid2, bot2, ptr, rip[8]; uniform vec2 res, sun; uniform float t, sea, night, flash, sunA, wipe, trail; uniform sampler2D nz;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
vec3 grad(vec3 a, vec3 b, vec3 c, float y){ return y < .55 ? mix(a, b, smoothstep(0.,.55,y)) : mix(b, c, smoothstep(.55,1.,y)); }
vec2 band(float b){
  float x = mod(b,2.) < 1. ? uv.x : 1.-uv.x, e = clamp(wipe*1.5-b*.07, 0., 1.)*1.65-.25;
  x += (texture(nz, vec2(uv.x*.6+b*.37, uv.y*1.4)).r-.5)*.4;
  return vec2(1.-smoothstep(e-.12, e, x), 1.-smoothstep(0.,.16,abs(x-e+.06)));
}
// Stars left on a long exposure, turning around the point where Nim is moored.
vec3 trails(vec2 u, vec2 asp){
  vec2 d = (u-sun)*asp; float r = length(d), a = atan(d.y,d.x)/6.2831853+.5, q = r*58., id = floor(q);
  float k = h(vec2(id,3.)), k2 = h(vec2(id,8.)), n = 1.+floor(k*3.), f = fract(a*n + k2*7. + t*.007*(1.+k)), len = .22+k*.5;
  float v = smoothstep(0.,.02,f)*(1.-smoothstep(len*.4,len,f))*(1.-smoothstep(.1,.36,abs(fract(q)-.5)))*step(.34,k2)*exp(-r*.9)*smoothstep(.05,.16,r);
  vec3 c = k < .22 ? vec3(1.,.6,.5) : k < .5 ? vec3(.66,.8,1.) : vec3(1.,.98,.92);
  return c*v;
}
void main(){
  float y = uv.y; vec2 asp = vec2(res.x/res.y, 1.);
  vec3 c = grad(top, mid, bot, y);
  if (wipe > .001) { // the next sky slides in as bands of cloud, alternating sides
    float v = (y+(texture(nz, vec2(uv.x*.8, y*2.)).r-.5)*.05)*7.;
    vec2 q = mix(band(floor(v)), band(floor(v)+1.), smoothstep(.66,1.,fract(v)));
    c = mix(c, grad(top2, mid2, bot2, y), q.x) + .4*q.y*smoothstep(0.,.1,wipe)*(1.-smoothstep(.85,1.,wipe));
  }
  float d = distance(uv*asp, sun*asp);
  vec3 sc = mix(vec3(1.,.95,.8), vec3(.93,.94,1.), night);
  c += sc * (.5*exp(-d*5.) + .16*exp(-d*1.6)) * sunA * mix(1.,.6,night);
  c = mix(c, sc, (1.-smoothstep(.053,.058,d)) * sunA * mix(.85,1.,night));
  c += sc * .2 * exp(-distance(uv*asp, ptr.xy*asp)*3.4) * ptr.z;
  if (night > .02) {
    vec2 g = uv*res/38.; vec2 id = floor(g); float r = h(id);
    vec2 p = fract(g) - .5 - (vec2(h(id+3.),h(id+7.))-.5)*.7;
    float tw = .55+.45*sin(t*1.4+r*40.);
    c += vec3(1.,.97,.9) * step(.72,r) * (1.-smoothstep(0.,.075*r+.001,length(p))) * tw * night * (1.-smoothstep(.2,.85,y)) * (1.-trail*.8);
  }
  if (trail > .01) c += trails(uv, asp)*trail*.85;
  float w = sea + sin(uv.x*9.+t*.7)*.006 + sin(uv.x*23.-t*1.1)*.003;
  if (y > w) {
    float rp = 0.;
    for (int i = 0; i < 8; i++) { float ag = rip[i].z; if (ag < 0.) continue; float L = length((uv-rip[i].xy)*asp*vec2(1.,2.6)), fr = ag*.2; rp += sin((L-fr)*95.)*exp(-abs(L-fr)*17.)*exp(-ag*1.5); }
    float k = (y-w)/max(1.-sea,.05);
    vec3 s1 = mix(vec3(.52,.86,.87), vec3(.16,.2,.46), night), s2 = mix(vec3(.12,.42,.62), vec3(.05,.07,.24), night);
    vec3 wc = mix(s1, s2, smoothstep(0.,1.,k));
    float n = texture(nz, vec2(uv.x*1.6+t*.012, k*2.2-t*.02) + rp*.05).r;
    wc += .16*smoothstep(.56,.75,n)*(1.-k);
    float ray = texture(nz, vec2(uv.x*.9 - k*.35 + t*.01, .3)).r;
    wc += .12*smoothstep(.5,.8,ray)*(1.-k);
    if (trail > .01) wc += trails(vec2(uv.x+(n-.5)*.05+rp*.01, 2.*w-y-(y-w)*.6), asp)*trail*.4*(1.-k*.6);
    wc += rp*mix(.16,.1,night);
    wc = mix(vec3(1.), wc, smoothstep(0.,.012,y-w)*.75+.25);
    c = wc;
  }
  c += flash*vec3(.55,.58,.75)*(1.-uv.y*.6);
  c += (h(uv*res+t)-.5)/200.;
  o = vec4(c,1.);
}`;
const PUFF_VS = `#version 300 es
layout(location=0) in vec2 q; layout(location=1) in vec4 a; layout(location=2) in vec4 b;
uniform vec2 res; out vec2 uv; out vec2 nn; out float al; out float sd;
void main(){ uv=q; nn=b.xy; al=a.w; sd=b.z; vec2 p=(a.xy+q*a.z*1.25)/res*2.-1.; gl_Position=vec4(p.x,-p.y,0,1); }`;
const PUFF_FS = `#version 300 es
precision highp float; in vec2 uv; in vec2 nn; in float al; in float sd; out vec4 o;
uniform vec3 lit, shade; uniform vec2 ld; uniform sampler2D nz; uniform float t, flash, pearl;
void main(){
  float n = texture(nz, uv*.26 + vec2(sd*7.3, sd*3.1) + t*.004).r;
  float n2 = texture(nz, uv*.75 + vec2(sd*1.7, sd*9.2)).r;
  float d = length(uv)*1.18 + (n-.5)*.62 + (n2-.5)*.24;
  float a = smoothstep(1.,.42,d);
  if (a < .004) discard;
  vec2 g = uv*.55 + nn*.85 + vec2(n2-.5, n-.5)*.55;
  float l = dot(normalize(vec3(g, .75)), normalize(vec3(ld,.5)));
  float k = smoothstep(-.35,.85,l);
  vec3 c = mix(shade, lit, k);
  c += (1.-k)*k*vec3(.10,.03,.02);
  // mother-of-pearl: slow bands across the whole cloud, on the side turning away from the light
  vec2 w = nn*.95+uv*.16; float kk = smoothstep(-.45,.95,dot(normalize(vec3(w,.7)), normalize(vec3(ld,.5))));
  vec3 ir = .5+.5*cos(6.2832*(dot(w,ld)*.62 + w.x*.2 + (n-.5)*.16 + t*.012 + vec3(0.,.33,.67)));
  c = mix(c, c*.45+mix(lit,ir,.5)*.6, pearl*.9*smoothstep(.04,.4,kk)*(1.-smoothstep(.6,.95,kk)));
  c += flash*.35;
  o = vec4(c,1.)*a*al;
}`;

function noiseTexture(gl) {
  const N = 256, out = new Uint8Array(N * N * 4), r = rng(9);
  const layers = [8, 16, 32, 64].map((c) => ({ c, v: Array.from({ length: c * c }, r) }));
  const s = (x) => x * x * (3 - 2 * x);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0, amp = 0.5, tot = 0;
    for (const { c, v: g } of layers) {
      const fx = (x / N) * c, fy = (y / N) * c, ix = fx | 0, iy = fy | 0, u = s(fx - ix), w = s(fy - iy);
      const at = (i, j) => g[(j % c) * c + (i % c)];
      v += amp * lerp(lerp(at(ix, iy), at(ix + 1, iy), u), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), u), w);
      tot += amp; amp *= 0.55;
    }
    out.fill(clamp((v / tot - 0.5) * 1.5 + 0.5) * 255, (y * N + x) * 4, (y * N + x) * 4 + 4);
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, out);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return tex;
}

// A cloud is a few lobes, each wrapped in smaller puffs. Units: 1 = one lobe-ish.
const NIM = [[0, 0.05, 0.78], [-0.72, 0.16, 0.56], [0.74, 0.14, 0.6], [-0.36, -0.42, 0.52], [0.36, -0.46, 0.6], [-1.2, 0.34, 0.32], [1.24, 0.34, 0.34], [0, 0.34, 0.6]];
function puffs(lobes, per, seed) {
  const r = rng(seed), out = [];
  for (const [lx, ly, lr] of lobes) {
    const n = Math.max(5, Math.round(per * lr));
    out.push({ x: lx, y: ly, z: 0, r: lr * 1.02, s: r() });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + r() * 0.9, up = Math.sqrt(r()), rad = lr * (0.35 + 0.55 * up);
      out.push({ x: lx + Math.cos(a) * rad, y: ly + Math.sin(a) * rad * 0.92, z: 1 - up + r() * 0.3 + lr * 0.4, r: lr * (0.3 + r() * 0.24), s: r() });
    }
  }
  out.sort((p, q) => p.z - q.z);
  for (const p of out) { p.nx = p.x * 0.55; p.ny = p.y * 1.05 - 0.05; p.dx = p.dy = p.vx = p.vy = 0; }
  return out;
}
// Shapes Nim can turn into: puffs are packed inside an outline, smaller near its edge.
const OUTLINE = {
  tag: () => { const p = new Path2D(); p.moveTo(-1.86, 0.02); p.lineTo(-0.86, -0.92); p.lineTo(1.3, -0.92); p.quadraticCurveTo(1.6, -0.92, 1.6, -0.62); p.lineTo(1.6, 0.68); p.quadraticCurveTo(1.6, 0.98, 1.3, 0.98); p.lineTo(-0.86, 0.98); p.closePath(); p.moveTo(-0.76, 0.02); p.arc(-1.03, 0.02, 0.27, 0, 6.283, true); return p; },
  coin: () => { const p = new Path2D(); p.arc(0, 0.02, 1.14, 0, 7); return p; },
  drop: () => { const p = new Path2D(); p.moveTo(0, -1.66); p.bezierCurveTo(0.34, -0.96, 1.08, -0.5, 1.08, 0.24); p.arc(0, 0.24, 1.08, 0, 3.1416); p.bezierCurveTo(-1.08, -0.5, -0.34, -0.96, 0, -1.66); return p; },
};
function pack(name, n) {
  const c = document.createElement("canvas").getContext("2d"), p = OUTLINE[name](), r = rng(41), out = [], fits = (x, y, R) => { for (let a = 0; a < 8; a++) if (!c.isPointInPath(p, x + Math.cos(a * 0.785) * R, y + Math.sin(a * 0.785) * R)) return false; return true; };
  for (let k = 0; out.length < n && k < 9000; k++) {
    const x = (r() - 0.5) * 3.8, y = (r() - 0.55) * 3.2; if (!c.isPointInPath(p, x, y)) continue;
    let R = 0.46; while (R > 0.08 && !fits(x, y, R * 0.8)) R *= 0.84;
    out.push({ x, y, r: R });
  }
  return out.sort((a, b) => b.r - a.r);
}
function randomCloud(seed, per) {
  const r = rng(seed), n = 4 + ((r() * 4) | 0), lobes = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    lobes.push([u * 1.35 + (r() - 0.5) * 0.2, 0.2 - (1 - u * u) * 0.38 * r(), 0.34 + (1 - u * u) * 0.34 + r() * 0.1]);
  }
  return puffs(lobes, per, seed + 1);
}

export const SCENE = {
  air: AIR.dawn, sea: 1.3, night: 0, storm: 0, fog: 0, wind: 0.15, sunX: 0.78, sunY: 0.24, sunA: 1, bank: 1, haze: 1,
  x: 0.7, y: 0.46, s: 0.17, mx: 0.5, my: 0.29, ms: 0.24, stone: 0, rope: 0.36, friends: 0, kites: 0, coins: 0, pearl: 0.22, trail: 0, caravan: 0, mood: "happy",
};
const NUM = Object.keys(SCENE).filter((k) => typeof SCENE[k] === "number");

export class Sky {
  constructor(glc, fxc) {
    this.glc = glc; this.fxc = fxc; this.c = fxc.getContext("2d");
    this.cur = structuredClone(SCENE); this.goal = structuredClone(SCENE);
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.t = 0; this.gustV = 0; this.flash = 0; this.nextFlash = 3; this.aboard = 0;
    this.p = { x: 0, y: 0, vx: 0, vy: 0 }; this.st = { x: 0, vx: 0, L: 0, vL: 0 }; this.lean = 0; this.pop = 0; this.popV = 0;
    this.ptr = { x: -9999, y: -9999, down: false, drag: false }; this.look = { x: 0, y: 0 }; this.blink = 2;
    this.coinList = []; this.flying = []; this.drops = []; this.rain = []; this.streaks = []; this.listeners = {}; this.scrollY = 0; this.shiftY = 0;
    this.ld = [-0.38, -0.78]; this.glow = 0; this.wipe = 0; this.loose = 0; this.rips = []; this.ripBuf = new Float32Array(24); this.shapes = {};
    this.stoneR = 0.5;
    this.gl = glc.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (this.gl) this.initGL(); else glc.classList.add("nogl");
    this.resize(); this.snap(); this.input();
    addEventListener("resize", () => this.resize());
    document.addEventListener("visibilitychange", () => { this.last = performance.now(); });
    this.last = performance.now(); this.running = true;
    requestAnimationFrame((n) => this.frame(n));
  }
  on(name, fn) { (this.listeners[name] ??= []).push(fn); return () => { this.listeners[name] = this.listeners[name].filter((f) => f !== fn); }; }
  emit(name, v) { (this.listeners[name] || []).forEach((f) => f(v)); }

  initGL() {
    const gl = this.gl;
    const prog = (v, f) => {
      const p = gl.createProgram();
      for (const [ty, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
        const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    };
    this.airP = prog(QUAD, AIR_FS); this.puffP = prog(PUFF_VS, PUFF_FS); noiseTexture(gl);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    const q = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, q);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.inst = new Float32Array(1600 * 8); this.ibuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ibuf); gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    for (const [i, o] of [[1, 0], [2, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, o); gl.vertexAttribDivisor(i, 1); }
  }

  resize() {
    this.W = innerWidth; this.H = innerHeight; this.small = this.W < 820;
    const d = Math.min(devicePixelRatio || 1, this.small ? 1.25 : 1.4) * (this.q ?? 1);
    this.glc.width = this.W * d; this.glc.height = this.H * d;
    const e = Math.min(devicePixelRatio || 1, 2);
    this.fxc.width = this.W * e; this.fxc.height = this.H * e; this.fxS = e;
    if (this.builtSmall !== this.small) {
      this.builtSmall = this.small;
      const per = this.small ? 14 : 24;
      this.nim = puffs(NIM, this.small ? 24 : 34, 5); this.shapes = {};
      for (const q of this.nim) q.home = { x: q.x, y: q.y, r: q.r }; for (const q of this.nim) q.to = q.home; this.form = null;
      this.friendP = [11, 23, 37, 51].map((s) => puffs([[0, 0, 0.7], [-0.6, 0.15, 0.45], [0.6, 0.15, 0.48], [0.1, -0.35, 0.45]], 14, s));
      const r = rng(77);
      this.air = Array.from({ length: this.small ? 6 : 10 }, (_, i, ) => {
        const z = 0.15 + (i / 10) * 0.6;
        return { u: r(), v: 0.04 + r() * 0.7, z, s: 0.045 + z * 0.12, p: randomCloud(100 + i * 7, per * 0.7), sp: 0.004 + z * 0.01 };
      });
      this.bank = Array.from({ length: this.small ? 5 : 9 }, (_, i) => ({ u: (i + 0.5) / (this.small ? 5 : 9) + (r() - 0.5) * 0.06, s: 0.17 + r() * 0.08, p: randomCloud(300 + i * 5, per), j: r() }));
    }
  }

  scene(o, { wipe = false } = {}) {
    if (this.wipe) this.endWipe();
    Object.assign(this.goal, SCENE, o); this.rate = wipe ? 4 : 2.6;
    if (wipe && !this.reduced) this.wipe = 0.002;
  }
  endWipe() { const a = this.wipe > 0.5 ? this.goal.air : null; if (a) for (const k of ["top", "mid", "bot"]) this.cur.air[k] = [...a[k]]; this.wipe = 0; }
  // Turn Nim into another shape, or back into itself with morph(null).
  morph(name) {
    if (name === this.form) return; this.form = name;
    const pts = name && (this.shapes[name] ??= pack(name, this.nim.length)), big = [...this.nim].sort((a, b) => b.home.r - a.home.r);
    big.forEach((q, i) => { q.to = pts ? pts[i % pts.length] : q.home; });
    if (!this.reduced) for (const q of this.nim) { const a = Math.random() * 6.283; q.vx += Math.cos(a) * 3.2; q.vy += Math.sin(a) * 3.2; }
    this.squish(0.7);
  }
  burst(f = 1) {
    if (this.reduced) return; this.loose = 1; this.emit("burst");
    for (const q of this.nim) { const a = Math.atan2(q.y, q.x) + (Math.random() - 0.5) * 0.9, v = (4 + Math.random() * 13) * f; q.vx += Math.cos(a) * v; q.vy += Math.sin(a) * v - 1.5; }
  }
  gather() {
    if (this.reduced) return; this.loose = 1;
    for (const q of this.nim) { const a = Math.random() * 6.283, d = 2.5 + Math.random() * 5; q.dx = Math.cos(a) * d; q.dy = Math.sin(a) * d * 0.7; q.vx = -Math.sin(a) * 5; q.vy = Math.cos(a) * 4; }
  }
  ripple(x, y) { if (this.reduced) return; this.rips.push({ x: x / this.W, y: y / this.H, t: 0 }); if (this.rips.length > 8) this.rips.shift(); }
  snap() {
    for (const k of NUM) this.cur[k] = this.goal[k];
    this.wipe = 0; this.cur.air = structuredClone(this.goal.air);
    const a = this.anchor(); this.p.x = a.x; this.p.y = a.y; this.p.vx = this.p.vy = 0; this.st.x = a.x; this.st.L = this.goal.stone ? this.ropeLen() : 0;
  }
  anchor() {
    const c = this.cur, s = this.small;
    return { x: (s ? c.mx : c.x) * this.W, y: (s ? c.my : c.y) * this.H + this.shiftY * this.H, S: (s ? c.ms : c.s) * Math.min(this.W, this.H * 1.25) * (1 + Math.min(this.aboard, 12) * 0.018) };
  }
  ropeLen() { return this.cur.rope * this.H; }
  // How far (as a share of the screen) one gust pushes a cloud, using the same springs as step().
  static drift(f, tied) {
    const K = tied ? 20 : 5.5, D = tied ? 5 : 2.3; let x = 0, v = 0, g = Math.abs(f), m = 0;
    for (let i = 0; i < 400; i++) { g *= Math.exp(-0.015); v += (g * 4.2 * (tied ? 0.16 : 0.55) - K * x - D * v) * 0.01; x += v * 0.01; m = Math.max(m, x); }
    return m;
  }
  gust(f = 1) { this.gustV += f; this.emit("gust", f); for (let i = 0; i < 14; i++) this.streaks.push({ x: f > 0 ? -Math.random() * 300 : this.W + Math.random() * 300, y: Math.random() * this.H * 0.8, l: 90 + Math.random() * 200, v: (900 + Math.random() * 900) * Math.sign(f), a: 1 }); }
  dropIn(n = 1) { for (let i = 0; i < n; i++) this.drops.push({ x: (Math.random() - 0.5) * 1.2, y: -60 - i * 50, v: 0 }); }
  toss(coin) { coin.taken = true; this.flying.push({ x: coin.px, y: coin.py, sx: coin.px, sy: coin.py, t: 0 }); }
  tossNew() { const a = this.anchor(); this.flying.push({ sx: a.x + (Math.random() < 0.5 ? -1 : 1) * a.S * 3, sy: a.y + a.S * 1.6, t: 0 }); }
  board(n) { this.aboard = clamp(n, 0, 12); }
  squish(v = 1) { this.popV += 5 * v; }

  input() {
    const over = (x, y) => { const S = this.S || 100; return Math.hypot((x - this.p.x) / 1.45, y - this.p.y) < S * 0.95; };
    const interactive = (e) => e.target.closest?.("a,button,input,label,summary,.solid");
    const down = (x, y, e) => {
      if (interactive(e)) return false;
      this.ptr.x = x; this.ptr.y = y;
      for (const c of this.coinList) if (!c.taken && c.a > 0.5 && Math.hypot(x - c.px, y - c.py) < 40) { this.toss(c); return true; }
      if (over(x, y)) { this.ptr.drag = true; this.ptr.ox = this.p.x - x; this.ptr.oy = this.p.y - y; this.squish(-0.6); document.documentElement.classList.add("dragging"); this.emit("poke"); return true; }
      return false;
    };
    const wake = (x, y) => { if (y > this.cur.sea * this.H && Math.hypot(x - (this.wx ?? 0), y - (this.wy ?? 0)) > 46) { this.wx = x; this.wy = y; this.ripple(x, y); } };
    addEventListener("dblclick", (e) => { if (!interactive(e) && over(e.clientX, e.clientY)) this.burst(1); });
    addEventListener("pointerdown", (e) => { if (e.clientY > this.cur.sea * this.H && !interactive(e)) this.ripple(e.clientX, e.clientY); });
    const move = (x, y, e) => { this.stir = Math.min(1, (this.stir ?? 0) + Math.hypot(x - this.ptr.x, y - this.ptr.y) / 160); this.ptr.x = x; this.ptr.y = y; wake(x, y); const hit = !interactive(e) && (over(x, y) || this.coinList.some((c) => !c.taken && c.a > 0.5 && Math.hypot(x - c.px, y - c.py) < 40)); document.documentElement.classList.toggle("grab", hit); };
    const up = () => { if (this.ptr.drag && Math.hypot(this.p.vx, this.p.vy) > 1500) this.burst(0.8); this.ptr.drag = false; document.documentElement.classList.remove("dragging"); };
    addEventListener("pointerdown", (e) => { if (e.pointerType !== "touch" && down(e.clientX, e.clientY, e)) e.preventDefault(); });
    addEventListener("pointermove", (e) => e.pointerType !== "touch" && move(e.clientX, e.clientY, e));
    addEventListener("pointerup", up); addEventListener("pointercancel", up);
    addEventListener("touchstart", (e) => { const q = e.touches[0]; if (down(q.clientX, q.clientY, e)) e.preventDefault(); }, { passive: false });
    addEventListener("touchmove", (e) => { if (!this.ptr.drag) return; e.preventDefault(); const q = e.touches[0]; this.ptr.x = q.clientX; this.ptr.y = q.clientY; }, { passive: false });
    addEventListener("touchend", () => { up(); this.ptr.x = this.ptr.y = -9999; });
  }

  frame(now) {
    if (!this.running) return;
    const raw = now - this.last;
    if (!document.hidden && raw < 400) { // drop resolution on slow devices; soft puffs hide it well
      this.ms = lerp(this.ms ?? 16, raw, 0.03); this.fr = (this.fr || 0) + 1;
      if (this.fr > 100 && this.ms > 25 && (this.q ?? 1) > 0.45) { this.q = (this.q ?? 1) * 0.7; this.fr = 0; this.resize(); }
    }
    const dt = Math.min(0.033, raw / 1000); this.last = now;
    if (!document.hidden && dt > 0) { this.step(this.reduced ? dt : dt); this.draw(); this.emit("frame", dt); }
    requestAnimationFrame((n) => this.frame(n));
  }

  step(dt) {
    const c = this.cur, g = this.goal, k = 1 - Math.exp(-(this.rate || 2.6) * dt), calm = this.reduced ? 0 : 1;
    this.t += dt * (calm ? 1 : 0.0);
    for (const n of NUM) c[n] = lerp(c[n], g[n], k);
    if (this.wipe) { this.wipe += dt / 1.15; if (this.wipe >= 1) this.endWipe(); }
    for (const n in c.air) if (!this.wipe || n === "lit" || n === "shade") for (let i = 0; i < 3; i++) c.air[n][i] = lerp(c.air[n][i], g.air[n][i], k);
    c.mood = g.mood;
    const a = this.anchor(), P = this.p, S = (this.S = a.S), t = this.t, tied = g.stone > 0.5;
    this.gustV *= Math.exp(-1.5 * dt);
    const breeze = (Math.sin(t * 0.7) * 0.6 + Math.sin(t * 1.9 + 1) * 0.4 + 0.35) * c.wind * calm;
    const push = (breeze * 0.9 + this.gustV * 4.2) * this.W * (tied ? 0.16 : 0.55);
    const K = tied ? 20 : 5.5, D = tied ? 5 : 2.3, bob = Math.sin(t * 1.1) * S * 0.07 * calm;
    let ax, ay;
    if (this.ptr.drag) { ax = 170 * (this.ptr.x + this.ptr.ox - P.x) - 22 * P.vx; ay = 170 * (this.ptr.y + this.ptr.oy - P.y) - 22 * P.vy; }
    else { ax = K * (a.x - P.x) - D * P.vx + push; ay = (tied ? 24 : 9) * (a.y + bob - P.y) - (tied ? 6 : 3.4) * P.vy - Math.abs(this.gustV) * this.H * 0.35 * (tied ? 0.15 : 1); }
    P.vx += ax * dt; P.vy += ay * dt; P.x += P.vx * dt; P.y += P.vy * dt;
    P.x = clamp(P.x, -S, this.W + S);
    this.lean = lerp(this.lean, clamp(P.vx / 900, -0.4, 0.4), 1 - Math.exp(-7 * dt));
    this.popV += (-120 * this.pop - 9 * this.popV) * dt; this.pop += this.popV * dt;
    // stone
    const st = this.st, L = tied ? this.ropeLen() : 0;
    st.vL += ((tied ? 26 : 60) * (L - st.L) - (tied ? 4.2 : 14) * st.vL) * dt; st.L = Math.max(0, st.L + st.vL * dt);
    st.vx += (13 * (P.x - st.x) - 2.4 * st.vx) * dt; st.x += st.vx * dt;
    this.stoneR = lerp(this.stoneR, 0.36 + this.aboard * 0.035 * (this.ratio ?? 1), 1 - Math.exp(-4 * dt));
    this.stir = (this.stir ?? 0) * Math.exp(-1.7 * dt);
    // light: from the upper left, or from wherever the pointer is
    const seenP = this.ptr.x > -999 && !this.ptr.drag, lx0 = this.ptr.x - P.x, ly0 = this.ptr.y - P.y, ll = Math.hypot(lx0, ly0) + S * 0.8, e5 = 1 - Math.exp(-5 * dt);
    this.ld[0] = lerp(this.ld[0], seenP ? lx0 / ll : -0.38, e5); this.ld[1] = lerp(this.ld[1], seenP ? ly0 / ll - 0.22 : -0.78, e5); this.glow = lerp(this.glow, seenP ? 1 : 0, e5);
    this.rips = this.rips.filter((q) => (q.t += dt) < 3.2);
    if (st.L > 8 && Math.abs(st.vx) > 150 && P.y + S * 0.62 + st.L > c.sea * this.H && (this.nextWake = (this.nextWake ?? 0) - dt) < 0) { this.nextWake = 0.22; this.ripple(st.x, c.sea * this.H + 10); }
    // puffs: trail behind the body, shy away from the pointer, drift home after a burst
    this.loose = Math.max(0, this.loose - dt * 0.75); const Kp = lerp(90, 7, this.loose), Dp = lerp(9, 3, this.loose);
    const px = (this.ptr.x - P.x) / S, py = (this.ptr.y - P.y) / S;
    for (const q of this.nim) {
      const kq = this.reduced ? 1 : 1 - Math.exp(-(3 + q.s * 5) * dt); q.x = lerp(q.x, q.to.x, kq); q.y = lerp(q.y, q.to.y, kq); q.r = lerp(q.r, q.to.r, kq);
      const ddx = q.x - px, ddy = q.y - py, d2 = ddx * ddx + ddy * ddy, f = this.ptr.drag ? 0 : Math.exp(-d2 * 5) * 0.34, d = Math.sqrt(d2) + 0.01;
      const lag = 0.0006 + (1 - q.z) * 0.0004;
      const tx = (ddx / d) * f - clamp(P.vx * lag * (0.6 + Math.abs(q.y)), -0.35, 0.35), ty = (ddy / d) * f - clamp(P.vy * lag, -0.3, 0.3);
      q.vx += (Kp * (tx - q.dx) - Dp * q.vx) * dt; q.vy += (Kp * (ty - q.dy) - Dp * q.vy) * dt; q.dx += q.vx * dt; q.dy += q.vy * dt;
    }
    for (const w of this.air) { w.u += (w.sp * (0.5 + c.wind * 2) + this.gustV * 0.05 * w.z) * dt * calm; if (w.u > 1.3) w.u -= 1.6; if (w.u < -0.3) w.u += 1.6; }
    // eyes
    const lx = clamp((this.ptr.x - P.x) / this.W * 2, -1, 1), ly = clamp((this.ptr.y - P.y) / this.H * 2, -1, 1), seen = this.ptr.x > -999;
    this.look.x = lerp(this.look.x, seen ? lx : Math.sin(t * 0.5) * 0.4, 1 - Math.exp(-6 * dt)); this.look.y = lerp(this.look.y, seen ? ly : 0.1, 1 - Math.exp(-6 * dt));
    this.blink -= dt; if (this.blink < -0.14) this.blink = 1.8 + Math.random() * 3.5;
    // coins waiting around Nim
    const want = Math.round(g.coins);
    while (this.coinList.length < want) { const i = this.coinList.length; this.coinList.push({ a: 0, i }); }
    for (const q of this.coinList) {
      q.a = lerp(q.a, q.i < want && !q.taken ? 1 : 0, 1 - Math.exp(-5 * dt));
      const an = (q.i / Math.max(want, 1)) * 6.283 + t * 0.12; q.px = a.x + Math.cos(an) * S * (this.small ? 1.45 : 1.75); q.py = a.y + Math.sin(an) * S * 1.45 + Math.sin(t * 1.3 + q.i) * 6;
    }
    if (want === 0 && this.coinList.length && this.coinList.every((q) => q.a < 0.02)) this.coinList = [];
    this.flying = this.flying.filter((f) => { f.t += dt * 1.9; const e = f.t * f.t * (3 - 2 * f.t); f.x = lerp(f.sx, P.x, e); f.y = lerp(f.sy, P.y, e) - Math.sin(f.t * 3.14) * S * 0.9; if (f.t >= 1) { this.board(this.aboard + 1); this.squish(); this.emit("aboard", this.aboard); return false; } return true; });
    this.drops = this.drops.filter((d) => { d.v += 1500 * dt; d.y += d.v * dt; if (d.y > P.y - S * 0.7) { this.squish(-0.7); this.emit("drop"); return false; } return true; });
    // storm
    this.flash *= Math.exp(-7 * dt);
    if (g.storm > 0.5 && calm) { this.nextFlash -= dt; if (this.nextFlash < 0) { this.nextFlash = 3.5 + Math.random() * 4; this.flash = 0.5; this.bolt = { x: this.W * (0.1 + Math.random() * 0.8), a: 1, s: Math.random() * 1e6 }; } }
    if (this.bolt) { this.bolt.a -= dt * 3; if (this.bolt.a < 0) this.bolt = null; }
    const nr = Math.round(c.storm * (this.small ? 70 : 150)) * calm;
    while (this.rain.length < nr) this.rain.push({ x: Math.random() * this.W * 1.3, y: Math.random() * this.H, v: 900 + Math.random() * 600 });
    this.rain.length = Math.min(this.rain.length, nr);
    const slant = 0.12 + this.gustV * 0.25;
    for (const r of this.rain) { r.y += r.v * dt; r.x += r.v * slant * dt; if (r.y > this.H) { r.y = -30; r.x = Math.random() * this.W * 1.3 - this.W * 0.2; } }
    this.slant = slant;
    this.streaks = this.streaks.filter((s) => { s.x += s.v * dt; s.a -= dt * 0.75; return s.a > 0; });
  }

  draw() { this.drawGL(); this.drawFX(); }

  drawGL() {
    const gl = this.gl; if (!gl) return;
    const c = this.cur, { W, H, t } = this, scr = this.scrollY;
    gl.viewport(0, 0, this.glc.width, this.glc.height); gl.bindVertexArray(this.vao);
    let P = this.airP; gl.useProgram(P.p); gl.disable(gl.BLEND);
    for (const n of ["top", "mid", "bot"]) gl.uniform3fv(P.u[n], c.air[n]);
    gl.uniform2f(P.u.res, W, H); gl.uniform1f(P.u.t, t); gl.uniform1f(P.u.sea, c.sea); gl.uniform1f(P.u.night, c.night); gl.uniform1f(P.u.flash, this.flash); gl.uniform1f(P.u.sunA, c.sunA); gl.uniform2f(P.u.sun, c.sunX, c.sunY);
    for (const n of ["top", "mid", "bot"]) gl.uniform3fv(P.u[n + "2"], this.goal.air[n]);
    gl.uniform1f(P.u.wipe, this.wipe); gl.uniform1f(P.u.trail, c.trail); gl.uniform3f(P.u.ptr, this.ptr.x / W, this.ptr.y / H, this.glow);
    this.ripBuf.fill(-1); this.rips.forEach((q, i) => this.ripBuf.set([q.x, q.y, q.t], i * 3)); gl.uniform3fv(P.u["rip[0]"], this.ripBuf);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const I = this.inst; let n = 0;
    const put = (x, y, r, al, nx, ny, s) => { if (n >= 1600 || r < 0.5 || x < -r * 1.3 || x > W + r * 1.3 || y < -r * 1.3 || y > H + r * 1.3) return; I.set([x, y, r, al, nx, ny, s, 0], n * 8); n++; };
    const M = Math.min(W, H * 1.25);
    for (const w of this.air) {
      const S = w.s * M * (this.small ? 1.5 : 1.15), x = w.u * W, y = ((w.v * H - scr * w.z * 0.35) % (H * 1.35) + H * 1.35) % (H * 1.35) - H * 0.17;
      if (y > c.sea * H - S * 0.4) continue;
      for (const q of w.p) put(x + q.x * S, y + q.y * S, q.r * S, (0.22 + w.z * 0.42) * c.haze, q.nx, q.ny, q.s);
    }
    const A = this.anchor(), Pn = this.p, S = A.S, sq = 1 + this.pop * 0.12, br = 1 + Math.sin(t * 1.6) * 0.012;
    if (c.caravan > 0.02) this.train().forEach((f, i) => { for (const q of this.friendP[i % 4]) put(f.x + q.x * f.S, f.y + q.y * f.S, q.r * f.S, c.caravan, q.nx, q.ny, q.s); });
    if (c.friends > 0.02) this.friendPos().forEach((f, i) => { for (const q of this.friendP[i]) put(f.x + q.x * f.S, f.y + q.y * f.S, q.r * f.S, 1, q.nx, q.ny, q.s); });
    for (const q of this.nim) { const x = (q.x + q.dx) * sq, y = (q.y + q.dy) / sq + x * this.lean * 0.5; put(Pn.x + x * S, Pn.y + y * S, q.r * S * br * (1 - this.loose * 0.25), 1, q.x * 0.55, q.y * 1.05 - 0.05, q.s); }
    if (c.bank > 0.01) for (const b of this.bank) { const s = b.s * M * 1.25, y = H * (1.1 - 0.16 * c.bank) + b.j * 20 + Math.sin(t * 0.4 + b.j * 9) * 6; for (const q of b.p) put(b.u * W + Math.sin(t * 0.15 + b.j * 6) * 18 + q.x * s, y + (1 - c.bank) * s * 1.6 + q.y * s, q.r * s, 1, q.nx, q.ny, q.s); }
    P = this.puffP; gl.useProgram(P.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(P.u.res, W, H); gl.uniform3fv(P.u.lit, c.air.lit); gl.uniform3fv(P.u.shade, c.air.shade); gl.uniform1f(P.u.t, t); gl.uniform1f(P.u.flash, this.flash); gl.uniform2fv(P.u.ld, this.ld); gl.uniform1f(P.u.pearl, c.pearl);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ibuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, I.subarray(0, n * 8));
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
  }
  // A line of small clouds, each carrying a drop along the horizon.
  train() { const n = this.small ? 4 : 7; return Array.from({ length: n }, (_, i) => ({ x: lerp(-0.12, 1.12, (i / n + this.t * 0.011) % 1) * this.W, y: this.cur.sea * this.H - this.S * 0.5 + Math.sin(this.t * 1.4 + i * 1.7) * 3, S: this.S * (0.16 + (i % 3) * 0.02) })); }
  friendPos() {
    const P = this.p, S = this.S, e = this.cur.friends, spot = this.small ? [[-1.5, 1.35], [1.5, 1.3], [-1.35, -1.2], [1.4, -1.25]] : [[-1.6, 1.0], [1.55, 1.15], [-1.75, -0.85], [1.85, -0.75]];
    return spot.map(([x, y], i) => ({ x: P.x + x * S * (1 + (1 - e) * 3), y: P.y + y * S + Math.sin(this.t * 1.2 + i * 2) * 7, S: S * (0.34 + (i % 2) * 0.07) * Math.min(1, e * 1.3) }));
  }

  face(x, y, S, mood, look) {
    const c = this.c, ink = "#2b2c5e", ex = S * 0.27, r = S * 0.075, lx = look.x * S * 0.05, ly = look.y * S * 0.04;
    c.save(); c.translate(x + lx, y + ly); c.rotate(this.lean * 0.5);
    for (const s of [-1, 1]) { const g = c.createRadialGradient(s * ex * 1.62, S * 0.15, 0, s * ex * 1.62, S * 0.15, S * 0.15); g.addColorStop(0, "rgba(255,138,122,.55)"); g.addColorStop(1, "rgba(255,138,122,0)"); c.fillStyle = g; c.fillRect(s * ex * 1.62 - S * 0.15, 0, S * 0.3, S * 0.3); }
    c.fillStyle = c.strokeStyle = ink; c.lineCap = "round"; c.lineWidth = S * 0.032;
    const shut = mood === "asleep" || mood === "effort" || (this.blink < 0 && !this.reduced);
    for (const s of [-1, 1]) {
      if (shut) { c.beginPath(); if (mood === "effort") { c.moveTo(s * ex * 1.25, -r * 0.8); c.lineTo(s * ex * 0.78, 0); c.lineTo(s * ex * 1.25, r * 0.8); } else c.arc(s * ex, -r * 0.3, r * 1.05, 0.25, 2.9); c.stroke(); }
      else { c.beginPath(); c.ellipse(s * ex, 0, r * 0.86, r * (mood === "worried" ? 1.35 : 1.18), 0, 0, 7); c.fill(); c.fillStyle = "#fff"; c.beginPath(); c.arc(s * ex - r * 0.25 + lx * 0.3, -r * 0.42 + ly * 0.3, r * 0.33, 0, 7); c.fill(); c.fillStyle = ink; if (mood === "worried") { c.beginPath(); c.moveTo(s * ex * 0.7, -r * 2.5); c.lineTo(s * ex * 1.3, -r * 1.9); c.stroke(); } }
    }
    c.beginPath(); const m = S * 0.09, my = S * 0.14;
    if (mood === "worried") { c.ellipse(0, my + m * 0.3, m * 0.5, m * 0.62, 0, 0, 7); c.fill(); }
    else if (mood === "effort") { c.moveTo(-m, my); c.quadraticCurveTo(-m * 0.5, my - m * 0.6, 0, my); c.quadraticCurveTo(m * 0.5, my + m * 0.6, m, my); c.stroke(); }
    else if (mood === "asleep") { c.arc(0, my, m * 0.4, 0, 7); c.stroke(); }
    else { c.arc(0, my - m * 0.35, m, 0.35, 2.79); c.stroke(); }
    c.restore();
  }
  coin(x, y, r, a, spin) {
    const c = this.c, w = Math.max(0.12, Math.abs(Math.cos(spin)));
    c.save(); c.globalAlpha = a; c.translate(x, y); c.scale(w, 1);
    c.fillStyle = "#1f8f7c"; c.beginPath(); c.arc(0, r * 0.12, r, 0, 7); c.fill();
    const g = c.createLinearGradient(0, -r, 0, r); g.addColorStop(0, "#c6fbea"); g.addColorStop(1, "#6fe0c4"); c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill();
    c.strokeStyle = "rgba(255,255,255,.8)"; c.lineWidth = r * 0.08; c.beginPath(); c.arc(0, 0, r * 0.8, 0, 7); c.stroke();
    c.fillStyle = "#0f4a44"; c.font = `700 ${r * 0.56}px DynaPuff`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("HYPE", 0, r * 0.04); c.restore();
  }
  stone(x, y, r) {
    const c = this.c; c.save(); c.translate(x, y); c.rotate((this.st.vx || 0) * 0.0006);
    const path = () => { c.beginPath(); c.moveTo(-r, r * 0.1); c.bezierCurveTo(-r * 1.02, -r * 0.62, -r * 0.42, -r * 0.8, r * 0.08, -r * 0.78); c.bezierCurveTo(r * 0.72, -r * 0.76, r * 1.06, -r * 0.3, r, r * 0.16); c.bezierCurveTo(r * 0.94, r * 0.72, r * 0.36, r * 0.84, -r * 0.16, r * 0.8); c.bezierCurveTo(-r * 0.74, r * 0.76, -r * 0.98, r * 0.56, -r, r * 0.1); c.closePath(); };
    const g = c.createRadialGradient(-r * 0.35, -r * 0.5, r * 0.1, 0, 0, r * 1.35); g.addColorStop(0, "#a9b1cc"); g.addColorStop(0.5, "#6c7494"); g.addColorStop(1, "#3c4266");
    path(); c.fillStyle = g; c.fill(); c.save(); path(); c.clip();
    c.strokeStyle = "rgba(230,235,250,.35)"; c.lineWidth = r * 0.09; c.beginPath(); c.moveTo(-r, r * 0.34); c.quadraticCurveTo(0, r * 0.02, r, r * 0.46); c.stroke(); c.lineWidth = r * 0.04; c.beginPath(); c.moveTo(-r, r * 0.52); c.quadraticCurveTo(0, r * 0.22, r, r * 0.62); c.stroke(); c.restore();
    c.strokeStyle = "#ff8468"; c.lineWidth = r * 0.12; c.lineCap = "round"; c.beginPath(); c.moveTo(-r * 0.2, -r * 0.77); c.quadraticCurveTo(-r * 0.32, 0, -r * 0.12, r * 0.8); c.moveTo(r * 0.24, -r * 0.77); c.quadraticCurveTo(r * 0.36, 0, r * 0.2, r * 0.8); c.stroke(); c.restore();
  }

  drawFX() {
    const c = this.c, { W, H, t, p: P, st } = this, cur = this.cur, S = this.S; c.setTransform(this.fxS, 0, 0, this.fxS, 0, 0); c.clearRect(0, 0, W, H);
    if (this.bolt) { const r = rng(this.bolt.s); let x = this.bolt.x, y = -10; c.strokeStyle = `rgba(255,250,225,${this.bolt.a})`; c.lineWidth = 3; c.shadowColor = "#fff3c0"; c.shadowBlur = 24; c.beginPath(); c.moveTo(x, y); while (y < H * 0.55) { x += (r() - 0.5) * 70; y += 26 + r() * 30; c.lineTo(x, y); } c.stroke(); c.shadowBlur = 0; }
    for (const s of this.streaks) { c.strokeStyle = `rgba(255,255,255,${s.a * 0.6})`; c.lineWidth = 3; c.lineCap = "round"; c.beginPath(); c.moveTo(s.x, s.y); c.quadraticCurveTo(s.x + s.l * 0.5 * Math.sign(s.v), s.y - 12, s.x + s.l * Math.sign(s.v), s.y); c.stroke(); }
    if (this.rain.length) { c.strokeStyle = "rgba(205,215,255,.42)"; c.lineWidth = 1.6; c.beginPath(); for (const r of this.rain) { c.moveTo(r.x, r.y); c.lineTo(r.x - 22 * this.slant, r.y - 22); } c.stroke(); }
    if (cur.caravan > 0.05) for (const f of this.train()) { const y = f.y + f.S * 1.75, q = f.S * 0.3; c.globalAlpha = cur.caravan; c.strokeStyle = "rgba(255,255,255,.55)"; c.lineWidth = 1; c.beginPath(); c.moveTo(f.x, f.y + f.S * 0.5); c.lineTo(f.x, y - q); c.stroke(); c.fillStyle = "#7cc4ff"; c.beginPath(); c.moveTo(f.x, y - q * 1.7); c.quadraticCurveTo(f.x + q * 1.1, y, f.x, y + q * 0.9); c.quadraticCurveTo(f.x - q * 1.1, y, f.x, y - q * 1.7); c.fill(); c.globalAlpha = 1; }
    const kx = P.x, ky = P.y + S * (this.form === "coin" || this.form === "drop" ? 1.05 : 0.62);
    if (st.L > 8) {
      const sr = this.stoneR * S * 0.95, sx = st.x, sy = ky + st.L, mid = (kx + sx) / 2 + (P.vx - st.vx) * -0.06;
      c.lineCap = "round"; c.strokeStyle = "#ff8468"; c.lineWidth = Math.max(3, S * 0.035); c.beginPath(); c.moveTo(kx, ky); c.quadraticCurveTo(mid, (ky + sy) / 2, sx, sy - sr * 0.76); c.stroke();
      c.strokeStyle = "rgba(255,255,255,.5)"; c.lineWidth = Math.max(1, S * 0.012); c.setLineDash([S * 0.03, S * 0.05]); c.stroke(); c.setLineDash([]);
      this.stone(sx, sy, sr);
      const wl = cur.sea * H; if (sy > wl) { c.fillStyle = "rgba(255,255,255,.6)"; for (let i = 0; i < 4; i++) { const q = (t * 0.35 + i / 4) % 1; c.beginPath(); c.arc(sx + Math.sin(q * 9 + i) * 9 + (i - 1.5) * sr * 0.4, lerp(sy - sr, wl, q), 2 + (i % 3) * 1.4, 0, 7); c.fill(); } }
      const b = S * 0.13; c.fillStyle = "#ff8468"; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(kx + s * b * 0.85, ky - b * 0.1, b, b * 0.62, s * 0.45, 0, 7); c.fill(); } c.fillStyle = "#f2694c"; c.beginPath(); c.arc(kx, ky, b * 0.5, 0, 7); c.fill();
    }
    if (cur.kites > 0.02) [["#ffcf5a", -1.9, -1.25], ["#f79ac0", 1.75, -1.55], ["#8d7bea", 2.3, -0.5]].forEach(([col, x, y], i) => {
      const sway = Math.sin(t * 1.7 + i * 2) * 0.16 + this.gustV * 0.5, X = P.x + (x + sway) * S * cur.kites, Y = P.y + y * S * cur.kites + Math.cos(t * 1.3 + i) * 9, r = S * 0.3 * cur.kites;
      c.strokeStyle = "rgba(43,44,94,.45)"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(P.x + Math.sign(x) * S * 0.7, P.y - S * 0.2); c.quadraticCurveTo((P.x + X) / 2, Y + S * 0.5, X, Y + r); c.stroke();
      c.save(); c.translate(X, Y); c.rotate(sway + x * 0.12); c.fillStyle = col; c.beginPath(); c.moveTo(0, -r); c.lineTo(r * 0.72, 0); c.lineTo(0, r); c.lineTo(-r * 0.72, 0); c.fill(); c.fillStyle = "rgba(255,255,255,.35)"; c.beginPath(); c.moveTo(0, -r); c.lineTo(0, r); c.lineTo(-r * 0.72, 0); c.fill();
      c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(0, r); for (let k = 1; k < 7; k++) c.lineTo(Math.sin(t * 5 + k) * 6, r + k * r * 0.2); c.stroke(); c.restore();
    });
    if (cur.friends > 0.3) this.friendPos().forEach((f, i) => this.face(f.x, f.y, f.S * 1.15, i === 2 ? "asleep" : "happy", { x: (P.x - f.x) / W, y: 0.1 }));
    if (this.form === "tag") { const a = Math.min(1, (this.tagT = (this.tagT ?? 0) + 0.02)), hx = P.x - S * 1.03, hy = P.y + S * 0.02; c.globalAlpha = a; c.strokeStyle = "#ff8468"; c.lineWidth = Math.max(3, S * 0.035); c.lineCap = "round"; c.beginPath(); c.moveTo(hx, hy); c.bezierCurveTo(hx - S * 0.5, hy - S * 0.9, hx - S * 1.05, hy - S * 0.75 + Math.sin(t) * S * 0.05, hx - S * 0.98, hy - S * 0.15); c.bezierCurveTo(hx - S * 0.92, hy + S * 0.25, hx - S * 0.3, hy + S * 0.22, hx, hy); c.stroke(); c.globalAlpha = 1; } else this.tagT = 0;
    const mood = this.ptr.drag ? "effort" : Math.abs(this.gustV) > 0.35 && cur.mood !== "asleep" ? (this.goal.stone > 0.5 ? "effort" : "worried") : cur.mood;
    this.face(P.x, P.y + S * 0.02, S * (1 + this.pop * 0.05), mood, this.look);
    if (mood === "asleep") { c.fillStyle = "rgba(255,255,255,.85)"; for (let i = 0; i < 3; i++) { const q = (t * 0.22 + i / 3) % 1; c.globalAlpha = Math.sin(q * 3.14); c.font = `600 ${S * (0.14 + q * 0.16)}px DynaPuff`; c.fillText("z", P.x + S * (0.75 + q * 0.6), P.y - S * (0.55 + q * 0.95)); } c.globalAlpha = 1; }
    const cr = Math.max(22, S * 0.2);
    for (const q of this.coinList) if (q.a > 0.02) this.coin(q.px, q.py, cr * (0.6 + q.a * 0.4), q.a, Math.sin(t * 0.9 + q.i) * 0.7);
    for (const f of this.flying) this.coin(f.x, f.y, cr * (1 - f.t * 0.35), 1, f.t * 9);
    for (const d of this.drops) { const x = P.x + d.x * S, r = 11; c.fillStyle = "#4aa8f0"; c.beginPath(); c.moveTo(x, d.y - r * 1.9); c.quadraticCurveTo(x + r * 1.2, d.y, x, d.y + r); c.quadraticCurveTo(x - r * 1.2, d.y, x, d.y - r * 1.9); c.fill(); c.fillStyle = "rgba(255,255,255,.8)"; c.beginPath(); c.arc(x - 3, d.y, 2.6, 0, 7); c.fill(); }
    if (cur.fog > 0.01) { for (let i = 0; i < 3; i++) { const y = H * (0.25 + i * 0.28) + Math.sin(t * 0.3 + i) * 30, g = c.createLinearGradient(0, y - 190, 0, y + 190); g.addColorStop(0, "rgba(236,241,245,0)"); g.addColorStop(0.5, `rgba(236,241,245,${0.72 * cur.fog})`); g.addColorStop(1, "rgba(236,241,245,0)"); c.fillStyle = g; c.fillRect(0, y - 190, W, 380); } }
  }
}
