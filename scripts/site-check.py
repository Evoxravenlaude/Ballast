"""Browser check for the vault page, served with the same rules as Vercel (run by local-demo.sh via AFTER_CMD; local chain and
demo money only). Screenshots go to OUT_DIR."""
import json, os, subprocess, sys, time, urllib.request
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
    raise RuntimeError(f"timed out: {js}")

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

QLEN = subprocess.run(["cast", "sig", "queueLengths()"], capture_output=True, text=True).stdout.strip()[2:]
fails = []
text = lambda pg, id: pg.text_content(f"#{id}") or ""
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--host-resolver-rules=MAP ballast.example 127.0.0.1"])
        errors = []
        def page(**k):
            pg = b.new_page(viewport={"width": 1360, "height": 1000}, **k)
            pg.on("pageerror", lambda e: "Transition was" in str(e) or errors.append(str(e)))  # leaving a page mid-fade is not a fault
            pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
            return pg

        # 1. demo mode: labelled, and the practice flow runs without a wallet
        pg = page(); pg.goto("http://127.0.0.1:8090/vault?demo"); until(pg, "document.querySelectorAll('#quotes > div').length > 0")
        if not pg.is_visible("#demo"): fails.append("demo notice missing")
        if pg.evaluate("performance.getEntriesByType('resource').some(r => r.name.includes('viem'))"): fails.append("demo loads the chain library")
        pg.click("#act")
        if "Type an amount" not in text(pg, "amtErr"): fails.append("empty amount not explained")
        pg.fill("#amt", "100,50")
        if not text(pg, "est").startswith("100.50 USDC"): fails.append(f"decimal comma read as {text(pg, 'est')!r}")
        pg.fill("#amt", "1,000")
        if not text(pg, "est").startswith("1,000.00 USDC"): fails.append(f"thousands comma read as {text(pg, 'est')!r}")
        pg.fill("#amt", "2400"); pg.click("#act")
        if not text(pg, "amtErr"): fails.append("too large a practice deposit was not refused")
        pg.fill("#amt", "100"); pg.click("#act")
        if not pg.is_disabled("#tabWd"): fails.append("tabs can be switched in the middle of a request")
        until(pg, "document.querySelector('#txMsg').textContent.includes('Nothing was sent')")
        if not text(pg, "myShares").startswith("499"): fails.append(f"practice deposit gave {text(pg, 'myShares')!r} shares")
        if pg.evaluate("getComputedStyle(document.querySelector('#steps li'), '::before').content") != "none": fails.append("stray label on the steps")
        pg.screenshot(path=f"{OUT}/vault-demo.png", full_page=True)

        # 2. live mode with a local wallet stand-in
        url = f"http://127.0.0.1:8090/vault?vault={VAULT}&rpc={RPC}"
        pg2 = page(); pg2.add_init_script(SHIM); pg2.goto(url + "&dev=1"); until(pg2, "document.querySelector('#nav').textContent.includes('USDC')")
        if "12,150.00" not in text(pg2, "nav"): fails.append(f"live holdings {text(pg2, 'nav')!r}")
        if not text(pg2, "pps").startswith("1.0"): fails.append(f"share price {text(pg2, 'pps')!r}")
        if "Leaning" not in text(pg2, "state"): fails.append(f"state says {text(pg2, 'state')!r} while the hedge is open")
        if pg2.is_visible("#demo"): fails.append("demo notice shown in live mode")
        if "not pinned" not in text(pg2, "unpinned"): fails.append("unpinned notice missing")
        until(pg2, "document.querySelectorAll('#events li').length > 1"); pg2.screenshot(path=f"{OUT}/vault-live.png", full_page=True)
        pg2.click("#act"); until(pg2, "document.querySelector('#act').textContent === 'Deposit'")
        pg2.fill("#amt", "5"); pg2.click("#act")
        if "smallest deposit" not in text(pg2, "amtErr"): fails.append("minimum not explained")
        pg2.fill("#amt", "20000"); pg2.click("#act")
        if not text(pg2, "amtErr"): fails.append("an amount over the limits was not refused before the wallet")
        asked = lambda: int(rpc("eth_call", [{"to": VAULT, "data": "0x" + QLEN}, "latest"])[2:66], 16); before = asked()
        pg2.fill("#amt", "100"); pg2.evaluate("() => { const b = document.querySelector('#act'); b.click(); b.click(); setTimeout(() => b.click(), 120); }")
        until(pg2, "document.querySelector('#txMsg').textContent === 'Deposit: done'", 40); pg2.wait_for_timeout(1500)
        if asked() != before + 1: fails.append(f"three quick clicks made {asked() - before} deposits")
        until(pg2, "document.querySelector('#myReqs').textContent.includes('100.00 USDC')")
        if "You can take it back from" not in text(pg2, "myReqs"): fails.append("take-back date not shown")
        pg2.screenshot(path=f"{OUT}/vault-after-deposit.png", full_page=True)

        # 3. a link to an unknown vault cannot take deposits
        pg3 = page(); pg3.goto(url); until(pg3, "document.querySelector('#nav').textContent.includes('USDC')")
        if not pg3.is_disabled("#act"): fails.append("deposits on for an unpinned page without dev=1")

        pg3.goto(url.replace("127.0.0.1:8090", "ballast.example:8090") + "&dev=1"); until(pg3, "document.querySelector('#nav').textContent.includes('USDC')")
        if not pg3.is_disabled("#act"): fails.append("a link with dev=1 turns deposits on outside localhost")

        # 4. a vault that cannot be read says so, keeps trying, and is not remembered
        pg4 = page(); pg4.goto(f"http://127.0.0.1:8090/vault?vault=0x{'1' * 40}&rpc={RPC}"); until(pg4, "!document.querySelector('#err').hidden")
        if not pg4.is_disabled("#act"): fails.append("form active on an unreadable vault")
        if "51" in text(pg4, "stateSub") or text(pg4, "status"): fails.append("demo facts shown for a real vault")
        pg4.goto("http://127.0.0.1:8090/vault")
        if not pg4.is_visible("#demo"): fails.append("a link's vault is remembered")
        pg4.go_back(); until(pg4, "!document.querySelector('#err').hidden"); pg4.click("#back"); until(pg4, "document.querySelector('#nav').textContent.includes('18,416')")
        if not pg4.is_visible("#demo"): fails.append("no way back to the demo")

        pg2.set_viewport_size({"width": 390, "height": 1400}); pg2.screenshot(path=f"{OUT}/vault-mobile.png", full_page=True)
        if errors: fails.append("page errors: " + "; ".join(errors[:6]))
        b.close()
finally:
    server.terminate()

if fails:
    print("SITE CHECK FAILED:", *fails, sep="\n  ")
    sys.exit(1)
print(f"SITE CHECK OK. Screenshots in {OUT}")
