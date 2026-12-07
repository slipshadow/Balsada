"""
Builds the 48 "cat cover" themes from the user's chat-screen designs
(Balsada-cat-cover-themes/final/NN.png; their six-tab sheets are in tab-sheets/NN.png).

Every design has the app's own layout (rail, banner over the chat, notes pane), so each theme is
its banner art cropped straight from the design, the working Call button laid over the painted one
(designs without one get a plain round Call button), and a palette sampled from the same image.
Tab pages show the same art as a band with the page title under it, as on the tab sheets.

Coordinates are pixels on each design image. Rerun after changing SPEC:
    python scripts/gen_covers.py
"""
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
# Design-tool folders, only needed to rebuild the theme art. Override with environment variables.
ART_DIR = Path(os.environ.get("BALSADA_ART_DIR") or Path.home() / "Downloads" / "Codex")
SRC = ART_DIR / 'Balsada-cat-cover-themes' / 'final'
SHALLOW_COVERS = ART_DIR / 'Balsada-banner-screen-mockups' / 'cat-cover'
OUT = ROOT / 'src' / 'theme-art' / 'covers'
CSS = ROOT / 'src' / 'theme-art' / 'cover-themes.css'
TS = ROOT / 'src' / 'theme-art' / 'coverThemes.ts'
MOCK_W = 1672  # rail widths are stored in these units, like the other mockup themes

# num: (id, name, rail x, banner bottom y, banner right x, call (cx, cy, r) or None)
SPEC = {
    1: ('orbit', 'Orbit of Softforms', 260, 226, 1261, (1060, 126, 64)),
    2: ('library-slip', 'Library Slip', 246, 181, 1157, (1084, 114, 50)),
    3: ('woven-rug', 'Woven Rug', 230, 192, 1723, (1196, 100, 58)),
    4: ('sunburst', 'Sunburst Frame', 271, 237, 1723, (1236, 120, 56)),
    5: ('dream-map', 'Dream Map', 234, 237, 1208, (1150, 174, 50)),
    6: ('today-gently', 'Today, Gently', 228, 185, 1109, (910, 114, 40)),
    7: ('coat-index', 'Coat Index', 236, 236, 1723, (1380, 172, 48)),
    8: ('cardboard-den', 'Cardboard Den', 230, 310, 1247, (1174, 124, 50)),
    9: ('quilt-fort', 'Quilt Fort', 230, 222, 1394, (1336, 96, 48)),
    10: ('brush-paw', 'Brush & Paw', 230, 228, 1200, (1124, 136, 52)),
    11: ('cat-deli', 'Cat Deli', 230, 344, 1272, None),
    12: ('yarn-tangle', 'Yarn Tangle', 230, 322, 1723, (970, 270, 44)),
    13: ('card-catalog', 'Card Catalog', 230, 206, 1190, (964, 96, 50)),
    14: ('plant-nook', 'Plant Nook', 224, 352, 1165, (1104, 104, 46)),
    15: ('lost-sock', 'Lost-Sock Case', 236, 242, 1290, None),
    16: ('clay-studio', 'Clay Studio', 236, 237, 1253, (1170, 130, 46)),
    17: ('cat-index', 'The Cat Index', 230, 380, 1280, None),
    18: ('fragment-map', 'Fragment Map', 230, 266, 1122, (1032, 200, 52)),
    19: ('curiosity-cabinet', 'Curiosity Cabinet', 230, 268, 1250, None),
    20: ('hideaway', 'Hideaway', 230, 190, 1071, (900, 96, 44)),
    21: ('woodcut', 'Woodcut', 230, 246, 1166, (656, 136, 44)),
    22: ('hopscotch', 'Pawprint Hopscotch', 230, 280, 1212, (1148, 96, 48)),
    23: ('repair-bench', 'Tiny Repair Bench', 230, 377, 1211, None),
    24: ('good-question', 'A Very Good Question', 230, 337, 1135, (1076, 170, 40)),
    25: ('side-b', 'Side B Records', 236, 221, 1134, None),
    26: ('whiskerframe', 'Whiskerframe', 231, 227, 1133, (1042, 116, 48)),
    27: ('big-button', 'The Big Button', 232, 300, 1174, None),
    28: ('endless-receipt', 'Endless Receipt', 230, 236, 1200, (1136, 120, 40)),
    29: ('freshly-brushed', 'Freshly Brushed', 230, 383, 1190, None),
    30: ('long-noodle', 'The Very Long Noodle', 230, 306, 1262, (1190, 200, 58)),
    31: ('cinema-seats', 'Cinema Seats', 250, 272, 1723, (1616, 80, 60)),
    32: ('peekaboo', 'Peekaboo', 230, 222, 1107, (590, 90, 48)),
    33: ('missing-pastry', 'One Pastry Missing', 236, 302, 1110, (1040, 54, 46)),
    34: ('soft-dough', 'Soft Dough', 230, 278, 1127, None),
    35: ('lounge', 'The Lounge Edition', 230, 370, 1227, (1150, 300, 48)),
    36: ('small-sound', 'A Small Sound', 230, 304, 1141, None),
    37: ('tape-measure', 'Tape Measure', 230, 246, 1100, (1024, 130, 46)),
    38: ('umbrella', 'Under One Umbrella', 230, 254, 1188, (1110, 190, 44)),
    39: ('big-stretch', 'The Big Stretch', 230, 284, 1210, (1136, 164, 52)),
    41: ('seam', 'Through the Seam', 230, 326, 1153, None),
    42: ('key-cabinet', 'Key Cabinet', 230, 328, 1280, None),
    43: ('many-doors', 'Many Doors', 230, 238, 1140, (1066, 150, 44)),
    44: ('rolling-ball', 'Rolling Ball', 230, 320, 1262, (1186, 110, 48)),
    45: ('big-pause', 'The Big Pause', 230, 194, 1072, (882, 90, 40)),
    46: ('sneeze', 'Dramatic Sneeze', 230, 271, 1170, None),
    47: ('final-nudge', 'The Final Nudge', 230, 361, 1228, None),
    48: ('purr-line', 'The Purr Line', 230, 307, 1075, None),
    49: ('zoomies', 'Zoomies', 250, 308, 1672, None),
}
# Banners never take more than this share of the window (feedback: tall headers left room for few messages).
CAP = 0.22
TAB_CAP = 0.16
NUM_BASE = 100  # picker number = 100 + design number (#101 is final/01.png)


def load(path):
    s = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                   'stream=width,height', '-of', 'json', str(path)],
                                  capture_output=True, text=True, check=True).stdout)['streams'][0]
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(s['height'], s['width'], 3).astype(np.float32)


def crop(src, rect, out):
    x0, y0, x1, y1 = rect
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(src), '-vf', f'crop={x1 - x0}:{y1 - y0}:{x0}:{y0}',
                    '-c:v', 'libwebp', '-quality', '90', str(out)], check=True)


def hexc(c):
    return '#%02x%02x%02x' % tuple(int(round(v)) for v in c)


def lum(c):
    def ch(v):
        v = v / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(float(x)) for x in c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def region(a, x0, y0, x1, y1):
    return a[int(y0):int(y1), int(x0):int(x1)].reshape(-1, 3)


def palette(a, rail, bottom, right):
    h, w = a.shape[:2]
    rail_c = np.median(region(a, 8, h * 0.62, rail - 8, h * 0.7), axis=0)
    bg = np.median(region(a, rail + 30, bottom + 40, min(right, w) - 30, h * 0.8), axis=0)
    band = np.median(region(a, rail, 0, right, bottom), axis=0)
    # the active "Chat" pill is the most saturated colour in the top of the rail
    px = region(a, 6, h * 0.1, rail - 6, h * 0.26)
    sat = px.max(axis=1) - px.min(axis=1)
    top = px[sat >= np.percentile(sat, 85)]
    accent = np.median(top, axis=0) if len(top) else np.array([185, 96, 61])
    if (accent.max() - accent.min()) < 50:
        accent = np.array([185, 96, 61])
    return rail_c, bg, band, accent


def edge_colours(src, rect):
    """Average colour of the art's outer left and right edges, to fill the space beside the art."""
    x0, y0, x1, y1 = rect
    out = []
    for ex in (x0 + 2, x1 - 8):
        px = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(src), '-vf',
                             f'crop=6:{y1 - y0}:{ex}:{y0},scale=1:1:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                            capture_output=True, check=True).stdout
        out.append('#%02x%02x%02x' % tuple(px[:3]))
    return out


def U(n):
    return f'calc(var(--u) * {n})'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.iterdir():
        f.unlink()
    css = ['/* GENERATED by scripts/gen_covers.py: the 48 cat-cover themes, each with its own design\'s banner art. */']
    seeds, rails = [], {}
    ids = [s[0] for s in SPEC.values()]
    with_call = []
    without_call = []
    for num, (tid, name, bx0, by1, bx1, call) in SPEC.items():
        src = SRC / f'{num:02d}.png'
        a = load(src)
        h, w = a.shape[:2]
        bx1 = min(bx1, w)
        bw, bh = bx1 - bx0, by1
        T = f".muse-app[data-theme='{tid}']"

        wide_src = SHALLOW_COVERS / f'{num:02d}-{tid}.png'
        if wide_src.exists():
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(wide_src),
                            '-c:v', 'libwebp', '-quality', '90', str(OUT / f'{tid}.webp')], check=True)
            without_call.append(tid)
            tab_h = "min(calc(var(--cw) * 224 / 1408), 18vh)"
            block = f"""
/* #{NUM_BASE + num} {name} (cat-cover/{num:02d}-{tid}.png — 1408x224 full-width shallow) */
{T} .chat-banner {{
  height: min(calc(100cqw * 224 / 1408), 24vh) !important;
  background: url('./covers/{tid}.webp') center center / cover no-repeat !important;
}}
{T} .tab-page .tab-banner {{
  height: calc({tab_h} + 92px) !important; padding: {tab_h} 40px 0 40px !important;
  background: url('./covers/{tid}.webp') center top / 100% {tab_h} no-repeat, var(--bg) !important;
}}"""
        else:
            crop(src, [bx0, 0, bx1, by1], OUT / f'{tid}.webp')
            if call:
                with_call.append(tid)
            else:
                without_call.append(tid)
            art = f"url('./covers/{tid}.webp') center top / auto {U(bh)} no-repeat, var(--banner-bg)"
            block = f"""
/* #{NUM_BASE + num} {name} (final/{num:02d}.png) */
{T} .chat-banner {{
  --u: min(calc(100vh / {h}), calc(100cqw / {bw}), calc(100vh * {CAP} / {bh}));
  height: {U(bh)} !important;
  background: {art} !important;
}}
{T} .tab-page .tab-banner {{
  --u: min(calc(100vh / {h} * 0.8), calc(var(--cw) / {bw}), calc(100vh * {TAB_CAP} / {bh}));
  height: calc({U(bh)} + 92px) !important; padding: {U(bh)} 40px 0 40px !important;
  background: {art}, var(--bg) !important;
}}"""
            if call:
                cx, cy, r = call
                crop(src, [cx - r, cy - r, cx + r, cy + r], OUT / f'{tid}-call.webp')
                block += f"""
{T} .banner-call {{
  left: calc(50% - {U(bw / 2)} + {U(cx - r - bx0)}); right: auto; top: {U(cy - r)}; width: {U(2 * r)};
  background: url('./covers/{tid}-call.webp') center / 100% 100% no-repeat !important;
}}"""
        css.append(block)

        rail_c, bg, band, accent = palette(a, bx0, by1, bx1)
        dark = lum(bg) < 0.2
        text = '#f6e7d4' if dark else '#2c1b12'
        muted = '#d2b597' if dark else '#6b5444'
        band_ink = '#fbefe0' if lum(band) < 0.3 else '#2c1b12'
        seeds.append(
            f"  {{ num: {NUM_BASE + num}, id: '{tid}', name: {json.dumps(name)}, dark: {str(dark).lower()}, layout: 'banner', motif: 'none',\n"
            f"    rail: '{hexc(rail_c)}', bg: '{hexc(bg)}', text: '{text}', muted: '{muted}', accent: '{hexc(accent)}',\n"
            f"    bannerBg: '{hexc(band)}', bannerInk: '{band_ink}', wave: '{hexc(accent)}', disc: '{hexc(accent)}', "
            f"callBg: '{hexc(accent)}', callInk: '#fff4e6' }},")
        rails[tid] = round(bx0 * MOCK_W / w)
        print(f'#{num:02d} {tid}: dark={dark} accent={hexc(accent)}')

    A = ".muse-app:is(" + ', '.join(f"[data-theme='{i}']" for i in ids) + ")"
    C_block = ""
    if with_call:
        C = ".muse-app:is(" + ', '.join(f"[data-theme='{i}']" for i in with_call) + ")"
        C_block = f"""
/* Designs with a painted Call button: the working one sits exactly over it. */
{C} .banner-call {{
  position: absolute; z-index: 6; margin: 0; padding: 0; min-width: 0; aspect-ratio: 1; height: auto;
  border: 0; border-radius: 50%; box-shadow: none; color: transparent;
}}
{C} .banner-call > * {{ opacity: 0; }}"""
    N = ".muse-app:is(" + ', '.join(f"[data-theme='{i}']" for i in without_call) + ")"
    css.append(f"""
/* ---------- Shared for every cover theme ---------- */
{A} {{ --ch: 100vh; }}
{A} .chat-banner {{
  display: block; position: relative; isolation: auto; overflow: visible; z-index: 5;
  min-height: 0; aspect-ratio: auto; flex: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none;
}}
{A} .chat-banner::before, {A} .chat-banner::after {{ display: none; }}
{A} .muse-stream, {A} .muse-composer-wrap {{ margin: 0 !important; border-radius: 0 !important; clip-path: none; }}
{A} .muse-stream {{ padding-top: 22px; }}
{A} .win-strip {{
  position: absolute; top: 0; left: 0; right: 0; z-index: 60; height: 26px;
  background: transparent !important; justify-content: flex-end; pointer-events: none;
}}
{A} .win-strip-left {{ display: none; }}
{A} .win-strip-controls {{
  pointer-events: auto; opacity: 0; transition: opacity 0.15s ease;
  background: rgba(24, 14, 10, 0.72); border-radius: 0 0 0 10px; padding: 2px 4px; --muted: #f6e2cb; --text: #fff;
}}
{A} .win-strip-controls:hover, {A} .win-strip-controls:focus-within {{ opacity: 1; }}
{A} .banner-sky, {A} .banner-front, {A} .banner-portrait, {A} .banner-name, {A} .banner-presence {{ display: none !important; }}
{A} .banner-title {{
  position: absolute; z-index: 7; right: 10px; top: 8px; left: auto; bottom: auto;
  margin: 0 !important; padding: 0 !important; background: none !important; width: auto; max-width: none; transform: none;
}}
{A} .banner-title::before, {A} .banner-title::after {{ display: none !important; }}
{A} .banner-tools {{ margin: 0 !important; gap: 4px; flex-wrap: nowrap; }}
{A} .banner-tools button {{
  height: 24px; padding: 0 8px; font-size: 11px; opacity: 0.82;
  background: rgba(30, 18, 12, 0.55) !important; color: #f6e2cb !important; border: 1px solid rgba(246, 226, 203, 0.35) !important;
}}
{A} .banner-tools button:hover {{ opacity: 1; }}
{A} .banner-call {{ outline: none; }}
{A} .banner-call:hover {{ filter: brightness(1.07); }}
{A} .banner-call:focus-visible {{ outline: 3px solid #f6e2cb; outline-offset: 3px; }}
{A} .banner-call--live {{ background: #9c3b26 !important; color: #fff !important; }}
{A} .banner-call--live > * {{ opacity: 1 !important; }}
{C_block}

/* Designs without one: a round Call button at the bottom right of the art. */
{N} .banner-call {{
  position: absolute; z-index: 6; right: 16px; bottom: 12px; top: auto; left: auto; margin: 0;
  width: 46px; height: 46px; min-width: 0; padding: 0; border-radius: 50%; display: grid; place-items: center;
  background: var(--accent-solid) !important; color: var(--on-accent) !important; border: 2px solid rgba(255, 244, 230, 0.7);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
}}
{N} .banner-call > span {{ display: none; }}

/* Tab pages: the design's art as a band, with the page title on the page under it (as on the tab sheets). */
{A} .tab-page .tab-banner {{ align-items: center; gap: 18px; border: 0; border-radius: 0; box-shadow: none; }}
{A} .tab-page .tab-banner .banner-sky, {A} .tab-page .tab-banner .banner-front,
{A} .tab-page .tab-portrait, {A} .tab-page .tab-banner-dash {{ display: none !important; }}
{A} .tab-page .tab-banner-text {{ flex-direction: row; align-items: baseline; gap: 16px; }}
{A} .tab-page .tab-banner-title {{ font-size: 38px; font-style: normal; color: var(--text); letter-spacing: 0; }}
{A} .tab-page .tab-banner-tag {{ color: var(--muted); font-size: 12px; }}
{A} .tab-page .tab-banner-action {{ margin-top: 0; align-self: center; height: 44px; font-size: 16px;
  background: var(--accent-solid); color: var(--on-accent); }}
""")
    CSS.write_text('\n'.join(css), encoding='utf-8', newline='\n')
    body = ''.join(f"  '{k}': {v},\n" for k, v in rails.items())
    TS.write_text(
        "// GENERATED by scripts/gen_covers.py: the 48 cat-cover themes (Balsada-cat-cover-themes/final).\n"
        "import type { ThemeSeed } from '../themes';\n\n"
        f"export const COVER_RAIL: Record<string, number> = {{\n{body}}};\n\n"
        "export const COVER_SEEDS: ThemeSeed[] = [\n" + '\n'.join(seeds) + "\n];\n",
        encoding='utf-8', newline='\n')
    print('wrote', CSS, TS, 'and', len(list(OUT.iterdir())), 'images')


if __name__ == '__main__':
    main()
