"""Browser check for the whole app, served with the same rules as Vercel: first the practice cloud, then a real vault on a local
chain with demo money (run by local-demo.sh via AFTER_CMD). Screenshots go to OUT_DIR."""
import json, os, signal, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

RPC = os.environ["RPC"]
VAULT = os.environ["VAULT"]
USDC = os.environ["DEMO_USDC"]
OUT = os.environ.get("OUT_DIR", "/tmp/ballast-shots")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(OUT, exist_ok=True)

def rpc(method, params):
    req = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                 {"content-type": "application/json"})
    r = json.loads(urllib.request.urlopen(req).read())
    if "error" in r: raise RuntimeError(r["error"])
    return r["result"]

user = rpc("eth_accounts", [])[3]
# Demo USDC for the test wallet: MockToken.mint(address,uint256) is open on the local mock.
data = "0x40c10f19" + user[2:].rjust(64, "0") + hex(1_000 * 10**6)[2:].rjust(64, "0")
tx = rpc("eth_sendTransaction", [{"from": user, "to": USDC, "data": data}])

server = subprocess.Popen([sys.executable, os.path.join(ROOT, "scripts", "serve.py"), "8090"], env={**os.environ, "LOCAL_RPC": "1"},
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)

def until(page, js, seconds=25):
    """Polls instead of wait_for_function, which the site's security policy blocks."""
    end = time.time() + seconds
    while time.time() < end:
        if page.evaluate(js): return True
        page.wait_for_timeout(100)
    page.screenshot(path=f"{OUT}/stuck.png", full_page=True); raise RuntimeError(f"timed out: {js}\n  before that: {fails}\n  message: {page.evaluate('document.querySelector(\"#say\")?.textContent')!r}, notice: {page.evaluate('document.querySelector(\"#err\")?.textContent')!r}")

SHIM = """
window.ethereum = {
  request: async ({ method, params }) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return ['%s'];
    if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') return null;
    const r = await fetch('%s', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params || [] }) });
    const j = await r.json();
    if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; }
    return j.result;
  },
  on() {}, removeListener() {},
};
""" % (user, RPC)


keeper = subprocess.Popen(["bash", "-c", os.environ["KEEPER_LOOP"]], stdout=open("/tmp/ballast-keeper-loop.log", "w"), stderr=subprocess.STDOUT, start_new_session=True)

QLEN = subprocess.run(["cast", "sig", "queueLengths()"], capture_output=True, text=True).stdout.strip()[2:]
asked = lambda: int(rpc("eth_call", [{"to": VAULT, "data": "0x" + QLEN}, "latest"])[2:66], 16)
fails = []
def check(ok, what): ok or fails.append(what)
text = lambda pg, id: pg.text_content(f"#{id}") or ""
press = lambda pg, sel="#act": pg.eval_on_selector(sel, "b => b.click()")  # a button that explains itself still takes a press
SITE = "http://127.0.0.1:8090"
FEED = "ERR_TUNNEL ERR_NAME ERR_INTERNET ERR_CONNECTION ERR_FAILED".split()  # the price feed may be out of reach here; the page must cope
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--host-resolver-rules=MAP ballast.example 127.0.0.1"])
        errors = []
        def page(ctx=None, **k):
            pg = (ctx or b).new_page(**({} if ctx else {"viewport": {"width": 1360, "height": 1000}, **k}))
            pg.on("pageerror", lambda e: "ransition" in str(e) or errors.append(str(e)))  # leaving a page mid-fade is not a fault
            pg.on("console", lambda m: m.type == "error" and not any(x in m.text for x in FEED) and errors.append(m.text))
            return pg

        # 1. practice: no wallet, no chain library, real rules
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); pg = page(ctx); pg.goto(f"{SITE}/app"); until(pg, "document.querySelector('#inPocket').textContent === '$1,500.00'")
        check("Practice money" in text(pg, "note"), "practice is not labelled")
        check(not pg.evaluate("performance.getEntriesByType('resource').some(r => r.name.includes('viem') || r.name.includes('chain.js'))"), "practice loads the chain library")
        pg.goto(f"{SITE}/money"); until(pg, "document.body.classList.contains('ready')"); press(pg); check("Type an amount" in text(pg, "amtErr"), "empty amount not explained")
        for typed, means in (("100,50", "100.50 shares"), ("1,000", "1,000.00 shares")): pg.fill("#amt", typed); check(means in text(pg, "est"), f"{typed} read as {text(pg, 'est')!r}")
        pg.fill("#amt", "2400"); press(pg); check(text(pg, "amtErr"), "too large a practice amount was not refused")
        pg.fill("#amt", "100"); press(pg); until(pg, "document.querySelector('#reqs').textContent.includes('100.00')")
        pg.goto(f"{SITE}/app"); until(pg, "document.querySelector('#onWay').textContent === '$100.00'"); pg.click("#skip"); until(pg, "/^\\$(9|10)/.test(document.querySelector('#inCloud').textContent)")
        pg.goto(f"{SITE}/swap"); until(pg, "document.querySelector('#qAsk').textContent.startsWith('$')"); pg.fill("#pay", "50"); until(pg, "+document.querySelector('#get').textContent > 0"); press(pg); until(pg, "document.querySelector('#swaps').textContent.includes('You bought')")
        two = page(ctx); two.goto(f"{SITE}/diary"); until(two, "document.querySelector('#log').textContent.includes('You bought')")  # a second tab sees the same cloud
        two.close(); pg.screenshot(path=f"{OUT}/practice-swap.png", full_page=True)

        # 2. a real vault on the local chain, with a wallet stand-in
        q = f"?vault={VAULT}&rpc={RPC}"; ctx2 = b.new_context(viewport={"width": 1360, "height": 1000}); ctx2.add_init_script(SHIM); pg2 = page(ctx2)
        pg2.goto(f"{SITE}/cloud{q}&dev=1"); until(pg2, "document.querySelector('#nav').textContent.startsWith('$')")
        check(text(pg2, "nav").startswith("$12,1"), f"live holdings {text(pg2, 'nav')!r}"); check(text(pg2, "pps").startswith("$1.0"), f"share price {text(pg2, 'pps')!r}"); check(not pg2.is_visible("#note"), "practice label shown on a real vault"); check("not pinned" in text(pg2, "unpinned"), "unpinned notice missing"); check(pg2.locator("#gusts").count() == 0, "made-up gusts offered on a real vault")
        check("vault=" in pg2.get_attribute('nav a[href*="money"]', "href"), "links lose the vault"); pg2.screenshot(path=f"{OUT}/live-cloud.png", full_page=True)
        pg2.click('#top nav a[href*="money"]'); until(pg2, "document.querySelector('#act')?.textContent === 'Connect a wallet'"); press(pg2); until(pg2, "document.querySelector('#act').textContent === 'Put it in'")
        pg2.fill("#amt", "5"); press(pg2); check("smallest" in text(pg2, "amtErr"), "minimum not explained"); pg2.fill("#amt", "20000"); press(pg2); check(text(pg2, "amtErr"), "an amount over the limits was not refused before the wallet")
        before = asked(); pg2.fill("#amt", "100"); pg2.evaluate("() => { const b = document.querySelector('#act'); b.click(); b.click(); setTimeout(() => b.click(), 120); }"); until(pg2, "document.querySelector('#say').textContent === 'Put in: done'", 40); pg2.wait_for_timeout(1500)
        check(asked() == before + 1, f"three quick clicks made {asked() - before} requests"); until(pg2, "document.querySelector('#reqs').textContent.includes('100.00')"); check("You can take it back after" in text(pg2, "reqs"), "take-back date not shown"); pg2.screenshot(path=f"{OUT}/live-money.png", full_page=True)
        def join(): until(pg2, "document.querySelector('#act,#skip') && document.body.classList.contains('ready') && ![...document.querySelectorAll('#act,#skip')].some(b => b.textContent === 'Connect a wallet')")  # the next page picks the wallet up by itself
        # anyone may ring the bell: serve everyone from the site
        pg2.goto(f"{SITE}/app{q}&dev=1"); join(); until(pg2, "document.querySelector('#skip').textContent === 'Serve everyone now'"); 
        if text(pg2, "onWay") == "$100.00": until(pg2, "!document.querySelector('#skip').disabled"); pg2.click("#skip"); until(pg2, "document.querySelector('#say').textContent.startsWith('Serve everyone: ') && !document.querySelector('#say').classList.contains('wait')", 40); check(text(pg2, "say") == "Serve everyone: done", f"serving said {text(pg2, 'say')!r}")
        until(pg2, "/^\\$(9|10)/.test(document.querySelector('#inCloud').textContent)"); pg2.screenshot(path=f"{OUT}/live-app.png", full_page=True)
        # swap both ways at the keeper's live prices
        pg2.goto(f"{SITE}/swap{q}&dev=1"); join(); until(pg2, "document.querySelector('#qAsk').textContent.startsWith('$')")
        def trade(amount, said):
            for _ in range(6):  # a price lasts two seconds, so a try may miss it
                until(pg2, "!document.querySelector('#act').disabled"); pg2.fill("#pay", amount); pg2.wait_for_timeout(700); press(pg2)
                until(pg2, "!document.querySelector('#act').disabled && (/^Swap: (?!confirm|sent)/.test(document.querySelector('#say').textContent) || document.querySelector('#amtErr').textContent)", 40)
                if text(pg2, "say") == "Swap: done" and not text(pg2, "amtErr"): return True
                pg2.wait_for_timeout(600)
            return False
        cash = pg2.text_content("#have"); until(pg2, "document.querySelectorAll('#swaps li').length > 0"); check(trade("20", "bought"), f"buying HYPE: {text(pg2, 'say')!r} {text(pg2, 'amtErr')!r}"); pg2.wait_for_timeout(600); check(pg2.text_content("#have") != cash, "the balance did not change after a swap"); until(pg2, "document.querySelector('#swaps').textContent.includes('You bought')")
        pg2.click("#turn"); pg2.evaluate("document.querySelector('#say').textContent = ''"); check(trade("0.4", "sold"), f"selling HYPE: {text(pg2, 'say')!r} {text(pg2, 'amtErr')!r}"); pg2.screenshot(path=f"{OUT}/live-swap.png", full_page=True)
        # take everything out
        pg2.goto(f"{SITE}/money{q}&dev=1#out"); join(); until(pg2, "document.querySelector('#act').textContent.startsWith('Take')"); pg2.click("#max"); press(pg2); until(pg2, "document.querySelector('#say').textContent.startsWith('Take out: ') && !document.querySelector('#say').classList.contains('wait')", 40); check(text(pg2, "say") == "Take out: done", f"taking out said {text(pg2, 'say')!r}"); until(pg2, "document.querySelector('#reqs').textContent.includes('Coming out')")
        pg2.goto(f"{SITE}/diary{q}&dev=1"); until(pg2, "document.querySelectorAll('#log li:not(.none)').length > 3"); check("You bought HYPE" in text(pg2, "log") and "You asked to take money out" in text(pg2, "log"), "the diary does not know its reader"); pg2.screenshot(path=f"{OUT}/live-diary.png", full_page=True)

        # 3. a link to an unknown vault cannot move money, and neither can one that asks for it from another address
        pg3 = page(); 
        for u in (f"{SITE}/money{q}", f"http://ballast.example:8090/money{q}&dev=1"): pg3.goto(u); until(pg3, "document.body.classList.contains('ready')"); check("only reads" in text(pg3, "amtErr"), f"no explanation at {u[:30]}"); pg3.evaluate("window.ethereum = undefined"); 
        for u in (f"{SITE}/app{q}", f"http://ballast.example:8090/swap{q}&dev=1"): pg3.goto(u); until(pg3, "document.body.classList.contains('ready')"); check("not pinned" in text(pg3, "unpinned"), "unpinned notice missing")

        # 4. a vault that cannot be read says so, keeps trying, and is not remembered
        pg4 = page(); pg4.goto(f"{SITE}/app?vault=0x{'1' * 40}&rpc={RPC}"); until(pg4, "!document.querySelector('#err').hidden"); check(text(pg4, "inCloud") == "-", "numbers shown for a vault that can't be read")
        pg4.goto(f"{SITE}/app"); until(pg4, "document.querySelector('#inPocket').textContent === '$1,500.00'"); check(pg4.is_visible("#note"), "a link's vault is remembered")
        pg4.goto(f"{SITE}/vault"); check(pg4.url.endswith("/app"), "the old /vault address doesn't lead to the app")
        pg4.click("#modeBtn"); pg4.click("#mode summary"); pg4.fill("#vaultIn", "0x12"); pg4.click("#other button"); check("isn't an address" in text(pg4, "loadMsg"), "a bad address was not explained")

        pg2.set_viewport_size({"width": 390, "height": 1400}); pg2.goto(f"{SITE}/app{q}&dev=1"); until(pg2, "document.body.classList.contains('ready')"); pg2.screenshot(path=f"{OUT}/live-phone.png", full_page=True)
        if errors: fails.append("page errors: " + "; ".join(errors[:6]))
        b.close()
finally:
    server.terminate()
    try: os.killpg(keeper.pid, signal.SIGTERM)
    except ProcessLookupError: pass

if fails:
    print("SITE CHECK FAILED:", *fails, sep="\n  ")
    sys.exit(1)
print(f"SITE CHECK OK. Screenshots in {OUT}")
