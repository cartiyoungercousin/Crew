"""Small reusable props for the station recipes (mugs, lamps, pillows, blankets, books, a game controller).
Every function takes the Builder first, defines the materials it needs under the names given in `m`, and draws at `at`
(bottom-centre, three axes). Keep them tiny: a station has a 3k-triangle budget."""
import math


def mug(b, at, m, yaw=0, steam=False):
    """A mug with a coffee surface and a handle. m = {'mug': mat, 'coffee': mat}."""
    x, y, z = at
    body = [(0, 0), (0.03, 0), (0.037, 0.01), (0.037, 0.088), (0.032, 0.09)]
    b.lathe(body, at, m["mug"], seg=8)
    b.lathe([(0.032, 0.0775), (0, 0.0775)], at, m["coffee"], seg=8)
    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    pts = []
    for i in range(5):
        a = math.radians(-70 + 35 * i)
        px, py = 0.037 + 0.034 * math.cos(a), 0.049 + 0.034 * math.sin(a)
        pts.append((x + px * c, y + py, z - px * s))
    b.tube(pts, 0.0065, m["mug"], sides=3)


def pillow(b, at, size, mat, yaw=0, pitch=0, roll=0, bevel=0.02):
    """A puffy cushion: a box with a rounded two-segment bevel (smooth)."""
    b.box(size, at, mat, anchor="c", yaw=yaw, pitch=pitch, roll=roll, bevel=bevel, segs=2)


def floor_lamp(b, at, height, m):
    """A turned-base floor lamp with a glowing drum shade. m = {'base', 'pole', 'shade'(emissive)}."""
    b.lathe([(0, 0), (0.12, 0), (0.13, 0.015), (0.1, 0.04), (0.03, 0.07), (0.016, 0.12), (0.016, height - 0.34)], at, m["base"], seg=8)
    b.lathe([(0.016, height - 0.34), (0.03, height - 0.3)], at, m["pole"], seg=8)
    x, y, z = at
    b.lathe([(0.12, height - 0.33), (0.16, height - 0.02), (0.145, height + 0.0), (0, height + 0.0)], (x, y, z), m["shade"], seg=8)


def table_lamp(b, at, height, m):
    """A small table lamp: round foot, short stem, warm glowing shade."""
    b.lathe([(0, 0), (0.055, 0), (0.06, 0.012), (0.02, 0.05), (0.014, height - 0.1)], at, m["base"], seg=8)
    b.lathe([(0.06, height - 0.1), (0.085, height - 0.005), (0, height - 0.005)], at, m["shade"], seg=8)


def blanket(b, at, w, d, mat, stripe=None, yaw=0, drop=0.0):
    """A folded throw: a soft slab, optional cream stripes, and a tail that hangs `drop` m over the +x edge."""
    x, y, z = at
    b.box((w, 0.045, d), (x, y + 0.0225, z), mat, yaw=yaw, bevel=0.016, segs=2)
    if stripe:
        for k in (-1, 1):
            b.box((w * 0.9, 0.006, 0.03), (x, y + 0.046, z + k * d * 0.3), stripe, yaw=yaw)
    if drop > 0:
        b.box((0.045, drop, d), (x + w / 2 + 0.01, y - drop / 2 + 0.03, z), mat, yaw=yaw, bevel=0.016, segs=2)


def controller(b, at, m, yaw=0, k=1.0):
    """A gamepad lying flat: white body, two grips, two sticks, four colour buttons.
    m = {'body', 'stick', 'b1', 'b2', 'b3', 'b4'}."""
    x, y, z = at
    with b.at((x, y, z), yaw=yaw):
        b.box((0.13 * k, 0.024 * k, 0.06 * k), (0, 0.012 * k, 0), m["body"], bevel=0.007 * k, segs=2)
        for sx in (-1, 1):
            b.box((0.04 * k, 0.024 * k, 0.05 * k), (sx * 0.062 * k, 0.012 * k, 0.02 * k), m["body"], bevel=0.007 * k, yaw=sx * -12)
        for sx, sz in ((-0.04, -0.006), (0.022, 0.016)):
            b.cyl(0.011 * k, 0.012 * k, (sx * k, 0.024 * k, sz * k), m["stick"], seg=6)
        for n, (bx, bz) in enumerate(((0.05, 0.002), (0.034, -0.012), (0.066, -0.012), (0.05, -0.026))):
            b.cyl(0.006 * k, 0.006 * k, (bx * k, 0.024 * k, bz * k), m["b%d" % (n + 1)], seg=5)


def book_row(b, x0, x1, y, z, depth, mats, seed=1, hmin=0.17, hmax=0.27, lean_last=True):
    """A row of books standing on a shelf from x0 to x1; spine colours cycle through `mats`; the last one leans."""
    import random

    rnd = random.Random(seed)
    x = x0
    i = 0
    while True:
        w = rnd.uniform(0.038, 0.065)
        if x + w > x1 - 0.01:
            break
        h = rnd.uniform(hmin, hmax)
        mat = mats[i % len(mats)]
        b.box((w, h, depth), (x + w / 2, y + h / 2, z), mat, skip=("-y", "-z"))
        x += w + 0.002
        i += 1
    if lean_last and x < x1 - 0.06:
        h = (hmin + hmax) / 2
        b.box((0.035, h, depth), (x + 0.05, y + h / 2 - 0.004, z), mats[i % len(mats)], roll=-14)
    return x
