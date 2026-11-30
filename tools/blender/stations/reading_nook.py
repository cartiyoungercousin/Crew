"""Reading Nook: a round rug with a cream border, a tall bookshelf with rows of colourful books and a small plant, a
puffy armchair with turned legs, a lumbar cushion and a throw blanket over one arm, a warm-glowing floor lamp, and a
little round side table with a mug and a stack of books. All original geometry.

Anchors: activity_p1 (the reader, sitting; the chair is turned 15 degrees), activity_reader (the book, in the lap),
activity_mug (the mug on the side table).
Materials (11): rug, rugEdge, wood, chair, coral, mint, sky, butter, lilac, leaf, lampGlow.
"""
import props

CHAIR = (-0.1, 0.0, 0.3)
CHAIR_YAW = 15


def build(b):
    b.mat("rug", "curtain")
    b.mat("rugEdge", "rugCream")
    b.mat("wood", "deskTop")
    b.mat("chair", "apricot")
    for n in ("coral", "mint", "sky", "butter", "lilac"):
        b.mat(n, n)
    b.mat("leaf", "leafLight")
    b.mat("lampGlow", "#FFE3AE", emissive="#FFE3AE")

    b.group("rug")
    b.lathe([(0, 0), (1.02, 0), (1.02, 0.016), (0.97, 0.022), (0, 0.022)], (0.05, 0, 0.15), "rug", seg=24)
    b.lathe([(0.9, 0.0225), (0.84, 0.0225)], (0.05, 0, 0.15), "rugEdge", seg=24)

    b.group("shelf")
    sx, sz, sw, sh, sd = 0.2, -0.95, 1.4, 1.7, 0.3
    for side in (-1, 1):
        b.box((0.04, sh, sd), (sx + side * (sw / 2 - 0.02), sh / 2, sz), "wood", bevel=0.006)
    b.box((sw - 0.08, sh - 0.04, 0.012), (sx, sh / 2, sz - sd / 2 + 0.01), "wood")  # back panel
    levels = [0.04, 0.5, 0.95, 1.4]
    for y in levels:
        b.box((sw, 0.04, sd), (sx, y + 0.02, sz), "wood", bevel=0.006)
    b.box((sw + 0.04, 0.04, sd + 0.03), (sx, sh + 0.02 - 0.04, sz), "wood", bevel=0.008)  # a slightly wider top
    b.group("books")
    x0, x1 = sx - sw / 2 + 0.04, sx + sw / 2 - 0.04
    cols = ["coral", "butter", "mint", "sky", "lilac", "coral", "sky", "butter"]
    props.book_row(b, x0, x1 - 0.2, 0.08, sz, 0.22, cols, seed=3, hmin=0.24, hmax=0.4)
    props.book_row(b, x0 + 0.3, x1, 0.54, sz, 0.22, cols[3:] + cols[:3], seed=7, hmin=0.24, hmax=0.38)
    props.book_row(b, x0, x1 - 0.5, 0.99, sz, 0.22, cols[2:] + cols[:2], seed=11, hmin=0.22, hmax=0.36)
    # a stack lying flat on the right of the middle shelf, and a plant on the top shelf
    for k, (c, w, d) in enumerate((("mint", 0.26, 0.2), ("coral", 0.23, 0.19), ("butter", 0.2, 0.17))):
        b.box((w, 0.045, d), (x1 - 0.14 - 0.0, 0.99 + 0.025 + k * 0.047, sz + 0.01), c, bevel=0.004, yaw=(-1) ** k * 6)
    b.cyl(0.07, 0.1, (sx - 0.4, 1.44, sz + 0.02), "coral", seg=8, r2=0.055)
    b.sphere(0.1, (sx - 0.4, 1.6, sz + 0.02), "leaf", seg=8, rings=4, scale=(1, 0.85, 1))
    b.sphere(0.065, (sx - 0.32, 1.64, sz + 0.05), "leaf", seg=6, rings=3)

    b.group("armchair")
    cx, _, cz = CHAIR
    with b.at((cx, 0, cz), yaw=CHAIR_YAW):
        for lx in (-0.27, 0.27):
            for lz in (-0.2, 0.24):
                b.lathe([(0, 0), (0.03, 0), (0.035, 0.03), (0.025, 0.09), (0.03, 0.14)], (lx, 0, lz), "wood", seg=6)
        b.box((0.74, 0.2, 0.7), (0, 0.24, 0.0), "chair", bevel=0.03)  # base
        b.box((0.56, 0.12, 0.5), (0, 0.4, 0.05), "chair", bevel=0.035, segs=2)  # seat cushion
        b.box((0.74, 0.56, 0.18), (0, 0.55, -0.27), "chair", bevel=0.04, pitch=-8)  # back
        for side in (-1, 1):
            b.box((0.13, 0.3, 0.64), (side * 0.305, 0.5, 0.0), "chair", bevel=0.03)  # arms
        props.pillow(b, (0.0, 0.62, -0.13), (0.36, 0.2, 0.09), "butter", pitch=-20, bevel=0.025)
        props.blanket(b, (0.3, 0.655, 0.0), 0.12, 0.5, "sky", stripe=None, yaw=0, drop=0.3)
        # the lap: where the book goes
        reader = b.world((0, 0.5, 0.12))
        seat = b.world((0, 0.46, 0.05))
    b.anchor("activity_p1", seat[0], seat[1], seat[2], CHAIR_YAW)
    b.anchor("activity_reader", reader[0], reader[1], reader[2], CHAIR_YAW)

    b.group("lamp")
    props.floor_lamp(b, (-1.0, 0, -0.1), 1.55, {"base": "wood", "pole": "wood", "shade": "lampGlow"})

    b.group("side table")
    tx, tz = 0.82, 0.42
    b.lathe([(0, 0), (0.15, 0), (0.15, 0.02), (0.03, 0.06), (0.03, 0.4), (0.28, 0.4), (0.28, 0.43), (0, 0.43)], (tx, 0, tz), "wood", seg=12)
    props.mug(b, (tx - 0.06, 0.43, tz + 0.04), {"mug": "mint", "coffee": "wood"}, yaw=-40)
    for k, (c, w) in enumerate((("coral", 0.2), ("lilac", 0.17))):
        b.box((w, 0.035, w * 0.75), (tx + 0.08, 0.43 + 0.0175 + k * 0.036, tz - 0.06), c, bevel=0.004, yaw=18 - 30 * k)
    b.anchor("activity_mug", tx - 0.06, 0.52, tz + 0.04, 0)
