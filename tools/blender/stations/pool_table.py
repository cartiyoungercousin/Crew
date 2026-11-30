"""Pool table: turned legs, a bevelled walnut rail with diamond sights, leather corner pockets with dark nets,
mint-green felt with a darker cushion edge, a cue stand with two cues, chalk, and sixteen separate balls.

Nodes (origin at their centre): ball_0 (cue ball) .. ball_15, cue_0, cue_1.
Anchors: activity_p1/p2 (players, leaning), activity_w1/w2 (watchers), activity_rack (take a cue).
Variants (recolour by material name): felt + feltEdge (blue, berry), ballA/ballB/ballC (candy balls).
Materials (11): walnut, cueWood, felt, feltEdge, leather, dark, sight, ballA, ballB, ballC, white.
"""
import math

W, D = 2.14, 1.22  # rail outer size (x, z)
RAIL_W = 0.095
Y_APRON0, Y_BED, Y_RAIL0, Y_RAIL1 = 0.52, 0.700, 0.700, 0.800
Y_FELT = 0.735
BALL_R = 0.0285
RACK_X = -1.27  # the cue stand, left of the table


def build(b):
    b.mat("walnut", "walnut")
    b.mat("cueWood", "deskTop")
    b.mat("felt", "leafDark")
    b.mat("feltEdge", "#4F9763")
    b.mat("leather", "#C47A52")
    b.mat("dark", "night")
    b.mat("net", "#6A6D9C")
    b.mat("sight", "rugCream")
    b.mat("ballA", "coral")
    b.mat("ballB", "butter")
    b.mat("ballC", "sky")
    b.mat("white", "paper")

    b.group("legs")
    leg = [(0, 0), (0.054, 0), (0.064, 0.03), (0.058, 0.07), (0.044, 0.12), (0.072, 0.26), (0.05, 0.4), (0.064, 0.46), (0.064, 0.62)]
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.lathe(leg, (sx * 0.955, 0, sz * 0.50), "walnut", seg=8)

    b.group("cabinet")
    b.box((2.02, 0.19, 1.10), (0, Y_APRON0 + 0.095, 0), "walnut", bevel=0.012)
    b.box((1.96, 0.04, 1.04), (0, Y_BED - 0.01, 0), "walnut")  # the bed under the felt (hidden by the rails)
    # a lighter inlay band along the apron, the one flourish on the cabinet
    b.box((1.80, 0.034, 0.012), (0, 0.615, 0.554), "cueWood", bevel=0.004)
    b.box((1.80, 0.034, 0.012), (0, 0.615, -0.554), "cueWood", bevel=0.004)
    b.box((0.012, 0.034, 0.96), (1.016, 0.615, 0), "cueWood", bevel=0.004)
    b.box((0.012, 0.034, 0.96), (-1.016, 0.615, 0), "cueWood", bevel=0.004)

    b.group("rails")
    rail_h = Y_RAIL1 - Y_RAIL0
    yc = (Y_RAIL0 + Y_RAIL1) / 2
    px, pz = W / 2 - 0.085, D / 2 - 0.085  # corner pocket centres
    zl = D / 2 - RAIL_W / 2
    xs = W / 2 - RAIL_W / 2
    gap = 0.078  # half-width of the side pocket mouth
    x0 = px - 0.088  # the long rails end at the corner pockets
    seg_len = x0 - gap
    for sz in (-1, 1):
        for sx in (-1, 1):
            b.box((seg_len, rail_h, RAIL_W), (sx * (gap + seg_len / 2), yc, sz * zl), "walnut", bevel=0.012)
    z0 = pz - 0.088
    for sx in (-1, 1):
        b.box((RAIL_W, rail_h, 2 * z0), (sx * xs, yc, 0), "walnut", bevel=0.012)

    b.group("felt")
    iw, idp = W - 2 * RAIL_W, D - 2 * RAIL_W  # the opening between the rails
    b.frame((iw + 0.004, idp + 0.004), (iw - 0.11, idp - 0.11), Y_FELT, 0.042, (0, 0, 0), "feltEdge", skip=("-y",))
    b.gridplane((iw - 0.11, idp - 0.11), (0, Y_FELT + 0.0005, 0), "felt", 8, 4)

    # diamond sights: 3 between each corner and side pocket, 3 on each short rail
    b.group("sights")
    top = Y_RAIL1 + 0.0012
    for sz in (-1, 1):
        for sx in (-1, 1):
            for k in (1, 2, 3):
                cx = sx * (gap + seg_len * k / 4)
                _diamond(b, cx, top, sz * zl, 0.026, 0.017)
    for sx in (-1, 1):
        for k in (-1, 0, 1):
            _diamond(b, sx * xs, top, k * 0.215, 0.017, 0.026)

    b.group("pockets")
    for sx in (-1, 1):
        for sz in (-1, 1):
            _pocket(b, sx * px, sz * pz, 0.088, 8)
    for sz in (-1, 1):
        _pocket(b, 0, sz * (D / 2 - 0.058), 0.074, 8)

    b.group("chalk")
    b.box((0.034, 0.03, 0.034), (-0.385, Y_RAIL1 + 0.014, zl + 0.0), "ballC", bevel=0.005, yaw=22)

    b.group("cue stand")
    base = [(0, 0), (0.15, 0), (0.17, 0.016), (0.17, 0.034), (0.145, 0.05), (0, 0.05)]
    b.lathe(base, (RACK_X, 0, 0), "walnut", seg=8)
    b.lathe([(0.04, 0.05), (0.05, 0.12), (0.036, 0.22), (0.04, 0.58), (0.056, 0.62), (0, 0.62)], (RACK_X, 0, 0), "walnut", seg=8)
    b.lathe([(0, 0.56), (0.17, 0.56), (0.17, 0.58), (0.15, 0.605), (0, 0.605)], (RACK_X, 0, 0), "walnut", seg=8)
    slots = [(RACK_X + 0.105 * math.cos(a), 0.105 * math.sin(a)) for a in (math.radians(k * 60 + 30) for k in range(6))]
    for sx, sz in slots:
        b.lathe([(0.022, 0.6065), (0, 0.6065)], (sx, 0, sz), "dark", seg=6)  # the holes the cues stand in
    for i in (0, 3):
        sx, sz = slots[i]
        _cue(b, "cue_%d" % (0 if i == 0 else 1), sx, 0.052, sz)

    b.group("balls")
    by = Y_FELT + BALL_R
    _ball(b, 0, -0.5, by, 0.0)
    rows = [[1], [10, 2], [3, 8, 11], [12, 4, 5, 13], [6, 14, 15, 7, 9]]
    fx = 0.46  # foot spot (the apex of the rack)
    step = BALL_R * 2 * 0.866 + 0.0008
    for r, row in enumerate(rows):
        for c, n in enumerate(row):
            _ball(b, n, fx + r * step, by, (c - r / 2.0) * (BALL_R * 2 + 0.0008))

    b.anchor("activity_p1", -0.45, 0, 0.95, 180)
    b.anchor("activity_p2", 0.45, 0, -0.95, 0)
    b.anchor("activity_w1", 1.55, 0, 0.3, -90)
    b.anchor("activity_w2", RACK_X - 0.5, 0, -0.35, 90)
    b.anchor("activity_rack", RACK_X, 0, 0.52, 180)


def _diamond(b, x, y, z, a, c):
    b.quad((x - a, y, z), (x, y, z + c), (x + a, y, z), (x, y, z - c), "sight")


def _pocket(b, x, z, r, seg):
    ring = [(r, 0.70), (r, 0.799), (r - 0.026, 0.806), (r - 0.032, 0.783)]
    b.lathe(ring, (x, 0, z), "leather", seg=seg)
    b.lathe([(r - 0.031, 0.7835), (0, 0.7835)], (x, 0, z), "dark", seg=seg)
    bag = [(0, 0.545), (r * 0.62, 0.575), (r * 0.8, 0.625), (r * 0.7, 0.7)]
    b.lathe(bag, (x, 0, z), "net", seg=seg)


def _cue(b, name, x, y, z):
    prof = [(0, 0), (0.018, 0), (0.02, 0.035), (0.023, 0.4), (0.019, 0.5), (0.0145, 1.0), (0.0135, 1.03), (0.0135, 1.05), (0, 1.05)]
    mats = ["dark", "dark", "walnut", "ballA", "cueWood", "white", "ballC", "ballC"]
    b.lathe(prof, (x, y, z), "walnut", node=name, seg=6, mats=mats)


STRIPE = {9: "ballB", 10: "ballC", 11: "ballA", 12: "ballB", 13: "ballC", 14: "ballA", 15: "ballB"}
SOLID = {1: "ballA", 2: "ballB", 3: "ballC", 4: "ballA", 5: "ballB", 6: "ballC", 7: "ballA", 8: "dark", 0: "white"}


def _ball(b, n, x, y, z):
    if n in STRIPE:
        col = STRIPE[n]
        b.sphere(BALL_R, (x, y, z), col, node="ball_%d" % n, seg=8, rings=4, bands=lambda k, c=col: c if k in (1, 2) else "white")
    else:
        b.sphere(BALL_R, (x, y, z), SOLID[n], node="ball_%d" % n, seg=8, rings=4)
