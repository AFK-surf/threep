#!/usr/bin/env python3
"""Self-test of compare.py: corrupted renders must fail the gates (standard library only).

  python3 test_compare.py

Each case starts from a Three.js reference, corrupts a copy and judges it the way
compare.py does: a reference compared with itself passes; alpha 255 -> 0 fails both
gates; one wrong pixel anywhere but the known tie row of 07 fails the primary gate;
a defect inside a flat region fails through the interior statistics even when the
image under test has an edge there (the interior mask comes from the reference).
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import compare as C  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def load(gate, name):
    return C.read_png(os.path.join(HERE, "ref", C.GATES[gate]["ref"], name + ".png"))


def judge(gate, name, ref, test):
    tie = C.EDGE_TIE_ROWS.get(name, ()) if gate == "primary" else ()
    m, _ = C.compare(ref, test, tie)
    return C.judge(name, m, gate), m


def copy(img):
    w, h, px = img
    return w, h, bytearray(px)


def main():
    failures = []

    def expect(ok, what):
        print(("ok    " if ok else "WRONG ") + what)
        if not ok:
            failures.append(what)

    for gate in ("primary", "secondary"):
        ref = load(gate, "01_basic_box")
        fails, _ = judge(gate, "01_basic_box", ref, copy(ref))
        expect(not fails, f"{gate}: reference against itself passes")
        w, h, px = copy(ref)
        for i in range(w * h):
            px[i * 4 + 3] = 0
        fails, _ = judge(gate, "01_basic_box", ref, (w, h, px))
        expect(any(f.startswith("alpha") for f in fails), f"{gate}: alpha 255 -> 0 fails ({'; '.join(fails)})")

    # 07: one pixel off the tie row fails; the same pixel on the tie row does not.
    ref = load("primary", "07_alpha_fog")
    w, h, px = copy(ref)
    o = (100 * w + 100) * 4
    px[o] = 255 if px[o] != 255 else 0
    fails, _ = judge("primary", "07_alpha_fog", ref, (w, h, px))
    expect(bool(fails), f"primary: one wrong pixel at (100, 100) of 07 fails ({'; '.join(fails)})")
    w, h, px = copy(ref)
    o = (164 * w + 300) * 4  # inside the 150 tie pixels (x = 245..394)
    px[o] = 255 if px[o] != 255 else 0
    fails, _ = judge("primary", "07_alpha_fog", ref, (w, h, px))
    expect(not fails, "primary: a defect on the tie row 164 of 07 (where the tie lies) is tolerated")

    # A sharp-edged defect in a flat region (an edge only the image under test has).
    ref = load("primary", "01_basic_box")
    w, h, px = copy(ref)
    for y in range(4, 8):
        for x in range(4, 8):
            o = (y * w + x) * 4
            px[o] = (px[o] + 40) % 256
    fails, m = judge("primary", "01_basic_box", ref, (w, h, px))
    expect(m["interior_max_diff"] == 40 and bool(fails),
           f"primary: a defect with its own edge is counted as interior ({'; '.join(fails)})")

    if failures:
        print(f"test_compare: {len(failures)} case(s) wrong", file=sys.stderr)
        return 1
    print("test_compare: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
