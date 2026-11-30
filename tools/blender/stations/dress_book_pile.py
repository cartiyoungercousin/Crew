"""Book pile (0.3 x 0.26 x 0.48): nine hardbacks stacked in a slightly crooked tower, spines turned this way and that, with a mug of coffee
on top. Fits a 0.25 m grid cell.

Materials (6): coral, mint, sky, butter, paper, coffee. Variants recolour the mug (it is the coral).
"""
import dress_common as D

BOOKS = [
    # (w, t, d, cover, dx, dz, yaw)
    (0.260, 0.05, 0.195, "mint", 0.0, 0.0, 6),
    (0.242, 0.04, 0.186, "coral", 0.006, -0.005, -12),
    (0.251, 0.052, 0.186, "sky", -0.008, 0.004, 15),
    (0.223, 0.036, 0.177, "butter", 0.005, 0.0, -6),
    (0.242, 0.046, 0.186, "coral", -0.005, -0.004, 22),
    (0.214, 0.04, 0.167, "mint", 0.007, 0.004, -18),
    (0.233, 0.05, 0.177, "sky", -0.004, 0.0, 8),
    (0.205, 0.036, 0.158, "butter", 0.004, -0.004, -10),
    (0.186, 0.04, 0.149, "coral", 0.0, 0.0, 14),
]


def build(b):
    for n in ("coral", "mint", "sky", "butter"):
        b.mat(n, n)
    b.mat("paper", "paper")
    b.mat("coffee", "#6E4630")

    b.group("books")
    top = D.stack_books(b, (0, 0, 0), BOOKS, "paper")
    b.group("mug")
    D.props.mug(b, (0.01, top, 0.0), {"mug": "coral", "coffee": "coffee"}, yaw=-35)
