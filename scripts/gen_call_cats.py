"""Cut the headphone cats out of the user's call-screen mockups (design-drafts/call-themes-2026-12-05).

Three looks: 'light' (15.png, blue headphones), 'dark' (16.png), 'notebook' (17.png, the scrapbook theme).
The background around each cat (glow, rings, card) is removed by flooding inward from the edge of a
circle until the cat's outline stops it; the app draws the glow and rings itself in the theme's colours.
Writes src/theme-art/call/{look}-cat.webp (enlarged x3 with Lanczos, like the sheet art).
"""
import subprocess
from collections import deque
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'design-drafts' / 'call-themes-2026-12-05'
OUT = ROOT / 'src' / 'theme-art' / 'call'
SCALE = 3

# look -> (mockup, centre x, centre y, radius) in mockup pixels; background is light or dark
CATS = {
    'light': ('15.png', 704, 252, 112, 'light'),
    'dark': ('16.png', 695, 258, 92, 'dark'),
    'notebook': ('17.png', 704, 262, 92, 'light'),
}


def load(path):
    info = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                           '-of', 'csv=p=0', str(path)], capture_output=True, text=True, check=True).stdout
    w, h = (int(v) for v in info.strip().split(',')[:2])
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(h, w, 3).copy()


def cutout(img, cx, cy, r, bg):
    t = img[cy - r:cy + r, cx - r:cx + r].astype(float) / 255
    n = 2 * r
    lum = 0.2126 * t[..., 0] + 0.7152 * t[..., 1] + 0.0722 * t[..., 2]
    sat = t.max(axis=2) - t.min(axis=2)
    if bg == 'light':
        passable = lum > 0.55  # glow, paper and rings are light; the cat's outline is dark brown
    else:
        passable = (lum < 0.42) & (sat < 0.3)  # dark card and faint rings; the cat is light or saturated
    yy, xx = np.mgrid[0:n, 0:n]
    d = np.hypot(xx - r + 0.5, yy - r + 0.5)

    def flood(passable, seeds):
        reached = np.zeros((n, n), bool)
        q = deque()
        for y, x in zip(*np.nonzero(seeds & passable)):
            reached[y, x] = True
            q.append((y, x))
        while q:
            y, x = q.popleft()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                a, b = y + dy, x + dx
                if 0 <= a < n and 0 <= b < n and not reached[a, b] and passable[a, b]:
                    reached[a, b] = True
                    q.append((a, b))
        return reached

    def grow(m, k):
        for _ in range(k):
            g = m.copy()
            g[1:] |= m[:-1]; g[:-1] |= m[1:]; g[:, 1:] |= m[:, :-1]; g[:, :-1] |= m[:, 1:]
            m = g
        return m

    edge = d >= r - 2
    if bg == 'light':
        # glow, paper and rings are light; the cat's dark brown outline stops the flood
        cat = ~flood(lum > 0.55, edge)
    else:
        # The headband is as dark as the card and the card glows warmer toward the cat, so cutting it
        # out leaves debris. On a dark card a feathered disc of the mockup's own card is invisible:
        # keep everything inside the rings (radius 80+) and fade out its last 14 px.
        alpha = np.clip((72 - d) / 14, 0, 1)
        # plus the tail, which reaches past the disc: the cat's light or red fill, grown by its outline
        body = (lum > 0.45) | (sat > 0.3)
        body = flood(body, body & (d < 60))  # only the pieces joined to the cat
        body = grow(body, 3) & (d < r - 3)
        alpha = np.maximum(alpha, body.astype(float))
        ys, xs = np.nonzero(alpha > 0)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        return (t[y0:y1, x0:x1] * 255).astype(np.uint8), (alpha[y0:y1, x0:x1] * 255).astype(np.uint8)
    # drop specks (tiny islands of glow the flood could not reach)
    alpha = cat.astype(float)
    # soften the edge by one pixel
    p = np.pad(alpha, 1, mode='edge')
    alpha = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] + 4 * alpha) / 8
    ys, xs = np.nonzero(alpha > 0.5)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    return (t[y0:y1, x0:x1] * 255).astype(np.uint8), (alpha[y0:y1, x0:x1] * 255).astype(np.uint8)


def save(rgb, alpha, out):
    h, w = rgb.shape[:2]
    rgba = np.dstack([rgb, alpha]).astype(np.uint8)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{w}x{h}', '-i', '-',
                    '-vf', f'scale={w * SCALE}:{h * SCALE}:flags=lanczos,unsharp=5:5:0.6',
                    '-c:v', 'libwebp', '-lossless', '0', '-quality', '92', str(out)], input=rgba.tobytes(), check=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for look, (f, cx, cy, r, bg) in CATS.items():
        rgb, alpha = cutout(load(SRC / f), cx, cy, r, bg)
        save(rgb, alpha, OUT / f'{look}-cat.webp')
        print(look, rgb.shape[1], 'x', rgb.shape[0])


if __name__ == '__main__':
    main()
