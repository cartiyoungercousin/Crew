"""Tall framed plant poster (0.5 x 0.75, hangs on the wall): a light timber frame round a cream mount and a poster: a terracotta pot
with stems and big two-tone leaves on a warm paper ground. Back on the wall plane (z = 0), bottom edge at y = 0.

Materials (6): frame, mount, bg, pot, leafA, leafB. Variants recolour the paper, the frame and the pot.
"""
import math

import dress_common as D

W, H = 0.5, 0.75
DEPTH = 0.055
BORDER = 0.05
PW, PH = 0.36, 0.61


def upright_leaf(L, Wd, n=4, k=1.2):
    """A leaf pointing up the y axis from the origin (front silhouette)."""
    return [(p[1], p[0]) for p in D.leaf_profile(L, Wd, n, k)]


def build(b):
    D.wall(b)
    b.mat("frame", "deskTop")
    b.mat("mount", "trim")
    b.mat("bg", "curtain")
    b.mat("pot", "terracotta")
    b.mat("leafA", "leafDark")
    b.mat("leafB", "leafLight")
    cy = H / 2

    b.group("frame")
    D.vframe(b, W, H, DEPTH, BORDER, cy, "frame", bevel=0.006)
    D.vbox(b, W - 2 * BORDER + 0.004, H - 2 * BORDER + 0.004, 0.026, 0, cy, 0.0, "mount", grid=(5, 8))
    b.group("poster")
    D.vbox(b, PW, PH, 0.007, 0, cy, 0.026, "bg", grid=(5, 8))
    yb = cy - PH / 2
    # the pot: a tapered trapezoid at the bottom centre
    D.zprism(b, [(-0.05, yb + 0.012), (0.05, yb + 0.012), (0.058, yb + 0.1), (-0.058, yb + 0.1)], 0, 0, 0.033, 0.007, "pot")
    D.zprism(b, [(-0.066, yb + 0.1), (0.066, yb + 0.1), (0.066, yb + 0.122), (-0.066, yb + 0.122)], 0, 0, 0.04, 0.007, "pot")
    top = yb + 0.122
    # stems and leaves: (lean angle deg, stem length, leaf length, leaf width, material)
    plan = [
        (0, 0.2, 0.3, 0.17, "leafA"),
        (-26, 0.16, 0.26, 0.15, "leafB"),
        (28, 0.13, 0.26, 0.15, "leafA"),
        (-52, 0.07, 0.2, 0.12, "leafA"),
        (54, 0.06, 0.19, 0.115, "leafB"),
    ]
    z = 0.033
    for i, (ang, sl, ll, lw, mat) in enumerate(plan):
        zz = z + 0.003 * i
        # stem: a thin bar from the pot rim, leaning
        D.zprism(b, [(-0.006, 0.0), (0.006, 0.0), (0.006, sl), (-0.006, sl)], 0, top, zz, 0.005, "leafA" if mat == "leafB" else "leafB", roll=-ang)
        sx, sy = sl * math.sin(math.radians(ang)), sl * math.cos(math.radians(ang))
        prof = upright_leaf(ll, lw)
        D.zprism(b, prof, sx, top + sy, zz + 0.002, 0.007, mat, roll=-ang)
        # a lighter rib down the leaf
        rib = "leafB" if mat == "leafA" else "leafA"
        D.zprism(b, [(-0.004, 0.02), (0.004, 0.02), (0.004, ll * 0.82), (-0.004, ll * 0.82)], sx, top + sy, zz + 0.009, 0.003, rib, roll=-ang)
