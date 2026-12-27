// Ballast keeper entry point.
//   npm start                 run all loops
//   npm run dry               run all loops, print transactions instead of sending
//   npm run once              one pass of every loop, dry-run

import { loadConfig, NETWORKS } from "./config.js";
import { elysiumChain, publicClient, TxSender } from "./chain.js";
import { resolveAddresses, type Ctx } from "./context.js";
import { Hyperliquid } from "./hl.js";
import { Alerts, logger } from "./log.js";
import { pull, quoteOnce } from "./loops/quoter.js";
import { hedgeOnce, settleOnce, watchOnce } from "./loops/runner.js";

function every(name: string, ms: number, fn: () => Promise<unknown>, stop: { v: boolean }) {
  const run = async () => {
    while (!stop.v) {
      const t0 = Date.now();
      try {
        await fn();
      } catch (e) {
        logger.error(`${name} loop error`, { err: String(e).slice(0, 300) });
      }
      const wait = Math.max(0, ms - (Date.now() - t0));
      await new Promise((r) => setTimeout(r, wait));
    }
  };
  return run();
}

async function main() {
  const cfg = loadConfig(process.argv.slice(2));
  const chain = elysiumChain(NETWORKS[cfg.network].chainId, cfg.rpc);
  const pub = publicClient(chain, cfg.rpc);
  const chainId = await pub.getChainId();
  if (chainId !== chain.id) throw new Error(`RPC is chain ${chainId}, expected ${chain.id} (${cfg.network})`);

  const opts = { dryRun: cfg.dryRun, gasHeadroomPct: cfg.gasHeadroomPct, fallbackGas: cfg.fallbackGas };
  const quoter = new TxSender(pub, chain, cfg.rpc, cfg.quoterKey, opts, logger);
  const runner =
    cfg.runnerKey && cfg.runnerKey !== cfg.quoterKey
      ? new TxSender(pub, chain, cfg.rpc, cfg.runnerKey, opts, logger)
      : quoter;

  const ctx: Ctx = {
    cfg,
    pub,
    hl: new Hyperliquid(cfg.hlApi),
    log: logger,
    alerts: new Alerts(logger, cfg.alertWebhook),
    quoter,
    runner,
    addrs: await resolveAddresses(pub, cfg.vault),
  };
  logger.info("keeper starting", {
    network: cfg.network,
    dryRun: cfg.dryRun,
    quoter: quoter.address,
    runner: runner.address,
    ...ctx.addrs,
  });

  if (cfg.once) {
    await quoteOnce(ctx);
    await hedgeOnce(ctx);
    await settleOnce(ctx);
    await watchOnce(ctx);
    return;
  }

  const stop = { v: false };
  const shutdown = async (sig: string) => {
    if (stop.v) return;
    stop.v = true;
    logger.warn("shutting down, pulling quotes", { sig });
    await pull(ctx, cfg.markets.map((m) => m.id));
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await Promise.all([
    every("quote", cfg.intervals.quoteMs, () => quoteOnce(ctx), stop),
    every("hedge", cfg.intervals.hedgeMs, () => hedgeOnce(ctx), stop),
    every("settle", cfg.intervals.settleMs, () => settleOnce(ctx), stop),
    every("watch", cfg.intervals.watchMs, () => watchOnce(ctx), stop),
  ]);
}

main().catch((e) => {
  logger.error("fatal", { err: String(e) });
  process.exit(1);
});
