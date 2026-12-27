// JSON-lines logging and alerts. Alerts go to stdout and, if ALERT_WEBHOOK_URL is set, to that URL as JSON.
// The same alert key is sent at most once per cooldown window.

export interface Logger {
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
  error(msg: string, data?: Record<string, unknown>): void;
}

function line(level: string, msg: string, data?: Record<string, unknown>) {
  const out = { t: new Date().toISOString(), level, msg, ...(data ?? {}) };
  const s = JSON.stringify(out, (_, v) => (typeof v === "bigint" ? v.toString() : v));
  (level === "error" ? console.error : console.log)(s);
}

export const logger: Logger = {
  info: (m, d) => line("info", m, d),
  warn: (m, d) => line("warn", m, d),
  error: (m, d) => line("error", m, d),
};

export class Alerts {
  private last = new Map<string, number>();

  constructor(
    private readonly log: Logger,
    private readonly webhook?: string,
    private readonly cooldownMs = 30 * 60_000,
  ) {}

  async raise(key: string, msg: string, data?: Record<string, unknown>): Promise<void> {
    const now = Date.now();
    const prev = this.last.get(key) ?? 0;
    if (now - prev < this.cooldownMs) return;
    this.last.set(key, now);
    this.log.error(`ALERT ${key}: ${msg}`, data);
    if (!this.webhook) return;
    try {
      await fetch(this.webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, msg, data }, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
        signal: AbortSignal.timeout(3_000),
      });
    } catch (e) {
      this.log.warn("alert webhook failed", { err: String(e) });
    }
  }

  clear(key: string): void {
    this.last.delete(key);
  }
}
