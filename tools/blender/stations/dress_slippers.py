"""Slippers (0.26 x 0.24 x 0.11): a pair of fluffy closed-toe slippers, rose with a cream footbed, a tan sole and a little cream pom-pom.
Toes point to the front (+z).

Materials (4): sole, upper, foot, pom. Variants recolour the upper.
"""
import dress_common as D  # noqa: F401


def slipper(b, x, z, yaw):
    with b.at((x, 0, z), yaw=yaw):
        b.cyl(0.12, 0.02, (0, 0, 0), "sole", seg=14, scale=(0.46, 1.0), bevel=0.004)  # the sole (an oval, 0.11 x 0.24)
        b.cyl(0.108, 0.012, (0, 0.02, -0.004), "foot", seg=14, scale=(0.4, 1.0))  # the footbed
        # the toe box: a half-ellipsoid dome over the front half
        b.lathe(
            [(0.062, 0.02), (0.06, 0.04), (0.05, 0.062), (0.03, 0.078), (0.0, 0.083)],
            (0, 0, 0.045),
            "upper",
            seg=12,
            scale=(0.95, 1.3),
        )
        b.sphere(0.019, (0, 0.093, 0.075), "pom", seg=6, rings=3)


def build(b):
    b.mat("sole", "#C49B6E")
    b.mat("upper", "rose")
    b.mat("foot", "rugCream")
    b.mat("pom", "trim")

    b.group("pair")
    slipper(b, -0.075, 0.0, 5)
    slipper(b, 0.075, 0.0, -5)
