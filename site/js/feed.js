// HYPE's price. Real, from Hyperliquid's public feed, when it can be reached. If not, a made-up price that says so.
const API = "https://api.hyperliquid.xyz/info", ask = async (body, ms = 6000) => { const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`feed ${r.status}`); return r.json(); };
export async function now() { const b = await ask({ type: "l2Book", coin: "HYPE" }), bid = +b?.levels?.[0]?.[0]?.px, offer = +b?.levels?.[1]?.[0]?.px; if (!(bid > 0) || !(offer >= bid)) throw new Error("feed gave no price"); return (bid + offer) / 2; }
export async function today() { const end = Date.now(), c = await ask({ type: "candleSnapshot", req: { coin: "HYPE", interval: "30m", startTime: end - 864e5, endTime: end } }); return c.map((x) => ({ v: +x.c, at: x.t })).filter((x) => x.v > 0); }
// Calls back with { mid, real } at once and then every few seconds while the page is visible.
export function follow(start, tell, every = 4000) {
  let mid = start || 0, real = false, misses = 0, stopped = false;
  const turn = async () => {
    if (stopped) return; if (!document.hidden) {
      try { mid = await now(); real = true; misses = 0; } catch { misses++; if (!mid) mid = 30; if (!real || misses > 3) { real = false; mid *= Math.exp((Math.random() - 0.5) * 0.0018); } }
      tell({ mid, real });
    } setTimeout(turn, !real && misses > 5 ? every * 3 : every);
  }; turn(); if (start) tell({ mid, real }); return () => { stopped = true; };
}
