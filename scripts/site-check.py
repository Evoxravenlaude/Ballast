"""Browser check for site/vault.html (run by local-demo.sh via AFTER_CMD; anvil only, demo data).

1. Demo mode renders and is labelled as demo data.
2. Live mode reads the local vault (NAV, quotes, hedge).
3. A wallet stand-in (anvil's unlocked account, local only) approves USDC and requests a deposit.
Screenshots go to OUT_DIR.
"""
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

server = subprocess.Popen([sys.executable, "-m", "http.server", "8090", "--bind", "127.0.0.1"],
                          cwd=os.path.join(ROOT, "site"), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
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

fails = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        pg = b.new_page(viewport={"width": 1240, "height": 1500})
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))

        pg.goto("http://127.0.0.1:8090/vault.html?demo")
        pg.wait_for_selector("#quotes tr")
        if not pg.is_visible("#demo"): fails.append("demo banner missing")
        pg.screenshot(path=f"{OUT}/vault-demo.png", full_page=True)

        pg2 = b.new_page(viewport={"width": 1240, "height": 1500})
        pg2.on("pageerror", lambda e: errors.append(str(e)))
        pg2.add_init_script(SHIM)
        pg2.goto(f"http://127.0.0.1:8090/vault.html?vault={VAULT}&rpc={RPC}&dev=1")
        pg2.wait_for_function("document.getElementById('nav').textContent.includes('USDC')", timeout=20000)
        nav = pg2.text_content("#nav")
        if "12,150.00" not in nav: fails.append(f"live NAV {nav!r}")
        pps = pg2.text_content("#pps")
        if not pps.startswith("1.0"): fails.append(f"share price {pps!r}")
        if pg2.is_visible("#demo"): fails.append("demo banner shown in live mode")
        if "not pinned" not in (pg2.text_content("#unpinned") or ""): fails.append("unpinned warning missing")
        rows = pg2.locator("#quotes tr").count()
        if rows < 1: fails.append("no quote rows")
        pg2.screenshot(path=f"{OUT}/vault-live.png", full_page=True)

        pg2.click("#connect")
        pg2.wait_for_function("document.getElementById('connect').textContent === 'Connected'", timeout=10000)
        pg2.fill("#depAmt", "100")
        pg2.click("#depBtn")
        pg2.wait_for_function("document.getElementById('txMsg').textContent.startsWith('Deposit request: done')", timeout=30000)
        pg2.wait_for_function("document.getElementById('myPending').textContent.includes('100.00')", timeout=15000)
        if "Deposit #2" not in pg2.text_content("#myReqs"): fails.append("open request not listed")
        if "Cancel from" not in pg2.text_content("#myReqs"): fails.append("cancel delay not shown")
        pg2.screenshot(path=f"{OUT}/vault-after-deposit.png", full_page=True)

        pg3 = b.new_page()
        pg3.goto(f"http://127.0.0.1:8090/vault.html?vault={VAULT}&rpc={RPC}")
        pg3.wait_for_function("document.getElementById('nav').textContent.includes('USDC')", timeout=20000)
        if not pg3.is_disabled("#depBtn"): fails.append("deposits on for an unpinned page without dev=1")

        pg2.set_viewport_size({"width": 390, "height": 1400})
        pg2.screenshot(path=f"{OUT}/vault-mobile.png", full_page=True)
        if errors: fails.append("page errors: " + "; ".join(errors))
        b.close()
finally:
    server.terminate()

if fails:
    print("DASHBOARD CHECK FAILED:", *fails, sep="\n  ")
    sys.exit(1)
print(f"DASHBOARD CHECK OK. Screenshots in {OUT}")
