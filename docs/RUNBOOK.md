# Ballast: testnet runbook

Elysium testnet is chain 99801 and settles to HyperEVM testnet (998). Kinetiq's testnet factory `F` is `0x4D23afe08Dcc5C482e128918Fc9d88f91AcfD8D7` on both chains. Mainnet factory addresses are still pending; when they ship, repeat these steps with the mainnet values.

Use a keystore account for every key (`cast wallet import ballast-deployer --interactive`). Never put a private key in a file in this repo.

## 0. Setup

```bash
./scripts/setup.sh                 # fetches elysium-lib and v4-core at the tested commits, builds, installs the keeper
(cd contracts && forge test)       # all should pass
./scripts/local-demo.sh            # full run on a local chain with stand-ins (demo data)
```

You need: testnet HYPE on Elysium for gas, testnet HYPE on HyperEVM, an already activated Hyperliquid testnet account holding a little USDC, and the deployer EOA (the same key on both chains).

```bash
export ELYSIUM_RPC=https://testnet-rpc.elysium.kinetiq.xyz
export HYPEREVM_RPC=https://rpc.hyperliquid-testnet.xyz/evm
export ACCOUNT_FACTORY=0x4D23afe08Dcc5C482e128918Fc9d88f91AcfD8D7
export VAULT_SALT=$(cast keccak "ballast-testnet-1")     # new salt per deployment
export DEPLOYER=0x...                                     # your keystore address
```

## 1. Predict the vault address

```bash
cast call $ACCOUNT_FACTORY "computeAddress(address,bytes32)(address)" $DEPLOYER $VAULT_SALT --rpc-url $ELYSIUM_RPC
```

The vault and its CoreAccount will both live at this address `A`.

## 2. Activate `A` on HyperCore first (do not skip)

Before any transaction reveals `A`, send about 0.1 USDC on Hyperliquid testnet from your activated account to `A` (the sender pays a one-time 1 USDC activation fee). Then check:

```bash
curl -s https://api.hyperliquid-testnet.xyz/info -H 'content-type: application/json' \
  -d "{\"type\":\"userRole\",\"user\":\"$A\"}"      # must say "user"
```

If someone approves `A` as their own agent first, the pair is bricked. If that ever happens, pick a new salt.

## 3. Find the shard parent key

`A` maps to one of 32 enclave shards. Kinetiq's script prints it:

```bash
cd contracts/lib/elysium-lib
USER_SALT=$VAULT_SALT FACTORY=$ACCOUNT_FACTORY forge script examples/DeployCoreAccount.s.sol:DeployCoreAccount \
  --sig "predictSameAddress()" --rpc-url $ELYSIUM_RPC --sender $DEPLOYER
SHARD=<printed index>
export SHARD_PARENT_X=$(jq -r ".shards[$SHARD].parentX" config/shards/testnet-99801.json)
export SHARD_PARENT_Y_ODD=$(jq -r ".shards[$SHARD].parentYOdd" config/shards/testnet-99801.json)
cd ../../..
```

## 4. Deploy on Elysium

```bash
export USDC=0x...            # USDC on Elysium testnet (check it is the gateway-bridged token)
export USDC_L1=0x...         # the same USDC on HyperEVM testnet
export L2_GATEWAY_ROUTER=0x... # Elysium's L2 gateway router
export EPOCH=0               # active enclave epoch (see Kinetiq docs)
export POOL_MANAGER=0x...    # Uniswap v4 PoolManager on Elysium testnet
export TIMELOCK_PROPOSER=0x... TIMELOCK_DELAY=172800   # proposer is also the executor unless TIMELOCK_EXECUTOR is set
export QUOTER=0x... GUARDIAN=0x... OPERATOR=0x... TREASURY=0x...   # quoter and operator: two different keys
export TVL_CAP=25000000000 USER_CAP=2500000000 MIN_REQUEST=10000000   # USDC units (6 decimals): 25k, 2.5k, 10
export HYPE_CORE_TOKEN=1105     # HYPE's HyperCore token index (testnet 1105, mainnet 150)
export USDC_CORE_TOKEN=0
export BRIDGE_REFUND_TO=0x...   # an EOA with no code on HyperEVM; receives excess retryable fees
export MAX_RETRYABLE_FEE=50000000000000000   # 0.05 HYPE cap per retryable

cd contracts
forge script script/Deploy.s.sol --rpc-url $ELYSIUM_RPC --account ballast-deployer --sender $DEPLOYER \
  --skip-simulation --broadcast
```

`--skip-simulation` is needed because Elysium's precompiles hold `0xfe` placeholder code that Foundry cannot run; the script stands in for the registry locally and the node runs the real one. The script prints the timelock, book, hedger, vault and hook addresses, plus two calldata blobs for the ownership handover (step 8).

## 5. Deploy the CoreAccount on HyperEVM

Recommended: no HyperEVM owner (Kinetiq's Elysium-only mode). Then nothing can move money off HyperCore without the vault knowing; the operator bridges into HyperCore and the guardian rotates agents and bridges out, all through `vault.dispatchToCore`. The cost is speed on mainnet (each Outbox call takes about a day). With an ops owner, moves are faster, but that owner can bridge money off HyperCore unseen; the share-price breaker only catches moves above 3%.

```bash
export CORE_OPS_OWNER=0x0000000000000000000000000000000000000000   # Elysium-only; or an ops multisig
forge script script/DeployCoreAccount.s.sol --rpc-url $HYPEREVM_RPC --account ballast-deployer --sender $DEPLOYER --broadcast
```

Check both sides:

```bash
cast code $A --rpc-url $HYPEREVM_RPC                                  # 45-byte proxy
cast call $A "elysiumAccount()(address)" --rpc-url $HYPEREVM_RPC      # == A
cast call 0x0000000000000000000000000000000000003335 "linkOf(address)(uint256)" $A --rpc-url $ELYSIUM_RPC
```

## 6. Approve the first trading agent

The guardian multisig sends the call through the vault (fees must fit under `MAX_RETRYABLE_FEE`; the CoreAccount pays them from its own HYPE, so the operator first sends it a little with `sendHypeToCore`). This call reads nothing from HyperCore, so a plain multisig transaction works:

```bash
cast calldata "rotateAndSync(uint256,uint256,uint256)" <maxSubmissionCost> <gasLimit> <maxFeePerGas>
# guardian multisig: vault.dispatchToCore(<that calldata>)
```

When the Outbox message is ready, execute it on HyperEVM (anyone can). With an ops owner instead, it can call `rotateAndSync` on the CoreAccount directly. HyperCore approves the agent in about 350 ms; the retryable reaches the vault on Elysium in 1 to 2 minutes. Agents expire after 60 to 180 days: rotate every 30 days, earlier on mainnet to allow for the Outbox. The keeper's watchdog alerts 21 days ahead.

## 7. Put margin on HyperCore

Through the vault, so it counts as vault money (testnet Outbox takes about 10 HyperEVM blocks; mainnet about a day). These transactions read HyperCore, so send them with an access list (`cast send --access-list`).

1. Operator: `sendUsdcToCore(amount)`. This opens transit and records NAV.
2. Operator: `dispatchToCore(calldata of bridgeToCore(USDC_L1, 0, amount, 0))`. Destination dex 0 is the perp account, so the USDC lands as margin directly (use `4294967295` for spot instead, then `moveCoreUsd`).
3. When both Outbox messages are ready, execute them on HyperEVM in that order (anyone can).
4. Operator: `closeTransit()`. It succeeds only once NAV per share is back within 0.25% of step 1, which shows the money arrived. Moves less than a day apart share the higher starting point, so small shortfalls cannot add up. If the price fell for a real reason, the guardian closes instead.

Settlement is paused from step 1 to step 4. Coming back (to free USDC for withdrawals) is the guardian's job: `dispatchToCore` with `bridgeFromCore(0, amount, 0)` and then `bridgeToElysium(USDC_L1, BRIDGE_REFUND_TO, amount, ...)`. Execute both Outbox messages, wait for the USDC to reach the vault, then the guardian closes transit. The operator cannot close a transit the guardian opened.

## 8. Hand ownership to the timelock

The deploy script already started the handover. The proposer sends the printed `scheduleBatch` calldata to the timelock; after the delay anyone sends the `executeBatch` calldata. Check `owner()` on the vault, book and hedger equals the timelock. After this, every config change (including `setCoreLeverage`, which you should run once the agent is live) goes through the timelock.

## 9. Run the keeper

```bash
cd keeper
cp .env.example .env                    # fill in VAULT, QUOTER_KEY, RUNNER_KEY (keys only here, never committed)
cp keeper.config.example.json keeper.config.json   # set market ids, sizes, pool ids for keeper-priced markets
set -a; . ./.env; set +a
npm run once        # one pass, prints transactions without sending
npm run dry         # all loops, dry run
npm start           # live; Ctrl-C pulls all quotes before exiting
```

The RPC must have a HyperCore source for `eth_createAccessList`. If it does not, quotes for HyperCore-priced markets still work (the keeper declares those reads by hand), but `settle` and `rebalanceHedge` will not; switch RPC.

## 10. Host the site

Set `PINNED_VAULT` (and `PINNED_NETWORK`) in `site/js/config.js`, then deploy with `docs/DEPLOY-VERCEL.md`. With a pinned vault the page ignores address and RPC parameters in links. After changing page text in `scripts/build-site.py`, run `python3 scripts/build-site.py`.

## Routine checks

- Agent expiry (alert at 21 days): `rotateAndSync` from the ops owner.
- Margin use above 50% of account value: add margin (step 7) or lower caps.
- Quotes older than 15 seconds while live: the quoter is stuck; it pulls quotes on shutdown, check its logs.
- Transit open for more than 36 hours: finish or close it; settlement is paused while it is open.
- Share price moved past the breaker (alert `pps-moved`): see Emergencies.
- **Listing a token without a HyperCore price.** Put all three calls in one `scheduleBatch`, so nothing can happen between them: `setAsset` with a haircut of 10,000 (counts for nothing), then `setMarket`, then `setAsset` again with the market id and the real haircut. The contract refuses a haircut above the market's `minEdgeBps`.
- Listing: no fee-on-transfer, rebasing or transfer-blocking tokens (a token that can refuse transfers to the vault blocks `settle`).
- Shrinking `setCoreSpots` below a hedge's `coreSpotIdx` makes that hedge revert: update the hedge first.
- On the live network, check once: Elysium USDC is the gateway-bridged token; the HyperCore account uses standard margin (not unified or portfolio margin, which could count spot USDC twice); enclave latency is well under the hedge cooldown.

## Emergencies

- **Stop trading now:** guardian `pause(true, true)` and `setSettlePaused(true)` on the vault, `setQuotingPaused(true)` and `clearQuotes([...])` on the book. The guardian can restart settlement; only the timelock can unpause swaps and deposits or restart quoting. Settlement (and so withdrawals) stops an hour later if the vault holds a token priced only by the keeper; see `StaleMid` below.
- **Quoter key leaked:** do the above, then through the timelock set a new quoter with `book.setRole("quoter", new)`. A quoter cannot move funds directly, but a bad long-tail price can shift value between depositors, so stop it first.
- **Settlement stopped by the circuit breaker:** find out why the share price moved (money in flight, a bad price, a real loss). When the new price is right, the guardian calls `resetPpsAnchor(pps)` with the price per share it checked. The `PpsMoved` error shows that price first and the old anchor second; it values stock at the plain mid, so it can be a little above the share price on the vault page. It reads nothing from HyperCore, so a plain multisig transaction works.
- **Settlement waiting on a stale long-tail price (`StaleMid`):** restart quoting for that market. If the token can no longer be priced, the guardian pauses deposits and calls `writeOff(token)` on the book: it counts as zero, its market closes and withdrawals move again. If the token was more than 3% of the vault, also call `resetPpsAnchor` with the new price. If the token trades in more than one market, close the others too. Take that market out of the keeper's config too, or its quote posts will fail. Only the timelock can bring the token back. Leftovers that cost under 1 USDC are ignored and never hold up settlement.
- **HyperCore data stale or down:** quotes, settlement and hedging all require live HyperCore data and stop on their own; quotes expire in seconds.
