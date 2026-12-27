import { describe, expect, it } from "vitest";
import { encodeAbiParameters } from "viem";
import { checkLimits, manualAccessList, readMarkPx, readPerpAssetInfo, PRECOMPILE } from "../src/accessList.js";

describe("manual access lists", () => {
  it("declares 32-byte reads at the precompile with abi.encode(input) as the key", () => {
    const list = manualAccessList([readMarkPx(159), readPerpAssetInfo(159), readMarkPx(159)]);
    expect(list).toHaveLength(2);
    const key = encodeAbiParameters([{ type: "uint32" }], [159]);
    expect(list[0].address.toLowerCase()).toBe(PRECOMPILE.MARK_PX);
    expect(list[0].storageKeys).toEqual([key]);
    expect(list[1].address.toLowerCase()).toBe(PRECOMPILE.PERP_ASSET_INFO);
  });

  it("refuses longer inputs rather than guess the chunked layout", () => {
    const input = encodeAbiParameters(
      [{ type: "address" }, { type: "uint32" }],
      ["0x000000000000000000000000000000000000c04e", 159],
    );
    expect(() => manualAccessList([{ precompile: PRECOMPILE.POSITION2, input }])).toThrow(/32-byte/);
  });

  it("enforces Elysium's per-transaction read limit", () => {
    const keys = Array.from({ length: 33 }, (_, i) => encodeAbiParameters([{ type: "uint32" }], [i]));
    expect(() => checkLimits([{ address: "0x0000000000000000000000000000000000000806", storageKeys: keys }])).toThrow(
      /max 32/,
    );
    expect(checkLimits([{ address: "0x0000000000000000000000000000000000000E15", storageKeys: [] }]).reads).toBe(0);
  });
});
