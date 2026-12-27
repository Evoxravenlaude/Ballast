// EIP-2930 access lists for transactions that read HyperCore on Elysium.
//
// Primary path: `eth_createAccessList` on the exact transaction (needs an RPC node with a HyperCore source).
// Fallback: declare reads by hand. Kinetiq documents the manual key for 32-byte inputs (`abi.encode(input)` at the
// precompile address). Longer inputs use chunked keys at 0x...E16 whose layout is not documented, so the fallback
// refuses them instead of guessing. Quotes for HyperCore-priced markets only need 32-byte reads (markPx and
// perpAssetInfo), so quoting keeps working on a node without a HyperCore source; settle and hedge do not.

import { encodeAbiParameters, getAddress, type AccessList, type Address, type Hex } from "viem";

export const PRECOMPILE = {
  POSITION2: "0x0000000000000000000000000000000000000813",
  SPOT_BALANCE: "0x0000000000000000000000000000000000000801",
  MARK_PX: "0x0000000000000000000000000000000000000806",
  SPOT_PX: "0x0000000000000000000000000000000000000808",
  PERP_ASSET_INFO: "0x000000000000000000000000000000000000080a",
  SPOT_INFO: "0x000000000000000000000000000000000000080b",
  TOKEN_INFO: "0x000000000000000000000000000000000000080c",
  ACCOUNT_MARGIN_SUMMARY: "0x000000000000000000000000000000000000080f",
} as const satisfies Record<string, Address>;

/** Heavy reads (max 8 per tx, plain-EOA sender only). */
const HEAVY = new Set(["0x804", "0x80d"].map((a) => a));

export const LIMITS = { slots: 256, reads: 32, heavyReads: 8 } as const;

export interface DeclaredRead {
  precompile: Address;
  /** ABI-encoded input exactly as the contract passes it. */
  input: Hex;
}

export function readMarkPx(perp: number): DeclaredRead {
  return { precompile: PRECOMPILE.MARK_PX, input: encodeAbiParameters([{ type: "uint32" }], [perp]) };
}

export function readPerpAssetInfo(perp: number): DeclaredRead {
  return { precompile: PRECOMPILE.PERP_ASSET_INFO, input: encodeAbiParameters([{ type: "uint32" }], [perp]) };
}

/** Builds a manual access list. Throws for inputs that are not exactly 32 bytes. */
export function manualAccessList(reads: DeclaredRead[]): AccessList {
  const byAddr = new Map<Address, Set<Hex>>();
  for (const r of reads) {
    const hexLen = (r.input.length - 2) / 2;
    if (hexLen !== 32) {
      throw new Error(`manual access list supports 32-byte inputs only (${r.precompile} has ${hexLen} bytes)`);
    }
    const addr = getAddress(r.precompile);
    if (!byAddr.has(addr)) byAddr.set(addr, new Set());
    byAddr.get(addr)!.add(r.input.toLowerCase() as Hex);
  }
  const list: AccessList = [...byAddr.entries()].map(([address, keys]) => ({ address, storageKeys: [...keys] }));
  checkLimits(list);
  return list;
}

/** Checks Elysium's per-transaction limits on a discovered or manual list. */
export function checkLimits(list: AccessList): { slots: number; reads: number; heavy: number } {
  let slots = 0;
  let reads = 0;
  let heavy = 0;
  for (const e of list) {
    slots += e.storageKeys.length;
    const a = BigInt(e.address);
    const isRead = (a >= 0x800n && a <= 0x814n && a !== 0x809n) || (a >= 0x8efn && a <= 0x8ffn);
    if (isRead) {
      reads += e.storageKeys.length;
      const short = "0x" + a.toString(16);
      if (HEAVY.has(short) || (a >= 0x8efn && a <= 0x8ffn)) heavy += e.storageKeys.length;
    }
  }
  if (slots > LIMITS.slots) throw new Error(`access list has ${slots} slots (max ${LIMITS.slots})`);
  if (reads > LIMITS.reads) throw new Error(`access list declares ${reads} reads (max ${LIMITS.reads})`);
  if (heavy > LIMITS.heavyReads) throw new Error(`access list declares ${heavy} heavy reads (max ${LIMITS.heavyReads})`);
  return { slots, reads, heavy };
}
