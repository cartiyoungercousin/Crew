"""Fiddle-leaf fig (0.5 x 0.5 x 1.5, tall potted plant): a terracotta pot on a saucer, a slim leaning trunk and two dozen big two-tone
leaves spiralling up it, the biggest low down and a small upright cluster at the top.

Materials (5): pot, soil, trunk, leafA, leafB. Variants recolour the pot.
"""
import math

import dress_common as D

TRUNK = [(0.0, 0.34, 0.0), (0.025, 0.65, 0.01), (-0.01, 0.98, 0.02), (0.015, 1.22, -0.005), (0.0, 1.36, 0.0)]


def trunk_at(y):
    """x, z of the trunk at height y (piecewise linear through TRUNK)."""
    for (x0, y0, z0), (x1, y1, z1) in zip(TRUNK, TRUNK[1:]):
        if y0 <= y <= y1:
            t = (y - y0) / (y1 - y0)
            return x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
    return TRUNK[-1][0], TRUNK[-1][2]


def build(b):
    b.mat("pot", "terracotta")
    b.mat("soil", "#6E4630")
    b.mat("trunk", "darkWood")
    b.mat("leafA", "leafDark")
    b.mat("leafB", "leafLight")

    b.group("pot")
    b.lathe([(0, 0), (0.14, 0), (0.15, 0.015), (0.17, 0.025), (0.0, 0.025)], (0, 0, 0), "pot", seg=12)  # saucer
    b.lathe(
        [(0, 0.02), (0.1, 0.02), (0.108, 0.04), (0.145, 0.26), (0.158, 0.27), (0.158, 0.31), (0.14, 0.315)],
        (0, 0, 0),
        "pot",
        seg=12,
    )
    b.lathe([(0.14, 0.295), (0, 0.295)], (0, 0, 0), "soil", seg=12)

    b.group("trunk")
    b.tube(TRUNK, 0.022, "trunk", sides=6, radii=[0.03, 0.026, 0.02, 0.016, 0.01])

    b.group("leaves")
    n = 24
    golden = 137.5
    for i in range(n):
        t = i / (n - 1)
        y = 0.62 + t * 0.7  # up the trunk
        x, z = trunk_at(y)
        yaw = i * golden
        size = 1.0 - 0.45 * t
        tilt = 14 + 36 * t
        L, W = 0.27 * size, 0.18 * size
        D.leaf(b, (x, y, z), yaw, tilt, L, W, "leafA" if i % 2 == 0 else "leafB", k=1.3, thick=0.008)
    # a small upright cluster at the very top
    for k in range(4):
        D.leaf(b, (0.0, 1.34, 0.0), k * 90 + 20, 62, 0.17, 0.11, "leafB" if k % 2 else "leafA", k=1.5, thick=0.008)
