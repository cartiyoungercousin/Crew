"""Bedside table with a lit lamp (0.5 x 0.45 x 0.95): a timber nightstand with a deep drawer and an open shelf holding two books, a warm
glowing table lamp on a ceramic foot and a stack of three books. Front is +z.

Anchor: light (the lamp's shade, where the point light sits). Materials (8): wood, top, drawer, knob, lampBase, glow (emissive),
coral, sky. Variants recolour the lamp base.
"""
import dress_common as D

W, DEP = 0.5, 0.45
TOP_Y = 0.525  # the table top surface


def build(b):
    b.mat("wood", "deskTop")
    b.mat("top", "darkWood")
    b.mat("drawer", "#E3B98C")
    b.mat("knob", "butter")
    b.mat("lampBase", "mint")
    b.mat("glow", "#FFE3AE", emissive="#FFE3AE")
    b.mat("coral", "coral")
    b.mat("sky", "sky")

    b.group("table")
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box((0.045, 0.2, 0.045), (sx * (W / 2 - 0.035), 0.1, sz * (DEP / 2 - 0.035)), "top", bevel=0.005)
    b.box((W - 0.07, 0.02, DEP - 0.07), (0, 0.05, 0), "wood", bevel=0.004)  # the open shelf near the floor
    b.box((W - 0.04, 0.29, DEP - 0.04), (0, 0.2 + 0.145, 0), "wood", bevel=0.008)  # the drawer carcass
    b.box((W, 0.035, DEP), (0, TOP_Y - 0.0175, 0), "top", bevel=0.007)  # the top
    fz = (DEP - 0.04) / 2
    b.box((W - 0.1, 0.22, 0.018), (0, 0.345, fz + 0.009), "drawer", bevel=0.005)  # the drawer front
    b.box((W - 0.17, 0.14, 0.012), (0, 0.345, fz + 0.022), "drawer", bevel=0.004)
    b.cyl(0.009, 0.016, (0, 0.345, fz + 0.026), "knob", seg=6, anchor="c", pitch=90)
    b.sphere(0.017, (0, 0.345, fz + 0.036), "knob", seg=8, rings=4)

    b.group("shelf books")
    D.book(b, (-0.02, 0.06, 0.0), (0.26, 0.04, 0.2), "coral", "drawer", yaw=4)
    D.book(b, (0.01, 0.1, 0.0), (0.23, 0.035, 0.18), "sky", "drawer", yaw=-6)

    b.group("lamp")
    sx, sz = 0.1, -0.06
    shade = D.table_lamp(b, (sx, TOP_Y, sz), "lampBase", "knob", "glow", h=0.42, shade_r=0.125, base_r=0.06)
    b.anchor("light", shade[0], shade[1], shade[2], 0)

    b.group("books")
    top = D.stack_books(
        b,
        (-0.14, TOP_Y, 0.06),
        [(0.24, 0.04, 0.17, "coral", 0.0, 0.0, 12), (0.21, 0.035, 0.15, "sky", 0.01, 0.005, -10), (0.18, 0.03, 0.13, "coral", -0.005, 0.0, 6)],
        "drawer",
    )
