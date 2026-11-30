"""Wall shelf (1.2 x 0.28, hangs on the wall): a timber board on two gusset brackets with a row of standing books, a lying stack with a mug
on it and a small potted plant. Back on the wall plane (z = 0), the bracket bottoms are y = 0.

Materials (8): wood, bracket, coral, mint, sky, trim, pot, leaf. Variants recolour the timber.
"""
import dress_common as D

SHELF_Y = 0.2
BOARD_T = 0.03
DEPTH = 0.26
TOP = SHELF_Y + BOARD_T


def build(b):
    D.wall(b)
    b.mat("wood", "deskTop")
    b.mat("bracket", "darkWood")
    b.mat("coral", "coral")
    b.mat("mint", "mint")
    b.mat("sky", "sky")
    b.mat("trim", "trim")
    b.mat("pot", "terracotta")
    b.mat("leaf", "leafLight")

    b.group("shelf")
    b.box((1.2, BOARD_T, DEPTH), (0, SHELF_Y + BOARD_T / 2, DEPTH / 2), "wood", bevel=0.006, skip=("-z",))
    for sx in (-1, 1):
        # a gusset bracket: a right triangle from the wall up to the underside of the board
        b.prism([(0.0, 0.0), (0.0, SHELF_Y), (0.2, SHELF_Y)], 0.026, (sx * 0.4, 0, 0), "bracket", axis="x", bevel=0.004)
        b.box((0.026, 0.08, 0.012), (sx * 0.4, 0.07, 0.006), "bracket")  # the plate on the wall

    b.group("books")
    D.props.book_row(b, -0.57, -0.17, TOP, 0.13, 0.2, ["coral", "mint", "sky", "trim", "sky", "coral", "mint"], seed=5, hmin=0.15, hmax=0.23)
    # a lying stack with a mug on top
    top = D.stack_books(
        b,
        (0.02, TOP, 0.13),
        [(0.22, 0.04, 0.16, "mint", 0.0, 0.0, 4), (0.2, 0.035, 0.15, "coral", 0.01, 0.0, -8), (0.18, 0.03, 0.14, "trim", -0.01, 0.0, 6)],
        "trim",
    )
    D.props.mug(b, (0.02, top, 0.13), {"mug": "sky", "coffee": "bracket"}, yaw=-30)
    # the plant: a terracotta pot and a leafy head
    b.group("plant")
    D.flower_pot(b, (0.42, TOP, 0.13), 0.062, 0.075, "pot", soil="bracket")
    for i in range(7):  # a leafy rosette
        D.leaf(b, (0.42, TOP + 0.07, 0.13), i * 51 + 10, 38 + (i % 2) * 22, 0.13, 0.06, "leaf", k=1.1, thick=0.01)
    D.leaf(b, (0.42, TOP + 0.075, 0.13), 0, 80, 0.15, 0.05, "leaf", k=1.1, thick=0.01)
