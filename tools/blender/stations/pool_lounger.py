"""Pool lounger: a sun lounger with a timber frame, a striped cushion pad, a raised back with a pillow, a rolled towel and a little
side stool with a drink. The long axis runs along z: the head end is at -z, the feet end at +z (the front).

Anchors: activity_p1 (the sunbather's seat, sitting up a little), lie (lying down, one sleeper, head toward -z).
Materials (8): frame, slat, pad, stripe, pillow, towel, glass, ice. Variants: pad colour.
"""
import math


def build(b):
    b.mat("frame", "paper")
    b.mat("slat", "deskTop")
    b.mat("pad", "coral")
    b.mat("stripe", "paper")
    b.mat("pillow", "butter")
    b.mat("towel", "sky")
    b.mat("glass", "#CFE9F7")
    b.mat("ice", "mint")

    W, L = 0.7, 1.95
    z_head, z_foot = -0.97, 0.97
    seat_y = 0.36
    # ---- frame: four short legs on the feet end and the middle, side rails
    b.group("frame")
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.03)
        b.box((0.05, seat_y - 0.05, 0.06), (x, (seat_y - 0.05) / 2, z_foot - 0.07), "frame", bevel=0.008)
        b.box((0.05, seat_y - 0.05, 0.06), (x, (seat_y - 0.05) / 2, -0.15), "frame", bevel=0.008)
        b.box((0.05, 0.05, L - 0.5), (x, seat_y - 0.05, (z_foot + -0.30) / 2 + 0.07), "frame", bevel=0.008)
    # ---- slatted base (feet section), cushion over it
    b.group("seat")
    for i in range(7):
        z = z_foot - 0.1 - i * 0.12
        b.box((W - 0.1, 0.03, 0.095), (0, seat_y - 0.025, z), "slat", bevel=0.006)
    b.box((W - 0.04, 0.09, 0.95), (0, seat_y + 0.025, 0.47), "pad", bevel=0.03, segs=2)
    # stripes across the seat cushion
    for k in range(4):
        b.box((W - 0.05, 0.004, 0.07), (0, seat_y + 0.073, 0.12 + k * 0.22), "stripe", bevel=0.0)
    # ---- the raised back: a frame tilted 32 degrees up toward the head end, cushion on it
    b.group("back")
    with b.at((0, seat_y - 0.01, -0.02), pitch=32):
        # local -z points up-and-back; draw the board along local -z
        b.box((W - 0.04, 0.035, 1.0), (0, 0, -0.5), "slat", bevel=0.008)
        b.box((W - 0.03, 0.08, 0.96), (0, 0.055, -0.5), "pad", bevel=0.03, segs=2)
        for k in range(4):
            b.box((W - 0.05, 0.004, 0.07), (0, 0.098, -0.15 - k * 0.22), "stripe", bevel=0.0)
        for sx in (-1, 1):
            b.box((0.04, 0.05, 1.0), (sx * (W / 2 - 0.02), -0.02, -0.5), "frame", bevel=0.006)
    # a puffy pillow at the head
    b.box((0.4, 0.1, 0.22), (0, seat_y + 0.5, -0.66), "pillow", anchor="c", pitch=32, bevel=0.035, segs=2)
    # rolled towel across the foot
    b.cyl(0.05, W - 0.2, (0, seat_y + 0.12, 0.86), "towel", seg=8, roll=90, anchor="c")
    # ---- side stool with a drink
    b.group("stool")
    sx, sz = W / 2 + 0.34, 0.1
    b.cyl(0.17, 0.03, (sx, 0.3, sz), "slat", seg=10, bevel=0.006)
    for a in (0, 120, 240):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        b.box((0.03, 0.3, 0.03), (sx + 0.11 * c, 0.15, sz + 0.11 * s), "frame", bevel=0.004, pitch=0)
    b.cyl(0.04, 0.1, (sx, 0.33, sz), "glass", seg=8, r2=0.045)
    b.cyl(0.035, 0.012, (sx, 0.41, sz), "ice", seg=8)

    # ---- anchors (item frame: front +z; yaw 0 faces +z, the sunbather looks toward the feet)
    b.anchor("activity_p1", 0, seat_y + 0.16, 0.0, 0)
    b.anchor("lie", 0, seat_y + 0.14, -0.1, 0)
