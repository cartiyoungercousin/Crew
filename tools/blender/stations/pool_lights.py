"""Pool lights: a pair of deck lanterns, a short timber post each with a glowing glass lantern and a little roof, joined by a string of
bulbs. They are what lets the swim station run after dark (activities.ts nightNeedsItem 'poolLights').

Materials (6): post, cap, glow (emissive), frame, cord, bulb (emissive). Two lanterns 1.6 m apart.
"""
import math


def lantern(b, x):
    b.cyl(0.07, 0.08, (x, 0, 0), "cap", seg=8, r2=0.055, bevel=0.01)
    b.cyl(0.04, 0.9, (x, 0.08, 0), "post", seg=8, r2=0.034)
    b.box((0.16, 0.2, 0.16), (x, 1.07, 0), "glow", bevel=0.012)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box((0.018, 0.2, 0.018), (x + sx * 0.08, 1.07, sz * 0.08), "frame", bevel=0.003)
    b.box((0.22, 0.03, 0.22), (x, 1.185, 0), "frame", bevel=0.006)
    b.prism([(-0.13, 0.0), (0.13, 0.0), (0.0, 0.1)], 0.26, (x, 1.2, 0), "cap", axis="x", bevel=0.004)
    b.sphere(0.02, (x, 1.31, 0), "frame", seg=6, rings=3)


def build(b):
    b.mat("post", "deskTop")
    b.mat("cap", "darkWood")
    b.mat("glow", "#FFE3AE", emissive="#FFE3AE")
    b.mat("frame", "slate")
    b.mat("cord", "night")
    b.mat("bulb", "#FFD9A0", emissive="#FFD9A0")
    for x in (-0.8, 0.8):
        lantern(b, x)
    # string of bulbs: a drooping curve between the lantern roofs
    pts = []
    n = 9
    for i in range(n + 1):
        t = i / n
        x = -0.8 + 1.6 * t
        y = 1.12 - 0.22 * math.sin(math.pi * t)
        pts.append((x, y, 0.0))
    b.tube(pts, 0.006, "cord", sides=3)
    for i in range(1, n):
        x, y, z = pts[i]
        b.sphere(0.028, (x, y - 0.03, z), "bulb", seg=6, rings=3)
    b.anchor("light", 0, 1.1, 0, 0)
