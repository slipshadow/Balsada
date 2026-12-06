"""Find the stretch zone for one or more themes and print it, ready to paste into MIDS in gen_plates.py.

    python scripts/plate_slices_find.py hearth vinyl
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gen_plates as g  # noqa: E402
import plate_slices as ps  # noqa: E402

want = set(sys.argv[1:])
for num, s in sorted(g.SPEC.items()):
    if want and s['id'] not in want:
        continue
    img = ps.load_rgb(g.mock_file(num), g.MOCK_W, g.MOCK_H)
    crect, _ = g.rect_of(s['call'])
    rect = s['banner'] if s['kind'] == 'banner' else s['header']
    a, b = ps.find_middle(img, rect, keep=[crect] + g.KEEP_OUT.get(s['id'], []))
    print(f"    '{s['id']}': [{a}, {b}],")
