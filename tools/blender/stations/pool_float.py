"""Pool float: a round inflatable island, 1.5 m across, with a coral top, butter and white stripes, a cup holder and a little
flamingo head, for the swim station. It floats at y = 0 (the item sits on the water plane).

Anchors: activity_p1..p4 (swimmers around the float, facing it; slot frame = the item frame).
Materials (7): shell, top, stripe, stripeB, beak, eye, cup.
"""
import math


def build(b):
    b.mat("shell", "coral")
    b.mat("top", "#F8A39B")
    b.mat("stripe", "paper")
    b.mat("stripeB", "butter")
    b.mat("beak", "orange")
    b.mat("eye", "night")
    b.mat("cup", "sky")

    R = 0.72
    # the ring: a thick torus with stripes of three colours made from short arcs
    b.group("ring")
    n = 12
    for i in range(n):
        a0 = 360.0 * i / n
        m = "shell" if i % 3 == 0 else ("stripe" if i % 3 == 1 else "stripeB")
        pts = []
        for k in range(4):
            ang = math.radians(a0 + 30.0 * k / 3)
            pts.append((R * math.cos(ang), 0.1, R * math.sin(ang)))
        b.tube(pts, 0.12, m, sides=6, caps=False)
    # the soft dome in the middle
    b.group("seat")
    b.cyl(R - 0.1, 0.12, (0, 0.04, 0), "top", seg=14, r2=R - 0.2, bevel=0.03)
    # cup holder + a drink
    b.cyl(0.07, 0.07, (0.2, 0.16, 0.12), "cup", seg=8, r2=0.06)
    # flamingo head: a neck curve and a beak
    b.group("head")
    pts = [(-0.38, 0.14, -0.42), (-0.46, 0.34, -0.5), (-0.5, 0.52, -0.46), (-0.44, 0.62, -0.38)]
    b.tube(pts, 0.045, "shell", sides=6)
    b.sphere(0.075, (-0.43, 0.64, -0.36), "shell", seg=8, rings=4)
    b.box((0.05, 0.035, 0.12), (-0.38, 0.62, -0.28), "beak", bevel=0.01, yaw=-35)
    b.sphere(0.014, (-0.42, 0.68, -0.31), "eye", seg=5, rings=3)

    r = R + 0.55
    for k, a in enumerate((45, 135, 225, 315)):
        ang = math.radians(a)
        x, z = r * math.cos(ang), r * math.sin(ang)
        # facing the float: yaw so the swimmer looks at the centre (three yaw: 0 faces +z)
        yaw = math.degrees(math.atan2(-x, -z))
        b.anchor("activity_p%d" % (k + 1), x, 0, z, yaw)
