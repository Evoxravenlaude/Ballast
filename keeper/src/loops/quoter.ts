// Quoter: reads Hyperliquid and Elysium, builds one quote per market, and posts them in one transaction.
// The book checks HyperCore-priced quotes against the live mark, so this transaction carries an access list.

import { encodeFunctionData, zeroAddress, type Address } from "viem";
import { ballastBookAbi } from "../abi.js";
import { readMarkPx, readPerpAssetInfo, type DeclaredRead } from "../accessList.js";
import type { MarketCfg, PoolSource } from "../config.js";
import {
  assetLimits,
  balanceOf,
  bookView,
  getMarket,
  getQuote,
  hedgerView,
  stateViewAbi,
  vaultView,
  type Ctx,
  type MarketState,
} from "../context.js";
import {
  buildQuote,
  buildSideQuote,
  clampStep,
  pxX18,
  pxX18FromSqrt,
  sizes,
  skewBps,
  usdTo1e8,
  BPS,
} from "../pricing.js";

export interface QuoteUpdate {
  marketId: bigint;
  midX18: bigint;
  bidBps: number;
  askBps: number;
  bidSizeBase: bigint;
  askSizeBase: bigint;
}

export interface PlannedQuote {
  update: QuoteUpdate;
  reads: DeclaredRead[] | null;
  kind: "hl" | "pool";
  info: Record<string, unknown>;
}

const REF_PERP = 1;

async function poolPx(ctx: Ctx, p: PoolSource): Promise<bigint> {
  const [sqrt] = (await ctx.pub.readContract({
    address: p.stateView,
    abi: stateViewAbi,
    functionName: "getSlot0",
    args: [p.poolId],
  })) as readonly [bigint, number, number, number];
  if (sqrt === 0n) throw new Error(`pool ${p.poolId} not initialised`);
  return pxX18FromSqrt(sqrt, p.baseIsToken0);
}

function hlFair(mids: Record<string, string>, cfg: MarketCfg, m: MarketState): bigint {
  const base = mids[cfg.hlCoin!];
  if (!base) throw new Error(`no Hyperliquid mid for ${cfg.hlCoin}`);
  let quoteUsd = 100_000_000n;
  if (cfg.hlQuoteCoin) {
    const q = mids[cfg.hlQuoteCoin];
    if (!q) throw new Error(`no Hyperliquid mid for ${cfg.hlQuoteCoin}`);
    quoteUsd = usdTo1e8(q);
  }
  return pxX18(usdTo1e8(base), quoteUsd, m.baseDec, m.quoteDec);
}

const REF_SPOT = 2;

/** Reads to declare by hand if discovery fails. null: this market needs discovery (spot refs have longer inputs). */
function refReads(m: MarketState): DeclaredRead[] | null {
  if (m.baseRef === REF_SPOT || m.quoteRef === REF_SPOT) return null;
  const r: DeclaredRead[] = [];
  if (m.baseRef === REF_PERP) r.push(readMarkPx(m.baseRefIndex), readPerpAssetInfo(m.baseRefIndex));
  if (m.quoteRef === REF_PERP) r.push(readMarkPx(m.quoteRefIndex), readPerpAssetInfo(m.quoteRefIndex));
  return r;
}

/** The mid the book will measure the step from: the stored anchor, or the last mid once the window has passed. */
async function stepAnchor(ctx: Ctx, id: number, prevMid: bigint): Promise<bigint> {
  const [[start, anchor], windowSecs] = await Promise.all([
    bookView<readonly [bigint, bigint]>(ctx, "stepAnchor", [BigInt(id)]),
    bookView<number>(ctx, "stepWindowSecs"),
  ]);
  const nowS = BigInt(Math.floor(Date.now() / 1000));
  // Treat the window as rolled over only with 2 s to spare, so clock skew errs on the strict side.
  if (anchor === 0n || nowS >= start + BigInt(windowSecs) + 2n) return prevMid;
  return anchor;
}

/** Plans the quote for one market. Returns null (and pulls the market) when it should not quote. */
export async function planMarket(ctx: Ctx, cfg: MarketCfg, mids: Record<string, string>): Promise<PlannedQuote | null> {
  const m = await getMarket(ctx, cfg.id);
  if (!m.active) return null;
  const prev = await getQuote(ctx, cfg.id);

  let fair: bigint;
  let ref: bigint | null = null;
  if (cfg.kind === "hl") {
    fair = hlFair(mids, cfg, m);
    ref = await bookView<bigint>(ctx, "refPrice", [BigInt(cfg.id)]);
    if (ref > 0n) {
      const diff = fair > ref ? fair - ref : ref - fair;
      if (diff * BPS > ref * BigInt(cfg.maxRefDeviationBps)) {
        await ctx.alerts.raise(`ref-deviation-${cfg.id}`, "Hyperliquid mid and HyperCore mark disagree; pulling quotes", {
          market: cfg.id,
          fair,
          ref,
        });
        return null;
      }
    }
  } else {
    const anchor = await stepAnchor(ctx, cfg.id, prev.midX18);
    fair = clampStep(anchor, await poolPx(ctx, cfg.pool!), m.maxStepBps);
  }

  // Inventory and limits.
  const [baseBal, quoteBal, baseLim, quoteLim, pendingDeposits] = await Promise.all([
    balanceOf(ctx, m.base, ctx.addrs.vault),
    balanceOf(ctx, m.quote, ctx.addrs.vault),
    assetLimits(ctx, m.base),
    assetLimits(ctx, m.quote),
    vaultView<bigint>(ctx, "pendingDepositAssets"),
  ]);
  const quoteLocked = quoteLim.reserve + (m.quote === ctx.addrs.usdc ? pendingDeposits : 0n);

  let netBase = baseBal;
  if (cfg.hedgeId !== undefined) {
    const [, , delta] = await hedgeDelta(ctx, cfg.hedgeId);
    netBase = -delta * 10n ** BigInt(Math.max(0, m.baseDec - 8)); // 1e8 units -> base raw
  }
  const skew = skewBps(netBase, cfg.maxNetBase, cfg.maxSkewBps);

  let gap: { elysiumX18: bigint; thresholdBps: number } | undefined;
  if (cfg.gap) {
    try {
      gap = { elysiumX18: await poolPx(ctx, cfg.gap), thresholdBps: cfg.gap.thresholdBps };
    } catch (e) {
      ctx.log.warn("gap pool read failed", { market: cfg.id, err: String(e) });
    }
  }

  const q =
    cfg.kind === "pool"
      ? buildSideQuote({ midX18: fair, minEdgeBps: m.minEdgeBps, halfSpreadBps: cfg.halfSpreadBps, skewBps: skew })
      : buildQuote({
          fairX18: fair,
          refX18: ref && ref > 0n ? ref : null,
          minEdgeBps: m.minEdgeBps,
          safetyBps: cfg.safetyBps,
          halfSpreadBps: cfg.halfSpreadBps,
          skewBps: skew,
          gap,
        });

  let exposureRoom: bigint | null = null;
  if (m.maxQuoteExposure > 0n) {
    const exp = await bookView<bigint>(ctx, "quoteExposure", [BigInt(cfg.id)]);
    exposureRoom = m.maxQuoteExposure - exp;
  }
  const s = sizes({
    bidX18: q.bidX18,
    quoteFree: quoteBal - quoteLocked,
    baseFree: baseBal - baseLim.reserve,
    baseRoom: baseLim.maxHold > 0n ? baseLim.maxHold - baseBal : null,
    exposureRoom,
    maxPerSide: cfg.maxPerSide,
  });

  return {
    update: {
      marketId: BigInt(cfg.id),
      midX18: q.midX18,
      bidBps: q.bidBps,
      askBps: q.askBps,
      bidSizeBase: s.bidSize,
      askSizeBase: s.askSize,
    },
    reads: refReads(m),
    kind: cfg.kind,
    info: { market: cfg.id, fair, ref, mid: q.midX18, bid: q.bidX18, ask: q.askX18, skew, gapSide: q.gapSide, ...s },
  };
}

export async function quoteOnce(ctx: Ctx): Promise<PlannedQuote[]> {
  const needsHl = ctx.cfg.markets.some((m) => m.kind === "hl");
  let mids: Record<string, string> = {};
  if (needsHl) {
    try {
      mids = await ctx.hl.allMids();
    } catch (e) {
      // No fair value: pull every Hyperliquid-priced market rather than leave old quotes standing.
      await ctx.alerts.raise("hl-down", "Hyperliquid mids unavailable; pulling quotes", { err: String(e) });
      await pull(ctx, ctx.cfg.markets.filter((m) => m.kind === "hl").map((m) => m.id));
      return [];
    }
  }

  const planned: PlannedQuote[] = [];
  const pulled: number[] = [];
  for (const cfg of ctx.cfg.markets) {
    try {
      const p = await planMarket(ctx, cfg, mids);
      if (p) planned.push(p);
      else pulled.push(cfg.id);
    } catch (e) {
      ctx.log.warn("could not plan market", { market: cfg.id, err: String(e) });
      pulled.push(cfg.id);
    }
  }
  if (pulled.length) await pull(ctx, pulled);
  if (!planned.length) return planned;

  for (const p of planned) ctx.log.info("quote", p.info);
  // Hyperliquid-priced markets go in one transaction; each keeper-priced market goes alone, so one rejected
  // post cannot take the others down.
  const groups: PlannedQuote[][] = [planned.filter((p) => p.kind === "hl"), ...planned.filter((p) => p.kind === "pool").map((p) => [p])];
  await Promise.all(
    groups.filter((g) => g.length).map(async (g) => {
      const data = encodeFunctionData({ abi: ballastBookAbi, functionName: "postQuotes", args: [g.map((p) => p.update) as any] });
      const manual = g.some((p) => p.reads === null) ? null : g.flatMap((p) => p.reads!);
      const reads = g[0].kind === "pool" ? "none" : manual === null ? "discover" : manual.length ? manual : "none";
      try {
        await ctx.quoter.send({ label: `postQuotes(${g.map((p) => p.update.marketId).join(",")})`, to: ctx.addrs.book, data, reads });
      } catch (e) {
        ctx.log.warn("postQuotes failed", { markets: g.map((p) => Number(p.update.marketId)), err: String(e).slice(0, 300) });
      }
    }),
  );
  return planned;
}

/** Sets both sides of the given markets to zero size (their last mid stays for NAV). */
export async function pull(ctx: Ctx, ids: number[]): Promise<void> {
  const live: number[] = [];
  for (const id of ids) {
    try {
      const q = await getQuote(ctx, id);
      if (q.bidSizeBase > 0n || q.askSizeBase > 0n) live.push(id);
    } catch {
      live.push(id);
    }
  }
  if (!live.length) return;
  const data = encodeFunctionData({
    abi: ballastBookAbi,
    functionName: "clearQuotes",
    args: [live.map((i) => BigInt(i))],
  });
  try {
    await ctx.quoter.send({ label: `clearQuotes(${live.join(",")})`, to: ctx.addrs.book, data, reads: "none" });
  } catch (e) {
    ctx.log.error("clearQuotes failed", { err: String(e).slice(0, 300) });
  }
}

export const NATIVE: Address = zeroAddress;

/** Hedge target, position and gap (1e8 units), with the vault's current non-NAV USDC and HYPE in transit. */
export async function hedgeDelta(ctx: Ctx, id: number): Promise<readonly [bigint, bigint, bigint]> {
  const [notNav, transit] = await Promise.all([vaultView<bigint>(ctx, "usdcNotNav"), vaultView<bigint>(ctx, "transitHype")]);
  return hedgerView<readonly [bigint, bigint, bigint]>(ctx, "hedgeDelta", [BigInt(id), ctx.addrs.core, notNav, ctx.addrs.usdc, transit]);
}
