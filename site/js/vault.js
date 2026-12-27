// The vault app. Shows labelled demo data until it is pointed at a vault.
import { $, $$, calm } from "./common.js";
import { PINNED_VAULT, PINNED_NETWORK, NETWORKS } from "./config.js";

// ------------------------------------------------------------------ numbers and small builders
const ONE = 10n ** 18n, num = (v, dec) => Number(v) / 10 ** dec;
const show = (n, max = 2, min = 0) => (n !== 0 && Math.abs(n) < 10 ** -max ? n.toPrecision(3) : n.toLocaleString("en-US", { maximumFractionDigits: max, minimumFractionDigits: Math.min(min, max) }));
const usd = (v) => show(num(v, 6), 2, 2), px = (x18, m) => num(x18, 18) * 10 ** (m.baseDec - m.quoteDec), price = (p) => (p ? p.toLocaleString("en-US", { maximumSignificantDigits: 6 }) : "None");
// "1,000" is a thousand; "100,50" is a hundred and a half, as much of the world writes it.
const parse = (t, dec) => { t = t.trim().replace(/\s/g, ""); if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t)) t = t.replaceAll(",", ""); else if (/^\d*,\d+$/.test(t)) t = t.replace(",", "."); if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null; const [a, b = ""] = t.split("."); if (b.length > dec) return null; return BigInt(a || 0) * 10n ** BigInt(dec) + BigInt(b.padEnd(dec, "0") || 0); };
const plain = (v, dec) => { const s = v.toString().padStart(dec + 1, "0"), b = s.slice(-dec).replace(/0+$/, ""); return s.slice(0, -dec) + (b ? `.${b}` : ""); };
const h = (tag, props, ...kids) => { const e = document.createElement(tag); for (const k in props) k === "style" ? e.style.cssText = props[k] : k in e ? e[k] = props[k] : e.setAttribute(k, props[k]); e.append(...kids.filter((k) => k !== null)); return e; };
const put = (id, text) => { const e = $(`#${id}`); if (e.textContent === text) return; e.textContent = text; if (!calm()) { e.classList.remove("fresh"); void e.offsetWidth; e.classList.add("fresh"); } };
const ago = (t) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(t).toLocaleDateString(); };
const plainError = (e) => { const m = String(e?.shortMessage ?? e?.message ?? e); return /user rejected|denied/i.test(m) ? "You closed the request in your wallet. Nothing was sent." : /insufficient funds|total cost \(gas/i.test(m) ? "You need a little HYPE in this wallet for the network fee." : m.slice(0, 220); };

// ------------------------------------------------------------------ which vault
const params = new URLSearchParams(PINNED_VAULT ? "" : location.search), netKey = PINNED_VAULT ? PINNED_NETWORK : params.get("network") === "mainnet" ? "mainnet" : "testnet", NET = NETWORKS[netKey];
const local = ["localhost", "127.0.0.1"].includes(location.hostname); // deposits on an unpinned vault: only on the developer's own computer
const isAddr = (v) => /^0x[0-9a-fA-F]{40}$/.test(v ?? "");
const target = PINNED_VAULT || params.get("vault"), live = isAddr(target) && !params.has("demo"), dev = local && params.get("dev") === "1", locked = live && !PINNED_VAULT && !dev;
let chain = null, account = null, state = null, me = null, tab = "dep", busy = false, demo = null, claimTo = null;
$("#net").textContent = live ? NET.name : "Demo, not connected to any network";

// ------------------------------------------------------------------ the page
const room = (d) => (d.tvlCap > d.lastNav + d.pendDep ? d.tvlCap - d.lastNav - d.pendDep : 0n);
function render(d) {
  state = d; const seen = d.hedges.filter((x) => x.target !== null), main = seen[0], sum = (f) => seen.reduce((a, x) => a + f(x), 0), need = sum((x) => Math.abs(x.target)), gap = sum((x) => Math.abs(x.target - x.current)), off = need ? (gap / need) * 100 : gap ? 100 : 0, of = seen.length === 1 ? `its ${main.name}` : "what it holds";
  put("state", d.swapsPaused ? "Grounded. Trading is paused." : d.transitOpen ? "Money is crossing. Settlement waits." : seen.length < d.hedges.length ? "The hedge can't be read right now." : !d.hedges.length ? "No hedge is set up. What it holds has no short." : !need && !gap ? (d.loose.length ? "Holding only tokens that can't be hedged." : "Calm. Nothing on board to hedge.") : seen.some((x) => x.current && x.target && Math.sign(x.current) !== Math.sign(x.target)) ? "Leaning. Its position is the wrong way round." : off <= 5 && seen.some((x) => x.ratio !== 1) ? (seen.length === 1 ? `On plan. The short is meant to cover ${show(main.ratio * 100, 0)}% of ${of}.` : "On plan. The shorts are meant to cover only part of what it holds.") : off < 0.05 ? `Level. The short matches ${of}.` : off <= 5 ? `Level. The short is within ${show(off, 1)}% of ${of}.` : `Leaning. The short is ${show(off, off < 10 ? 1 : 0)}% off ${of}.`);
  $("#stateSub").textContent = (main && need ? `It holds ${show(Math.abs(main.target) / main.ratio)} ${main.name} and its ${main.current > 0 ? "position is the wrong way round, long" : "short is"} ${show(Math.abs(main.current))}.` : "") + (d.loose.length ? ` It also holds ${d.loose.join(", ")}, with no hedge.` : "");
  $("#status").replaceChildren(...[[d.swapsPaused ? "Trading paused" : "Trading on", !d.swapsPaused], [d.depositsPaused ? "Deposits paused" : "Deposits open", !d.depositsPaused], d.settlePaused ? ["Settlement paused", false] : null, d.quotingPaused ? ["No prices posted", false] : null, [d.transitOpen ? "Money in transit" : "No money in transit", !d.transitOpen]].filter(Boolean).map(([t, ok]) => h("li", { className: ok ? "good" : "warn" }, t)));
  // While money is crossing, or a price is out of date, today's value would leave some of it out. Show the last settled one.
  const missing = d.transitOpen ? "Some money is crossing, so today's value can't be counted yet." : d.stale ? "A price it needs is out of date, so today's value can't be counted yet." : "", nav = missing ? d.lastNav : d.nav, last = num(d.lastPps, 6);
  put("nav", `${usd(nav)} USDC`); $("#navSub").textContent = missing ? `At the last settlement. ${missing}` : `${d.claims ? "Not counting a few payments still to be collected. " : ""}${d.lastSettle ? `Last settled ${ago(d.lastSettle)}` : "Not settled yet"}`;
  const pps = missing ? last : d.supply > 0n ? (Number(d.nav) * 1e12) / Number(d.supply) : 1; put("pps", `${show(pps, 4, 4)} USDC`); $("#ppsSub").textContent = `${show(last, 4, 4)} at the last settlement`;
  const caps = [d.tvlCap > 0n ? `The vault stops at ${show(num(d.tvlCap, 6), 0)}` : "", d.userCap > 0n ? `${d.tvlCap > 0n ? "each" : "Each"} wallet at ${show(num(d.userCap, 6), 0)}` : ""].filter(Boolean); put("cap", d.tvlCap > 0n ? `${usd(room(d))} USDC` : "No limit"); $("#capSub").textContent = caps.join(", ");
  const into = d.pendDep > 0n, out = d.pendWd > 0n, shares = `${show(num(d.pendWd, 18))} shares`; put("queue", into ? `${usd(d.pendDep)} USDC` : out ? shares : "Nobody"); $("#queueSub").textContent = into ? `to go in${out ? `, and ${shares} to come out` : ""}` : out ? "to come out" : "The next settlement has nothing to do";

  $("#hedges").replaceChildren(...(d.hedges.length ? d.hedges.map((x) => {
    if (x.target === null) return h("p", {}, `${x.name}: the position can't be read right now.`); const want = Math.abs(x.target), a = want / x.ratio, b = Math.abs(x.current), top = Math.max(a, b, 1e-9), gap = Math.abs(x.target - x.current), wrong = x.current && x.target && Math.sign(x.current) !== Math.sign(x.target);
    const beam = (t, v, c) => h("div", { className: "beam" }, h("span", {}, t), h("div", { className: "track" }, h("i", { style: `--w:${(v / top) * 100}%;--c:${c}` })), h("b", {}, show(v)));
    return h("div", { className: "pair" }, h("h3", {}, h("span", {}, x.name), h("span", {}, gap < 0.005 ? "No gap" : wrong ? `${show(gap)} off, and the wrong way round` : want > b ? `${show(gap)} with no short yet` : `${show(gap)} too much short`)), beam(x.target > 0 ? "Owed" : `${x.name} held`, a, "#137a63"), x.ratio !== 1 ? beam("Short it wants", want, "#8fc3f0") : null, beam(x.current > 0 ? "Long position" : "Short", b, "#2c7fd0"));
  }) : [h("p", {}, "No hedges are set up.")]));

  const names = ["On Elysium, in the vault", "On Hyperliquid, backing the short", "On Hyperliquid, as cash"], tint = ["#8fc3f0", "#2c7fd0", "#1b2150"], pos = d.places.map((v) => (v > 0n ? v : 0n)), all = pos.reduce((a, b) => a + b, 0n), part = (v) => (all > 0n ? Number((v * 10000n) / all) / 100 : 0);
  $("#split").replaceChildren(...pos.map((v, i) => (v > 0n ? h("i", { style: `flex:${Math.max(part(v), 1)};background:${tint[i]}` }) : null)).filter(Boolean));
  $("#breakdown").replaceChildren(...names.map((n, i) => h("div", {}, h("dt", {}, h("i", { style: `background:${tint[i]}` }), n), h("dd", {}, `${usd(d.places[i])} USDC`), h("dd", {}, `${show(part(pos[i]), 1, 1)}%`))));

  $("#quotes").replaceChildren(...(d.markets.length ? d.markets.map((m) => {
    const age = m.posted ? Math.max(0, Date.now() - m.posted) : null, on = m.bidSize > 0n || m.askSize > 0n, old = age !== null && age > m.maxAge, cell = (t, v, s) => h("div", {}, h("dt", {}, t), h("dd", {}, v), h("dd", { className: "note" }, s));
    return h("div", {}, h("h3", {}, `${m.base} / ${m.quote}`, h("span", {}, !on ? "No price right now" : old ? `Expired, ${ago(m.posted)}` : `Posted ${(age / 1000).toFixed(1)} s ago`)), h("dl", { className: "rungs" }, cell("Buys at", price(px(m.bid, m)), `up to ${show(num(m.bidSize, m.baseDec))} ${m.base}`), cell("Hyperliquid", m.ref ? price(px(m.ref, m)) : "Not listed", m.ref ? "live price" : "priced by the keeper"), cell("Sells at", price(px(m.ask, m)), `up to ${show(num(m.askSize, m.baseDec))} ${m.base}`)));
  }) : [h("p", {}, "No markets are listed.")]));
  $(".app").classList.remove("loading"); form();
}

let shown = "";
function renderMine() {
  const m = demo ?? me; if (!m || !state) return; put("myShares", show(num(m.shares, 18), 4)); put("myValue", `${usd((m.shares * state.lastPps) / ONE)} USDC`);
  const key = JSON.stringify([m.reqs, m.owed, m.reqs.map((r) => Date.now() >= r.from)], (k, v) => (typeof v === "bigint" ? String(v) : v)); if (key === shown) return; shown = key; // unchanged: leave the list alone, someone may be typing in it
  const rows = m.reqs.map((r) => { const can = Date.now() >= r.from; return h("li", {}, h("span", {}, r.kind === "dep" ? "Deposit waiting" : "Withdrawal waiting"), h("b", {}, r.kind === "dep" ? `${usd(r.amount)} USDC` : `${show(num(r.amount, 18), 4)} shares`), can ? h("button", { className: "plain", type: "button", onclick: () => run("Cancel", (s) => chain.act.cancel(r.kind, r.id, s)) }, "Take it back") : h("small", {}, `You can take it back from ${new Date(r.from).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`)); });
  if (m.owed > 0n) rows.push(h("li", {}, h("span", {}, "A payout that couldn't be sent"), h("b", {}, `${usd(m.owed)} USDC`), (() => { const to = h("input", { value: claimTo ?? account ?? "", spellcheck: false, autocomplete: "off", "aria-label": "Send it to", oninput: () => { claimTo = to.value.trim(); } }); return h("div", { className: "amount small" }, to, h("button", { className: "plain", type: "button", onclick: () => (isAddr(to.value.trim()) ? run("Payout", (s) => chain.act.claim(to.value.trim(), s)) : say("That isn't an address. It starts with 0x and has 42 characters.", "bad")) }, "Send it")); })())); $("#myReqs").replaceChildren(...rows);
}

function lately(x) {
  const word = { Fill: (a) => (a.sellBase ? "Someone sold to the vault" : "Someone bought from the vault"), DepositRequested: (a) => `Deposit asked for: ${usd(a.assets)} USDC`, WithdrawRequested: (a) => `Withdrawal asked for: ${show(num(a.shares, 18))} shares`, Settled: (a) => `Settled at ${show(num(a.ppsX18, 6), 4, 4)} USDC a share`, HedgeOrder: (a) => `Hedge order: ${a.isBuy ? "buy" : "sell"} ${show(num(a.sz1e8, 8))}` };
  $("#events").replaceChildren(...(x?.last.length ? x.last.map((e) => h("li", {}, h("span", {}, word[e.name](e.args)), h("time", {}, e.at ? ago(e.at) : ""))) : [h("li", {}, x ? "Nothing has happened recently." : "This network's node doesn't share recent activity.")])); history(x?.past ?? []);
}
let points = []; function history(past) { points = past.map((e) => ({ v: num(e.args.ppsX18, 6), at: e.at })); $("#histBox").hidden = points.length < 2; $("#histTab").replaceChildren(h("caption", {}, "Share price in USDC at each settlement"), ...points.map((p) => h("tr", {}, h("td", {}, p.at ? new Date(p.at).toLocaleString() : ""), h("td", {}, show(p.v, 4, 4))))); draw(); }
function draw(hover = null) {
  const box = $("#hist"), W = box.clientWidth; if (points.length < 2 || !W) return; const H = 220, NS = "http://www.w3.org/2000/svg", vs = points.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs), pad = Math.max((hi - lo) * 0.25, 0.0005), a = lo - pad, b = hi + pad, R = 74, X = (i) => 4 + ((W - R - 4) * i) / (points.length - 1), Y = (v) => 14 + (H - 44) * (1 - (v - a) / (b - a));
  const mk = (n, at, t) => { const e = document.createElementNS(NS, n); for (const k in at) e.setAttribute(k, at[k]); if (t) e.textContent = t; return e; }, svg = mk("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Share price over ${points.length} settlements, from ${show(vs[0], 4, 4)} to ${show(vs.at(-1), 4, 4)} USDC` });
  for (const v of [lo, hi]) svg.append(mk("path", { d: `M4 ${Y(v)}H${W - R}`, stroke: "#dbe7f4", "stroke-width": 2 }), mk("text", { x: W - R + 10, y: Y(v) + 5, fill: "#434c86" }, show(v, 4, 4)));
  svg.append(mk("path", { d: points.map((p, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(""), fill: "none", stroke: "#2c7fd0", "stroke-width": 4, "stroke-linejoin": "round", "stroke-linecap": "round" })); const i = hover ?? points.length - 1, p = points[i];
  svg.append(mk("circle", { cx: X(i), cy: Y(p.v), r: 7, fill: "#ff7a5c", stroke: "#fff", "stroke-width": 3 }), mk("text", { x: Math.min(Math.max(X(i), 4), W - R), y: H - 6, fill: "#1b2150", "text-anchor": i > points.length / 2 ? "end" : "start" }, `${show(p.v, 4, 4)} USDC${p.at ? `, ${ago(p.at)}` : ""}`)); box.replaceChildren(svg);
}
$("#hist").addEventListener("pointermove", (e) => { const W = $("#hist").clientWidth - 78; draw(Math.min(points.length - 1, Math.max(0, Math.round(((e.offsetX - 4) / W) * (points.length - 1))))); }); $("#hist").addEventListener("pointerleave", () => draw()); new ResizeObserver(() => draw()).observe($("#hist"));

// ------------------------------------------------------------------ the form
const amt = $("#amt"), act = $("#act"), dec = () => (tab === "dep" ? 6 : 18);
const say = (t, c = "") => { const m = $("#txMsg"); m.className = `msg ${c}`; m.textContent = t; }, wrong = (t) => { $("#amtErr").textContent = t; const b = amt.parentElement; b.classList.remove("bad"); if (t) { void b.offsetWidth; b.classList.add("bad"); amt.setAttribute("aria-invalid", "true"); } else amt.removeAttribute("aria-invalid"); };
const STEPS = { dep: ["Allow USDC", "Ask", "Settled"], wd: ["Ask", "Wait", "Paid"] }; let step = -1;
const steps = (n = step) => { step = n; $("#steps").replaceChildren(...STEPS[tab].map((t, i) => h("li", i === n ? { className: "now", "aria-current": "step" } : { className: i < n ? "done" : "" }, t))); };
function form() {
  if (!state) return; const v = parse(amt.value, dec()), dep = tab === "dep"; $("#amtL").textContent = dep ? "USDC to deposit" : "Shares to withdraw"; $("#max").hidden = !(demo || me);
  $("#est").textContent = v ? (dep ? `${usd(v)} USDC is about ${show(num((v * ONE) / ((!state.transitOpen && state.buyPps) || state.lastPps || 1n), 18), 2)} shares today. You get the price of the next settlement.` : `${show(num(v, 18), 4)} shares are worth about ${usd((v * state.lastPps) / ONE)} USDC at the last price. You get the price of the next settlement.`) : "";
  act.disabled = locked; act.setAttribute("aria-disabled", busy || locked); $("#tabDep").disabled = $("#tabWd").disabled = busy; act.textContent = locked ? `${dep ? "Deposits" : "Withdrawals"} are off` : demo ? `Practise a ${dep ? "deposit" : "withdrawal"}` : !account ? "Connect a wallet" : dep ? "Deposit" : "Withdraw";
}
const pickTab = (t, focus) => { if (busy) return; tab = t; for (const [id, k] of [["tabDep", "dep"], ["tabWd", "wd"]]) { const b = $(`#${id}`); b.setAttribute("aria-selected", k === t); b.tabIndex = k === t ? 0 : -1; if (k === t && focus) b.focus(); } $("#pane").setAttribute("aria-labelledby", t === "dep" ? "tabDep" : "tabWd"); amt.value = ""; wrong(""); say(""); steps(-1); form(); };
$("#tabDep").addEventListener("click", () => pickTab("dep")); $("#tabWd").addEventListener("click", () => pickTab("wd")); $(".tabs").addEventListener("keydown", (e) => { if (["ArrowLeft", "ArrowRight"].includes(e.key)) pickTab(tab === "dep" ? "wd" : "dep", true); });
amt.addEventListener("input", () => { wrong(""); form(); }); $("#max").addEventListener("click", () => { const m = demo ?? me, v = tab === "dep" ? m.cash : m.shares; amt.value = v ? plain(v, dec()) : "0"; wrong(""); form(); });
function check() {
  const v = parse(amt.value, dec()), dep = tab === "dep", m = demo ?? me; if (!m) { say("Your balance hasn't loaded yet. Try again in a few seconds.", "bad"); return null; } if (v === null || v <= 0n) { wrong(dep ? "Type an amount of USDC, for example 100." : "Type a number of shares, for example 50."); amt.focus(); return null; }
  const value = (v * state.lastPps) / ONE, mineNow = (m.pendDep ?? 0n) + (m.shares * state.lastPps) / ONE;
  const bad = dep
    ? state.depositsPaused ? "Deposits are paused right now." : v < state.minRequest ? `The smallest deposit is ${show(num(state.minRequest, 6))} USDC.` : v > m.cash ? `You have ${usd(m.cash)} USDC.` : state.userCap > 0n && v + mineNow > state.userCap ? `One wallet can hold up to ${show(num(state.userCap, 6))} USDC, and you have ${usd(mineNow)} in already.` : state.tvlCap > 0n && v > room(state) ? `The vault has room for ${usd(room(state))} USDC.` : ""
    : v > m.shares ? `You have ${show(num(m.shares, 18), 4)} shares.` : value < state.minRequest && m.shares * state.lastPps / ONE < 1000000n ? "Your shares are worth less than 1 USDC, which is too little to withdraw." : value < state.minRequest && v !== m.shares ? `The smallest withdrawal is worth ${show(num(state.minRequest, 6))} USDC, unless you take out everything.` : "";
  if (bad) { wrong(bad); amt.focus(); return null; } return v;
}
$("#form").addEventListener("submit", async (e) => { e.preventDefault(); if (busy || locked || !state) return; if (demo) return rehearse(); if (!account) return pickWallet();
  const v = check(); if (!v) return; busy = true; form(); // set before the first wait, so a double click can't ask twice
  try {
    if (tab === "dep") { if ((await chain.allowance(account)) < v) { steps(0); if (!(await run("Allow USDC", (s) => chain.act.approve(v, s), true))) return; } steps(1); if (await run("Deposit", (s) => chain.act.deposit(v, s), true)) { steps(2); amt.value = ""; } }
    else { steps(0); if (await run("Withdrawal", (s) => chain.act.withdraw(v, s), true)) { steps(1); amt.value = ""; } }
  } catch (e) { say(plainError(e), "bad"); } finally { busy = false; form(); }
});
async function run(label, f, part = false) {
  if (busy && !part) return false; busy = true; form(); say(`${label}: confirm in your wallet`, "wait"); let ok = false;
  try { await f((hash) => say(`${label}: sent as ${hash.slice(0, 10)}, waiting for the network`, "wait")); ok = true; say(`${label}: done`, "ok"); } catch (e) { say(`${label}: ${plainError(e)}`, "bad"); }
  if (ok) await refresh().catch(() => {}); // the money has moved, whatever happens to this read
  if (!part) { busy = false; form(); } return ok;
}
// Demo mode: the buttons work so the flow can be tried. Nothing is signed or sent.
async function rehearse() {
  const v = check(); if (!v) return; const dep = tab === "dep", rest = (ms) => new Promise((r) => setTimeout(r, calm() ? 300 : ms)); busy = true; form(); steps(0); say("Practice: here your wallet would ask you to confirm", "wait"); await rest(1200); steps(1); if (dep) { await rest(900); demo.cash -= v; } else demo.shares -= v;
  const req = { kind: tab, id: 0n, amount: v, from: Date.now() + 864e5 }; demo.reqs.push(req); amt.value = ""; renderMine(); steps(2); say("Practice: waiting for the next settlement", "wait"); await rest(2600);
  demo.reqs = demo.reqs.filter((r) => r !== req); if (dep) demo.shares += (v * ONE) / state.lastPps; else demo.cash += (v * state.lastPps) / ONE; renderMine(); steps(3); busy = false; form(); say("Practice finished. Nothing was sent.", "ok");
}

// ------------------------------------------------------------------ wallets
const found = new Map(); addEventListener("eip6963:announceProvider", (e) => { const { info, provider } = e.detail ?? {}; if (info?.uuid && provider) found.set(info.uuid, { name: String(info.name).slice(0, 40), icon: /^data:image\/(png|webp|svg\+xml|jpeg);/.test(info.icon ?? "") ? info.icon : null, provider }); }); dispatchEvent(new Event("eip6963:requestProvider"));
function pickWallet() {
  const list = [...found.values()]; if (!list.length && window.ethereum) list.push({ name: "Browser wallet", icon: null, provider: window.ethereum }); if (!list.length) return say("No wallet found in this browser. Install one, or open this page inside your wallet app.", "bad"); if (list.length === 1) return join(list[0].provider);
  const box = $("#wallets"); box.hidden = false; box.replaceChildren(...list.map((w) => h("button", { type: "button", onclick: () => { box.hidden = true; join(w.provider); } }, w.icon ? h("img", { src: w.icon, alt: "" }) : null, w.name))); box.firstChild.focus();
}
async function join(p) {
  busy = true; form(); say("Waiting for your wallet", "wait"); try { account = await chain.connect(p); $("#who").textContent = `${account.slice(0, 6)}...${account.slice(-4)}`; say(""); p.on?.("accountsChanged", (a) => { if (String(a?.[0] ?? "").toLowerCase() !== account.toLowerCase()) location.reload(); }); p.on?.("chainChanged", () => { if (!busy) say(""); }); await refresh(); } catch (e) { say(plainError(e), "bad"); } finally { busy = false; form(); }
}

// ------------------------------------------------------------------ start
const notice = (id, t) => { const e = $(`#${id}`); e.hidden = !t; if (t) e.textContent = t; };
async function refresh() { const d = await chain.read(); if (account) me = await chain.mine(account); render(d); renderMine(); }
try { localStorage.removeItem("ballast.vault"); } catch {} // older versions remembered the last address
$("#other").addEventListener("submit", (e) => { e.preventDefault(); const v = $("#vaultIn").value.trim(); if (!isAddr(v)) { $("#loadMsg").textContent = "That isn't an address. It starts with 0x and has 42 characters."; return; } const u = new URL(location.href); u.searchParams.delete("demo"); u.searchParams.set("vault", v); location.href = u; });
$("#back").addEventListener("click", () => { location.href = location.pathname; });
$$(".bar [data-go]").forEach((b) => b.addEventListener("click", () => { pickTab(b.dataset.go); $("#ticket").scrollIntoView({ behavior: calm() ? "auto" : "smooth" }); setTimeout(() => amt.focus({ preventScroll: true }), calm() ? 0 : 500); })); 
const near = new Set(), tuck = new IntersectionObserver((es) => { for (const e of es) near[e.isIntersecting ? "add" : "delete"](e.target); $(".bar").classList.toggle("off", near.size > 0); }, { threshold: 0.02 }); tuck.observe($("#ticket")); tuck.observe($("footer .under")); // the bar steps aside for the form and the footer
if (PINNED_VAULT) $("#setup").hidden = true; $("#back").hidden = !live || !!PINNED_VAULT; steps(-1);

if (live) {
  put("state", "Reading the sky"); $("#stateSub").textContent = ""; $("#status").replaceChildren(); $("#max").hidden = true; notice("demo", ""); $("#histT").textContent = "Share price at each settlement"; $(".app").classList.add("loading"); $("#vaultIn").value = target; $("#who").textContent = `vault ${target.slice(0, 6)}...${target.slice(-4)}`;
  // A link can name any contract, so this has its own notice that no error can replace, and money moves stay off.
  if (!PINNED_VAULT) notice("unpinned", `This page is not pinned to an official vault. It is reading ${target}.${dev ? " Development mode: deposits are on. Only use a vault you deployed yourself." : " Deposits and withdrawals are off."}`);
  let n = 0, reading = false; const cycle = async (first) => {
    if (reading || busy || (document.hidden && !first)) return; reading = true;
    try {
      chain ??= await (await import("./chain.js")).open(target, NET, params.get("rpc")); await refresh(); notice("err", "");
      if (n++ % 6 === 0) chain.lately().then(lately).catch(() => lately(null));
    } catch (e) { const never = !state; if (never) { $(".app").classList.remove("loading"); put("state", "Can't see this vault"); act.disabled = true; } notice("err", `${never ? "Couldn't read the vault. Trying again every few seconds" : "Couldn't refresh"}: ${plainError(e)}`); } finally { reading = false; }
  };
  await cycle(true); setInterval(cycle, 5000);
} else {
  const u6 = (x) => BigInt(Math.round(x * 1e6)), u18 = (x) => u6(x) * 10n ** 12n, now = Date.now(), H = 36e5; demo = { shares: u18(400), cash: u6(1000), owed: 0n, reqs: [] };
  render({ nav: u6(18416.84), lastNav: u6(18416.84), supply: u18(18415), lastPps: u6(1.0001), loose: [], stale: false, claims: false, lastSettle: now - 0.7 * H, tvlCap: u6(25000), userCap: u6(2500), minRequest: u6(10), pendDep: u6(1200), pendWd: u18(300), swapsPaused: false, depositsPaused: false, settlePaused: false, transitOpen: false, quotingPaused: false, places: [u6(12880.1), u6(5210.45), u6(326.29)],
    markets: [{ base: "HYPE", quote: "USDC", baseDec: 18, quoteDec: 6, maxAge: 2000, ref: u6(30.012), bid: u6(29.988), ask: u6(30.036), bidSize: u18(48), askSize: u18(51.2), posted: now - 600 }], hedges: [{ name: "HYPE", target: -51.2, current: -51, ratio: 1 }] }); renderMine();
  const past = [1, 1.0004, 0.9998, 1.0002, 0.9987, 0.9991, 0.9996, 1.0003, 0.9999, 1.0005, 0.9994, 0.9998, 1.0002, 1.0001].map((v, i) => ({ name: "Settled", at: now - (13.7 - i) * H, args: { ppsX18: u6(v) } }));
  lately({ past, last: [{ name: "Fill", at: now - 4e4, args: { sellBase: true } }, { name: "HedgeOrder", at: now - 9e4, args: { isBuy: false, sz1e8: 120000000n } }, { name: "Fill", at: now - 3e5, args: { sellBase: false } }, { name: "DepositRequested", at: now - 0.5 * H, args: { assets: u6(700) } }, { name: "WithdrawRequested", at: now - 0.6 * H, args: { shares: u18(300) } }, past.at(-1)] });
}
