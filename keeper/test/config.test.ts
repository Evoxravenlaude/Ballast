import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("config", () => {
  it("loads the example config in dry-run mode without keys", () => {
    const cfg = loadConfig(["--dry-run"], {
      VAULT: "0x000000000000000000000000000000000000dEaD",
      KEEPER_CONFIG: "keeper.config.example.json",
    } as NodeJS.ProcessEnv);
    expect(cfg.network).toBe("testnet");
    expect(cfg.markets).toHaveLength(2);
    expect(cfg.markets[0].maxPerSide).toBe(50n * 10n ** 18n);
    expect(cfg.rpc).toContain("testnet-rpc.elysium");
  });

  it("refuses a shared quoter and runner key", () => {
    const k = "0x" + "11".repeat(32);
    expect(() =>
      loadConfig([], {
        VAULT: "0x000000000000000000000000000000000000dEaD",
        KEEPER_CONFIG: "keeper.config.example.json",
        QUOTER_KEY: k,
        RUNNER_KEY: k,
      } as NodeJS.ProcessEnv),
    ).toThrow(/RUNNER_KEY/);
  });

  it("refuses to run live without a quoter key", () => {
    expect(() =>
      loadConfig([], { VAULT: "0x000000000000000000000000000000000000dEaD", KEEPER_CONFIG: "keeper.config.example.json" } as NodeJS.ProcessEnv),
    ).toThrow(/QUOTER_KEY/);
  });
});
