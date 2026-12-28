#!/usr/bin/env python3
"""Draws the brand's small set of art. Run: python3 art/brush.py
 - ink drawings, one brush, a few strokes each: site/img/ink.json (id -> svg inner markup, 100 x 100)
 - a painted sun and moon (gouache on nothing): site/img/sun.webp, moon.webp
 - one long dry stroke, used as an underline: site/img/stroke.svg
 - the mark (painted sun resting on one stroke): site/img/mark.svg, icon-180.png"""
import json, math, sys
import numpy as np
from pathlib import Path
from PIL import Image, ImageDraw
from scipy import ndimage as nd
OUT = Path(__file__).parent.parent / "site" / "img"; CORAL = "#ff7a5c"

def spline(pts, n=16):
    p = np.array([pts[0], *pts, pts[-1]], float); o = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
        for t in np.linspace(0, 1, n, endpoint=False): o.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array([*o, p[-2]])

def stroke(pts, w, seed, lead=.10, tail=.30, heavy=.45, floor=.18):
    """One pull of the brush: thin where it lands, full in the middle, dry at the end."""
    g = np.random.default_rng(seed); c = spline(pts); seg = np.hypot(*np.diff(c, axis=0).T); s = np.concatenate([[0], np.cumsum(seg)]); L = s[-1]; m = max(12, int(L / 4.4)); u = np.linspace(0, 1, m)
    x, y = np.interp(u * L, s, c[:, 0]), np.interp(u * L, s, c[:, 1]); tx, ty = np.gradient(x), np.gradient(y); q = np.hypot(tx, ty) + 1e-9; nx, ny = -ty / q, tx / q
    body = np.minimum(1, floor + (1 - floor) * np.clip(u / lead, 0, 1) ** .7) * np.minimum(1, floor * .6 + (1 - floor * .6) * np.clip((1 - u) / tail, 0, 1) ** .8); swell = 1 + .35 * np.exp(-((u - heavy) / .28) ** 2) - .12
    rough = lambda: 1 + nd.gaussian_filter1d(g.normal(0, 1, m), 1.4) * .16
    a, b = w / 2 * body * swell * rough(), w / 2 * body * swell * rough(); l = np.stack([x + nx * a, y + ny * a], 1); r = np.stack([x - nx * b, y - ny * b], 1)[::-1]; return outline(np.vstack([l, r]))

def outline(p):
    f = lambda v: f"{v:.1f}".rstrip("0").rstrip("."); n = len(p); mid = (p + np.roll(p, -1, 0)) / 2; d = f"M{f(mid[-1][0])} {f(mid[-1][1])}"
    for i in range(n): d += f"Q{f(p[i][0])} {f(p[i][1])} {f(mid[i][0])} {f(mid[i][1])}"
    return d + "z"

def arc(cx, cy, rx, ry, a0, a1, n=9): return [(cx + rx * math.cos(math.radians(a)), cy + ry * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n)]
def dab(cx, cy, r, seed):  # one touch of gouache
    g = np.random.default_rng(seed); k = 26; a = np.linspace(0, 2 * np.pi, k, endpoint=False); q = r * (1 + nd.gaussian_filter1d(g.normal(0, 1, k), 1.6, mode="wrap") * .11); return outline(np.stack([cx + q * np.cos(a) * 1.05, cy + q * np.sin(a) * .96], 1))

INK = {  # drawing: ink strokes (points, width, seed, options) and at most one coral dab
 "drop": ([([(51, 14), (43, 31), (29, 50), (27, 66), (37, 81), (54, 84), (69, 74), (72, 58), (64, 41), (55, 25)], 6.4, 1, {})], (58, 62, 9)),
 "in": ([([(50, 8), (43, 21), (34, 34), (35, 46), (47, 54), (60, 49), (64, 37), (58, 23), (53, 14)], 5.6, 2, {}), (arc(50, 74, 38, 9, 200, 520, 12), 4.6, 3, {"tail": .5}), (arc(50, 73, 17, 3.6, 170, 400, 8), 3.6, 4, {})], (52, 38, 7)),
 "cloud": ([([(16, 69), (12, 57), (22, 47), (31, 48), (33, 33), (48, 24), (61, 31), (64, 41), (77, 38), (88, 50), (83, 64), (70, 69)], 6.6, 5, {}), ([(27, 71), (45, 73), (58, 72)], 4.4, 6, {})], (72, 27, 9)),
 "swift": ([([(6, 38), (22, 31), (38, 36), (49, 49), (56, 36), (72, 24), (93, 20)], 7.2, 7, {"lead": .3, "tail": .4, "heavy": .5}), ([(58, 40), (49, 52), (40, 64), (30, 76)], 6.4, 8, {"tail": .45}), ([(43, 60), (41, 71), (42, 81)], 3.8, 9, {"tail": .6})], (76, 58, 8)),
 "swap": ([([(12, 41), (30, 27), (52, 23), (74, 31), (87, 43)], 6.4, 10, {"lead": .3, "tail": .12}), ([(74, 47), (88, 45), (89, 29)], 5, 11, {}), ([(88, 60), (70, 74), (48, 78), (26, 70), (13, 58)], 6.4, 12, {"lead": .3, "tail": .12}), ([(26, 53), (12, 56), (12, 72)], 5, 13, {})], (50, 51, 8)),
 "scale": ([([(12, 42), (34, 37), (52, 34), (70, 30), (89, 25)], 6, 14, {"lead": .2}), ([(50, 35), (50, 55), (51, 80)], 5.4, 15, {"tail": .1}), ([(33, 83), (50, 81), (69, 84)], 5, 16, {}), (arc(17, 53, 8.5, 9.5, -80, 262, 10), 4.4, 17, {"tail": .2})], (86, 38, 10)),
 "umbrella": ([([(10, 54), (16, 34), (33, 21), (51, 18), (70, 22), (86, 36), (91, 54)], 6.6, 18, {}), ([(10, 54), (22, 47), (34, 55), (49, 47), (64, 55), (78, 47), (90, 54)], 4, 19, {}), ([(50, 48), (51, 66), (50, 82), (43, 89), (35, 83)], 5, 20, {"tail": .3})], (68, 37, 7)),
 "book": ([([(50, 31), (38, 22), (22, 21), (10, 26), (10, 74), (24, 70), (39, 72), (50, 80)], 5.6, 21, {"tail": .16}), ([(50, 31), (62, 22), (78, 21), (90, 26), (90, 74), (76, 70), (61, 72), (50, 80)], 5.6, 22, {"tail": .16}), ([(50, 34), (51, 55), (50, 76)], 3.8, 23, {})], (72, 42, 7)),
 "say": ([([(29, 84), (33, 70), (17, 60), (13, 43), (24, 25), (47, 18), (71, 21), (87, 36), (85, 55), (69, 68), (48, 69), (30, 83)], 6, 24, {"tail": .2})], (50, 44, 8)),
 "storm": ([([(17, 55), (11, 43), (23, 33), (33, 35), (39, 20), (56, 15), (68, 24), (70, 32), (84, 32), (90, 44), (81, 55)], 6.4, 25, {}), ([(56, 45), (43, 63), (56, 63), (43, 88)], 6, 26, {"lead": .2, "tail": .5})], (72, 74, 7)),
 "home": ([(arc(50, 59, 25, 26, 188, 352, 11), 6, 27, {}), ([(5, 64), (26, 61), (48, 63), (71, 61), (95, 63)], 6.6, 28, {"tail": .4}), ([(26, 76), (48, 78), (72, 75)], 4.6, 29, {"tail": .5}), ([(50, 14), (50, 22)], 4.2, 30, {}), ([(20, 27), (26, 33)], 4.2, 31, {}), ([(80, 26), (74, 33)], 4.2, 32, {})], (50, 51, 13)),
 "moon": ([([(63, 13), (39, 21), (27, 42), (32, 66), (52, 82), (76, 79)], 6.6, 33, {"tail": .3}), ([(63, 13), (54, 30), (54, 49), (63, 67), (76, 79)], 5, 34, {"tail": .2})], (78, 34, 5)),
}
ink = {}
for k, (st, dot) in INK.items():
    ink[k] = (f'<path class="dab" d="{dab(*dot, 90 + len(k))}"/>' if dot else "") + "".join(f'<path d="{stroke(p, w, s, **o)}"/>' for p, w, s, o in st)
(OUT / "ink.json").write_text(json.dumps(ink)); print("ink", len(json.dumps(ink)) // 1024, "KB", {k: len(v) for k, v in ink.items()})

under = stroke([(4, 9), (120, 6.4), (260, 8.6), (420, 6.2), (596, 8)], 7.5, 41, lead=.03, tail=.22, heavy=.3, floor=.3)
(OUT / "stroke.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 16" preserveAspectRatio="none"><path d="{under}"/></svg>')

def paint(name, size, top, low, streak, seed):  # a disc laid down in flat, slightly tilted pulls of a wide brush
    S = 3; n = size * S; g = np.random.default_rng(seed); y, x = np.mgrid[0:n, 0:n] / n - .5; a = math.radians(-9); u, v = x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)
    line = nd.gaussian_filter1d(g.normal(0, 1, 4000), 5); line /= np.abs(line).max(); hair = nd.gaussian_filter1d(g.normal(0, 1, 4000), 1.3); hair /= np.abs(hair).max()
    along = nd.zoom(g.normal(0, 1, (40, 9)), (n / 40, n / 9), order=3)[:n, :n]; along /= np.abs(along).max(); idx = np.clip(((v + .5) * 3999), 0, 3999).astype(int); L, H = line[idx], hair[idx]
    r = np.hypot(x * 1.0, y * 1.02); edge = .43 + .012 * L + .016 * H * np.clip(np.abs(u) / .3, 0, 1) + .008 * along; cover = np.clip((edge - r) / .006, 0, 1)
    dry = np.clip((H * .8 + along * .75 + (u - .12) * 2.1 - .74) * 5, 0, 1) * np.clip((r - .2) / .1, 0, 1); cover *= 1 - dry * .82  # the brush runs out towards the right edge
    t = np.clip(v + .5 + .10 * L + .06 * along, 0, 1)[..., None]; c = np.array(top) * (1 - t) + np.array(low) * t; c = c + (np.array(streak) - c) * (np.clip(H * .9 + along * .35, 0, 1) * .42)[..., None]; c -= (np.clip(-L * .8 - .1, 0, 1) * 16)[..., None]
    im = Image.fromarray(np.dstack([np.clip(c, 0, 255), cover * 255]).astype(np.uint8), "RGBA").resize((size, size), Image.LANCZOS); im.save(OUT / f"{name}.webp", quality=84, method=6, alpha_quality=88); print(name, (OUT / f"{name}.webp").stat().st_size // 1024, "KB"); return im
sun = paint("sun", 300, (255, 176, 92), (255, 104, 82), (255, 214, 140), 8); paint("moon", 300, (244, 246, 255), (196, 206, 240), (255, 255, 255), 5)

mark = stroke([(4, 74), (24, 70), (50, 73.5), (74, 70), (97, 73)], 9, 51, lead=.08, tail=.32); ball = dab(50, 43, 24.5, 6)
(OUT / "mark.svg").write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="{CORAL}" d="{ball}"/><path fill="#1b2150" d="{mark}"/><style>@media(prefers-color-scheme:dark){{path+path{{fill:#fff}}}}</style></svg>')
print("mark", (OUT / "mark.svg").stat().st_size)
