"""Cork board (1.0 x 0.7, hangs on the wall): a timber frame, a cork field with darker specks, sticky notes (butter, coral, mint)
with scribble lines, a pinned paper sheet and push pins. Back on the wall plane (z = 0), bottom edge at y = 0.

Materials (8): frame, cork, speck, sticky, coral, mint, paper, sky (the pins). Variants recolour the frame.
"""
import random

import dress_common as D

W, H = 1.0, 0.7
DEPTH = 0.045
BORDER = 0.045
CORK_Z = 0.018


def note(b, x, y, w, h, roll, mat, lines, pin):
    """A sticky note (w x h) on the cork at (x, y), turned by `roll` degrees, with `lines` scribble strips and a pin."""
    z = CORK_Z
    with b.at((x, y, 0), roll=roll):
        b.box((w, h, 0.007), (0, 0, z + 0.0035), mat, skip=("-z",))
        for k in range(lines):
            lw = w * (0.62 if k % 2 == 0 else 0.42)
            b.box((lw, 0.009, 0.003), (-w / 2 + 0.014 + lw / 2, h / 2 - 0.045 - k * 0.026, z + 0.0085), "speck", skip=("-z",))
        D.disc(b, 0.0135, 0, h / 2 - 0.02, z + 0.007, 0.013, pin, seg=8)


def build(b):
    D.wall(b)
    b.mat("frame", "darkWood")
    b.mat("cork", "#D2A36B")
    b.mat("speck", "#B68652")
    b.mat("sticky", "sticky")
    b.mat("coral", "coral")
    b.mat("mint", "mint")
    b.mat("paper", "paper")
    b.mat("sky", "sky")
    cy = H / 2

    b.group("frame")
    D.vframe(b, W, H, DEPTH, BORDER, cy, "frame", bevel=0.006)
    b.group("cork")
    D.vbox(b, W - 2 * BORDER + 0.004, H - 2 * BORDER + 0.004, CORK_Z, 0, cy, 0.0, "cork", grid=(10, 7))
    rnd = random.Random(7)
    for _ in range(16):
        sx = rnd.uniform(-0.42, 0.42)
        sy = cy + rnd.uniform(-0.27, 0.27)
        D.vbox(b, rnd.uniform(0.018, 0.03), rnd.uniform(0.012, 0.02), 0.003, sx, sy, CORK_Z, "speck")

    b.group("notes")
    notes = [
        (-0.33, 0.17, 0.14, 0.14, 5, "sticky", 2, "coral"),
        (-0.14, 0.2, 0.14, 0.14, -6, "coral", 2, "sky"),
        (0.04, 0.15, 0.14, 0.14, 4, "mint", 2, "coral"),
        (-0.27, -0.03, 0.14, 0.14, -4, "sticky", 3, "sky"),
        (-0.06, -0.07, 0.12, 0.12, 7, "coral", 1, "sticky"),
        (-0.37, -0.2, 0.11, 0.11, 3, "mint", 1, "coral"),
        (0.14, -0.17, 0.12, 0.12, -5, "sticky", 1, "sky"),
    ]
    for (nx, ny, w, h, roll, mat, lines, pin) in notes:
        note(b, nx, cy + ny, w, h, roll, mat, lines, pin)
    # a pinned paper sheet with lines of writing
    note(b, 0.31, cy + 0.07, 0.2, 0.27, -3, "paper", 6, "coral")
