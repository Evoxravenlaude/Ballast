#!/usr/bin/env python3
"""Makes site/img/share.jpg and the app icons from the real thing. Needs Chrome, Playwright, and scripts/serve.py running on port 8111."""
import sys; from pathlib import Path; from playwright.sync_api import sync_playwright; from PIL import Image
IMG = Path(__file__).parent.parent / "site/img"; PORT = sys.argv[1] if len(sys.argv) > 1 else "8111"
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]); pg = b.new_page(viewport={"width": 1200, "height": 630}, device_scale_factor=2)
    pg.goto(f"http://127.0.0.1:{PORT}/#debug"); pg.wait_for_timeout(2500)
    pg.evaluate("()=>{const u=document.querySelector('footer .under');u.replaceChildren();u.style.cssText='display:grid;grid-template-columns:1fr;place-items:center;text-align:center;padding:74px 40px 46px;min-height:0;flex:none;height:215px';const h=document.createElement('p');h.style.cssText='font:400 46px/1.1 var(--big);max-width:none;margin:0';h.textContent='A cloud weighs 500 tonnes. It floats anyway.';u.append(h);const f=document.querySelector('footer');f.style.minHeight='630px';f.querySelector('.horizon').style.height='415px';document.querySelector('header').style.display='none';document.querySelector('#you').style.display='none';document.querySelector('#air').style.display='none'}")
    pg.wait_for_timeout(300); pg.evaluate("sky.load(['word'],'/img/')"); pg.evaluate("scrollTo({top:1e9,behavior:'instant'})"); pg.wait_for_timeout(500); pg.evaluate("()=>{for(let i=0;i<60;i++)tick(0.033)}"); pg.wait_for_timeout(2500); pg.screenshot(path="/tmp/share.png")
    Image.open("/tmp/share.png").convert("RGB").resize((1200, 630), Image.LANCZOS).save(IMG / "share.jpg", quality=86, optimize=True, progressive=True)
    pg = b.new_page(viewport={"width": 512, "height": 512}); pg.goto(f"http://127.0.0.1:{PORT}/img/mark.svg"); svg = pg.content(); b.close()
# icon: the painted sun on its ink stroke, over a plain sky
from PIL import ImageDraw
import subprocess
def icon(n):
    k = n * 4; im = Image.new("RGB", (k, k)); d = ImageDraw.Draw(im); A, B = (159, 212, 247), (253, 238, 221)
    for y in range(k): t = y / k; d.line([(0, y), (k, y)], fill=tuple(round(A[i] + (B[i] - A[i]) * t) for i in range(3)))
    sun = Image.open(IMG / "sun.webp").convert("RGBA"); s = round(k * .56); sun = sun.resize((s, s), Image.LANCZOS); im.paste(sun, ((k - s) // 2, round(k * .15)), sun)
    from playwright.sync_api import sync_playwright as sp
    with sp() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"]); w, h = round(k * .78), round(k * .78 * 16 / 600 * 3.2); g = b.new_page(viewport={"width": w, "height": h}); g.set_content(f"<style>*{{margin:0}}svg{{width:{w}px;height:{h}px;display:block;color:#1b2150;fill:#1b2150}}</style>" + (IMG / "stroke.svg").read_text().replace("<svg ", '<svg preserveAspectRatio="none" ', 1)); g.screenshot(path="/tmp/stroke.png", omit_background=True); b.close()
    st = Image.open("/tmp/stroke.png").convert("RGBA"); im.paste(Image.new("RGB", st.size, (27, 33, 80)), ((k - st.width) // 2, round(k * .71)), st.split()[3]); return im.resize((n, n), Image.LANCZOS)
icon(180).save(IMG / "icon-180.png", optimize=True); icon(512).save(IMG / "icon-512.png", optimize=True); print("share.jpg and icons made")
