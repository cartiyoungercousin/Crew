"""Ping-pong table: a bevelled blue top with white boundary and centre lines, folding steel frame with end
stretchers and rubber feet, clamp posts and a net of fine double-sided strands under a white tape, two paddles and a ball.

Nodes: paddle_0, paddle_1 (origin at the grip: where the hand attaches), ball (origin at its centre).
Anchors: activity_p1/p2 (players, stand), activity_w1 (watcher), activity_player_0/1 (where each paddle is held in a rally),
activity_serve (the ball's rest point on the server's side).
Materials (10): top, topDark, line, steel, rubber, strand, padRed, padBlue, wood, ball.
"""

W, D = 2.40, 1.36
TOP_Y = 0.76
THICK = 0.04


def build(b):
    b.mat("top", "#4C7BB7")
    b.mat("topDark", "#3D6396")
    b.mat("line", "paper")
    b.mat("steel", "neutral")
    b.mat("rubber", "night")
    b.mat("strand", "metalMedium")
    b.mat("padRed", "coral")
    b.mat("padBlue", "sky")
    b.mat("wood", "deskTop")
    b.mat("ball", "apricot")

    b.group("top")
    b.box((W, THICK, D), (0, TOP_Y - THICK / 2, 0), "top", bevel=0.008)
    b.box((W - 0.06, 0.05, D - 0.06), (0, TOP_Y - THICK - 0.025, 0), "topDark", bevel=0.006, skip=("-y",))  # the sub-frame
    y = TOP_Y + 0.0009
    lw = 0.022
    b.plate((W - 0.05, lw), (0, y, D / 2 - 0.03), "line", facing="+y")
    b.plate((W - 0.05, lw), (0, y, -D / 2 + 0.03), "line", facing="+y")
    b.plate((lw, D - 0.05), (W / 2 - 0.03, y, 0), "line", facing="+y")
    b.plate((lw, D - 0.05), (-W / 2 + 0.03, y, 0), "line", facing="+y")
    b.plate((W - 0.1, 0.008), (0, y, 0), "line", facing="+y")  # the centre line (doubles' line)

    b.group("frame")
    lx, lz = W / 2 - 0.12, D / 2 - 0.13
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box((0.05, 0.69, 0.05), (sx * lx, 0.015, sz * lz), "steel", anchor="b", bevel=0.007)
            b.cyl(0.036, 0.022, (sx * lx, 0, sz * lz), "rubber", seg=8, r2=0.03)
        b.box((0.04, 0.04, 2 * lz), (sx * lx, 0.17, 0), "steel", bevel=0.006)  # end stretcher
        b.box((0.04, 0.04, 2 * lz), (sx * lx, 0.62, 0), "steel", bevel=0.006)
    b.box((2 * lx, 0.04, 0.04), (0, 0.62, lz), "steel", bevel=0.006)
    b.box((2 * lx, 0.04, 0.04), (0, 0.62, -lz), "steel", bevel=0.006)

    b.group("net")
    nh = 0.152
    ny = TOP_Y + 0.02
    for sz in (-1, 1):
        b.box((0.034, 0.045, 0.1), (0, TOP_Y + 0.025, sz * (D / 2 + 0.005)), "steel", bevel=0.005)  # clamp over the edge
        b.box((0.03, nh + 0.05, 0.03), (0, TOP_Y + (nh + 0.05) / 2, sz * (D / 2 + 0.035)), "steel", bevel=0.005)
        b.sphere(0.022, (0, TOP_Y + nh + 0.056, sz * (D / 2 + 0.035)), "rubber", seg=6, rings=3)
    span = D + 0.07
    b.box((0.012, 0.026, span), (0, ny + nh - 0.002, 0), "line", bevel=0.003)  # white tape
    b.box((0.012, 0.012, span), (0, ny - 0.002, 0), "line", bevel=0.003)  # bottom cord
    n = 18
    for i in range(n):
        z = -D / 2 + 0.03 + (D - 0.06) * i / (n - 1)
        b.plate((0.006, nh - 0.03), (0, ny + nh / 2 - 0.009, z), "strand", yaw=90, both=True)
    for k in range(2):
        b.plate((D - 0.04, 0.005), (0, ny + 0.035 + k * 0.05, 0), "strand", yaw=90, both=True)

    b.group("props")
    _paddle(b, "paddle_0", (-0.78, TOP_Y, 0.42), 20, "padRed")
    _paddle(b, "paddle_1", (0.82, TOP_Y, -0.38), 200, "padBlue")
    b.sphere(0.02, (-0.55, TOP_Y + 0.02, -0.2), "ball", node="ball", seg=8, rings=4)

    b.anchor("activity_p1", -1.55, 0, 0, 90)
    b.anchor("activity_p2", 1.55, 0, 0, -90)
    b.anchor("activity_w1", 0, 0, 1.2, 180)
    b.anchor("activity_player_0", -1.32, 0.95, 0, 90)
    b.anchor("activity_player_1", 1.32, 0.95, 0, -90)
    b.anchor("activity_serve", -0.55, TOP_Y + 0.02, -0.2, 0)


def _paddle(b, name, at, yaw, face):
    x, y, z = at
    r, t = 0.092, 0.011
    blade = [(0, 0), (r, 0), (r, t), (0, t)]
    # blade centre sits 0.13 from the grip along the paddle's own +x; the paddle is turned by `yaw`
    # about the grip
    import math

    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    bx, bz = x + 0.13 * c, z - 0.13 * s
    b.lathe(blade, (bx, y + 0.001, bz), "wood", node=name, seg=10, mats=["wood", "wood", face], scale=(1.0, 1.0))
    # handle: a bevelled stick from the blade to the grip end
    hx, hz = x + 0.04 * c, z - 0.04 * s
    b.box((0.095, 0.014, 0.026), (hx, y + 0.008, hz), "wood", node=name, bevel=0.003, yaw=yaw)
    b.origin(name, (x, y + 0.008, z))
