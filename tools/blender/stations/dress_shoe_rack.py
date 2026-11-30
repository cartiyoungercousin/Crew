"""Shoe rack (0.8 x 0.3 x 0.53): a low timber rack with three open slatted levels. Two pairs of ankle boots (butter wellies and brown
leather) and a pair of coral sneakers on the bottom level, three pairs on the middle one and two pairs standing on the open top.
Toes point to the front (+z).

Materials (7): wood, side, sole, coral, sky, butter, walnut. Variants recolour the timber.
"""
import dress_common as D  # noqa: F401  (sys.path for props)

W, DEPTH = 0.8, 0.3
SIDE_T = 0.03
LEVELS = (0.05, 0.255, 0.41)  # the top surface of the slat levels
SIDE_H = 0.43


def shoe(b, x, y, z, yaw, upper, laces=True):
    """A sneaker (0.236 long, 0.086 wide, 0.12 high): a white sole, a toe cap, a tongue and a heel tab. Toe toward +z."""
    with b.at((x, y, z), yaw=yaw):
        b.box((0.088, 0.022, 0.24), (0, 0.011, 0.0), "sole")
        prof = [(-0.105, 0.02), (0.112, 0.02), (0.117, 0.05), (0.088, 0.074), (0.034, 0.09), (0.0, 0.118), (-0.08, 0.122), (-0.11, 0.095)]
        b.prism(prof, 0.08, (0, 0, 0), upper, axis="x")
        b.box((0.084, 0.042, 0.046), (0, 0.041, 0.098), "sole")  # the rubber toe cap
        b.box((0.05, 0.03, 0.014), (0, 0.118, 0.016), "sole", pitch=28)  # the tongue
        b.box((0.082, 0.012, 0.07), (0, 0.098, -0.075), "sole")  # the heel tab


def boot(b, x, y, z, yaw, upper):
    """An ankle boot (0.175 high), toe toward +z, with a light cuff."""
    with b.at((x, y, z), yaw=yaw):
        b.box((0.09, 0.024, 0.24), (0, 0.012, 0.0), "sole")
        prof = [(-0.1, 0.022), (0.108, 0.022), (0.115, 0.05), (0.075, 0.075), (0.045, 0.1), (0.05, 0.172), (-0.075, 0.172), (-0.095, 0.12)]
        b.prism(prof, 0.08, (0, 0, 0), upper, axis="x")
        b.box((0.088, 0.02, 0.134), (0, 0.162, -0.0125), "sole")  # the cuff


def pair(b, fn, x, y, upper, yaw=0.0, **kw):
    for sx, dy in ((-1, 4), (1, -4)):
        fn(b, x + sx * 0.052, y, 0.0, yaw + dy, upper, **kw)


def build(b):
    b.mat("wood", "deskTop")
    b.mat("side", "darkWood")
    b.mat("sole", "trim")
    b.mat("coral", "coral")
    b.mat("sky", "sky")
    b.mat("butter", "butter")
    b.mat("walnut", "walnut")

    b.group("rack")
    for sx in (-1, 1):
        b.box((SIDE_T, SIDE_H, DEPTH), (sx * (W / 2 - SIDE_T / 2), SIDE_H / 2, 0), "side", bevel=0.005)
    for ytop in LEVELS:
        for k in (-1, 0, 1):
            b.box((W - 2 * SIDE_T, 0.02, 0.085), (0, ytop - 0.01, k * 0.105), "wood", bevel=0.003)
    for y in (0.15, 0.35):
        b.box((W - 2 * SIDE_T, 0.05, 0.016), (0, y, -DEPTH / 2 + 0.012), "side", bevel=0.003)  # back stretchers

    b.group("shoes")
    y0, y1, y2 = LEVELS
    pair(b, boot, -0.25, y0, "butter")
    pair(b, boot, 0.02, y0, "walnut", yaw=3)
    pair(b, shoe, 0.27, y0, "coral", yaw=-6)
    pair(b, shoe, -0.25, y1, "sky", yaw=4)
    pair(b, shoe, 0.02, y1, "coral", yaw=-3)
    pair(b, shoe, 0.27, y1, "butter", yaw=6)
    pair(b, shoe, -0.15, y2, "walnut", yaw=-5)
    pair(b, shoe, 0.17, y2, "sky", yaw=7)
