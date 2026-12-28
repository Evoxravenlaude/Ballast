#!/usr/bin/env python3
"""Writes the website's HTML pages into site/. Run: python3 scripts/build-site.py
Links have no .html ending (Vercel serves clean addresses). For a plain file host: build-site.py --ext .html [folder]"""
import argparse, json, re
from pathlib import Path
a = argparse.ArgumentParser(); a.add_argument("out", nargs="?", default=str(Path(__file__).parent.parent / "site")); a.add_argument("--ext", default=""); a.add_argument("--origin", default="", help="site address for share pictures, e.g. https://example.com"); A = a.parse_args()
HERE = Path(__file__).parent; ROOT = HERE.parent; OUT = Path(A.out); E = A.ext; B = "" if E else "/"  # B: where css, js, img and fonts live
HOME = "index.html" if E else "/"
L = lambda f: HOME if f == "index" else f"{B}{f}{E}"
PINNED = re.search(r'PINNED_VAULT = "(0x[0-9a-fA-F]{40})"', (ROOT / "site/js/config.js").read_text())
STATUS, CLOUD = ("It runs on a test network, with pretend money.", "This cloud runs on Elysium's test network, with pretend money.") if PINNED else ("It isn't open for real money yet.", "There is no real cloud yet. For now Ballast runs as a practice, with pretend money and the real HYPE price.")
TESTS = 126  # contract tests that pass (forge test)
WORDS = json.loads((HERE / "words.json").read_text()); INK = json.loads((ROOT / "site/img/ink.json").read_text())
SITE = [("index", "Story"), ("how", "How it works"), ("risks", "Risks"), ("words", "Plain words"), ("progress", "Progress")]
APP = [("app", "My sky", "home"), ("money", "Money", "in"), ("swap", "Swap", "swap"), ("cloud", "The cloud", "cloud"), ("diary", "Diary", "book"), ("weather", "Try a storm", "storm")]
SAY = {"index": "Follow one drop through one day", "how": "What's inside the cloud", "risks": "Seven things that can go wrong", "words": "Every odd word, explained", "progress": "What's done and what's next", "app": "What you have and where it is", "money": "Put money in, or take it out", "swap": "Trade HYPE and digital dollars", "cloud": "How the shared pot is doing", "diary": "Everything that happened", "weather": "See what a bad day does"}
w = lambda k, t=None: f'<button type="button" class="w" data-w="{k}" aria-expanded="false">{t or WORDS[k][0]}</button>'  # a word that explains itself when touched
ink = lambda k, c="": f'<svg class="ink {c}" viewBox="0 0 100 100" aria-hidden="true"><use href="#i-{k}"/></svg>'
rng = lambda i, lo, hi, v, st=1, more="": f'<input type="range" id="{i}" min="{lo}" max="{hi}" value="{v}" step="{st}" {more}>'
LOOKS = [("auto", "Follow the day", "Morning to sunset"), ("day", "Daylight", "Bright and clear"), ("sunset", "Sunset", "Warm and low"), ("night", "Night", "Dark, with stars"), ("paper", "Paper", "Ink on white")]

def shell(file, title, desc, body, js, sky=True, cls="", mods=("common",), app=False):
    here = lambda f: ' aria-current="page"' if f == file else ""; da = " data-app"
    top = "".join(f'<a href="{L(f)}"{here(f)}{da}>{t}</a>' for f, t, _ in APP) if app else "".join(f'<a href="{L(f)}"{here(f)}>{t}</a>' for f, t in SITE)
    li = lambda f, t, d="": f'<li><a href="{L(f)}"{here(f)}{d}><b>{t}</b><span>{SAY[f]}</span></a></li>'
    big = f'<div><h2>Read</h2><ul>{"".join(li(f, t) for f, t in SITE)}</ul></div><div><h2>Use</h2><ul>{"".join(li(f, t, da) for f, t, _ in APP)}</ul></div>'
    foot = "".join(f'<li><a href="{L(f)}">{t}</a></li>' for f, t in SITE) + "".join(f'<li><a href="{L(f)}"{da}>{t}</a></li>' for f, t, _ in APP)
    canon = f'<link rel="canonical" href="{A.origin}/{"" if file == "index" else file}">\n<meta property="og:url" content="{A.origin}/{"" if file == "index" else file}">\n' if A.origin else ""
    looks = "".join(f'<label class="look"><input type="radio" name="theme" value="{k}"><i class="{k}" aria-hidden="true"></i><span><b>{n}</b><small>{s}</small></span></label>' for k, n, s in LOOKS)
    end = f'<button class="chip" id="modeBtn" aria-haspopup="dialog"><span class="sr">You are using: </span><span id="modeName">Practice</span></button>' if app else f'{"<span id=alt aria-hidden=true></span>" if sky and file == "index" else ""}<a class="go" href="{L("app")}"{da} data-s="App">Open the app</a>'
    dock = f'<nav class="dock" aria-label="App">{"".join(f"""<a href="{L(f)}"{here(f)}{da}>{ink(i)}<span>{t.replace("The cloud", "Cloud")}</span></a>""" for f, t, i in APP[:5])}</nav>' if app else ""
    dialogs = f'''<dialog id="mode" class="sheet" aria-label="Practice or real"><h2>Practice or real</h2><p id="modeP">You are using a practice cloud. The money is pretend. The HYPE price is real whenever it can be read from {w("hyperliquid")}. It is saved in this browser only, and it sleeps while the app is closed.</p><p id="modeQ">A real cloud will use the same pages with your own {w("wallet", "wallet")}. {CLOUD}</p>
<p class="row"><button class="btn alt" id="restart">Start the practice again</button><button class="btn alt" id="leave">Back to practice</button></p><details><summary>For builders: read a deployed vault</summary><form id="other" novalidate><label for="vaultIn">Vault address</label><div class="amount small"><input id="vaultIn" placeholder="0x..." spellcheck="false" autocomplete="off"><button class="plain">Read it</button></div><p class="err" id="loadMsg" role="status"></p></form></details><form method="dialog"><button class="plain">Close</button></form></dialog>
<dialog id="wallets" class="sheet" aria-label="Choose a wallet"><h2>Choose a wallet</h2><div></div><form method="dialog"><button class="plain">Close</button></form></dialog><p id="say" role="status"></p>''' if app else ""
    page = re.sub(r'(<button type="button" class="w"[^>]*>[^<]*</button>)([.,:;!?]+)', r'<span class="nb">\1\2</span>', f"{body}{dock}"); dialogs = re.sub(r'(<button type="button" class="w"[^>]*>[^<]*</button>)([.,:;!?]+)', r'<span class="nb">\1\2</span>', dialogs); used = sorted(set(re.findall(r'#i-([a-z]+)', page)) | ({"swift", "scale", "in", "umbrella", "drop", "home", "storm", "swap", "cloud"} if file == "diary" else set()))
    sprite = f'<svg width="0" height="0" class="sprite" aria-hidden="true">{"".join(f"""<symbol id="i-{k}" viewBox="0 0 100 100">{INK[k]}</symbol>""" for k in used)}</svg>' if used else ""
    (OUT / f"{file}.html").write_text(f'''<!doctype html>
<html lang="en" data-theme="auto">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{title}</title>
<meta name="claude:search" content="{desc} Part of Ballast: a shared pot of money that trades the crypto coin HYPE, told as one day in the sky from morning to sunset, with a working practice app, five colour themes and small ink drawings.">
<meta name="description" content="{desc}">
{canon}<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}"><meta property="og:type" content="website"><meta property="og:image" content="{A.origin or ""}{B}img/share.jpg"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#4aa6ee">
<script src="{B}js/theme.js"></script>
<link rel="icon" href="{B}img/mark.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="{B}img/icon-180.png"><link rel="manifest" href="{B}app.webmanifest">
<link rel="preload" href="{B}fonts/caprasimo-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="{B}fonts/figtree-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
{"".join(f'<link rel="modulepreload" href="{B}js/{m}.js">' for m in mods)}
<link rel="stylesheet" href="{B}css/site.css">{f'<link rel="stylesheet" href="{B}css/app.css">' if app else ""}
{f'<noscript><link rel="stylesheet" href="{B}css/still.css"></noscript>' if sky else ""}
</head>
<body class="{cls}{" in-app" if app else ""}">
<a class="skip" href="#main">Skip to the page</a>{sprite}
{'<canvas id="sky" aria-hidden="true"></canvas><canvas id="air" aria-hidden="true"></canvas>' if sky else ""}
<header id="top"><button id="menuBtn" class="plain" aria-haspopup="dialog">Menu</button><nav aria-label="{"App" if app else "Pages"}">{top}</nav>
<a class="word" href="{HOME}">Ballast</a>
<div class="end">{end}<button id="sunBtn" aria-expanded="false" aria-controls="themes" aria-label="Look and motion"><img class="sunI" src="{B}img/sun.webp" alt="" width="44" height="44"><img class="moonI" src="{B}img/moon.webp" alt="" width="44" height="44"></button></div>
<div id="themes" role="group" aria-label="Look and motion" hidden>{looks}<button class="plain calmer" aria-pressed="false">Calm the motion</button></div></header>
<dialog id="menu" aria-label="Menu"><button class="plain" id="menuX">Close</button><div class="cols">{big}</div><button class="plain calmer" aria-pressed="false">Calm the motion</button></dialog>
<div id="tip" role="status" hidden><b></b><p></p></div>
{page}
{dialogs}
<footer id="home" data-act="home"><div class="horizon" aria-hidden="true"><div class="low"><img class="sunI" src="{B}img/sun.webp" alt="" loading="lazy" width="300" height="300"><img class="moonI" src="{B}img/moon.webp" alt="" loading="lazy" width="300" height="300"></div><img src="{B}img/word-lit.webp" alt="" loading="lazy" width="1200" height="409"><img src="{B}img/word-lit.webp" alt="" loading="lazy" width="1200" height="409"></div>
<div class="under"><div class="legal"><p>Ballast is a test build. No outside security firm has checked it. You can lose money in something like this, and nothing here promises that you will earn any. It isn't offered to people in the United States.</p>
<p>Independent. Not connected with Kinetiq, Hyperliquid or Uniswap Labs.</p></div><ul>{foot}</ul>
<p class="tiny">Where the facts come from: <a href="https://www.usgs.gov/water-science-school/science/how-much-does-a-cloud-weigh">a cloud's weight, USGS</a>, <a href="https://cloudatlas.wmo.int">cloud types, WMO</a>.</p></div></footer>
<script type="module" src="{B}js/{js}.js"></script>
</body>
</html>
''')

# ---------------------------------------------------------------- the story: one day, morning to sunset
shell("index", "Ballast: a cloud weighs 500 tonnes and floats anyway", f"One shared pot of money that trades the crypto coin HYPE, told as one day in the sky. {STATUS}", f'''<div id="you" aria-hidden="true"><svg viewBox="0 0 30 40"><defs><radialGradient id="dg" cx=".36" cy=".62" r=".7"><stop offset="0" stop-color="#d8f1ff"/><stop offset=".5" stop-color="#4fb0f2"/><stop offset="1" stop-color="#1767ad"/></radialGradient></defs><path d="M15 1c4 9 12 15 12 25a12 12 0 0 1-24 0C3 16 11 10 15 1z" fill="url(#dg)"/><ellipse cx="10.500" cy="25" rx="2.600" ry="4.600" fill="#fff" opacity=".85" transform="rotate(14 10 25)"/></svg><span>you</span></div>
<main id="main">
<section class="act first" data-act="top"><div class="hold"><img class="still" src="{B}img/hero-lit.webp" alt="" width="1000" height="625" fetchpriority="high"><div class="txt wide"><h1>A cloud weighs 500 tonnes. It floats anyway.</h1>
<p class="lead">Ballast is one big pot of money that people share. It buys and sells a crypto coin called {w("hype")} all day, and carries a counterweight so it doesn't sink when the price falls. You can still lose money. {STATUS}</p>
<p class="row"><a class="btn" href="{L("app")}" data-app>Try it with pretend money</a><a class="more" href="#sea">Follow one drop</a></p><p class="tiny"><button class="plain" id="nudge">Give the cloud a push</button> <span id="nudged" role="status"></span></p></div></div></section>
<section class="act" data-act="sea" id="sea"><div class="hold"><div class="txt"><h2>Morning. You are one drop</h2><p class="lead">Say you have 100 {w("usdc", "digital dollars")}. That's your drop. On its own it just sits in the sea. Then the sun comes up and lifts it.</p><p class="row"><a class="btn" href="#gather">Let it rise</a></p></div></div></section>
<section class="act" data-act="gather" id="gather"><div class="hold"><div class="txt"><h2>Drops join up</h2><p class="lead">Everyone's money makes one cloud. You own the slice you put in, no more and no less.</p>
<div class="tool"><label for="mine">You put in<output id="mineO" aria-live="off">$100</output></label>{rng("mine", 10, 1000, 100, 10)}<label for="rest">Everyone else<output id="restO" aria-live="off">$900</output></label>{rng("rest", 0, 5000, 900, 50)}<p class="say">You own <b id="own">10.0%</b> of the cloud.</p></div></div></div></section>
<section class="act right" data-act="trade" id="trade"><div class="hold"><div class="txt"><h2>The cloud goes to work</h2><p class="lead">Traders fly in, some with HYPE to sell and some with dollars to spend. The cloud buys for a little less than the going price and sells for a little more. That small {w("gap", "gap")} is what it earns.</p>
<div class="tool"><dl class="ladder"><div id="ask"><dt>It sells at</dt><dd>$30.05</dd></div><div class="mid"><dt>Going price</dt><dd>$30.025</dd></div><div id="bid"><dt>It buys at</dt><dd>$30.00</dd></div></dl>
<p class="row"><button class="btn" id="sell">Sell it 1 HYPE</button><button class="btn alt" id="buy">Buy 1 HYPE</button></p><p class="say" aria-live="polite"><span id="deal">40 HYPE on board.</span> Gap earned, before costs: <b id="kept">$0.00</b></p><p class="tiny">Example prices. One bad move can cost more than many gaps earn.</p></div></div></div></section>
<section class="act long" data-act="weight" id="weight"><div class="hold"><div class="txt"><h2>Late afternoon. Every coin has weight</h2><p class="lead">When HYPE's price falls, the coins in the cloud are worth less, and the cloud sinks. So it also holds a {w("counterweight", "counterweight")}: a bet, just as big, that earns when HYPE falls.</p>
<div class="tool"><label for="px">HYPE's price moves<output id="pxO" aria-live="off">−20%</output></label>{rng("px", -30, 30, -20)}<label class="flip"><input type="checkbox" role="switch" id="airOn"><i></i>Counterweight on</label>
<dl class="sums"><div><dt>Coins</dt><dd id="sCoins">−$240</dd></div><div><dt>Counterweight</dt><dd id="sShort">None</dd></div><div class="net"><dt>Together</dt><dd id="sNet">−$240</dd></div></dl><p class="tiny">An example with HYPE at $30. Real life adds fees and seconds of delay. If HYPE jumps up too fast, the counterweight itself can be {w("closed", "closed out")}.</p></div></div></div></section>
<section class="act mid" data-act="storm" id="storm"><div class="hold"><div class="txt"><h2>Some days a storm wins</h2><p class="lead">The price can jump before the counterweight catches up. On those days the cloud loses money, and so do you.</p><p class="row"><a class="btn light" href="{L("weather")}" data-app>Try a storm yourself</a><a class="more" href="{L("risks")}">Read every risk</a></p></div></div></section>
<section class="act right" data-act="rain" id="rain"><div class="hold"><div class="txt"><h2>When you leave, it rains</h2><p class="lead">Ask for your money and it comes back to you as digital dollars, at {w("sunset", "sunset")}, at the same price as everyone else. On a busy day you may wait longer, and you can get back less than you put in.</p><p class="row"><button class="btn" id="pour">Make it rain</button><a class="more" href="{L("app")}" data-app>Open the app</a></p><p class="tiny">{CLOUD}</p><p class="say small" id="poured" role="status"></p></div></div></section>
</main>''', "story", mods=("common", "sky", "air"))

SIZE = {k: round(640 * h / x) for k, (x, h) in {"cu1": (560, 350), "cb": (640, 512), "cu3": (480, 360)}.items()}
CROWN = lambda inner, extra="": f'<div class="crown"><div class="g1"></div><div class="g2"></div><div class="stars"></div><div class="orb"><img class="sunI" src="{B}img/sun.webp" alt="" width="300" height="300"><img class="moonI" src="{B}img/moon.webp" alt="" width="300" height="300"></div>{extra}<div class="crownText">{inner}</div><img class="bank" src="{B}img/bank-lit.webp" alt="" width="2048" height="512"></div>'
def page(file, title, desc, h1, lead, body, js, img, cls="", mods=("common",)):
    shell(file, title, desc, f'''<main id="main" class="page">{CROWN(f"<h1>{h1}</h1>{lead}", f'<img class="species" src="{B}img/{img}-lit.webp" alt="" width="640" height="{SIZE[img]}" fetchpriority="high">')}
<div class="ground">{body}</div></main>''', js, sky=False, cls=cls, mods=mods)

parts = [("vault", "The pot", "cloud", "It holds everyone's money and remembers who owns which slice. Money can only leave it four ways: to someone swapping, to someone taking their money out, to the team's small part of the fees, or to the pot's own account on Hyperliquid.", "BallastVault"),
 ("book", "The price rules", "book", "Before any price goes up, these rules check it against Hyperliquid. A price that is too generous is refused. Each price lasts about two seconds, so an old one can't do harm for long.", "BallastBook"),
 ("hook", "The side door", "swap", "It lets other trading apps swap with the cloud too, at the cloud's own price.", "BallastHook"),
 ("hedger", "The counterweight", "scale", "It compares the HYPE in the pot with the bet on Hyperliquid, and works out what is needed to make them match again. Anyone can set it off.", "BallastHedger"),
 ("keeper", "The night watch", "moon", "A program that runs day and night outside the contracts. It puts up prices, sets off the counterweight and rings the sunset bell. It can't take money out, but if it put up bad prices the cloud could still lose some.", "keeper")]
page("how", "How Ballast works", "The parts of the cloud, one swap second by second, and the limits built into the rules.", "What's inside the cloud", '<p class="lead">Five parts. Touch one to see what it does.</p>', f'''
<section class="anatomy" aria-label="Parts of the cloud"><div class="plate"><img src="{B}img/hero-lit.webp" alt="A large cloud with its five parts marked" width="1000" height="625">{"".join(f'<button class="dot" data-part="{k}" aria-label="{n}"><span>{n}</span></button>' for k, n, *_ in parts)}</div>
<div class="partlist">{"".join(f'<details name="part" id="p-{k}"{" open" if k == "vault" else ""}><summary>{ink(i)}{n}</summary><p>{t}</p><p class="tiny">In the code: {c}</p></details>' for k, n, i, t, c in parts)}</div></section>
<section class="second"><div class="head"><h2>One swap, second by second</h2><p>Someone sells the cloud 10 HYPE. Drag through the next eight seconds.</p></div>
<div class="chart" id="chart"><svg id="plot" role="img" aria-label="HYPE in the pot goes from 40 to 50 after one second. The counterweight goes from 40 to 50 about two seconds later. In between, ten coins have no counterweight yet."></svg></div>
<div class="scrub"><label class="sr" for="time">Seconds</label>{rng("time", 0, 8, 0, 0.05)}<button class="btn alt" id="play">Play</button><output id="timeO" aria-live="off">0.0 s</output></div><p class="story" id="beat" aria-live="polite"></p><p class="tiny">Example timings. A real gap can last longer.</p></section>
<section class="twocol"><div>{ink("in", "big")}<h2>Putting money in</h2><p>You ask, and your money waits, untouched. At the next {w("sunset", "sunset")} the cloud is weighed and your money becomes a slice of it, at that moment's price.</p><p>Changed your mind? You can take a waiting request back after one full day. The wait stops people from watching the price and backing out only when it suits them.</p></div>
<div>{ink("umbrella", "big")}<h2>Taking money out</h2><p>You ask, and at the next sunset you are paid in digital dollars. Everyone at that sunset gets the same price, in the order they asked.</p><p>If most of the money is on Hyperliquid, you wait while some comes home. With a real cloud, that trip would take about a day.</p></div></section>
<section class="limits"><h2>Limits nobody can skip</h2><p>These are checked by the {w("contract", "smart contracts")} every time.</p><dl>
<div><dt>Smallest gap on HYPE's price</dt><dd>0.06%</dd><dd class="note">When it goes up, every price must be at least this much better for the cloud than Hyperliquid's.</dd></div>
<div><dt>How long a price lasts</dt><dd>2 s</dd><dd class="note">After that nobody can use it.</dd></div>
<div><dt>Biggest jump in the share price</dt><dd>3%</dd><dd class="note">If it moves more than this, nobody is let in or paid out until a person has checked why.</dd></div>
<div><dt>Wait before the team can change a setting</dt><dd>2 days</dd><dd class="note">In public, so you can see it coming. The {w("guardian", "guardian")} can act at once, which includes stopping payouts.</dd></div>
<div><dt>Most the team can take from the fees</dt><dd>50%</dd><dd class="note">Today it takes 20% of a 0.02% fee. The rest stays in the cloud.</dd></div></dl><p class="tiny">The 50% can never go up. The owner can change the others after the two-day wait.</p></section>
<section class="last">{ink("swift", "big")}<h2>Easier to try than to read</h2><p class="row"><a class="btn" href="{L("app")}" data-app>Open the practice app</a></p></section>''', "how", "cu1", "p-how")

atlas = [("cb", "Cumulonimbus", "the storm cloud", "The price can move faster than the counterweight", "Someone swaps, the price jumps, and the counterweight is still on its way. The cloud pays for that moment.", "Each swap has a size limit, and so does each hour. Prices run out after about two seconds.", "A wild hour still costs money. On quiet days, running costs can be more than the gap earns."),
 ("fractus", "Fractus", "torn scraps of cloud", "Some coins have no counterweight at all", "Most new coins on Elysium can't be bet against on Hyperliquid. If the cloud trades them, it simply holds them and hopes.", "There is a limit on how much it may spend on each, and a coin is never counted at more than it cost.", "Any of them can become worthless."),
 ("fog", "Fog", "cloud that touches the ground", "The cloud sees prices slightly late", "Prices arrive a fraction of a second old, passed along by the one computer that puts Elysium's traffic in order. Nothing proves that what it passes along is right.", "If the view gets too old, the cloud stops swapping, balancing and paying out.", "A wrong price that looks fresh could still cost money."),
 ("virga", "Virga", "rain that dries up before it lands", "You may have to wait for your money", "Bringing money home from Hyperliquid takes about a day, and a person has to start it. Nobody is paid while it is on the way, or while payouts are stopped.", "People are paid in the order they asked, and everyone at the same sunset gets the same price.", "Nobody can promise you a day or an hour."),
 ("cavum", "Fallstreak hole", "a hole punched in a cloud", "The counterweight itself can be lost", "It is a bet with borrowed money behind it. If HYPE jumps up hard, Hyperliquid can end the bet by force. Sending more money to save it takes about a day.", "The plan is to borrow little, with an alarm that rings at the halfway point.", "A fast enough jump beats any alarm."),
 ("contrail", "Contrail", "a cloud made by people", "People hold some of the keys", "A small group can change limits, add coins and choose who puts up prices. A guardian can stop swaps and payouts at once. A bad choice could cost you money.", "Changes to the settings wait two days, in public.", "You are still trusting them."),
 ("asperitas", "Asperitas", "only added to the official atlas in 2017", "The code is young", "No outside security firm has checked it. AI agents attacked it in several rounds, and the serious holes they found were closed.", "Each attack is now replayed as a test, to check it no longer works.", "The link to Hyperliquid that it needs is itself still being tested.")]
page("risks", "Ballast risks: seven clouds to know", "Seven things that can go wrong with a shared pot like this, each shown as a real kind of cloud.", "Seven things that can go wrong", '<p class="lead">Each one is paired with a real kind of cloud. Read these before you think about earning anything.</p>', f'''
<nav class="contact" aria-label="Risks">{"".join(f'<a href="#{k}"><img src="{B}img/{k}-sm.webp" alt="" loading="lazy" width="320" height="{256 if k == "cb" else 230}"><span>{n}</span></a>' for k, n, *_ in atlas)}</nav>
<div class="atlas"><div class="stage" aria-hidden="true"><canvas id="sky"></canvas></div><div class="entries">{"".join(f'<article id="{k}" data-k="{k}"><div class="pic" aria-hidden="true"><img src="{B}img/{k}-lit.webp" alt="" loading="lazy" width="640" height="{512 if k == "cb" else 461}"></div><h2>{h}</h2><p class="kind">{n}, {c}</p><p>{t}</p><dl><div><dt>What holds it back</dt><dd>{l}</dd></div><div><dt>What is left</dt><dd>{r}</dd></div></dl></article>' for k, n, c, h, t, l, r in atlas)}</div></div>
<section class="last">{ink("umbrella", "big")}<h2>See one happen, safely</h2><p class="row"><a class="btn" href="{L("weather")}" data-app>Try a storm</a></p></section>''', "risks", "cb", "p-risks", ("common", "sky"))

faq = [("Is this real money?", "No. " + CLOUD + " Your practice money can't be bought, sold or taken out."),
 ("Can I lose money in a real one?", "Yes, some or all of it. Fast price moves, mistakes in the code, trouble at Hyperliquid or a bad choice by the team could each do it. The risks page goes through seven ways."),
 ("How does it earn anything?", "It buys HYPE for a little less than the going price and sells it for a little more, many times. From that it pays fees and the cost of the counterweight. Some days nothing is left, and some days it loses."),
 ("Do I need to know about crypto?", "Not to practise. For a real cloud you would need a wallet, some digital dollars and a little HYPE to pay for sending."),
 ("Why the clouds?", "An ordinary cloud weighs about 500 tonnes and still floats, because the air pushes back. Ballast tries to do the same with money: it carries a weight, and something equal pushes back."),
 ("Who is behind it?", "An independent builder. It is not connected with Kinetiq, Hyperliquid or Uniswap Labs.")]
page("words", "Ballast in plain words", "Every odd word on this site explained in one or two sentences, and the questions people ask first.", "Plain words", '<p class="lead">Nobody is born knowing this. Look up any word, or start with the questions.</p>', f'''
<section class="faq"><h2>Questions people ask first</h2>{"".join(f"<details><summary>{q}</summary><p>{t}</p></details>" for q, t in faq)}</section>
<section class="dict"><h2>The dictionary</h2><label for="find">Find a word</label><div class="amount small"><input id="find" type="search" autocomplete="off" placeholder="Try: counterweight"></div><p class="sr" id="found" role="status"></p>
<dl id="dict">{"".join(f'<div id="{k}" data-t="{(n + " " + t).lower()}">{ink(i)}<dt>{n}</dt><dd>{t}</dd></div>' for k, (n, t, i) in sorted(WORDS.items(), key=lambda x: x[1][0].lower().replace("the ", "")))}</dl><p id="none" hidden>No word like that here.</p></section>''', "p-words", "cu1", "p-words")

days = [("Built", "Clear", "sun", "The pot, its rules, the counterweight and the program that keeps watch."),
 ("Tested", "Clear", "sun", f"{TESTS} tests pass. The whole system has run from start to finish on a private copy of the network, with made-up prices."),
 ("Attacked", "Mostly clear", "part", "AI agents tried to break it in several rounds. They found ways to take other people's money. Those are closed, and each attack is now replayed as a test, to check it no longer works."),
 ("Test network", "Next", "cloud", "Kinetiq switched on the link to Hyperliquid for testing on 24 December 2026. Ballast goes there next, with pretend money."),
 ("Outside check", "After that", "fog", "An outside security firm should read all of it before anyone's real money goes near it."),
 ("Real money", "No date", "far", "It depends on Kinetiq opening the same link on the real network. The limits would start low.")]
page("progress", "Ballast progress: the forecast", "What is built, what has been checked and what comes next.", "The forecast", '<p class="lead">Three stages behind us, three ahead. No promises about the weather.</p>', f'''
<section class="week" id="week">{"".join(f"""<svg class="line{c}" aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 600 100"><path d="M0 74 C60 74 60 30 120 34 S200 66 260 58 S330 20 380 28 S470 70 520 60 S570 40 600 44"/></svg>""" for c in ("", " done"))}
<ol>{"".join(f'<li class="{x}{" now" if i == 2 else ""}"><div class="icon" aria-hidden="true"><img class="day" src="{B}img/sun.webp" alt="" width="300" height="300">{"" if x == "sun" else f"""<img src="{B}img/{"fog" if x == "fog" else "cu3" if x != "far" else "cu1"}-lit.webp" alt="" width="480" height="360">"""}</div><h2>{t}</h2><p class="kind">{s}</p><p>{d}</p></li>' for i, (t, s, x, d) in enumerate(days))}</ol></section>''', "progress", "cu3", "p-progress")

# ---------------------------------------------------------------- the app: six pages, one cloud
def app(file, title, desc, h1, sub, body, js):
    shell(file, title, desc, f'''<main id="main" class="page app">{CROWN(f"""<p class="where" id="dayText">{"" if PINNED else "Day 1"}</p><h1 id="hello">{h1}</h1><p class="lead" id="helloSub">{sub}</p>""", f'<div class="flyer" id="flyer" aria-hidden="true">{ink("swift")}</div>')}
<div class="ground"><noscript><p class="notice">The app needs JavaScript to run.</p></noscript><p class="notice" id="note">{"" if PINNED else "Practice money. Nothing here is worth anything."}</p><p class="notice" id="unpinned" hidden></p><p class="notice bad" id="err" role="alert" hidden></p>{body}</div></main>''', js, sky=False, cls=f"p-{file}", mods=("common", "kit", "engine", "feed", "desk"), app=True)
FIG = lambda *x: f'<dl class="figures">{"".join(f"""<div><dt>{t}</dt><dd id="{i}">-</dd><dd class="note" id="{i}Sub"></dd></div>""" for i, t in x)}</dl>'

app("app", "My sky: Ballast", "What you have, what is in the cloud and what you could do next.", "Good morning", "Reading the network." if PINNED else "Waking up the practice cloud.", f'''
<div class="desk"><div class="left">{FIG(("inCloud", "In the cloud"), ("inPocket", "In your pocket"), ("onWay", "Waiting for sunset"), ("gain", "Since you joined"))}
<section id="firsts"><h2>Your first day</h2><ol class="firsts">
<li id="f-ask"><a href="{L("money")}" data-app>{ink("in")}<b>Put some money in</b><span>It waits until sunset.</span></a></li><li id="f-in"><a href="{L("cloud")}" data-app>{ink("home")}<b>See a sunset</b><span>Your money joins the cloud.</span></a></li><li id="f-swap"><a href="{L("swap")}" data-app>{ink("swap")}<b>Swap for some HYPE</b><span>The cloud is on the other side.</span></a></li><li id="f-out"><a href="{L("money")}#out" data-app>{ink("umbrella")}<b>Take it out again</b><span>Paid at the next sunset.</span></a></li></ol></section>
<section><h2 id="pxT">HYPE today</h2><p class="about" id="pxSub"></p><div class="chart" id="pxChart"></div></section>
<section><h2>Lately, for you</h2><ol class="events" id="mineLog"></ol><p class="row"><a class="more" href="{L("diary")}" data-app>Open the diary</a></p></section></div>
<aside class="ticket sunCard"><div class="arc" aria-hidden="true"><svg viewBox="0 0 300 130"><path d="M14 118 Q150 -62 286 118" class="path"/><path d="M4 119 C60 115 120 122 180 118 S270 121 297 117" class="land"/></svg><img class="sunI" src="{B}img/sun.webp" alt="" width="60" height="60"><img class="moonI" src="{B}img/moon.webp" alt="" width="60" height="60"></div><h2 id="sunT">Sunset is coming</h2><p id="sunP">At {w("sunset", "sunset")} the cloud is weighed. Everyone waiting is let in or paid out, all at one price.</p><button class="btn full" id="skip">Skip to sunset</button><p class="row"><a class="more" href="{L("weather")}" data-app>Try a storm</a></p></aside></div>''', "p-app")

app("money", "Put in, take out: Ballast", "Put money into the shared cloud, or take yours out.", "Put in, take out", "Your money moves at sunset.", f'''
<div class="desk"><div class="left"><section><h2>What happens next</h2><ol class="path3" id="path"><li>{ink("in")}<b>You ask</b><span>Your money is set aside, untouched.</span></li><li>{ink("home")}<b>Sunset</b><span>The cloud is weighed, and everyone gets the same price.</span></li><li>{ink("drop")}<b>You own a slice</b><span>It grows or shrinks with the cloud.</span></li></ol></section>
<section><h2>Waiting for sunset</h2><ul class="reqs" id="reqs"></ul></section>
<section class="faq"><h2>Good to know</h2><details><summary>What does it cost?</summary><p>Nothing to go in or out. The cloud's own costs, like {w("fee", "swap fees")} and running the {w("counterweight", "counterweight")}, are already inside the share price.</p></details><details><summary>Can I get back less than I put in?</summary><p>Yes. If the cloud loses money, your slice does too. You can also wait longer than one sunset if its money is still on Hyperliquid.</p></details><details><summary>Can I change my mind?</summary><p>After one full day you can take back a request that is still waiting. Most are served before that.</p></details></section></div>
<aside class="ticket" id="ticket"><div class="tabs" role="tablist" aria-label="Put in or take out"><button role="tab" id="tabIn" aria-controls="pane" aria-selected="true">Put in</button><button role="tab" id="tabOut" aria-controls="pane" aria-selected="false" tabindex="-1">Take out</button></div>
<div id="pane" role="tabpanel" aria-labelledby="tabIn"><form id="form" novalidate><label for="amt" id="amtL">How much, in digital dollars (USDC)</label><div class="amount"><input id="amt" inputmode="decimal" autocomplete="off" placeholder="0" aria-describedby="have amtErr est"><button type="button" class="plain" id="max">All</button></div><p class="tiny" id="have"></p><p class="err" id="amtErr" role="alert"></p>{rng("slide", 0, 100, 0, 1, 'aria-label="Part of what you have"')}
<p id="est" class="tiny"></p><button class="btn full" id="act" type="submit">Put it in</button></form></div></aside></div>''', "p-money")

app("swap", "Swap HYPE: Ballast", "Swap between HYPE and digital dollars. The shared cloud is on the other side.", "Swap with the cloud", "It buys a little under the going price and sells a little over it.", f'''
<div class="desk"><div class="left"><section><h2>On offer right now</h2><p class="about" id="offerSub"></p><dl class="ladder" id="ladder"><div class="up"><dt>The cloud sells at</dt><dd id="qAsk">-</dd><dd class="note" id="qAskN"></dd></div><div class="mid"><dt>{w("market", "Going price")}</dt><dd id="qMid">-</dd><dd class="note" id="qMidN"></dd></div><div class="down"><dt>The cloud buys at</dt><dd id="qBid">-</dd><dd class="note" id="qBidN"></dd></div></dl></section>
<section><h2>Who just flew by</h2><ol class="events" id="swaps"></ol></section></div>
<aside class="ticket"><form id="form" novalidate><label for="pay">You give</label><div class="amount"><input id="pay" inputmode="decimal" autocomplete="off" placeholder="0" aria-describedby="have amtErr"><b class="unit" id="payU">USDC</b></div><p class="tiny spread"><span id="have"></span><button type="button" class="plain" id="max">All</button></p>
<button type="button" class="turn" id="turn" aria-label="Swap the other way round">{ink("swap")}</button><p class="lbl" id="getL">You get about</p><div class="amount out"><output id="get" aria-live="off" aria-labelledby="getL">0</output><b class="unit" id="getU">HYPE</b></div><p class="err" id="amtErr" role="alert"></p>
<dl class="bits"><div><dt>Your price</dt><dd id="bPrice">-</dd></div><div><dt>What it costs you</dt><dd id="bCost">-</dd></div><div><dt>Least you will accept</dt><dd id="bLeast">-</dd></div></dl><button class="btn full" id="act" type="submit">Swap</button></form></aside></div>''', "p-swap")

app("cloud", "The cloud: Ballast", "How the shared pot is doing: what it holds, its counterweight and its share price.", "Reading the sky", "", f'''
<div class="wide">{FIG(("nav", "Everything it holds"), ("pps", "One share"), ("cap", "Room left"), ("queue", "Waiting for sunset"))}
<section class="balance"><div><h2>Is it level?</h2><p class="about">The HYPE in the pot on one side, the {w("counterweight", "counterweight")} on the other. Level is good.</p><div id="gusts"><p>Make something happen, and watch it settle.</p><p class="row"><button class="btn alt" data-gust="-0.1">Price drops 10%</button><button class="btn alt" data-gust="0.1">Price jumps 10%</button><button class="btn alt" id="crowd">A big seller arrives</button></p></div></div>
<div class="beamBox"><svg id="beam" viewBox="0 0 600 330" role="img" aria-label="A balance"></svg><p id="beamSay" class="say"></p></div></section>
<section><h2>Where the money is</h2><div class="split" id="split" aria-hidden="true"></div><dl class="places" id="places"></dl></section>
<section id="histBox"><h2>Share price at each sunset</h2><p class="about" id="histSub"></p><div class="chart" id="hist"></div></section></div>''', "p-cloud")

app("diary", "Diary: Ballast", "Everything that happened in the cloud, and everything you did.", "Diary", "Every swap, sunset and gust, newest first.", f'''
<div class="wide"><div class="bar2"><div class="tabs" role="group" aria-label="Which entries"><button type="button" aria-pressed="true" data-f="all">Everything</button><button type="button" aria-pressed="false" data-f="mine">Just me</button><button type="button" aria-pressed="false" data-f="sunset">Sunsets</button></div><button class="plain" id="save">Save as a spreadsheet</button></div><ol class="events long" id="log"></ol><p class="row"><button class="btn alt" id="moreLog" hidden>Show older</button></p></div>''', "p-diary")

app("weather", "Try a storm: Ballast", "Draw a price for one day and see what it does to 100 dollars in the cloud.", "Try a storm", "Pick a day, or draw your own. See what it does to $100.", f'''
<div class="wide lab"><section><div class="row picks" role="group" aria-label="Pick a day"><button class="pickday" data-day="calm" aria-pressed="false">A calm day</button><button class="pickday" data-day="slide" aria-pressed="false">A slow slide</button><button class="pickday" data-day="crash" aria-pressed="true">A sudden crash</button><button class="pickday" data-day="leap" aria-pressed="false">A leap and a fall</button><button class="pickday" data-day="wild" aria-pressed="false">A wild day</button></div>
<p class="about" id="drawSay">This is HYPE's price over one day. Draw on it with your finger or mouse to change it.</p><canvas id="pad" tabindex="0" role="img" aria-label="HYPE's price over one made-up day"></canvas>
<div class="row"><button class="btn" id="run">Let the day run</button><label class="flip"><input type="checkbox" role="switch" id="cw" checked><i></i>Counterweight on</label></div></section>
<section class="outcome" aria-live="polite"><h2 id="oneLine">Ready when you are</h2><dl class="three"><div class="a"><dt>In the cloud</dt><dd id="rCloud">$100.00</dd></div><div class="b"><dt>Just holding HYPE</dt><dd id="rCoin">$100.00</dd></div><div class="c"><dt>Kept as dollars</dt><dd>$100.00</dd></div></dl><p id="why"></p><p class="tiny">A made-up day run through the same rules as the practice cloud. It is not a forecast, and a real day can be worse.</p></section></div>''', "p-weather")

shell("404", "Clear sky: Ballast", "This page isn't here.", f'''<main id="main" class="page lost">{CROWN(f"""<h1>Clear sky</h1><p class="lead">There's nothing at this address.</p><p class="row"><a class="btn" href="{HOME}">Back to the start</a></p>""")}</main>''', "common", sky=False, cls="p-404")

(OUT / "js").mkdir(exist_ok=True); (OUT / "js/words.js").write_text("// Written by scripts/build-site.py from scripts/words.json.\nexport const WORDS = " + json.dumps({k: v[:2] for k, v in WORDS.items()}, ensure_ascii=False) + ";\n")
(OUT / "app.webmanifest").write_text(json.dumps({"name": "Ballast", "short_name": "Ballast", "start_url": L("app"), "display": "standalone", "background_color": "#4aa6ee", "theme_color": "#4aa6ee", "icons": [{"src": f"{B}img/icon-180.png", "sizes": "180x180", "type": "image/png"}, {"src": f"{B}img/icon-512.png", "sizes": "512x512", "type": "image/png"}, {"src": f"{B}img/mark.svg", "sizes": "any", "type": "image/svg+xml"}]}))
print("pages written to", OUT)
