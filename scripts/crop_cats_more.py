"""Cuts the second batch of cat sheets (design-drafts/user-sheets-2026-12-05b) into one image per cat,
written to public/avatars/cats/<sheet><row><col>.webp, and adds them to src/catLibrary.ts after the
cats crop_cats.py already made. Labelled sheets: the name under each cat is left out of the crop."""
import json, re, subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'design-drafts' / 'user-sheets-2026-12-05b'
OUT = ROOT / 'public' / 'avatars' / 'cats'
# key: (file, has a text label under each cat)
# Crops spoiled by something baked into the source image (e0105: the gallery's share/download buttons)
SKIP = {'e0105'}
SHEETS = {
    'd': ('d-wild-labelled.webp', True),
    'e': ('e-wild-heads.png', True),
    'f': ('f-wild-sitting.webp', False),
    'g': ('g-wild-walking.png', True),
    'h': ('h-house.webp', False),
}


def gray(path):
    w, h = map(int, subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                             'stream=width,height', '-of', 'csv=p=0', str(path)]).decode().split(',')[:2])
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'gray', '-'])
    return w, h, raw


def runs(profile, min_len, gap):
    out, start, quiet = [], None, 0
    for i, v in enumerate(profile + [0] * (gap + 1)):
        if v:
            if start is None:
                start = i
            quiet = 0
        elif start is not None:
            quiet += 1
            if quiet > gap:
                end = i - quiet
                if end - start >= min_len:
                    out.append((start, end))
                start, quiet = None, 0
    return out


def main():
    lib_file = ROOT / 'src' / 'catLibrary.ts'
    lib = [c for c in json.loads(re.search(r'=\s*(\[.*\])', lib_file.read_text(encoding='utf-8'), re.S).group(1))
           if c[0] not in SHEETS]
    for key, (name, labelled) in SHEETS.items():
        path = SRC / name
        w, h, px = gray(path)
        bg = sorted(px[::7])[len(px[::7]) // 2]  # most of the sheet is background
        rgb = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-vf', 'crop=8:8:4:ih/2,scale=1:1',
                                       '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
        bg_rgb = '0x%02x%02x%02x' % tuple(rgb[:3])
        ink = lambda x, y: abs(px[y * w + x] - bg) > 28
        rowp = [sum(ink(x, y) for x in range(0, w, 2)) > w // 90 for y in range(h)]  # ignore thin tails/whiskers between rows
        rows = runs(rowp, 6, 2)
        # Labels show up as short bands: keep only bands tall enough to be cats
        tall = max(y1 - y0 for y0, y1 in rows)
        rows = [r for r in rows if r[1] - r[0] >= tall * 0.55]
        n = 0
        for ri, (y0, y1) in enumerate(rows):
            # Find columns from the cat's upper part only, so a wide label can't join two cats
            ytop = y0 + (y1 - y0) * (0.8 if labelled else 1)
            colp = [sum(ink(x, y) for y in range(y0, int(ytop), 2)) > max(1, (y1 - y0) // 60) for x in range(w)]
            cols = runs(colp, w // 40, 2)
            # Cats that touch come out as one wide piece: split it into cat-sized parts
            widths = sorted(x1 - x0 for x0, x1 in cols)
            med = widths[len(widths) // 2]
            split = []
            for x0, x1 in cols:
                k = round((x1 - x0) / med)
                if (x1 - x0) > med * 1.5 and k > 1:
                    step = (x1 - x0) / k
                    split += [(int(x0 + i * step), int(x0 + (i + 1) * step)) for i in range(k)]
                else:
                    split.append((x0, x1))
            cols = split
            for ci, (x0, x1) in enumerate(cols):
                cy0, cy1 = y0, y1
                if labelled:
                    # A label can sit above the cat (the name of the cat in the row above) or below it.
                    # Trim each end back to the first blank strip that separates cat from text.
                    prof = [sum(ink(x, y) for x in range(x0, x1)) for y in range(y0, y1)]
                    n_ = len(prof)
                    # Top: cut at the last blank line in the top 40% (below any label, even a two-line one)
                    for y in range(int(n_ * 0.4), -1, -1):
                        if prof[y] <= 1:
                            cy0 = y0 + y
                            break
                    # Bottom: cut at the first blank line below 60% (above the label under the cat)
                    for y in range(int(n_ * 0.6), n_):
                        if prof[y] <= 1:
                            cy1 = y0 + y
                            break
                bx, by = max(0, x0 - 6), max(0, cy0 - 4)
                bw, bh = min(w - bx, x1 - x0 + 12), min(h - by, cy1 - cy0 + 8)
                side = max(bw, bh)
                cid = f'{key}{ri + 1:02d}{ci + 1:02d}'
                subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(path), '-vf',
                                f'crop={bw}:{bh}:{bx}:{by},pad={side}:{side}:(ow-iw)/2:(oh-ih)/2:color={bg_rgb},'
                                'scale=256:256:flags=lanczos', '-quality', '92',
                                str(OUT / f'{cid}.webp')], check=True)
                if cid in SKIP:
                    (OUT / f'{cid}.webp').unlink()
                    continue
                lib.append(cid)
                n += 1
        print(name, 'rows', len(rows), 'cats', n)
    lib_file.write_text(
        '// Generated by scripts/crop_cats.py and scripts/crop_cats_more.py. One entry per image in public/avatars/cats/.\n'
        f'export const CAT_LIBRARY: string[] = {json.dumps(lib)};\n', encoding='utf-8')
    print('total', len(lib))


if __name__ == '__main__':
    main()
