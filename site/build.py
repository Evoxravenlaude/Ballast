#!/usr/bin/env python3
"""Writes the site's HTML pages from one shell. Run: python3 site/build.py. No other build step."""
from pathlib import Path
OUT = Path(__file__).parent
MARK = '<svg viewBox="0 0 48 54" aria-hidden="true"><g class="peb"><path d="M24 26v14" stroke="#ff8468" stroke-width="3" stroke-linecap="round"/><path d="M15 45c0-5 5-7 9.500-7S34 41 34 46s-5 7-10 7-9-3-9-8z" fill="#5d6586"/></g><path d="M12 32C5 32 1 28 1 22.500S5.500 13 11 13C12 6 18 1 25 1c7 0 12 4 13.500 10C44 11 47 15.500 47 21c0 6.500-4 11-11 11z" fill="#cfe3ff"/><path d="M12 32C5 32 1 28 1 22.500c0-1 .2-2.200.5-3C3 25 8 27 14 27h22c6 0 10-3 10.800-8 .2.700.2 1.300.2 2 0 6.500-4 11-11 11z" fill="#8fb4f2"/><circle cx="18" cy="19" r="2.200" fill="#2b2c5e"/><circle cx="30" cy="19" r="2.200" fill="#2b2c5e"/><path d="M21.500 22.500q2.500 2.600 5 0" stroke="#2b2c5e" stroke-width="1.800" fill="none" stroke-linecap="round"/></svg>'
NAV = [("index.html", "Story"), ("how.html", "How it floats"), ("weather.html", "Weather"), ("log.html", "Flight log")]

GOO = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="goo" x="-20%" width="140%" y="-60%" height="220%"><feGaussianBlur stdDeviation="6"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 22 -9"/></filter><filter id="goo2" x="-10%" width="120%" y="-10%" height="120%"><feGaussianBlur stdDeviation="9"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 22 -9"/></filter></svg>'

def shell(file, title, desc, page, body):
    cur = lambda f: ' aria-current="page"' if f == file else ""
    links = "".join(f'<a href="{f}"{cur(f)} style="--i:{i+1}">{t}</a>' for i, (f, t) in enumerate(NAV))
    foot = "".join(f'<li><a href="{f}">{t}</a></li>' for f, t in NAV + [("vault.html", "Vault")])
    (OUT / file).write_text(f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="claude:search" content="{desc} An animated website for Ballast, told through a cloud called Nim and the stone that steadies it, with draggable clouds, weather scenes, a shop inside the cloud and a demo vault page.">
<meta name="description" content="{desc}">
<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}"><meta property="og:image" content="img/og.jpg">
<meta name="theme-color" content="#86c3f4">
<link rel="icon" href="img/mark.svg" type="image/svg+xml">
<link rel="preload" href="fonts/dynapuff-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="css/site.css">
<noscript><style>#curtain{{display:none}}</style></noscript>
</head>
<body>
<a class="skip" href="#main">Skip to the page</a>{GOO}
<canvas id="sky" aria-hidden="true"></canvas><canvas id="fx" aria-hidden="true"></canvas>
<header><a class="brand" href="index.html">{MARK}Ballast</a>
<button class="btn" id="menu" aria-expanded="false">Menu</button>
<nav aria-label="Pages"><div class="hl" aria-hidden="true"><i></i><i></i></div><div class="goo" aria-hidden="true"><i style="--i:0"></i><i style="--i:1"></i><i style="--i:2"></i><i style="--i:3"></i><i style="--i:4"></i><i style="--i:5"></i></div>{links}<a class="go" href="vault.html"{cur("vault.html")} style="--i:5">Vault</a></nav></header>
<main id="main" tabindex="-1" style="outline:0" data-page="{page}">
{body}
</main>
<footer><div class="in"><div class="legal"><p>Ballast is a test build on Elysium testnet. The contracts have had no professional audit. You can lose money in a vault like this, and nothing here promises a return. Not offered to US persons.</p>
<p>Independent. Not affiliated with Kinetiq, Hyperliquid or Uniswap Labs.</p></div>
<ul>{foot}</ul>
<button class="knob" id="calm"><span class="ic"><svg viewBox="0 0 30 30" aria-hidden="true"><path d="M4 11h13a4 4 0 1 0-4-4M4 16h19a3.500 3.500 0 1 1-3.500 3.500M4 21h9a3 3 0 1 1-3 3"/></svg><svg viewBox="0 0 30 30" aria-hidden="true"><path d="M4 11h22M4 16h22M4 21h22"/></svg></span><span class="lab">Calm the motion</span></button></div></footer>
<div id="curtain" class="on" aria-hidden="true"><canvas></canvas><div class="peek"><i></i><i></i><svg viewBox="0 0 44 20"><path d="M8 4q14 15 28 0" fill="none" stroke="#2b2c5e" stroke-width="5" stroke-linecap="round"/></svg></div></div>
<script type="module" src="js/main.js"></script>
</body>
</html>
''')

names = ["Morning", "The shop", "Inside", "The wind", "The stone", "The storm", "Company", "Night"]
rope = '<ol id="rope" aria-label="Chapters">' + "".join(f'<li><a href="#c{i+1}"><span>{n}</span></a></li>' for i, n in enumerate(names)) + "</ol>"
shell("index.html", "Ballast, the cloud that stays put", "A market-making vault on Elysium. It trades HYPE, and a matching short on Hyperliquid holds it steady.", "story", f'''{rope}
<section class="ch" id="c1" data-ch="morning"><div><h1>The cloud that stays put</h1>
<p class="lead">Ballast is a market-making vault on Elysium. You put in USDC. It buys and sells HYPE with whoever turns up, and a matching short on Hyperliquid holds it steady.</p>
<p class="row"><a class="btn hot" href="how.html">See how it floats</a><a class="btn" href="vault.html">Look inside the vault</a></p>
<p class="hint">That's Nim. Pick it up, throw it, or try it in <button class="wd" data-try="sun" aria-pressed="false">sun</button> <button class="wd" data-try="wind" aria-pressed="false">wind</button> <button class="wd" data-try="rain" aria-pressed="false">rain</button> <button class="wd" data-try="fog" aria-pressed="false">fog</button> <button class="wd" data-try="dark" aria-pressed="false">the dark</button></p></div></section>
<section class="ch r" id="c2" data-ch="shop"><div data-m><h2>Nim keeps a shop in the sky</h2>
<p class="lead">Traders drift by all day. Some sell HYPE, some buy it, and Nim keeps a small difference each time. The catch is that Nim has to hold whatever comes in.</p>
<p class="row"><button class="btn hot" id="toss">Hand Nim a coin</button><span class="count" id="aboard" aria-live="polite">Nothing aboard yet</span></p></div></section>
<section class="ch dive" data-ch="inside"><span class="mark" id="c3"></span><div class="pin"><div class="shop"><i class="eye l"></i><i class="eye r"></i>
<div class="in"><div><h2>Inside, it's a shop</h2><p class="lead">Nim buys HYPE a little below the going price and sells it a little above. The gap between the two is what the shop keeps.</p>
<p class="row"><button class="btn hot" id="sell">Sell Nim a coin</button><button class="btn" id="buy">Buy a coin</button></p><p class="shopmsg" id="shopMsg" aria-live="polite">Three coins on the shelf.</p></div>
<div><div class="tags"><div class="price">Buys at<b>$29.98</b></div><div class="price">Sells at<b>$30.07</b></div></div><div class="shelf" id="shelf" aria-hidden="true"></div>
<div class="till">Kept from the gap<b id="kept">$0.00</b></div><p class="note">Example prices. One bad move in HYPE can cost far more than the gap, and that comes next.</p></div></div></div></div></section>
<section class="ch" id="c4" data-ch="wind"><div data-m><h2>Then the wind gets up</h2>
<p class="lead">When the price of HYPE moves, everything aboard moves with it. Nim could run an honest shop all day and still end up halfway to nowhere.</p>
<p><button class="btn hot" id="blow">Blow</button></p></div></section>
<section class="ch r" id="c5" data-ch="stone"><div class="cloud"><h2>So Nim ties on a stone</h2>
<p class="lead">It hangs far below, in the deep water of Hyperliquid, and weighs as much as the HYPE aboard. When HYPE falls, the stone gains what the coins lose. Traders call it a short. Balloonists call it ballast.</p>
<p><button class="btn" id="tie">Cut the rope</button></p></div></section>
<section class="ch" id="c6" data-ch="storm"><div data-m><h2>Same wind, different cloud</h2>
<p class="lead">Nim rocks, grumbles and comes back. This is how far that gust would push each one:</p>
<div class="bars"><div>Without a stone<i id="b0"></i></div><div class="t">With the stone<i id="b1"></i></div></div>
<p class="row"><button class="btn hot" id="blow2">Blow harder</button></p>
<p class="hint">A stone isn't magic. A sudden squall can cost something before it catches up. <a href="weather.html">Read the weather</a>.</p></div></section>
<section class="ch r" id="c7" data-ch="company"><div class="cloud"><h2>Other clouds bring a drop</h2>
<p class="lead">Add USDC and you own a share of the cloud. When you want it back, your drops fall with everyone else's, at the same price for all.</p>
<p class="row"><button class="btn hot" id="drop">Add a drop</button><span class="count" id="drops" aria-live="polite"></span></p></div></section>
<section class="ch" id="c8" data-ch="night"><div data-m><h2>By nightfall, Nim is still here</h2>
<p class="lead">For now Ballast is still practising. It runs on test money, and there is no live vault to deposit in. You can see every part of how it works.</p>
<div class="doors">
<a class="door" href="how.html"><span class="frame"><svg viewBox="0 0 100 168" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="#8fd0f6" d="M0 0h100v168H0z"/><path fill="#5bb9c4" d="M0 96q25-7 50 0t50 0v72H0z"/><path fill="#2a7ba4" d="M0 128q25-6 50 0t50 0v40H0z"/><path stroke="#ff8468" stroke-width="3" d="M52 58v58"/><path fill="#fff" d="M26 60a12 12 0 0 1 4-23 18 18 0 0 1 34-3 13 13 0 0 1 10 26z"/><ellipse cx="52" cy="124" rx="15" ry="12" fill="#6c7494"/></svg><span class="leaf"><i></i></span></span>How it floats</a>
<a class="door" href="weather.html"><span class="frame"><svg viewBox="0 0 100 168" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="#333b74" d="M0 0h100v168H0z"/><path fill="#565e9c" d="M0 110h100v58H0z"/><path fill="#aab3e2" d="M20 66a13 13 0 0 1 5-25 20 20 0 0 1 37-4 15 15 0 0 1 14 29z"/><path fill="#ffcf5a" d="M50 70 38 98h11l-6 26 21-34H52l7-20z"/><path stroke="#c9d2ff" stroke-width="2" stroke-linecap="round" d="m24 80-5 16m13 2-5 16m48-34-5 16m9 6-5 16"/></svg><span class="leaf"><i></i></span></span>Weather</a>
<a class="door" href="log.html"><span class="frame"><svg viewBox="0 0 100 168" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="#ffd9c4" d="M0 0h100v168H0z"/><circle cx="58" cy="62" r="22" fill="#fff6dc"/><path fill="#fff" d="M-6 168v-40a15 15 0 0 1 24-14 20 20 0 0 1 34 4 18 18 0 0 1 30-4 16 16 0 0 1 26 14v40z"/><path fill="#fff" d="M22 84a7 7 0 0 1 3-14 11 11 0 0 1 21-2 8 8 0 0 1 5 16z"/></svg><span class="leaf"><i></i></span></span>Flight log</a></div></div></section>''')

shell("how.html", "How Ballast floats", "Move the price, change the stone, and see what the hedge does.", "how", '''<div class="page">
<section class="sim"><div class="top"><h1>How it floats</h1><p class="lead">Load Nim up, then move the price. The stone below is a short position the same size as the HYPE on board.</p><div class="air"></div></div>
<div class="cloud"><label class="sl">HYPE aboard<output id="qo"></output><input type="range" id="q" min="0" max="80" value="40"></label>
<label class="sl">HYPE's price moves<output id="wo"></output><input type="range" id="w" min="-40" max="40" value="-20"></label>
<label class="sl">Size of the stone<output id="ro"></output><input type="range" id="r" min="0" max="100" value="100" step="5"></label>
<dl class="sum"><dt>The coins</dt><dd id="ca"></dd><dt>The stone</dt><dd id="cb"></dd><dt class="net">Together</dt><dd class="net" id="cn"></dd></dl>
<p id="cs" aria-live="polite"></p><p class="note">An example with HYPE at $30. It leaves out fees, funding and the moments when the stone lags behind.</p></div></section>
<section id="trade"><h2>One trade, start to finish</h2>
<div class="steps" role="tablist"><button class="btn" role="tab">1. Quote</button><button class="btn" role="tab">2. Trade</button><button class="btn" role="tab">3. Hedge</button><button class="btn" role="tab">4. Settle</button></div>
<div class="steptext" id="st" role="tabpanel" aria-live="polite"></div></section>
<section id="inout" style="padding-top:34svh"><div class="split">
<div class="cloud"><h3>Putting drops in</h3><p>You ask to deposit USDC. It waits, untouched, until the next settlement, then becomes shares at that moment's price. You can take a waiting request back after a day.</p></div>
<div class="cloud"><h3>Taking them out</h3><p>You hand in shares and get USDC at the next settlement. If most of the money is down on Hyperliquid, you wait in line while some is brought up.</p></div></div>
<p style="margin-top:60px"><a class="btn hot" href="weather.html">What can go wrong</a></p></section></div>''')

wx = ["a squall", "kites", "fog", "a long crossing", "a frayed rope", "a new hull", "the harbour master"]
btn = [f'<span class="wd1"><button aria-pressed="false">{w}</button>{"." if i == 6 else "," if i < 5 else ""}</span>' for i, w in enumerate(wx)]
shell("weather.html", "Ballast weather report", "What can go wrong with the vault, told as weather.", "weather", f'''<div class="page"><p class="lead">Seven ways a vault like this can lose money or keep you waiting. Pick one.</p>
<h1 class="say">Nim may meet {" ".join(btn[:-1])} or {btn[-1]}</h1><div id="wx" aria-live="polite"></div></div>''')

shell("log.html", "Ballast flight log", "What is built, what has been checked and what comes next.", "log", '''<div class="page"><h1>Flight log</h1><p class="lead" style="margin-bottom:34px">Where Nim has been, and where it goes next.</p>
<div class="pass tilt" id="pass"><div class="face"><div class="main"><h2>Boarding pass</h2><dl><div><dt>Passenger</dt><dd>Nim</dd></div><div><dt>Carrying</dt><dd>Test money only</dd></div><div><dt>From</dt><dd>Practice chain</dd></div><div><dt>To</dt><dd>Elysium testnet</dd></div></dl></div><div class="stub">''' + MARK.replace(' class="peb"', "") + '''<b>Leaves when it's ready</b></div></div></div>
<ol class="log"><li><h3>Built</h3><p>Four contracts: the vault that holds the money, the book that sets the rules on price, the hedger that sizes the stone, and a hook so Uniswap v4 routers can reach the vault. A keeper program posts prices, hedges and settles.</p></li>
<li><h3>Tested</h3><p>103 contract tests pass, and the whole thing has run from deposit to hedge on a private practice chain with made-up prices. It has not flown on the public testnet yet.</p></li>
<li><h3>Attacked, then patched</h3><p>A separate AI agent tried to break the contracts twice. It found ways to take other people's money by bending the share price. Those are closed, and each attack is now a test that must fail. The last round of patches has not been attacked again.</p></li>
<li class="next"><h3>Next, the public testnet</h3><p>Deploy on Elysium's testnet, where Kinetiq switched on Hyperliquid access in alpha on 24 December 2026. Start with HYPE and USDC only.</p></li>
<li class="next"><h3>Then a professional audit</h3><p>Before anyone's real money goes near it.</p></li>
<li class="next"><h3>Mainnet, when the wind allows</h3><p>That depends on Kinetiq opening the same access on Elysium mainnet. There is no date. Limits start low.</p></li></ol>
<p style="margin-top:70px"><a class="btn" href="vault.html">Look inside the vault</a></p></div>''')

shell("404.html", "Lost in the fog", "This page isn't here.", "lost", '''<section class="ch"><div><h1>Lost in the fog</h1><p class="lead">There's no page at this address. The story starts back at the beginning.</p><p><a class="btn hot" href="index.html">Go to the start</a></p></div></section>''')

shell("vault.html", "Ballast vault", "What the vault holds, its prices and hedges, and your position.", "vault", '''<div class="page"><div class="vhead"><div><h1>The vault</h1><p class="lead" style="margin:10px 0 0"><span id="net">testnet</span> <span id="who"></span></p></div>
<div id="setup"><button class="btn" id="other" aria-expanded="false" aria-controls="otherPop">Read another vault</button><div class="cloud" id="otherPop"><label for="vaultIn"><b>Vault address</b></label><div class="field"><span class="wrap"><input id="vaultIn" placeholder="0x..." spellcheck="false" autocomplete="off"><button class="x" type="button" aria-label="Clear the address">×</button></span><button class="btn hot" id="load">Load</button></div><p class="msg" id="loadMsg" role="status">Without an address this page shows demo data.</p></div></div></div>
<div class="vault">
<div class="banner hidden" id="demo">Demo data. Nothing on this page is live.</div><div class="banner hidden" id="unpinned"></div><div class="banner hidden" id="err" role="alert"></div>
<section class="pills" id="status"></section>
<section class="grid"><div class="cloud tilt"><h2>Everything it holds</h2><div class="big" id="nav">-</div><div class="sub" id="navSub"></div></div>
<div class="cloud tilt"><h2>Price of one share</h2><div class="big" id="pps">-</div><div class="sub" id="ppsSub"></div></div>
<div class="cloud tilt"><h2>How full it is</h2><div class="big" id="cap">-</div><div class="sub" id="capSub"></div></div>
<div class="cloud tilt"><h2>In the queue</h2><div class="big" id="queue">-</div><div class="sub" id="queueSub"></div></div></section>
<section class="cloud" id="mine"><h2>Your position</h2>
<div class="formgrid"><div><div class="sub">Shares</div><div class="big" id="myShares">-</div></div><div><div class="sub">Worth, at the last settlement</div><div class="big" id="myValue">-</div></div><div><div class="sub">Waiting</div><div class="big" id="myPending">-</div></div></div>
<div class="formgrid"><div><label for="depAmt">Deposit USDC</label><div class="field"><span class="wrap"><input id="depAmt" inputmode="decimal" placeholder="Amount" autocomplete="off"><button class="x" type="button" aria-label="Clear the amount">×</button></span><button class="btn hot" id="depBtn">Deposit</button></div></div>
<div><label for="wdAmt">Withdraw shares</label><div class="field"><span class="wrap"><input id="wdAmt" inputmode="decimal" placeholder="Shares" autocomplete="off"><button class="x" type="button" aria-label="Clear the shares">×</button></span><button class="btn" id="wdBtn">Withdraw</button></div></div></div>
<p class="row"><button class="btn" id="connect">Connect wallet</button></p>
<div class="scroll"><table><thead><tr><th>Your open requests</th><th>Amount</th><th></th></tr></thead><tbody id="myReqs"></tbody></table></div><div class="msg" id="txMsg" role="status"></div></section>
<section class="cloud"><h2>Where the money is</h2><div class="scroll"><table><thead><tr><th>Place</th><th>Value (USDC)</th><th>Share</th></tr></thead><tbody id="breakdown"></tbody></table></div></section>
<section class="cloud"><h2>Prices on offer</h2><div class="scroll"><table><thead><tr><th>Market</th><th>Hyperliquid</th><th>Buys at</th><th>Sells at</th><th>Will buy</th><th>Will sell</th><th>Age</th></tr></thead><tbody id="quotes"></tbody></table></div></section>
<section class="cloud"><h2>The stones on Hyperliquid</h2><div class="scroll"><table><thead><tr><th>Perp</th><th>Should be</th><th>Is</th><th>Gap</th><th>Hedged</th></tr></thead><tbody id="hedges"></tbody></table></div></section>
</div></div>''')
print("pages written")
