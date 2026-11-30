"""Upper cabinets (1.5 wide x 0.7 tall x 0.38 deep, hang on the wall): a timber carcass with a crown, two shaker doors with bar handles
and a glass-fronted centre door showing mugs and a plate stack on a shelf. Back on the wall plane (z = 0), bottom edge at y = 0.

Materials (8): door, panel, carcass, inner, handle, mugA, mugB, plate. Variants repaint the doors and carcass (timber, sage, sky).
"""
import dress_common as D

W, H, DEPTH = 1.5, 0.7, 0.36
T = 0.022
DOOR_W = 0.488
DOOR_T = 0.022


def shaker_door(b, cx, handle_x):
    D.vframe(b, DOOR_W, H - 0.02, DOOR_T, 0.07, H / 2, "door", cx=cx, z0=DEPTH, bevel=0.004)
    D.vbox(b, DOOR_W - 0.13, H - 0.15, 0.012, cx, H / 2, DEPTH, "panel", grid=(4, 6))
    D.vbox(b, 0.022, 0.15, 0.026, handle_x, 0.2, DEPTH + 0.01, "handle", bevel=0.004)


def glass_door(b, cx, handle_x):
    D.vframe(b, DOOR_W, H - 0.02, DOOR_T, 0.05, H / 2, "door", cx=cx, z0=DEPTH, bevel=0.004)
    D.vbox(b, 0.016, H - 0.1, 0.016, cx, H / 2, DEPTH, "door")
    D.vbox(b, DOOR_W - 0.1, 0.016, 0.016, cx, 0.36, DEPTH, "door")
    D.vbox(b, 0.022, 0.15, 0.026, handle_x, 0.2, DEPTH + 0.01, "handle", bevel=0.004)


def build(b):
    D.wall(b)
    b.mat("door", "trim")
    b.mat("panel", "#F5E7D2")
    b.mat("carcass", "deskTop")
    b.mat("inner", "wallB")
    b.mat("handle", "butter")
    b.mat("mugA", "coral")
    b.mat("mugB", "sky")
    b.mat("plate", "paper")

    b.group("carcass")
    D.vbox(b, W - 0.04, H - 0.04, 0.012, 0, H / 2, 0.0, "inner")
    for sx in (-1, 1):
        b.box((T, H, DEPTH), (sx * (W / 2 - T / 2), H / 2, DEPTH / 2), "carcass", bevel=0.004, skip=("-z",))
        b.box((0.018, H - 2 * T, DEPTH - 0.012), (sx * 0.2457, H / 2, DEPTH / 2 + 0.006), "carcass", skip=("-z",))
    b.box((W - 2 * T, T, DEPTH), (0, H - T / 2, DEPTH / 2), "carcass", skip=("-z",))
    b.box((W - 2 * T, T, DEPTH), (0, T / 2, DEPTH / 2), "carcass", skip=("-z",))
    b.box((0.4733, 0.018, DEPTH - 0.02), (0, 0.36, DEPTH / 2 + 0.002), "carcass", skip=("-z",))  # the glass section's shelf
    b.box((W + 0.03, 0.03, DEPTH + 0.045), (0, H + 0.015, (DEPTH + 0.045) / 2), "carcass", bevel=0.006, skip=("-z",))  # crown

    b.group("doors")
    shaker_door(b, -0.5, -0.285)
    glass_door(b, 0.0, -0.19)
    shaker_door(b, 0.5, 0.285)

    b.group("inside")
    for x, y, m in ((-0.15, 0.372, "mugA"), (-0.04, 0.372, "mugB"), (0.12, 0.372, "mugA")):
        D.props.mug(b, (x, y, 0.15), {"mug": m, "coffee": "mugB" if m == "mugA" else "mugA"}, yaw=-30)
    for k in range(4):
        b.cyl(0.085, 0.012, (0.0, T + k * 0.016, 0.17), "plate", seg=12)
    b.cyl(0.05, 0.05, (0.15, T, 0.15), "mugB", seg=10, r2=0.06)  # a bowl beside the plates
