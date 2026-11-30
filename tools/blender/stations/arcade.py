"""Arcade cabinet: a classic tapered silhouette (side profile extruded across the width), a lit marquee with an
original pixel-art "CREW" wordmark, a tilted glowing screen (its own node), a slanted control deck with a joystick and
six buttons, a coin door with two coin slots, and stepped side-art stripes in palette colours.

Nodes: screen (emissive mesh, origin at its centre, tilted back with the bezel; the renderer animates it).
Anchors: activity_p1 (player, stand), activity_coin (the coin slots, for the insert-coin gesture), screen (the mesh node).
Variants: cabBody recolours. Emissive: screen, marquee. Materials (11): cabBody, cabDark, deck, marquee, screen, ink,
coral, butter, mint, sky, lilac.
"""
import math

W = 0.80
HALF = W / 2

# side profile (z, y), front = +z
A, B, C, D, E, F, G, H, I, J = (
    (-0.40, 0.0),
    (0.32, 0.0),
    (0.32, 0.66),
    (0.47, 0.78),
    (0.47, 0.86),
    (0.30, 0.93),
    (0.26, 0.97),
    (0.12, 1.50),
    (0.14, 1.58),
    (-0.26, 1.60),
)

FONT = {
    "C": [".XXX", "X...", "X...", "X...", ".XXX"],
    "R": ["XXX.", "X..X", "XXX.", "X.X.", "X..X"],
    "E": ["XXXX", "X...", "XXX.", "X...", "XXXX"],
    "W": ["X...X", "X...X", "X.X.X", "XX.XX", "X...X"],
}


def lerp(p, q, t):
    return (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)


def lean_deg(p, q):
    """Pitch of a face running from p (low) to q (high) in (z, y): negative = the top leans back (toward -z)."""
    return -math.degrees(math.atan2(p[0] - q[0], q[1] - p[1]))


def build(b):
    b.mat("cabBody", "periwinkle")
    b.mat("cabDark", "night")
    b.mat("deck", "slate")
    b.mat("marquee", "#FFE08A", emissive="#FFE08A")
    b.mat("screen", "#6FE3D8", emissive="#6FE3D8")
    b.mat("lettering", "ink")
    for n in ("coral", "butter", "mint", "sky", "lilac"):
        b.mat(n, n)

    b.group("tower")
    b.prism([A, B, C, D, E, F, G, H, I, J], W, (0, 0, 0), "cabBody", axis="x", bevel=0.012)
    b.box((W + 0.01, 0.05, 0.74), (0, 0.025, -0.02), "cabDark", bevel=0.006)  # a dark plinth

    b.group("marquee")
    mq = [(-0.27, 1.58), (0.27, 1.58), (0.27, 1.71), (0.20, 1.82), (-0.27, 1.82)]
    b.prism(mq, W + 0.03, (0, 0, 0), "cabBody", axis="x", bevel=0.01)
    lo, hi = (0.27, 1.71), (0.20, 1.82)
    mc = lerp(lo, hi, 0.5)
    with b.at((0, mc[1], mc[0]), pitch=lean_deg(lo, hi)):  # the slanted lit panel, local +z = its normal
        b.box((0.70, 0.105, 0.008), (0, 0, 0.0045), "marquee", bevel=0.0)
        _pixel_text(b, "CREW", 0.019, 0.0095)
    b.box((0.70, 0.075, 0.008), (0, 1.645, 0.2745), "marquee")  # the vertical lower strip
    for k, nm in enumerate(("coral", "butter", "mint", "sky", "lilac")):  # a string of pixel lights
        b.box((0.03, 0.03, 0.006), (-0.2 + k * 0.1, 1.645, 0.281), nm)

    b.group("screen")
    tilt = lean_deg(G, H)
    zc, yc = lerp(G, H, 0.5)
    with b.at((0, yc, zc), pitch=tilt):
        b.box((0.68, 0.54, 0.03), (0, 0, 0.012), "cabDark", bevel=0.008)
        b.plate((0.56, 0.44), (0, 0, 0.028), "screen", node="screen")
        sx, sy, sz = b.world((0, 0, 0.028))
    b.anchor("screen", sx, sy, sz, 0, w=0.56, h=0.44)

    b.group("deck")
    dz, dy = lerp(E, F, 0.5)
    slope = math.degrees(math.atan2(F[1] - E[1], E[0] - F[0]))  # the deck rises toward the back: top tips forward
    # local: x across, y = the deck's normal (lift), z = toward the player along the slope
    with b.at((0, dy, dz), pitch=slope):
        b.box((0.76, 0.02, 0.22), (0, 0.002, 0.0), "deck", bevel=0.004)
        top = 0.012
        # joystick: collar, shaft, ball
        b.cyl(0.04, 0.012, (-0.2, top - 0.001, 0.0), "cabDark", seg=8)
        b.lathe([(0.011, 0), (0.011, 0.085)], (-0.2, top, 0.0), "cabDark", seg=6)
        b.sphere(0.03, (-0.2, top + 0.11, 0.0), "coral", seg=8, rings=4)
        # six buttons, two staggered rows
        cols = ["coral", "butter", "mint", "sky", "lilac", "coral"]
        k = 0
        for row, zz in enumerate((-0.035, 0.04)):
            for c in range(3):
                b.cyl(0.027, 0.018, (0.02 + c * 0.115 + row * 0.03, top, zz), cols[k], seg=8, r2=0.023)
                k += 1
        for i, x in enumerate((-0.07, -0.01)):  # start / select studs
            b.box((0.034, 0.012, 0.016), (x, top + 0.004, 0.085), ("butter", "mint")[i], bevel=0.0)

    b.group("coin door")
    zf = C[0]
    b.box((0.36, 0.30, 0.03), (0, 0.38, zf + 0.012), "cabDark", bevel=0.007)
    for sx in (-1, 1):
        b.box((0.075, 0.115, 0.012), (sx * 0.085, 0.43, zf + 0.03), "butter", bevel=0.003)
        b.box((0.010, 0.05, 0.014), (sx * 0.085, 0.435, zf + 0.037), "cabDark")
        with b.at((sx * 0.085, 0.33, zf + 0.027), pitch=90):
            b.cyl(0.02, 0.012, (0, 0, 0), "coral", seg=8)
    b.box((0.2, 0.05, 0.014), (0, 0.27, zf + 0.027), "deck", bevel=0.004)  # the coin return flap

    b.group("stripes")
    for side in (-1, 1):
        x = side * (HALF + 0.003)
        for name, off in (("coral", 0.0), ("butter", 0.075), ("mint", 0.15)):
            prof = [(-0.34 + off, 0.16), (-0.27 + off, 0.16), (0.20 + off * 0.6, 0.64), (0.13 + off * 0.6, 0.64)]
            b.prism(prof, 0.007, (x, 0, 0), name, axis="x")
        b.prism([(-0.23, 1.30), (0.05, 1.30), (0.07, 1.36), (-0.23, 1.36)], 0.007, (x, 0, 0), "sky", axis="x")

    b.anchor("activity_p1", 0, 0, 0.9, 180)
    b.anchor("activity_coin", 0, 0.43, zf + 0.04, 0)


def _pixel_text(b, text, p, z):
    """Pixel-art lettering in the current frame: merged horizontal runs drawn as dark ink quads at local z."""
    cols = sum(len(FONT[ch][0]) for ch in text) + len(text) - 1
    x0 = -cols * p / 2
    for ch in text:
        glyph = FONT[ch]
        for r, row in enumerate(glyph):
            c = 0
            while c < len(row):
                if row[c] != "X":
                    c += 1
                    continue
                e = c
                while e + 1 < len(row) and row[e + 1] == "X":
                    e += 1
                xa, xb = x0 + c * p, x0 + (e + 1) * p
                b.plate(((xb - xa) - 0.002, p - 0.002), ((xa + xb) / 2, (2.5 - r - 0.5) * p, z), "lettering")
                c = e + 1
        x0 += (len(glyph[0]) + 1) * p
