#!/usr/bin/env python3
"""Serves site/ the way Vercel will: clean addresses, the 404 page, and the headers from vercel.json.
Run: python3 scripts/serve.py [port]. Set LOCAL_RPC=1 to also allow a chain on this computer."""
import http.server, json, os, re, sys, gzip
from pathlib import Path
ROOT = Path(__file__).parent.parent; SITE = ROOT / "site"; CONF = json.loads((ROOT / "vercel.json").read_text()); ZIP = {".html", ".css", ".js", ".svg", ".json"}
class H(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def __init__(self, *a, **k): super().__init__(*a, directory=str(SITE), **k)
    def log_message(self, *a): pass
    def do_GET(self):
        p = self.path.split("?")[0].split("#")[0]; q = self.path[len(p):]
        for r in CONF.get("redirects", []):
            if r["source"] == p: self.send_response(307); self.send_header("Location", r["destination"] + q); self.send_header("Content-Length", "0"); self.end_headers(); return
        if p.endswith(".html"): self.send_response(308); self.send_header("Location", (p[:-5] if p != "/index.html" else "/") + q); self.send_header("Content-Length", "0"); self.end_headers(); return
        f = SITE / p.strip("/"); code = 200
        if p == "/": f = SITE / "index.html"
        elif not f.is_file(): f = SITE / (p.strip("/") + ".html")
        if not f.resolve().is_relative_to(SITE.resolve()) or not f.is_file(): f, code = SITE / "404.html", 404
        data = f.read_bytes(); self.send_response(code); self.send_header("Content-Type", self.guess_type(str(f)))
        for r in CONF["headers"]:
            if re.fullmatch(r["source"], p):
                for h in r["headers"]:
                    v = h["value"]
                    if h["key"] == "Content-Security-Policy" and os.environ.get("LOCAL_RPC"): v = v.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:* http://localhost:*").replace("; upgrade-insecure-requests", "")
                    if h["key"] != "Strict-Transport-Security": self.send_header(h["key"], v)
        if f.suffix in ZIP and "gzip" in self.headers.get("Accept-Encoding", ""): data = gzip.compress(data, 6); self.send_header("Content-Encoding", "gzip")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8090; print(f"http://127.0.0.1:{port}"); http.server.ThreadingHTTPServer(("127.0.0.1", port), H).serve_forever()
