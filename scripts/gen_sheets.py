"""
Builds the 10 colour themes from the user's theme sheets (design-drafts/user-sheets-2026-12-05) so the
app looks like the page design on each sheet: cat portrait + "Balsada" + pill menu in the rail, the
painted header band on every page, light companion bubbles with burst marks, coloured user bubbles,
pill composer with a square send button.

Art (header band, portrait, burst marks) is cropped straight from each sheet's Chat tile; colours are
sampled from the same tile. All sheets share one template, so positions are fractions of the tile.

    python scripts/gen_sheets.py
"""
import json
import subprocess
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SHEETS = ROOT / 'design-drafts' / 'user-sheets-2026-12-05'
OUT = ROOT / 'src' / 'theme-art' / 'sheets'
CSS = ROOT / 'src' / 'theme-art' / 'sheet-themes.css'
TS = ROOT / 'src' / 'theme-art' / 'sheetThemes.ts'
SCALE = 3  # sheet tiles are small; art is enlarged with Lanczos + light sharpening

# theme id -> (sheet file, Chat tile [x0, y0, x1, y1] in sheet pixels). Sheet 4 has no Chat tile: Search.
THEMES = {
    'tuxedo-nocturne': ('2.webp', [8, 8, 510, 338]),
    'cocoa-atelier': ('3.webp', [8, 8, 510, 338]),
    'gilded-dusk': ('4.webp', [6, 56, 510, 498]),
    'silver-tide': ('5.jpg', [2, 6, 418, 280]),
    'apothecary': ('6.jpg', [2, 6, 418, 280]),
    'observatory': ('7.jpg', [2, 6, 418, 280]),
    'tortoiseshell-deco': ('8.jpg', [2, 6, 418, 280]),
    'twilight-plum': ('9.jpg', [2, 6, 418, 280]),
    'starry-violet': ('10.jpg', [2, 6, 418, 280]),
    'rosewood-deco': ('11.jpg', [2, 6, 418, 280]),
}
# Template, as fractions of the tile (measured on the gridded tiles).
RAIL_W = 0.235
BAND_H = 0.235
TITLE_BOX = (0.25, 0.06, 0.52, 0.225)
ICON_BOX = (0.83, 0.07, 0.985, 0.205)
PORTRAIT = (0.117, 0.195, 0.064)  # cx, cy (fractions of w, h), radius (fraction of w)
BURST = (0.255, 0.27, 0.335, 0.375)
SAMPLES = {  # (x, y) fractions
    'rail': (0.05, 0.62), 'page': (0.30, 0.45), 'pill': (0.195, 0.39),
    'you': (0.545, 0.45), 'them': (0.355, 0.31), 'send': (0.935, 0.905), 'field': (0.45, 0.905),
}
# Sheet 4's first tile is a squarer Search page, so its template is measured separately (no chat bubbles:
# its accent chip stands in for your bubble and Send, a result card for the companion bubble, the
# portrait for the burst marks).
OVERRIDES = {
    'apothecary': dict(SAMPLES={'rail': (0.05, 0.62), 'page': (0.30, 0.45), 'pill': (0.18, 0.415),
                                'you': (0.91, 0.44), 'them': (0.355, 0.31), 'send': (0.935, 0.905), 'field': (0.45, 0.905)}),
    'gilded-dusk': dict(RAIL_W=0.241, BAND_H=0.22, TITLE_BOX=(0.262, 0.09, 0.55, 0.215), ICON_BOX=(0.82, 0.10, 0.98, 0.205),
                        PORTRAIT=(0.127, 0.159, 0.071), BURST=None,
                        SAMPLES={'rail': (0.05, 0.62), 'page': (0.257, 0.60), 'pill': (0.215, 0.44),
                                 'you': (0.327, 0.38), 'them': (0.586, 0.55), 'send': (0.327, 0.38), 'field': (0.6, 0.28)}),
}
MOCK_W = 1672  # rail defaults are given in the same units as the mockup rails


# Shared layout for every sheet theme. Sizes are measured on the tuxedo Chat tile (502 x 330 sheet px) as
# fractions of the window height (vh) and of the chat column's width (--sw), so the app matches the tile
# at any window size. $A is the theme selector.
SHARED = """
/* ---------- Shared sheet layout ---------- */
$A { --sheet-band-h: calc(100vh * $BAND_H); --sw: calc(100vw - var(--rail-w, 212px)); }
/* The theme's inline palette is replaced by the sheet's, so every page (not just Chat) uses the sheet colours. */
$A {
  --bg: var(--sheet-page) !important; --pane-bg: var(--sheet-page) !important; --text: var(--sheet-ink) !important;
  --muted: color-mix(in srgb, var(--sheet-ink) 62%, var(--sheet-page)) !important;
  --surface: var(--sheet-field) !important; --surface-hover: color-mix(in srgb, var(--sheet-field) 88%, var(--sheet-ink)) !important;
  --border: color-mix(in srgb, var(--sheet-ink) 16%, transparent) !important; --border-strong: color-mix(in srgb, var(--sheet-ink) 28%, transparent) !important;
  --bubble-ai: var(--sheet-them) !important; --pill-bg: var(--sheet-field) !important; --pill-text: var(--sheet-field-ink) !important;
  --chip-bg: var(--sheet-field) !important; --chip-ink: var(--sheet-field-ink) !important;
  --rail-bg: var(--sheet-rail) !important; --rail-active-bg: var(--sheet-pill) !important; --rail-active-ink: var(--sheet-pill-ink) !important;
  --accent-solid: var(--sheet-send) !important; --on-accent: var(--sheet-send-ink) !important;
}

/* The window strip floats over the art; its controls appear on hover (as on the plated themes). */
$A .win-strip { position: absolute; top: 0; left: 0; right: 0; z-index: 60; height: 26px; background: transparent !important; justify-content: flex-end; pointer-events: none; border: 0 !important; }
$A .win-strip-left { display: none; }
$A .win-strip-controls { pointer-events: auto; opacity: 0; transition: opacity 0.15s ease; background: rgba(24, 14, 10, 0.72); border-radius: 0 0 0 10px; padding: 2px 4px; --muted: #f6e2cb; --text: #fff; }
$A .win-strip-controls:hover, $A .win-strip-controls:focus-within { opacity: 1; }
$A .muse-body, $A .muse-main { padding-top: 0 !important; margin-top: 0 !important; }

/* Rail: cat portrait, "Balsada", big pill nav. */
$A .muse-rail { background: var(--sheet-rail) !important; padding-top: calc(100vh * 0.095) !important; border: 0 !important; box-shadow: none !important; }
$A .muse-rail { overflow: hidden !important; }
$A .rail-bottom { margin-top: auto !important; padding: calc(100vh * 0.01) 0 calc(100vh * 0.02) !important; gap: calc(100vh * 0.006) !important; min-height: 0 !important; }
$A .rail-btn--compact { min-height: calc(100vh * 0.05) !important; height: calc(100vh * 0.05) !important; padding: 0 !important; justify-content: center !important; opacity: 0.8; }
$A .rail-btn--compact svg { width: calc(100vh * 0.032) !important; height: calc(100vh * 0.032) !important; }
$A .rail-brand { display: flex !important; flex-direction: column; align-items: center; gap: calc(100vh * 0.022); margin: 0 0 calc(100vh * 0.04) !important; padding: 0 !important; }
$A .rail-brand-mark {
  display: block !important; width: calc(100vh * 0.19); max-width: 72%; aspect-ratio: 1; height: auto !important; border-radius: 50%;
  background: var(--sheet-portrait) center / 100% 100% no-repeat !important; box-shadow: none !important; border: 0 !important;
}
$A .rail-brand-mark::before, $A .rail-brand-mark::after, $A .rail-brand-mark > * { display: none !important; }
$A .rail-brand-name { display: block !important; font: 800 calc(100vh * 0.057)/1 var(--font-display) !important; color: #fff8ee !important; letter-spacing: 0 !important; }
$A .rail-brand-sub, $A .rail-personas, $A .rail-dot { display: none !important; }
$A .rail-group { gap: calc(100vh * 0.008) !important; padding: 0 8% !important; }
$A .rail-btn {
  min-height: calc(100vh * 0.072) !important; height: calc(100vh * 0.072) !important; border-radius: 999px !important;
  padding: 0 0 0 9% !important; gap: calc(100vh * 0.022) !important; justify-content: flex-start !important;
  background: transparent !important; color: #f6eee4 !important; font: 500 calc(100vh * 0.04)/1 var(--font-body) !important;
}
$A .rail-btn-label { font: inherit !important; }
$A .rail-btn svg { width: calc(100vh * 0.044) !important; height: calc(100vh * 0.044) !important; stroke-width: 1.8; }
$A .rail-btn--active { background: linear-gradient(180deg, color-mix(in srgb, var(--sheet-pill) 82%, white), var(--sheet-pill)) !important; color: var(--sheet-pill-ink) !important; font-weight: 700 !important; }
$A .rail-btn:not(.rail-btn--active):hover { background: color-mix(in srgb, var(--sheet-pill) 22%, transparent) !important; }

/* Header band on every page: the sheet's painted art, the page title, bell and gear at the right. */
$A .chat-banner, $A .tab-banner {
  position: relative !important; height: var(--sheet-band-h) !important; min-height: 0 !important; aspect-ratio: auto !important;
  margin: 0 !important; padding: 0 !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important;
  background: var(--sheet-band), var(--sheet-page) !important; overflow: visible; flex: none; display: block !important;
}
$A .chat-banner > svg, $A .tab-banner > svg, $A .banner-portrait, $A .tab-portrait,
$A .banner-presence, $A .tab-banner-tag, $A .tab-banner-dash, $A .chat-banner::before, $A .chat-banner::after { display: none !important; }
$A .banner-title, $A .tab-banner-text { position: static !important; margin: 0 !important; padding: 0 !important; background: none !important; transform: none !important; }
$A .banner-name, $A .tab-banner-title {
  position: absolute !important; left: calc(var(--sw) * 0.046); top: calc(100vh * 0.16); transform: translateY(-50%);
  display: flex !important; align-items: center; gap: 0.32em; margin: 0 !important; white-space: nowrap;
  font: 800 calc(100vh * 0.074)/1 var(--font-display) !important; color: var(--sheet-title-ink) !important; letter-spacing: 0 !important; text-shadow: none !important;
}
$A .banner-name { font-size: 0 !important; }
$A .banner-name::after { content: 'Chat'; font-size: calc(100vh * 0.074); }
$A .banner-name::before, $A .tab-banner-title::before {
  content: ''; display: inline-block; width: 1.05em; height: 1.05em; flex: none; background: currentColor;
  -webkit-mask: var(--sheet-icon, url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7.9 20A9 9 0 1 0 4 16.1L2 22Z'/%3E%3Cpath d='M8 12h.01M12 12h.01M16 12h.01'/%3E%3C/svg%3E")) center / contain no-repeat;
}
$A .banner-name::before { font-size: calc(100vh * 0.074); }
$A .banner-tools {
  position: absolute !important; right: calc(var(--sw) * 0.05 + 100vh * 0.075); top: calc(100vh * 0.14); transform: translateY(-50%);
  display: flex !important; gap: calc(100vh * 0.012); margin: 0 !important; left: auto !important;
}
$A .banner-chip { background: transparent !important; border: 0 !important; box-shadow: none !important; color: var(--sheet-title-ink) !important; font-size: 0 !important; padding: 0 !important; width: calc(100vh * 0.06) !important; height: calc(100vh * 0.06) !important; min-width: 0 !important; display: grid !important; place-items: center; }
$A .banner-chip > *:not(svg) { display: none !important; }
$A .banner-chip svg { width: calc(100vh * 0.05) !important; height: calc(100vh * 0.05) !important; }
$A .banner-call {
  position: absolute !important; right: calc(var(--sw) * 0.05); top: calc(100vh * 0.14); transform: translateY(-50%); left: auto !important;
  width: calc(100vh * 0.065) !important; height: calc(100vh * 0.065) !important; min-width: 0 !important;
  border-radius: 50% !important; background: var(--sheet-send) !important; color: var(--sheet-send-ink) !important; border: 0 !important; box-shadow: none !important; padding: 0 !important;
  display: grid !important; place-items: center;
}
$A .banner-call svg { width: 46% !important; height: 46% !important; }
$A .banner-call > span { display: none !important; }
$A .tab-banner-action {
  position: absolute !important; right: calc(var(--sw) * 0.05); top: calc(var(--sheet-band-h) * 1.02); z-index: 3;
  background: var(--sheet-send) !important; color: var(--sheet-send-ink) !important; border: 0 !important; border-radius: 999px !important;
  font: 700 calc(100vh * 0.034)/1 var(--font-body) !important; padding: calc(100vh * 0.016) calc(100vh * 0.03) !important; box-shadow: none !important;
}

/* Messages: the companion's in a light bubble with burst marks; yours in the theme colour with a tail. */
$A .muse-stream { padding: calc(100vh * 0.025) calc(var(--sw) * 0.05) calc(100vh * 0.01) calc(var(--sw) * 0.03) !important; gap: calc(100vh * 0.014) !important; }
$A .msg-row { display: flex !important; padding: 0 !important; background: none !important; gap: calc(var(--sw) * 0.02) !important; align-items: flex-start !important; max-width: none !important; width: 100% !important; }
$A .msg-row--user { flex-direction: row-reverse !important; }
$A .msg-row--assistant .msg-face {
  display: block !important; width: calc(100vh * 0.096) !important; height: calc(100vh * 0.096) !important; flex: none !important;
  background: var(--sheet-burst) center / contain no-repeat !important; border: 0 !important; box-shadow: none !important; border-radius: 0 !important;
}
$A .msg-row--assistant .msg-face > * { visibility: hidden; }
$A .msg-row--user .msg-face, $A .msg-author, $A .msg-actions { display: none !important; }
$A .msg-body { position: relative; display: flex !important; flex-direction: row; align-items: flex-end; min-width: 0; flex: 1 1 0; max-width: none !important; }
$A .msg-row--user .msg-body { justify-content: flex-end; }
$A .msg-meta { order: 2; margin: 0 0 calc(100vh * -0.045) auto !important; padding: 0 !important; }
$A .msg-row--assistant .msg-body { padding-bottom: calc(100vh * 0.03); }
$A .msg-row--user .msg-meta { position: absolute; right: calc(100vh * 0.03); bottom: calc(100vh * 0.022); margin: 0 !important; z-index: 1; }
$A .msg-row--user .msg-time { color: var(--sheet-you-ink) !important; font-size: calc(100vh * 0.032) !important; }
$A .msg-row--user .msg-card--user { padding-right: calc(100vh * 0.13) !important; }
$A .msg-time { font: 500 calc(100vh * 0.036)/1 var(--font-body) !important; color: var(--text) !important; opacity: 1 !important; }
$A .msg-card--assistant, $A .msg-card--user {
  position: relative; border: 0 !important; box-shadow: none !important; width: fit-content !important; max-width: 72% !important;
  padding: calc(100vh * 0.024) calc(100vh * 0.04) !important; border-radius: calc(100vh * 0.045) !important;
  font: 500 calc(100vh * 0.04)/1.3 var(--font-body) !important;
}
$A .msg-content { font: inherit !important; color: inherit !important; }
$A .msg-card--assistant { background: var(--sheet-them) !important; color: var(--sheet-them-ink) !important; }
$A .msg-card--user { background: var(--sheet-you) !important; color: var(--sheet-you-ink) !important; border-bottom-right-radius: calc(100vh * 0.012) !important; }
$A .msg-card--user::after {
  content: ''; position: absolute; right: calc(100vh * -0.016); bottom: 0; width: calc(100vh * 0.03); height: calc(100vh * 0.026); background: var(--sheet-you);
  clip-path: polygon(0 0, 100% 100%, 0 100%);
}
$A .muse-empty-card { background: var(--sheet-them) !important; color: var(--sheet-them-ink) !important; border: 0 !important; box-shadow: none !important; }

/* Composer: a pill field, and a separate rounded-square button in the theme colour (send, mic or stop). */
$A .muse-composer-wrap { padding: 0 calc(var(--sw) * 0.05 + 100vh * 0.13) calc(100vh * 0.04) calc(var(--sw) * 0.043) !important; background: transparent !important; }
$A .muse-composer-pill {
  position: relative; height: calc(100vh * 0.092) !important; min-height: 0 !important; max-width: none !important; width: 100% !important;
  background: var(--sheet-field) !important; border: 1.5px solid color-mix(in srgb, var(--sheet-field-ink) 20%, transparent) !important;
  border-radius: 999px !important; box-shadow: none !important; padding: 0 calc(100vh * 0.02) 0 calc(100vh * 0.035) !important; overflow: visible !important;
}
$A .composer-field { font: 500 calc(100vh * 0.04)/1 var(--font-body) !important; color: var(--sheet-field-ink) !important; }
$A .composer-field::placeholder { color: color-mix(in srgb, var(--sheet-field-ink) 62%, transparent) !important; }
$A .muse-composer-pill > .composer-circle-btn:first-child { order: 3; background: transparent !important; color: color-mix(in srgb, var(--text) 75%, transparent) !important; border: 0 !important; }
$A .muse-composer-pill > .composer-circle-btn:last-child {
  position: absolute !important; right: calc(100vh * -0.13); top: 0; width: calc(100vh * 0.116) !important; height: 100% !important;
  border-radius: calc(100vh * 0.024) !important; background: linear-gradient(180deg, color-mix(in srgb, var(--sheet-send) 80%, white), var(--sheet-send)) !important;
  color: var(--sheet-send-ink) !important; border: 0 !important; box-shadow: none !important;
}
$A .muse-composer-pill > .composer-circle-btn:last-child svg { width: calc(100vh * 0.05) !important; height: calc(100vh * 0.05) !important; }
"""


def load(path):
    info = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                           '-of', 'json', str(path)], capture_output=True, text=True, check=True).stdout
    s = json.loads(info)['streams'][0]
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(s['height'], s['width'], 3).copy()


def save(arr, out, alpha=None):
    h, w = arr.shape[:2]
    if alpha is not None:
        data = np.dstack([arr, alpha]).astype(np.uint8)
        fmt = 'rgba'
    else:
        data = arr.astype(np.uint8)
        fmt = 'rgb24'
    vf = f'scale={w * SCALE}:{h * SCALE}:flags=lanczos,unsharp=5:5:0.6:5:5:0'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', fmt, '-s', f'{w}x{h}', '-i', '-',
                    '-vf', vf, '-c:v', 'libwebp', '-quality', '92', str(out)], input=data.tobytes(), check=True)


def hexc(c):
    return '#%02x%02x%02x' % tuple(int(v) for v in c)


def lum(c):
    def ch(v):
        v = v / 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(float(x)) for x in c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def ink_on(c):
    """Cream or near-black, whichever reads better on c."""
    return '#fff8ee' if lum(c) < 0.32 else '#1f1a17'


def _median(a, r):
    """Per-channel median over a (2r+1)^2 window (numpy only; the boxes are small)."""
    h, w = a.shape[:2]
    p = np.pad(a, ((r, r), (r, r), (0, 0)), mode='edge')
    stack = np.stack([p[dy:dy + h, dx:dx + w] for dy in range(2 * r + 1) for dx in range(2 * r + 1)])
    return np.median(stack, axis=0)


def fill_box(t, box, side=None, pad=3):
    """Remove baked-in text and icons inside box, keeping the art behind them.

    Only ink is replaced: pixels that stand out from a local median (thin strokes do; the band's wave,
    clouds and stars are broad shapes and mostly don't). Those pixels are then filled by diffusing the
    surrounding art inward, so curves crossing the box carry on instead of turning into streaks.
    """
    h, w = t.shape[:2]
    x0, y0, x1, y1 = int(box[0] * w) - pad, int(box[1] * h) - pad, int(box[2] * w) + pad, int(box[3] * h) + pad
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
    m = 6  # context margin around the box
    X0, Y0, X1, Y1 = max(0, x0 - m), max(0, y0 - m), min(w, x1 + m), min(h, y1 + m)
    reg = t[Y0:Y1, X0:X1].astype(float)
    med = _median(reg, max(4, (y1 - y0) // 4))
    ink = np.abs(reg - med).max(axis=2) > 22
    inside = np.zeros(ink.shape, bool)
    inside[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = True
    ink &= inside
    for _ in range(2):  # dilate to catch anti-aliased edges
        g = ink.copy()
        g[1:] |= ink[:-1]; g[:-1] |= ink[1:]; g[:, 1:] |= ink[:, :-1]; g[:, :-1] |= ink[:, 1:]
        ink = g & inside
    out = reg.copy()
    out[ink] = med[ink]
    for _ in range(150):
        q = np.pad(out, ((1, 1), (1, 1), (0, 0)), mode='edge')
        avg = (q[:-2, 1:-1] + q[2:, 1:-1] + q[1:-1, :-2] + q[1:-1, 2:]) / 4
        out[ink] = avg[ink]
    t[Y0:Y1, X0:X1] = np.clip(out, 0, 255).astype(np.uint8)


def sample(t, fx, fy, r=4):
    """Colour of the surface at (fx, fy), ignoring white glyphs drawn on it (the arrow on Send, text)."""
    h, w = t.shape[:2]
    px = t[max(0, int(fy * h) - r):int(fy * h) + r + 1, max(0, int(fx * w) - r):int(fx * w) + r + 1].reshape(-1, 3).astype(float)
    keep = px[px.min(axis=1) < 232]
    return np.median(keep if len(keep) >= len(px) // 3 else px, axis=0)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    css = ['/* GENERATED by scripts/gen_sheets.py: the 10 colour themes drawn like the user\'s theme sheets. */']
    ids = list(THEMES)
    sel = lambda part: ', '.join(f".muse-app[data-theme='{t}'] {part}" for t in ids)
    rails = {}
    for tid, (sheet, (x0, y0, x1, y1)) in THEMES.items():
        g = dict(RAIL_W=RAIL_W, BAND_H=BAND_H, TITLE_BOX=TITLE_BOX, ICON_BOX=ICON_BOX, PORTRAIT=PORTRAIT,
                 BURST=BURST, SAMPLES=SAMPLES)
        g.update(OVERRIDES.get(tid, {}))
        RW, BH, TB, IB, PO, BU, SA = (g[k] for k in ('RAIL_W', 'BAND_H', 'TITLE_BOX', 'ICON_BOX', 'PORTRAIT', 'BURST', 'SAMPLES'))
        img = load(SHEETS / sheet)
        t = img[y0:y1, x0:x1].copy()
        h, w = t.shape[:2]
        col = {k: sample(t, fx, fy) for k, (fx, fy) in SA.items()}

        # header band: right of the rail, with the baked-in title and icons painted out
        band = t[2:int(BH * h), int(RW * w) + 2: w - 3].copy()
        bh, bw = band.shape[:2]
        rel = lambda b: ((b[0] - RW) / (1 - RW), b[1] / BH, (b[2] - RW) / (1 - RW), min(1.0, b[3] / BH))
        rb = rel(TB)
        behind = band[int(rb[1] * band.shape[0]):int(rb[3] * band.shape[0]), int(rb[0] * band.shape[1]):int(rb[2] * band.shape[1])]
        title_bg = np.median(behind.reshape(-1, 3), axis=0)  # median ignores the thin title strokes
        fill_box(band, rel(TB))
        fill_box(band, rel(IB), side='left')
        # stretch zone: just right of the painted-out title (plain there)
        ma = int(rel(TB)[2] * bw) - 30
        mb = int(rel(TB)[2] * bw) - 8
        save(band[:, :ma], OUT / f'{tid}-band-l.webp')
        save(band[:, ma:mb], OUT / f'{tid}-band-m.webp')
        save(band[:, mb:], OUT / f'{tid}-band-r.webp')

        # portrait: circular crop from the rail
        cx, cy, r = int(PO[0] * w), int(PO[1] * h), int(PO[2] * w)
        sq = t[cy - r:cy + r, cx - r:cx + r].copy()
        yy, xx = np.mgrid[0:2 * r, 0:2 * r]
        d = np.sqrt((xx - r + 0.5) ** 2 + (yy - r + 0.5) ** 2)
        alpha = np.clip((r - d) * 2.0, 0, 1) * 255
        save(sq, OUT / f'{tid}-portrait.webp', alpha=alpha)

        # burst marks beside the companion's messages
        if BU:
            bx0, by0, bx1, by1 = int(BU[0] * w), int(BU[1] * h), int(BU[2] * w), int(BU[3] * h)
            save(t[by0:by1, bx0:bx1].copy(), OUT / f'{tid}-burst.webp')

        T = f".muse-app[data-theme='{tid}']"
        you, them, pill, send, page, rail = (col[k] for k in ('you', 'them', 'pill', 'send', 'page', 'rail'))
        rails[tid] = round(RW * MOCK_W)
        bandh = f'calc(100vh * {BAND_H})'
        u = f'calc({bandh} / {bh})'  # one band pixel
        css.append(f"""
/* {tid} (sheet {sheet}) */
{T} {{
  --sheet-rail: {hexc(rail)}; --sheet-page: {hexc(page)}; --sheet-pill: {hexc(pill)}; --sheet-pill-ink: {ink_on(pill)};
  --sheet-you: {hexc(you)}; --sheet-you-ink: {ink_on(you)}; --sheet-them: {hexc(them)}; --sheet-them-ink: {ink_on(them)};
  --sheet-send: {hexc(send)}; --sheet-send-ink: {ink_on(send)};
  --sheet-ink: {ink_on(page)}; --sheet-title-ink: {ink_on(title_bg)}; --sheet-field: {hexc(col['field'])}; --sheet-field-ink: {ink_on(col['field'])};
  --sheet-band:
    url('./sheets/{tid}-band-l.webp') left top / auto 100% no-repeat,
    url('./sheets/{tid}-band-r.webp') right top / auto 100% no-repeat,
    url('./sheets/{tid}-band-m.webp') calc({u} * {ma}) top / max(1px, calc(100% - {u} * {ma + bw - mb})) 100% no-repeat;
  --sheet-portrait: url('./sheets/{tid}-portrait.webp');
  --sheet-burst: url('./sheets/{tid}-{"burst" if BU else "portrait"}.webp');
}}""")

    css.append(SHARED.replace('$A', ".muse-app:is(" + ', '.join(f"[data-theme='{i}']" for i in ids) + ")")
               .replace('$BAND_H', str(BAND_H)))
    CSS.write_text('\n'.join(css), encoding='utf-8', newline='\n')
    body = ''.join(f"  '{k}': {v},\n" for k, v in rails.items())
    TS.write_text("// GENERATED by scripts/gen_sheets.py: rail width for each sheet theme, in mockup pixels (of 1672).\n"
                  f"export const SHEET_RAIL: Record<string, number> = {{\n{body}}};\n", encoding='utf-8', newline='\n')
    print('wrote', CSS, 'and', len(list(OUT.iterdir())), 'images')


if __name__ == '__main__':
    main()
