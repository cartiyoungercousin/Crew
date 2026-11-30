"""Dressed kitchen counter (0.75 x 0.75 x 1.15): a base cabinet in the Kenney kitchenCabinet mould (a plinth, a drawer over two shaker
doors with bar handles) under a stone worktop with a back lip, set with a mint kettle, a blue fruit bowl of apples and lemons, and a
cutting board with a knife. The back is -z, the front +z.

Materials (8): door, frame, top, metal, kettle, bowl, coral, butter. Variants repaint the cabinet (cream, sage, sky).
"""
import dress_common as D  # noqa: F401

W = 0.75
DEP = 0.75
CAB_D = 0.68  # the carcass; the worktop overhangs the front by 0.05
PLINTH = 0.08
CAB_TOP = 0.86
BACK = -DEP / 2
FRONT = BACK + CAB_D  # the carcass front (z)
TOP_Y = CAB_TOP + 0.04  # worktop surface


def kettle(b, x, y, z):
    prof = [(0, 0), (0.07, 0), (0.082, 0.02), (0.09, 0.07), (0.082, 0.12), (0.055, 0.15), (0.03, 0.165), (0, 0.17)]
    b.lathe(prof, (x, y, z), "kettle", seg=12)
    b.cyl(0.026, 0.012, (x, y + 0.168, z), "metal", seg=8)  # lid knob base
    b.sphere(0.017, (x, y + 0.19, z), "metal", seg=6, rings=3)
    b.tube([(x + 0.075, y + 0.06, z), (x + 0.11, y + 0.1, z), (x + 0.14, y + 0.15, z)], 0.015, "kettle", sides=5, radii=[0.02, 0.014, 0.01])  # spout
    # the handle: an arch over the back
    b.tube([(x - 0.07, y + 0.15, z), (x - 0.1, y + 0.13, z), (x - 0.115, y + 0.09, z), (x - 0.095, y + 0.045, z)], 0.0095, "metal", sides=4)


def fruit_bowl(b, x, y, z):
    prof = [(0, 0), (0.045, 0), (0.1, 0.04), (0.125, 0.088), (0.115, 0.088), (0.092, 0.048), (0, 0.03)]
    b.lathe(prof, (x, y, z), "bowl", seg=12)
    # apples and lemons heaped in the bowl
    for dx, dz, dy, m, r in (
        (-0.045, -0.02, 0.075, "coral", 0.042),
        (0.04, -0.03, 0.078, "coral", 0.04),
        (0.005, 0.045, 0.074, "butter", 0.036),
        (0.0, -0.005, 0.115, "coral", 0.038),
        (-0.06, 0.04, 0.09, "butter", 0.032),
    ):
        b.sphere(r, (x + dx, y + dy, z + dz), m, seg=8, rings=4, scale=(1, 0.92, 1))


def build(b):
    b.mat("door", "deskTop")
    b.mat("frame", "darkWood")
    b.mat("top", "#E9E2D6")
    b.mat("metal", "metalDark")
    b.mat("kettle", "mint")
    b.mat("bowl", "sky")
    b.mat("coral", "coral")
    b.mat("butter", "butter")

    b.group("cabinet")
    b.box((W - 0.06, PLINTH, CAB_D - 0.06), (0, PLINTH / 2, BACK + (CAB_D - 0.06) / 2 + 0.01), "frame", bevel=0.004)
    b.box((W, CAB_TOP - PLINTH, CAB_D), (0, PLINTH + (CAB_TOP - PLINTH) / 2, BACK + CAB_D / 2), "frame", bevel=0.008)
    # drawer over two doors
    zf = FRONT + 0.01
    b.box((W - 0.05, 0.16, 0.02), (0, 0.76, zf), "door", bevel=0.005)
    b.box((W - 0.14, 0.09, 0.012), (0, 0.76, zf + 0.012), "door", bevel=0.004)
    for sx in (-1, 1):
        cx = sx * (W / 4)
        b.box((W / 2 - 0.035, 0.57, 0.02), (cx, 0.43, zf), "door", bevel=0.005)
        b.box((W / 2 - 0.13, 0.43, 0.012), (cx, 0.43, zf + 0.012), "door", bevel=0.004)
        b.box((0.014, 0.12, 0.014), (sx * 0.03, 0.64, zf + 0.03), "metal", bevel=0.003)  # bar handle by the centre seam
    b.box((0.14, 0.016, 0.014), (0, 0.76, zf + 0.03), "metal", bevel=0.003)  # drawer bar
    # the stone worktop: the slab, a back lip
    b.group("worktop")
    b.box((W, 0.04, DEP), (0, CAB_TOP + 0.02, 0), "top", bevel=0.006)
    b.box((W, 0.07, 0.02), (0, TOP_Y + 0.035, BACK + 0.01), "top", bevel=0.004)

    b.group("kettle")
    kettle(b, -0.17, TOP_Y, -0.17)
    b.group("fruit")
    fruit_bowl(b, 0.18, TOP_Y, 0.08)
    b.group("board")
    with b.at((-0.14, TOP_Y, 0.15), yaw=14):
        b.box((0.26, 0.022, 0.16), (0, 0.011, 0), "door", bevel=0.005)
        b.cyl(0.012, 0.004, (-0.1, 0.022, 0), "frame", seg=6)  # the hanging hole
        b.box((0.1, 0.008, 0.02), (0.02, 0.026, 0.02), "metal", bevel=0.002)  # the knife blade
        b.box((0.06, 0.016, 0.02), (-0.06, 0.03, 0.02), "frame", bevel=0.003)  # and its handle
        b.sphere(0.024, (0.05, 0.034, -0.04), "butter", seg=8, rings=4, scale=(1, 0.8, 1))  # a lemon
