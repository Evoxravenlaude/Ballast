// Elysium clients and a transaction sender that handles EIP-2930 access lists, gas headroom, nonces and the
// sequencer's -32003 read-miss drops (1.5 s sender cooldown).

import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type AccessList,
  type Address,
  type Chain,
  type Hash,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { checkLimits, manualAccessList, type DeclaredRead } from "./accessList.js";
import type { Logger } from "./log.js";

export function elysiumChain(chainId: number, rpc: string): Chain {
  return defineChain({
    id: chainId,
    name: chainId === 99901 ? "Elysium" : "Elysium Testnet",
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrls: { default: { http: [rpc] } },
  });
}

export function publicClient(chain: Chain, rpc: string): PublicClient {
  return createPublicClient({ chain, transport: http(rpc, { timeout: 5_000, retryCount: 1 }) }) as PublicClient;
}

/** How a transaction's HyperCore reads are declared. */
export type Reads = "none" | "discover" | DeclaredRead[];

export interface SendRequest {
  label: string;
  to: Address;
  data: Hex;
  reads: Reads;
  value?: bigint;
  wait?: boolean;
}

export interface SenderOptions {
  dryRun: boolean;
  gasHeadroomPct: number;
  fallbackGas: bigint;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function isReadMiss(e: unknown): boolean {
  const s = String((e as any)?.details ?? (e as any)?.message ?? e);
  return s.includes("-32003") || (e as any)?.code === -32003 || (e as any)?.cause?.code === -32003;
}

export function isRevert(e: unknown): boolean {
  const s = String((e as any)?.shortMessage ?? (e as any)?.message ?? e).toLowerCase();
  return s.includes("revert") || s.includes("execution reverted");
}

export class TxSender {
  readonly account: PrivateKeyAccount | null;
  readonly address: Address;
  private readonly wallet: WalletClient | null;
  private nonce: number | null = null;
  private cooldownUntil = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly pub: PublicClient,
    private readonly chain: Chain,
    rpc: string,
    key: Hex | undefined,
    private readonly opts: SenderOptions,
    private readonly log: Logger,
    fallbackAddress: Address = "0x000000000000000000000000000000000000dEaD",
  ) {
    this.account = key ? privateKeyToAccount(key) : null;
    this.address = this.account?.address ?? fallbackAddress;
    this.wallet = this.account
      ? createWalletClient({ account: this.account, chain, transport: http(rpc, { timeout: 5_000 }) })
      : null;
  }

  /** Serialises sends from this key so nonces never collide. */
  send(req: SendRequest): Promise<Hash | null> {
    const p = this.queue.then(() => this.sendNow(req));
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async accessList(req: SendRequest): Promise<AccessList | undefined> {
    if (req.reads === "none") return undefined;
    try {
      const r = await this.pub.createAccessList({ account: this.address, to: req.to, data: req.data, value: req.value });
      checkLimits(r.accessList);
      return r.accessList;
    } catch (e) {
      if (req.reads === "discover") throw e;
      this.log.warn("access list discovery failed, declaring reads by hand", { label: req.label, err: String(e) });
      return manualAccessList(req.reads);
    }
  }

  private async sendNow(req: SendRequest): Promise<Hash | null> {
    const wait = this.cooldownUntil - Date.now();
    if (wait > 0) await sleep(wait);

    const accessList = await this.accessList(req);
    let gas: bigint;
    try {
      const est = await this.pub.estimateGas({
        account: this.address,
        to: req.to,
        data: req.data,
        value: req.value,
        accessList,
      });
      gas = (est * BigInt(100 + this.opts.gasHeadroomPct)) / 100n;
    } catch (e) {
      if (isRevert(e)) throw e; // the call would fail now; let the loop decide
      this.log.warn("gas estimate failed, using fallback gas", { label: req.label, err: String(e) });
      gas = this.opts.fallbackGas;
    }

    if (this.opts.dryRun || !this.wallet || !this.account) {
      this.log.info("dry-run tx", {
        label: req.label,
        to: req.to,
        bytes: (req.data.length - 2) / 2,
        gas: gas.toString(),
        accessList: accessList?.map((a) => ({ address: a.address, keys: a.storageKeys.length })),
      });
      return null;
    }

    if (this.nonce === null) {
      this.nonce = await this.pub.getTransactionCount({ address: this.address, blockTag: "pending" });
    }
    try {
      const hash = await this.wallet.sendTransaction({
        account: this.account,
        chain: this.chain,
        to: req.to,
        data: req.data,
        value: req.value,
        gas,
        accessList,
        nonce: this.nonce,
      });
      this.nonce += 1;
      this.log.info("sent", { label: req.label, hash });
      if (req.wait) {
        const rc = await this.pub.waitForTransactionReceipt({ hash, timeout: 30_000 });
        this.log.info("mined", { label: req.label, hash, status: rc.status, gasUsed: rc.gasUsed.toString() });
      }
      return hash;
    } catch (e) {
      this.nonce = null; // resync on the next send
      if (isReadMiss(e)) {
        // Dropped before execution, nonce unused. Kinetiq: wait >= 1.5 s with jitter before the next read tx.
        this.cooldownUntil = Date.now() + 1_500 + Math.floor(Math.random() * 500);
        this.log.warn("HyperCore read miss (-32003), cooling down", { label: req.label });
        return null;
      }
      throw e;
    }
  }
}
