"""Coat hooks (0.9 wide, hangs on the wall): a timber rail with a hat-shelf cap and three turned hooks holding a coral coat, a
striped scarf and a straw hat. Back on the wall plane (z = 0); the lowest thing (the coat hem) is y = 0, the rail is 0.5-0.6 above.

Materials (7): rail, dark, coat, coatDark, scarf, stripe, hat. Variants recolour the coat and the scarf.
"""
import dress_common as D

RAIL_Y = 0.55


def hook(b, x, y):
    D.disc(b, 0.026, x, y, 0.022, 0.01, "dark", seg=8)
    with b.at((x, y, 0.03), pitch=90):
        b.cyl(0.011, 0.058, (0, 0, 0), "dark", seg=6)
    b.cyl(0.011, 0.044, (x, y - 0.011, 0.077), "dark", seg=6)
    b.sphere(0.019, (x, y + 0.036, 0.077), "dark", seg=6, rings=3)


def coat(b, x):
    b.prism([(-0.105, 0.47), (0.105, 0.47), (0.138, 0.0), (-0.138, 0.0)], 0.07, (x, 0, 0.1), "coat", axis="z", bevel=0.01)  # an A-line body
    b.box((0.21, 0.05, 0.09), (x, 0.495, 0.1), "coatDark", bevel=0.01)  # collar
    b.box((0.25, 0.034, 0.078), (x, 0.26, 0.1), "coatDark", bevel=0.006)  # belt
    for sx, roll in ((-1, 9), (1, -9)):
        b.box((0.07, 0.36, 0.062), (x + sx * 0.15, 0.27, 0.1), "coat", bevel=0.01, roll=roll)
    for sx in (-1, 1):
        b.box((0.07, 0.028, 0.012), (x + sx * 0.07, 0.12, 0.139), "coatDark", bevel=0.003)  # pocket flaps
    for y in (0.42, 0.34, 0.19):
        D.disc(b, 0.012, x, y, 0.135, 0.01, "hat", seg=8)  # buttons
    b.box((0.035, 0.07, 0.012), (x, 0.53, 0.075), "coatDark")  # the hanger loop up to the hook


def scarf(b, x):
    b.box((0.09, 0.4, 0.022), (x, 0.36, 0.045), "scarf", bevel=0.006)  # back strip
    b.box((0.09, 0.46, 0.024), (x, 0.33, 0.115), "scarf", bevel=0.006)  # front strip
    b.box((0.09, 0.03, 0.115), (x, 0.568, 0.078), "scarf", bevel=0.006)  # over the hook
    for y in (0.14, 0.24, 0.34, 0.44):
        b.box((0.093, 0.032, 0.027), (x, y, 0.115), "stripe", bevel=0.003)
    for i in range(5):
        b.box((0.012, 0.04, 0.012), (x - 0.036 + i * 0.018, 0.075, 0.115), "scarf")  # fringe


def hat(b, x):
    # a straw hat hung by its brim, crown facing out
    with b.at((x, 0.41, 0.045), pitch=90):
        b.cyl(0.12, 0.012, (0, 0, 0), "hat", seg=14, bevel=0.003)
        b.cyl(0.07, 0.075, (0, 0.012, 0), "hat", seg=14, bevel=0.005)
        b.cyl(0.074, 0.024, (0, 0.016, 0), "coatDark", seg=14)  # the band


def build(b):
    D.wall(b)
    b.mat("rail", "deskTop")
    b.mat("dark", "darkWood")
    b.mat("coat", "coral")
    b.mat("coatDark", "#E0706A")
    b.mat("scarf", "sky")
    b.mat("stripe", "trim")
    b.mat("hat", "#F2DC9B")

    b.group("rail")
    D.vbox(b, 0.9, 0.1, 0.022, 0, RAIL_Y, 0.0, "rail", bevel=0.006)
    D.vbox(b, 0.94, 0.022, 0.05, 0, RAIL_Y + 0.061, 0.0, "dark", bevel=0.005)
    b.group("hooks")
    for x in (-0.3, 0.0, 0.3):
        hook(b, x, RAIL_Y)
    b.group("things")
    coat(b, -0.3)
    scarf(b, 0.0)
    hat(b, 0.3)
