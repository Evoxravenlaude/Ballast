// Vault page. init() wires the page that is on screen and returns a cleanup function.
import {
  createPublicClient, createWalletClient, custom, http, parseAbi, formatUnits, parseUnits, defineChain, getAddress,
  isAddress, zeroAddress,
} from "../vendor/viem.js";
import { roll, swap, spray, shake, evaporate } from "./craft.js";

export function init() {
let timer = 0, practice = null;
const NETWORKS = {
  testnet: { id: 99801, name: "Elysium Testnet", rpc: "https://testnet-rpc.elysium.kinetiq.xyz" },
  mainnet: { id: 99901, name: "Elysium", rpc: "https://rpc.elysium.kinetiq.xyz" },
};

const vaultAbi = parseAbi([
  "function book() view returns (address)",
  "function hedger() view returns (address)",
  "function hook() view returns (address)",
  "function USDC() view returns (address)",
  "function nav() view returns (uint256)",
  "function coreAccount() view returns (address)",
  "function usdcNotNav() view returns (uint256)",
  "function transitHype() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function lastNav() view returns (uint256)",
  "function lastPpsX18() view returns (uint256)",
  "function lastSettleMs() view returns (uint64)",
  "function tvlCap() view returns (uint128)",
  "function userCap() view returns (uint128)",
  "function minRequest() view returns (uint128)",
  "function pendingDepositAssets() view returns (uint256)",
  "function pendingWithdrawShares() view returns (uint256)",
  "function pendingDepositOf(address) view returns (uint256)",
  "function pendingWithdrawSharesOf(address) view returns (uint256)",
  "function queueLengths() view returns (uint256 depLen, uint256 depHead, uint256 wdLen, uint256 wdHead)",
  "function depositQueue(uint256) view returns (address user, uint64 requestedAt, uint128 assets)",
  "function withdrawQueue(uint256) view returns (address user, uint64 requestedAt, uint128 shares)",
  "function cancelDelaySecs() view returns (uint32)",
  "function owedUsdcOf(address) view returns (uint256)",
  "function claimOwed(address to)",
  "function swapsPaused() view returns (bool)",
  "function depositsPaused() view returns (bool)",
  "function transitOpen() view returns (bool)",
  "function requestDeposit(uint256 assets) returns (uint256)",
  "function requestWithdraw(uint256 shares) returns (uint256)",
  "function cancelDeposit(uint256 id)",
  "function cancelWithdraw(uint256 id)",
]);
const bookAbi = parseAbi([
  "function marketsCount() view returns (uint256)",
  "function getMarket(uint256) view returns ((address base, address quote, uint8 baseDec, uint8 quoteDec, uint8 baseRef, uint32 baseRefIndex, uint8 quoteRef, uint32 quoteRefIndex, uint16 minEdgeBps, uint16 maxStepBps, uint16 feeBps, uint32 maxQuoteAgeMs, uint128 maxFillQuote, uint128 windowCapQuote, uint32 windowSecs, uint128 maxQuoteExposure, bool active))",
  "function quotes(uint256) view returns (uint128 midX18, uint128 bidX18, uint128 askX18, uint128 bidSizeBase, uint128 askSizeBase, uint64 postedMs)",
  "function refPrice(uint256) view returns (uint256)",
  "function navParts(address core, uint256 pendingUsdc, address usdc) view returns (int256 elysiumUsd, int256 corePerpUsd, int256 coreSpotUsd)",
  "function quotingPaused() view returns (bool)",
]);
const hedgerAbi = parseAbi([
  "function hedgesCount() view returns (uint256)",
  "function hedgeDelta(uint256 id, address core, uint256 pendingUsdc, address usdc, uint256 transitNative) view returns (int256 target1e8, int256 current1e8, int256 delta1e8)",
  "function getHedge(uint256) view returns ((address asset, uint8 assetDecimals, uint32 perp, uint8 szDecimals, uint16 ratioBps, uint16 slippageBps, uint64 minSz1e8, uint64 maxSz1e8, uint32 cooldownMs, uint32 minCoreGap, int64 coreSpotIdx, bool active, uint64 lastMs, uint64 lastCoreHeight, uint64 lastEpoch))",
]);
const hookAbi = parseAbi(["function claimsPending() view returns (uint256)"]);
const erc20Abi = parseAbi([
  "function symbol() view returns (string)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
]);

// A stand-in element keeps a late refresh harmless if the visitor has already moved to another page.
const $ = (id) => document.getElementById(id) ?? document.createElement("div");
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const usd = (units6) => Number(formatUnits(units6, 6)).toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const num = (v, dec, max = 4) => {
  const n = Number(formatUnits(v, dec));
  if (n !== 0 && Math.abs(n) < 10 ** -max) return n.toPrecision(3);
  return n.toLocaleString(undefined, { maximumFractionDigits: max });
};
const pxOf = (x18, baseDec, quoteDec) => Number(x18) * 10 ** (baseDec - quoteDec) / 1e18;
const fmtPx = (p) => p === 0 ? "-" : p.toLocaleString(undefined, { maximumSignificantDigits: 6 });

// Set these before hosting the page for users. When PINNED_VAULT is set, the page ignores ?vault, ?rpc and
// ?network, so a shared link cannot point visitors at another contract or a fake data source.
const PINNED_VAULT = "";
const PINNED_NETWORK = "testnet";

const params = new URLSearchParams(PINNED_VAULT ? "" : location.search);
const netKey = PINNED_VAULT ? PINNED_NETWORK : params.get("network") === "mainnet" ? "mainnet" : "testnet";
const NET = NETWORKS[netKey];
const chain = defineChain({
  id: NET.id, name: NET.name, nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: [NET.rpc] } },
});
$("net").textContent = NET.name;

let pub = null, wallet = null, account = null, addrs = null, symbols = new Map([[zeroAddress, "HYPE"]]);

function stored() { try { return localStorage.getItem("ballast.vault"); } catch { return null; } }
function store(v) { try { localStorage.setItem("ballast.vault", v); } catch {} }

function showError(msg) { $("err").textContent = msg; $("err").classList.toggle("hidden", !msg); }

async function symbol(token) {
  if (symbols.has(token)) return symbols.get(token);
  let s = token.slice(0, 6) + "...";
  try { s = await pub.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }); } catch {}
  symbols.set(token, s);
  return s;
}

// ------------------------------------------------------------------ rendering

function renderStatus(s) {
  const pills = [
    s.swapsPaused ? ["Swaps paused", "warn"] : ["Swaps on", "good"],
    s.depositsPaused ? ["Deposits and settlement paused", "warn"] : ["Deposits open", "good"],
    s.quotingPaused ? ["Quoting stopped", "warn"] : null,
    s.transitOpen ? ["Funds moving to or from HyperCore: settlement waits", "warn"] : ["No funds in transit", "good"],
    s.claimsPending > 0n ? ["Router payments to sweep", "warn"] : null,
  ].filter(Boolean);
  $("status").innerHTML = pills.map(([t, c]) => `<span class="pill ${c}">${esc(t)}</span>`).join("");
}

function render(d) {
  renderStatus(d);
  roll($("nav"), `${usd(d.nav)} USDC`);
  $("navSub").textContent = d.lastSettleMs ? `Last settled ${new Date(Number(d.lastSettleMs)).toLocaleString()}` : "Not settled yet";
  const livePps = d.supply > 0n ? Number(d.nav) * 1e12 / Number(d.supply) : 1;
  const fmtPps = (x) => x.toLocaleString(undefined, { maximumFractionDigits: 4, minimumFractionDigits: 4 });
  roll($("pps"), `${fmtPps(livePps)} USDC`);
  $("ppsSub").textContent = `At last settle: ${fmtPps(Number(d.lastPpsX18) / 1e6)} USDC. ${num(d.supply, 18, 2)} shares.`;
  roll($("cap"), d.tvlCap > 0n ? `${Math.min(100, Number(d.nav * 10000n / d.tvlCap) / 100).toFixed(1)}%` : "No cap");
  $("capSub").textContent = d.tvlCap > 0n ? `of ${usd(d.tvlCap)} USDC. Up to ${usd(d.userCap)} per wallet.` : "";
  const pendDep = d.queue.depLen - d.queue.depHead, pendWd = d.queue.wdLen - d.queue.wdHead;
  roll($("queue"), `${pendDep + pendWd} waiting`);
  $("queueSub").textContent = `${usd(d.pendingDeposits)} USDC in, ${num(d.pendingWithdrawShares, 18, 2)} shares out`;

  const total = d.breakdown.e + d.breakdown.p + d.breakdown.s;
  const share = (v) => total > 0n ? `${(Number(v * 10000n / total) / 100).toFixed(1)}%` : "-";
  $("breakdown").innerHTML = [
    ["Elysium (vault balances)", d.breakdown.e],
    ["HyperCore perp account", d.breakdown.p],
    ["HyperCore spot", d.breakdown.s],
  ].map(([k, v]) => `<tr><td>${esc(k)}</td><td>${usd(v)}</td><td>${share(v)}</td></tr>`).join("");

  const now = Date.now();
  $("quotes").innerHTML = d.markets.length ? d.markets.map((m) => {
    const live = m.q.bidSizeBase > 0n || m.q.askSizeBase > 0n;
    const age = m.q.postedMs ? ((now - Number(m.q.postedMs)) / 1000) : null;
    const ageTxt = age === null ? "-" : age < 60 ? `${age.toFixed(1)} s` : `${Math.round(age / 60)} min`;
    const stale = age !== null && age * 1000 > m.market.maxQuoteAgeMs;
    return `<tr><td>${esc(m.name)}${live ? "" : ' <span class="sub">(off)</span>'}</td>
      <td>${m.ref ? fmtPx(pxOf(m.ref, m.market.baseDec, m.market.quoteDec)) : '<span class="sub">vault-priced</span>'}</td>
      <td>${fmtPx(pxOf(m.q.bidX18, m.market.baseDec, m.market.quoteDec))}</td>
      <td>${fmtPx(pxOf(m.q.askX18, m.market.baseDec, m.market.quoteDec))}</td>
      <td>${num(m.q.bidSizeBase, m.market.baseDec, 2)}</td>
      <td>${num(m.q.askSizeBase, m.market.baseDec, 2)}</td>
      <td>${stale ? `<span class="pill warn">${ageTxt}</span>` : ageTxt}</td></tr>`;
  }).join("") : `<tr><td colspan="7" class="sub">No markets listed.</td></tr>`;

  $("hedges").innerHTML = d.hedges.length ? d.hedges.map((h) => {
    const t = Number(h.target) / 1e8, c = Number(h.current) / 1e8, g = Number(h.delta) / 1e8;
    const pct = t !== 0 ? Math.min(100, Math.abs(c / t) * 100) : (c === 0 ? 100 : 0);
    return `<tr><td>${esc(h.name)}</td><td>${t.toFixed(2)}</td><td>${c.toFixed(2)}</td><td>${g.toFixed(2)}</td><td>${pct.toFixed(0)}%</td></tr>`;
  }).join("") : `<tr><td colspan="5" class="sub">No hedges set.</td></tr>`;
}

function renderMine(m) {
  roll($("myShares"), num(m.shares, 18, 4));
  roll($("myValue"), `${usd(m.value)} USDC`);
  roll($("myPending"), m.pendingDep > 0n || m.pendingWd > 0n
    ? `${usd(m.pendingDep)} in, ${num(m.pendingWd, 18, 2)} out` : "Nothing");
  $("myReqs").innerHTML = m.reqs.length ? m.reqs.map((r) =>
    `<tr><td>${r.kind === "dep" ? "Deposit" : "Withdrawal"} #${r.id}</td>
     <td>${r.kind === "dep" ? usd(r.amount) + " USDC" : num(r.amount, 18, 4) + " shares"}</td>
     <td>${Date.now() >= r.cancelFrom
        ? `<button class="btn" data-cancel="${r.kind}:${r.id}">Cancel</button>`
        : `<span class="sub">Cancel from ${new Date(r.cancelFrom).toLocaleString()}</span>`}</td></tr>`).join("")
    : `<tr><td colspan="3" class="sub">None.</td></tr>`;
  if (m.owed > 0n) {
    $("myReqs").innerHTML += `<tr><td>Payout that could not be sent</td><td>${usd(m.owed)} USDC</td>
      <td><button class="btn" id="claimOwed">Send to this wallet</button></td></tr>`;
    $("claimOwed").addEventListener("click", () =>
      send("Claim payout", { address: addrs.vault, abi: vaultAbi, functionName: "claimOwed", args: [account] }));
  }
  document.querySelectorAll("[data-cancel]").forEach((b) => b.addEventListener("click", () => cancel(b.dataset.cancel)));
}

// ------------------------------------------------------------------ demo data (labelled on the page)

function demo() {
  $("demo").classList.remove("hidden");
  const e6 = (x) => BigInt(Math.round(x * 1e6));
  const e18 = (x) => BigInt(Math.round(x * 1e6)) * 10n ** 12n;
  const now = BigInt(Date.now());
  render({
    swapsPaused: false, depositsPaused: false, transitOpen: false, claimsPending: 0n,
    nav: e6(18420.55), supply: e18(18250), lastPpsX18: 1_008_550n, lastSettleMs: now - 3_600_000n,
    tvlCap: e6(25000), userCap: e6(2500), pendingDeposits: e6(1200), pendingWithdrawShares: e18(300),
    queue: { depLen: 14n, depHead: 12n, wdLen: 5n, wdHead: 4n },
    breakdown: { e: e6(12880.10), p: e6(5210.45), s: e6(330.00) },
    markets: [
      { name: "HYPE / USDC", ref: 30_012_000n, market: { baseDec: 18, quoteDec: 6, maxQuoteAgeMs: 2000 },
        q: { bidX18: 29_996_000n, askX18: 30_028_000n, bidSizeBase: e18(48), askSizeBase: e18(51.2), postedMs: now - 600n } },
      { name: "LT / HYPE", ref: 0n, market: { baseDec: 18, quoteDec: 18, maxQuoteAgeMs: 3000 },
        q: { bidX18: 9_950n * 10n ** 11n, askX18: 10_050n * 10n ** 11n, bidSizeBase: e18(9000), askSizeBase: e18(4200), postedMs: now - 900n } },
    ],
    hedges: [{ name: "HYPE perp", target: -5_120_000_000n, current: -5_100_000_000n, delta: -20_000_000n }],
  });
  renderMine({ shares: 0n, value: 0n, pendingDep: 0n, pendingWd: 0n, reqs: [] });
  practice = { shares: 0n, value: 0n, pendingDep: 0n, pendingWd: 0n, reqs: [] };
  swap($("depBtn"), "Practise"); swap($("wdBtn"), "Practise"); $("connect").classList.add("hidden");
}
// Demo mode has working buttons so the flow can be tried. Nothing is signed or sent.
async function rehearse(kind) {
  const v = kind === "dep" ? amount("depAmt", 6, "a USDC amount") : amount("wdAmt", 18, "a number of shares"); if (!v) return;
  say("Practice: this is where your wallet would ask you to confirm...", "wait"); await new Promise((r) => setTimeout(r, 1300));
  const id = BigInt(practice.reqs.length + 1); practice.reqs.push({ kind, id, amount: v, cancelFrom: Date.now() + 864e5 });
  if (kind === "dep") practice.pendingDep += v; else practice.pendingWd += v;
  renderMine(practice); say("Practice request added. Nothing was sent.", "ok"); if (kind === "dep") spray($("depBtn"));
}

// ------------------------------------------------------------------ live data

async function loadVault(vault) {
  pub = createPublicClient({ chain, transport: http(params.get("rpc") || NET.rpc) });
  const rv = (fn, args = []) => pub.readContract({ address: vault, abi: vaultAbi, functionName: fn, args });
  const [book, hedger, hook, usdcAddr, core] = await Promise.all([rv("book"), rv("hedger"), rv("hook"), rv("USDC"), rv("coreAccount")]);
  addrs = { vault, book, hedger, hook, usdc: usdcAddr, core };
}

async function refresh() {
  const { vault, book, hedger, hook, usdc, core } = addrs;
  const rv = (fn, args = []) => pub.readContract({ address: vault, abi: vaultAbi, functionName: fn, args });
  const rb = (fn, args = []) => pub.readContract({ address: book, abi: bookAbi, functionName: fn, args });
  const rh = (fn, args = []) => pub.readContract({ address: hedger, abi: hedgerAbi, functionName: fn, args });

  const [notNav, transitHype] = await Promise.all([rv("usdcNotNav"), rv("transitHype")]);
  const [bd, supply, lastPpsX18, lastSettleMs, tvlCap, userCap, pendingDeposits, pendingWithdrawShares, q,
    swapsPaused, depositsPaused, transitOpen, mCount, hCount, quotingPaused] = await Promise.all([
    rb("navParts", [core, notNav, usdc]), rv("totalSupply"), rv("lastPpsX18"), rv("lastSettleMs"), rv("tvlCap"), rv("userCap"),
    rv("pendingDepositAssets"), rv("pendingWithdrawShares"), rv("queueLengths"), rv("swapsPaused"),
    rv("depositsPaused"), rv("transitOpen"), rb("marketsCount"), rh("hedgesCount"), rb("quotingPaused"),
  ]);
  let claimsPending = 0n;
  if (hook !== zeroAddress) { try { claimsPending = await pub.readContract({ address: hook, abi: hookAbi, functionName: "claimsPending" }); } catch {} }

  const markets = [];
  for (let i = 1n; i < mCount; i++) {
    const [market, qq] = await Promise.all([rb("getMarket", [i]), rb("quotes", [i])]);
    if (!market.active) continue;
    let ref = 0n;
    if (market.baseRef !== 0) { try { ref = await rb("refPrice", [i]); } catch {} }
    const name = `${await symbol(market.base)} / ${await symbol(market.quote)}`;
    markets.push({ name, ref, market, q: { midX18: qq[0], bidX18: qq[1], askX18: qq[2], bidSizeBase: qq[3], askSizeBase: qq[4], postedMs: qq[5] } });
  }
  const hedges = [];
  for (let i = 0n; i < hCount; i++) {
    const h = await rh("getHedge", [i]);
    if (!h.active) continue;
    try {
      const [target, current, delta] = await rh("hedgeDelta", [i, core, notNav, usdc, transitHype]);
      hedges.push({ name: `${await symbol(h.asset)} perp #${h.perp}`, target, current, delta });
    } catch { hedges.push({ name: `perp #${h.perp}`, target: 0n, current: 0n, delta: 0n }); }
  }

  const navTotal = bd[0] + bd[1] + bd[2];
  render({
    swapsPaused, depositsPaused, transitOpen, claimsPending, quotingPaused, nav: navTotal < 0n ? 0n : navTotal, supply, lastPpsX18, lastSettleMs,
    tvlCap, userCap, pendingDeposits, pendingWithdrawShares,
    queue: { depLen: q[0], depHead: q[1], wdLen: q[2], wdHead: q[3] },
    breakdown: { e: bd[0], p: bd[1], s: bd[2] }, markets, hedges,
  });
  if (account) await refreshMine();
}

async function refreshMine() {
  const rv = (fn, args = []) => pub.readContract({ address: addrs.vault, abi: vaultAbi, functionName: fn, args });
  const [shares, pps, pendingDep, pendingWd, delay, owed, q] = await Promise.all([
    rv("balanceOf", [account]), rv("lastPpsX18"), rv("pendingDepositOf", [account]), rv("pendingWithdrawSharesOf", [account]),
    rv("cancelDelaySecs"), rv("owedUsdcOf", [account]), rv("queueLengths"),
  ]);
  const reqs = [];
  // Scan only the open part of each queue (head..length); keeps reads small while queues are short.
  const scan = async (kind, head, len) => {
    for (let i = head; i < len && i < head + 200n; i++) {
      const [user, requestedAt, amount] = await rv(kind === "dep" ? "depositQueue" : "withdrawQueue", [i]);
      if (user.toLowerCase() === account.toLowerCase() && amount > 0n) {
        reqs.push({ kind, id: i, amount, cancelFrom: (Number(requestedAt) + Number(delay)) * 1000 });
      }
    }
  };
  if (pendingDep > 0n) await scan("dep", q[1], q[0]);
  if (pendingWd > 0n) await scan("wd", q[3], q[2]);
  renderMine({ shares, value: shares * pps / 10n ** 18n, pendingDep, pendingWd, reqs, owed });
}

// ------------------------------------------------------------------ wallet

async function connect() {
  if (!window.ethereum) { showError("No browser wallet found."); return; }
  const [a] = await window.ethereum.request({ method: "eth_requestAccounts" });
  account = getAddress(a);
  const hex = "0x" + NET.id.toString(16);
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if (e?.code === 4902) {
      await window.ethereum.request({ method: "wallet_addEthereumChain", params: [{
        chainId: hex, chainName: NET.name, rpcUrls: [NET.rpc], nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 } }] });
    } else throw e;
  }
  wallet = createWalletClient({ account, chain, transport: custom(window.ethereum) });
  $("who").textContent = account.slice(0, 6) + "..." + account.slice(-4);
  swap($("connect"), "Connected");
  $("connect").disabled = true;
  if (addrs) await refresh();
}

// The status line: shimmers while waiting, and a tick condenses out of a blur when it worked.
function say(text, state = "") {
  const m = $("txMsg"); m.className = `msg ${state}`; m.textContent = text;
  if (state === "ok") m.insertAdjacentHTML("beforeend", '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#6fe0c4"/><path d="M7 12.5l3.400 3.400L17.500 8.800" fill="none" stroke="#0f4a44" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/></svg>');
}
// Reads an amount field. A wrong or empty one shakes and says what to type.
function amount(id, decimals, what) {
  let v = 0n; try { v = parseUnits($(id).value.trim().replace(/,/g, ""), decimals); } catch {}
  if (v > 0n) { $(id).removeAttribute("aria-invalid"); return v; }
  $(id).setAttribute("aria-invalid", "true"); shake($(id).parentElement); $(id).focus(); say(`Type ${what} above zero, for example 100.`, "bad"); return null;
}

async function send(label, req) {
  say(`${label}: confirm in your wallet...`, "wait");
  try {
    const hash = await wallet.writeContract({ ...req, account, chain });
    say(`${label}: sent ${hash.slice(0, 10)}..., waiting`, "wait");
    const rc = await pub.waitForTransactionReceipt({ hash });
    const ok = rc.status === "success"; say(`${label}: ${ok ? "done" : "failed"}`, ok ? "ok" : "bad");
    if (ok && label.startsWith("Deposit")) spray($("depBtn"));
    await refresh();
  } catch (e) {
    say(`${label}: ${e?.shortMessage ?? e?.message ?? e}`, "bad");
  }
}

async function deposit() {
  if (!wallet) return connect();
  const amt = amount("depAmt", 6, "a USDC amount"); if (!amt) return;
  const allowance = await pub.readContract({ address: addrs.usdc, abi: erc20Abi, functionName: "allowance", args: [account, addrs.vault] });
  if (allowance < amt) await send("Approve USDC", { address: addrs.usdc, abi: erc20Abi, functionName: "approve", args: [addrs.vault, amt] });
  await send("Deposit request", { address: addrs.vault, abi: vaultAbi, functionName: "requestDeposit", args: [amt] });
}

async function withdraw() {
  if (!wallet) return connect();
  const sh = amount("wdAmt", 18, "a number of shares"); if (!sh) return;
  await send("Withdrawal request", { address: addrs.vault, abi: vaultAbi, functionName: "requestWithdraw", args: [sh] });
}

async function cancel(tag) {
  const [kind, id] = tag.split(":");
  await send("Cancel", { address: addrs.vault, abi: vaultAbi, functionName: kind === "dep" ? "cancelDeposit" : "cancelWithdraw", args: [BigInt(id)] });
}

// ------------------------------------------------------------------ start

$("connect").addEventListener("click", () => connect().catch((e) => showError(e?.message ?? String(e))));
$("depBtn").addEventListener("click", () => practice ? rehearse("dep") : deposit());
$("wdBtn").addEventListener("click", () => practice ? rehearse("wd") : withdraw());
document.querySelectorAll(".field .x").forEach((b) => b.addEventListener("click", () => evaporate(b.previousElementSibling)));
$("load").addEventListener("click", () => {
  const v = $("vaultIn").value.trim();
  if (!isAddress(v)) { shake($("vaultIn").parentElement); $("loadMsg").textContent = "That is not an address. It should start with 0x and have 42 characters."; return; }
  store(v);
  const u = new URL(location.href); u.searchParams.set("vault", v); location.href = u.toString();
});

const vaultParam = PINNED_VAULT || params.get("vault") || stored();
if (PINNED_VAULT) $("setup").classList.add("hidden");
else if (vaultParam && isAddress(vaultParam) && !params.has("demo")) {
  // A link can name any contract. This banner has its own slot, so no error message can replace it, and deposits
  // stay off unless the page is opened for development with ?dev=1.
  const dev = params.get("dev") === "1";
  $("unpinned").textContent = `This page is not pinned to an official vault. It is reading ${vaultParam}.` +
    (dev ? " Development mode: deposits are on. Only use a vault you deployed yourself." : " Deposits and withdrawals are off.");
  $("unpinned").classList.remove("hidden");
  if (!dev) $("depBtn").disabled = $("wdBtn").disabled = true;
}
if (params.has("demo") || !vaultParam || !isAddress(vaultParam)) {
  demo();
} else {
  $("vaultIn").value = vaultParam;
  $("who").textContent = `vault ${vaultParam.slice(0, 6)}...${vaultParam.slice(-4)}`;
  const fog = document.querySelector(".vault"); fog?.classList.add("foggy");
  (async () => { try {
    await loadVault(getAddress(vaultParam));
    await refresh(); fog?.classList.remove("foggy");
    timer = setInterval(() => refresh().catch((e) => showError(`Refresh failed: ${e?.shortMessage ?? e?.message ?? e}`)), 5000);
  } catch (e) {
    fog?.classList.remove("foggy"); showError(`Could not read the vault: ${e?.shortMessage ?? e?.message ?? e}`);
  } })();
}
return () => clearInterval(timer);
}
