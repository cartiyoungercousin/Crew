"""Mailbox: a bevelled wooden post with a footing and a support arm, a rounded-top periwinkle box with a
darker arched door, a brass latch and a little name plate, a red flag on a hinge (node `flag`, rotatable), and a small
tuft of leaves and flowers at the foot.

Node: flag (origin = the hinge pin, on the box's right side near the back; the flag stands up at rest. Rotate it about
the item's z axis: 0 = up (letters waiting), about -90 degrees = down along the side).
Materials (9): post, postDark, body, door, flag, brass, dark, leaf, bloom.
Variants: body (+ door) recolours.
"""
import math

BODY_Y = 0.95  # bottom of the box
BODY_W, BODY_L = 0.28, 0.46
ARCH_R = BODY_W / 2


def arch(w, straight, r, segs=6):
    """(x, y) profile of a box with a semicircular top, bottom at y = 0."""
    pts = [(-w / 2, 0.0), (w / 2, 0.0), (w / 2, straight)]
    for i in range(1, segs):
        a = math.pi * i / segs
        pts.append((r * math.cos(a), straight + r * math.sin(a)))
    pts.append((-w / 2, straight))
    return pts


def build(b):
    b.mat("post", "deskTop")
    b.mat("postDark", "darkWood")
    b.mat("body", "periwinkle")
    b.mat("door", "#6F7CD0")
    b.mat("flag", "red")
    b.mat("brass", "butter")
    b.mat("dark", "night")
    b.mat("leaf", "leafLight")
    b.mat("bloom", "rose")

    b.group("post")
    b.box((0.2, 0.05, 0.2), (0, 0.025, 0), "postDark", bevel=0.01)
    b.box((0.1, BODY_Y - 0.03, 0.1), (0, 0.05 + (BODY_Y - 0.08) / 2, 0), "post", bevel=0.011)
    b.box((0.14, 0.03, 0.14), (0, BODY_Y - 0.015, 0), "postDark", bevel=0.008)  # the post's cap under the box
    b.box((0.09, 0.035, BODY_L - 0.04), (0, BODY_Y - 0.0475, 0.0), "postDark", bevel=0.008)  # the support arm under the box

    b.group("box")
    straight = 0.12
    prof = arch(BODY_W, straight, ARCH_R)
    b.prism(prof, BODY_L, (0, BODY_Y, 0), "body", axis="z", bevel=0.008, bangle=60, smooth_deg=40)
    fz = BODY_L / 2
    dprof = arch(BODY_W - 0.04, straight - 0.015, ARCH_R - 0.02)
    b.prism(dprof, 0.02, (0, BODY_Y + 0.02, fz + 0.002), "door", axis="z", bevel=0.004, bangle=60, smooth_deg=40)
    b.sphere(0.017, (0, BODY_Y + 0.085, fz + 0.022), "brass", seg=8, rings=4)  # latch knob
    # name plate: a brass slip with three short dark strokes for the letters
    b.box((0.13, 0.04, 0.008), (0, BODY_Y + 0.205, fz + 0.015), "brass", bevel=0.003)
    for i, wd in enumerate((0.03, 0.045, 0.025)):
        b.box((wd, 0.008, 0.004), (-0.04 + i * 0.045 + wd / 2 - 0.012, BODY_Y + 0.205, fz + 0.021), "dark")
    # a rim line where the door meets the body
    b.box((BODY_W + 0.012, 0.012, 0.012), (0, BODY_Y + 0.008, fz - 0.004), "door", bevel=0.003)

    b.group("flag")
    px, py, pz = BODY_W / 2 + 0.012, BODY_Y + 0.085, -0.13
    with b.at((px, py, pz), roll=90):
        b.cyl(0.02, 0.018, (0, -0.009, 0), "dark", seg=8, node="flag")  # the hinge pin
    b.box((0.014, 0.19, 0.016), (px + 0.004, py + 0.095, pz), "flag", node="flag", bevel=0.003)
    b.box((0.014, 0.075, 0.12), (px + 0.004, py + 0.16, pz + 0.06), "flag", node="flag", bevel=0.004)
    b.origin("flag", (px, py, pz))

    b.group("tuft")
    for i, (x, z, h, yaw) in enumerate(((0.12, 0.07, 0.11, 10), (0.15, -0.01, 0.15, 40), (0.1, -0.08, 0.12, 80), (0.17, 0.06, 0.09, 0))):
        b.lathe([(0.025, 0), (0.0, h)], (x, 0, z), "leaf", seg=4, yaw=yaw)
    b.cyl(0.006, 0.17, (0.2, 0, -0.04), "leaf", seg=4)
    b.sphere(0.03, (0.2, 0.19, -0.04), "bloom", seg=6, rings=3)
    b.cyl(0.006, 0.12, (0.11, 0, 0.12), "leaf", seg=4)
    b.sphere(0.026, (0.11, 0.14, 0.12), "brass", seg=6, rings=3)
