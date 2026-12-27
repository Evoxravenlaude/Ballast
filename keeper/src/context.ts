// Shared keeper context and the on-chain reads the loops use. Plain `eth_call`s near the chain head read
// HyperCore without an access list (Kinetiq: within 4 blocks of head), so views like `refPrice`, `nav` and
// `hedgeDelta` work here directly.

import { erc20Abi, zeroAddress, type Address, type PublicClient } from "viem";
import { ballastBookAbi, ballastHedgerAbi, ballastHookAbi, ballastVaultAbi } from "./abi.js";
import type { KeeperConfig } from "./config.js";
import type { Hyperliquid } from "./hl.js";
import type { Alerts, Logger } from "./log.js";
import type { TxSender } from "./chain.js";

export interface Addresses {
  vault: Address;
  book: Address;
  hedger: Address;
  hook: Address;
  usdc: Address;
  core: Address;
}

export interface Ctx {
  cfg: KeeperConfig;
  pub: PublicClient;
  hl: Hyperliquid;
  log: Logger;
  alerts: Alerts;
  quoter: TxSender;
  runner: TxSender;
  addrs: Addresses;
}

export async function resolveAddresses(pub: PublicClient, vault: Address): Promise<Addresses> {
  const read = <T>(functionName: string): Promise<T> =>
    (pub.readContract as any)({ address: vault, abi: ballastVaultAbi, functionName }) as Promise<T>;
  const [book, hedger, hook, usdc, core] = await Promise.all([
    read<Address>("book"),
    read<Address>("hedger"),
    read<Address>("hook"),
    read<Address>("USDC"),
    read<Address>("coreAccount"),
  ]);
  return { vault, book, hedger, hook, usdc, core };
}

export interface MarketState {
  base: Address;
  quote: Address;
  baseDec: number;
  quoteDec: number;
  baseRef: number; // 0 NONE, 1 PERP, 2 SPOT
  baseRefIndex: number;
  quoteRef: number;
  quoteRefIndex: number;
  minEdgeBps: number;
  maxStepBps: number;
  feeBps: number;
  maxQuoteAgeMs: number;
  maxFillQuote: bigint;
  windowCapQuote: bigint;
  windowSecs: number;
  maxQuoteExposure: bigint;
  active: boolean;
}

export interface QuoteState {
  midX18: bigint;
  bidX18: bigint;
  askX18: bigint;
  bidSizeBase: bigint;
  askSizeBase: bigint;
  postedMs: bigint;
}

export async function getMarket(ctx: Ctx, id: number): Promise<MarketState> {
  return (await ctx.pub.readContract({
    address: ctx.addrs.book,
    abi: ballastBookAbi,
    functionName: "getMarket",
    args: [BigInt(id)],
  })) as unknown as MarketState;
}

export async function getQuote(ctx: Ctx, id: number): Promise<QuoteState> {
  const r = (await ctx.pub.readContract({
    address: ctx.addrs.book,
    abi: ballastBookAbi,
    functionName: "quotes",
    args: [BigInt(id)],
  })) as readonly [bigint, bigint, bigint, bigint, bigint, bigint];
  return { midX18: r[0], bidX18: r[1], askX18: r[2], bidSizeBase: r[3], askSizeBase: r[4], postedMs: r[5] };
}

export async function balanceOf(ctx: Ctx, token: Address, who: Address): Promise<bigint> {
  if (token === zeroAddress) return ctx.pub.getBalance({ address: who });
  return ctx.pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [who] });
}

export async function assetLimits(ctx: Ctx, token: Address): Promise<{ maxHold: bigint; reserve: bigint }> {
  const [maxHold, reserve] = (await ctx.pub.readContract({
    address: ctx.addrs.book,
    abi: ballastBookAbi,
    functionName: "assetLimits",
    args: [token],
  })) as readonly [bigint, bigint];
  return { maxHold, reserve };
}

export async function vaultView<T>(ctx: Ctx, functionName: string, args: unknown[] = []): Promise<T> {
  return (await (ctx.pub.readContract as any)({ address: ctx.addrs.vault, abi: ballastVaultAbi, functionName, args })) as T;
}

export async function bookView<T>(ctx: Ctx, functionName: string, args: unknown[] = []): Promise<T> {
  return (await (ctx.pub.readContract as any)({ address: ctx.addrs.book, abi: ballastBookAbi, functionName, args })) as T;
}

export async function hedgerView<T>(ctx: Ctx, functionName: string, args: unknown[] = []): Promise<T> {
  return (await (ctx.pub.readContract as any)({ address: ctx.addrs.hedger, abi: ballastHedgerAbi, functionName, args })) as T;
}

export async function hookView<T>(ctx: Ctx, functionName: string, args: unknown[] = []): Promise<T> {
  return (await (ctx.pub.readContract as any)({ address: ctx.addrs.hook, abi: ballastHookAbi, functionName, args })) as T;
}

export const stateViewAbi = [
  {
    type: "function",
    name: "getSlot0",
    stateMutability: "view",
    inputs: [{ name: "poolId", type: "bytes32" }],
    outputs: [
      { name: "sqrtPriceX96", type: "uint160" },
      { name: "tick", type: "int24" },
      { name: "protocolFee", type: "uint24" },
      { name: "lpFee", type: "uint24" },
    ],
  },
] as const;
