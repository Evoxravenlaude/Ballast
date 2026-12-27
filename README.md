# Ballast

A hedged market-making vault on Elysium (working name). It quotes HYPE-paired tokens on Elysium from its own inventory and hedges what it holds with perps on Hyperliquid, through a HyperCore account the vault contract owns. Anyone can deposit USDC for shares, with low caps.

Testnet build. Uses Kinetiq's EL1Read / EL1Write hooks, which are live in alpha on Elysium testnet only. Unaudited. Independent; not affiliated with Kinetiq, Hyperliquid or Uniswap Labs.

## Layout

| Folder | What |
|---|---|
| `contracts/` | Foundry project: `BallastVault`, `BallastBook`, `BallastHedger`, `BallastHook` (Uniswap v4), deploy scripts, 103 tests |
| `keeper/` | TypeScript keeper: quoter, hedger, settler, watchdog |
| `site/` | The website: Story, How it floats, Weather (risks), Flight log and the Vault app. Static files, no framework. `build.py` writes the pages; `js/sky.js` draws the sky, `js/craft.js` holds the small interactions |
| `docs/` | `DESIGN.md`, `RUNBOOK.md` (testnet deploy), `RISKS.md`, `AUDIT.md` |
| `scripts/` | `setup.sh`, `local-demo.sh` (full run on a local chain), `site-check.py` |

## Quick start

```bash
./scripts/setup.sh             # libraries at pinned commits, build, keeper packages
(cd contracts && forge test)   # contract tests
(cd keeper && npm test)        # keeper tests
./scripts/local-demo.sh        # local chain, stand-ins for HyperCore, one keeper pass, on-chain checks
```

Then follow `docs/RUNBOOK.md` for testnet.
