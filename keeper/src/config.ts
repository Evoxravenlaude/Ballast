// Keeper configuration: endpoints and keys from the environment, strategy settings from a JSON file.
// Keys are read from the environment only and never written anywhere.

import { readFileSync } from "node:fs";
import { getAddress, type Address, type Hex } from "viem";

export type Network = "testnet" | "mainnet";

export const NETWORKS = {
  testnet: {
    chainId: 99801,
    rpc: "https://testnet-rpc.elysium.kinetiq.xyz",
    hlApi: "https://api.hyperliquid-testnet.xyz",
  },
  mainnet: {
    chainId: 99901,
    rpc: "https://rpc.elysium.kinetiq.xyz",
    hlApi: "https://api.hyperliquid.xyz",
  },
} as const;

export interface PoolSource {
  /** Uniswap v4 StateView on Elysium. */
  stateView: Address;
  poolId: Hex;
  /** true when the market's base token is the pool's currency0. */
  baseIsToken0: boolean;
}

export interface MarketCfg {
  id: number;
  /** "hl": fair value from Hyperliquid mids. "pool": keeper-priced from an Elysium pool. */
  kind: "hl" | "pool";
  /** Hyperliquid coin for the base (hl markets), e.g. "HYPE". */
  hlCoin?: string;
  /** Hyperliquid coin for the quote when it is not a USD stable, e.g. "HYPE". */
  hlQuoteCoin?: string;
  pool?: PoolSource;
  halfSpreadBps: number;
  safetyBps: number;
  maxSkewBps: number;
  /** Net base exposure (unhedged) at which skew is at its maximum, base raw units. */
  maxNetBase: bigint;
  /** Per-post size cap on each side, base raw units. */
  maxPerSide: bigint;
  /** Pull quotes when Hyperliquid's mid and the HyperCore mark disagree by more than this. */
  maxRefDeviationBps: number;
  /** Optional gap capture against another Elysium pool for the same pair. */
  gap?: PoolSource & { thresholdBps: number };
  /** Hedge id whose delta drives skew for this market, if any. */
  hedgeId?: number;
}

export interface KeeperConfig {
  network: Network;
  rpc: string;
  hlApi: string;
  vault: Address;
  quoterKey?: Hex;
  runnerKey?: Hex;
  dryRun: boolean;
  once: boolean;
  alertWebhook?: string;
  markets: MarketCfg[];
  hedges: number[];
  intervals: { quoteMs: number; hedgeMs: number; settleMs: number; watchMs: number };
  settleMaxItems: number;
  watch: { agentWarnDays: number; marginWarnRatio: number; transitWarnHours: number };
  gasHeadroomPct: number;
  fallbackGas: bigint;
}

function big(v: unknown, name: string): bigint {
  if (typeof v === "string" && /^\d+(e\d+)?$/.test(v)) {
    const [m, e = "0"] = v.split("e");
    return BigInt(m) * 10n ** BigInt(e);
  }
  if (typeof v === "number" && Number.isSafeInteger(v)) return BigInt(v);
  throw new Error(`${name}: expected an integer or "NeM" string, got ${JSON.stringify(v)}`);
}

function key(env: NodeJS.ProcessEnv, name: string): Hex | undefined {
  const v = env[name];
  if (!v) return undefined;
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new Error(`${name} is not a 32-byte hex private key`);
  return v as Hex;
}

export function loadConfig(argv: string[], env = process.env): KeeperConfig {
  const network = (env.NETWORK ?? "testnet") as Network;
  if (!(network in NETWORKS)) throw new Error(`NETWORK must be testnet or mainnet`);
  const file = env.KEEPER_CONFIG ?? "keeper.config.json";
  const raw = JSON.parse(readFileSync(file, "utf8"));
  const dryRun = argv.includes("--dry-run") || env.DRY_RUN === "1";
  const vault = env.VAULT ?? raw.vault;
  if (!vault) throw new Error("set VAULT (or vault in the config file)");

  const markets: MarketCfg[] = (raw.markets ?? []).map((m: any, i: number) => {
    if (m.kind !== "hl" && m.kind !== "pool") throw new Error(`markets[${i}].kind must be hl or pool`);
    if (m.kind === "hl" && !m.hlCoin) throw new Error(`markets[${i}] needs hlCoin`);
    if (m.kind === "pool" && !m.pool) throw new Error(`markets[${i}] needs pool`);
    return {
      id: m.id,
      kind: m.kind,
      hlCoin: m.hlCoin,
      hlQuoteCoin: m.hlQuoteCoin,
      pool: m.pool && { ...m.pool, stateView: getAddress(m.pool.stateView) },
      halfSpreadBps: m.halfSpreadBps ?? 10,
      safetyBps: m.safetyBps ?? 2,
      maxSkewBps: m.maxSkewBps ?? 10,
      maxNetBase: big(m.maxNetBase ?? "0", `markets[${i}].maxNetBase`),
      maxPerSide: big(m.maxPerSide, `markets[${i}].maxPerSide`),
      maxRefDeviationBps: m.maxRefDeviationBps ?? 50,
      gap: m.gap && { ...m.gap, stateView: getAddress(m.gap.stateView) },
      hedgeId: m.hedgeId,
    } satisfies MarketCfg;
  });

  const quoterKey = key(env, "QUOTER_KEY");
  const runnerKey = key(env, "RUNNER_KEY");
  if (!dryRun && !quoterKey) throw new Error("set QUOTER_KEY and RUNNER_KEY, or run with --dry-run");
  if (!dryRun && (!runnerKey || runnerKey.toLowerCase() === quoterKey!.toLowerCase())) {
    // A shared key would make quotes wait behind settle and hedge receipts and lapse.
    throw new Error("RUNNER_KEY must be set and differ from QUOTER_KEY");
  }

  return {
    network,
    rpc: env.ELYSIUM_RPC ?? NETWORKS[network].rpc,
    hlApi: env.HL_API ?? NETWORKS[network].hlApi,
    vault: getAddress(vault),
    quoterKey,
    runnerKey,
    dryRun,
    once: argv.includes("--once"),
    alertWebhook: env.ALERT_WEBHOOK_URL,
    markets,
    hedges: raw.hedges ?? [],
    intervals: { quoteMs: 800, hedgeMs: 2_000, settleMs: 60_000, watchMs: 60_000, ...(raw.intervals ?? {}) },
    settleMaxItems: raw.settleMaxItems ?? 25,
    watch: { agentWarnDays: 21, marginWarnRatio: 0.5, transitWarnHours: 36, ...(raw.watch ?? {}) },
    gasHeadroomPct: raw.gasHeadroomPct ?? 30,
    fallbackGas: big(raw.fallbackGas ?? "3000000", "fallbackGas"),
  };
}
