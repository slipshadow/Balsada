"""Measure the page design on each colour-theme sheet (design-drafts/user-sheets-2026-12-05).

Each sheet is a grid of app windows; the top-left tile is the Chat page (sheet 4 starts with Search).
From that tile we find: the rail's right edge, the header band (art above the wave), and the cat
portrait circle in the rail. Prints JSON and writes an overlay image to check by eye.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SHEETS = ROOT / 'design-drafts' / 'user-sheets-2026-12-05'
# sheet file -> (theme id, chat tile [x0, y0, x1, y1] in sheet pixels, roughly: window frame included)
TILES = {
    '2.webp': ('tuxedo-nocturne', [8, 8, 510, 338]),
    '3.webp': ('cocoa-atelier', [8, 8, 510, 338]),
    '4.webp': ('gilded-dusk', [6, 56, 510, 498]),
    '5.jpg': ('silver-tide', [2, 6, 418, 280]),
    '6.jpg': ('apothecary', [2, 6, 418, 280]),
    '7.jpg': ('observatory', [2, 6, 418, 280]),
    '8.jpg': ('tortoiseshell-deco', [2, 6, 418, 280]),
    '9.jpg': ('twilight-plum', [2, 6, 418, 280]),
    '10.jpg': ('starry-violet', [2, 6, 418, 280]),
    '11.jpg': ('rosewood-deco', [2, 6, 418, 280]),
}


def load(path):
    info = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                           '-of', 'json', str(path)], capture_output=True, text=True, check=True).stdout
    s = json.loads(info)['streams'][0]
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(s['height'], s['width'], 3).astype(np.int16)


def measure(img, tile):
    x0, y0, x1, y1 = tile
    t = img[y0:y1, x0:x1]
    h, w = t.shape[:2]
    # page colour = most common light colour in the lower-right quarter
    q = t[h // 2:, w // 2:].reshape(-1, 3)
    page = np.median(q, axis=0)
    # rail colour = median of a column 8% in, middle rows
    rail = np.median(t[h // 3: 2 * h // 3, int(w * 0.06)], axis=0)
    # rail right edge: first column (scanning right from 10%) whose middle band is mostly not rail-coloured
    mid = t[h // 2: int(h * 0.9)]
    rail_r = None
    for x in range(int(w * 0.12), int(w * 0.45)):
        col = mid[:, x]
        if (np.abs(col - rail).sum(axis=1) > 60).mean() > 0.85:
            rail_r = x
            break
    # wave: for each column right of the rail, first row from the top that looks like page colour (and stays)
    wave = []
    for x in range(rail_r + 4, w - 4):
        col = t[: h // 2, x]
        near = np.abs(col - page).sum(axis=1) < 45
        y = next((yy for yy in range(4, len(near) - 6) if near[yy:yy + 6].all()), None)
        wave.append(y if y is not None else 0)
    wave = np.array(wave)
    band_bottom = int(np.percentile(wave[wave > 0], 95)) + 3 if (wave > 0).any() else int(h * 0.25)
    # portrait: bounding box of light pixels in the rail between 8% and 40% of the height
    zone = t[int(h * 0.06): int(h * 0.42), 4: rail_r - 4]
    light = np.abs(zone - rail).sum(axis=2) > 90
    ys, xs = np.nonzero(light)
    # biggest roughly-square blob: take rows/cols that have many light pixels
    rows = np.nonzero(light.sum(axis=1) > light.shape[1] * 0.25)[0]
    cols = np.nonzero(light.sum(axis=0) > light.shape[0] * 0.2)[0]
    py0, py1 = int(rows.min()) + int(h * 0.06), int(rows.max()) + int(h * 0.06)
    px0, px1 = int(cols.min()) + 4, int(cols.max()) + 4
    side = max(py1 - py0, px1 - px0)
    cx, cy = (px0 + px1) // 2, (py0 + py1) // 2
    return {
        'tile': tile, 'w': w, 'h': h,
        'page': '#%02x%02x%02x' % tuple(int(v) for v in page),
        'rail': '#%02x%02x%02x' % tuple(int(v) for v in rail),
        'rail_r': rail_r, 'band_bottom': band_bottom,
        'portrait': [cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2],
    }


def main():
    out = {}
    for f, (tid, tile) in TILES.items():
        img = load(SHEETS / f)
        m = measure(img, tile)
        m['sheet'] = f
        out[tid] = m
        print(tid, json.dumps(m))
    dest = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'scripts' / 'sheet_measure.json'
    dest.write_text(json.dumps(out, indent=1))


if __name__ == '__main__':
    main()
