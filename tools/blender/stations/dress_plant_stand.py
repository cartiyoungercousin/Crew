"""Plant stand (0.27 x 0.28 x 0.85): a three-legged timber stand with a round top and a cross ring, carrying a coral pot with an aloe-like
rosette of pointed leaves. Fits a 0.25 m grid cell.

Materials (5): wood, pot, soil, leafA, leafB. Variants recolour the pot.
"""
import math

import dress_common as D

LEG_TOP_Y = 0.45


def build(b):
    b.mat("wood", "deskTop")
    b.mat("pot", "coral")
    b.mat("soil", "#6E4630")
    b.mat("leafA", "leafDark")
    b.mat("leafB", "leafLight")

    b.group("stand")
    for k in range(3):
        a = math.radians(90 + k * 120)
        x0, z0 = 0.128 * math.cos(a), 0.128 * math.sin(a)
        x1, z1 = 0.075 * math.cos(a), 0.075 * math.sin(a)
        b.tube([(x0, 0.0, z0), (x1, LEG_TOP_Y, z1)], 0.017, "wood", sides=6, radii=[0.019, 0.015])
    b.torus(0.112, 0.01, (0, 0.2, 0), "wood", major=12, minor=4)  # the cross ring
    b.cyl(0.125, 0.028, (0, LEG_TOP_Y, 0), "wood", seg=12, bevel=0.006)  # the round top
    b.torus(0.122, 0.011, (0, LEG_TOP_Y + 0.03, 0), "wood", major=14, minor=4)  # a raised rim, so it reads as a stand, not a stool
    top = LEG_TOP_Y + 0.028

    b.group("plant")
    D.flower_pot(b, (0, top, 0), 0.085, 0.12, "pot", soil="soil", seg=10)
    y0 = top + 0.115
    # an aloe-like rosette: an outer ring leaning out, an inner ring more upright
    for i in range(9):
        D.leaf(b, (0, y0, 0), i * 40 + 5, 48, 0.19, 0.055, "leafA", k=0.85, thick=0.014)
    for i in range(7):
        D.leaf(b, (0, y0 + 0.01, 0), i * 51 + 22, 70, 0.22, 0.05, "leafB", k=0.85, thick=0.014)
    D.leaf(b, (0, y0 + 0.01, 0), 0, 86, 0.24, 0.045, "leafA", k=0.85, thick=0.014)
