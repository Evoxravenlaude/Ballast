# Ballast: design

Ballast is a working name. It is a vault on Elysium that makes markets in HYPE-paired tokens and hedges what it holds with perps on Hyperliquid. Anyone can deposit USDC and receive shares. The vault earns the spread and fees on trades it fills, and keeps its price risk small by holding an opposite perp position on HyperCore.

Status: testnet build. Kinetiq's HyperCore reads and writes (EL1Read and EL1Write) went live in alpha on Elysium testnet on 24 Dec 2026. Mainnet addresses for the factories they need are still marked pending. Nothing here is audited.

## 1. What shaped the design

Four facts about Elysium decide almost everything.

1. **A transaction can read HyperCore only if it lists the reads up front** in an EIP-2930 access list. Routers and wallets do not do that. So a swap must never read HyperCore, or every router trade would fail.
2. **HyperCore data on Elysium is a snapshot signed off by the sequencer, 150 to 350 ms old.** It is not proven. The vault treats it as good enough for prices and NAV, but bounds every decision so a bad read cannot do much damage.
3. **Orders to HyperCore are fire-and-forget.** The vault emits an order and an off-chain agent executes it. The vault learns the result only by reading its position later.
4. **Money moves slowly between chains.** Elysium to HyperEVM goes through the Arbitrum Outbox (about a day on mainnet). HyperCore to Elysium is quick if the HyperEVM side triggers it.

## 2. The pieces

| Contract | Holds funds | Job |
|---|---|---|
| `BallastVault` | Yes | Shares, deposits and withdrawals, swaps, hedge orders, moving money to its own HyperCore account |
| `BallastBook` | No | Markets, quotes, price checks, fill limits, NAV maths |
| `BallastHedger` | No | Hedge settings and the maths for the next perp order |
| `BallastHook` | No (briefly, during a swap) | Uniswap v4 hook so existing routers reach the vault's quotes |
| `CoreAccount` (Kinetiq) | Yes, on HyperEVM and HyperCore | The vault's own HyperCore account, controlled from Elysium |

The vault was split into three contracts only to stay under the 24 KB contract size limit. The book and hedger point at the vault and the vault checks them in its constructor, so they cannot be swapped out later.

### Roles

| Role | Who | Can | Cannot |
|---|---|---|---|
| Owner | Timelock (2-day delay by default); the team multisig proposes and executes | List markets and assets, set caps, fees, hedge settings and roles, name the quoter and the hook, migrate the CoreAccount's shard key, renounce its HyperEVM owner | Skip the delay |
| Quoter | Keeper key | Post and pull quotes, within the book's rules | Move funds directly |
| Operator | Keeper or ops key | Move USD between HyperCore spot and perp; send USDC or HYPE to the vault's own CoreAccount; bridge HYPE or USDC from there into HyperCore; open transit, and close it once NAV is back within 0.25% | Move money off HyperCore; send funds anywhere else |
| Guardian | Ops multisig | Pause swaps and deposits; pause and restart settlement; stop quoting and pull quotes; bridge HYPE or USDC out of HyperCore and back to the vault; rotate the trading agent; close transit; set the share-price anchor after checking it | Unpause swaps or deposits, or restart quoting (owner only) |
| Anyone | | Settle the queue, rebalance the hedge, sweep hook claims | |

Vault funds leave through code only to: a trader (swap output), a withdrawer (settlement or `claimOwed`), the treasury (its share of fees, at most 50%), or the vault's own CoreAccount.

The owner is trusted. Through the timelock it could list a worthless token, appoint its own quoter, or point the vault at a new hook, and those can cost depositors money. The protection is that every such change is public for the delay before it can run, and the guardian can pause in the meantime. Withdrawals can be slow while funds sit on HyperCore, so the delay should stay long.

## 3. How it works

### Quoting
The keeper reads the Hyperliquid mid, the vault's inventory and its hedge, and posts a bid and ask for each market in one transaction, with an access list. For markets that have a HyperCore price, the book reads the live HyperCore mark and refuses any bid above `mark x (1 - minEdge)` or ask below `mark x (1 + minEdge)`. So every fill is at least `minEdge` better than HyperCore's own price for the vault. Quotes expire after `maxQuoteAgeMs` (2 to 3 seconds), so a keeper that stops cannot leave old prices standing.

Markets without a HyperCore price (most launchpad tokens) are priced by the keeper from Elysium pools. The book limits them instead: within each minute (`stepWindowSecs`) the mid can move at most `maxStepBps` from where the minute started, each side must be at least `minEdge` from mid, and the vault can pay out at most `maxQuoteExposure` of quote currency in net for that token. Markets priced from a HyperCore spot price must also have exposure and window caps, since a thin spot book can be pushed. The guardian can stop all quoting at once.

### Swapping
There are two ways in, both at the stored quote, with no HyperCore read:
- `swap` on the vault, for anyone who calls it directly.
- The Uniswap v4 hook, for routers. The hook's `beforeSwap` prices the trade from the vault's quote and returns a delta that fills all of it, so the pool's own curve is never used and nobody can add liquidity to it. If the PoolManager does not hold enough of the input token to hand it over at once (a token with no other v4 pool, say), the hook takes a claim instead, and `sweepAll` collects it after the router pays. `settle` calls `sweepAll` itself first.

Every fill checks: the quote is fresh, the size left on that side, the per-swap cap, the rolling hourly cap, the net exposure cap, the vault's reserve of the output token, and the maximum it may hold of the input token. Queued deposits and owed payouts are never used as trading liquidity. Tokens that take a fee on transfer are refused.

### Hedging
`rebalanceHedge` (anyone may call it, the keeper does) works out what the vault holds of the hedged asset (including HYPE on its way to HyperCore), sets a target perp position of minus that amount times the hedge ratio, reads the current position on HyperCore, and sends one IOC limit order toward the target at mark plus or minus a slippage limit, rounded to valid lot and tick sizes. Each order carries a deadline of half the cooldown, so if Kinetiq's enclave is slow the order is dropped rather than landing late. A cooldown in time and a gap in HyperCore blocks make sure the last order shows up in the position before the next one goes out, so it cannot double-hedge. The order is reduce-only when it only shrinks a position.

### Deposits and withdrawals
Both go into a queue and settle together at a NAV read from HyperCore in the settling transaction. Withdrawals are paid at the cautious NAV (section 4). Deposits are charged at NAV with stock at its plain mid price, so nobody can buy shares for less than the vault can sell its stock for. With only HYPE and USDC in the vault the two are the same. Anyone can call `settle`. Deposits are priced at that moment's NAV, not the NAV when the request was made. A request can be cancelled only after `cancelDelaySecs` (1 day by default), so nobody holds a free option on NAV. Withdrawals are paid in order; if there is not enough free USDC on Elysium, the queue waits while the keeper frees some. If a payout transfer fails (a blocked address, say), that USDC is set aside for the withdrawer to claim to another address, and the queue moves on.

`settle` has a circuit breaker: if NAV per share (stock at its plain mid) is more than 3% away from its anchor, it stops until the guardian checks why and sets a new anchor (`resetPpsAnchor`, with the price they checked). When withdrawals leave their small markdown behind, the anchor moves with it, so ordinary withdrawals never trip it. The anchor rolls forward on its own at most once a day, so small steps cannot add up faster than 3% a day. A hedged vault's share price moves slowly, so a jump usually means money is somewhere NAV cannot see, or a price is wrong. The guardian can also pause and restart settlement directly.

### Moving money to and from HyperCore
Any call that sends money across (`sendUsdcToCore`, `sendHypeToCore`, or a bridging call to the CoreAccount) opens a "transit" by itself. While transit is open, settlement stops, so NAV never misses money that is between chains. When the operator opened it, NAV per share (stock at its plain mid) at that moment is recorded and the operator can close transit once it is back within 0.25%, which shows the money has landed. Moves less than a day apart keep the higher starting point, so small shortfalls cannot add up. Money leaving HyperCore can only be moved by the guardian or owner, and then only they can close transit, because that money leaves NAV only when the Outbox message runs, which can be much later. `sendHypeToCore` is meant for the CoreAccount's gas on HyperEVM: that HYPE leaves NAV and the hedge once transit closes. USDC goes to the vault's CoreAccount on HyperEVM through the Arbitrum gateway; then the CoreAccount bridges it into HyperCore. Coming back, the CoreAccount bridges out of HyperCore and sends it on to the vault on Elysium.

Every call the vault sends to its CoreAccount is checked argument by argument and by role (`BallastBook.checkDispatch`): only HYPE and USDC may be bridged, only to or from the HyperCore balances NAV reads, retryable fees are capped, ERC-20 refunds go to one fixed address, and ownership can only be renounced. The recommended setup runs the CoreAccount with no HyperEVM owner at all (Kinetiq's Elysium-only mode), so nothing can move money off HyperCore without the vault knowing. The cost is speed: on mainnet each Outbox call takes about a day.

## 4. NAV

NAV (in USDC) = vault balances on Elysium (minus queued deposits and owed payouts) + HyperCore perp account value + HyperCore spot balances.

- HYPE and any token with a HyperCore price are valued at the HyperCore price.
- Keeper-priced tokens count only what the vault bought through fills (never tokens sent to it), at its own last quote mid less a small haircut (never more than the market's smallest edge, so selling to the vault cannot lower its value), and never more than what the stock still held cost. A mid older than an hour shows as zero in views, and `settle` waits for a fresh one rather than settle at zero, unless the leftover cost under 1 USDC or the guardian has written the token off (`writeOff`). This is the weakest part of NAV and is why those markets have tight caps.
- NAV reads HyperCore, so `settle` needs an access list. A near-head `eth_call` of `nav()` works without one, which is what the vault page uses.

## 5. Markets

1. **HYPE/USDC first.** HYPE has a deep HyperCore perp, so the hedge is close to complete.
2. **Tokens with a Hyperliquid perp.** Same model: HyperCore-priced, fully hedged.
3. **HYPE-paired launchpad tokens.** Most have no Hyperliquid perp, so only the HYPE leg can be hedged. The token itself is unhedged inventory, which is why these markets run on keeper prices, step limits, inventory caps, exposure caps and a NAV haircut.

## 6. Where the money comes from

This describes the mechanics, not a promise of returns.

- **Spread and fees.** The vault buys below and sells above the HyperCore mark, by at least `minEdge` (6 bp by default, at or above the cost of the hedge), plus a fee on input.
- **Gap capture.** When HYPE trades on Elysium below HyperCore (Shadowbook measured gaps of 40 to 150 bp in mid-November), sellers get more from the vault's bid than from the cheap pool, so routers send that flow to the vault. The vault buys below HyperCore and hedges at HyperCore. The keeper tightens its bid to the legal limit when it sees such a gap, and does the same on the ask side for the reverse.
- **Costs:** hedge fees and slippage on HyperCore, funding on the perp, gas, and losses when prices move faster than quotes.

## 7. How this differs from Tangent

Tangent already runs a hedged market maker on Elysium mainnet: it prices at the Hyperliquid mark, fills through a Uniswap v4 hook and hedges every unit on Hyperliquid perps. Ballast takes the same core idea in three different directions, which were the choices made for this build:

- **Open, non-custodial vault.** Anyone can deposit; funds sit in contracts with a public risk board, and the HyperCore account is controlled from the vault contract.
- **Long-tail HYPE pairs.** Launchpad tokens that HyperCore does not list, with risk limits built for one-sided hedges.
- **Gap capture** as an explicit quoting mode.

## 8. Known limits

- Testnet only until Kinetiq publishes mainnet factory addresses and EL1Read/EL1Write leave alpha.
- Trading agents expire (60 to 180 days) and must be rotated with `rotateAndSync` well ahead of time. The keeper's watchdog alerts.
- At most 32 HyperCore reads per transaction. The book refuses config that would need more than 26 for NAV (`navReads`). Assets cannot be removed once listed.
- There is no fast path to close all hedges: hedge settings change through the timelock. Pausing swaps freezes inventory, and the hedge keeps following it.
- Four rounds of review by AI agents found and helped fix several ways to move NAV; see `AUDIT.md` for what remains.
- The `sendUsdcToCore` path assumes Elysium's USDC is the standard gateway-bridged token. Check this on the target network before relying on it.
