import { describe, expect, it } from "vitest";
import {
  buildQuote,
  buildSideQuote,
  clampStep,
  contractSides,
  edgeLimits,
  pxX18,
  pxX18FromSqrt,
  sizes,
  skewBps,
  usdTo1e8,
  BPS,
} from "../src/pricing.js";

// Small deterministic PRNG so the property checks are repeatable.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("units", () => {
  it("parses Hyperliquid prices without float error", () => {
    expect(usdTo1e8("30")).toBe(3_000_000_000n);
    expect(usdTo1e8("30.1234")).toBe(3_012_340_000n);
    expect(usdTo1e8("0.000123456789")).toBe(12_345n);
    expect(() => usdTo1e8("1e5")).toThrow();
  });

  it("matches the contract's reference price for HYPE/USDC", () => {
    // BallastBook._refX18: baseUsd * 10^quoteDec * 1e18 / (quoteUsd * 10^baseDec)
    expect(pxX18(3_000_000_000n, 100_000_000n, 18, 6)).toBe(30_000_000n);
  });

  it("reads a v4 pool price both ways round", () => {
    const one = 1n << 96n;
    expect(pxX18FromSqrt(one, true)).toBe(10n ** 18n);
    expect(pxX18FromSqrt(one * 2n, true)).toBe(4n * 10n ** 18n);
    expect(pxX18FromSqrt(one * 2n, false)).toBe(10n ** 18n / 4n);
  });
});

describe("buildQuote", () => {
  it("never posts a bid or ask the contract would reject (HyperCore-priced)", () => {
    const r = rng(7);
    for (let i = 0; i < 5_000; i++) {
      const ref = 10_000_000n + BigInt(Math.floor(r() * 90_000_000));
      const fair = (ref * BigInt(9_900 + Math.floor(r() * 200))) / BPS; // fair within +-1% of the mark
      const minEdge = 1 + Math.floor(r() * 20);
      const q = buildQuote({
        fairX18: fair,
        refX18: ref,
        minEdgeBps: minEdge,
        safetyBps: Math.floor(r() * 5),
        halfSpreadBps: Math.floor(r() * 30),
        skewBps: Math.floor(r() * 40) - 20,
        gap: r() < 0.3 ? { elysiumX18: (fair * BigInt(9_800 + Math.floor(r() * 400))) / BPS, thresholdBps: 10 } : undefined,
      });
      const { bid, ask } = contractSides(q.midX18, q.bidBps, q.askBps);
      const lim = edgeLimits(ref, minEdge);
      expect(bid).toBeLessThanOrEqual(lim.bidMax);
      expect(ask).toBeGreaterThanOrEqual(lim.askMin);
      expect(ask).toBeGreaterThan(bid);
      expect(bid).toBe(q.bidX18);
      expect(ask).toBe(q.askX18);
    }
  });

  it("keeps keeper-priced markets at least minEdge from mid", () => {
    const q = buildQuote({ fairX18: 10n ** 15n, refX18: null, minEdgeBps: 30, safetyBps: 0, halfSpreadBps: 5, skewBps: 0 });
    expect(q.bidBps).toBeGreaterThanOrEqual(30);
    expect(q.askBps).toBeGreaterThanOrEqual(30);
  });

  it("leans to sell when long", () => {
    const base = { fairX18: 30_000_000n, refX18: 30_000_000n, minEdgeBps: 3, safetyBps: 1, halfSpreadBps: 10 };
    const flat = buildQuote({ ...base, skewBps: 0 });
    const long = buildQuote({ ...base, skewBps: 5 });
    expect(long.askX18).toBeLessThan(flat.askX18);
  });

  it("bids at the legal limit when Elysium trades below Hyperliquid", () => {
    const ref = 30_000_000n;
    const q = buildQuote({
      fairX18: ref,
      refX18: ref,
      minEdgeBps: 3,
      safetyBps: 1,
      halfSpreadBps: 20,
      skewBps: 0,
      gap: { elysiumX18: (ref * 9_950n) / BPS, thresholdBps: 15 },
    });
    expect(q.gapSide).toBe("bid");
    const lim = edgeLimits(ref, 4);
    expect(lim.bidMax - q.bidX18).toBeLessThan(ref / 10_000n); // within 1 bp of the limit
  });
});

describe("clampStep", () => {
  it("stays inside the contract's step check", () => {
    const r = rng(11);
    for (let i = 0; i < 2_000; i++) {
      const prev = 10n ** 12n + BigInt(Math.floor(r() * 1e15));
      const next = (prev * BigInt(5_000 + Math.floor(r() * 10_000))) / BPS;
      const step = 50 + Math.floor(r() * 500);
      const out = clampStep(prev, next, step);
      const diff = out > prev ? out - prev : prev - out;
      expect(diff * BPS).toBeLessThanOrEqual(prev * BigInt(step)); // BallastBook: diff * BPS <= prev * maxStep
    }
  });
});

describe("sizes and skew", () => {
  it("caps the bid by free quote, base room and exposure room", () => {
    const s = sizes({
      bidX18: 30_000_000n,
      quoteFree: 3_000_000_000n, // 3,000 USDC
      baseFree: 5n * 10n ** 18n,
      baseRoom: 50n * 10n ** 18n,
      exposureRoom: 1_500_000_000n,
      maxPerSide: 1_000n * 10n ** 18n,
    });
    expect(s.bidSize).toBe(50n * 10n ** 18n); // exposure: 1,500 USDC / $30
    expect(s.askSize).toBe(5n * 10n ** 18n);
  });

  it("scales skew with net exposure and clamps it", () => {
    expect(skewBps(50n, 100n, 10)).toBe(5);
    expect(skewBps(-500n, 100n, 10)).toBe(-10);
    expect(skewBps(1n, 0n, 10)).toBe(0);
  });
});

describe("keeper-priced quotes (audit M-05)", () => {
  it("never moves the mid past the step, whatever the skew", () => {
    const r = rng(23);
    for (let i = 0; i < 3_000; i++) {
      const anchor = 10n ** 14n + BigInt(Math.floor(r() * 1e16));
      const pool = (anchor * BigInt(7_000 + Math.floor(r() * 6_000))) / BPS; // pool -30% .. +30%
      const step = 100 + Math.floor(r() * 400);
      const mid = clampStep(anchor, pool, step);
      const q = buildSideQuote({ midX18: mid, minEdgeBps: 30, halfSpreadBps: 60, skewBps: Math.floor(r() * 120) - 60 });
      const diff = q.midX18 > anchor ? q.midX18 - anchor : anchor - q.midX18;
      expect(diff * BPS).toBeLessThanOrEqual(anchor * BigInt(step));
      expect(q.bidBps).toBeGreaterThanOrEqual(30);
      expect(q.askBps).toBeGreaterThanOrEqual(30);
    }
  });
});
