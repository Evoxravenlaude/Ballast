// The dictionary filters as you type.
import { $, $$ } from "./common.js";
const all = $$("#dict > div"), find = $("#find"); let t = 0;
find.addEventListener("input", () => { const q = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean); let n = 0; for (const d of all) { const hit = q.every((w) => d.dataset.t.includes(w)); d.hidden = !hit; n += hit; } $("#none").hidden = n > 0; clearTimeout(t); t = setTimeout(() => { $("#found").textContent = q.length ? `${n} ${n === 1 ? "word" : "words"} found` : ""; }, 500); });
