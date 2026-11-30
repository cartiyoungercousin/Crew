"""Wardrobe (1.05 x 0.55 x 1.9, tall; the bedroom's back wall): a timber wardrobe on a plinth with a stepped crown, two tall doors with
raised panels and brass knobs, and a deep drawer below. Front is +z.

Materials (5): body, panel, plinth, knob, gap. Variants repaint the carcass (white, sage, sky).
"""
import dress_common as D  # noqa: F401

W, DEPTH = 1.04, 0.55
PLINTH = 0.07
BODY_H = 1.75
CARC_D = 0.46  # carcass depth; doors + raised panels add 0.03, the crown reaches just past them
FRONT = CARC_D / 2


def knob(b, x, y):
    b.cyl(0.011, 0.02, (x, y, FRONT + 0.016), "knob", seg=6, anchor="c", pitch=90)
    b.sphere(0.02, (x, y, FRONT + 0.032), "knob", seg=8, rings=4)


def build(b):
    b.mat("body", "deskTop")
    b.mat("panel", "#EBCDA3")
    b.mat("plinth", "darkWood")
    b.mat("knob", "butter")
    b.mat("gap", "#6E4630")

    y_top = PLINTH + BODY_H
    b.group("carcass")
    b.box((W - 0.02, PLINTH, CARC_D - 0.04), (0, PLINTH / 2, 0), "plinth", bevel=0.005)
    b.box((W, BODY_H, CARC_D), (0, PLINTH + BODY_H / 2, 0), "body", bevel=0.012)
    b.box((W, 0.045, 0.52), (0, y_top + 0.0225, 0.0), "plinth", bevel=0.008)  # crown
    b.box((W - 0.06, 0.03, 0.48), (0, y_top + 0.06, 0.0), "plinth", bevel=0.008)  # the cap above it
    # a side panel moulding on each flank
    for sx in (-1, 1):
        b.box((0.01, BODY_H - 0.3, CARC_D - 0.2), (sx * (W / 2), PLINTH + BODY_H / 2 + 0.05, 0), "panel", bevel=0.003)

    b.group("doors")
    door_y0, door_h = 0.46, 1.29
    for sx in (-1, 1):
        cx = sx * 0.2535
        b.box((0.494, door_h, 0.02), (cx, door_y0 + door_h / 2, FRONT + 0.01), "body", bevel=0.006)
        b.box((0.37, 1.0, 0.012), (cx, door_y0 + door_h * 0.5 + 0.06, FRONT + 0.02 + 0.004), "panel", bevel=0.004)
        b.box((0.37, 0.18, 0.012), (cx, door_y0 + 0.12, FRONT + 0.02 + 0.004), "panel", bevel=0.004)
        knob(b, sx * 0.05, door_y0 + door_h * 0.46)
    b.box((0.006, door_h + 0.01, 0.01), (0, door_y0 + door_h / 2, FRONT + 0.016), "gap")  # the seam between the doors
    # the drawer below the doors
    b.box((1.0, 0.36, 0.02), (0, 0.27, FRONT + 0.01), "body", bevel=0.006)
    b.box((0.9, 0.24, 0.012), (0, 0.27, FRONT + 0.024), "panel", bevel=0.004)
    for sx in (-1, 1):
        knob(b, sx * 0.2, 0.27)
    b.box((1.0, 0.006, 0.01), (0, 0.455, FRONT + 0.016), "gap")  # the seam above the drawer
