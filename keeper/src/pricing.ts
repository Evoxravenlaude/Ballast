// Quote maths for the Ballast keeper. Pure functions, bigint only, so the results match the contracts exactly.
//
// Units: a price "X18" is quote raw units per base raw unit, scaled by 1e18 (the contract's convention).
// HYPE/USDC at $30 is 30e6 USDC units per 1e18 wei, so 3e7.

export const BPS = 10_000n;
const E18 = 10n ** 18n;

/** Converts a decimal USD price string (as Hyperliquid returns it) to 1e8 fixed point without float error. */
export function usdTo1e8(px: string): bigint {
  const s = px.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error(`bad price: ${px}`);
  const [whole, frac = ""] = s.split(".");
  const f = (frac + "00000000").slice(0, 8);
  return BigInt(whole) * 100_000_000n + BigInt(f);
}

/** Price X18 for a pair from USD prices in 1e8 (quote USD = 1e8 for a USD stable). */
export function pxX18(baseUsd1e8: bigint, quoteUsd1e8: bigint, baseDec: number, quoteDec: number): bigint {
  if (baseUsd1e8 <= 0n || quoteUsd1e8 <= 0n) throw new Error("price must be positive");
  return (baseUsd1e8 * 10n ** BigInt(quoteDec) * E18) / (quoteUsd1e8 * 10n ** BigInt(baseDec));
}

/** Price X18 from a Uniswap v4 sqrtPriceX96 (token1 per token0, raw units). */
export function pxX18FromSqrt(sqrtPriceX96: bigint, baseIsToken0: boolean): bigint {
  const Q192 = 1n << 192n;
  const p = sqrtPriceX96 * sqrtPriceX96; // token1 raw per token0 raw, Q192
  if (baseIsToken0) return (p * E18) / Q192;
  return (Q192 * E18) / p;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

function clampBps(n: bigint): number {
  if (n < 0n) return 0;
  if (n > 9_999n) throw new Error("spread too wide");
  return Number(n);
}

export interface QuoteParams {
  /** Fair value, normally the Hyperliquid mid. */
  fairX18: bigint;
  /** On-chain reference the contract checks against (HyperCore mark). null for keeper-priced markets. */
  refX18: bigint | null;
  /** The market's minEdgeBps. */
  minEdgeBps: number;
  /** Extra distance from ref, for the mark moving between our read and inclusion. */
  safetyBps: number;
  /** Half-spread around fair value. */
  halfSpreadBps: number;
  /** Positive leans to sell (both sides lower), negative leans to buy. */
  skewBps: number;
  /** Gap capture: when other Elysium venues trade away from fair, tighten that side to the legal limit. */
  gap?: { elysiumX18: bigint; thresholdBps: number };
}

export interface Quote {
  midX18: bigint;
  bidBps: number;
  askBps: number;
  /** Bid and ask exactly as the contract will compute them from mid and bps. */
  bidX18: bigint;
  askX18: bigint;
  gapSide: "bid" | "ask" | null;
}

/** What the contract stores for a given mid and bps (same integer maths as BallastBook.postQuotes). */
export function contractSides(midX18: bigint, bidBps: number, askBps: number): { bid: bigint; ask: bigint } {
  return {
    bid: (midX18 * (BPS - BigInt(bidBps))) / BPS,
    ask: (midX18 * (BPS + BigInt(askBps))) / BPS,
  };
}

/** The contract's limits for HyperCore-priced markets. */
export function edgeLimits(refX18: bigint, minEdgeBps: number): { bidMax: bigint; askMin: bigint } {
  const e = BigInt(minEdgeBps);
  return { bidMax: (refX18 * (BPS - e)) / BPS, askMin: ceilDiv(refX18 * (BPS + e), BPS) };
}

export function buildQuote(p: QuoteParams): Quote {
  if (p.fairX18 <= 0n) throw new Error("fair price must be positive");
  const half = BigInt(p.halfSpreadBps);
  const skew = BigInt(p.skewBps);
  let bidBpsFromFair = half + skew;
  let askBpsFromFair = half - skew;
  let gapSide: Quote["gapSide"] = null;

  if (p.gap) {
    const t = BigInt(p.gap.thresholdBps);
    if (p.gap.elysiumX18 * BPS < p.fairX18 * (BPS - t)) {
      // Elysium sells below fair: bid as high as the rules allow so sellers route to us.
      bidBpsFromFair = 0n;
      gapSide = "bid";
    } else if (p.gap.elysiumX18 * BPS > p.fairX18 * (BPS + t)) {
      askBpsFromFair = 0n;
      gapSide = "ask";
    }
  }

  let bid = (p.fairX18 * (BPS - bidBpsFromFair)) / BPS;
  let ask = ceilDiv(p.fairX18 * (BPS + askBpsFromFair), BPS);

  if (p.refX18 !== null) {
    const lim = edgeLimits(p.refX18, p.minEdgeBps + p.safetyBps);
    if (bid > lim.bidMax) bid = lim.bidMax;
    if (ask < lim.askMin) ask = lim.askMin;
  }
  if (ask <= bid) ask = bid + 1n;

  const mid = (bid + ask) / 2n;
  let bidBps = ceilDiv((mid - bid) * BPS, mid);
  let askBps = ceilDiv((ask - mid) * BPS, mid);
  if (p.refX18 === null) {
    // Keeper-priced markets: the contract requires each side at least minEdge from mid.
    const m = BigInt(p.minEdgeBps);
    if (bidBps < m) bidBps = m;
    if (askBps < m) askBps = m;
  }
  const b = clampBps(bidBps);
  const a = clampBps(askBps);
  const sides = contractSides(mid, b, a);
  return { midX18: mid, bidBps: b, askBps: a, bidX18: sides.bid, askX18: sides.ask, gapSide };
}

/**
 * Keeper-priced markets: the mid stays where the step limit allows, and skew moves only the side spreads, so
 * a skewed quote can never push the mid past the contract's step check.
 */
export function buildSideQuote(p: { midX18: bigint; minEdgeBps: number; halfSpreadBps: number; skewBps: number }): Quote {
  const m = p.minEdgeBps;
  const bidBps = Math.max(m, p.halfSpreadBps + p.skewBps);
  const askBps = Math.max(m, p.halfSpreadBps - p.skewBps);
  if (bidBps > 9_999 || askBps > 9_999) throw new Error("spread too wide");
  const sides = contractSides(p.midX18, bidBps, askBps);
  return { midX18: p.midX18, bidBps, askBps, bidX18: sides.bid, askX18: sides.ask, gapSide: null };
}

/** Keeps a keeper-priced mid inside the contract's step limit around its anchor (with a margin). */
export function clampStep(prevMidX18: bigint, nextMidX18: bigint, maxStepBps: number, marginBps = 10): bigint {
  if (prevMidX18 === 0n) return nextMidX18;
  const step = BigInt(Math.max(0, maxStepBps - marginBps));
  const hi = (prevMidX18 * (BPS + step)) / BPS;
  const lo = ceilDiv(prevMidX18 * (BPS - step), BPS);
  if (nextMidX18 > hi) return hi;
  if (nextMidX18 < lo) return lo;
  return nextMidX18;
}

/** Inventory skew in bps: net long -> positive (lean to sell). */
export function skewBps(netBase: bigint, maxBase: bigint, maxSkewBps: number): number {
  if (maxBase <= 0n) return 0;
  let r = (netBase * 10_000n) / maxBase; // -10000..10000 when within limits
  if (r > 10_000n) r = 10_000n;
  if (r < -10_000n) r = -10_000n;
  return Number((r * BigInt(maxSkewBps)) / 10_000n);
}

export interface SizeInputs {
  bidX18: bigint;
  /** Quote token the vault can pay out (balance less reserve and queued deposits). */
  quoteFree: bigint;
  /** Base the vault holds, less its reserve. */
  baseFree: bigint;
  /** Room under the base token's maxHold (null = no cap). */
  baseRoom: bigint | null;
  /** Remaining net quote the vault may pay for base (keeper-priced markets). null = no cap. */
  exposureRoom: bigint | null;
  /** Per-post cap on each side, in base units. */
  maxPerSide: bigint;
}

export function sizes(s: SizeInputs): { bidSize: bigint; askSize: bigint } {
  const min = (...xs: bigint[]) => xs.reduce((a, b) => (b < a ? b : a));
  const pos = (x: bigint) => (x < 0n ? 0n : x);
  let bidSize = s.bidX18 > 0n ? (pos(s.quoteFree) * E18) / s.bidX18 : 0n;
  if (s.baseRoom !== null) bidSize = min(bidSize, pos(s.baseRoom));
  if (s.exposureRoom !== null) bidSize = min(bidSize, s.bidX18 > 0n ? (pos(s.exposureRoom) * E18) / s.bidX18 : 0n);
  bidSize = min(bidSize, s.maxPerSide);
  const askSize = min(pos(s.baseFree), s.maxPerSide);
  return { bidSize, askSize };
}
