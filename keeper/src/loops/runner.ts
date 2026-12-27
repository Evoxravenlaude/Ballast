// Hedger, settler and watchdog. `rebalanceHedge`, `settle` and `sweep` are permissionless on-chain; the keeper
// just calls them on time. The watchdog only reads and raises alerts.

import { encodeFunctionData } from "viem";
import { ballastVaultAbi } from "../abi.js";
import { isRevert } from "../chain.js";
import { getQuote, hedgerView, vaultView, type Ctx } from "../context.js";
import { hedgeDelta } from "./quoter.js";
import { marginRatio, soonestExpiry } from "../hl.js";

interface HedgeCfg {
  minSz1e8: bigint;
  cooldownMs: number;
  active: boolean;
  lastMs: bigint;
}

/** Cycles in a row each hedge has stayed outside its minimum size (orders expiring unsent show up here). */
const gapCycles = new Map<number, number>();

export async function hedgeOnce(ctx: Ctx): Promise<void> {
  for (const id of ctx.cfg.hedges) {
    try {
      const h = await hedgerView<HedgeCfg>(ctx, "getHedge", [BigInt(id)]);
      if (!h.active) continue;
      const [target, current, delta] = await hedgeDelta(ctx, id);
      const abs = delta < 0n ? -delta : delta;
      if (abs < h.minSz1e8) {
        gapCycles.set(id, 0);
        ctx.alerts.clear(`hedge-gap-${id}`);
        continue;
      }
      const n = (gapCycles.get(id) ?? 0) + 1;
      gapCycles.set(id, n);
      if (n >= 10) {
        await ctx.alerts.raise(`hedge-gap-${id}`, "hedge still off target after 10 cycles; orders may be expiring unsent (check agent, latency, deadline)", {
          id,
          target,
          current,
        });
      }
      if (h.lastMs > 0n && BigInt(Date.now()) < h.lastMs + BigInt(h.cooldownMs)) continue;
      ctx.log.info("hedge", { id, target, current, delta });
      const data = encodeFunctionData({ abi: ballastVaultAbi, functionName: "rebalanceHedge", args: [BigInt(id)] });
      await ctx.runner.send({ label: `rebalanceHedge(${id})`, to: ctx.addrs.vault, data, reads: "discover", wait: true });
    } catch (e) {
      if (isRevert(e)) ctx.log.info("hedge skipped", { id, reason: String((e as any)?.shortMessage ?? e).slice(0, 200) });
      else ctx.log.warn("hedge failed", { id, err: String(e).slice(0, 300) });
    }
  }
}

export async function settleOnce(ctx: Ctx): Promise<void> {
  const [depLen, depHead, wdLen, wdHead] = await vaultView<readonly [bigint, bigint, bigint, bigint]>(ctx, "queueLengths");
  if (depHead === depLen && wdHead === wdLen) return;
  if (await vaultView<boolean>(ctx, "transitOpen")) {
    ctx.log.info("settle waits: transit open");
    return;
  }
  // settle collects any hook claims itself, in the same transaction.
  const data = encodeFunctionData({
    abi: ballastVaultAbi,
    functionName: "settle",
    args: [BigInt(ctx.cfg.settleMaxItems)],
  });
  try {
    await ctx.runner.send({ label: "settle", to: ctx.addrs.vault, data, reads: "discover", wait: true });
  } catch (e) {
    const msg = String((e as any)?.shortMessage ?? e);
    if (msg.includes("StaleMid")) {
      await ctx.alerts.raise("stale-mid", "a long-tail mid is over an hour old while the vault holds that token; settlement waits for a fresh quote", {});
    } else if (msg.includes("PpsMoved")) {
      await ctx.alerts.raise("pps-moved", "share price moved past the circuit breaker; settlement stopped until the guardian checks and resets it", {});
    } else {
      ctx.log.warn("settle failed", { err: msg.slice(0, 300) });
    }
  }
}

export async function watchOnce(ctx: Ctx): Promise<void> {
  const core = ctx.addrs.core;
  const now = Date.now();

  try {
    const role = await ctx.hl.userRole(core);
    if (role.role !== "user") {
      await ctx.alerts.raise("core-role", `HyperCore role of the vault account is "${role.role}", expected "user"`, { core });
    }
    const agents = await ctx.hl.extraAgents(core);
    const exp = soonestExpiry(agents);
    if (exp === null) {
      await ctx.alerts.raise("no-agent", "no trading agent approved for the vault's HyperCore account", { core });
    } else {
      const days = (exp - now) / 86_400_000;
      if (days < ctx.cfg.watch.agentWarnDays) {
        await ctx.alerts.raise("agent-expiry", `trading agent expires in ${days.toFixed(1)} days; run rotateAndSync`, {
          core,
          validUntil: exp,
        });
      }
    }
    const ch = await ctx.hl.clearinghouseState(core);
    const r = marginRatio(ch);
    if (r > ctx.cfg.watch.marginWarnRatio) {
      await ctx.alerts.raise("margin", `margin use ${(r * 100).toFixed(1)}% of account value`, {
        accountValue: ch.marginSummary.accountValue,
        marginUsed: ch.marginSummary.totalMarginUsed,
      });
    }
  } catch (e) {
    ctx.log.warn("hyperliquid checks failed", { err: String(e).slice(0, 200) });
  }

  try {
    if (await vaultView<boolean>(ctx, "transitOpen")) {
      const opened = Number(await vaultView<bigint>(ctx, "transitOpenedAt")) * 1_000;
      const hours = (now - opened) / 3_600_000;
      if (hours > ctx.cfg.watch.transitWarnHours) {
        await ctx.alerts.raise("transit", `transit open for ${hours.toFixed(1)} h; settlement is paused`, {});
      }
    }
    for (const m of ctx.cfg.markets) {
      const q = await getQuote(ctx, m.id);
      const live = q.bidSizeBase > 0n || q.askSizeBase > 0n;
      if (live && q.postedMs > 0n && now - Number(q.postedMs) > 15_000) {
        await ctx.alerts.raise(`stale-${m.id}`, "quotes have not been refreshed for 15 s", { market: m.id });
      }
    }
    const nav = await vaultView<bigint>(ctx, "nav");
    ctx.log.info("nav", { nav });
  } catch (e) {
    ctx.log.warn("vault checks failed", { err: String(e).slice(0, 200) });
  }
}
