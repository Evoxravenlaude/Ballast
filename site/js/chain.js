// Reads and writes for one vault. Loaded only when the page shows a real vault, so the demo stays light.
import { createPublicClient, createWalletClient, custom, http, parseAbi, defineChain, getAddress, isAddress, zeroAddress } from "../vendor/viem.js";
const vaultAbi = parseAbi([
  "function book() view returns (address)", "function hedger() view returns (address)", "function hook() view returns (address)", "function USDC() view returns (address)", "function coreAccount() view returns (address)",
  "function usdcNotNav() view returns (uint256)", "function transitHype() view returns (uint256)", "function totalSupply() view returns (uint256)", "function balanceOf(address) view returns (uint256)",
  "function lastPpsX18() view returns (uint256)", "function lastNav() view returns (uint256)", "function lastSettleMs() view returns (uint64)", "function tvlCap() view returns (uint128)", "function userCap() view returns (uint128)", "function minRequest() view returns (uint128)",
  "function pendingDepositAssets() view returns (uint256)", "function pendingWithdrawShares() view returns (uint256)", "function pendingDepositOf(address) view returns (uint256)", "function pendingWithdrawSharesOf(address) view returns (uint256)",
  "function queueLengths() view returns (uint256 depLen, uint256 depHead, uint256 wdLen, uint256 wdHead)", "function depositQueue(uint256) view returns (address user, uint64 requestedAt, uint128 assets)", "function withdrawQueue(uint256) view returns (address user, uint64 requestedAt, uint128 shares)",
  "function cancelDelaySecs() view returns (uint32)", "function owedUsdcOf(address) view returns (uint256)", "function swapsPaused() view returns (bool)", "function depositsPaused() view returns (bool)", "function settlePaused() view returns (bool)", "function transitOpen() view returns (bool)",
  "function requestDeposit(uint256 assets) returns (uint256)", "function requestWithdraw(uint256 shares) returns (uint256)", "function cancelDeposit(uint256 id)", "function cancelWithdraw(uint256 id)", "function claimOwed(address to)",
  "error DepositsPaused()", "error CapExceeded()", "error BelowMinimum()", "error NotRequester()", "error AlreadyProcessed()", "error TooEarly()",
  "event Fill(uint256 indexed marketId, address indexed trader, bool sellBase, uint256 amountIn, uint256 amountOut, uint256 fee, bool viaHook)", "event DepositRequested(uint256 indexed id, address indexed user, uint256 assets)", "event WithdrawRequested(uint256 indexed id, address indexed user, uint256 shares)",
  "event Settled(uint256 nav, uint256 supply, uint256 ppsX18, uint256 deposits, uint256 withdrawals)", "event HedgeOrder(uint256 indexed hedgeId, bytes32 intentId, bool isBuy, uint64 sz1e8, uint64 px1e8, int256 target1e8, int256 current1e8)"]);
const bookAbi = parseAbi(["function marketsCount() view returns (uint256)",
  "function getMarket(uint256) view returns ((address base, address quote, uint8 baseDec, uint8 quoteDec, uint8 baseRef, uint32 baseRefIndex, uint8 quoteRef, uint32 quoteRefIndex, uint16 minEdgeBps, uint16 maxStepBps, uint16 feeBps, uint32 maxQuoteAgeMs, uint128 maxFillQuote, uint128 windowCapQuote, uint32 windowSecs, uint128 maxQuoteExposure, bool active))",
  "function quotes(uint256) view returns (uint128 midX18, uint128 bidX18, uint128 askX18, uint128 bidSizeBase, uint128 askSizeBase, uint64 postedMs)", "function refPrice(uint256) view returns (uint256)",
  "function navParts(address core, uint256 pendingUsdc, address usdc) view returns (int256 elysiumUsd, int256 corePerpUsd, int256 coreSpotUsd)", "function quotingPaused() view returns (bool)", "function costBasis(uint256) view returns (uint256)", "function navStrict(address core, uint256 pendingUsdc, address usdc) view returns (uint256 cautious, uint256 atMid)", "error StaleMid(uint256 marketId)"]);
const hookAbi = parseAbi(["function claimsPending() view returns (uint256)"]);
const hedgerAbi = parseAbi(["function hedgesCount() view returns (uint256)", "function hedgeDelta(uint256 id, address core, uint256 pendingUsdc, address usdc, uint256 transitNative) view returns (int256 target1e8, int256 current1e8, int256 delta1e8)",
  "function getHedge(uint256) view returns ((address asset, uint8 assetDecimals, uint32 perp, uint8 szDecimals, uint16 ratioBps, uint16 slippageBps, uint64 minSz1e8, uint64 maxSz1e8, uint32 cooldownMs, uint32 minCoreGap, int64 coreSpotIdx, bool active, uint64 lastMs, uint64 lastCoreHeight, uint64 lastEpoch))"]);
const tokenAbi = parseAbi(["function symbol() view returns (string)", "function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256) returns (bool)"]);
// What the contract says no to, in plain words.
const NO = { DepositsPaused: "Deposits are paused.", CapExceeded: "That would go over one of the vault's limits. Try a smaller amount.", BelowMinimum: "That is under the smallest amount.", NotRequester: "That request belongs to another wallet.", AlreadyProcessed: "It has already been settled.", TooEarly: "It can't be taken back yet." };
const why = (e) => e?.walk?.((x) => x?.name === "ContractFunctionRevertedError");
export const valid = (v) => isAddress(v, { strict: false });

export async function open(vaultText, net, rpc) {
  const chain = defineChain({ id: net.id, name: net.name, nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [net.rpc] } } });
  const pub = createPublicClient({ chain, transport: http(rpc || net.rpc, { batch: { batchSize: 25 } }) }), vault = getAddress(vaultText.toLowerCase()), sym = new Map([[zeroAddress, "HYPE"]]);
  const get = (address, abi) => (functionName, args = []) => pub.readContract({ address, abi, functionName, args }), V = get(vault, vaultAbi);
  const [bookA, hedgerA, hook, usdc, core] = await Promise.all([V("book"), V("hedger"), V("hook"), V("USDC"), V("coreAccount")]), B = get(bookA, bookAbi), H = get(hedgerA, hedgerAbi);
  const symbol = async (t) => { if (!sym.has(t)) { let s = `${t.slice(0, 6)}...`; try { s = String(await get(t, tokenAbi)("symbol")).slice(0, 16); } catch {} sym.set(t, s); } return sym.get(t); };
  let wallet = null, provider = null;

  async function read() {
    const [notNav, transit] = await Promise.all([V("usdcNotNav"), V("transitHype")]);
    const [parts, strict, claims, lastNav, supply, lastPps, lastSettle, tvlCap, userCap, minRequest, pendDep, pendWd, swapsPaused, depositsPaused, settlePaused, transitOpen, mCount, hCount, quotingPaused] = await Promise.all([B("navParts", [core, notNav, usdc]), B("navStrict", [core, notNav, usdc]).catch((e) => ({ stale: why(e)?.data?.errorName === "StaleMid" })), hook === zeroAddress ? 0n : get(hook, hookAbi)("claimsPending").catch(() => 0n), V("lastNav"), V("totalSupply"), V("lastPpsX18"), V("lastSettleMs"), V("tvlCap"), V("userCap"), V("minRequest"), V("pendingDepositAssets"), V("pendingWithdrawShares"), V("swapsPaused"), V("depositsPaused"), V("settlePaused").catch(() => false), V("transitOpen"), B("marketsCount"), H("hedgesCount"), B("quotingPaused")]);
    const loose = [], markets = (await Promise.all(Array.from({ length: Math.max(0, Number(mCount) - 1) }, async (_, k) => {
      const i = BigInt(k + 1), [m, x] = await Promise.all([B("getMarket", [i]), B("quotes", [i])]); if (m.baseRef === 0 && (await B("costBasis", [i])) > 0n) loose.push(await symbol(m.base)); if (!m.active) return null;
      const ref = m.baseRef !== 0 ? await B("refPrice", [i]).catch(() => 0n) : 0n; return { base: await symbol(m.base), quote: await symbol(m.quote), baseDec: m.baseDec, quoteDec: m.quoteDec, maxAge: m.maxQuoteAgeMs, ref, bid: x[1], ask: x[2], bidSize: x[3], askSize: x[4], posted: Number(x[5]) };
    }))).filter(Boolean);
    const hedges = (await Promise.all(Array.from({ length: Number(hCount) }, async (_, k) => {
      const i = BigInt(k), h = await H("getHedge", [i]); if (!h.active) return null; const name = await symbol(h.asset);
      try { const [target, current] = await H("hedgeDelta", [i, core, notNav, usdc, transit]); return { name, target: Number(target) / 1e8, current: Number(current) / 1e8, ratio: Number(h.ratioBps) / 1e4 || 1 }; } catch { return { name, target: null, current: null, ratio: 1 }; }
    }))).filter(Boolean);
    const total = parts[0] + parts[1] + parts[2]; return { nav: total < 0n ? 0n : total, lastNav, loose, stale: !!strict.stale, claims: claims > 0n, buyPps: strict[1] && supply > 0n ? (strict[1] * 10n ** 18n) / supply : 0n, supply, lastPps, lastSettle: Number(lastSettle), tvlCap, userCap, minRequest, pendDep, pendWd, swapsPaused, depositsPaused, settlePaused, transitOpen, quotingPaused, places: parts, markets, hedges };
  }
  async function mine(a) {
    const [shares, pendDep, pendWd, delay, owed, q, cash] = await Promise.all([V("balanceOf", [a]), V("pendingDepositOf", [a]), V("pendingWithdrawSharesOf", [a]), V("cancelDelaySecs"), V("owedUsdcOf", [a]), V("queueLengths"), get(usdc, tokenAbi)("balanceOf", [a])]), reqs = [];
    const scan = async (kind, head, len) => { const ids = []; for (let i = head; i < len && i < head + 200n; i++) ids.push(i); for (let k = 0; k < ids.length; k += 20) (await Promise.all(ids.slice(k, k + 20).map((i) => V(kind === "dep" ? "depositQueue" : "withdrawQueue", [i])))).forEach(([user, t, amount], j) => { if (user.toLowerCase() === a.toLowerCase() && amount > 0n) reqs.push({ kind, id: ids[k + j], amount, from: (Number(t) + Number(delay)) * 1000 }); }); };
    if (pendDep > 0n) await scan("dep", q[1], q[0]); if (pendWd > 0n) await scan("wd", q[3], q[2]); return { shares, pendDep, pendWd, owed, cash, reqs };
  }
  // Recent events. Public nodes limit how far back one request may look, so the range shrinks until it is accepted.
  async function lately() {
    const tip = await pub.getBlockNumber(); let logs = null;
    for (let span = 40000n; span >= 1000n && !logs; span /= 4n) { try { logs = await pub.getContractEvents({ address: vault, abi: vaultAbi, fromBlock: tip > span ? tip - span : 0n, toBlock: tip }); } catch {} }
    if (!logs) return null; const keep = logs.filter((l) => ["Fill", "DepositRequested", "WithdrawRequested", "Settled", "HedgeOrder"].includes(l.eventName)), last = keep.slice(-10).reverse(), past = keep.filter((l) => l.eventName === "Settled").slice(-30), when = new Map();
    await Promise.all([...new Set([...last, ...past].map((l) => l.blockNumber))].map(async (n) => { try { when.set(n, Number((await pub.getBlock({ blockNumber: n })).timestamp) * 1000); } catch {} }));
    const row = (l) => ({ name: l.eventName, args: l.args, at: when.get(l.blockNumber) ?? null }); return { last: last.map(row), past: past.map(row) };
  }
  async function connect(p) {
    const [a] = await p.request({ method: "eth_requestAccounts" }), hex = `0x${net.id.toString(16)}`; if (!a) throw new Error("The wallet shared no account.");
    try { await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
    catch (e) { if (![e?.code, e?.data?.originalError?.code].includes(4902)) throw e; await p.request({ method: "wallet_addEthereumChain", params: [{ chainId: hex, chainName: net.name, rpcUrls: [net.rpc], nativeCurrency: chain.nativeCurrency }] }); }
    provider = p; wallet = createWalletClient({ account: getAddress(a), chain, transport: custom(p) }); return wallet.account.address;
  }
  async function send(address, abi, functionName, args, sent) {
    const id = Number(await provider.request({ method: "eth_chainId" }).catch(() => net.id)); if (id !== net.id) throw new Error(`Your wallet is on another network. Switch it to ${net.name}.`);
    try { await pub.simulateContract({ address, abi, functionName, args, account: wallet.account }); } catch (e) { const r = why(e); if (r) throw new Error(NO[r.data?.errorName] ?? "The contract would refuse this. Nothing was sent."); }
    const hash = await wallet.writeContract({ address, abi, functionName, args, account: wallet.account, chain }); sent(hash); let swapped = null; const rc = await pub.waitForTransactionReceipt({ hash, onReplaced: (x) => { if (x.reason !== "repriced") swapped = x.reason; } }).catch(() => { throw new Error("Sent, but the network hasn't confirmed it yet. It may still go through, so check your position before you try again."); });
    if (swapped) throw new Error(swapped === "cancelled" ? "You cancelled it in your wallet." : "Your wallet replaced it with something else. Check your position below."); if (rc.status !== "success") throw new Error("The transaction failed. Nothing changed.");
  }
  const act = { approve: (v, s) => send(usdc, tokenAbi, "approve", [vault, v], s), deposit: (v, s) => send(vault, vaultAbi, "requestDeposit", [v], s), withdraw: (v, s) => send(vault, vaultAbi, "requestWithdraw", [v], s), cancel: (k, id, s) => send(vault, vaultAbi, k === "dep" ? "cancelDeposit" : "cancelWithdraw", [id], s), claim: async (to, s) => { if (!isAddress(to)) throw new Error("That address has a typing mistake in it. Copy it again."); return send(vault, vaultAbi, "claimOwed", [getAddress(to)], s); } };
  return { vault, hook, read, mine, lately, connect, act, allowance: (a) => get(usdc, tokenAbi)("allowance", [a, vault]) };
}
