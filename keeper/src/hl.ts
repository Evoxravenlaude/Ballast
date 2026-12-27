// Minimal Hyperliquid info API client (read-only). The keeper never signs Hyperliquid actions: every HyperCore
// order goes through the vault contract and Kinetiq's EL1Write lane.

import type { Address } from "viem";

export interface MarginSummary {
  accountValue: string;
  totalMarginUsed: string;
  totalNtlPos: string;
}

export interface ClearinghouseState {
  marginSummary: MarginSummary;
  crossMaintenanceMarginUsed?: string;
  withdrawable: string;
  assetPositions: { position: { coin: string; szi: string } }[];
}

export interface ExtraAgent {
  name: string;
  address: Address;
  validUntil: number; // ms
}

export class Hyperliquid {
  constructor(
    private readonly api: string,
    private readonly timeoutMs = 3_000,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async info<T>(body: Record<string, unknown>): Promise<T> {
    const res = await this.fetchFn(`${this.api}/info`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`hyperliquid info ${body.type}: HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  /** Mid prices by coin, as decimal strings. */
  allMids(): Promise<Record<string, string>> {
    return this.info({ type: "allMids" });
  }

  clearinghouseState(user: Address): Promise<ClearinghouseState> {
    return this.info({ type: "clearinghouseState", user });
  }

  extraAgents(user: Address): Promise<ExtraAgent[]> {
    return this.info({ type: "extraAgents", user });
  }

  userRole(user: Address): Promise<{ role: string }> {
    return this.info({ type: "userRole", user });
  }
}

/** Soonest agent expiry in ms, or null when no agent is approved. */
export function soonestExpiry(agents: ExtraAgent[]): number | null {
  if (agents.length === 0) return null;
  return Math.min(...agents.map((a) => a.validUntil));
}

/** Share of account value used as margin (0 when the account is empty). */
export function marginRatio(s: ClearinghouseState): number {
  const v = Number(s.marginSummary.accountValue);
  const u = Number(s.marginSummary.totalMarginUsed);
  return v > 0 ? u / v : 0;
}
