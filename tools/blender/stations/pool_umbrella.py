"""Pool umbrella: a parasol with a weighted round base, a wooden pole, a scalloped canopy of eight coral and white wedges and a
little brass finial. 2.2 m tall, canopy 1.9 m across.

Materials (6): base, pole, coral, paper, brass, rim.
"""
import math


def build(b):
    b.mat("base", "filing")
    b.mat("pole", "deskTop")
    b.mat("coral", "coral")
    b.mat("paper", "paper")
    b.mat("brass", "butter")

    b.group("base")
    b.cyl(0.34, 0.12, (0, 0, 0), "base", seg=12, r2=0.3, bevel=0.025)
    b.cyl(0.06, 0.1, (0, 0.12, 0), "pole", seg=8, r2=0.045)
    b.group("pole")
    b.cyl(0.032, 2.05, (0, 0.2, 0), "pole", seg=8, r2=0.026)

    b.group("canopy")
    H = 2.3  # canopy top
    R = 0.95
    drop = 0.4
    n = 8
    for i in range(n):
        a0 = 2 * math.pi * i / n
        a1 = 2 * math.pi * (i + 1) / n
        m = "coral" if i % 2 == 0 else "paper"
        # two rings per wedge: the apex ring (r 0.05) and the rim ring, drawn as two stacked quads
        # for a gentle dome
        rings = [(0.05, H), (R * 0.55, H - 0.13), (R, H - drop)]
        for j in range(2):
            r0, y0 = rings[j]
            r1, y1 = rings[j + 1]
            p = [
                (r0 * math.cos(a0), y0, r0 * math.sin(a0)),
                (r0 * math.cos(a1), y0, r0 * math.sin(a1)),
                (r1 * math.cos(a1), y1, r1 * math.sin(a1)),
                (r1 * math.cos(a0), y1, r1 * math.sin(a0)),
            ]
            b.facing(p, m, (math.cos((a0 + a1) / 2), 1.0, math.sin((a0 + a1) / 2)))
        # scalloped hem: a small pendant triangle-ish quad under each wedge
        mid = (a0 + a1) / 2
        hem = [
            (R * math.cos(a0), H - drop, R * math.sin(a0)),
            (R * math.cos(a1), H - drop, R * math.sin(a1)),
            (R * 0.96 * math.cos(mid + 0.02), H - drop - 0.07, R * 0.96 * math.sin(mid + 0.02)),
            (R * 0.96 * math.cos(mid - 0.02), H - drop - 0.07, R * 0.96 * math.sin(mid - 0.02)),
        ]
        b.facing(hem, m, (math.cos(mid), 0, math.sin(mid)))
    b.sphere(0.045, (0, H + 0.02, 0), "brass", seg=8, rings=4)
    b.cyl(0.03, 0.06, (0, H - 0.01, 0), "brass", seg=8)
