"""Lamp post: a slate fluted base, a slim pole, a curved arm and a glowing lantern with a little cap. 3.3 m tall. Used twice:
as the catalog item `lampPost` (a yard lamp) and, through tools/blender/architecture/street.py, as the street kit's lamp.

Anchor: light (where the point light sits). Materials (5): post, trim, glow (emissive), cap, base.
"""
import math


def draw(b, height=3.3):
    b.mat("post", "slate")
    b.mat("trim", "#6B6B8A")
    b.mat("glow", "#FFE3AE", emissive="#FFE3AE")
    b.mat("cap", "darkWood")
    b.mat("base", "#8E8579")
    # base: a stepped plinth and a fluted bell
    b.cyl(0.2, 0.1, (0, 0, 0), "base", seg=8, bevel=0.015)
    b.lathe([(0.0, 0.1), (0.15, 0.1), (0.13, 0.2), (0.075, 0.5), (0.055, 0.7), (0.0, 0.7)], (0, 0, 0), "post", seg=8)
    b.cyl(0.075, 0.04, (0, 0.62, 0), "trim", seg=8)
    # pole
    b.cyl(0.045, height - 1.2, (0, 0.7, 0), "post", seg=8, r2=0.036)
    b.cyl(0.06, 0.05, (0, height - 0.58, 0), "trim", seg=8)
    # curved arm toward +x
    pts = []
    for i in range(7):
        t = i / 6
        a = math.pi / 2 * t
        pts.append((0.38 * (1 - math.cos(a)), height - 0.5 + 0.34 * math.sin(a) + 0.0, 0.0))
    b.tube(pts, 0.026, "post", sides=6)
    lx, ly = 0.38, height - 0.16
    # lantern: glass box with cap, finial
    b.box((0.2, 0.26, 0.2), (lx, ly - 0.17, 0), "glow", bevel=0.014)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box((0.02, 0.26, 0.02), (lx + sx * 0.1, ly - 0.17, sz * 0.1), "post", bevel=0.003)
    b.box((0.26, 0.03, 0.26), (lx, ly - 0.025, 0), "post", bevel=0.008)
    b.prism([(-0.16, 0.0), (0.16, 0.0), (0.0, 0.11)], 0.32, (lx, ly - 0.01, 0), "cap", axis="x", bevel=0.004)
    b.sphere(0.025, (lx, ly + 0.11, 0), "trim", seg=6, rings=3)
    b.box((0.2, 0.025, 0.2), (lx, ly - 0.315, 0), "post", bevel=0.006)
    b.anchor("light", lx, ly - 0.17, 0, 0)


def build(b):
    draw(b)
