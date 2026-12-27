#!/usr/bin/env python3
"""Writes the website's HTML pages into site/. Run: python3 scripts/build-site.py
Links have no .html ending (Vercel serves clean addresses). For a plain file host: build-site.py --ext .html [folder]"""
import argparse, re
from pathlib import Path
a = argparse.ArgumentParser(); a.add_argument("out", nargs="?", default=str(Path(__file__).parent.parent / "site")); a.add_argument("--ext", default=""); a.add_argument("--origin", default="", help="site address for share pictures, e.g. https://example.com"); A = a.parse_args()
OUT = Path(A.out); E = A.ext; B = "" if E else "/"  # B: where css, js, img and fonts live
HOME = "index.html" if E else "/"
L = lambda f: HOME if f == "index" else f"{B}{f}{E}"
PINNED = re.search(r'PINNED_VAULT = "(0x[0-9a-fA-F]{40})"', (Path(__file__).parent.parent / "site/js/config.js").read_text())
GO, GO_SHORT = ("Open the vault", "Vault") if PINNED else ("Try the demo", "Demo")  # the words change by themselves once a vault is pinned
STATUS, CLOUD = ("It runs with test money only.", "This cloud runs on Elysium testnet, with test money.") if PINNED else ("It isn't live.", "There's no live cloud yet. Ballast has only run on a private practice chain, with test money.")
TESTS = 126  # contract tests that pass (forge test)
NAV = [("index", "Story"), ("how", "How it works"), ("risks", "Risks"), ("progress", "Progress"), ("vault", "Vault")]
SAY = {"index": "Follow one drop through the sky", "how": "What's inside the cloud", "risks": "A cloud atlas of what can go wrong", "progress": "The forecast", "vault": "Open the app" if PINNED else "Practise with demo money"}

def shell(file, title, desc, body, js, sky=True, cls="", mods=("common",)):
    here = lambda f: ' aria-current="page"' if f == file else ""
    top = "".join(f'<a href="{L(f)}"{here(f)}>{t}</a>' for f, t in NAV[:4])
    big = "".join(f'<li><a href="{L(f)}"{here(f)}><b>{t}</b><span>{SAY[f]}</span></a></li>' for f, t in NAV)
    foot = "".join(f'<li><a href="{L(f)}">{t}</a></li>' for f, t in NAV)
    canon = f'<link rel="canonical" href="{A.origin}/{"" if file == "index" else file}">\n<meta property="og:url" content="{A.origin}/{"" if file == "index" else file}">\n' if A.origin else ""
    (OUT / f"{file}.html").write_text(f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="claude:search" content="{desc} Part of the Ballast website: a market-making vault explained through the life of one drop of water, with realistic sculpted clouds lit by a moving sun, an atlas of risks and a demo vault app.">
<meta name="description" content="{desc}">
{canon}<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}"><meta property="og:type" content="website"><meta property="og:image" content="{A.origin or ""}{B}img/share.jpg"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#3d9deb">
<link rel="icon" href="{B}img/mark.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="{B}img/icon-180.png">
<link rel="preload" href="{B}fonts/caprasimo-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{B}fonts/figtree-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
{"".join(f'<link rel="modulepreload" href="{B}js/{m}.js">' for m in mods)}
<link rel="stylesheet" href="{B}css/site.css">
{f'<noscript><link rel="stylesheet" href="{B}css/still.css"></noscript>' if sky else ""}
</head>
<body class="{cls}">
<a class="skip" href="#main">Skip to the page</a>
{'<canvas id="sky" aria-hidden="true"></canvas><canvas id="air" aria-hidden="true"></canvas>' if sky else ""}
<header id="top"><nav aria-label="Pages">{top}</nav><button id="menuBtn" class="plain" aria-haspopup="dialog">Menu</button>
<a class="word" href="{HOME}">Ballast</a>
<div class="end">{'<span id="alt" aria-hidden="true"></span><button class="pause calmer" aria-pressed="false" aria-label="Calm the motion"></button>' if sky else ""}<a class="go" href="{L("vault")}"{here("vault")} data-s="{GO_SHORT}">{GO}</a></div></header>
<dialog id="menu" aria-label="Menu"><button class="plain" id="menuX">Close</button><ul>{big}</ul><button class="plain calmer" aria-pressed="false">Calm the motion</button><img src="{B}img/bank-lit.webp" alt="" loading="lazy" width="2048" height="512"></dialog>
{body}
<footer id="home" data-act="home"><div class="horizon" aria-hidden="true"><img src="{B}img/word-lit.webp" alt="" loading="lazy" width="1200" height="409"><img src="{B}img/word-lit.webp" alt="" loading="lazy" width="1200" height="409"></div>
<div class="under"><div class="legal"><p>Ballast is a test build for Elysium testnet. No professional firm has audited it. You can lose money in a vault like this, and nothing here promises a return. It isn't offered to US persons.</p>
<p>Independent. Not affiliated with Kinetiq, Hyperliquid or Uniswap Labs.</p></div><ul>{foot}</ul>
<div><button class="plain calmer" aria-pressed="false">Calm the motion</button><p class="tiny">A cloud's weight: <a href="https://www.usgs.gov/water-science-school/science/how-much-does-a-cloud-weigh">USGS</a>. Cloud types: <a href="https://cloudatlas.wmo.int">International Cloud Atlas, WMO</a>.</p></div></div></footer>
<script type="module" src="{B}js/{js}.js"></script>
</body>
</html>
''')

rng = lambda i, lo, hi, v, st=1: f'<input type="range" id="{i}" min="{lo}" max="{hi}" value="{v}" step="{st}">'

shell("index", "Ballast: a cloud weighs 500 tonnes and floats anyway", f"A test build of a market-making vault for Elysium. It holds HYPE and a matching short on Hyperliquid. {"Test money only." if PINNED else "Not live."}", f'''<ol class="scale" aria-hidden="true"><li>3,000 m</li><li>2,000 m</li><li>1,000 m</li><li>Sea</li><i></i></ol>
<div id="you" aria-hidden="true"><svg viewBox="0 0 30 40"><defs><radialGradient id="dg" cx=".36" cy=".62" r=".7"><stop offset="0" stop-color="#d8f1ff"/><stop offset=".5" stop-color="#4fb0f2"/><stop offset="1" stop-color="#1767ad"/></radialGradient></defs><path d="M15 1c4 9 12 15 12 25a12 12 0 0 1-24 0C3 16 11 10 15 1z" fill="url(#dg)"/><ellipse cx="10.500" cy="25" rx="2.600" ry="4.600" fill="#fff" opacity=".85" transform="rotate(14 10 25)"/></svg><span>you</span></div>
<main id="main">
<section class="act first" data-act="top"><div class="hold"><img class="still" src="{B}img/hero-lit.webp" alt="" width="1000" height="625" fetchpriority="high"><div class="txt wide"><h1>A cloud weighs 500 tonnes. It floats anyway.</h1>
<p class="lead">Ballast is a test build of a vault that trades HYPE, a crypto coin. It balances the HYPE it holds with an equal bet that HYPE will fall. When that balance slips, it loses money. {STATUS}</p>
<p class="row"><a class="btn" href="#sea">Follow one drop</a><a class="more" href="{L("vault")}">{GO}</a></p><p class="tiny"><button class="plain" id="nudge">Give the cloud a push</button> <span id="nudged" role="status"></span></p></div></div></section>
<section class="act" data-act="sea" id="sea"><div class="hold"><div class="txt"><h2>You start as one drop</h2><p class="lead">Say you have 100 USDC, a digital dollar. That's your drop. On its own it just sits in the sea, so the sun lifts it.</p><p class="row"><a class="btn" href="#gather">Let it rise</a></p></div></div></section>
<section class="act" data-act="gather" id="gather"><div class="hold"><div class="txt"><h2>Drops join up</h2><p class="lead">Everyone's deposits make one cloud, and you own the share you put in.</p>
<div class="tool"><label for="mine">You put in<output id="mineO" aria-live="off">100 USDC</output></label>{rng("mine", 10, 1000, 100, 10)}<label for="rest">Everyone else<output id="restO" aria-live="off">900 USDC</output></label>{rng("rest", 0, 5000, 900, 50)}<p class="say">You own <b id="own">10.0%</b> of the cloud.</p></div></div></div></section>
<section class="act right" data-act="trade" id="trade"><div class="hold"><div class="txt"><h2>The cloud trades</h2><p class="lead">Traders, drawn here as birds, come by with HYPE to sell or USDC to spend. The cloud buys a little under the market price and sells a little over it.</p>
<div class="tool"><dl class="ladder"><div id="ask"><dt>It sells at</dt><dd>$30.05</dd></div><div class="mid"><dt>Market</dt><dd>$30.025</dd></div><div id="bid"><dt>It buys at</dt><dd>$30.00</dd></div></dl>
<p class="row"><button class="btn" id="sell">Sell it 1 HYPE</button><button class="btn alt" id="buy">Buy 1 HYPE</button></p><p class="say" aria-live="polite"><span id="deal">40 HYPE on board.</span> Gap earned, before costs: <b id="kept">$0.00</b></p><p class="tiny">Example prices. One bad move can cost more than many gaps earn.</p></div></div></div></section>
<section class="act long" data-act="weight" id="weight"><div class="hold"><div class="txt"><h2>Every coin has weight</h2><p class="lead">The cloud has to hold the HYPE it buys, so when HYPE falls, the cloud falls too. To offset that, the vault opens a short on Hyperliquid: a bet of the same size that gains when HYPE falls. That's the air pushing back.</p>
<div class="tool"><label for="px">HYPE's price moves<output id="pxO" aria-live="off">−20%</output></label>{rng("px", -30, 30, -20)}<label class="flip"><input type="checkbox" role="switch" id="airOn"><i></i>Air pushing back</label>
<dl class="sums"><div><dt>Coins</dt><dd id="sCoins">−$240</dd></div><div><dt>Short</dt><dd id="sShort">None</dd></div><div class="net"><dt>Together</dt><dd id="sNet">−$240</dd></div></dl><p class="tiny">An example with HYPE at $30. Real life adds fees, the running cost of the short and seconds of delay. If HYPE climbs fast, the short itself can be closed out.</p></div></div></div></section>
<section class="act mid" data-act="storm" id="storm"><div class="hold"><div class="txt"><h2>Some days the air can't keep up</h2><p class="lead">Prices can jump before the short catches up, and the short itself can be closed out. On those days the cloud loses money, and so do you.</p><p class="row"><a class="btn light" href="{L("risks")}">See every risk</a></p></div></div></section>
<section class="act right" data-act="rain" id="rain"><div class="hold"><div class="txt"><h2>When you leave, it rains</h2><p class="lead">Ask to withdraw and your share comes back as USDC, at the price when you are paid. That can take a day or more, and it can be less than you put in.</p><p class="row"><button class="btn" id="pour">Make it rain</button><a class="more" href="{L("progress")}">See the forecast</a></p><p class="tiny">{CLOUD}</p><p class="say small" id="poured" role="status"></p></div></div></section>
</main>''', "story", mods=("common", "sky", "air"))

SIZE = {k: round(640 * h / w) for k, (w, h) in {"cu1": (560, 350), "cb": (640, 512), "cu3": (480, 360)}.items()}
def page(file, title, desc, h1, lead, body, js, img, cls="", mods=("common",)):
    shell(file, title, desc, f'''<main id="main" class="page"><div class="crown"><img class="species" src="{B}img/{img}-lit.webp" alt="" width="640" height="{SIZE[img]}" fetchpriority="high"><div class="crownText"><h1>{h1}</h1>{lead}</div><img class="bank" src="{B}img/bank-lit.webp" alt="" width="2048" height="512"></div>
<div class="ground">{body}</div></main>''', js, sky=False, cls=cls, mods=mods)

parts = [("vault", "The vault", "Holds the money. It issues shares, keeps the queue, fills trades and sends hedge orders. Money can leave it only to a trader, to someone withdrawing, to the fee treasury, or to the vault's own Hyperliquid account."),
 ("book", "The book", "Sets the rules on price. It checks every quote against Hyperliquid's live price and refuses one that's too generous. A quote lasts about two seconds, so an old price can only hurt the vault briefly."),
 ("hook", "The hook", "The door for other apps. It lets apps that use Uniswap v4 trade with the vault, at the vault's own price."),
 ("hedger", "The hedger", "The air underneath. It compares the HYPE on board with the short on Hyperliquid and sizes the next order to close the gap. Anyone can trigger it."),
 ("keeper", "The keeper", "A program that runs outside the contracts, day and night. It posts prices, triggers hedges and settles the queue. The key that posts prices can't take money out, but bad prices could still cost the vault.")]
page("how", "How Ballast works", "The parts of the vault, one trade second by second, and the limits written into the contracts.", "What's inside the cloud", '<p class="lead">Four contracts and one program. Touch a part to see what it does.</p>', f'''
<section class="anatomy" aria-label="Parts of the vault"><div class="plate"><img src="{B}img/hero-lit.webp" alt="A large cumulus cloud with its parts marked" width="1000" height="625">{"".join(f'<button class="dot" data-part="{k}" aria-label="{n}"><span>{n}</span></button>' for k, n, _ in parts)}</div>
<div class="partlist">{"".join(f'<details name="part" id="p-{k}"{" open" if k == "vault" else ""}><summary>{n}</summary><p>{t}</p></details>' for k, n, t in parts)}</div></section>
<section class="second"><div class="head"><h2>One trade, second by second</h2><p>Someone sells the vault 10 HYPE. Drag through the next eight seconds.</p></div>
<div class="chart" id="chart"><svg id="plot" role="img" aria-label="HYPE held steps from 40 to 50 after one second. The short follows from 40 to 50 about two seconds later. The space between them is HYPE with no short yet."></svg></div>
<div class="scrub"><label class="sr" for="time">Seconds</label>{rng("time", 0, 8, 0, 0.05)}<button class="btn alt" id="play">Play</button><output id="timeO" aria-live="off">0.0 s</output></div><p class="story" id="beat" aria-live="polite"></p><p class="tiny">Example timings, close to the test settings. A real gap can be longer.</p></section>
<section class="twocol"><div><h2>Going in</h2><p>You ask to deposit USDC. It waits, untouched, until the next settlement, when the vault works out its value and serves the queue. Then it becomes shares at that moment's price.</p><p>You can take a waiting request back after one day. The wait stops people from watching the price and backing out only when it suits them.</p></div>
<div><h2>Coming out</h2><p>You hand in shares and get USDC at the next settlement, in order, at the same price as everyone else in that round.</p><p>If most of the money is on Hyperliquid, you wait while some is brought back. On mainnet that crossing would take about a day.</p></div></section>
<section class="limits"><h2>Limits the contracts enforce</h2><dl>
<div><dt>Smallest edge on HYPE's price</dt><dd>0.06%</dd><dd class="note">When posted, each HYPE price must be this much better for the vault than Hyperliquid's.</dd></div>
<div><dt>Life of a quote</dt><dd>2 s</dd><dd class="note">After that nobody can trade on it.</dd></div>
<div><dt>Largest move in share price</dt><dd>3%</dd><dd class="note">If the share price is further than this from its daily reference, deposits and withdrawals stop until a person checks why.</dd></div>
<div><dt>Wait before the team's setting changes</dt><dd>2 days</dd><dd class="note">In public. The guardian can act at once, including stopping withdrawals.</dd></div>
<div><dt>Most the team can take from trading fees</dt><dd>50%</dd><dd class="note">The test build takes 20% of a 0.02% trading fee. The rest stays in the cloud.</dd></div></dl><p class="tiny">The 50% cap is fixed. The owner can change the others after the two-day wait.</p></section>''', "how", "cu1", "p-how")

atlas = [("cb", "Cumulonimbus", "the storm cloud", "The price can move faster than the short", "A trade lands, the price jumps, and the matching short is still on its way. The vault pays for that gap.", "Each trade is capped, and so is each hour's total. Quotes expire after about two seconds.", "A violent hour still costs money. On quiet days, fees and the running cost of the short can cost more than the gap earns."),
 ("fractus", "Fractus", "torn scraps of cloud", "Some tokens can't be hedged", "Most new HYPE-paired tokens can't be shorted on Hyperliquid. If the vault trades them, it simply holds them.", "Each token has a limit on what the vault may spend, and is never counted at more than it cost.", "Any of them can go to zero."),
 ("fog", "Fog", "stratus that touches the ground", "The vault sees Hyperliquid slightly late", "Prices arrive as a snapshot 150 to 350 milliseconds old, passed along by the one computer that orders Elysium's transactions. Nothing proves the snapshot is right.", "If the picture gets too old, the vault stops quoting, hedging and settling.", "A wrong snapshot that looks fresh could still misprice things."),
 ("virga", "Virga", "rain that dries up before it lands", "Your withdrawal can wait", "Bringing money back from Hyperliquid takes about a day on mainnet, and a person has to start it. Nobody is paid while it is on the way, or while settlement is stopped.", "Requests are paid in order, and everyone in a round gets the same price.", "Nobody can promise you a day or an hour."),
 ("cavum", "Fallstreak hole", "cavum, a hole punched in a cloud", "The short itself can be closed out", "The short is a leveraged position and needs money behind it. If HYPE climbs hard and that money runs low, Hyperliquid can close it. Topping it up from Elysium takes about a day on mainnet.", "The plan is low leverage, with an alarm at half of the margin used.", "A fast enough climb beats any alarm."),
 ("contrail", "Contrail", "homogenitus, a cloud made by people", "People hold some of the keys", "A group of team keys can change limits, list tokens and choose who sets prices. A guardian can stop trading and withdrawals at once. A bad choice could cost depositors money.", "The team's setting changes wait two days in public.", "You are still trusting them."),
 ("asperitas", "Asperitas", "only added to the official atlas in 2017", "The code is young", "No professional firm has audited it. AI agents attacked it in several rounds, and the serious holes they found were fixed.", "Each attack is now replayed as a test, to check it no longer works.", "The Hyperliquid access it relies on is itself in alpha, on testnet only.")]
page("risks", "Ballast risks: a cloud atlas", "Seven things that can go wrong with the vault, each shown as a real type of cloud.", "A cloud atlas of what can go wrong", '<p class="lead">Seven risks, each paired with a real type of cloud. Read these before you think about any upside.</p>', f'''
<nav class="contact" aria-label="Risks">{"".join(f'<a href="#{k}"><img src="{B}img/{k}-sm.webp" alt="" loading="lazy" width="320" height="{256 if k == "cb" else 230}"><span>{n}</span></a>' for k, n, *_ in atlas)}</nav>
<div class="atlas"><div class="stage" aria-hidden="true"><canvas id="sky"></canvas></div><div class="entries">{"".join(f'<article id="{k}" data-k="{k}"><div class="pic" aria-hidden="true"><img src="{B}img/{k}-lit.webp" alt="" loading="lazy" width="640" height="{512 if k == "cb" else 461}"></div><h2>{h}</h2><p class="kind">{n}, {c}</p><p>{t}</p><dl><div><dt>What limits it</dt><dd>{l}</dd></div><div><dt>What is left</dt><dd>{r}</dd></div></dl></article>' for k, n, c, h, t, l, r in atlas)}</div></div>''', "risks", "cb", "p-risks", ("common", "sky"))

days = [("Built", "Clear", "sun", "Four contracts and the keeper, the program that posts prices and triggers hedges."),
 ("Tested", "Clear", "sun", "{TESTS} contract tests pass. The whole system has run from deposit to hedge on a private practice chain, with made-up prices."),
 ("Attacked", "Mostly clear", "part", "AI agents tried to break the contracts in several rounds. They found ways to take other people's money by bending the share price. Those are closed, and each attack is now replayed as a test, to check it no longer works."),
 ("Public testnet", "Next", "cloud", "Kinetiq switched on Hyperliquid access for contracts on Elysium's testnet, in alpha, on 24 December 2026. Ballast goes there next, with HYPE and USDC only."),
 ("Professional audit", "After that", "fog", "Before anyone's real money goes near it."),
 ("Mainnet", "No date", "far", "It depends on Kinetiq opening the same access on Elysium mainnet. Limits would start low.")]
page("progress", "Ballast progress: the forecast", "What is built, what has been checked and what comes next.", "The forecast", '<p class="lead">Three stages behind us, three ahead. No promises about the weather.</p>', f'''
<section class="week" id="week">{"".join(f"""<svg class="line{c}" aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 600 100"><path d="M0 74 C60 74 60 30 120 34 S200 66 260 58 S330 20 380 28 S470 70 520 60 S570 40 600 44"/></svg>""" for c in ("", " done"))}
<ol>{"".join(f'<li class="{w}{" now" if i == 2 else ""}"><div class="icon" aria-hidden="true"><i></i>{"" if w == "sun" else f"""<img src="{B}img/{"fog" if w == "fog" else "cu3" if w != "far" else "cu1"}-lit.webp" alt="" width="480" height="360">"""}</div><h2>{t}</h2><p class="kind">{s}</p><p>{d}</p></li>' for i, (t, s, w, d) in enumerate(days))}</ol></section>'''.replace("{TESTS}", str(TESTS)), "progress", "cu3", "p-progress")

shell("vault", "Ballast vault", "What the vault holds, its prices and hedges, and your position.", f'''<main id="main" class="page app"><div class="crown"><div class="crownText"><p class="where"><span id="net">Demo, not connected to any network</span> <span id="who"></span></p><h1 id="state">{"Reading the sky" if PINNED else "Level. The short is within 0.4% of its HYPE."}</h1><p class="lead" id="stateSub">{"" if PINNED else "It holds 51.2 HYPE and its short is 51."}</p><ul class="flags" id="status" aria-label="Status">{"" if PINNED else "<li class=good>Trading on</li><li class=good>Deposits open</li><li class=good>No money in transit</li>"}</ul></div><img class="bank" src="{B}img/bank-lit.webp" alt="" width="2048" height="512"></div>
<div class="ground"><noscript><p class="notice">This page needs JavaScript to read a vault or run the practice.</p></noscript><p class="notice" id="demo">Demo data. Nothing on this page is live.</p><p class="notice" id="unpinned" hidden></p><p class="notice bad" id="err" role="alert" hidden></p>
<div class="desk"><div class="left">
<dl class="figures"><div><dt>Everything it holds</dt><dd id="nav">-</dd><dd class="note" id="navSub"></dd></div><div><dt>One share</dt><dd id="pps">-</dd><dd class="note" id="ppsSub"></dd></div><div><dt>Room left</dt><dd id="cap">-</dd><dd class="note" id="capSub"></dd></div><div><dt>Waiting</dt><dd id="queue">-</dd><dd class="note" id="queueSub"></dd></div></dl>
<section><h2>Weight and air</h2><p class="about">What the vault holds, against its short on Hyperliquid. The closer the bars, the better it is covered.</p><div id="hedges"></div></section>
<section><h2>Where the money is</h2><div class="split" id="split" aria-hidden="true"></div><dl class="places" id="breakdown"></dl></section>
<section><h2>Prices on offer</h2><div id="quotes" class="quotes"></div></section>
<section id="histBox"><h2 id="histT">Share price at each settlement (demo)</h2><div class="chart" id="hist"></div><table class="sr" id="histTab"></table></section>
<section><h2>Lately</h2><ol id="events" class="events"></ol></section></div>
<aside class="ticket" id="ticket"><div class="tabs" role="tablist" aria-label="Deposit or withdraw"><button role="tab" id="tabDep" aria-controls="pane" aria-selected="true">Deposit</button><button role="tab" id="tabWd" aria-controls="pane" aria-selected="false" tabindex="-1">Withdraw</button></div>
<div id="pane" role="tabpanel" aria-labelledby="tabDep"><form id="form" novalidate><label for="amt" id="amtL">USDC to deposit</label><div class="amount"><input id="amt" inputmode="decimal" autocomplete="off" placeholder="0" aria-describedby="est amtErr"><button type="button" class="plain" id="max">Max</button></div><p class="err" id="amtErr" role="alert"></p><p id="est" class="tiny"></p>
<button class="btn full" id="act" type="submit">Connect a wallet</button><div id="wallets" hidden></div><p class="msg" id="txMsg" role="status"></p></form></div>
<ol class="steps" id="steps"></ol>
<div class="mine"><h3>Your position</h3><dl><div><dt>Shares</dt><dd id="myShares">0</dd></div><div><dt>Worth at the last settlement</dt><dd id="myValue">0.00 USDC</dd></div></dl><ul id="myReqs" class="reqs"></ul></div>
<details id="setup"><summary>Read another vault</summary><form id="other" novalidate><div class="amount"><label class="sr" for="vaultIn">Vault address</label><input id="vaultIn" placeholder="0x..." spellcheck="false" autocomplete="off"><button class="plain" id="load">Load</button></div><p class="err" id="loadMsg" role="status"></p></form></details><button class="plain" id="back" hidden>Back to the demo</button></aside></div></div>
<div class="bar"><button class="btn" data-go="dep">Deposit</button><button class="btn alt" data-go="wd">Withdraw</button></div></main>''', "vault", sky=False, cls="p-vault")

shell("404", "Clear sky", "This page isn't here.", f'''<main id="main" class="page lost"><div class="crown"><div class="crownText"><h1>Clear sky</h1><p class="lead">There's nothing at this address.</p><p class="row"><a class="btn" href="{HOME}">Back to the start</a></p></div><img class="bank" src="{B}img/bank-lit.webp" alt="" width="2048" height="512"></div></main>''', "common", sky=False, cls="p-404")
print("pages written to", OUT)
