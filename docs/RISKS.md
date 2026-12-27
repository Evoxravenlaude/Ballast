# Ballast: risks

Plain list of what can go wrong, for the team and for anyone reading the risk board. Nothing here is a promise of returns.

## Platform
- **Alpha infrastructure.** Kinetiq's HyperCore reads and writes are live in alpha on Elysium testnet only (since 24 Dec 2026) and are unaudited. Mainnet addresses are pending.
- **Trusted HyperCore data.** Reads are snapshots signed off by Elysium's single sequencer, 150 to 350 ms old, not proofs. A wrong or late snapshot could misprice a quote check, a hedge or NAV. Bounds: quotes must sit `minEdge` away from the mark, hedges are size-capped and rate-limited, everything stops when data is not live.
- **Single sequencer.** Elysium orders transactions by priority fee with one sequencer and no public mempool. If it stops, the vault stops.
- **Slow exits from Elysium.** Moving funds from Elysium to HyperEVM takes about a day on mainnet. Withdrawals wait while funds are on HyperCore.

## Strategy
- **One-sided hedge on launchpad tokens.** Tokens without a Hyperliquid perp cannot be hedged. The vault can lose up to its exposure cap on each, and NAV values them at the keeper's own mid less a haircut.
- **Hedge lag.** Hedges follow inventory with a cooldown. A fast move between a fill and its hedge is a loss.
- **HyperCore margin.** The perp account can be liquidated if margin runs low. Keep leverage low (1 to 3x) and watch the alert.
- **Funding and fees.** Holding short perps pays or earns funding; every hedge pays HyperCore fees.
- **Competition.** Tangent already runs a hedged market maker on Elysium mainnet with tighter integration. Flow may be thin.

## Code and operations
- **Unaudited contracts.** AI agents reviewed them in four rounds (see AUDIT.md); that is not a professional audit.
- **Keeper key.** The quoter key can post bad quotes within the book's rules. It cannot move funds directly, but a pushed long-tail price can shift value between depositors (bounded by the step limit per minute, the cost cap in NAV and the 3% settlement breaker). The guardian can stop quoting at once.
- **Timelock powers.** The owner (a timelock run by the team multisig) can list markets and assets, change caps, fees and hedge settings, name the quoter and the hook, and migrate the CoreAccount's shard key. Some of those could cost depositors money. Changes wait out the delay and are public, and the guardian can pause meanwhile.
- **HyperEVM ops owner.** If the CoreAccount keeps a HyperEVM owner, it can move money off HyperCore without the vault seeing it. The runbook recommends running with none.
- **Circuit breaker.** Settlement stops when the share price moves more than 3% from its anchor (which rolls at most once a day), until the guardian checks it. Withdrawals wait in the meantime. Slow drift of up to 3% a day is not caught.
- **Long-tail prices.** A leaked quoter key can push a long-tail price down by the step limit each minute, which could let a depositor buy in cheaper, by at most the long-tail stock's value. Settlement waits whenever a long-tail price the vault depends on is over an hour old.
- **Rallies stop settlement too.** If a long-tail token the vault holds jumps, the 3% breaker can stop settlement until the guardian checks it.
- **Long-tail stock is charged to new depositors at mid.** That stops people buying in cheap, but if the keeper's mid is too high, new depositors overpay (up to what the 3% breaker allows).
- **Agent expiry.** If the trading agent expires, hedge orders stop executing. The watchdog alerts 21 days ahead.
- **Token types.** Fee-on-transfer, rebasing and transfer-blocking tokens must not be listed. One that refuses transfers to the vault would block settlement until the hook is cleared through the timelock. (USDC blocklisting of a withdrawer is handled.)
- **HYPE for gas.** HYPE sent to the CoreAccount for fees leaves NAV and the hedge once transit closes.
- **Read limit.** At most 32 HyperCore reads per transaction. The book refuses config above 26 reads for NAV, and assets cannot be removed once listed.
- **Caps.** The hourly cap is a fixed window (up to twice the cap can trade around a boundary), and the per-swap cap can be split across swaps.
- **Owed payouts.** A withdrawer whose payout failed can claim it to another address, which matters if USDC blocklisted them.
