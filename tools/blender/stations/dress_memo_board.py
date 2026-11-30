"""Memo board (0.8 x 0.6, hangs on the wall): the fridge whiteboard. A pale aluminium frame with a marker tray, a white board with a to-do
list (checkboxes, two ticked), a coral heart and three magnets holding slips of paper. Back on the wall plane (z = 0), bottom edge y = 0.

Materials (6): frame, board, sky, coral, mint, butter. Variants recolour the frame.
"""
import dress_common as D

W, H = 0.8, 0.6
DEPTH = 0.03
BORDER = 0.03
Z0 = 0.014  # the board's face
INK = 0.005


def heart(s, n=16):
    """A heart silhouette about the origin (about s wide): the classic parametric curve, n points."""
    import math

    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x * s / 32.0, (y + 2.0) * s / 32.0))
    return pts


def tick(b, x, y):
    with b.at((x, y, 0)):
        b.box((0.026, 0.01, INK + 0.002), (-0.009, -0.004, Z0 + INK / 2 + 0.001 + 0.002), "coral", roll=-50, skip=("-z",))
        b.box((0.046, 0.01, INK + 0.002), (0.012, 0.004, Z0 + INK / 2 + 0.001 + 0.002), "coral", roll=48, skip=("-z",))


def slip(b, x, y, w, h, roll, mat, magnet):
    with b.at((x, y, 0), roll=roll):
        b.box((w, h, 0.006), (0, 0, Z0 + 0.003), mat, skip=("-z",))
        for k in range(2):
            b.box((w * (0.7 if k == 0 else 0.45), 0.008, 0.003), (-w * 0.1 + (0.0 if k == 0 else -0.1 * w), -0.012 - k * 0.022, Z0 + 0.0075), "sky", skip=("-z",))
        D.disc(b, 0.022, 0, h / 2 - 0.008, Z0 + 0.006, 0.016, magnet, seg=10, bevel=0.003)


def build(b):
    D.wall(b)
    b.mat("frame", "neutral")
    b.mat("board", "paper")
    b.mat("sky", "sky")
    b.mat("coral", "coral")
    b.mat("mint", "mint")
    b.mat("butter", "butter")
    cy = H / 2

    b.group("frame")
    D.vframe(b, W, H, DEPTH, BORDER, cy, "frame", bevel=0.005)
    D.vbox(b, W - 2 * BORDER + 0.004, H - 2 * BORDER + 0.004, Z0, 0, cy, 0.0, "board", grid=(9, 7))
    b.box((0.5, 0.026, 0.056), (0.0, 0.013, 0.028), "frame", bevel=0.005)  # the marker tray along the bottom
    for x, m in ((-0.08, "coral"), (0.04, "sky")):
        b.cyl(0.009, 0.1, (x + 0.05, 0.035, 0.034), m, seg=6, roll=90)

    b.group("scribbles")
    # to-do list: a header, four rows of checkbox + text line, two ticked
    D.vbox(b, 0.2, 0.024, INK, -0.2, 0.52, Z0, "sky")
    D.vbox(b, 0.2, 0.01, INK, -0.2, 0.495, Z0, "coral")
    for i, y in enumerate((0.44, 0.365, 0.29, 0.215)):
        D.vbox(b, 0.03, 0.03, INK, -0.32, y, Z0, "sky")
        D.vbox(b, 0.022, 0.022, INK + 0.001, -0.32, y, Z0 + INK, "board")
        D.vbox(b, 0.2 - 0.03 * (i % 2), 0.014, INK, -0.19, y, Z0, "sky")
        if i < 2:
            tick(b, -0.32, y)
    D.zprism(b, heart(0.12), 0.04, 0.46, Z0, INK + 0.002, "coral")

    b.group("slips")
    slip(b, 0.27, 0.44, 0.15, 0.11, 5, "butter", "coral")
    slip(b, 0.07, 0.25, 0.11, 0.14, -4, "sky", "mint")
    slip(b, 0.27, 0.22, 0.15, 0.11, 3, "coral", "butter")
