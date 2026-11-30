"""Basketball hoop: a weighted base on little wheels, a tapered pole with a padded lower half, a square backboard with
a target square, an orange rim on a bracket, a net of thin curved strands (a low-poly diamond lattice), and a ball node.

The hoop faces +z. Nodes: ball (origin at its centre; two seam rings travel with it).
Anchors: activity_p1/p2/p3 (shooters, stand), activity_shooter (where the ball leaves the hands), activity_rebound
(where it drops after the net).
Materials (9): base, weight, pole, pad, white, target, orange, seam, wheel.
"""
import math

POLE_Z = -0.30
BOARD_Z = 0.06
RIM_Y = 1.98
RIM_R = 0.225


def build(b):
    b.mat("base", "filing")
    b.mat("weight", "slate")
    b.mat("pole", "neutral")
    b.mat("pad", "butter")
    b.mat("white", "paper")
    b.mat("target", "coral")
    b.mat("orange", "orange")
    b.mat("seam", "ink")
    b.mat("wheel", "night")

    b.group("base")
    b.box((0.84, 0.14, 0.72), (0, 0.07, -0.04), "base", bevel=0.022, segs=2)
    b.box((0.60, 0.03, 0.26), (0, 0.155, 0.04), "weight", bevel=0.008)  # the sand bag lying on the base
    for sx in (-1, 1):
        with b.at((sx * 0.44, 0.05, -0.34), roll=90):
            b.cyl(0.05, 0.05, (0, -0.025, 0), "wheel", seg=8)

    b.group("pole")
    b.lathe([(0.075, 0.14), (0.07, 0.2), (0.052, 0.3), (0.045, 2.3), (0.055, 2.36), (0, 2.36)], (0, 0, POLE_Z), "pole", seg=8)
    b.lathe([(0.078, 0.25), (0.092, 0.27), (0.092, 0.88), (0.078, 0.91)], (0, 0, POLE_Z), "pad", seg=8)  # padded sleeve

    b.group("board")
    b.box((0.07, 0.07, BOARD_Z - POLE_Z + 0.02), (0, 2.31, (POLE_Z + BOARD_Z) / 2 - 0.01), "pole", bevel=0.008)
    b.box((0.05, 0.28, 0.05), (0, 2.12, BOARD_Z - 0.04), "pole", bevel=0.006)  # the board's back brace
    with b.at((0, 2.12, BOARD_Z), pitch=90):  # the board lies in the local XZ plane, thickness along local y
        b.box((1.0, 0.05, 0.64), (0, 0, 0), "white", bevel=0.01)
        b.frame((1.0, 0.64), (0.95, 0.59), 0.025, 0.004, (0, 0, 0), "pole", skip=("-y",))  # a thin edge frame
        b.frame((0.36, 0.27), (0.32, 0.23), 0.025, 0.004, (0, 0, -0.1), "target", skip=("-y",))  # the target square
    b.box((0.07, 0.03, 0.07), (0, RIM_Y, BOARD_Z + 0.06), "orange", bevel=0.005)  # rim bracket
    b.torus(RIM_R, 0.012, (0, RIM_Y, BOARD_Z + 0.04 + RIM_R), "orange", major=12, minor=4)

    b.group("net")
    cz = BOARD_Z + 0.04 + RIM_R
    n = 8
    top_r, bot_r, depth = RIM_R - 0.006, 0.11, 0.34
    for hand in (1, -1):
        for i in range(n):
            a0 = 2 * math.pi * i / n
            pts = []
            for k in range(4):
                s = k / 3.0
                r = top_r + (bot_r - top_r) * s - 0.012 * math.sin(math.pi * s)  # a little belly
                a = a0 + hand * (math.pi / n) * 1.6 * s
                pts.append((r * math.cos(a), RIM_Y - 0.006 - depth * s, cz + r * math.sin(a)))
            b.tube(pts, 0.0048, "white", sides=3)

    b.group("ball")
    bx, by, bz = 0.4, 0.125, 0.46
    b.sphere(0.12, (bx, by, bz), "orange", node="ball", seg=10, rings=6)
    b.torus(0.1215, 0.004, (bx, by, bz), "seam", node="ball", major=10, minor=3)
    b.torus(0.1215, 0.004, (bx, by, bz), "seam", node="ball", major=10, minor=3, roll=90)

    b.anchor("activity_p1", 0, 0, 2.2, 180)
    b.anchor("activity_p2", -1.1, 0, 1.7, 180)
    b.anchor("activity_p3", 1.1, 0, 1.7, 180)
    b.anchor("activity_shooter", 0, 1.75, 2.05, 180)
    b.anchor("activity_rebound", 0.05, 0.12, cz + 0.35, 0)
