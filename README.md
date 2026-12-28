# Ballast

A hedged market-making vault on Elysium. It quotes HYPE-paired tokens on Elysium from its own inventory and hedges what it holds with perps on Hyperliquid, through a HyperCore account the vault contract owns. Anyone can deposit USDC for shares, with low caps.

The website has a full app that works today in practice mode: pretend money, the real HYPE price, and the same rules as the vault. The same pages run on a real vault once one is deployed.

Testnet build. Uses Kinetiq's EL1Read and EL1Write hooks, which are live in alpha on Elysium testnet only. No professional audit. Independent; not affiliated with Kinetiq, Hyperliquid or Uniswap Labs.

## Layout

| Folder | What |
|---|---|
| `site/` | The website and app, ready for Vercel. Plain files, no framework and no build step |
| `contracts/` | Foundry project: `BallastVault`, `BallastBook`, `BallastHedger`, `BallastHook` (Uniswap v4), deploy scripts, tests |
| `keeper/` | TypeScript keeper: quoter, hedger, settler, watchdog |
| `art/` | The programs that sculpt the clouds and draw the ink pictures, sun, moon, icons and share picture |
| `docs/` | `DEPLOY-VERCEL.md`, `DESIGN.md`, `RUNBOOK.md` (testnet deploy), `RISKS.md`, `AUDIT.md`, `BRAND.md` |
| `scripts/` | `build-site.py` (writes the pages), `serve.py` (local server with Vercel's rules), `setup.sh`, `local-demo.sh` (full run on a local chain), `site-check.py` (uses the app in a real browser), `engine-test.mjs` (the practice cloud), `words.json` (the dictionary) |

## See the website

```bash
python3 scripts/serve.py       # http://127.0.0.1:8090
```

| Page | What it does |
|---|---|
| `/` | The story: one drop, one day, morning to sunset |
| `/how`, `/risks`, `/words`, `/progress` | How it works, what can go wrong, every odd word explained, what is done |
| `/app` | My sky: what you have, a first-day checklist, the HYPE price, the sun on its way down |
| `/money`, `/swap` | Put in and take out, swap HYPE and USDC |
| `/cloud`, `/diary` | How the pot is doing, everything that happened |
| `/weather` | Try a storm: draw a price for one day and see what it does to $100 |

After changing words or pages, run `python3 scripts/build-site.py`.

To put it online, follow `docs/DEPLOY-VERCEL.md`.

## Work on the vault

```bash
./scripts/setup.sh             # libraries at pinned commits, build, keeper packages
(cd contracts && forge test)   # contract tests
(cd keeper && npm test)        # keeper tests
node scripts/engine-test.mjs   # practice cloud tests
./scripts/local-demo.sh        # local chain, stand-ins for HyperCore, one keeper pass, on-chain checks
```

Then follow `docs/RUNBOOK.md` for testnet.
