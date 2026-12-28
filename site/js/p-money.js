// Put in and take out. One ticket, two directions, always in dollars.
import { $, $$ } from "./common.js";
import { S, busy, account, on, live, locked, act, connect, isAddr } from "./desk.js";
import { usd, show, put, h, parse, plain, ink } from "./kit.js";
import { fill } from "./common.js";

const tabs = $$("[role=tab]"), amt = $("#amt"), slide = $("#slide"), btn = $("#act"), err = $("#amtErr"); let out = location.hash === "#out", all = false, touched = false;
const have = () => (S?.me ? (out ? S.me.worth : S.me.cash) : 0);
const PATH = { in: [["in", "You ask", "Your money is set aside, untouched."], ["home", "Sunset", "The cloud is weighed, and everyone gets the same price."], ["drop", "You own a slice", "It grows or shrinks with the cloud."]], out: [["umbrella", "You ask", "Your slice waits in line, still part of the cloud."], ["home", "Sunset", "The cloud is weighed, and everyone gets the same price."], ["drop", "It rains", "You get digital dollars. On a busy day the wait can be longer."]] };
const known = new Set([...$$(".sprite symbol")].map((s) => s.id.slice(2)));
function side(v, focus) {
  out = v; tabs.forEach((t) => { const mine = (t.id === "tabOut") === out; t.setAttribute("aria-selected", mine); t.tabIndex = mine ? 0 : -1; if (mine && focus) t.focus(); }); $("#pane").setAttribute("aria-labelledby", out ? "tabOut" : "tabIn");
  $("#path").replaceChildren(...PATH[out ? "out" : "in"].map(([k, b, t]) => h("li", {}, known.has(k) ? ink(k) : null, h("b", {}, b), h("span", {}, t)))); amt.value = ""; all = false; touched = false; slide.value = 0; fill(slide); try { history.replaceState(null, "", `${location.pathname}${location.search}${out ? "#out" : ""}`); } catch {} draw();
}
tabs.forEach((t) => { t.addEventListener("click", () => side(t.id === "tabOut")); t.addEventListener("keydown", (e) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) { e.preventDefault(); side(e.key === "End" || ((e.key === "ArrowLeft" || e.key === "ArrowRight") && !out), true); } }); });
addEventListener("hashchange", () => side(location.hash === "#out"));

const problem = (n) => { // the first thing in the way, in plain words
  const m = S.me, f = S.flags; if (locked) return "This page only reads this cloud. Moving money is off."; if (!m) return ""; if (!out && !f.deposits) return "Nobody can put money in right now. The team has paused it."; if (n === null) return amt.value.trim() ? "That isn't an amount. Use numbers only, like 250 or 99.50." : "";
  if (!(n > 0)) return "Type an amount above zero."; if (n > have() + 0.005) return out ? `You have $${usd(have())} in the cloud.` : `You have $${usd(have())} to put in.`; if (n < S.min && !(out && all)) return out ? `The smallest amount is $${show(S.min)}, unless you take out everything.` : `The smallest amount is $${show(S.min)}.`;
  if (!out && S.mineCap && n + m.worth + m.pendIn > S.mineCap + 0.005) return `One person can have up to $${show(S.mineCap)} in this cloud.`; if (!out && n > S.room + 0.005) return `The cloud has room for $${usd(S.room)} more.`; return "";
};
function draw() {
  if (!S) return; const m = S.me, n = parse(amt.value), bad = problem(n), h0 = have(); if (out && n !== null) all = n >= h0 - 0.005 && h0 > 0;
  put("amtL", out ? "How much to take out, in digital dollars" : "How much, in digital dollars (USDC)", true); put("have", !m ? "" : out ? `$${usd(h0)} is in the cloud` : `$${usd(h0)} is in your pocket`, true);
  err.textContent = touched || locked || /paused/.test(bad) ? bad : ""; amt.setAttribute("aria-invalid", !!err.textContent);
  put("est", n > 0 && !bad && m ? (out ? `You give back about ${show(n / S.pps, 2, 2)} shares${m.worth > 0 ? `, ${all ? "all" : `${Math.round((n / m.worth) * 100)}%`} of your slice` : ""}. The final amount is set at sunset.` : `That buys about ${show(n / S.buyPps, 2, 2)} shares, ${show((n / (S.nav + S.pendIn + n)) * 100, 1)}% of the cloud. The final number is set at sunset.`) : "", true);
  btn.textContent = live && !account ? "Connect a wallet" : busy ? "One moment" : out ? (all && n > 0 ? "Take it all out" : "Take it out") : "Put it in"; btn.disabled = busy || (live && !account ? false : locked); btn.setAttribute("aria-disabled", !!bad || !(n > 0));
  if (live && !account) btn.removeAttribute("aria-disabled"); slide.disabled = !m || !(h0 > 0);
}
amt.addEventListener("input", () => { touched = true; const n = parse(amt.value), H = have(); slide.value = H > 0 && n > 0 ? Math.min(100, (n / H) * 100) : 0; fill(slide); draw(); });
const setTo = (part) => { const v = Math.floor(have() * part * 100) / 100; amt.value = part >= 1 ? plain(have(), out ? 6 : 6) : v ? plain(v, 2) : ""; all = out && part >= 1; touched = true; };
slide.addEventListener("input", () => { setTo(+slide.value / 100); draw(); }); $("#max").addEventListener("click", () => { const cap = !out && S ? Math.min(have(), S.mineCap ? Math.max(0, S.mineCap - S.me.worth - S.me.pendIn) : Infinity, S.room) : have(); setTo(have() > 0 ? cap / have() : 0); if (!out && cap < have()) amt.value = plain(cap, 2); slide.value = have() ? (cap / have()) * 100 : 0; fill(slide); draw(); amt.focus(); });
$("#form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (busy || !S) return; if (live && !account) return connect(); touched = true; const n = parse(amt.value), bad = n === null && !amt.value.trim() ? "Type an amount first." : problem(n); draw(); if (bad) { err.textContent = bad; amt.focus(); return; }
  const ok = out ? await act.takeOut(all ? S.me.shares : n / S.pps, all) : await act.putIn(amt.value, n); if (ok) { amt.value = ""; touched = false; all = false; slide.value = 0; fill(slide); draw(); }
});
let list = "";
on((s) => {
  draw(); const m = s.me, box = $("#reqs"), key = JSON.stringify([m?.reqs.map((r) => [String(r.id), r.kind, r.can, r.usdc.toFixed(2)]), m?.owed, busy, !!m]); if (key === list) return; list = key;
  const rows = (m?.reqs ?? []).map((r) => h("li", {}, h("b", {}, `${r.kind === "in" ? "Going in" : "Coming out"}: ${r.kind === "in" ? "" : "about "}$${usd(r.usdc)}`), h("span", {}, r.can ? "Still waiting. You can take it back." : live && r.from ? `You can take it back after ${new Date(r.from).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.` : "Served at the next sunset."), r.can ? h("button", { type: "button", className: "plain", disabled: busy || locked, "aria-label": `Take back the request for $${usd(r.usdc)}`, onclick: () => act.takeBack(r) }, "Take back") : null));
  if (m?.owed > 0) rows.unshift(h("li", {}, h("b", {}, `Ready to collect: $${usd(m.owed)}`), h("span", {}, "A payment to your wallet was refused earlier, so it was kept for you."), h("button", { type: "button", className: "plain", disabled: busy || locked, onclick: () => { const to = account; if (isAddr(to)) act.payout(to); } }, "Collect it")));
  box.replaceChildren(...(rows.length ? rows : [h("li", { className: "none" }, h("span", {}, live && !m ? "Connect a wallet to see your requests." : "Nothing is waiting."))]));
});
side(out);
