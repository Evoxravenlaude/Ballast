// The app core. One picture of the cloud (S) for every page, from either the practice cloud or a real vault, and one set
// of actions. Practice is saved in this browser. Nothing in practice touches a wallet or a network, except to read a price.
import { $, $$, calm } from "./common.js";
import { PINNED_VAULT, PINNED_NETWORK, NETWORKS } from "./config.js";
import * as E from "./engine.js";
import { follow } from "./feed.js";
import { num, plainError, raw, h, ago } from "./kit.js";

const params = new URLSearchParams(PINNED_VAULT ? "" : location.search), NET = NETWORKS[PINNED_VAULT ? PINNED_NETWORK : params.get("network") === "mainnet" ? "mainnet" : "testnet"];
const local = ["localhost", "127.0.0.1"].includes(location.hostname); // money moves on an unpinned vault: only on the developer's own computer
export const isAddr = (v) => /^0x[0-9a-fA-F]{40}$/.test(v ?? ""), target = PINNED_VAULT || params.get("vault"), practising = new URLSearchParams(location.search).has("practice"), live = isAddr(target) && !practising, dev = local && params.get("dev") === "1", locked = live && !PINNED_VAULT && !dev, pinned = !!PINNED_VAULT;
export let S = null, busy = false, account = null; const hear = []; export const on = (f) => { hear.push(f); if (S) f(S); }; const tell = () => hear.forEach((f) => f(S));
const app = document.body;

// Every page carries the same address and choices along, so a link never drops you back into practice by surprise.
if ((live && !pinned) || practising) for (const a of $$("a[data-app]")) { const u = new URL(a.href); u.search = location.search; a.href = u.href; }

// ------------------------------------------------------------------ messages
export const toast = (t, kind = "") => { const e = $("#say"); e.className = kind; e.textContent = ""; requestAnimationFrame(() => { e.textContent = t; e.classList.add("up"); }); clearTimeout(toast.t); if (kind !== "wait") toast.t = setTimeout(() => e.classList.remove("up"), kind === "bad" ? 9000 : 5200); };
const notice = (id, t) => { const e = $(`#${id}`); if (!e) return; e.hidden = !t; if (t && e.textContent !== t) e.textContent = t; };

// ------------------------------------------------------------------ practice
const KEY = "ballast.practice", read = () => { try { const p = JSON.parse(localStorage.getItem(KEY)); return p?.v === 2 && p.cloud && p.me && Number.isFinite(E.nav(p)) ? p : null; } catch { return null; } }, save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); } catch {} };
let P = null, feed = { mid: 0, real: false }, gust = 0, lead = true, before = null, fresh = false;
const words = { sold: "Someone sold", bought: "Someone bought" };
export const entry = (e) => { // one diary line: [picture, sentence, amount]
  const me = e.who === "me", u = (v) => `${v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })} USDC`, c = (v) => `${v.toLocaleString("en-US", { maximumFractionDigits: v < 10 ? 3 : 1 })} HYPE`;
  switch (e.kind) {
    case "sold": return ["swift", me ? "You sold HYPE to the cloud" : e.who === "fast" ? "A fast trader sold at an old price" : "Someone sold HYPE to the cloud", `${c(e.hype)} for ${u(e.usdc)}`];
    case "bought": return ["swift", me ? "You bought HYPE from the cloud" : e.who === "fast" ? "A fast trader bought at an old price" : "Someone bought HYPE from the cloud", `${c(e.hype)} for ${u(e.usdc)}`];
    case "counter": return ["scale", e.up ? "The counterweight grew" : "The counterweight shrank", c(e.hype)];
    case "askIn": return ["in", me ? "You asked to put money in" : "Someone asked to put money in", u(e.usdc)];
    case "askOut": return ["umbrella", me ? "You asked to take money out" : "Someone asked to take money out", e.usdc ? `about ${u(e.usdc)}` : ""];
    case "in": return ["drop", me ? "Your money joined the cloud" : "Someone's money joined the cloud", u(e.usdc)];
    case "out": return ["umbrella", me ? "Your money came back to you" : "Someone was paid out", u(e.usdc)];
    case "back": return ["in", me ? "You took your request back" : "Someone took a request back", u(e.usdc)];
    case "sunset": return ["home", "Sunset. The cloud was weighed", `${e.pps.toFixed(4)} USDC a share`];
    case "brake": return ["storm", "The safety brake held this sunset back", "price moved over 3%"];
    case "crossing": return ["swap", "Sunset waited for money on its way home", ""];
    case "home": return ["swap", "Money arrived from Hyperliquid", u(e.usdc)];
    case "closed": return ["storm", "Hyperliquid closed the counterweight", c(e.hype)];
    case "gust": return ["storm", `You sent a gust: price ${e.by > 0 ? "up" : "down"} ${Math.abs(e.by * 100)}%`, "made up"];
    default: return ["cloud", e.kind, ""];
  }
};
function picture() { // practice state in the shape every page reads
  const C = P.cloud, M = P.me, o = E.offer(P), pps = E.sharePrice(P), mine = E.worth(P), inn = E.waiting(P, "in", "me"), out = E.waiting(P, "out", "me");
  return { live: false, price: { mid: P.mid, real: feed.real && Math.abs(gust) < 0.0005, src: Math.abs(gust) >= 0.0005 ? "gust" : feed.real ? "real" : "made" }, q: { ...o, on: true, old: false, edge: E.RULES.edge }, fee: E.RULES.fee,
    nav: E.nav(P), lastNav: E.nav(P), pps, lastPps: C.pps, buyPps: pps, missing: C.cross > 0 ? "Some money is on its way home from Hyperliquid." : "", cap: E.RULES.cap, mineCap: E.RULES.mine, min: E.RULES.min, room: E.room(P), pendIn: E.waiting(P, "in"), pendOut: E.waiting(P, "out") * pps,
    held: C.hype, short: C.short, unread: false, ratio: 1, loose: [], hasHedge: true, gust: before && Math.abs(gust) >= 0.0005 ? { by: P.mid / before.mid - 1, coins: before.hype * (P.mid - before.mid), weight: before.short * (before.mid - P.mid) } : null, places: [C.usdc + C.hype * P.mid, Math.max(0, E.equity(P)), C.cross], flags: { swaps: true, deposits: true, settle: true, transit: C.cross > 0, quotes: true },
    day: { n: P.day.n, p: P.day.at / E.RULES.day, left: E.RULES.day - P.day.at }, me: { cash: M.cash, hype: M.hype, shares: M.shares, worth: mine, pendIn: inn, pendOut: out * pps, part: C.supply ? (M.shares / C.supply) * 100 : 0, reqs: P.q.filter((r) => r.who === "me").map((r) => ({ kind: r.kind, id: r.id, amount: r.amount, usdc: r.kind === "in" ? r.amount : r.amount * pps, can: P.t - r.t >= E.RULES.day })), owed: 0, gain: M.put > 0 ? mine + out * pps + M.took - M.put : null, done: P.done },
    past: P.past.map((x) => ({ v: x.v, label: x.day ? `sunset ${x.day}` : "the start" })), log: P.log.map((e) => ({ ...e, mine: e.who === "me", when: `Day ${e.day}` })) };
}
function beat() { // once a second
  if (!P || document.hidden) return; const stored = lead ? null : read(); if (stored) { P = stored; S = picture(); return tell(); } // another tab is running the cloud: just watch
  gust = Math.abs(gust) < 0.0005 ? 0 : gust * 0.955; const goingIn = E.waiting(P, "in", "me"), comingOut = E.waiting(P, "out", "me"), got = E.step(P, 1, feed.mid * (1 + gust), gust && !fresh ? { pick: 0.02 } : {}); fresh = false; save(); S = picture(); tell();
  if (got === "served") { dispatchEvent(new CustomEvent("sunset")); const inn = goingIn > E.waiting(P, "in", "me"), out = comingOut > E.waiting(P, "out", "me"); if (inn || out) toast(inn && out ? "Sunset. Both of your requests were served." : inn ? "Sunset. Your money is in the cloud." : "Sunset. Your money is back in your pocket.", "ok"); else if (comingOut) toast("Sunset came, but some money is still on its way home. You are paid when it arrives.", "bad"); } else if (got === "brake") toast("The price moved more than 3%, so the safety brake held this sunset back.", "bad"); else if (got === "closed") toast("Hyperliquid closed the counterweight. The cloud lost money.", "bad");
}
function practise() {
  P = read(); const go = () => { S = picture(); tell(); };
  if (P) { feed.mid = P.mid; go(); }
  follow(P?.mid ?? 0, (x) => { const first = !feed.mid; feed = x; if (!P) { P = E.fresh(x.mid, (Date.now() % 1e9) | 0); save(); go(); } else if (first) go(); });
  if (navigator.locks) { lead = false; navigator.locks.request("ballast.practice", () => { lead = true; const s = read(); if (s) P = s; return new Promise(() => {}); }); }
  setInterval(beat, 1000); addEventListener("pagehide", () => lead && P && save());
}
const did = (f, ok) => { try { const s = !lead && read(); if (s) P = s; const x = f(P); save(); S = picture(); tell(); toast(typeof ok === "function" ? ok(x) : ok, "ok"); return true; } catch (e) { toast(e.message, "bad"); return false; } };

// ------------------------------------------------------------------ a real vault
let chain = null, D = null, me = null, acts = null, marketNow = null;
function real() { // chain state in the same shape
  const d = D, dep = num(d.lastPps, 6), stale = d.transitOpen ? "Some money is on its way between networks, so today's value can't be counted yet." : d.stale ? "A price it needs is out of date, so today's value can't be counted yet." : "", nav = num(d.nav, 6), supply = num(d.supply, 18), pps = stale || !supply ? dep || 1 : nav / supply;
  const m = (marketNow = d.markets.find((x) => x.native) ?? null), px = (x) => num(x, 18) * 10 ** (m.baseDec - m.quoteDec), age = m?.posted ? Date.now() - m.posted : Infinity, seen = d.hedges.filter((x) => x.target !== null), H = seen.find((x) => x.name === "HYPE");
  const ref = m?.ref ? px(m.ref) : 0, hr = new Date(), mins = hr.getHours() * 60 + hr.getMinutes();
  return { live: true, price: { mid: ref, real: !!ref, src: "chain" }, q: m ? { bid: px(m.bid), ask: px(m.ask), bidSize: num(m.bidSize, 18), askSize: num(m.askSize, 18), on: m.bidSize > 0n || m.askSize > 0n, old: age > m.maxAge + 4000, posted: m.posted } : { on: false }, fee: (m?.feeBps ?? 0) / 1e4,
    nav: stale ? num(d.lastNav, 6) : nav, lastNav: num(d.lastNav, 6), pps, lastPps: dep, buyPps: !d.transitOpen && d.buyPps > 0n ? num(d.buyPps, 6) : dep || 1, missing: stale, claims: d.claims, lastSettle: d.lastSettle, cap: num(d.tvlCap, 6), mineCap: num(d.userCap, 6), min: num(d.minRequest, 6), room: d.tvlCap === 0n ? Infinity : Math.max(0, num(d.tvlCap - d.lastNav - d.pendDep, 6)), pendIn: num(d.pendDep, 6), pendOut: num(d.pendWd, 18) * dep,
    held: H ? Math.abs(H.target) / H.ratio : 0, short: H ? -H.current : 0, ratio: H?.ratio ?? 1, unread: seen.length < d.hedges.length, hasHedge: d.hedges.length > 0, loose: d.loose, places: d.places.map((v) => Math.max(0, num(v, 6))), flags: { swaps: !d.swapsPaused, deposits: !d.depositsPaused, settle: !d.settlePaused, transit: d.transitOpen, quotes: !d.quotingPaused },
    day: { n: 0, p: Math.min(1, Math.max(0, (mins - 360) / 780)), left: null }, me: me && { cash: num(me.cash, 6), hype: num(me.hype, 18), shares: num(me.shares, 18), rawShares: me.shares, rawCash: me.cash, rawHype: me.hype, worth: num(me.shares, 18) * pps, pendIn: num(me.pendDep, 6), pendOut: num(me.pendWd, 18) * dep, part: supply ? (num(me.shares, 18) / supply) * 100 : 0, reqs: me.reqs.map((r) => ({ kind: r.kind === "dep" ? "in" : "out", id: r.id, amount: num(r.amount, r.kind === "dep" ? 6 : 18), usdc: r.kind === "dep" ? num(r.amount, 6) : num(r.amount, 18) * dep, can: Date.now() >= r.from, from: r.from })), owed: num(me.owed, 6), gain: null, done: {} },
    past: (acts?.past ?? []).map((e) => ({ v: num(e.args.ppsX18, 6), label: e.at ? ago(e.at) : "" })), log: acts ? acts.last.map(chainEntry) : null };
}
const mineAddr = (a) => !!account && String(a ?? "").toLowerCase() === account.toLowerCase();
const chainEntry = (e) => { const a = e.args, base = { id: e.key, when: e.at ? ago(e.at) : "" }; switch (e.name) {
  case "Fill": return { ...base, kind: a.sellBase ? "sold" : "bought", who: mineAddr(a.trader) ? "me" : "other", mine: mineAddr(a.trader), hype: num(a.sellBase ? a.amountIn : a.amountOut, 18), usdc: num(a.sellBase ? a.amountOut : a.amountIn, 6) };
  case "DepositRequested": return { ...base, kind: "askIn", who: mineAddr(a.user) ? "me" : "other", mine: mineAddr(a.user), usdc: num(a.assets, 6) }; case "WithdrawRequested": return { ...base, kind: "askOut", who: mineAddr(a.user) ? "me" : "other", mine: mineAddr(a.user), usdc: num(a.shares, 18) * num(D.lastPps, 6) };
  case "HedgeOrder": return { ...base, kind: "counter", up: !a.isBuy, hype: num(a.sz1e8, 8) }; default: return { ...base, kind: "sunset", pps: num(a.ppsX18, 6), usdc: 0 }; } };
const look = () => chain.lately().then((x) => { acts = x ?? { past: [], last: [] }; S = real(); tell(); }).catch(() => {});
async function refresh() { D = await chain.read(); if (account) me = await chain.mine(account); S = real(); tell(); }
function connectLive() {
  let n = 0, reading = false, asked = false; notice("note", ""); notice("unpinned", pinned ? "" : `This page is not pinned to an official cloud. It is reading ${target}.${dev ? " Development mode: money moves are on. Only use a vault you deployed yourself." : " Putting money in, taking it out and swapping are off."}`);
  const cycle = async (first) => {
    if (reading || busy || (document.hidden && !first)) return; reading = true;
    try { chain ??= await (await import("./chain.js")).open(target, NET, params.get("rpc")); if (!asked && !locked) { asked = true; await rejoin(); } await refresh(); notice("err", ""); if (n++ % 6 === 0) look(); }
    catch (e) { app.classList.toggle("lostSight", !S); notice("err", `${S ? "Couldn't refresh" : "Can't see this cloud yet. Trying again every few seconds"}: ${plainError(e)}`); } finally { reading = false; }
  }; cycle(true); setInterval(cycle, 5000);
}
const found = new Map(); if (live) { addEventListener("eip6963:announceProvider", (e) => { const { info, provider } = e.detail ?? {}; if (info?.uuid && provider) found.set(info.uuid, { name: String(info.name).slice(0, 40), id: String(info.rdns ?? info.name), icon: /^data:image\/(png|webp|svg\+xml|jpeg);/.test(info.icon ?? "") ? info.icon : null, provider }); }); dispatchEvent(new Event("eip6963:requestProvider")); }
export function connect() {
  const list = [...found.values()]; if (!list.length && window.ethereum) list.push({ name: "Browser wallet", id: "window", icon: null, provider: window.ethereum }); if (!list.length) return toast("No wallet found in this browser. Install one, or open this page inside your wallet app.", "bad"); if (list.length === 1) return join(list[0]);
  const box = $("#wallets"); box.querySelector("div").replaceChildren(...list.map((w) => h("button", { type: "button", className: "pick", onclick: () => { box.close(); join(w); } }, w.icon ? h("img", { src: w.icon, alt: "" }) : null, w.name))); box.showModal();
}
const watch = (p) => p.on?.("accountsChanged", (a) => { if (String(a?.[0] ?? "").toLowerCase() !== account.toLowerCase()) location.reload(); });
async function rejoin() { // you connected on the last page: carry on, quietly
  let id = null; try { id = sessionStorage.getItem("ballast.wallet"); } catch {} const p = [...found.values()].find((w) => w.id === id)?.provider ?? (id === "window" ? window.ethereum : null); if (!id || !p || account) return; try { const a = await chain.connect(p, true); if (a) { account = a; watch(p); } } catch {}
}
async function join({ provider: p, id }) {
  busy = true; tell(); toast("Waiting for your wallet", "wait"); try { account = await chain.connect(p); watch(p); try { sessionStorage.setItem("ballast.wallet", id); } catch {} await refresh(); look(); toast("Wallet connected", "ok"); } catch (e) { toast(plainError(e), "bad"); } finally { busy = false; tell(); }
}
async function sign(label, f, part = false) { // one wallet request, from asking to done
  if (busy && !part) return false; busy = true; tell(); toast(`${label}: confirm it in your wallet`, "wait"); let ok = false;
  try { await f((hash) => toast(`${label}: sent as ${hash.slice(0, 10)}, waiting for the network`, "wait")); ok = true; toast(`${label}: done`, "ok"); } catch (e) { toast(`${label}: ${plainError(e)}`, "bad"); }
  if (ok) { await refresh().catch(() => {}); look(); } if (!part) { busy = false; tell(); } return ok; // the money has moved, whatever happens to that read
}
const chainOf = async (steps) => { if (busy) return false; busy = true; tell(); try { for (const s of steps) if (!(await s())) return false; return true; } catch (e) { toast(plainError(e), "bad"); return false; } finally { busy = false; tell(); } };
const allow = (v) => async () => (await chain.allowance(account)) >= v || sign("Allow USDC", (s) => chain.act.approve(v, s), true);

// ------------------------------------------------------------------ actions, the same names in both worlds. Text amounts keep every digit.
export const act = {
  putIn: (text, n) => live ? chainOf([allow(raw(text, 6)), () => sign("Put in", (s) => chain.act.deposit(raw(text, 6), s), true)]) : did((p) => E.askIn(p, n), "Asked. You join the cloud at sunset."),
  takeOut: (n, all) => live ? sign("Take out", (s) => chain.act.withdraw(all ? S.me.rawShares : (S.me.rawShares * BigInt(Math.round(Math.min(1, n / S.me.shares) * 1e9))) / 1000000000n, s)) : did((p) => E.askOut(p, all ? p.me.shares : n), "Asked. You are paid at sunset."),
  takeBack: (r) => live ? sign("Take back", (s) => chain.act.cancel(r.kind === "in" ? "dep" : "wd", r.id, s)) : did((p) => E.takeBack(p, r.id), "Taken back."),
  swap: async (sell, text, n, least) => { if (!live) return did((p) => E.swap(p, sell, n, least), (x) => (sell ? `Swapped. You got ${x.out.toFixed(2)} USDC.` : `Swapped. You got ${x.out.toLocaleString("en-US", { maximumFractionDigits: 4 })} HYPE.`)); const v = raw(text, sell ? 18 : 6), min = raw(least.toFixed(sell ? 6 : 12), sell ? 6 : 18); return chainOf([...(sell ? [] : [allow(v)]), () => sign("Swap", (s) => chain.act.swap(marketNow.id, sell, v, min, s), true)]); },
  sunset: () => live ? sign("Serve everyone", (s) => chain.act.settle(s)) : did((p) => { p.day.at = E.RULES.day - 1.5; }, "The sun is going down."),
  payout: (to) => sign("Payout", (s) => chain.act.claim(to, s)),
  gust: (by) => { if (live || !P) return; before = { mid: feed.mid, hype: P.cloud.hype, short: P.cloud.short }; gust = by; fresh = true; did((p) => { p.log.unshift({ id: p.id++, day: p.day.n, at: p.day.at, kind: "gust", who: "me", by }); }, `A made-up gust: HYPE ${by > 0 ? "jumps" : "drops"} ${Math.abs(by * 100)}%, then drifts back.`); },
  crowd: () => { if (!live && P) did((p) => E.crowd(p), (x) => `A made-up seller brought ${x.toFixed(1)} HYPE.`); },
  reset: () => { if (live) return; P = E.fresh(feed.mid || P?.mid || 30, (Date.now() % 1e9) | 0); gust = 0; before = null; save(); S = picture(); tell(); toast("Fresh start. You have your practice money back.", "ok"); },
};
// What a swap would give, before pressing the button.
export async function estimate(sell, text, n) { if (!live) { const x = E.preview(P, sell, n); return { out: x.out, bad: x.bad }; } if (!marketNow) return { out: 0, bad: "This cloud isn't swapping HYPE right now." }; try { return { out: num(await chain.preview(marketNow.id, sell, raw(text, sell ? 18 : 6)), sell ? 6 : 18), bad: "" }; } catch (e) { return { out: 0, bad: e.message }; } }

// ------------------------------------------------------------------ the sky strip: the sun crosses it once a round
const crown = $(".crown"), rest = $("#dayText"); on((s) => {
  crown?.style.setProperty("--now", s.day.p.toFixed(4)); app.classList.remove("lostSight"); app.classList.add("ready");
  if (rest) rest.textContent = s.live ? (s.lastSettle ? `Last served ${ago(s.lastSettle)}` : "Nobody has been served yet") : `Day ${s.day.n}. Sunset in ${Math.floor(s.day.left / 60)}:${String(Math.floor(s.day.left % 60)).padStart(2, "0")}`;
  notice("note", s.live ? "" : s.price.src === "real" ? "Practice money, real HYPE price. Nothing here is worth anything." : s.price.src === "gust" ? "Practice money. The price is made up while the gust passes." : "Practice money and a made-up price, because Hyperliquid's price feed can't be reached.");
});
$("#modeName") && ($("#modeName").textContent = live ? NET.name : "Practice");
const mode = $("#mode"); $("#modeBtn")?.addEventListener("click", () => mode.showModal()); $("#restart")?.addEventListener("click", () => { act.reset(); mode.close(); }); if (live) { $("#restart")?.remove(); $("#modeQ")?.remove(); const p = $("#modeP"); if (p) p.textContent = `You are looking at a real vault on ${NET.name}${NET.id === 99801 ? ", where the money is pretend" : ""}. Everything here is read straight from the network, and your own wallet signs every move.`; } if (pinned) $("#other")?.closest("details")?.remove();
const leave = $("#leave"); if (leave) { if (!live && !pinned) leave.remove(); else leave.textContent = live ? "Switch to practice" : "Open the test cloud"; }
$("#other")?.addEventListener("submit", (e) => { e.preventDefault(); const v = $("#vaultIn").value.trim(); if (!isAddr(v)) { $("#loadMsg").textContent = "That isn't an address. It starts with 0x and has 42 characters."; return; } const u = new URL(location.href); u.searchParams.delete("practice"); u.searchParams.set("vault", v); location.href = u; }); leave?.addEventListener("click", () => { location.href = location.pathname + (live && pinned ? "?practice" : ""); });
live ? connectLive() : practise(); if (location.hash === "#debug") Object.assign(window, { desk: { get S() { return S; }, get P() { return P; }, act, E, set price(v) { feed = { mid: v, real: false }; } } });
