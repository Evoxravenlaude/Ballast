// Swap HYPE and digital dollars with the cloud.
import { $, calm } from "./common.js";
import { S, busy, account, on, live, locked, act, entry, estimate, connect } from "./desk.js";
import { usd, coin, price, put, h, ink, parse, plain, show } from "./kit.js";

const pay = $("#pay"), get = $("#get"), btn = $("#act"), err = $("#amtErr"), turn = $("#turn"), SLIP = 0.005; let sell = false, touched = false, est = { out: 0, bad: "" }, turnNo = 0;
const have = () => (S?.me ? (sell ? Math.max(0, S.me.hype - (live ? 0.02 : 0)) : S.me.cash) : 0); // on a real network, leave a little HYPE for the fee
const cash = (n) => `$${usd(n)}`, amount = (n, hype) => (hype ? `${coin(n)} HYPE` : cash(n));
const problem = (n) => { if (locked) return "This page only reads this cloud. Swapping is off."; if (!S.flags.swaps) return "Swapping is stopped right now."; if (!S.q.on || !(S.q.bid > 0)) return "The cloud isn't offering a price right now. Try again in a moment."; if (S.q.old) return "The last price has run out. Wait for the next one."; if (n === null) return pay.value.trim() ? "That isn't an amount. Use numbers only, like 25 or 1.5." : ""; if (!(n > 0)) return "Type an amount above zero."; if (S.me && n > have() + 1e-9) return `You have ${amount(have(), sell)}.`; return est.bad; };
async function guess() { const me = ++turnNo, n = parse(pay.value); if (!S || !(n > 0) || !S.q.on) { est = { out: 0, bad: "" }; return draw(); } const x = await estimate(sell, pay.value, n); if (me === turnNo) { est = x; draw(); } }
function draw() {
  if (!S) return; const n = parse(pay.value), bad = problem(n), q = S.q, o = est.out, mid = S.price.mid, p = n > 0 && o > 0 ? (sell ? o / n : n / o) : sell ? q.bid : q.ask;
  put("payU", sell ? "HYPE" : "USDC", true); put("getU", sell ? "USDC" : "HYPE", true); put("have", S.me ? `You have ${amount(sell ? S.me.hype : S.me.cash, sell)}` : "", true); get.textContent = o > 0 ? (sell ? usd(o) : coin(o)) : "0";
  const blocked = locked || !S.flags.swaps || !q.on || q.old; err.textContent = touched || blocked ? bad : ""; pay.setAttribute("aria-invalid", !!err.textContent && !blocked);
  put("bPrice", p > 0 ? `$${price(p)} for 1 HYPE` : "-", true); const cost = mid > 0 && p > 0 ? Math.abs(p / mid - 1) * 100 : 0, lost = n > 0 && o > 0 && mid > 0 ? (sell ? n * mid - o : n - o * mid) : 0; put("bCost", mid > 0 && p > 0 ? `${cost.toFixed(2)}%${n > 0 && o > 0 ? `, ${lost < 0.005 ? "under $0.01" : cash(lost)}` : ""}` : "-", true); put("bLeast", o > 0 ? amount(o * (1 - SLIP), !sell) : "-", true);
  btn.textContent = live && !account ? "Connect a wallet" : busy ? "One moment" : sell ? "Swap for dollars" : "Swap for HYPE"; btn.disabled = busy || (live && !account ? false : locked); live && !account ? btn.removeAttribute("aria-disabled") : btn.setAttribute("aria-disabled", !!bad || !(n > 0));
}
pay.addEventListener("input", () => { touched = true; guess(); });
turn.addEventListener("click", () => { const o = est.out, n = parse(pay.value); sell = !sell; turn.classList.toggle("over", sell); pay.value = n > 0 && o > 0 ? plain(o, sell ? 4 : 2) : ""; touched = false; est = { out: 0, bad: "" }; draw(); guess(); });
$("#max").addEventListener("click", () => { if (!S?.me) return; pay.value = plain(have(), sell ? 6 : 2); touched = true; guess(); pay.focus(); });
$("#form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (busy || !S) return; if (live && !account) return connect(); touched = true; const n = parse(pay.value); await guess(); const bad = n === null && !pay.value.trim() ? "Type an amount first." : problem(n); if (bad || !(est.out > 0)) { err.textContent = bad || "The price just moved. Try again."; pay.focus(); return; }
  if (await act.swap(sell, pay.value, n, est.out * (1 - SLIP))) { turnNo++; fly(!sell); pay.value = ""; touched = false; est = { out: 0, bad: "" }; draw(); }
});
const fly = (back) => { const f = $("#flyer"); if (calm()) return; f.classList.remove("go"); f.classList.toggle("back", back); void f.offsetWidth; f.classList.add("go"); };
let top = null, first = true;
on((s) => {
  const q = s.q, ok = q.on && q.bid > 0; put("offerSub", !ok ? "No prices up right now." : live ? "Fresh prices go up every couple of seconds." : `Prices follow the market and change every second.`, true);
  put("qAsk", ok ? `$${price(q.ask)}` : "None", true); put("qBid", ok ? `$${price(q.bid)}` : "None", true); put("qMid", s.price.mid ? `$${price(s.price.mid)}` : "Not known", true); const gap = (x) => (s.price.mid ? `${((Math.abs(x / s.price.mid - 1)) * 100).toFixed(2)}% ${x > s.price.mid ? "over" : "under"} the going price. ` : "");
  put("qAskN", ok ? `${gap(q.ask)}Up to ${show(q.askSize, 1)} HYPE to sell.` : "", true); put("qBidN", ok ? `${gap(q.bid)}Wants up to ${show(q.bidSize, 1)} HYPE.` : "", true); put("qMidN", s.price.src === "real" ? "Live from Hyperliquid." : s.price.src === "chain" ? "As the cloud sees it on Hyperliquid." : "Made up, for practice.", true);
  const list = (s.log ?? []).filter((e) => e.kind === "sold" || e.kind === "bought").slice(0, 6); if (s.log && list[0]?.id !== top) { $("#swaps").replaceChildren(...(list.length ? list.map((e, i) => { const [k, t, n] = entry(e); return h("li", { className: i === 0 && !first ? "new" : "" }, ink(k), h("b", {}, t), h("span", { className: "n" }, n), h("span", { className: "when" }, e.when)); }) : [h("li", { className: "none" }, "Nobody yet.")])); if (!first && list[0] && !list[0].mine) fly(list[0].kind === "bought"); top = list[0]?.id; first = false; }
  if (parse(pay.value) > 0) guess(); else draw();
});
