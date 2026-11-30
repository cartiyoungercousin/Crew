"""Park bench: slatted seat and back in two warm timber tones on slate side frames with rolled armrests, 1.5 m wide. Seats two.

The bench faces +z. Materials (4): slat, slatB, frame, cap.
"""


def build(b):
    b.mat("slat", "deskTop")
    b.mat("slatB", "#E3B98C")
    b.mat("frame", "slate")
    b.mat("cap", "darkWood")
    W = 1.5
    # side frames: legs, arm supports, curved back posts
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.04)
        b.box((0.05, 0.42, 0.05), (x, 0.21, 0.2), "frame", bevel=0.006)
        b.box((0.05, 0.42, 0.05), (x, 0.21, -0.2), "frame", bevel=0.006)
        b.box((0.05, 0.05, 0.52), (x, 0.43, 0.0), "frame", bevel=0.006)
        b.box((0.05, 0.4, 0.05), (x, 0.65, -0.24), "frame", bevel=0.006, pitch=-12)
        b.box((0.06, 0.04, 0.4), (x, 0.66, 0.0), "cap", bevel=0.01)
        b.box((0.05, 0.22, 0.05), (x, 0.55, 0.2), "frame", bevel=0.006)
    # seat slats
    for i in range(4):
        z = 0.2 - i * 0.13
        b.box((W - 0.1, 0.035, 0.1), (0, 0.45, z), "slat" if i % 2 == 0 else "slatB", bevel=0.007)
    # back slats, leaning back a little
    for i in range(3):
        y = 0.62 + i * 0.12
        b.box((W - 0.1, 0.1, 0.03), (0, y, -0.22 - i * 0.025), "slat" if i % 2 == 0 else "slatB", bevel=0.007, pitch=-10)
