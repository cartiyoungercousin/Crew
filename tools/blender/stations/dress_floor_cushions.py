"""Floor cushions (1.0 x 1.0 x 0.3): a gaming circle on the floor. Two big square cushions (coral and sky), one with a smaller butter
cushion stacked on it, a round lilac pouf, a bowl of popcorn in the middle and two game controllers lying on the sky cushion.

Materials (7): coral, sky, lilac, butter, trim, night, mint. Variants recolour the cushions.
"""
import dress_common as D

CTRL_A = {"body": "trim", "stick": "night", "b1": "coral", "b2": "mint", "b3": "butter", "b4": "sky"}
CTRL_B = {"body": "mint", "stick": "night", "b1": "coral", "b2": "butter", "b3": "trim", "b4": "sky"}


def build(b):
    for n in ("coral", "sky", "lilac", "butter", "trim", "mint"):
        b.mat(n, n)
    b.mat("night", "night")

    b.group("cushions")
    # the big coral cushion with a small butter one on top
    b.box((0.46, 0.14, 0.46), (-0.25, 0.07, -0.2), "coral", yaw=12, bevel=0.04, segs=2)
    b.box((0.34, 0.1, 0.34), (-0.25, 0.19, -0.2), "butter", yaw=-14, bevel=0.035, segs=2)
    # the sky cushion where the controllers lie
    b.box((0.46, 0.13, 0.46), (0.26, 0.065, -0.17), "sky", yaw=-9, bevel=0.04, segs=2)
    # the round pouf
    b.lathe([(0, 0), (0.19, 0), (0.235, 0.035), (0.24, 0.12), (0.2, 0.185), (0.1, 0.205), (0, 0.208)], (-0.02, 0, 0.3), "lilac", seg=14)

    b.group("snacks")
    # the pouf doubles as a snack table: a cream bowl heaped with popcorn
    bx, bz = -0.02, 0.3
    by = 0.205
    b.lathe([(0, 0), (0.06, 0), (0.1, 0.04), (0.115, 0.09), (0.105, 0.09), (0.085, 0.05), (0, 0.035)], (bx, by, bz), "trim", seg=12)
    for dx, dz, dy, m, r in (
        (-0.04, -0.02, 0.08, "butter", 0.03),
        (0.03, -0.03, 0.082, "trim", 0.028),
        (0.035, 0.035, 0.08, "butter", 0.03),
        (-0.03, 0.04, 0.083, "trim", 0.027),
        (0.0, 0.0, 0.108, "butter", 0.032),
        (-0.01, -0.045, 0.104, "trim", 0.025),
    ):
        b.sphere(r, (bx + dx, by + dy, bz + dz), m, seg=6, rings=3)

    b.group("controllers")
    D.props.controller(b, (0.17, 0.13, -0.12), CTRL_A, yaw=-30, k=1.6)
    D.props.controller(b, (0.34, 0.13, -0.25), CTRL_B, yaw=20, k=1.35)
