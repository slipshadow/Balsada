"""
Crops each theme's art straight out of its numbered mockup and writes
src/theme-art/mockup-plates.css, which shows that art in the app and lays the
working Call button exactly over the painted one.

Coordinates are pixels on the 1672x941 mockup images. Rerun after changing SPEC:
    python scripts/gen_plates.py
"""
import os
import subprocess
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
# Design-tool folders, only needed to rebuild the theme art. Override with environment variables.
ART_DIR = Path(os.environ.get("BALSADA_ART_DIR") or Path.home() / "Downloads" / "Codex")
MOCKS = ART_DIR / 'Balsada-50-mockups'
SHALLOW_LEGACY = ART_DIR / 'Balsada-banner-screen-mockups' / 'legacy'
INDEX = ROOT / ".impeccable" / "mocks" / "codex-review" / "order.txt"
OUT_DIR = ROOT / "src" / "theme-art" / "plates"
CSS = ROOT / "src" / "theme-art" / "mockup-plates.css"
MOCK_W = 1672
MOCK_H = 941

# kind 'banner': banner = [x0, y0, x1, y1] across the top of the chat column.
# kind 'side-left' / 'side-right': side = portrait panel, header = strip over the
#   messages; full_header=True means the header spans both columns.
# call = circle (cx, cy, r) or rect [x0, y0, x1, y1]; col = optional strip left of messages.
SPEC = {
    33: dict(id='night-moon', kind='banner', banner=[150, 0, 1672, 335], call=(1453, 250, 80)),
    50: dict(id='stardust', kind='banner', banner=[325, 0, 1672, 288], call=(1515, 169, 100), col=[325, 288, 712, 941]),
    47: dict(id='cocoa', kind='banner', banner=[205, 0, 1672, 300], call=(1527, 215, 86)),
    32: dict(id='kilim', kind='banner', banner=[232, 0, 1672, 315], call=(1395, 169, 82)),
    18: dict(id='marquee', kind='banner', banner=[150, 0, 1672, 355], call=(1548, 339, 84)),
    2: dict(id='hearth', kind='banner', banner=[188, 0, 1672, 400], call=(1478, 360, 110)),
    11: dict(id='mid-century', kind='banner', banner=[272, 0, 1672, 290], call=(1540, 145, 96)),
    17: dict(id='ember', kind='banner', banner=[135, 0, 1672, 465], call=(1478, 265, 122)),
    19: dict(id='lofi', kind='banner', banner=[125, 0, 1672, 280], call=(905, 209, 96)),
    28: dict(id='trading-post', kind='banner', banner=[280, 0, 1672, 420], call=(1443, 240, 122)),
    41: dict(id='workshop', kind='banner', banner=[390, 0, 1672, 385], call=(1508, 229, 126)),
    48: dict(id='dune', kind='banner', banner=[190, 0, 1672, 405], call=(1278, 222, 96)),
    4: dict(id='poster', kind='banner', banner=[248, 0, 1672, 315], call=(1540, 154, 114)),
    7: dict(id='vinyl', kind='banner', banner=[200, 0, 1672, 285], call=(1373, 294, 96)),
    9: dict(id='sunrise', kind='banner', banner=[190, 0, 1672, 415], call=(1420, 180, 116)),
    22: dict(id='canyon', kind='banner', banner=[145, 0, 1672, 320], call=(1518, 190, 102)),
    25: dict(id='field-notes', kind='banner', banner=[240, 0, 1672, 370], call=(1140, 324, 86)),
    26: dict(id='sketchbook', kind='banner', banner=[200, 0, 1672, 250], call=(1443, 112, 76)),
    36: dict(id='terrace', kind='banner', banner=[225, 0, 1672, 322], call=(1520, 181, 109)),
    38: dict(id='polaroid', kind='banner', banner=[210, 0, 1672, 370], call=(1548, 244, 96)),
    44: dict(id='morning', kind='banner', banner=[185, 0, 1672, 255], call=(1540, 145, 82)),

    14: dict(id='comic', kind='side-left', side=[236, 0, 690, 941], header=[690, 0, 1672, 180], call=(428, 748, 84)),
    6: dict(id='diner', kind='side-left', side=[133, 0, 530, 941], header=[530, 0, 1672, 135], call=(330, 795, 110)),
    20: dict(id='scrapbook', kind='side-left', side=[105, 0, 530, 941], header=[530, 0, 1672, 170], call=(310, 785, 98)),
    21: dict(id='specimen', kind='side-left', side=[140, 0, 535, 941], header=[535, 0, 1672, 250], call=(342, 594, 74)),
    24: dict(id='linen', kind='side-left', side=[305, 0, 640, 941], header=[640, 0, 1672, 195], call=(473, 637, 70)),
    29: dict(id='almanac', kind='side-left', side=[140, 0, 497, 941], header=[497, 0, 1672, 245], call=(320, 714, 70)),
    37: dict(id='chapter', kind='side-left', side=[138, 0, 498, 941], header=[498, 0, 1672, 200], call=(318, 585, 80)),
    43: dict(id='rooftops', kind='side-left', side=[130, 0, 485, 941], header=[485, 0, 1672, 170], call=(310, 624, 90)),
    45: dict(id='clay', kind='side-left', side=[280, 0, 688, 941], header=[688, 0, 1672, 110], call=(482, 704, 116)),

    12: dict(id='notebook', kind='side-right', full_header=True, side=[1225, 212, 1672, 941], header=[130, 0, 1672, 212], call=(1445, 774, 102)),
    23: dict(id='gazette', kind='side-right', full_header=True, side=[1180, 180, 1672, 941], header=[110, 0, 1672, 180], call=[1268, 773, 1582, 887]),
    34: dict(id='deco', kind='side-right', side=[1195, 0, 1672, 941], header=[148, 0, 1195, 128], call=(1433, 745, 114)),
    42: dict(id='swell', kind='side-right', side=[1110, 0, 1672, 941], header=[140, 0, 1110, 215], call=(1390, 675, 97)),
    # ---- the 16 mockups added 2026-12-05
    8: dict(id='mesa', kind='banner', banner=[256, 0, 1672, 280], call=(1542, 190, 76)),
    10: dict(id='blueprint', kind='banner', banner=[152, 0, 1672, 294], call=(1548, 148, 100)),
    15: dict(id='radio', kind='banner', banner=[266, 0, 1672, 350], call=(1490, 116, 96)),
    16: dict(id='classic', kind='banner', banner=[240, 0, 1672, 275], call=(972, 156, 80)),
    27: dict(id='pebble', kind='banner', banner=[136, 0, 1672, 300], call=(1524, 164, 90)),
    30: dict(id='viaduct', kind='banner', banner=[140, 0, 1672, 280], call=(1548, 140, 84)),
    35: dict(id='hello', kind='banner', banner=[224, 0, 1672, 380], call=(1472, 284, 110)),
    40: dict(id='evening', kind='banner', banner=[114, 0, 1672, 328], call=(1360, 218, 84)),
    49: dict(id='overpass', kind='banner', banner=[188, 0, 1672, 266], call=(1382, 170, 76)),
    1: dict(id='stationery', kind='side-left', side=[104, 0, 476, 941], header=[476, 0, 1672, 170], call=(270, 630, 78)),
    5: dict(id='railway', kind='side-left', side=[220, 0, 550, 941], header=[550, 0, 1672, 200], call=(386, 710, 84)),
    13: dict(id='exhibition', kind='side-left', side=[120, 0, 484, 941], header=[484, 0, 1672, 270], call=(304, 778, 104)),
    31: dict(id='metro', kind='side-left', side=[160, 0, 500, 941], header=[500, 0, 1672, 210], call=(334, 616, 80)),
    39: dict(id='ink-wash', kind='side-left', side=[310, 0, 630, 941], header=[630, 0, 1672, 200], call=(468, 698, 66)),
    46: dict(id='plush', kind='side-left', side=[152, 0, 524, 941], header=[524, 0, 1672, 186], call=(344, 796, 116)),
    3: dict(id='palace', kind='side-right', full_header=True, side=[1180, 130, 1672, 941], header=[136, 0, 1672, 130], call=(1410, 780, 100)),
}


# Stretch-safe slices. Each banner (or header) is cut into a left end and a right end that keep
# their true shape, and a plain middle [x0, x1) that stretches to fill whatever width the window
# and the adjustable rail leave. Found by scripts/plate_slices.py (widest run of columns that all
# match), then checked by eye; KEEP_OUT marks art the finder must not stretch (cats, wordmarks).
# To redo one: python scripts/plate_slices_find.py <theme-id>
MIDS = {
    'stationery': [1554, 1585],
    'hearth': [1607, 1644],
    'palace': [1180, 1220],
    'poster': [1349, 1385],
    'railway': [1620, 1639],
    'diner': [1592, 1626],
    'vinyl': [1604, 1634],
    'mesa': [976, 1034],
    'sunrise': [1633, 1660],
    'blueprint': [1211, 1267],
    'mid-century': [1166, 1225],
    'notebook': [511, 539],
    'exhibition': [1606, 1660],
    'comic': [1546, 1565],
    'radio': [377, 431],
    'classic': [1200, 1274],
    'ember': [1611, 1660],
    'marquee': [525, 565],
    'lofi': [1304, 1365],
    'scrapbook': [1636, 1658],
    'specimen': [1563, 1593],
    'canyon': [1084, 1108],
    'gazette': [1169, 1198],
    'linen': [1590, 1614],
    'field-notes': [1584, 1608],
    'sketchbook': [749, 793],
    'pebble': [640, 693],
    'trading-post': [724, 759],
    'almanac': [1621, 1636],
    'viaduct': [152, 192],
    'metro': [1616, 1657],
    'kilim': [1236, 1265],
    'night-moon': [1254, 1305],
    'deco': [1033, 1057],
    'hello': [1625, 1659],
    'terrace': [906, 938],
    'chapter': [1611, 1660],
    'polaroid': [1430, 1442],
    'ink-wash': [1614, 1645],
    'evening': [1515, 1571],
    'workshop': [402, 425],
    'swell': [623, 667],
    'rooftops': [1613, 1660],
    'morning': [950, 990],
    'clay': [1615, 1660],
    'plush': [1636, 1660],
    'cocoa': [1090, 1159],
    'dune': [1093, 1136],
    'overpass': [860, 900],
    'stardust': [1228, 1271],
}
KEEP_OUT = {
    'hearth': [[780, 0, 1260, 400]],
    'poster': [[880, 0, 1300, 315]],
    'vinyl': [[150, 0, 1500, 285]],
    'hello': [[690, 0, 1260, 380]],
    'workshop': [[440, 0, 860, 385]],
    'evening': [[170, 0, 1200, 328]],
    'polaroid': [[220, 0, 1420, 370]],
    'gazette': [[130, 0, 800, 180]],
}


def mock_file(num):
    names = [l.strip() for l in INDEX.read_text().splitlines() if l.strip()]
    return MOCKS / names[num - 1]


def crop(src, rect, out):
    x0, y0, x1, y1 = rect
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', str(src),
                    '-vf', f'crop={x1 - x0}:{y1 - y0}:{x0}:{y0}',
                    '-c:v', 'libwebp', '-quality', '90', str(out)], check=True)


def rect_of(call):
    if len(call) == 3:
        cx, cy, r = call
        return [cx - r, cy - r, cx + r, cy + r], True
    return list(call), False


def V(n):
    """Mockup pixels as a CSS length that scales with the window height (the mockups are 941 tall)."""
    return f'calc(100vh * {n} / {MOCK_H})'


def U(n):
    """Mockup pixels in the strip's own unit --u: window-height scale, shrunk when the column is too narrow
    for both ends (so the ends never overlap; the whole strip scales down evenly instead)."""
    return f'calc(var(--u) * {n})'


def pct(v):
    return f'{v * 100:.3f}%'


def shallow_legacy_file(num, tid):
    for name in (f'{num:02d}-{tid}.png', f'{tid}.png'):
        p = SHALLOW_LEGACY / name
        if p.exists():
            return p
    return None


def detect_shallow_bounds(path):
    raw = subprocess.check_output(
        ['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    )
    img = np.frombuffer(raw, np.uint8).reshape(MOCK_H, MOCK_W, 3).astype(np.float32)
    mid = img[350:750, 180:270, :].mean(axis=0)
    rx = 180 + int(np.argmax(np.abs(np.diff(mid, axis=0)).sum(axis=1))) + 1
    chat_bg = np.median(img[450:700, 1400:1620, :].reshape(-1, 3), axis=0)
    by = 220
    for y in range(140, 420):
        row = img[y, rx + 20:1650, :]
        if (np.abs(row - chat_bg).mean(axis=1) < 18).mean() >= 0.85:
            ok = True
            for dy in range(1, 7):
                r2 = img[y + dy, rx + 20:1650, :]
                if (np.abs(r2 - chat_bg).mean(axis=1) < 18).mean() < 0.80:
                    ok = False
                    break
            if ok:
                by = y
                break
    return rx, by


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    css = [
        '/* GENERATED by scripts/gen_plates.py: each theme shows its own mockup art,',
        ' * with the working Call button laid cleanly over the banner. Edit SPEC there. */',
        '.muse-app { --cw: calc(100vw - var(--rail-w, 220px)); --ch: calc(100vh - 24px); }',
    ]
    rails = {}
    for num, s in SPEC.items():
        tid = s['id']
        src = mock_file(num)
        T = f".muse-app[data-theme='{tid}']"
        crect, circle = rect_of(s['call'])
        radius = '50%' if circle else '999px'
        call_common = (
            f'  position: absolute; z-index: 6; margin: 0; padding: 0; min-width: 0;\n'
            f'  aspect-ratio: {crect[2] - crect[0]} / {crect[3] - crect[1]}; height: auto;\n'
            f"  background: url('./plates/{tid}-call.webp') center / 100% 100% no-repeat !important;\n"
            f'  border: 0; border-radius: {radius}; outline: none; box-shadow: none; color: transparent;\n'
        )

        # The rail stays user-adjustable; the app starts it at the mockup's own width (src/theme-art/mockupRails.ts).
        if s['kind'] == 'banner':
            shallow_src = shallow_legacy_file(num, tid)
            if shallow_src:
                rx, by = detect_shallow_bounds(shallow_src)
                bx0, by0, bx1, by1 = rx, 0, MOCK_W, by
                bw, bh = bx1 - bx0, by1 - by0
                rails[tid] = bx0
                crop(shallow_src, [bx0, by0, bx1, by1], OUT_DIR / f'{tid}-banner.webp')
                css.append(f"""
/* #{num} {tid}: full-width shallow banner from Balsada-banner-screen-mockups/legacy ({bw}x{bh}) */
{T} .chat-banner {{
  display: block; position: relative; isolation: auto; overflow: visible; z-index: 5;
  height: min(calc(100cqw * {bh} / {bw}), 28vh) !important; min-height: 0; aspect-ratio: auto; flex: none;
  margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none;
  background: url('./plates/{tid}-banner.webp') center center / cover no-repeat !important;
}}
{T} .chat-banner::before, {T} .chat-banner::after {{ display: none; }}
{T} .muse-stream, {T} .muse-composer-wrap {{ margin: 0 !important; border-radius: 0 !important; clip-path: none; }}
{T} .muse-stream {{ padding-top: 22px; }}
{T} .banner-call {{
  position: absolute; z-index: 6; right: 16px; bottom: 12px; top: auto; left: auto; margin: 0;
  width: 46px; height: 46px; min-width: 0; padding: 0; border-radius: 50%; display: grid; place-items: center;
  background: var(--accent-solid) !important; color: var(--on-accent) !important; border: 2px solid rgba(255, 244, 230, 0.7);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
}}
{T} .banner-call > * {{ opacity: 1 !important; }}
{T} .banner-call > span {{ display: none; }}""")
            else:
                rails[tid] = s['banner'][0]
                crop(src, crect, OUT_DIR / f'{tid}-call.webp')
                bx0, by0, bx1, by1 = s['banner']
                bw, bh = bx1 - bx0, by1 - by0
                crop(src, [bx0, by0, bx1, by1], OUT_DIR / f'{tid}-banner.webp')
                b_u = f'min(calc(100vh / {MOCK_H}), calc(100cqw / {bw}), calc(100vh * 0.22 / {bh}))'
                call_left = f'calc(50% - calc(var(--u) * {bw / 2:.1f}) + calc(var(--u) * {crect[0] - bx0}))'
                css.append(f"""
/* #{num} {tid}: fallback banner */
{T} .chat-banner {{
  display: block; position: relative; isolation: auto; overflow: visible; z-index: 5;
  --u: {b_u};
  height: {U(bh)} !important; min-height: 0; aspect-ratio: auto; flex: none;
  margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none;
  background: url('./plates/{tid}-banner.webp') center center / cover no-repeat !important;
}}
{T} .chat-banner::before, {T} .chat-banner::after {{ display: none; }}
{T} .muse-stream, {T} .muse-composer-wrap {{ margin: 0 !important; border-radius: 0 !important; clip-path: none; }}
{T} .muse-stream {{ padding-top: 22px; }}
{T} .banner-call {{
{call_common}  left: {call_left}; right: auto; top: {U(crect[1] - by0)}; width: {U(crect[2] - crect[0])};
}}""")
            if 'col' in s:
                cx0, cy0, cx1, cy1 = s['col']
                crop(src, s['col'], OUT_DIR / f'{tid}-col.webp')
                col_u = f'min(calc(100vh / {MOCK_H}), calc(100cqw / {bw}), calc(100vh * 0.22 / {bh}))'
                css.append(f"""{T} .muse-chat-col {{ position: relative; }}
{T} .muse-chat-col::before {{
  --col-u: {col_u};
  content: ''; position: absolute; left: 0; top: calc(var(--col-u) * {cy0}); bottom: 0;
  width: calc(var(--col-u) * {cx1 - cx0}); pointer-events: none; z-index: 4;
  background: url('./plates/{tid}-col.webp') left top / 100% 100% no-repeat;
}}
{T} .muse-chat-col::after {{ display: none; }}
{T} .muse-stream {{
  --col-u: {col_u};
  padding-left: calc(var(--col-u) * {cx1 - cx0} + 20px) !important;
  background: var(--card-bg, var(--bg)) !important;
}}
{T} .muse-composer-wrap {{
  --col-u: {col_u};
  padding-left: calc(var(--col-u) * {cx1 - cx0} + 20px) !important;
}}""")
        else:
            rails[tid] = s['side'][0] if s['kind'] == 'side-left' else s['header'][0]
            crop(src, crect, OUT_DIR / f'{tid}-call.webp')
            sx0, sy0, sx1, sy1 = s['side']
            sw, sh = sx1 - sx0, sy1 - sy0
            hx0, hy0, hx1, hy1 = s['header']
            hw, hh = hx1 - hx0, hy1 - hy0
            crop(src, s['side'], OUT_DIR / f'{tid}-side.webp')
            ma, mb = MIDS[tid]
            crop(src, [hx0, hy0, ma, hy1], OUT_DIR / f'{tid}-header-l.webp')
            crop(src, [ma, hy0, mb, hy1], OUT_DIR / f'{tid}-header-m.webp')
            crop(src, [mb, hy0, hx1, hy1], OUT_DIR / f'{tid}-header-r.webp')
            head_bg = (f"url('./plates/{tid}-header-l.webp') left top / auto 100% no-repeat,\n"
                       f"    url('./plates/{tid}-header-r.webp') right top / auto 100% no-repeat,\n"
                       f"    url('./plates/{tid}-header-m.webp') {U(ma - hx0)} top / max(1px, calc(100% - {U((ma - hx0) + (hx1 - mb))})) 100% no-repeat")
            ends = (ma - hx0) + (hx1 - mb)
            left = s['kind'] == 'side-left'
            col_msgs = 2 if left else 1
            if s.get('full_header'):
                head_h = U(hh)
                side_w = f'calc((var(--ch) - {V(hh)}) * {sw} / {sh})'
                header_css = f"""{T} .muse-chat-col {{ --u: min(calc(100vh / {MOCK_H}), calc(var(--cw) / {ends})); position: relative; padding: {head_h} 0 0 !important; }}
{T} .muse-chat-col::before {{
  content: '' !important; position: absolute; left: 0; right: 0; top: 0; height: {head_h};
  padding: 0; margin: 0; border: 0; border-radius: 0; font-size: 0;
  background: {head_bg} !important;
}}"""
            else:
                side_w = f'calc(var(--ch) * {sw} / {sh})'
                header_css = f"""{T} .muse-chat-col::before {{
  content: '' !important; display: block; grid-column: {col_msgs}; grid-row: 1; align-self: start;
  --u: min(calc(100vh / {MOCK_H}), calc((100cqw - var(--side-w)) / {ends}));
  width: 100%; height: {U(hh)} !important; aspect-ratio: auto;
  padding: 0 !important; margin: 0 !important; border: 0 !important; border-radius: 0; transform: none; font-size: 0;
  background: {head_bg} !important;
}}"""
            css.append(f"""
/* #{num} {tid} */
{T} {{ --side-w: {side_w}; }}
{T} .chat-banner {{
  position: relative; overflow: visible; margin: 0 !important; padding: 0 !important;
  border: 0 !important; border-radius: 0 !important; box-shadow: none !important;
  background: url('./plates/{tid}-side.webp') 0 0 / 100% 100% no-repeat !important;
}}
{T} .chat-banner::before, {T} .chat-banner::after {{ display: none !important; }}
{T} .muse-chat-col::after {{ display: none !important; }}
{header_css}
{T} .muse-stream {{ margin: 0 !important; }}
{T} .muse-composer-wrap {{ margin: 0 !important; }}
{T} .banner-call {{
{call_common}  left: {pct((crect[0] - sx0) / sw)}; top: {pct((crect[1] - sy0) / sh)}; width: {pct((crect[2] - crect[0]) / sw)};
}}""")

    # Shared: hide the drawn banner parts, keep the controls usable over the art.
    plated = ', '.join(f".muse-app[data-theme='{s['id']}']" for s in SPEC.values())
    sel = lambda part: ', '.join(f".muse-app[data-theme='{s['id']}'] {part}" for s in SPEC.values())
    css.append(f"""
/* ---------- Shared for every plated theme ---------- */
{plated} {{ --ch: 100vh; }}
{sel('.win-strip')} {{
  position: absolute; top: 0; left: 0; right: 0; z-index: 60; height: 26px;
  background: transparent !important; justify-content: flex-end; pointer-events: none;
}}
{sel('.win-strip-left')} {{ display: none; }}
{sel('.win-strip-controls')} {{
  pointer-events: auto; opacity: 0; transition: opacity 0.15s ease;
  background: rgba(24, 14, 10, 0.72); border-radius: 0 0 0 10px; padding: 2px 4px; --muted: #f6e2cb; --text: #fff;
}}
{sel('.win-strip-controls:hover')}, {sel('.win-strip-controls:focus-within')} {{ opacity: 1; }}
{sel('.banner-sky')}, {sel('.banner-front')}, {sel('.banner-portrait')},
{sel('.banner-name')}, {sel('.banner-presence')} {{ display: none !important; }}
{sel('.banner-call > *')} {{ opacity: 0; }}
{sel('.banner-call:hover')} {{ filter: brightness(1.07); }}
{sel('.banner-call:focus-visible')} {{ outline: 3px solid #f6e2cb; outline-offset: 3px; }}
{sel('.banner-call--live')} {{ background: #9c3b26 !important; color: #fff !important; }}
{sel('.banner-call--live > *')} {{ opacity: 1; }}
{sel('.banner-title')} {{
  position: absolute; z-index: 7; right: 10px; top: 8px; left: auto; bottom: auto;
  margin: 0 !important; padding: 0 !important; background: none !important; width: auto; max-width: none; transform: none;
}}
{sel('.banner-title::before')}, {sel('.banner-title::after')} {{ display: none !important; }}
{sel('.banner-tools')} {{ margin: 0 !important; gap: 4px; flex-wrap: nowrap; }}
{sel('.banner-tools button')} {{
  height: 24px; padding: 0 8px; font-size: 11px; opacity: 0.82;
  background: rgba(30, 18, 12, 0.55) !important; color: #f6e2cb !important; border: 1px solid rgba(246, 226, 203, 0.35) !important;
}}
{sel('.banner-tools button:hover')} {{ opacity: 1; }}
""")
    side_sel = ', '.join(f".muse-app[data-theme='{s['id']}'] .banner-title" for s in SPEC.values() if s['kind'] != 'banner')
    css.append(f"{side_sel} {{ top: auto; bottom: 8px; right: 50%; transform: translateX(50%); }}\n")
    CSS.write_text('\n'.join(css), encoding='utf-8', newline='\n')
    body = ''.join(f"  '{k}': {v},\n" for k, v in rails.items())
    (ROOT / 'src' / 'theme-art' / 'mockupRails.ts').write_text(
        "// GENERATED by scripts/gen_plates.py: each mockup theme's rail width in mockup pixels.\n"
        f'export const MOCKUP_W = {MOCK_W};\n'
        f'export const MOCKUP_RAIL: Record<string, number> = {{\n{body}}};\n', encoding='utf-8', newline='\n')
    print('wrote', CSS, 'and', len(list(OUT_DIR.iterdir())), 'images')


if __name__ == '__main__':
    main()
