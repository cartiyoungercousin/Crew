"""Rug runner (0.8 x 2.5 x 0.02, a walkable hallway rug): a cream wool runner with a coral edge stripe each side, thin teal pinstripes, a
butter centre stripe and a fringe at both ends. Lies along z (the long axis runs front to back at yaw 0).

Materials (4): base, coral, teal, butter. Variants recolour the stripes.
"""
import dress_common as D  # noqa: F401

L = 2.4  # the woven part; the fringes add 0.05 each end
W = 0.8
T = 0.014  # the base thickness; stripes sit on top up to 0.02


def build(b):
    b.mat("base", "rugCream")
    b.mat("coral", "coral")
    b.mat("teal", "rugTeal")
    b.mat("butter", "butter")

    b.group("rug")
    b.box((W, T, L), (0, T / 2, 0), "base", bevel=0.004)
    stripes = [
        (0.325, 0.08, "coral"),
        (-0.325, 0.08, "coral"),
        (0.23, 0.028, "teal"),
        (-0.23, 0.028, "teal"),
        (0.0, 0.14, "butter"),
        (0.115, 0.016, "teal"),
        (-0.115, 0.016, "teal"),
    ]
    for x, w, m in stripes:
        b.box((w, 0.006, L - 0.04), (x, T + 0.003, 0), m, bevel=0.002)

    b.group("fringe")
    n = 13
    for end in (-1, 1):
        for i in range(n):
            x = -W / 2 + 0.03 + i * (W - 0.06) / (n - 1)
            b.box((0.024, 0.006, 0.052), (x, 0.003, end * (L / 2 + 0.026)), "base")
