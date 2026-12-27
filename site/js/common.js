// Shared by every page: header, full-screen menu, sliders and the calm switch.
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = document.documentElement, KEY = "ballast.calm";
const remember = (v) => { try { v === undefined || localStorage.setItem(KEY, v); return localStorage.getItem(KEY); } catch { return null; } };
export const calm = () => root.classList.contains("calm");
const watchers = []; export const onCalm = (f) => { watchers.push(f); f(calm()); };
root.classList.add("js");

const saved = remember(), calmBtns = $$(".calmer");
const setCalm = (v) => { root.classList.toggle("calm", v); calmBtns.forEach((b) => b.setAttribute("aria-pressed", v)); watchers.forEach((f) => f(v)); };
setCalm(saved === null ? matchMedia("(prefers-reduced-motion: reduce)").matches : saved === "1");
calmBtns.forEach((b) => b.addEventListener("click", () => { setCalm(!calm()); remember(calm() ? "1" : "0"); }));

// The header leaves on the way down and returns on the way up.
const head = $("#top"); let lastY = scrollY;
addEventListener("scroll", () => { const y = scrollY; head.classList.toggle("over", y > 40); if (Math.abs(y - lastY) > 8) { head.classList.toggle("away", y > lastY && y > 260); lastY = y; } }, { passive: true });

const menu = $("#menu");
$("#menuBtn").addEventListener("click", () => { menu.showModal(); root.classList.add("menu-open"); });
menu.addEventListener("close", () => { root.classList.remove("menu-open"); dispatchEvent(new Event("menuclosed")); }); $("#menuX").addEventListener("click", () => menu.close());
menu.addEventListener("click", (e) => { if (e.target.closest("a")) menu.close(); });

// Sliders paint their own filled part.
export const fill = (i) => i.style.setProperty("--v", `${((i.value - i.min) / (i.max - i.min)) * 100}%`);
$$("input[type=range]").forEach((i) => { fill(i); i.addEventListener("input", () => fill(i)); });

// Fetch the next page while the pointer is still on its way to the link.
const got = new Set();
addEventListener("pointerover", (e) => { const a = e.target.closest?.("a[href]"); if (!a || a.origin !== location.origin || a.pathname === location.pathname || got.has(a.pathname) || navigator.connection?.saveData) return; got.add(a.pathname); const l = document.createElement("link"); l.rel = "prefetch"; l.href = a.href; document.head.append(l); }, { passive: true });

export const money = (v, d = 0) => `${v < 0 ? "−" : v > 0 ? "+" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
