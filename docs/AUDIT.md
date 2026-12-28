# Ballast: security reviews by AI agents

Every review here was done by an AI agent that did not write the code. None of them is a professional audit.

Date: 27 Dec 2026. Reviewer: an AI agent (did not take part in writing the code).
Scope: `contracts/src/*`, `contracts/script/*`, `keeper/src/*`, `site/index.html`, read against Kinetiq's `elysium-lib` (docs and source) and Uniswap `v4-core` as vendored in `contracts/lib`.
Method: manual review, then proof-of-concept Foundry tests in `contracts/test/audit/` (12 tests; with the existing 72 the suite is 84 passing). One keeper issue was checked with a scratch script outside the repo. No existing file was changed.

This is a focused review, not a formal audit. Severity assumes the design's own goals: depositors' funds can leave only to traders, withdrawers, the treasury and the vault's CoreAccount, and no depositor can take value from another.

## Summary

The swap path is in good shape. The Uniswap v4 hook's delta signs are right in all four cases, swaps never read HyperCore, quote rounding always favours the vault, and the share maths (virtual shares, rounding direction, first-depositor inflation) is sound.

The serious problems are all in **NAV: what it counts, and who can move it**. NAV decides how many shares a deposit gets and how much USDC a withdrawal gets, and anyone can call `settle` at a moment they choose. Three independent ways to push NAV away from the true value each let one user take other depositors' money:

- **C-01.** NAV counts the vault's entire balance of a keeper-priced token at the keeper's mid. Anyone can send that token to the vault, then withdraw at the inflated NAV. The PoC takes every USDC in the vault.
- **H-01.** The per-post step limit on keeper-priced mids is applied per array element. A quoter key can move a mid by any factor in one transaction. The docs say a leaked quoter key "cannot move funds"; through NAV, it can.
- **H-02.** Money on the CoreAccount on HyperEVM, or in flight, is invisible to NAV. The `transitOpen` flag is a manual switch that nothing ties to where the money is. The HyperEVM ops owner can move funds off HyperCore with no signal on Elysium. Anyone who notices can deposit at the deflated NAV.

The Medium findings: a dust swap can freeze settlement indefinitely (M-01), and the hedger can send the same hedge several times over (M-02). Changing a keeper-priced market zeroes its NAV value for a while (M-03). The owner's powers are wider than documented (M-04). The keeper jams on any long-tail dump and takes every market down with it (M-05). Spot-referenced markets trust a price that can be pushed (M-06).

The default deployment (HYPE/USDC only, no keeper-priced market) is not exposed to C-01, H-01 or M-03. It is exposed to H-02, M-01 (whenever the PoolManager holds little HYPE), M-02 and M-04. The design's stated purpose is to add long-tail markets, and C-01 and H-01 should be fixed before any are listed.

| ID | Severity | Title | PoC |
|---|---|---|---|
| C-01 | Critical | Donated keeper-priced tokens inflate NAV; a depositor withdraws everyone's USDC | yes |
| H-01 | High | Quoter key moves keeper-priced mids without limit in one transaction, so it can move NAV and funds | yes |
| H-02 | High | Funds off HyperCore (HyperEVM, Outbox, retryable) are invisible to NAV; transit is unenforced | yes |
| M-01 | Medium | A dust swap after each `sweep` keeps `settle` reverting (`ClaimsPending`) | yes |
| M-02 | Medium | Hedger re-sends the full delta every cooldown while earlier IOCs are still pending | yes |
| M-03 | Medium | `setMarket` deletes the mid: asset valued at 0, then the next post is unbounded | yes |
| M-04 | Medium | Owner/timelock (and the deployer before handover) can move funds outside the documented paths | yes |
| M-05 | Medium | Keeper: one rejected market reverts the whole batch; long-tail dumps stall all quoting | script |
| M-06 | Medium | HyperCore spot and thin perp references can be pushed; such markets need no exposure cap | no |
| L-01 | Low | Dust withdrawal requests fill `settle` batches and delay real withdrawals | yes |
| L-02 | Low | Deferred hook fills skip the input `maxHold` check | yes |
| L-03 | Low | Dashboard ships unpinned and trusts `?vault=` and `?rpc=` | no |
| L-04 | Low | Deploy script: long un-timelocked owner window, open executor, front-runnable hook deploy | no |
| L-05 | Low | Config can exceed the 32-read limit and make `settle` impossible; assets cannot be removed | no |
| L-06 | Low | `setMarket`, `setAsset`, `setHedge` do not cross-check refs, decimals and markets | no |
| L-07 | Low | Keeper: shared sender stalls quotes; quote calldata built before waiting; SPOT reads not declared | no |
| L-08 | Low | HYPE in transit is dropped from the hedge for about a day | no |
| I-01 | Info | Default edge (3 bp + 2 bp fee) is at or below the cost of hedging on HyperCore | no |
| I-02 | Info | `claimOwed` lets a blocklisted withdrawer route USDC to a clean address | no |
| I-03 | Info | Window cap is a fixed window (2x burst at boundaries); `maxFillQuote` is per call | no |
| I-04 | Info | Runbook step 7.3 bridges USDC to the perp dex, not spot | no |
| I-05 | Info | BLST shares give Permit2 an infinite allowance by default (Solady) | no |
| I-06 | Info | Assumptions to verify on the live network | no |
| I-07 | Info | A `settle` caller can force a payout into `owedUsdc` by gas starvation | no |

---

## Critical

### C-01. Donated keeper-priced tokens inflate NAV; a depositor withdraws everyone's USDC

- **Severity:** Critical once any keeper-priced asset is listed (not exploitable with the default HYPE/USDC-only config).
- **Where:** `contracts/src/BallastBook.sol:225-241` (`navParts`, keeper-priced branch at 232-237); `contracts/src/BallastVault.sol:382-439` (`settle`, permissionless).
- **What is wrong:** For an asset with `ref == NONE` and `navMarketId != 0`, NAV adds `balanceOf(vault) * quotes[navMarketId].midX18 * quoteUsd * (1 - haircut)`. Several things are missing:
  - The balance includes anything transferred to the vault. Nothing ties it to what fills bought (`maxQuoteExposure` only limits buying).
  - Nothing relates it to market depth.
  - The mid has no freshness rule. A mid from hours ago, or the last mid kept after `clearQuotes`, still counts.
- **Failure scenario (PoC numbers):**
  - Alice has 10,000 USDC in the vault. The LT mid is 0.001 HYPE ($0.03) with a 20% haircut.
  - Mallory deposits 2,500 USDC and is settled at a fair NAV.
  - She transfers 10,000,000 LT to the vault. NAV rises by 240,000 USDC.
  - She requests withdrawal of about 619 of her 2,500 shares, sized to the free USDC so the queue does not stall, and calls `settle`.
  - She receives 12,499.999999 USDC, every USDC in the vault, and keeps 1,881 shares. Alice's 10,000 shares are backed by LT.
  - The attack pays whenever `f * D > R`. Here `f` is the attacker's share of supply (sybil deposits push it up to the TVL cap), `D` is the NAV credit, and `R` is what the tokens cost. For launchpad tokens, team, sniper and illiquid bags make `R` small.
  - A milder version needs no donation. When a token dumps, the mid lags (step limit, or the keeper stalls per M-05), and anyone can settle withdrawals at the stale value.
- **PoC:** `contracts/test/audit/AuditNav.t.sol::test_C01_donatedKeeperPricedToken_inflatesNav_attackerTakesAllFreeUsdc` (passes).
- **Suggested fix:**
  - Value keeper-priced assets from an internal inventory counter that only fills change, taking `min(balanceOf, tracked)`.
  - Cap each asset's NAV contribution, for example at `maxQuoteExposure` in quote terms.
  - Count a mid older than a set age as zero.
  - Alternatively, keep long-tail inventory out of the share price and account for it separately.

---

## High

### H-01. Quoter key moves keeper-priced mids without limit in one transaction, so it can move NAV and funds

- **Where:** `contracts/src/BallastBook.sol:113-118` (step check against `quotes[u.marketId].midX18`, which line 120 overwrote in the same loop). There is no time component. Related: `BallastBook.sol:133-141` (`clearQuotes`); `BallastVault.sol:625-632` (pause does not cover `postQuotes` or `settle`).
- **What is wrong:**
  - `maxStepBps` bounds each array element against the element before it in the same call. Repeating a market id in one `postQuotes`, or sending several transactions in a row, moves the mid by any factor.
  - Pausing swaps and deposits does not stop `postQuotes` or `settle`.
  - The guardian can clear sizes, but the quoter simply posts again, and replacing the quoter takes the 2-day timelock.
  - `docs/RISKS.md` and the runbook say a leaked quoter key "cannot move funds". Through NAV (C-01's mechanism), it can.
- **Failure scenario:**
  - 100 chained 2.99% steps (each within the 3% limit) move the LT mid more than 18x in one transaction.
  - In the second PoC the vault holds 200,000 LT. A 60-step post (about 5.9x) follows, then swaps and deposits are paused. A colluding withdrawer whose fair value is 3,460 USDC is paid 5,869 USDC out of Alice's funds.
  - Deflating the mid works the same way for a colluding depositor.
  - After inflating, the quoter can also set the bid at `mid * (1 - minEdge)` and buy an accomplice's tokens up to `maxQuoteExposure`.
- **PoC:** `AuditNav.t.sol::test_H01_quoterRepeatsMarketInOneBatch_movesMidWithoutLimit` and `::test_H01_compromisedQuoter_inflatesNav_withdrawerTakesOthersUsdc` (both pass).
- **Suggested fix:**
  - Make the limit time-based. Store the mid and the time it was set, allow at most `maxStepBps` per interval, and reject duplicate market ids within one call.
  - Let the guardian revoke the quoter role, or add a book-level pause that blocks `postQuotes`.
  - In `settle`, refuse to run when a keeper-priced mid moved more than a threshold since the last settle.

### H-02. Funds off HyperCore are invisible to NAV, and transit is unenforced

- **Where:**
  - `contracts/src/BallastBook.sol:220-254`: NAV counts Elysium balances and HyperCore only.
  - `contracts/src/BallastVault.sol:497-510`: `openTransit` and `closeTransit` check nothing about where the money is.
  - `contracts/src/BallastVault.sol:383`: `settle` only checks the flag.
  - `contracts/script/DeployCoreAccount.s.sol:20-27`: the ops owner in Non-Custodial Ops.
  - `docs/RUNBOOK.md` section 7: covers only the outbound direction.
- **What is wrong:**
  - Money on the CoreAccount's HyperEVM balance, in the Arbitrum Outbox, or in an L1-to-L2 retryable is not in NAV. The transit flag is the only guard, and it has three gaps:
    - `closeTransit` needs no proof that the money arrived.
    - In Non-Custodial Ops the HyperEVM ops owner can call `CoreAccount.bridgeFromCore` (spot or perp dex) and `bridgeToElysium` at any time. Neither leaves any trace on Elysium.
    - The runbook never says to open transit for the HyperCore-to-Elysium direction, which ops need every time they free liquidity for withdrawals.
  - `settle` is permissionless, so anyone watching HyperEVM can deposit and settle inside the window.
  - `bridgeFromCore` from the perp dex also pulls hedge margin, which raises liquidation risk. That is more than "rotate agents and bridge" suggests.
- **Failure scenario (PoC):**
  - NAV is 10,000 USDC, with 6,000 on the HyperCore perp account.
  - The ops owner bridges the 6,000 out. NAV reads 4,000 and transit is closed.
  - Mallory deposits 2,500 and settles, receiving 6,250 shares.
  - The 6,000 lands on Elysium. Mallory withdraws 4,807.69 USDC, a profit of 2,307.69 taken from Alice.
  - Second PoC: the operator sends 9,000 USDC to Core and closes transit at once. NAV reads 1,000, and 1,000 USDC buys half the vault.
- **PoC:** `AuditNav.t.sol::test_H02_fundsLeftHyperCore_invisibleToNav_depositorTakesValue` and `::test_H02_transitClosedEarly_navUnderstated` (both pass).
- **Suggested fix:**
  - Only the vault should be able to move funds off HyperCore. Run the CoreAccount in Elysium-only mode (renounce the HyperEVM owner), or treat any ops-owner bridge as needing transit already open.
  - Have the vault open transit itself in `sendUsdcToCore`, `sendHypeToCore` and any bridging `dispatchToCore`, and record the expected amount.
  - Allow `closeTransit` only when a HyperCore read shows the expected balance, or after a minimum time and a guardian confirmation.
  - Add a circuit breaker in `settle` that reverts if price per share moved more than a set percentage since the last settle with no recorded flow.

---

## Medium

### M-01. A dust swap after each `sweep` keeps `settle` reverting

- **Where:** `contracts/src/BallastVault.sol:384`; `contracts/src/BallastHook.sol:151-165` (a claim whenever the PoolManager balance is below `amountIn`) and `187-203` (`sweep` empties the PoolManager of that token); `keeper/src/loops/runner.ts:43-64` (sweep and settle are separate transactions).
- **What is wrong:**
  - Any outstanding claim blocks settlement.
  - A swap of any size opens a claim whenever the PoolManager holds less of the input token than the swap needs. Right after a sweep it holds none.
  - For a long-tail token with no other v4 pool this happens on every swap after each sweep, and for HYPE whenever the PoolManager is thin.
- **Failure scenario:** After each keeper `sweep`, a griefer sells 1e11 wei of HYPE (2 USDC units out). `claimsPending` goes back to 1 and the keeper's `settle` reverts `ClaimsPending`. Five rounds in the PoC; deposits and withdrawals stay queued. The cost is gas plus a fraction of a cent per round.
- **PoC:** `contracts/test/audit/AuditHook.t.sol::test_M01_dustSwapAfterSweep_keepsSettleBlocked` (passes).
- **Suggested fix:**
  - Have `settle` call `hook.sweep` for pending tokens itself.
  - Alternatively, count `claimsOf` in NAV as receivables (they are backed 1:1 by PoolManager reserves) and stop using `claimsPending` as a hard gate.
  - In the hook, take what the PoolManager has and mint a claim only for the shortfall.

### M-02. Hedger re-sends the full delta every cooldown while earlier IOCs are still pending

- **Where:** `contracts/src/BallastHedger.sol:73-91` (guards at 86-87), `114-120`; `contracts/src/BallastVault.sol:481-486` (`rebalanceHedge` is permissionless).
- **What is wrong:**
  - The only protection against double hedging is time (`cooldownMs`, 1.5 s in the deploy config) and HyperCore height (`minCoreGap`, 2 heights) since the last emit.
  - Neither shows that the previous IOC executed or failed. EL1Write is asynchronous: the enclave signs and submits it.
  - If execution takes longer than the cooldown, the next call reads the same position and emits the same delta again.
- **Failure scenario:**
  - The vault holds 100 HYPE. Four calls 2 s apart, with the position read unchanged, emit 400 HYPE of sell IOCs.
  - When the enclave catches up, the vault can end up short several times its exposure, up to `maxSz1e8` (200 HYPE) per extra call in the deploy config.
  - Unwinding costs fees and slippage, and until then the vault carries the reverse directional risk. Anyone can make the calls.
- **PoC:** `contracts/test/audit/AuditHedger.t.sol::test_M02_enclaveLag_eachCooldownSendsTheWholeDeltaAgain` (passes).
- **Suggested fix:**
  - Store the last hedge intent's cloid (`EL1Write.cloidFor(intentId)`) and require `EL1Read.orderByCloid` to show it finished before sending another, within the documented retention and height rules.
  - Alternatively, use a deadline (`expiresAfter`) shorter than the cooldown so late intents cannot land.
  - At a minimum, cap the total size sent per time window rather than per call.

### M-03. `setMarket` deletes the mid: asset valued at 0, then the next post is unbounded

- **Where:** `contracts/src/BallastBook.sol:280` (`delete quotes[id]`), `114-118` (`prev == 0` skips the step check), `232-237` (NAV reads mid 0); `contracts/script/Deploy.s.sol:87` (open timelock executor).
- **What is wrong:**
  - Changing any field of an existing keeper-priced market (for example a fee) deletes its mid.
  - Until the keeper posts again, NAV values the asset at 0, and the next post has no step limit.
  - Timelock execution is open to anyone, so a user can execute the queued `setMarket` and call `settle` in the same transaction.
- **Failure scenario (PoC):** NAV falls from 34,000 to 10,000. A queued 2,500 USDC deposit settled now gets 3.4x the fair number of shares. The next post at 100x the old mid is accepted.
- **PoC:** `AuditNav.t.sol::test_M03_setMarketResetsMid_navDrops_andNextPostIsUnbounded` (passes).
- **Suggested fix:**
  - Keep `midX18` across `setMarket` and clear only sizes and `postedMs`.
  - Treat a zero mid as "cannot settle" rather than "worth zero".
  - Restrict timelock executors.

### M-04. Owner/timelock (and the deployer before handover) can move funds outside the documented paths

- **Where:** `contracts/src/BallastVault.sol:277-302` and `604-610` (the hook role is any address, and deferred `hookFill` pays out first); `538-549` (`dispatchToCore` checks the selector only); `contracts/src/BallastBook.sol:265-296` (listing).
- **What is wrong and how it fails:**
  - **(a) Hook role.** Setting `hook` to an EOA and calling `hookFill(..., deferred = true)` pays the output with no input. In the PoC, a 300 HYPE bid sends 8,991 USDC to the EOA and no HYPE ever arrives. This repeats with every quote refresh, bounded only by quote size, `maxFillQuote` and the window cap. A hook set to an address without `claimsPending()` also makes `settle` revert.
  - **(b) Dispatch arguments.** As `linkedElysium`, every CoreAccount function runs with full authority, so the arguments matter. The PoC shows the vault forwards all of the following:
    - `bridgeToElysium(erc20, refundTo = any EOA, amount = 1, maxSubmissionCost = the CoreAccount's HYPE)` refunds the excess fee to `refundTo` on Elysium, paid from CoreAccount HYPE. This follows Arbitrum's `excessFeeRefundAddress` semantics; it was reasoned, not run against Arbitrum contracts.
    - `updateShardParent(newEpoch, attackerKey)` followed by `rotateAndSync` approves an agent whose private key is `attackerKey + t`. `AgentDerivation` uses `P_child = P_parent + t*G` with a public `t`. That agent can trade the HyperCore account away against the attacker.
    - `bridgeToCore` with an attacker HIP-1 `coreToken` uses the deposit-wallet path that Kinetiq's CORE_ACCOUNT.md section 7 warns about. This matters for any non-USDC, non-HYPE ERC-20 on the CoreAccount.
    - `transferOwnership(any)` appoints a new ops owner with the H-02 powers.
  - **(c) Listing.** `setAsset(junk, Ref.NONE, navMarketId 0)` values any token at $1. With `setRole("quoter", self)` and a junk/USDC market, the owner can sell junk for USDC.
  - The docs and the `dispatchToCore` comment promise that funds leave only through the four named paths. The 2-day delay makes these actions visible, but users may not be able to exit within it: withdrawals need free USDC on Elysium and stop while transit is open. Before the handover (L-04) the deployer EOA has all of this with no delay.
- **PoC:** `contracts/test/audit/AuditOwner.t.sol::test_M04_hookRoleEoa_deferredFill_paysOutWithNoInput` and `::test_M04_dispatchWhitelist_acceptsFundMovingArguments` (both pass; the CoreAccount side is reasoned from the vendored `CoreAccount.sol`, `HyperCoreBridge.sol` and `AgentDerivation.sol`).
- **Suggested fix:**
  - Bind the hook to one contract: set it once, check its code hash and that it points at this vault. Let the vault itself hold or verify deferred claims.
  - Validate dispatch arguments:
    - For `bridgeToElysium`, allow only native HYPE (which refunds to the vault) or a fixed `refundTo` with a capped fee.
    - For `updateShardParent`, accept only Kinetiq's published key for each epoch.
    - For `bridgeToCore`, restrict `coreToken` to an allowlist.
    - For `transferOwnership`, allow only `address(0)` or a fixed ops address.
  - Put listing and role changes behind a longer delay than parameter tweaks.

### M-05. Keeper: one rejected market reverts the whole batch; long-tail dumps stall all quoting

- **Where:** `keeper/src/loops/quoter.ts:100` (`clampStep` applied to fair before skew and gap), `196-204` (one `postQuotes` for all markets); `keeper/src/pricing.ts:83-126` (`buildQuote` moves the mid by about the skew, and by half the spread when gap capture zeroes one side), `129-137` (`marginBps = 10`); `contracts/src/BallastBook.sol:88-130` (any bad entry reverts the call).
- **What is wrong:**
  - `clampStep` keeps fair within `maxStep - 10 bp` of the old mid, but `buildQuote` then shifts the mid by the skew. With skew above 10 bp in the direction of the move, the mid lands outside the step and the contract reverts `StepTooLarge`.
  - The whole batch reverts, so every market stops updating, HYPE/USDC included.
  - The on-chain mid never moves, so each cycle rebuilds the same rejected quote. The stall lasts as long as the pool stays outside the band.
- **Failure scenario:** The example config's market 2 (`halfSpreadBps 60`, `maxSkewBps 40`, `maxNetBase 50,000`), run against a contract market with `minEdge 30` and `maxStep 300`:
  - Pool -10% with 0 or 10,000 LT inventory: the post is accepted (290 and 297.8 bp).
  - Pool -10% with 20,000 LT: the mid moves 305.5 bp and `StepTooLarge` reverts the post.
  - Pool -10% with 50,000 LT: 328.8 bp, rejected.
  - A dump is exactly when the vault builds up inventory, so this stalls the keeper when it matters most. Meanwhile the old long-tail quote stays fillable until it expires, and NAV keeps the stale, higher mid (C-01).
- **PoC:** confirmed with a scratch script outside the repo (`/tmp/ballast-audit/stepcheck.ts`, run with the keeper's own `tsx`). It calls `buildQuote`, `clampStep` and `skewBps` from `keeper/src/pricing.ts` and applies the contract's integer step rule. No repo test was added, because the PoC folder is for Foundry.
- **Suggested fix:**
  - Clamp the final mid (after skew and gap) to the step, then recompute the side bps around it.
  - Post each market in its own transaction, or have `postQuotes` skip a bad entry with an event instead of reverting.
  - For keeper-priced markets, express skew and gap only through side bps, keeping the mid on the clamped fair value.

### M-06. HyperCore spot and thin perp references can be pushed; such markets need no exposure cap (unconfirmed)

- **Where:** `contracts/src/BallastBook.sol:101-111` (edge check against the live reference), `381-385` (`Ref.SPOT` uses `spotPx1e8`), `271` (the exposure cap is required only for `baseRef == NONE`); `keeper/src/loops/quoter.ts:85-98` (fair and the deviation check both come from Hyperliquid).
- **What is wrong:**
  - For HyperCore-priced markets the edge check, and NAV, take the HyperCore price as truth.
  - A HIP-1 spot price, or the mark of a thin HIP-3 perp, can be pushed with modest capital.
  - The keeper's fair value comes from Hyperliquid `allMids`, which shows the same pushed price, so `maxRefDeviationBps` does not catch it.
  - These markets need no exposure or window cap, and a token with no perp cannot be hedged.
- **Failure scenario:** An attacker pushes token T's HyperCore spot price up 20%. The keeper requotes around the new price. The attacker sells T to the vault on Elysium up to the posted bid size, then lets the HyperCore price fall back. NAV at `settle` is open to the same push.
- **PoC:** none. This depends on HyperCore book depth; it is reasoned only.
- **Suggested fix:**
  - Allow `Ref.SPOT` and HIP-3 references only for deep markets.
  - Require `maxQuoteExposure` and a window cap for any market whose base is not hedged.
  - Prefer the oracle price, or the more conservative of mark and oracle.
  - Refuse posts after a sharp move compared with recent history (`markPxAt`).

---

## Low

### L-01. Dust withdrawal requests fill `settle` batches and delay real withdrawals

- **Where:** `contracts/src/BallastVault.sol:356-365` (no minimum when the request is the caller's whole balance), `392-432` (zeroed and dust entries use `maxItems` slots); keeper default 25 items every 60 s.
- **Failure scenario:**
  - One share split across 50 addresses becomes 50 one-wei withdrawal requests.
  - Two keeper rounds go to dust, and Alice's real withdrawal is still queued.
  - At 25 items a minute, 36,000 dust requests delay every real withdrawal by a day. Anyone can pay to settle larger batches, but the keeper does not adapt.
- **PoC:** `contracts/test/audit/AuditQueue.t.sol::test_L01_dustWithdrawRequests_fillSettleBatches` (passes).
- **Suggested fix:** Require a minimum number of shares per request regardless of balance. Do not count skipped (zeroed) entries toward `maxItems`. Have the keeper size `maxItems` to the backlog.

### L-02. Deferred hook fills skip the input `maxHold` check

- **Where:** `contracts/src/BallastVault.sol:318-319`, together with `contracts/src/BallastHook.sol:159-165`.
- **Failure scenario:** The vault holds 999 HYPE against a `maxHold` of 1,000. A 50 HYPE sell through the hook while the PoolManager is empty passes the cap check, and the vault ends at 1,049 HYPE after `sweep`.
- **PoC:** `AuditHook.t.sol::test_L02_deferredFill_skipsInventoryCap` (passes).
- **Suggested fix:** In deferred mode, check `_balance(tin) + amountIn > maxHold`.

### L-03. Dashboard ships unpinned and trusts `?vault=` and `?rpc=`

- **Where:** `site/index.html:216-219`, `348`, `350-351`, `453-461`.
- **What is wrong:**
  - `PINNED_VAULT` is empty in the shipped file, so the page takes the vault, RPC and network from the URL.
  - `deposit()` approves USDC to the vault named in the link, on whatever token that contract's `USDC()` returns, then calls its `requestDeposit`.
  - A link to the real hosted page with `?vault=<attacker contract>` takes users' USDC. The header shows only `vault 0x1234...abcd`.
  - `?rpc=` lets a hostile RPC show a fake NAV, fake quotes, a fake allowance and fake "done" receipts. Writes still go through the user's wallet.
  - No XSS was found: token symbols and other contract strings pass through `esc()`.
- **Suggested fix:** Set `PINNED_VAULT` in the committed file, or hide deposit and withdraw when the page is not pinned. Drop `?rpc` in production. Check `vault.USDC()` against a pinned USDC address before approving.

### L-04. Deploy script: long un-timelocked owner window, open executor, front-runnable hook deploy

- **Where:** `contracts/script/Deploy.s.sol:85-87`, `104-135`, `172`, `23-35`, `251-273`.
- **What is wrong:**
  - **(a)** The vault, book and hedger stay owned by the deployer EOA (a hot keystore) until the proposer schedules `acceptOwnership` and the delay passes. The script only prints the calldata. During that window, or indefinitely if the step is missed, the deployer holds every M-04 power with no delay.
  - **(b)** Timelock execution is open to anyone by default. That makes M-03's "execute and settle in one transaction" possible.
  - **(c)** `BallastHookDeployer.deploy` is permissionless. A front-run with the same init code lands the same hook and makes the script's own call revert, aborting the run after the vault already exists. This is recoverable with a new salt.
- **Suggested fix:** Pass the timelock as owner in the constructors and configure through it, or run configuration in one atomic deployer contract. Name a specific executor. Restrict the hook deployer to its creator.

### L-05. Config can exceed the 32-read limit and make `settle` impossible; assets cannot be removed

- **Where:** `contracts/src/BallastBook.sol:24-25`, `225-253`, `285-306`; `contracts/src/BallastHedger.sol:62-66`.
- **What is wrong:**
  - NAV needs 2 reads per PERP-referenced asset, 3 per SPOT-referenced asset (`spotInfo`, `tokenInfo`, `spotPx`), 1 per perp dex, and 1 plus price reads per core spot.
  - The limits allow 16 assets, 8 core spots and 4 dexes, which is up to roughly 84 reads against a cap of 32.
  - Past the cap, `settle` cannot run until a 2-day timelock change, and `setAsset` cannot remove an asset.
  - `setCoreSpots` can shrink the array below a hedge's `coreSpotIdx`, which makes `hedgeDelta` revert.
- **Suggested fix:** Count reads on every config change and revert above a safe margin. Add asset removal. Revalidate hedges when core spots change.

### L-06. `setMarket`, `setAsset`, `setHedge` do not cross-check refs, decimals and markets

- **Where:** `contracts/src/BallastBook.sol:265-296`; `contracts/src/BallastHedger.sol:125-142`.
- **What is wrong:**
  - `setMarket` takes `baseRef`/`quoteRef` as inputs without matching them to the assets' configs. A HYPE-quoted market entered with `quoteRef NONE` prices HYPE at $1, so the edge check is off by about 30x and traders drain the quote at once.
  - `setAsset` does not check that `navMarketId`'s base is the asset.
  - `setHedge` does not check that the asset is listed or that its decimals match.
- **Suggested fix:** Derive market refs and decimals from the asset configs. Validate `navMarketId` and the hedge asset.

### L-07. Keeper: shared sender stalls quotes; quote calldata built before waiting; SPOT reads not declared

- **Where:** `keeper/src/config.ts:122`; `keeper/src/index.ts:39-42`; `keeper/src/chain.ts:89-93`, `157`, `165`; `keeper/src/loops/quoter.ts:70-75`, `196-204`.
- **What is wrong:**
  - With no `RUNNER_KEY`, quoting and running share one sender queue.
  - `postQuotes` then waits behind `settle`, `sweep` and `rebalanceHedge` receipts (up to 30 s each) and behind read-miss cooldowns (1.5 to 2 s). Both are longer than the 2 s quote life, so HYPE/USDC quotes lapse.
  - The calldata, including sizes taken from balances, is encoded before the wait.
  - `refReads` declares PERP reads only, so the manual access-list fallback fails for SPOT-referenced markets.
- **Suggested fix:** Require separate keys and senders for quoting. Encode calldata inside the queue. Declare SPOT reads, or refuse SPOT markets in the fallback.

### L-08. HYPE in transit is dropped from the hedge for about a day

- **Where:** `contracts/src/BallastVault.sol:523-531`; `contracts/src/BallastHedger.sol:58-66`.
- **What is wrong:** Exposure is the Elysium balance plus an optional HyperCore spot balance. `sendHypeToCore` removes the HYPE from the Elysium balance at once, so the next rebalance buys back that much of the short. The HYPE then spends about a day in the Outbox and on HyperEVM, unhedged and outside NAV (H-02).
- **Suggested fix:** Track in-flight amounts and add them to hedge exposure until arrival is confirmed.

---

## Informational

- **I-01. Default economics** (`contracts/script/Deploy.s.sol:189-191`, `229`). `minEdgeBps 3` plus a 2 bp fee, of which the treasury takes 20%, leaves the vault about 4.6 bp per fill. HyperCore's base taker fee is 4.5 bp before IOC slippage, and gap capture moves the bid to the legal floor. A fully hedged round trip roughly breaks even or loses. `rebalanceHedge` is permissionless, so anyone can force a hedge as early as allowed. Set `minEdge` at or above the expected hedge cost.
- **I-02. `claimOwed` to any address** (`BallastVault.sol:583-590`). A USDC-blocklisted withdrawer can route the payout to a clean address. That is a compliance risk, and the vault itself could be blocklisted for it.
- **I-03. Caps** (`BallastBook.sol:201-210`, `178`). The window is fixed, not rolling, so up to twice `windowCapQuote` can trade around a boundary. `maxFillQuote` is per call and can be split across calls.
- **I-04. Runbook** (`docs/RUNBOOK.md:109`). `bridgeToCore(USDC_L1, 0, amount, 0)` uses dex 0, which is `PERP_DEX`, not `SPOT_DEX = type(uint32).max`. The USDC lands in the perp account and the following `moveCoreUsd(..., true)` has nothing to move.
- **I-05. Permit2** (`contracts/src/BallastVault.sol:37`, Solady `ERC20`). The share token gives `0x000000000022D473030F116dDEE9F6B43aC78BA3` an infinite allowance from every holder by default. Holders can lose shares to a phished Permit2 signature without ever approving. Override `_givePermit2InfiniteAllowance()` to return false unless this is wanted.
- **I-06. Assumptions to verify on the live network.**
  - Elysium USDC's L2 gateway must burn without an allowance (DESIGN.md already notes this).
  - The HyperCore account must use standard margin. Under unified or portfolio margin, spot USDC may also appear in `accountValue` and be counted twice.
  - The enclave's latency must sit well under `cooldownMs` (see M-02).
- **I-07. Payout gas griefing** (`BallastVault.sol:649-655`). A `settle` caller can pass just enough gas for the USDC transfer to run out of gas while the rest finishes (the 63/64 rule). The payout then moves to `owedUsdc`. Nothing is lost, but the user has to claim it.

---

## Checked and found sound

- **Uniswap v4 hook.**
  - Checked against `v4-core` `Hooks.beforeSwap`/`afterSwap`: `BeforeSwapDelta` signs are correct for exact-in and exact-out in both directions, and the hook nets to zero in each case.
  - The pool swap is reduced to zero, and `Pool.swap` returns before its price-limit checks, so router limits do not matter.
  - Native-token `sync`/`settle` order is correct.
  - `unlockCallback` can only be reached through the hook's own `unlock`.
  - Only the hook owner can create pools; adding liquidity reverts.
  - A trader cannot avoid paying, because the PoolManager enforces settlement at the end of `unlock`.
  - `hookFill` cannot be called except by the hook role (see M-04 for what that role can do).
- **Pricing.**
  - Exact-in rounds the output down; exact-out rounds the input and fee up. The fee is the same fraction of input in both modes.
  - Size is consumed in base after the fee; window and exposure units are consistent.
  - The edge check uses floor for the bid limit and ceil for the ask limit. `_refX18` decimals are correct (3e7 at $30 for HYPE/USDC). Overflow bounds hold for amounts up to int128.
- **Keeper maths for HyperCore-priced markets.** `buildQuote` rounds sides outward, so the contract never rejects it at the same reference. `contractSides` and `edgeLimits` match the contract's integer maths.
- **Swaps and HyperCore reads.** Swaps read only `0xE15` `blockTimeMs`, so routers need no access list. Fee-on-transfer input is rejected. Queued deposits and owed payouts are excluded from both trading liquidity and NAV, and `sendUsdcToCore` respects them.
- **Share accounting.** Virtual shares and assets (1e12/1) fit the 6 vs 18 decimals. Mint and redeem both round down. A first-depositor donation attack is unprofitable. The cancel delay removes the cancel-before-settle option. Settlement prices at the current NAV, so timing gives no free option when NAV is correct.
- **Reentrancy.** Every state-changing vault entry point is `nonReentrant`. Book and hedger mutators are vault-only. External value transfers come after state updates.
- **Hedge maths.** Lot size rounds down. Ticks round conservatively (floor for buys, ceil for sells, per `ElysiumTokenLib`). 1e8 conversions and reduce-only logic for `target <= 0` are correct. The core-height gap is epoch-aware.
- **Ownership and addresses.** Ownership transfer is two-step on the vault, book and hedger. The CREATE3 vault address is caller-bound (no front-running of the address itself). The hook's permission bits are checked.
- **Keys and dashboard.** The keeper reads keys from the environment only and never logs them; alerts carry no secrets. The dashboard has no XSS and approves exact amounts.

## PoC files

All under `contracts/test/audit/`. Each passes, which means the issue is present.

- `AuditNav.t.sol`: C-01, H-01 (2 tests), H-02 (2 tests), M-03
- `AuditHook.t.sol`: M-01, L-02
- `AuditHedger.t.sol`: M-02
- `AuditOwner.t.sol`: M-04 (2 tests)
- `AuditQueue.t.sol`: L-01

Run with `cd contracts && forge test --match-path 'test/audit/*' -vv`.

---

## Fixes after the review (27 Dec 2026)

Every finding was worked through. The proof-of-concept tests were rewritten as regression tests in `contracts/test/AuditRegression.t.sol` (each attack now fails), plus new cases in the vault, hedger and hook test files. The contract suite is 93 tests, all passing; the keeper has 19 tests; the local end-to-end run and the dashboard browser check pass.

| ID | Status | What changed |
|---|---|---|
| C-01 | Fixed | A keeper-priced token now counts only what fills bought (`baseHeld`, never a transfer), capped at the net quote currency the vault paid for it, at mid less haircut, and as zero once its mid is over an hour old. |
| H-01 | Fixed, with a residual | The step limit is per time window from an anchor (`stepWindowSecs`, 60 s), so repeats in one call or many posts cannot go further. NAV cannot rise above cost (C-01). The guardian can stop quoting (`setQuotingPaused`); pausing deposits now also stops settlement; `settle` has a share-price circuit breaker (3%). Residual: a leaked quoter key can still push a long-tail mid down within the step per window, which could let a depositor buy in cheaper by at most the long-tail inventory's value. |
| H-02 | Mitigated | Sending USDC or HYPE to the CoreAccount, and any bridging call, opens transit by itself and records NAV. The operator can close transit only once NAV is back within 2% of that (the guardian can always close). `settle` stops if the share price moved more than 3% since the last settle, until the guardian checks and resets it. The operator can now bridge through the vault, so the CoreAccount can run with no HyperEVM owner at all, which the runbook recommends. Residual: if a HyperEVM ops owner is kept, it can still move money off HyperCore unseen; the breaker catches moves above 3%. |
| M-01 | Fixed | `settle` collects hook claims itself (`sweepAll`) in the same transaction. |
| M-02 | Fixed | Each hedge order carries a deadline of half the cooldown (`batchLimitOrderDeadline`), and the cooldown must be at least 1 s. A late order is dropped rather than sent twice. |
| M-03 | Fixed | `setMarket` keeps the mid and clears only sizes. |
| M-04 | Partly fixed | The hook role can only be set to a contract wired to this vault, once (changing it means clearing it first). CoreAccount calls are checked argument by argument: HYPE and USDC only, fixed refund address and capped fees for bridging, ownership only to `address(0)`. Accepted: the timelock can still list assets and markets, name the quoter and the hook, and migrate the shard key. The docs now say so plainly; the protection is the public 2-day delay and the guardian's pause. |
| M-05 | Fixed | Keeper-priced quotes keep the mid on the step-clamped value (clamped to the on-chain anchor) and put skew into the side spreads. Each keeper-priced market posts in its own transaction. |
| M-06 | Mitigated | Markets priced from a HyperCore spot price must have exposure and window caps. The docs limit spot and thin-perp references to deep markets. |
| L-01 | Fixed | A whole-balance withdrawal must be worth at least a tenth of the minimum request. |
| L-02 | Fixed | Deferred hook fills count the incoming input against the inventory cap. |
| L-03 | Mitigated | An unpinned page shows a warning with the full vault address. With `PINNED_VAULT` set, the page ignores `?vault`, `?rpc` and `?network`. The runbook makes pinning a launch step. |
| L-04 | Partly fixed | The timelock executor defaults to the proposer, and the hook deployer only takes calls from its creator. Accepted: the deployer owns the contracts until the timelock accepts; the runbook says to schedule that at once. |
| L-05 | Partly fixed | Config changes revert above 26 NAV reads (`navReads`). Assets still cannot be removed. |
| L-06 | Fixed | A market's references must match its assets' configs, and an asset's `navMarketId` must be a market with that asset as base. |
| L-07 | Fixed | The keeper refuses a shared quoter and runner key, and spot-referenced markets always use access-list discovery. |
| L-08 | Fixed | HYPE sent toward HyperCore stays in the hedge until transit closes (`transitHype`). |
| I-01 | Fixed | Default `minEdgeBps` is now 6. |
| I-02 | Accepted | `claimOwed` can still pay another address; noted in RISKS.md. |
| I-03 | Accepted | Fixed window and per-call caps, noted in RISKS.md. |
| I-04 | Fixed | Runbook corrected. |
| I-05 | Fixed | Shares give Permit2 no standing allowance. |
| I-06 | Noted | Checks added to the runbook. |
| I-07 | Fixed | `settle` needs at least 120,000 gas left before each payout, so a caller cannot starve a transfer into the owed bucket. |

### Re-review (27 Dec 2026)

**Scope.** The same independent reviewer checked only the changes: the five contracts, the IBallastVault interface, `Deploy.s.sol`, the keeper's `quoter.ts`, `pricing.ts` and `config.ts`, and the dashboard.

**Tests.** The contract suite passes (93 tests). The keeper suite passes (19 tests). New proof-of-concept tests are in `contracts/test/audit2/AuditRound2.t.sol`. All 7 pass, which means each issue they test is present. With them the contract suite is 100 tests. M-05 was rechecked with a scratch script outside the repo: across 40 pool moves and inventory levels, none of the new keeper-priced quotes would be rejected.

**Verdict.** Most fixes hold. The share-price circuit breaker can be walked past in small steps, though. The operator's transit check also misses dispatched bridges and small sends. So H-02 is not mitigated against a leaked operator key, and the breaker gives less protection than the status table says.

#### Status of the original findings

| ID | Table status | Re-review |
|---|---|---|
| C-01 | Fixed | **Confirmed.** Transfers no longer count (`baseHeld`), and value is capped at net quote paid. Two side effects remain: the one-hour staleness rule is a cliff (R-04), and the cap undervalues stock after a profitable sale (R-05). |
| H-01 | Fixed, with a residual | **Confirmed**, including the stated residual: a downward walk of 3% per 60 s window costs at most the long-tail stock's value. The "3% circuit breaker" listed as a protection can be walked past (R-01). Making a deposit pause also stop settlement creates R-07. |
| H-02 | Mitigated | **Disputed.** The 3% breaker does not bound cumulative moves: any `settle(0)` moves its anchor (R-01). The operator's 2% close check misses dispatched bridges and sends under 2% (R-02). So the operator key alone, with no HyperEVM owner, can still hide money from NAV and let a depositor profit. The residual note "the breaker catches moves above 3%" holds only for a single jump between two settles. |
| M-01 | Fixed | **Confirmed.** A dust swap can no longer hold settlement. A related limit is noted under R-09. |
| M-02 | Fixed | **Disputed (partly fixed).** The deadline bounds when an order can land, but the next call may read a snapshot taken before that deadline, so the full delta can still go out twice (R-03). |
| M-03 | Fixed | **Confirmed.** |
| M-04 | Partly fixed | **Confirmed as partly fixed**, with two corrections. First, the "wired to this vault" hook check only calls `vault()` on the candidate (`BallastVault.sol:637`). Any contract can return that, so the owner can still install a hook that takes deferred fills with no input; the table lists this as accepted, but its wording overstates the check. Second, ERC-20 `bridgeToElysium` still refunds excess fees to `bridgeRefundTo`, an address outside the vault, and the operator can now trigger that (R-08). |
| M-05 | Fixed | **Confirmed.** The mid is clamped to the on-chain anchor, skew moves only the sides, and each keeper-priced market posts alone. Hyperliquid-priced markets still share one transaction, which is acceptable. |
| M-06 | Mitigated | **Confirmed.** Spot-referenced markets need caps. Thin HIP-3 perps are covered only by the docs. |
| L-01 | Fixed | **Confirmed** for queue spam. The new rule can lock out small holders (R-06). |
| L-02 | Fixed | **Confirmed.** |
| L-03 | Mitigated | **Confirmed, with a gap.** The committed page is still unpinned and still accepts `?rpc=`. The warning sits in the one error banner, which later errors replace (R-12). |
| L-04 | Partly fixed | **Confirmed.** |
| L-05 | Partly fixed | **Confirmed.** In addition, `setCoreSpots` still does not recheck hedges' `coreSpotIdx`, so shrinking the list can make `rebalanceHedge` revert. |
| L-06 | Fixed | **Disputed (partly fixed).** Market and asset references are now cross-checked. `setHedge` still does not check that the asset is listed or that its decimals match (`BallastHedger.sol:129-146`). |
| L-07 | Fixed | **Confirmed.** |
| L-08 | Fixed | **Partly.** HYPE in flight is hedged until transit closes. After that it is lost from both the hedge and NAV with the default config (R-10). |
| I-01, I-04, I-05, I-07 | Fixed | **Confirmed.** For I-07, a transfer now always gets at least about 118,000 gas. |
| I-02, I-03, I-06 | Accepted / Noted | No change needed for this review. |

#### New findings

**R-01. The share-price circuit breaker can be walked past in small steps by anyone**
- **Severity:** High.
- **Where:** `contracts/src/BallastVault.sol:401` (`_checkPps`), `449-450` (`lastPpsX18` is rewritten by every `settle`), `677-683`.
- **What is wrong:** The breaker compares the share price with the last settle, and any `settle` resets that reference, including `settle(0)` with an empty queue, which anyone can call. Moves under 3%, each followed by `settle(0)`, add up to any size. That covers an unseen outflow (H-02 residual, R-02), a quoter walking a long-tail mid down (H-01 residual), or anything else the breaker was meant to catch.
- **Scenario (PoC):** NAV is 10,000 USDC with 6,000 on HyperCore.
  - Money leaves HyperCore 2% of NAV at a time, unseen on Elysium, with `settle(0)` after each step. After 20 steps NAV reads about 6,676 and the breaker never tripped.
  - Mallory deposits 2,500 at the bottom.
  - The money returns the same way, 2% at a time.
  - Mallory withdraws 3,405.6 USDC, a profit of 905.6 taken from Alice.
- **PoC:** `contracts/test/audit2/AuditRound2.t.sol::test_R01_breakerWalkedBySettleZero_unseenOutflowStillPays` (passes).
- **Fix:** Keep a slow reference, for example one that resets at most once per 24 hours or only through the guardian, and compare each settle with it. Do not let `settle(0)` or settles with nothing processed move the reference.

**R-02. The operator's transit check misses dispatched bridges and small sends, so the operator key alone can hide money from NAV**
- **Severity:** High (needs the operator key, or an operator mistake that anyone can then exploit).
- **Where:** `contracts/src/BallastVault.sol:514-524` (`closeTransit`), `504-510` (`_openTransit` records NAV only when transit first opens), `528-535`, `555-561` (`dispatchToCore` opens transit for bridges); `contracts/src/BallastBook.sol:417-434`.
- **What is wrong:**
  - **(a) Dispatched bridges.** For a dispatched `bridgeFromCore`, the money leaves HyperCore only when the Outbox message runs on HyperEVM, about a day later on mainnet. Transit opens at dispatch with NAV still whole, so the operator's `closeTransit` passes at once. The outflow then lands with transit closed. The same applies to `bridgeToCore` and `bridgeFromCore` with a chosen `destinationDex`/`sourceDex`: money can be parked on a HIP-3 dex balance that NAV does not read.
  - **(b) Small sends.** A `sendUsdcToCore` under 2% of NAV can be closed right away. The next send records the already-lower NAV as its new baseline, so the amounts add up.
  - Combined with R-01, the operator can take NAV down by any amount.
- **Scenarios (PoC):**
  - Fifteen 2% `bridgeFromCore` dispatches, each with transit closed immediately and the Outbox run later, with `settle(0)` in between. Over a quarter of NAV ends up on HyperEVM, invisible, while settlement is open. Mallory's 2,500 USDC deposit gets more than 30% more shares than the true NAV would give.
  - Twelve 1.9% sends, each closed at once. Over 20% of the vault is in the Outbox with transit closed. A 1,000 USDC deposit gets more than 20% extra shares.
- **PoC:** `AuditRound2.t.sol::test_R02_dispatchedBridgeFromCore_operatorClosesBeforeMoneyMoves` and `::test_R02_smallSendsClosedAtOnce_addUpUnseen` (both pass).
- **Fix:**
  - Track the unreconciled amount: the sum of what each send or bridge moved, minus what has verifiably arrived.
  - Let the operator close only when that amount is zero.
  - For dispatched HyperCore outflows, keep transit open until the money is back on Elysium, or until a minimum time longer than the Outbox delay has passed and NAV is back.
  - Fix `sourceDex` and `destinationDex` to the dexes NAV reads.
  - Let only the guardian close early.

**R-03. A hedge order can still go out twice: the next call may read a snapshot older than the previous order's deadline**
- **Severity:** Medium.
- **Where:** `contracts/src/BallastHedger.sol:84-92` (guards), `114` (deadline `nowMs + cooldownMs / 2`); `contracts/src/BallastBook.sol:38` (`maxCoreAgeMs` 2,000 ms); `contracts/script/Deploy.s.sol:227` (cooldown 1,500 ms).
- **What is wrong:**
  - The deadline only limits when the first order can execute. `requireLive` accepts a snapshot up to 2,000 ms old, longer than the cooldown, and `minCoreGap` counts heights from the previous snapshot, which can itself be stale.
  - So the next call can read a position from before the first order could have filled, and send the whole delta again.
  - Separately (not confirmed), the deadline comes from Elysium's clock and is only 750 ms with the deploy config. If enclave latency or clock skew exceeds that, every hedge order expires unsent. The vault does not learn this, and the keeper does not alert on a persisting hedge gap.
- **Scenario (PoC):**
  - The vault holds 100 HYPE. `rebalanceHedge` runs at t0, with a deadline of t0 + 500 ms (test config cooldown 1,000 ms).
  - At t0 + 1 s the newest snapshot has HyperCore time t0 + 300 ms and is one height newer. It is accepted.
  - The second call sends another 100 HYPE. The first order may still land between t0 + 300 and t0 + 500 ms: 200 HYPE of sells for 100 HYPE of exposure.
- **PoC:** `AuditRound2.t.sol::test_R03_nextHedgeReadsSnapshotOlderThanPreviousDeadline` (passes).
- **Fix:**
  - Store the last deadline and require `EL1Read.status().coreTimeMs` to be past it before the next order. The previous order is then either visible or expired.
  - Base the deadline on the snapshot's HyperCore time plus a measured latency budget.
  - Have the keeper alert when `hedgeDelta` stays above `minSz` for several cycles.

**R-04. A stale long-tail mid drops to zero in one step, which trips the breaker and hands the stock to the next depositor**
- **Severity:** Medium.
- **Where:** `contracts/src/BallastBook.sol:310` (mid older than `navMaxMidAgeSecs` counts as 0); `contracts/src/BallastVault.sol:401`, `603-608`.
- **What is wrong:**
  - After an hour without a post (a keeper outage, or the guardian's `setQuotingPaused` while a leaked quoter is replaced through the 2-day timelock), long-tail stock falls from full value to zero in one step.
  - If that stock is over 3% of NAV, settlement stops (`PpsMoved`) until the guardian resets the breaker.
  - After the reset, queued deposits settle with the stock counted as zero. When quoting resumes, the breaker trips again.
- **Scenario (PoC):** NAV is about 7,900 with about 360 USDC of LT bought by fills.
  1. Quoting is paused for an hour.
  2. Bob's 2,500 USDC deposit reverts with `PpsMoved`.
  3. The guardian resets, and Bob buys in with the LT counted as zero.
  4. Quoting resumes, and the next settle reverts with `PpsMoved` again.
- **PoC:** `AuditRound2.t.sol::test_R04_staleMidCliff_tripsBreakerTwice_depositorGetsStockFree` (passes).
- **Fix:** Do not cliff to zero. Make `settle` wait (revert) while a keeper-priced asset with stock has a stale mid, or decay the value over time. Make the guardian's quoting pause stop settlement explicitly rather than through NAV.

**R-05. The cost cap drops the rest of the stock to zero after a profitable sale**
- **Severity:** Low.
- **Where:** `contracts/src/BallastBook.sol:262-264` and `306-312` (the cap is `quoteExposure`, which sales reduce by their full proceeds).
- **What is wrong:** Net quote paid falls by sale proceeds, profit included. After a partial sale above cost, the cap reaches zero or below, so the rest of the stock counts as nothing. NAV understates the vault, and new depositors get that stock free.
- **Scenario (PoC):**
  - The vault buys about 14,955 LT for about 14.9 HYPE.
  - The mid rises 29% within the step limit, and a buyer takes about 11,660 LT for 15.2 HYPE.
  - About 3,300 LT remain (about 3.4 HYPE after haircut), and NAV equals USDC plus HYPE exactly.
- **PoC:** `AuditRound2.t.sol::test_R05_profitableSale_zeroesRemainingStock` (passes).
- **Fix:** Track the cost basis of the stock still held. On a sale, reduce it by `costBasis * sold / held`, not by the proceeds, and cap the value at that.

**R-06. Raising `minRequest` can lock small holders out**
- **Severity:** Low.
- **Where:** `contracts/src/BallastVault.sol:368`.
- **What is wrong:** A whole-balance withdrawal must now be worth at least `minRequest / 10`, and `minRequest` has no upper bound. If the owner raises it, holders below a tenth of it cannot exit at all except by transferring their shares to someone else.
- **Scenario (PoC):** `minRequest` is raised to 1,000 USDC, and Bob's whole 50 USDC balance is refused.
- **PoC:** `AuditRound2.t.sol::test_R06_minRequestCanLockSmallHolders` (passes).
- **Fix:** Use a fixed dust floor in shares or USDC instead of `minRequest / 10`, or cap `minRequest`. For spam, skip zero entries without counting them against `maxItems` rather than refusing small exits.

**R-07. A deposit pause now also freezes withdrawals, and only the timelock can lift it**
- **Severity:** Low.
- **Where:** `contracts/src/BallastVault.sol:394` and `659-666`.
- **What is wrong:** `settle` reverts while `depositsPaused`, and only the owner can unpause. Any deposit pause by the guardian, even a precautionary one or one used to hold TVL at the cap, stops every withdrawal for at least the 2-day timelock delay.
- **PoC:** none; this follows directly from the code.
- **Fix:** Use a separate settlement-pause flag that the guardian can also lift, or keep processing withdrawals during a deposit pause.

**R-08. The operator can send CoreAccount HYPE to `bridgeRefundTo`**
- **Severity:** Low.
- **Where:** `contracts/src/BallastBook.sol:427-434`; `contracts/src/BallastVault.sol:555-561`.
- **What is wrong:**
  - ERC-20 `bridgeToElysium` pays retryable fees from the CoreAccount's HYPE. The unused part is refunded to `refundTo`, which must be `bridgeRefundTo`: an EOA, not the vault. This follows Arbitrum's excess-fee refund rules; it was reasoned, not run.
  - The operator can now dispatch this as often as it likes, up to `maxRetryableFee` per call, with `amount = 1`. That drains HYPE on the CoreAccount, including HYPE in transit, to that EOA and out of NAV.
  - Rotation spam through `rotateAndSync` can also churn the 3-slot agent ring.
- **PoC:** none (HyperEVM side).
- **Fix:** Keep ERC-20 bridging owner-only, or rate-limit it. Better, bridge USDC back as HYPE-paid retryables that refund to the vault, or set `refundTo` to an address the vault can sweep. Rate-limit operator rotations.

**R-09. `settle` cannot finish while any hook claim cannot be paid out**
- **Severity:** Low (this existed in another form before the fixes).
- **Where:** `contracts/src/BallastVault.sol:395-397`; `contracts/src/BallastHook.sol:194-212`.
- **What is wrong:** `sweepAll` takes every token in one `unlock`. If one token cannot be transferred to the vault (a paused, blocklisting or max-wallet launchpad token), the whole sweep reverts, and so does `settle`, for all tokens. The per-token `sweep` is gone, so there is no partial way out. The only escape is clearing the hook through the timelock.
- **PoC:** none.
- **Fix:** Sweep each token in a `try`, and leave a failed token as a receivable that NAV excludes. Make `settle` skip it rather than revert.

**R-10. HYPE sent to HyperCore leaves the hedge and NAV once transit closes**
- **Severity:** Low.
- **Where:** `contracts/src/BallastVault.sol:521-522`, `538-547`; `contracts/src/BallastHedger.sol:63`; `contracts/script/Deploy.s.sol:213`.
- **What is wrong:**
  - `transitHype` is cleared on close, with no check on where the HYPE went. The default core spots hold only USDC.
  - After transit closes, HYPE on HyperCore spot is neither hedged nor in NAV. The operator's close also fails when that HYPE is over 2% of NAV, so the guardian has to close it.
  - If HYPE spot is configured in core spots and in `coreSpotIdx`, the hedge counts it twice between landing and close.
- **PoC:** none.
- **Fix:** Require HYPE spot in core spots, and in the hedge, before `sendHypeToCore` is allowed. Reduce `transitHype` by what a HyperCore read shows has arrived.

**R-11. Several recovery actions now need access lists from multisig or timelock transactions**
- **Severity:** Low (operational).
- **Where:** `contracts/src/BallastVault.sol:498-510` and `603-608`.
- **What is wrong:** `resetPpsAnchor`, the guardian's `openTransit`, and owner-dispatched bridges all read HyperCore, so the sending transaction must carry an EIP-2930 access list. The guardian and owner are a multisig and a timelock. Common multisig interfaces may not let you attach one. If the guardian's tooling cannot, settlement stays stopped after any breaker trip.
- **PoC:** none.
- **Fix:** Document and test the path for each role (for example, an EOA signer that sends the Safe transaction with an access list). Consider a reset that takes a guardian-supplied price per share checked against a bound, instead of reading NAV.

**R-12. The dashboard's "not pinned" warning can be replaced by attacker text**
- **Severity:** Low.
- **Where:** `site/index.html:241`, `501-504` and `513`.
- **What is wrong:** The warning uses the single error banner, and every refresh error overwrites it. A malicious vault named by `?vault=` can revert with a message of its choosing, or a hostile `?rpc=` can return one. Within 5 seconds the warning becomes, for example, "Refresh failed: execution reverted: Official Ballast vault". No XSS: the text goes in through `textContent`.
- **PoC:** none.
- **Fix:** Show the unpinned warning in its own banner that nothing else writes to, and disable deposits while unpinned. Pin the vault in the committed file and drop `?rpc=` outside development.

**Checked in the changes and found sound:**
- `checkDispatch` decodes each allowed call's arguments with the same ABI types the CoreAccount uses (no parser differential). It refuses everything else, and caps retryable fees with checked maths.
- The hook's `sweepAll` and `unlockCallback` are reachable only through the hook's own `unlock`, and the claim bookkeeping (`_pendingTokens`, `claimsOf`) stays consistent.
- `_checkStep` cannot be bypassed by repeating a market or making many posts within a window, and the keeper's anchor clamp matches it.
- `_payout`'s gas floor closes I-07.
- The deferred `maxHold` check is right.
- `navReads` counts conservatively.
- The keeper refuses a shared key.
- `buildSideQuote` cannot produce a quote the contract rejects when the anchor matches.
- The Permit2 override is right.
- The hook deployer is creator-only.
- The timelock executor defaults to the proposer.

### Fixes after the re-review (27 Dec 2026)

The re-review's proof-of-concept tests were rewritten as regression tests in `contracts/test/AuditRegression.t.sol` (each attack now fails). Contract suite: 103 tests passing. Keeper: 19. Local end-to-end run and dashboard browser check: passing.

| ID | Status | What changed |
|---|---|---|
| R-01 | Fixed | The breaker compares with an anchor that rolls to the current share price at most once a day (or when the guardian sets it), not with the last settle. `settle(0)` no longer moves it. Small steps can add up to at most 3% a day. |
| R-02 | Fixed | The operator may only bridge into HyperCore (`bridgeToCore`, core perp or spot only). Bridging out of HyperCore and back to Elysium, and agent rotation, are guardian or owner only. Any guardian or owner move marks the open transit as closable only by them. The operator's close tolerance is now 0.25%, so small sends cannot each be closed at once. |
| R-03 | Fixed | The next hedge order needs a HyperCore snapshot newer than the last order's deadline, so the last order has either filled (and shows) or expired. The keeper alerts when a hedge stays off target for 10 cycles. |
| R-04 | Fixed | `settle` uses `navStrict`, which reverts (`StaleMid`) while the vault holds a keeper-priced token whose mid is over an hour old, instead of counting it as zero. Views still show it as zero. The keeper alerts. |
| R-05 | Fixed | The cap is now the cost of the stock still held (`costBasis`), reduced in proportion to what is sold, not by sale proceeds. |
| R-06 | Fixed | A whole-balance withdrawal needs to be worth at least 1 USDC, whatever `minRequest` is. |
| R-07 | Fixed | Settlement has its own pause (`setSettlePaused`) that the guardian can set and lift. A deposit pause no longer stops withdrawals. |
| R-08 | Fixed | ERC-20 `bridgeToElysium` and agent rotation are guardian or owner only. |
| R-09 | Accepted | Listing policy: no token that can block transfers to the vault. Noted in RISKS.md. |
| R-10 | Accepted | `sendHypeToCore` is for the CoreAccount's gas on HyperEVM; that HYPE leaves NAV and the hedge once transit closes. Noted in DESIGN.md and RISKS.md. |
| R-11 | Fixed | `resetPpsAnchor` takes the price the guardian checked and reads nothing from HyperCore. Guardian and owner transit opens, closes and dispatches read nothing either. |
| R-12 | Fixed | The unpinned warning has its own banner that no error can replace, and deposits and withdrawals are off on an unpinned page unless it is opened with `?dev=1`. |
| L-05 (addendum) | Accepted | `setCoreSpots` still does not recheck hedges; noted in the runbook. |
| L-06 (addendum) | Fixed | `setHedge` checks that the asset is listed with the same decimals. |
| M-04 (wording) | Corrected | The hook check only confirms the candidate reports this vault; any contract can. The real protection is the timelock delay. |

A third reviewer checked these fixes; see below.

## Third review (27 Dec 2026)

A new AI reviewer checked the fixes above and looked again with fresh eyes. This is not a professional audit. It found one High, three Medium and several small problems. The High and one of the Mediums need a token that only the keeper can price; a vault holding only HYPE and USDC was not exposed to them.

| ID | Severity | What was wrong | What changed |
|---|---|---|---|
| C3-01 | High | Deposits and withdrawals both used the marked-down value. Someone could sell the vault a hard-to-price token, buy shares cheaply, buy the token back and leave with other people's money (about 2% a day in the test). | `navStrict` returns two values. Withdrawals use the cautious one. Deposits are charged with stock at its plain mid. The breaker watches the plain-mid value, so a sale to the vault no longer looks like a crash. |
| C3-02 | Medium | An hour after the guardian stopped quoting, any leftover of a keeper-priced token froze withdrawals until the two-day timelock acted. | Leftovers that cost under 1 USDC are ignored. The guardian can write a token off (`writeOff`), which also closes its market. |
| C3-03 | Medium | The operator could close many small transfers one by one, each just inside the allowance, and router payments not yet collected lowered the starting point. | The starting point is now per share, moves less than a day apart keep the higher one, and payments are collected first. |
| C3-04 | Medium | Between two of the three listing calls a new token counted as 1 USD. | The runbook lists all three calls in one batch with a 100% haircut first, and the haircut now applies in that branch too. |
| C3-05 | Low | An emptied vault kept its old share-price anchor. | Cleared when no shares are left. |
| C3-06 | Low | One address holding both guardian and operator could lock itself out. | The guardian role is checked first. |
| C3-07 | Low | A market's tokens could be swapped under the same id, keeping the old stock and cost. | Refused. |
| C3-08 | Low | A link with `?dev=1` turned deposits on for any vault. | Works on localhost only. |
| C3-09, C3-10 | Info | Haircut ignored for 1 USD tokens; the runbook gave the wrong tolerance. | Fixed. |

Each attack is replayed in `contracts/test/AuditRound3.t.sol`. `contracts/test/NoFreeValue.t.sol` runs hundreds of random sequences of deposits, trades and withdrawals and checks that nobody leaves richer than they came.

## Fourth review (27 Dec 2026)

Another AI reviewer checked only the fixes from the third review. No Critical or High findings. Three Medium ones remained, all needing a token only the keeper can price.

| ID | Severity | What was wrong | What changed |
|---|---|---|---|
| F4-01 | Medium | A holder could sell a marked-down token to the vault just before someone else's withdrawal, so that person was paid too little, then buy it back. | A markdown can no longer exceed the market's smallest edge (checked in the contract). The vault always buys at least that far under mid, so a sale to it never lowers its value. |
| F4-02 | Medium | A large ordinary withdrawal could trip the breaker for the people who stayed. | The breaker's reference moves with what withdrawals leave behind. |
| F4-03 | Medium | The starting point for cross-chain moves could still be nudged by trading with the vault. | It uses the plain-mid value. |
| F4-04, F4-05 | Low | Odd starting points when there were no shares, or one leftover unit. | Handled. |
| F4-06 | Low | A partial haircut on a 1 USD token reopened C3-01. | Only 0 or 100% allowed there. |
| F4-07 | Low | Writing off a large holding also needs a breaker reset. | In the runbook. |
| F4-08 | Low | A long-tail rally can stop settlement. | Accepted: it fails safe. In RISKS.md. |
| F4-09 | Low | Uncollected router payments could block an honest close. | `closeTransit` collects them first. |

Tests: `contracts/test/AuditRound4.t.sol`. The suite now has 126 tests, all passing, and 5,000 random trading sequences found no free value. The fixes for F4-01 to F4-09 were made by the author and tested, and have not had a fifth review. Get a professional audit before real money.

## Website and app review (27 Dec 2026)

Three more AI reviewers checked the rebuilt website: devices and controls, app security with speed and Vercel, and wording with accessibility. The main findings, all fixed:

- A link could switch deposits on for any vault. Now impossible outside a developer's own computer.
- A deposit that worked could be shown as failed, and a double click could ask twice.
- Holdings and share price looked like a crash while money was crossing. The page now shows the last settled value and says why.
- The page said "nothing to hedge" when it could not read the hedge.
- On a slow line the live sky could fail to appear; storm text could be unreadable without it.
- Turning a phone lost your place; short phones got the sideways layout.
- Fast clicking could make lightning flash more than three times a second. Now once a second at most.
- Several sentences oversold the hedge or read as if the vault were live. Rewritten.

After the fixes the accessibility scanner (axe) found no violations on any page, and Lighthouse gives 98 to 100 for speed on desktop on every page in our test setup.

A last AI reviewer then checked the finished site and found 21 smaller slips left by the quick fixes (for example, demo facts showing while a real vault loads, and a share estimate that was wrong while money was crossing). All fixed and retested.

Not tested anywhere yet: real phones, Safari and Firefox, real wallets, the real Elysium network, and a real Vercel deploy.

## The working app (27 Dec 2026)

After that review the website was rebuilt as a full app: practice mode, six app pages, plain words, five looks. The contracts and keeper did not change. This new website code has been tested by its author but **not** reviewed by separate agents.

What was checked: 13 tests of the practice cloud's rules (no negative balances, no free money, value kept at sunset); a browser walk through every practice action on a desktop and a phone size; the same app against the real contracts on a local chain, where it put money in, served everyone, swapped both ways and took money out; the accessibility scanner on every page in two looks; text contrast from real pixels over the sky in all five looks; pages from 320 to 1920 wide, sideways phones, no 3D graphics, no scripts, reduced motion.

Bugs that this found and fixed: with a real vault the list of waiting requests stopped updating; the diary could lag half a minute behind your own swap; the wallet had to be connected again on every page; a made-up price gust drained the practice cloud unfairly.
