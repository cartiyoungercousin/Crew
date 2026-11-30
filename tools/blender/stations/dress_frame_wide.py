"""Wide framed print (0.95 x 0.6, hangs on the wall): a timber frame round a cream mount and a layered landscape print: sky, a sun,
two snow-capped far peaks, a mid hill with three pines and a near hill. Back on the wall plane (z = 0), bottom edge at y = 0.

Materials (8): frame, mount, sky, sun, far, snow, mid, near. Variants recolour the whole print and the frame.
"""
import dress_common as D

W, H = 0.95, 0.60
DEPTH = 0.055
BORDER = 0.05
PW, PH = 0.77, 0.42


def cap(ax, ay, s):
    """A snow cap on a peak whose apex is (ax, ay); s scales it."""
    return [
        (ax - 0.05 * s, ay - 0.06 * s),
        (ax, ay),
        (ax + 0.05 * s, ay - 0.06 * s),
        (ax + 0.025 * s, ay - 0.045 * s),
        (ax, ay - 0.065 * s),
        (ax - 0.025 * s, ay - 0.045 * s),
    ]


def build(b):
    D.wall(b)
    b.mat("frame", "deskTop")
    b.mat("mount", "trim")
    b.mat("sky", "#C6E6F7")
    b.mat("sun", "butter")
    b.mat("far", "#9FA9E6")
    b.mat("snow", "paper")
    b.mat("mid", "leafLight")
    b.mat("near", "leafDark")
    cy = H / 2
    x0, x1 = -PW / 2, PW / 2
    yb = cy - PH / 2

    b.group("frame")
    D.vframe(b, W, H, DEPTH, BORDER, cy, "frame", bevel=0.006)
    D.vbox(b, W - 2 * BORDER + 0.004, H - 2 * BORDER + 0.004, 0.026, 0, cy, 0.0, "mount", grid=(10, 6))

    b.group("print")
    D.vbox(b, PW, PH, 0.007, 0, cy, 0.026, "sky", grid=(8, 5))
    D.disc(b, 0.05, -0.2, yb + 0.29, 0.033, 0.005, "sun", seg=14)
    # far peaks (triangles) with snow caps
    D.zprism(b, D.peak_tri(-0.32, 0.1, yb, yb + 0.29, 0.5), 0, 0, 0.033, 0.006, "far")
    D.zprism(b, D.peak_tri(-0.02, 0.385, yb, yb + 0.25, 0.6), 0, 0, 0.033, 0.006, "far")
    D.zprism(b, cap(-0.11, yb + 0.29, 1.1), 0, 0, 0.039, 0.004, "snow")
    D.zprism(b, cap(0.2122, yb + 0.25, 0.95), 0, 0, 0.039, 0.004, "snow")
    D.hill(b, x0, x1, yb, 0.06, 0.1, 0.07, 0.039, 0.007, "mid", peak=0.65)
    # three pines on the mid hill (triangles)
    for px, ph in ((0.12, 0.1), (0.19, 0.12), (0.26, 0.09)):
        D.zprism(b, [(px - 0.028, yb + 0.1), (px + 0.028, yb + 0.1), (px, yb + 0.1 + ph)], 0, 0, 0.046, 0.006, "near")
    D.hill(b, x0, x1, yb, 0.1, 0.125, 0.015, 0.046, 0.007, "near", peak=0.15)
