// Site shell: one sky that lives across pages, a cloud bank that rises and sinks between them, and each page's scenes.
import { Sky, AIR } from "./sky.js";
import { roll, swap, spray, shake, cloudify, tilt, buoys } from "./craft.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const html = document.documentElement, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const sky = new Sky($("#sky"), $("#fx"));
if (location.hash === "#debug") window.sky = sky;
const wait = (ms) => new Promise((r) => setTimeout(r, sky.reduced ? 0 : ms));
let leave = [], wanted = null, lift = () => 0, scrolled = null, moored = false;
const tone = (dark) => document.body.classList.toggle("dark", !!dark);

// Every page asks for its scene through show(). The footer borrows the sky and gives it back.
const HARBOUR = { air: AIR.night, night: 1, sea: 0.8, x: 0.5, y: 0.6, mx: 0.5, my: 0.68, s: 0.11, ms: 0.125, stone: 1, rope: 0.15, bank: 0, wind: 0.04, sunX: 0.5, sunY: 0.6, sunA: 0, trail: 1, caravan: 1, haze: 0.35, pearl: 0.75, mood: "asleep", dark: true };
function show(o, opt) { wanted = [o, opt]; if (moored) return; sky.scene(o, opt); sky.morph(o.form ?? null); tone(o.dark); }
function onScroll() {
  sky.scrollY = scrollY; const m = $("footer").getBoundingClientRect().top < innerHeight * 0.55;
  if (m !== moored) { moored = m; document.body.classList.toggle("harbour", m); if (m) { sky.scene(HARBOUR); sky.morph(null); tone(true); } else if (wanted) show(...wanted); }
  scrolled?.(); sky.shiftY = moored ? 0 : lift();
}
addEventListener("scroll", onScroll, { passive: true }); addEventListener("resize", () => { onScroll(); glide(); });

// ------------------------------------------------------------------ the story
const STORY = {
  morning: { air: AIR.dawn, x: 0.73, y: 0.45, s: 0.185, wind: 0.2, sunX: 0.86, sunY: 0.2, bank: 1, pearl: 0.35 },
  shop: { air: AIR.noon, x: 0.27, y: 0.45, s: 0.165, wind: 0.1, coins: 6, sunX: 0.55, sunY: 0.13, bank: 0.55 },
  inside: { air: AIR.noon, x: 0.5, y: 1.9, my: 1.9, s: 0.165, wind: 0.3, sunX: 0.5, sunY: 0.2, bank: 0 },
  wind: { air: AIR.gust, x: 0.72, y: 0.4, s: 0.16, wind: 1, sunX: 0.3, sunY: 0.2, sunA: 0.35, bank: 0.2, mood: "worried" },
  stone: { air: AIR.sea, x: 0.3, y: 0.27, s: 0.15, wind: 0.2, stone: 1, rope: 0.36, sea: 0.63, bank: 0, sunX: 0.7, sunY: 0.16, sunA: 0.8 },
  storm: { air: AIR.storm, x: 0.72, y: 0.31, s: 0.15, wind: 0.9, stone: 1, rope: 0.36, sea: 0.7, storm: 1, bank: 0, sunA: 0, night: 0.55, pearl: 0.1, mood: "effort", dark: true },
  company: { air: AIR.dusk, x: 0.29, y: 0.33, s: 0.15, wind: 0.1, stone: 1, rope: 0.34, sea: 0.72, friends: 1, bank: 0, sunX: 0.6, sunY: 0.6, pearl: 0.7 },
  night: { air: AIR.night, x: 0.77, y: 0.34, s: 0.15, wind: 0.05, stone: 1, rope: 0.33, sea: 0.74, bank: 0, night: 1, sunX: 0.5, sunY: 0.15, pearl: 0.6, mood: "asleep", dark: true },
};
const TRY = {
  sun: { air: AIR.noon, sunX: 0.52, sunY: 0.2, pearl: 0.6, wind: 0.05 }, wind: { air: AIR.gust, wind: 1, sunA: 0.35, mood: "worried" },
  rain: { air: AIR.storm, storm: 1, night: 0.5, sunA: 0, wind: 0.7, bank: 0, mood: "worried", dark: true }, fog: { air: AIR.fog, fog: 1, sunA: 0.2 },
  dark: { air: AIR.night, night: 1, bank: 0, sunX: 0.5, sunY: 0.2, pearl: 0.7, mood: "asleep", dark: true },
};
function story(main) {
  const chs = $$(".ch", main), keys = chs.map((c) => c.dataset.ch), rope = $("#rope", main), dots = $$("a", rope), count = $("#aboard", main);
  let at = "", cut = false, tried = "", phase = "";
  const say = () => roll(count, sky.aboard ? `${sky.aboard} HYPE aboard` : "Nothing aboard yet");
  const apply = (opt) => {
    let k = at; if (at === "inside") k = phase === "in" ? "inside" : phase === "out" ? "wind" : "shop";
    const o = { ...STORY[k] }; if (k === "stone" && cut) o.stone = 0; if (k === "morning" && tried) Object.assign(o, TRY[tried]);
    if (sky.small && k !== "inside") { o.rope = 0.16; o.sea = (o.sea ?? 1.3) > 1 ? 1.3 : 0.5; o.my = 0.25; }
    show(o, opt);
  };
  const dive = shop($(".dive", main), (p) => { if (p !== phase) { phase = p; if (at === "inside") apply(); } });
  scrolled = () => {
    const mid = innerHeight * 0.55; let i = 0; chs.forEach((c, k) => { if (c.getBoundingClientRect().top < mid) i = k; });
    const b = chs[i].getBoundingClientRect(); rope.style.setProperty("--p", clamp((i + clamp((mid - b.top) / b.height)) / (chs.length - 1)));
    dive.scroll();
    if (keys[i] !== at) {
      const from = at; at = keys[i];
      if (at !== "stone" && cut) { cut = false; swap(tie, "Cut the rope"); }
      if (at !== "morning" && tried) { tried = ""; words(); }
      if (i >= 3 && sky.aboard === 0) { sky.board(5); say(); }
      apply();
      const later = (k, f, ms) => at === k && from && setTimeout(() => at === k && !moored && f(), ms);
      later("wind", () => sky.gust(0.8), 700); later("storm", () => sky.gust(1), 900); later("company", () => sky.dropIn(3), 900);
      dots.forEach((a, k) => (k === i ? a.setAttribute("aria-current", "step") : a.removeAttribute("aria-current")));
    }
  };
  const words = () => $$(".wd", main).forEach((b) => b.setAttribute("aria-pressed", b.dataset.try === tried));
  $$(".wd", main).forEach((b) => { b.onclick = () => { tried = tried === b.dataset.try ? "" : b.dataset.try; words(); apply({ wipe: true }); if (tried === "wind" || tried === "rain") setTimeout(() => sky.gust(tried === "wind" ? 1.2 : 0.6), 500); }; });
  // the dots next to the one under the pointer swell too
  rope.onpointermove = (e) => dots.forEach((a) => { const q = a.getBoundingClientRect(); a.style.setProperty("--k", (1 + 1.1 * Math.exp(-(((e.clientY - q.top - q.height / 2) / 46) ** 2))).toFixed(2)); });
  rope.onpointerleave = () => dots.forEach((a) => a.style.setProperty("--k", 1));

  const tie = $("#tie", main);
  sky.board(0); sky.ratio = 1; say(); leave.push(sky.on("aboard", say), buoys($("h1", main), sky));
  const bars = (f) => { $("#b0", main).style.setProperty("--w", `${Math.min(100, Sky.drift(f, false) * 260)}%`); $("#b1", main).style.setProperty("--w", `${Math.min(100, Sky.drift(f, true) * 260)}%`); };
  leave.push(sky.on("gust", bars)); bars(1);
  $("#toss", main).onclick = () => { const c = sky.coinList.find((q) => !q.taken && q.a > 0.5); c ? sky.toss(c) : sky.tossNew(); };
  $("#blow", main).onclick = () => sky.gust((Math.random() < 0.5 ? -1 : 1) * 1.1);
  $("#blow2", main).onclick = () => { sky.gust((Math.random() < 0.5 ? -1 : 1) * (1.1 + Math.random() * 0.5)); sky.flash = 0.4; };
  tie.onclick = () => { cut = !cut; swap(tie, cut ? "Tie it back on" : "Cut the rope"); apply(); if (cut) sky.gust(0.7); };
  let drops = 0; $("#drop", main).onclick = (e) => { sky.dropIn(1); spray(e.currentTarget); };
  leave.push(sky.on("drop", () => { if (at === "company") { drops++; roll($("#drops", main), `${drops} ${drops === 1 ? "drop" : "drops"} added`); } }));
}

// Scrolling flies the visitor into Nim: a cloud-shaped window grows until it fills the screen, then its eyes open.
const LOBES = [[0, 0.05, 0.78], [-0.72, 0.16, 0.56], [0.74, 0.14, 0.6], [-0.36, -0.42, 0.52], [0.36, -0.46, 0.6], [-1.2, 0.34, 0.32], [1.24, 0.34, 0.34]];
function shop(dive, onPhase) {
  const room = $(".shop", dive), inner = $(".in", dive), circle = (x, y, a, b, w) => (w ? `M${x + a} ${y}A${a} ${b} 0 1 1 ${x - a} ${y}A${a} ${b} 0 1 1 ${x + a} ${y}Z` : `M${x + a} ${y}A${a} ${b} 0 1 0 ${x - a} ${y}A${a} ${b} 0 1 0 ${x + a} ${y}Z`);
  let p = 0, near = false, last = "", blink = 3;
  const cut = () => {
    const W = innerWidth, H = innerHeight, small = sky.small; let d = "";
    const ex = small ? W * 0.17 : Math.min(W * 0.075, 110), ey = H * (small ? 0.2 : 0.235), rx = small ? 27 : Math.min(W * 0.028, 40), open = clamp((p - 0.34) / 0.07) * clamp((0.82 - p) / 0.05) * (blink < 0 ? 0.08 : 1);
    room.style.setProperty("--ex", `${ex}px`); room.style.setProperty("--ey", `${ey}px`); room.style.setProperty("--rx", `${rx}px`); room.style.setProperty("--open", open); room.style.setProperty("--lid", clamp((0.86 - p) / 0.04));
    if (p < 0.34) {
      const g = clamp(p / 0.34), s = g ** 2.3 * Math.hypot(W, H) * 0.95, k = g ** 0.7, x = mix(sky.p.x, W / 2, k), y = mix(sky.p.y, H / 2, k);
      d = s < 2 ? "M0 0Z" : LOBES.map(([a, b, r]) => circle((x + a * s) | 0, (y + b * s) | 0, (r * s) | 0, (r * s) | 0, 1)).join("");
    } else {
      const l = clamp((p - 0.8) / 0.2), e = l * l * (3 - 2 * l), n = small ? 5 : 9;
      if (l <= 0) d = `M0 0H${W}V${H}H0Z`;
      else { const y = (u) => H * (1.06 - 1.42 * e) + Math.sin(u * 3.1416) * H * 0.2 * Math.sin(e * 3.1416); d = `M0 -400H${W}V${y(1) | 0}`; for (let i = n - 1; i >= 0; i--) { const c = Math.hypot(W / n, H * (y((i + 1) / n) - y(i / n)) / H), r = (c * (0.54 + (i % 3) * 0.05)) | 0; d += `A${r} ${r} 0 0 1 ${((W * i) / n) | 0} ${y(i / n) | 0}`; } d += "Z"; }
      if (open > 0.03) d += circle(W / 2 - ex, ey, rx, Math.max(1, rx * 1.3 * open), 0) + circle(W / 2 + ex, ey, rx, Math.max(1, rx * 1.3 * open), 0);
      inner.style.transform = l > 0 ? `translateY(${-e * 30}svh)` : "";
    }
    if (d !== last) { last = d; room.style.clipPath = `path("${d}")`; }
    room.classList.toggle("open", p >= 0.34 && p < 0.84);
  };
  const scroll = () => {
    const r = dive.getBoundingClientRect(), span = r.height - innerHeight; near = r.top < innerHeight && r.bottom > 0;
    p = span > 40 ? clamp(-r.top / span) : 0.6; onPhase(p < 0.34 ? "far" : p < 0.78 ? "in" : "out"); if (near) cut(); else room.classList.remove("open");
  };
  leave.push(sky.on("frame", (dt) => { if (!near) return; blink -= dt; if (blink < -0.13) blink = 2 + Math.random() * 3; if (p < 1) cut(); }));

  const shelf = $("#shelf", dive), msg = $("#shopMsg", dive), kept = $("#kept", dive), BUY = 29.98, SELL = 30.07; let n = 3, sold = 0, bought = 0;
  const coin = () => { const i = document.createElement("i"); i.textContent = "HYPE"; return i; };
  shelf.append(coin(), coin(), coin()); roll(kept, "$0.00");
  const tell = (first) => { const pairs = Math.min(sold, bought); roll(kept, `$${(pairs * (SELL - BUY)).toFixed(2)}`); swap(msg, first && pairs > told ? "One in, one out. The shop kept 9 cents." : first); told = pairs; }; let told = 0;
  $("#sell", dive).onclick = (e) => { if (n >= 8) { shake(shelf); swap(msg, "The shelf is full. Buy one first."); return; } n++; sold++; const c = coin(); c.className = "new"; shelf.append(c); tell("Nim paid $29.98 and holds one more coin."); };
  $("#buy", dive).onclick = () => { const c = $$("i:not(.gone)", shelf).pop(); if (n <= 0 || !c) { shake(shelf); swap(msg, "The shelf is empty. Sell Nim a coin first."); return; } n--; bought++; c.className = "gone"; setTimeout(() => c.remove(), sky.reduced ? 0 : 420); tell("Nim sold a coin for $30.07."); };
  return { scroll };
}

// ------------------------------------------------------------------ how it floats
const STEPS = [
  ["Nim names a price", "The vault posts what it will pay for HYPE and what it will sell it for. The contract checks both against Hyperliquid's live price and refuses any quote that is too generous. Quotes go stale within seconds, so an old price can't be used against the vault.", { form: "tag", y: 0.45 }],
  ["Someone trades", "A trader sells HYPE to the vault, directly or through a Uniswap v4 pool their usual app already knows. Nim now holds the coins and has kept a small difference.", { form: "coin", y: 0.45 }, () => sky.tossNew()],
  ["The stone gets heavier", "The vault looks at how much HYPE it holds and sends one order to Hyperliquid, so the short matches. Anyone can trigger this step. It waits until the last order shows up before sending another.", { stone: 1, sea: 0.72 }],
  ["Everyone settles together", "Deposits and withdrawals wait in a queue, then settle at one fair price that counts everything the vault holds. If the share price has jumped more than 3%, settling stops until a person checks why.", { form: "drop", y: 0.45, friends: 1 }, () => sky.dropIn(3)],
];
function how(main) {
  const base = { air: AIR.sea, x: 0.29, y: 0.56, my: 0.43, s: 0.125, ms: 0.15, rope: sky.small ? 0.11 : 0.18, sea: sky.small ? 0.6 : 0.82, bank: 0, wind: 0.1, sunX: 0.52, sunY: 0.17 };
  const q = $("#q", main), w = $("#w", main), r = $("#r", main), usd = (v) => `${v < -0.5 ? "−" : v > 0.5 ? "+" : ""}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
  let step = 0, mode = "", sink = 0; lift = () => (mode === "sim" ? sink : 0);
  const calc = () => {
    const n = +q.value, mv = +w.value / 100, hr = +r.value / 100, a = n * 30 * mv, b = -a * hr, net = a + b;
    $("#qo", main).textContent = `${n} HYPE`; $("#wo", main).textContent = `${mv > 0 ? "+" : mv < 0 ? "−" : ""}${Math.abs(+w.value)}%`; $("#ro", main).textContent = hr ? `${r.value}%` : "No stone";
    roll($("#ca", main), usd(a)); roll($("#cb", main), usd(b)); roll($("#cn", main), usd(net));
    $("#cs", main).textContent = Math.abs(net) < 1 ? "Level. The stone gains what the coins lose, and the other way round." : net < 0 ? `Nim sinks by ${usd(Math.abs(net)).replace("+", "")}. More stone would hold it.` : "Nim shoots up. Pleasant, but it's luck, and it can turn.";
    if (mode !== "sim") return;
    sky.board(n / 8); sky.ratio = hr * 1.2; sink = clamp(-net / 2400, -0.1, 0.1); sky.shiftY = moored ? 0 : sink;
    show({ ...base, stone: hr > 0.02 ? 1 : 0, wind: 0.1 + Math.abs(mv) * 1.4, mood: net < -80 ? "worried" : "happy" });
  };
  let lastW = 0;
  for (const el of [q, w, r]) el.oninput = () => { if (el === w && Math.abs(+w.value - lastW) > 8) { sky.gust(Math.sign(+w.value - lastW) * 0.25); lastW = +w.value; } calc(); };
  const tabs = $$(".steps .btn", main), st = $("#st", main);
  const go = (i, act) => {
    step = i; const [h, p, sc, fn] = STEPS[i];
    tabs.forEach((t, k) => { t.setAttribute("aria-selected", k === i); t.tabIndex = k === i ? 0 : -1; });
    st.innerHTML = `<h3>${h}</h3><p class="lead">${p}</p>`; st.classList.remove("fresh"); void st.offsetWidth; st.classList.add("fresh");
    if (mode === "steps") { show({ ...base, x: 0.75, y: 0.38, my: 0.2, rope: sky.small ? 0.12 : 0.27, sea: 0.8, ...sc, ...(sky.small ? { sea: 0.93 } : {}) }); if (act && fn) setTimeout(() => mode === "steps" && fn(), 650); }
  };
  tabs.forEach((t, i) => { t.onclick = () => go(i, true); t.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const k = (i + d + 4) % 4; go(k, true); tabs[k].focus(); } }; });
  const sec = $("#trade", main), inout = $("#inout", main);
  scrolled = () => {
    const m = inout.getBoundingClientRect().top < innerHeight * 0.55 ? "in" : sec.getBoundingClientRect().top < innerHeight * 0.55 ? "steps" : "sim";
    if (m === mode) return; mode = m;
    if (m === "sim") calc(); else if (m === "steps") { sky.board(4); sky.ratio = 1; go(step, true); } else show({ ...base, air: AIR.dusk, x: 0.5, y: 0.28, s: 0.1, ms: 0.1, my: 0.17, rope: 0.2, sea: 0.86, stone: 1, friends: 1, pearl: 0.7 });
  };
  go(0); leave.push(() => { sky.ratio = 1; });
}

// On phones the quieter pages keep Nim beside the title, scrolling away with it.
const CORNER = { mx: 0.8, my: 0.165, ms: 0.095 };
const scrollAway = (always) => { lift = () => (always || sky.small ? -scrollY / innerHeight : 0); };

// ------------------------------------------------------------------ weather
const WX = [
  ["Squall", "The price can move faster than the stone", "A trade lands, the price jumps, and the matching short is still on its way. The vault wears that gap. Orders are capped in size and spaced out, so a violent hour can leave Nim leaning for a while.", { air: AIR.storm, storm: 1, night: 0.5, sunA: 0, wind: 1, stone: 1, sea: 0.8, dark: 1, pearl: 0.1, mood: "effort" }, () => sky.gust(1.3)],
  ["Kites", "Some tokens have no stone at all", "Most new HYPE-paired tokens can't be shorted anywhere. If the vault trades them, it simply holds them. Each one has a limit on how much the vault may spend, and it is never counted at more than it cost. It can still go to zero.", { air: AIR.gust, kites: 1, wind: 0.8, stone: 1, sea: 0.94, sunA: 0.4 }, () => sky.gust(0.5)],
  ["Fog", "The vault sees Hyperliquid slightly late", "Prices arrive as a snapshot 150 to 350 milliseconds old, passed along by Elysium's one sequencer. Nothing proves the snapshot is right. If the picture gets too old, the vault stops quoting, hedging and settling.", { air: AIR.fog, fog: 1, sunA: 0.25, wind: 0.05, stone: 1, sea: 0.94 }],
  ["Long crossing", "Money moves between the sky and the water slowly", "Sending funds from Elysium to Hyperliquid takes about a day on mainnet. Settling pauses while money is on the way, so a withdrawal can wait longer than you'd like.", { air: AIR.dusk, sunX: 0.55, sunY: 0.62, stone: 1, sea: 0.92, wind: 0.05, pearl: 0.7, mood: "asleep" }],
  ["Frayed rope", "The short itself can be closed out", "The stone is a leveraged position and needs collateral behind it. If HYPE climbs hard and the collateral runs low, Hyperliquid can close it and leave Nim adrift. An alert sounds at half of the margin used.", { air: AIR.sea, stone: 0, wind: 0.7, mood: "worried", sunA: 0.4 }, () => sky.gust(0.9)],
  ["New hull", "The code is young", "No professional firm has audited it. A separate AI agent attacked it twice and the serious holes it found were fixed, which is a good start and no more than that. The hooks it relies on are still in alpha, on Elysium's testnet.", { air: AIR.dawn, bank: 1, wind: 0.2, stone: 0, pearl: 0.4 }],
  ["Harbour master", "People hold some of the keys", "A team multisig can change limits, list tokens and pick who sets prices. Every change waits two days in public first, and a guardian can pause in the meantime. You are still trusting them.", { air: AIR.night, night: 1, stone: 1, sea: 0.92, dark: 1, sunX: 0.5, sunY: 0.09, wind: 0.05, pearl: 0.6 }],
];
function weather(main) {
  const bs = $$(".say button", main), box = $("#wx", main); let now = -1, idle = 0; sky.board(5); scrollAway();
  const go = (i, act) => {
    if (i === now) return; now = i; const [, h, p, sc, fn] = WX[i]; bs.forEach((b, k) => b.setAttribute("aria-pressed", k === i));
    box.innerHTML = `<h2>${h}</h2><p class="lead">${p}</p>`; box.classList.remove("fresh"); void box.offsetWidth; box.classList.add("fresh");
    show({ x: 0.86, y: 0.36, s: 0.105, bank: 0, ...sc, ...CORNER, rope: sky.small ? 0.07 : 0.33 }, { wipe: act }); if (act && fn) setTimeout(() => now === i && !moored && fn(), 650);
  };
  bs.forEach((b, i) => {
    b.onclick = () => { clearTimeout(idle); go(i, true); }; b.onpointerenter = (e) => { if (e.pointerType === "mouse") { clearTimeout(idle); idle = setTimeout(() => go(i, true), 130); } }; b.onpointerleave = () => clearTimeout(idle);
    b.onkeydown = (e) => { const d = { ArrowDown: 1, ArrowUp: -1, ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); const k = (i + d + bs.length) % bs.length; go(k, true); bs[k].focus(); } };
  });
  go(0);
}
function log(main) { sky.board(3); scrollAway(); leave.push(tilt($("#pass", main), 14)); show({ air: AIR.dawn, x: 0.8, y: 0.42, s: 0.13, stone: 1, ...CORNER, rope: sky.small ? 0.07 : 0.27, wind: 0.15, bank: 0.7, sunX: 0.6, sunY: 0.16, pearl: 0.6 }); }
function lost() { sky.board(0); show({ air: AIR.fog, fog: 1, sunA: 0.2, x: 0.7, y: 0.42, wind: 0.6, mood: "worried" }); }
async function vault(main) {
  sky.board(4); scrollAway(true); show({ air: AIR.noon, x: 0.6, y: 0.185, s: 0.08, stone: 1, ...CORNER, rope: 0.07, wind: 0.1, bank: 0.35, sunX: 0.74, sunY: 0.12, sunA: 0.7, pearl: 0.4 });
  $$(".tilt", main).forEach((c) => tilt(c, 12));
  const other = $("#other", main), pop = $("#otherPop", main), set = (o) => { other.setAttribute("aria-expanded", o); pop.classList.toggle("open", o); if (o) $("#vaultIn", main).focus({ preventScroll: true }); };
  other.onclick = () => set(!pop.classList.contains("open"));
  const out = (e) => { if (e.key === "Escape" || (e.type === "pointerdown" && !e.target.closest("#setup"))) set(false); }; addEventListener("keydown", out); addEventListener("pointerdown", out); leave.push(() => { removeEventListener("keydown", out); removeEventListener("pointerdown", out); });
  const m = await import("./vault.js"); if (document.contains(main)) leave.push(m.init());
}

// ------------------------------------------------------------------ the cloud bank between pages
const curtain = $("#curtain"), cc = $("canvas", curtain), cx = cc.getContext("2d"), blob = document.createElement("canvas");
(function weave() {
  blob.width = blob.height = 360; const c = blob.getContext("2d");
  const dab = (x, y, r, rgb, a) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.55, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
  const ring = Array.from({ length: 30 }, (_, i) => [Math.cos(i * 2.4) * (18 + (i % 6) * 17), Math.sin(i * 2.4) * (16 + (i % 6) * 15), 66 - (i % 6) * 4]);
  for (const [x, y, r] of ring) dab(180 + x, 188 + y, r, "205,220,249", 1);
  for (const [x, y, r] of ring) dab(176 + x * 0.96, 170 + y * 0.92, r * 0.92, "255,255,255", 0.85);
  html.style.setProperty("--blob", `url(${blob.toDataURL()})`);
})();
const rim = Array.from({ length: 26 }, (_, i) => ({ u: ((i * 0.382) % 1) * 1.1 - 0.05, s: 0.7 + ((i * 7) % 10) / 13, o: ((i * 3) % 7) / 7 }));
function bank(p, bend) {
  const W = (cc.width = innerWidth), H = (cc.height = innerHeight); if (p <= 0.001) return;
  const size = Math.max(190, W * 0.2), y = (u) => H * (1.3 - 1.62 * p) + Math.sin(u * 3.1416) * H * 0.2 * bend;
  for (const q of rim) { const s = size * q.s * 1.15; cx.drawImage(blob, q.u * W - s / 2, y(q.u) - s * (0.34 + q.o * 0.2), s, s); }
  cx.fillStyle = "#fff"; cx.beginPath(); cx.moveTo(0, H); for (let i = 0; i <= 24; i++) cx.lineTo((W * i) / 24, y(i / 24) + size * 0.42); cx.lineTo(W, H); cx.fill();
  rim.forEach((q, i) => { if (i % 2) { const s = size * q.s; cx.drawImage(blob, (1 - q.u) * W - s / 2, y(1 - q.u) + s * (0.02 + q.o * 0.12), s, s); } });
}
function slide(a, b, ms) {
  if (sky.reduced) { bank(b, 0); return Promise.resolve(); }
  return new Promise((done) => { const t0 = performance.now(), f = (t) => { const k = clamp((t - t0) / ms), e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2; bank(mix(a, b, e), Math.sin(e * 3.1416) * (b > a ? -1 : 1)); k < 1 ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); setTimeout(done, ms + 500); });
}
async function shut() { curtain.classList.add("on"); html.classList.remove("ready"); await slide(0, 1, 640); curtain.classList.add("see"); }
async function part() { curtain.classList.remove("see"); html.classList.add("ready"); await slide(1, 0, 820); curtain.classList.remove("on"); }

// ------------------------------------------------------------------ navigation
const nav = $("header nav"), hl = $(".hl", nav), menu = $("#menu");
function glide(to = $("a[aria-current]", nav)) {
  hl.classList.toggle("none", !to || to.classList.contains("go")); if (!to) return;
  hl.style.setProperty("--x", `${to.offsetLeft}px`); hl.style.setProperty("--w", `${to.offsetWidth}px`);
}
$$("a", nav).forEach((a) => { a.onpointerenter = () => glide(a); a.onfocus = () => glide(a); }); nav.onpointerleave = () => glide(); nav.addEventListener("focusout", () => glide());
const drawer = (o) => { nav.classList.toggle("open", o); menu.setAttribute("aria-expanded", o); swap(menu, o ? "Close" : "Menu"); };
menu.onclick = () => drawer(!nav.classList.contains("open"));
addEventListener("pointerdown", (e) => { if (nav.classList.contains("open") && !e.target.closest("header")) drawer(false); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && nav.classList.contains("open")) { drawer(false); menu.focus(); } });

const seen = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.closest(".ch").classList.add("in")), { threshold: 0.2 });
const PAGES = { story, how, weather, log, vault, lost };
function start() {
  const m = $("main"); leave = []; scrolled = null; lift = () => 0; moored = false; document.body.classList.remove("harbour"); wanted = null; sky.morph(null); if (nav.classList.contains("open")) drawer(false);
  if (sky.small) $$("[data-m]", m).forEach((d) => d.classList.add("cloud"));
  $$(".cloud", m).forEach(cloudify); $$(".ch>div:not(.pin)", m).forEach((d) => seen.observe(d));
  PAGES[m.dataset.page]?.(m); onScroll(); glide();
}
let busy = false, shown = location.pathname;
async function visit(url, push = true) {
  if (busy) return; busy = true;
  try {
    const [res] = await Promise.all([fetch(url), shut()]); if (!res.ok) throw 0;
    const doc = new DOMParser().parseFromString(await res.text(), "text/html"), next = $("main", doc); if (!next) throw 0;
    leave.forEach((f) => f?.()); $("main").replaceWith(document.adoptNode(next)); document.title = doc.title;
    const here = new URL(url, location.href).pathname.split("/").pop() || "index.html";
    $$("nav a").forEach((a) => (a.getAttribute("href") === here ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    if (push) try { history.pushState({}, "", url); } catch {}
    shown = location.pathname;
    scrollTo({ top: 0, behavior: "instant" }); start(); sky.snap(); $("main").focus({ preventScroll: true }); await wait(240); busy = false; sky.gather(); await part();
  } catch { busy = false; location.href = url; }
}
addEventListener("click", async (e) => {
  const a = e.target.closest("a"); if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button || a.target) return;
  const h = a.getAttribute("href"); if (!h || !/^[a-z0-9-]+\.html$/.test(h)) return;
  e.preventDefault(); if (a.classList.contains("door")) { a.classList.add("open"); await wait(420); } visit(h);
});
addEventListener("popstate", () => { if (location.pathname !== shown) visit(location.href, false); }); // rope jumps stay on the page
const calmBtn = $("#calm"), still = (v) => { sky.reduced = v; html.classList.toggle("calm", v); calmBtn.classList.toggle("off", v); swap($(".lab", calmBtn), v ? "Start the motion" : "Calm the motion"); onScroll(); };
calmBtn.onclick = () => still(!sky.reduced);

html.classList.add("js"); if (sky.reduced) still(true);
start(); sky.snap(); bank(1, 0); curtain.classList.add("live");
(async () => {
  let again = false; try { again = !!sessionStorage.getItem("ballast.seen"); sessionStorage.setItem("ballast.seen", "1"); } catch {}
  curtain.classList.add("see"); await Promise.race([Promise.all([document.fonts?.ready, wait(again ? 420 : 1250)]), new Promise((r) => setTimeout(r, 2600))]);
  sky.gather(); part();
})();
// In a preview that reloads itself when the page is updated, keep what the visitor typed.
const hot = self.claude?.hot; hot?.snapshot?.(() => ({ v: $$("main input").map((i) => [i.id, i.value]) }));
hot?.ready?.((d) => d?.v?.forEach(([id, v]) => { const i = document.getElementById(id); if (i && i.value !== v) { i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); } }));
