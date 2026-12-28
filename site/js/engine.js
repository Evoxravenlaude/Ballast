// The practice cloud. The same rules as the contracts, in plain numbers: prices on offer, the counterweight, one price
// for everyone at sunset, limits and the brake. Pure functions on one state object, so it can be tested and saved.
export const RULES = {
  edge: 0.0008, lean: 0.001, fee: 0.0002, team: 0.2, // gap each side of the market, how far it leans when loaded, trading fee, the team's part of that fee
  size: 50, fill: 2500, min: 10, cap: 25000, mine: 2500, // HYPE on offer, biggest single trade, smallest deposit, room for everyone, room for one person
  hedgeMin: 1, hedgeMax: 200, hedgeWait: 3, hedgeFee: 0.00045, hedgeSlip: 0.0003, leverage: 5, closeOut: 0.05, // the counterweight on Hyperliquid
  load: 5400, spread: 3000, // how much HYPE it likes to carry, in dollars, and how far from that counts as heavy
  brake: 0.03, day: 120, // the share price move that stops everything, and the length of a practice day in seconds
};
const R = RULES, V = 1e-6; // V stops the first person in from setting a silly share price
export const rng = (P) => { let t = (P.seed = (P.seed + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export function fresh(mid, seed = 7) {
  const h = Math.round((R.load / mid) * 10) / 10, P = { v: 2, seed, t: 0, id: 1, mid, day: { n: 1, at: 0 }, fund: 0.00001, cloud: { usdc: 8000, hype: h, core: 2400, short: h, entry: mid, supply: 0, wait: 0, cross: 0, crossLeft: 0, team: 0, stop: 0 }, me: { cash: 1500, hype: Math.round(6000 / mid) / 10, shares: 0, put: 0, took: 0 }, q: [], past: [], log: [], done: {} };
  P.cloud.supply = nav(P); P.cloud.pps = P.cloud.anchor = 1; P.past.push({ v: 1, day: 0 }); return P;
}
export const equity = (P) => P.cloud.core + P.cloud.short * (P.cloud.entry - P.mid); // money on Hyperliquid, with the counterweight's gain or loss
export const nav = (P) => P.cloud.usdc + P.cloud.hype * P.mid + equity(P) + P.cloud.cross;
export const sharePrice = (P) => (P.cloud.supply > 0 ? nav(P) / P.cloud.supply : 1);
export const worth = (P) => P.me.shares * sharePrice(P);
export const waiting = (P, kind, who) => P.q.filter((r) => r.kind === kind && (!who || r.who === who)).reduce((a, r) => a + r.amount, 0);
export const room = (P) => Math.max(0, R.cap - nav(P) - waiting(P, "in"));

const heavy = (P, mid = P.mid) => Math.max(-1, Math.min(1, (P.cloud.hype * mid - R.load) / R.spread));
// What the cloud offers right now. The more HYPE it already holds, the less it pays for more.
export function offer(P, mid = P.mid) {
  const C = P.cloud, lean = R.lean * Math.max(0, heavy(P, mid)), bid = mid * (1 - R.edge - lean), ask = mid * (1 + R.edge);
  return { bid, ask, bidSize: Math.max(0, Math.min(R.size, R.fill / bid, C.usdc / bid)), askSize: Math.max(0, Math.min(R.size, R.fill / ask, C.hype - 1)) };
}
// sell: someone gives HYPE and gets USDC. Otherwise they give USDC and get HYPE.
export function preview(P, sell, paid, mid = P.mid) {
  const o = offer(P, mid), fee = paid * R.fee, net = paid - fee, out = sell ? net * o.bid : net / o.ask, base = sell ? net : out, most = sell ? o.bidSize : o.askSize;
  return { out, fee, price: sell ? out / paid : paid / out, bad: !(paid > 0) ? "" : base > most ? (sell ? `The cloud is buying up to ${most.toFixed(1)} HYPE right now.` : `The cloud has up to ${most.toFixed(1)} HYPE to sell right now.`) : "" };
}
function fill(P, sell, paid, who, mid) {
  const x = preview(P, sell, paid, mid), C = P.cloud, cut = x.fee * R.team; if (x.bad || !(x.out > 0)) return null;
  if (sell) { C.hype += paid - cut; C.usdc -= x.out; C.team += cut * P.mid; } else { C.usdc += paid - cut; C.hype -= x.out; C.team += cut; }
  note(P, { kind: sell ? "sold" : "bought", who, hype: sell ? paid : x.out, usdc: sell ? x.out : paid }); return x;
}
function note(P, e) { P.log.unshift({ id: P.id++, day: P.day.n, at: P.day.at, ...e }); if (P.log.length > 260) P.log.length = 260; }

// ------------------------------------------------------------------ what a visitor can do
const nope = (t) => { throw new Error(t); };
export function swap(P, sell, paid, least = 0) {
  const M = P.me; if (!(paid > 0)) nope("Type an amount first."); if (paid > (sell ? M.hype : M.cash) + 1e-9) nope(sell ? "You don't have that much HYPE." : "You don't have that much USDC.");
  const x = preview(P, sell, paid); if (x.bad) nope(x.bad); if (x.out < least) nope("The price moved while you were deciding. Nothing was swapped. Try again."); fill(P, sell, paid, "me");
  if (sell) { M.hype = Math.max(0, M.hype - paid); M.cash += x.out; } else { M.cash = Math.max(0, M.cash - paid); M.hype += x.out; } P.done.swap = 1; return x;
}
// A made-up big seller, so you can watch the counterweight catch up. It takes a few seconds, as it would in real life.
export function crowd(P) { const o = offer(P), base = o.bidSize * 0.9; if (base < 1 || !fill(P, true, base, "other", P.mid)) nope("The cloud can't take any more HYPE right now."); P.cloud.wait = Math.max(P.cloud.wait, 4); return base; }
export function askIn(P, a) {
  const M = P.me, inAlready = worth(P) + waiting(P, "in", "me"); if (!(a > 0)) nope("Type an amount first."); if (a < R.min) nope(`The smallest amount is ${R.min} USDC.`); if (a > M.cash + 1e-9) nope("You don't have that much USDC.");
  if (a + inAlready > R.mine) nope(`One person can have up to ${R.mine.toLocaleString("en-US")} USDC in the cloud.`); if (a > room(P)) nope(`The cloud only has room for ${Math.floor(room(P)).toLocaleString("en-US")} more USDC.`);
  M.cash = Math.max(0, M.cash - a); P.q.push({ id: P.id++, kind: "in", who: "me", amount: a, t: P.t }); note(P, { kind: "askIn", who: "me", usdc: a }); P.done.ask = 1;
}
export function askOut(P, s) {
  const M = P.me; if (!(s > 0)) nope("Type an amount first."); if (s > M.shares * (1 + 1e-9)) nope("You don't have that much in the cloud."); s = Math.min(s, M.shares); if (M.shares - s < 1e-6) s = M.shares; // never leave dust behind
  if (s * sharePrice(P) < R.min && s < M.shares) nope(`The smallest amount is ${R.min} USDC, unless you take out everything.`); M.shares -= s; P.q.push({ id: P.id++, kind: "out", who: "me", amount: s, t: P.t }); note(P, { kind: "askOut", who: "me", shares: s, usdc: s * sharePrice(P) });
}
export function takeBack(P, id) {
  const i = P.q.findIndex((r) => r.id === id && r.who === "me"), r = P.q[i]; if (!r) nope("That one has already been served."); if (P.t - r.t < R.day) nope("You can take it back after one full day.");
  P.q.splice(i, 1); if (r.kind === "in") P.me.cash += r.amount; else P.me.shares += r.amount; note(P, { kind: "back", who: "me", usdc: r.kind === "in" ? r.amount : r.amount * sharePrice(P) });
}

// ------------------------------------------------------------------ sunset: weigh the cloud once, serve everyone at that price
export function sunset(P) {
  const C = P.cloud; if (C.cross > 0) { note(P, { kind: "crossing" }); return "crossing"; }
  const v = nav(P), pps = v / C.supply; if (Math.abs(pps / C.anchor - 1) > R.brake) { C.stop++; note(P, { kind: "brake", pps, was: C.anchor }); C.anchor = pps; return "brake"; } // a person looks, then lets the next sunset go ahead
  let worthNow = v, supply = C.supply, short = 0; const left = [];
  for (const r of P.q.filter((q) => q.kind === "in")) { const s = (r.amount * (supply + V)) / (worthNow + V); worthNow += r.amount; supply += s; C.usdc += r.amount; if (r.who === "me") { P.me.shares += s; P.me.put += r.amount; P.done.in = 1; } note(P, { kind: "in", who: r.who, usdc: r.amount, shares: s }); }
  for (const r of P.q.filter((q) => q.kind === "out")) {
    const a = (r.amount * (worthNow + V)) / (supply + V); if (short || a > C.usdc) { short += a; left.push(r); continue; } // paid in order; the rest wait for money to come back
    worthNow -= a; supply -= r.amount; C.usdc -= a; if (r.who === "me") { P.me.cash += a; P.me.took += a; P.done.out = 1; } note(P, { kind: "out", who: r.who, usdc: a, shares: r.amount });
  }
  P.q = left; C.supply = supply; C.pps = C.anchor = supply > 0 ? worthNow / supply : 1; P.past.push({ v: C.pps, day: P.day.n }); if (P.past.length > 120) P.past.shift(); note(P, { kind: "sunset", pps: C.pps, usdc: worthNow });
  if (short) { const spare = Math.max(0, equity(P) - (C.short * P.mid) / 3), m = Math.min(spare, short); if (m > 1) { C.core -= m; C.cross = m; C.crossLeft = R.day; } } // bringing money home takes a day
  return "served";
}

// ------------------------------------------------------------------ time passing
export function step(P, dt, mid, o = {}) {
  const C = P.cloud, was = P.mid, r = () => rng(P), flow = o.flow ?? 1, counter = o.counter ?? true; let got = null;
  // A price that jumps while an old offer is still up gets picked off. This is how a cloud loses money to faster traders.
  const jump = mid / was - 1; if (Math.abs(jump) > R.edge * 1.6 && r() < (o.pick ?? 0.55)) { const q = offer(P, was), sell = jump < 0, base = (sell ? q.bidSize : q.askSize) * (0.6 + 0.4 * r()); if (base > 0.01) fill(P, sell, sell ? base : base * q.ask, "fast", was); }
  P.mid = mid; P.t += dt; P.fund = Math.max(-4e-5, Math.min(4e-5, P.fund + (1e-5 - P.fund) * 0.002 * dt + (r() - 0.5) * 2e-6 * Math.sqrt(dt))); C.core += (C.short * mid * P.fund * dt) / 3600; // Hyperliquid pays or charges a little for holding a bet
  // Other people come and go.
  let n = flow * dt / 18; n = Math.floor(n) + (r() < n % 1 ? 1 : 0); while (n--) { const sell = r() > 0.5 + 0.2 * heavy(P), base = Math.min(R.size, (12 + 156 * r() ** 2.2) / mid); fill(P, sell, sell ? base : base * offer(P).ask, "other"); }
  if (!o.quiet && r() < dt / 150) { const a = Math.round(40 + 500 * r() ** 2); if (r() < 0.55) { if (a < room(P) - 3000) P.q.push({ id: P.id++, kind: "in", who: "other", amount: a, t: P.t }); } else if (C.supply - P.me.shares - waiting(P, "out", "other") > 9000) P.q.push({ id: P.id++, kind: "out", who: "other", amount: a, t: P.t }); }
  // The counterweight: keep a bet on HYPE falling that is as big as the HYPE on board.
  C.wait -= dt; const eq = equity(P); if (C.short > 0 && eq < R.closeOut * C.short * mid) { note(P, { kind: "closed", hype: C.short }); C.core = Math.max(0, eq - C.short * mid * 0.01); C.short = 0; C.wait = 60; got = "closed"; }
  if (counter && C.wait <= 0) {
    const gap = C.hype - C.short; if (Math.abs(gap) >= R.hedgeMin) {
      let s = Math.min(Math.abs(gap), R.hedgeMax); if (gap > 0) s = Math.min(s, Math.max(0, (equity(P) * R.leverage) / mid - C.short));
      if (s > 0.01) { const px = mid * (1 + (gap > 0 ? -1 : 1) * R.hedgeSlip); if (gap > 0) { C.entry = (C.entry * C.short + px * s) / (C.short + s); C.short += s; } else { C.core += (C.entry - px) * s; C.short -= s; } C.core -= px * s * R.hedgeFee; note(P, { kind: "counter", hype: s, up: gap > 0 }); C.wait = o.wait ?? R.hedgeWait; }
    }
  } else if (!counter && C.short > 0) { C.core += (C.entry - mid) * C.short; C.short = 0; }
  if (C.cross > 0 && (C.crossLeft -= dt) <= 0) { C.usdc += C.cross; note(P, { kind: "home", usdc: C.cross }); C.cross = 0; }
  P.day.at += dt; if (P.day.at >= R.day && !o.noSunset) { const s = sunset(P); P.day.n++; P.day.at = 0; got = s; } return got;
}

// ------------------------------------------------------------------ one made-up day, for "Try a storm": path is a list of prices
export function runDay(path, { counter = true, seed = 11 } = {}) {
  const P = fresh(path[0], seed), dt = 86400 / (path.length - 1); P.me = { cash: 0, hype: 0, shares: 100, put: 100, took: 0 }; P.cloud.supply = nav(P); // 100 of the shares are yours
  if (!counter) { P.cloud.usdc += P.cloud.core; P.cloud.core = 0; P.cloud.short = 0; P.cloud.supply = nav(P); }
  const out = [{ cloud: 100, coin: 100, hype: P.cloud.hype, short: P.cloud.short }], hits = { closed: 0, fast: 0 };
  for (let i = 1; i < path.length; i++) { const before = P.log[0]?.id ?? 0, got = step(P, dt, path[i], { counter, noSunset: true, quiet: true, flow: 0.05, wait: 0 }); if (got === "closed") hits.closed++; for (const e of P.log) { if (e.id <= before) break; if (e.who === "fast") hits.fast++; } out.push({ cloud: worth(P), coin: (100 * path[i]) / path[0], hype: P.cloud.hype, short: P.cloud.short }); }
  return { out, hits, brake: Math.abs(sharePrice(P) - 1) > R.brake };
}
