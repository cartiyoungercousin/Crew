"""Square framed print (0.55 x 0.55, hangs on the wall): a timber frame round a cream mount, a sun-over-hills print with a
little cloud. The back is the wall plane (z = 0), the item's bottom edge is y = 0 (the def's mountY is where that edge hangs).

Materials (7): frame, mount, sky, sun, hillA, hillB, cloud. Variants recolour the print and the frame.
"""
import dress_common as D

W = 0.55
DEPTH = 0.055
BORDER = 0.05
PIC = 0.35


def build(b):
    D.wall(b)
    b.mat("frame", "darkWood")
    b.mat("mount", "trim")
    b.mat("sky", "#BFE3F5")
    b.mat("sun", "butter")
    b.mat("hillA", "leafLight")
    b.mat("hillB", "leafDark")
    b.mat("cloud", "paper")
    cy = W / 2
    x0, x1 = -PIC / 2, PIC / 2
    yb = cy - PIC / 2

    b.group("frame")
    D.vframe(b, W, W, DEPTH, BORDER, cy, "frame", bevel=0.006)
    D.vbox(b, W - 2 * BORDER + 0.004, W - 2 * BORDER + 0.004, 0.026, 0, cy, 0.0, "mount", grid=(8, 8))

    b.group("print")
    D.vbox(b, PIC, PIC, 0.007, 0, cy, 0.026, "sky", grid=(6, 6))
    D.disc(b, 0.058, 0.06, cy + 0.055, 0.033, 0.005, "sun", seg=14)
    for dx, dy, r in ((-0.085, 0.1, 0.022), (-0.055, 0.105, 0.03), (-0.02, 0.1, 0.022)):
        D.disc(b, r, dx, cy + dy, 0.033, 0.005, "cloud", seg=10)
    D.hill(b, x0, x1, yb, 0.075, 0.17, 0.06, 0.033, 0.007, "hillA", peak=0.3)
    D.hill(b, x0, x1, yb, 0.02, 0.085, 0.07, 0.040, 0.007, "hillB", peak=0.78)
