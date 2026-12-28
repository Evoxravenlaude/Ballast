// The diary: everything that happened, newest first, and a copy to keep.
import { $, $$ } from "./common.js";
import { S, on, entry, live, toast } from "./desk.js";
import { h, ink } from "./kit.js";
const log = $("#log"), more = $("#moreLog"); let f = "all", n = 25, last = "";
const pick = () => (S?.log ?? []).filter((e) => f === "all" || (f === "mine" ? e.mine : ["sunset", "brake", "crossing"].includes(e.kind)));
function draw() {
  if (!S) return; const list = pick(), key = `${f}|${n}|${list.length}|${list[0]?.id}`; if (key === last) return; const grew = last.startsWith(`${f}|${n}|`); last = key;
  const none = S.log === null ? "Reading the network." : f === "mine" ? "You haven't done anything yet. Put money in or make a swap and it shows up here." : f === "sunset" ? "No sunsets yet." : "Nothing has happened yet.";
  log.replaceChildren(...(list.length ? list.slice(0, n).map((e, i) => { const [k, t, v] = entry(e); return h("li", { className: grew && i === 0 ? "new" : "" }, ink(k), h("b", {}, t), h("span", { className: "n" }, v), h("span", { className: "when" }, e.when)); }) : [h("li", { className: "none" }, none)])); more.hidden = list.length <= n;
}
$$("[data-f]").forEach((b) => b.addEventListener("click", () => { f = b.dataset.f; n = 25; $$("[data-f]").forEach((x) => x.setAttribute("aria-pressed", x === b)); draw(); })); more.addEventListener("click", () => { n += 25; draw(); });
$("#save").addEventListener("click", () => {
  const list = pick(); if (!list.length) return toast("There is nothing to save yet.", "bad"); const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  const rows = [["When", "What", "HYPE", "USDC", live ? "Real" : "Practice"], ...list.map((e) => [e.when, entry(e)[1], e.hype ?? "", e.usdc ?? "", live ? "yes" : "yes, pretend money"])], a = h("a", { href: URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" })), download: `ballast-diary${live ? "" : "-practice"}.csv` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast("Saved as a spreadsheet file.", "ok");
});
on(draw);
