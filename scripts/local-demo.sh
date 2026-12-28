#!/usr/bin/env bash
# Local end-to-end demo on anvil (no real network, no real funds). Every price is demo data.
#  1. starts anvil as chain 99801 and installs stand-ins for Elysium's HyperCore precompiles
#  2. deploys the full Ballast stack, seeds a settled deposit, queues a second one, gives the vault 5 HYPE
#  3. starts a local stand-in for Hyperliquid's info API
#  4. runs one pass of the keeper (quote, hedge, settle, watch) with real transactions on anvil
#  5. checks the results on chain
# Needs: foundry (anvil, forge, cast), node 20+, and `npm install` in keeper/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8545}"
RPC="http://127.0.0.1:${PORT}"
# Anvil's public test mnemonic (local only; these accounts hold no real value).
MNEMONIC="test test test test test test test test test test test junk"
K0="$(cast wallet private-key --mnemonic "$MNEMONIC" --mnemonic-index 0)"
K1="$(cast wallet private-key --mnemonic "$MNEMONIC" --mnemonic-index 1)"
K2="$(cast wallet private-key --mnemonic "$MNEMONIC" --mnemonic-index 2)"
QUOTER="$(cast wallet address "$K1")"

anvil --chain-id 99801 --port "$PORT" --silent &
ANVIL_PID=$!
node "$ROOT/keeper/scripts/hl-stub.mjs" > /tmp/ballast-hl-stub.log 2>&1 &
STUB_PID=$!
trap 'kill $ANVIL_PID $STUB_PID 2>/dev/null || true' EXIT
for _ in $(seq 1 50); do cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 0.2; done

echo "== install precompile stand-ins (demo) =="
( cd "$ROOT/contracts" && forge build -q )
code() { node -e "console.log(require('$ROOT/contracts/out/'+process.argv[1]+'.sol/'+process.argv[2]+'.json').deployedBytecode.object)" "$1" "$2"; }
setcode() { cast rpc anvil_setCode "$1" "$2" --rpc-url "$RPC" >/dev/null; }
PC="$(code LocalMocks LocalPrecompile)"
setcode 0x0000000000000000000000000000000000000E15 "$(code LocalMocks LocalCore)"
for a in 0806 080A 080F 0801 0813; do setcode "0x000000000000000000000000000000000000$a" "$PC"; done
LANE="$(code EL1WriteTestBase MockEL1Write)"
setcode 0x0000000000000000000000000000000000003333 "$LANE"
setcode 0x0000000000000000000000000000000000003334 "$LANE"
setcode 0x0000000000000000000000000000000000003335 "$(code EL1WriteTestBase MockEL1WriteRegistry)"
setcode 0x0000000000000000000000000000000000000064 "$(code BallastTestBase MockArbSys)"

echo "== deploy (demo) =="
if ! ( cd "$ROOT/contracts" && DEMO_QUOTER="$QUOTER" forge script script/local/LocalDemo.s.sol \
    --rpc-url "$RPC" --private-key "$K0" --broadcast --slow --gas-estimate-multiplier 200 > /tmp/ballast-deploy.log 2>&1 ); then
  tail -5 /tmp/ballast-deploy.log
  B="$ROOT/contracts/broadcast/LocalDemo.s.sol/99801/run-latest.json"
  for h in $(jq -r '.transactions[].hash // empty' "$B"); do
    st="$(cast receipt "$h" status --rpc-url "$RPC" 2>/dev/null || echo missing)"
    if [ "$st" != "1 (success)" ]; then echo "failed tx $h ($st)"; cast run "$h" --rpc-url "$RPC" 2>&1 | tail -25; break; fi
  done
  exit 1
fi
J="$ROOT/contracts/out/local-demo.json"
VAULT="$(node -e "console.log(require('$J').vault)")"
BOOK="$(node -e "console.log(require('$J').book)")"
HEDGER="$(node -e "console.log(require('$J').hedger)")"
echo "vault $VAULT"
# 5 HYPE of inventory for the hedger to act on (anvil balance cheat; demo only).
cast rpc anvil_setBalance "$VAULT" 0x4563918244F40000 --rpc-url "$RPC" >/dev/null

cat > "$ROOT/keeper/keeper.config.local.json" <<JSON
{
  "markets": [
    { "id": 1, "kind": "hl", "hlCoin": "HYPE", "halfSpreadBps": 8, "safetyBps": 2, "maxSkewBps": 10,
      "maxNetBase": "100e18", "maxPerSide": "20e18", "maxRefDeviationBps": 50, "hedgeId": 0 }
  ],
  "hedges": [0],
  "intervals": { "settleMs": 3600000 },
  "settleMaxItems": 25
}
JSON

echo "== keeper, one pass =="
( cd "$ROOT/keeper" && NETWORK=testnet ELYSIUM_RPC="$RPC" HL_API="http://127.0.0.1:8787" VAULT="$VAULT" \
    KEEPER_CONFIG=keeper.config.local.json QUOTER_KEY="$K1" RUNNER_KEY="$K2" npx tsx src/index.ts --once )

echo "== checks =="
Q="$(cast call "$BOOK" "quotes(uint256)(uint128,uint128,uint128,uint128,uint128,uint64)" 1 --rpc-url "$RPC")"
echo "quote (mid, bid, ask, bidSize, askSize, postedMs):"; echo "$Q"
QL="$(cast call "$VAULT" "queueLengths()(uint256,uint256,uint256,uint256)" --rpc-url "$RPC" | tr '\n' ' ')"
echo "queue (depLen depHead wdLen wdHead): $QL"
H="$(cast call "$HEDGER" "getHedge(uint256)((address,uint8,uint32,uint8,uint16,uint16,uint64,uint64,uint32,uint32,int64,bool,uint64,uint64,uint64))" 0 --rpc-url "$RPC")"
echo "hedge: $H"
NAV="$(cast call "$VAULT" "nav()(uint256)" --rpc-url "$RPC")"
echo "nav (USDC units): $NAV"

fail=0
[ "$(echo "$Q" | sed -n 4p | awk '{print $1}')" != "0" ] || { echo "FAIL: no bid size posted"; fail=1; }
[ "$(echo "$QL" | awk '{print $2}')" = "2" ] || { echo "FAIL: queued deposit not settled"; fail=1; }
echo "$H" | grep -q ", 0, 0, 0)$" && { echo "FAIL: no hedge order sent"; fail=1; }
[ $fail = 0 ] && echo "LOCAL DEMO OK (demo data)" || exit 1

# Optional: run another command while the chain is still up (used for the site browser test).
if [ -n "${AFTER_CMD:-}" ]; then
  export RPC VAULT BOOK HEDGER
  # The keeper as a loop, so prices stay fresh while the site is being tested.
  export KEEPER_LOOP="cd '$ROOT/keeper' && NETWORK=testnet ELYSIUM_RPC='$RPC' HL_API='http://127.0.0.1:8787' VAULT='$VAULT' KEEPER_CONFIG=keeper.config.local.json QUOTER_KEY='$K1' RUNNER_KEY='$K2' exec node_modules/.bin/tsx src/index.ts"
  export DEMO_USDC="$(node -e "console.log(require('$J').usdc)")"
  bash -c "$AFTER_CMD"
fi
