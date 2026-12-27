#!/usr/bin/env bash
# Fetches the two Solidity libraries at the exact commits this build was tested against, then installs the
# keeper's packages. Run once after unpacking. Needs git, foundry and node 20+.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LIB="$ROOT/contracts/lib"
mkdir -p "$LIB"

fetch() { # name url commit submodules...
  local name="$1" url="$2" commit="$3"; shift 3
  local dir="$LIB/$name"
  if [ -L "$dir" ]; then rm "$dir"; fi
  if [ ! -d "$dir/.git" ]; then git clone --quiet "$url" "$dir"; fi
  git -C "$dir" fetch --quiet origin "$commit" || true
  git -C "$dir" checkout --quiet "$commit"
  for sm in "$@"; do git -C "$dir" submodule update --init --quiet "$sm"; done
  echo "$name @ $(git -C "$dir" rev-parse --short HEAD)"
}

# Kinetiq elysium-lib, 26 Dec 2026 (EL1Read / EL1Write / CoreAccount, testnet alpha)
fetch elysium-lib https://github.com/kinetiq-research/elysium-lib.git 964f690b03d0b842a5c69f569a9f6eae5858a822 \
  lib/forge-std lib/openzeppelin-contracts lib/solady
# Uniswap v4-core
fetch v4-core https://github.com/Uniswap/v4-core.git bea7f6d1c11cd5dc4f0d5151ffa37a1c239feee6 lib/solmate

( cd "$ROOT/contracts" && forge build )
( cd "$ROOT/keeper" && npm ci --no-audit --no-fund --legacy-peer-deps )
echo "Setup done. Try: (cd contracts && forge test) and ./scripts/local-demo.sh"
