"""Find where a strip of mockup art can stretch without warping anything.

A banner or header is cut into three pieces: a left end and a right end that always keep their
true proportions (portrait, title, Call button...), and a plain middle that stretches to fill
whatever width the window and the adjustable rail leave. The middle is the widest run of
columns that look alike from one to the next (plain paper, flat colour, soft texture).
"""
import subprocess

import numpy as np

MIN_MID = 12


def load_rgb(path, w, h):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-vf', f'scale={w}:{h}',
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(h, w, 3).astype(np.float32)


def find_middle(img, rect, keep=(), axis='x', margin=12):
    """Return (a, b): the stretchable run [a, b) along `axis` inside rect, avoiding `keep` boxes.

    axis 'x' scans columns (for banners and headers); axis 'y' scans rows (for rails).
    """
    x0, y0, x1, y1 = rect
    strip = img[y0:y1, x0:x1]
    if axis == 'y':
        strip = strip.transpose(1, 0, 2)  # rows become columns
        lo, hi = y0, y1
        blocked = [(k[1], k[3]) for k in keep]
    else:
        lo, hi = x0, x1
        blocked = [(k[0], k[2]) for k in keep]
    # Softly blur along the scan so paper grain doesn't count as detail, and thin the rows for speed.
    s = strip[::3]
    k = 5
    s = np.stack([s[:, max(0, i - k):i + k + 1].mean(axis=1) for i in range(s.shape[1])], axis=1)
    n = s.shape[1]
    ok = np.ones(n, bool)
    ok[:margin] = False
    ok[n - margin:] = False
    for a, b in blocked:
        ok[max(0, a - lo - 10):min(n, b - lo + 10)] = False
    # A stretchable run: every column in it matches the run's first column (a curved outline,
    # like the cat's head, drifts away quickly; flat background does not).
    best = None
    for tol in (5.0, 7.0, 9.0, 12.0):
        for a in range(0, n, 2):
            if not ok[a]:
                continue
            drift = np.abs(s[:, a:] - s[:, a:a + 1]).mean(axis=(0, 2))
            bad = np.nonzero((drift > tol) | ~ok[a:])[0]
            length = int(bad[0]) if len(bad) else n - a
            if best is None or length > best[1] - best[0]:
                best = (a, a + length)
        if best and best[1] - best[0] >= 40:
            break
    if best is None or best[1] - best[0] < MIN_MID:
        # Busy art everywhere: take the calmest short window that stays clear of the protected boxes.
        w = MIN_MID
        cols = np.abs(np.diff(s, axis=1)).mean(axis=(0, 2))
        cost = np.where(ok[:-1], cols, 1e6)
        cs = np.concatenate([[0], np.cumsum(cost)])
        sums = cs[w:] - cs[:-w]
        i = int(np.argmin(sums))
        best = (i, i + w)
    return lo + best[0], lo + best[1]
