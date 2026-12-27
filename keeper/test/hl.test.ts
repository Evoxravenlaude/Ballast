import { describe, expect, it } from "vitest";
import { Hyperliquid, marginRatio, soonestExpiry } from "../src/hl.js";

describe("Hyperliquid client", () => {
  it("posts info requests and parses mids", async () => {
    let body: any;
    const fake = (async (_url: string, init: any) => {
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ HYPE: "30.25" }), { status: 200 });
    }) as unknown as typeof fetch;
    const hl = new Hyperliquid("https://example.invalid", 1_000, fake);
    expect(await hl.allMids()).toEqual({ HYPE: "30.25" });
    expect(body).toEqual({ type: "allMids" });
  });

  it("finds the soonest agent expiry and the margin ratio", () => {
    expect(soonestExpiry([])).toBeNull();
    expect(
      soonestExpiry([
        { name: "a", address: "0x0000000000000000000000000000000000000001", validUntil: 20 },
        { name: "b", address: "0x0000000000000000000000000000000000000002", validUntil: 10 },
      ]),
    ).toBe(10);
    expect(
      marginRatio({
        marginSummary: { accountValue: "1000", totalMarginUsed: "250", totalNtlPos: "0" },
        withdrawable: "0",
        assetPositions: [],
      }),
    ).toBe(0.25);
  });
});
