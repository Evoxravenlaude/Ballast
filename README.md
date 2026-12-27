# Ballast

A hedged market-making vault on Elysium. It quotes HYPE-paired tokens on Elysium from its own inventory and hedges what it holds with perps on Hyperliquid, through a HyperCore account the vault contract owns. Anyone can deposit USDC for shares, with low caps.

Testnet build. Uses Kinetiq's EL1Read and EL1Write hooks, which are live in alpha on Elysium testnet only. No professional audit. Independent; not affiliated with Kinetiq, Hyperliquid or Uniswap Labs.

## Layout

| Folder | What |
|---|---|
| `site/` | The website and vault app, ready for Vercel. Plain files, no framework and no build step |
| `contracts/` | Foundry project: `BallastVault`, `BallastBook`, `BallastHedger`, `BallastHook` (Uniswap v4), deploy scripts, tests |
| `keeper/` | TypeScript keeper: quoter, hedger, settler, watchdog |
| `art/` | The program that sculpts the clouds |
| `docs/` | `DEPLOY-VERCEL.md`, `DESIGN.md`, `RUNBOOK.md` (testnet deploy), `RISKS.md`, `AUDIT.md`, `BRAND.md` |
| `scripts/` | `build-site.py` (writes the pages), `serve.py` (local server with Vercel's rules), `setup.sh`, `local-demo.sh` (full run on a local chain), `site-check.py` |

## See the website

```bash
python3 scripts/serve.py       # http://127.0.0.1:8090
```

To put it online, follow `docs/DEPLOY-VERCEL.md`.

## Work on the vault

```bash
./scripts/setup.sh             # libraries at pinned commits, build, keeper packages
(cd contracts && forge test)   # contract tests
(cd keeper && npm test)        # keeper tests
./scripts/local-demo.sh        # local chain, stand-ins for HyperCore, one keeper pass, on-chain checks
```

Then follow `docs/RUNBOOK.md` for testnet.
