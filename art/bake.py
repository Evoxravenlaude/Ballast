#!/usr/bin/env python3
"""Bakes every cloud the website uses. Run: python3 art/bake.py (needs gcc, numpy, scipy, Pillow).
Output: site/img/<name>.webp, a 2x2 sheet of grey panels: left light | right light / top light | cover."""
import subprocess, sys, os, numpy as np
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as nd
HERE = Path(__file__).parent; OUT = HERE.parent / "site" / "img"; TMP = Path(os.environ.get("TMPDIR", "/tmp")) / "ballast-bake"; TMP.mkdir(exist_ok=True); OUT.mkdir(exist_ok=True)
JOBS = {  # name: shape, width, height, slices, seed, quality
    "hero": ("hero", 1360, 850, 200, 7, 80), "cu1": ("cu1", 820, 512, 130, 3, 76), "cu2": ("cu2", 820, 430, 130, 12, 76), "cu3": ("cu3", 700, 525, 130, 21, 76),
    "bank": ("bank", 2048, 512, 170, 5, 78), "word": ("word", 1760, 600, 120, 2, 82),
    "cb": ("cb", 1000, 800, 170, 4, 76), "virga": ("virga", 1000, 720, 150, 6, 76), "fractus": ("fractus", 1000, 720, 130, 9, 76), "contrail": ("contrail", 1000, 720, 110, 3, 76), "fog": ("fog", 1000, 720, 150, 8, 76)}

def field(w, h):  # the word Ballast as a distance field, for sculpting letters out of cloud
    S = 2; im = Image.new("L", (w * S, h * S)); f = ImageFont.truetype(str(HERE / "Caprasimo-Regular.ttf"), int(h * S * .60)); d = ImageDraw.Draw(im); b = d.textbbox((0, 0), "Ballast", font=f)
    k = (w * S * .90) / (b[2] - b[0]); f = ImageFont.truetype(str(HERE / "Caprasimo-Regular.ttf"), int(h * S * .60 * k)); b = d.textbbox((0, 0), "Ballast", font=f)
    d.text(((w * S - b[2] - b[0]) / 2, (h * S - b[3] - b[1]) / 2), "Ballast", font=f, fill=255); m = np.asarray(im) > 127
    q = (nd.distance_transform_edt(m) - nd.distance_transform_edt(~m)) * (2 / (h * S)); return q[::S, ::S].astype(np.float32)

def sheet(p, name, q):  # p: 4 x h x w, 0..1. Lighting is spread past the edge so soft edges never pick up a dark fringe.
    a = p[3]; w = np.clip(a * 4, 0, 1)
    for k in range(3):
        c = p[k].copy()
        for s in (3, 9, 28): g = nd.gaussian_filter(w, s); c = np.where(w > .5, c, nd.gaussian_filter(c * w, s) / np.maximum(g, 1e-4) * np.clip(g * 40, 0, 1) + c * (1 - np.clip(g * 40, 0, 1)))
        p[k] = c
    im = np.vstack([np.hstack([p[0], p[1]]), np.hstack([p[2], p[3]])]); Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)).save(OUT / f"{name}.webp", quality=q, method=6); print(name, im.shape, (OUT / f"{name}.webp").stat().st_size // 1024, "KB", flush=True)

def picture(name, width, q=74):  # the same cloud already lit, for pages and devices that do not run the light shader
    p = np.asarray(Image.open(OUT / f"{name}.webp").convert("L")).astype(np.float32) / 255; h, w = p.shape[0] // 2, p.shape[1] // 2; L, R, T, A = p[:h, :w], p[:h, w:], p[h:, :w], p[h:, w:]
    l = np.clip((L * .55 + R * .06 + T * .55) * 1.18, 0, 1)[..., None]; v = np.linspace(0, 1, h)[:, None, None]; c = np.array([150, 181, 230]) * (1 - v) + np.array([176, 194, 232]) * v; c = c * (1 - l) + np.array([255, 252, 246]) * l
    im = Image.fromarray(np.dstack([c, A * 255]).clip(0, 255).astype(np.uint8), "RGBA"); im.resize((width, round(h * width / w)), Image.LANCZOS).save(OUT / f"{name}-lit.webp", quality=q, method=6, alpha_quality=82); im.resize((320, round(h * 320 / w)), Image.LANCZOS).save(OUT / f"{name}-sm.webp", quality=76, method=6, alpha_quality=80) if name in ("cb", "fractus", "fog", "virga", "cavum", "contrail", "asperitas") else None; print(name + "-lit", (OUT / f"{name}-lit.webp").stat().st_size // 1024, "KB")

def noise(h, w, sx, sy, seed, octs=5):
    r = np.random.default_rng(seed); o = np.zeros((h, w)); amp = 1; tot = 0
    for i in range(octs):
        gy, gx = max(2, int(sy * 2 ** i)) + 3, max(2, int(sx * 2 ** i)) + 3; z = nd.zoom(r.random((gy, gx)), (h / (gy - 3) , w / (gx - 3)), order=3)[:h, :w]; o += z * amp; tot += amp; amp *= .52
    return o / tot

def relief(z, cover, depth, soft=2.0):  # ceilings seen from below: light from a height field, with soft shadows
    z = nd.gaussian_filter(z, soft); gy, gx = np.gradient(z * depth); n = 1 / np.sqrt(1 + gx * gx + gy * gy); occ = np.clip(.5 + (z - nd.gaussian_filter(z, 46)) * 2.0, 0, 1)
    f = lambda lx, ly, lz: np.clip((-gx * lx - gy * ly + lz) * n, 0, 1.2) * (.45 + .55 * occ)
    return np.stack([np.clip(f(-.72, -.42, .42), 0, 1), np.clip(f(.72, -.42, .42), 0, 1), np.clip(f(0, -.86, .42), 0, 1), cover])

def fade(w, h, seed, m=.17):  # a soft, uneven border, so a sheet of cloud can float in the page
    y, x = np.mgrid[0:h, 0:w]; e = np.minimum(np.minimum(x, w - 1 - x) / h, np.minimum(y, h - 1 - y) / h) + (noise(h, w, 6, 5, seed) - .5) * .22; t = np.clip(e / m, 0, 1); return t * t * (3 - 2 * t)

def cavum(w, h):  # a sheet of small puffs with a hole punched in it, and ice falling through the hole
    from scipy.spatial import cKDTree
    y, x = np.mgrid[0:h, 0:w]; u = (x - w * .5) / h; v = (y - h * .47) / h; r = np.hypot(u * .8, v * 1.15) + (noise(h, w, 5, 4, 5) - .5) * .15
    g = np.random.default_rng(3); py, px = np.mgrid[-1:22, -1:30]; pts = np.stack([py * 36 + g.normal(0, 8, py.shape) + (px % 2) * 18, px * 37 + g.normal(0, 8, px.shape)], -1).reshape(-1, 2); size = g.uniform(17, 27, len(pts))
    n1, n2 = noise(h, w, 16, 12, 8) - .5, noise(h, w, 16, 12, 9) - .5; q = np.stack([y + n1 * 44, x + n2 * 44], -1).reshape(-1, 2); d, i = cKDTree(pts).query(q, k=3); b = np.clip(1 - (d / size[i]) ** 2, 0, 1); b = (1 - np.prod(1 - b * .9, -1)).reshape(h, w)
    fine = noise(h, w, 46, 34, 4) - .5; b = np.clip(b + fine * .5 * (b > 0), 0, 1); hole = np.clip((r - .2) / .1, 0, 1); hole = hole * hole * (3 - 2 * hole); lace = np.clip((b - .28 + (hole - 1) * .9) / .34, 0, 1)
    st = nd.map_coordinates(noise(h, w, 44, 2.6, 11, 4), [y, np.clip(x + (y - h * .3) * .5, 0, w - 1)], order=1); fall = np.clip((st - .44) * 3.4, 0, 1) * np.clip(1 - (np.abs(u + v * .45) / .2) ** 2, 0, 1) * np.clip(1 - (np.abs(v - .02) / .27) ** 2, 0, 1)
    L = relief(b * .62 + fine * .1, np.clip(lace * .94 + fall * .85, 0, 1) * fade(w, h, 14), 62, 3.2); L[:3] = np.clip(L[:3] * .85 + .16 + fall * .3, 0, 1); return L

def asperitas(w, h):
    y, x = np.mgrid[0:h, 0:w]; persp = 1 / (.32 + (1 - y / h) * -.16 + y / h * -.0 + .0); t = (y / h); far = .55 + 2.2 * t ** 1.6  # waves crowd together towards the horizon
    X = (x / w - .5) * (1.5 + 2.4 * t); Y = far; a = noise(h, w, 2.4, 2, 2) * 6.5; b = noise(h, w, 4, 3, 12) * 4
    z = .55 * np.sin(X * 3.1 + Y * 5.2 + a) + .34 * np.sin(X * -2.3 + Y * 8.4 + b * 1.6 + 1) + .2 * np.sin(X * 7 + Y * 12 + a * 1.7); z = 1 - np.abs(z) ** .82; z = (z - z.min()) / (z.max() - z.min()); z = z * .9 + noise(h, w, 12, 12, 7) * .13
    return relief(z, fade(w, h, 15), 105, 5)

if __name__ == "__main__":
    want = sys.argv[1:]; exe = TMP / "bake"; subprocess.run(["gcc", "-O3", "-march=native", "-ffast-math", "-fopenmp", str(HERE / "bake.c"), "-lm", "-o", str(exe)], check=True)
    for name, (shape, w, h, z, seed, q) in JOBS.items():
        if want and name not in want: continue
        raw = TMP / f"{name}.raw"; cmd = [str(exe), shape, str(w), str(h), str(z), str(raw), str(seed)]
        if shape == "word": field(w, h).tofile(TMP / "word.f32"); cmd.append(str(TMP / "word.f32"))
        subprocess.run(cmd, check=True); p = np.fromfile(raw, np.uint8).reshape(4, h, w).astype(np.float32) / 255
        if shape == "fog": p[3] *= fade(w, h, 16, .3)
        sheet(p, name, q)
    for name, fn in (("cavum", cavum), ("asperitas", asperitas)):
        if not want or name in want: sheet(fn(1000, 720).astype(np.float32), name, 60 if name == "cavum" else 76)
    for name, width in dict(hero=1000, bank=2048, word=1200, cu1=560, cu3=480, cb=640, virga=640, fractus=640, contrail=640, fog=640, cavum=640, asperitas=640).items():
        if not want or name in want: picture(name, width)
