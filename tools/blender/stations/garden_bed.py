"""Garden Bed: a raised bed of bevelled boards with corner posts and a capping rail, rich soil in three rows, carrots,
pumpkins and a turnip (CC0 Nature Kit crops, repainted), two seed packets on stakes, two more leaning on the front
board, a trowel in the soil, and a watering can (body, spout with a rose, handle) beside the bed.

Parts from the Kenney Nature Kit (CC0): crop_carrot, crop_pumpkin, crop_turnip. Everything else is original geometry;
the arrangement is Crew's.
Anchors: activity_p1 (the gardener, crouching at the front), activity_gardener (the patch of soil being tended),
activity_can (the watering can's grip).
Materials (11): wood, woodDark, soil, leaf, carrot, pumpkin, paper, can, butter, coral, mint.
"""

W, D = 1.8, 0.96  # outer size of the bed


def build(b):
    b.mat("wood", "deskTop")
    b.mat("woodDark", "darkWood")
    b.mat("soil", "#8A6445")
    b.mat("leaf", "leafLight")
    b.mat("carrot", "apricot")
    b.mat("pumpkin", "orange")
    b.mat("paper", "paper")
    b.mat("can", "sky")
    b.mat("butter", "butter")
    b.mat("coral", "coral")
    b.mat("mint", "mint")

    b.group("frame")
    bh = 0.27
    t = 0.045
    for sz in (-1, 1):
        b.box((W - 0.1, bh - 0.02, t), (0, bh / 2 - 0.005, sz * (D / 2 - t / 2)), "wood", bevel=0.007)
        b.box((W - 0.04, 0.03, t + 0.03), (0, bh + 0.002, sz * (D / 2 - t / 2 + 0.0)), "woodDark", bevel=0.007)  # capping rail
    for sx in (-1, 1):
        b.box((t, bh - 0.02, D - 0.1), (sx * (W / 2 - t / 2), bh / 2 - 0.005, 0), "wood", bevel=0.007)
        b.box((t + 0.03, 0.03, D - 0.04), (sx * (W / 2 - t / 2), bh + 0.002, 0), "woodDark", bevel=0.007)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box((0.075, bh + 0.045, 0.075), (sx * (W / 2 - 0.04), (bh + 0.045) / 2, sz * (D / 2 - 0.04)), "woodDark", bevel=0.01)
    # a board seam: a thin darker plank line along the front and back
    for sz in (-1, 1):
        b.box((W - 0.12, 0.008, 0.006), (0, bh * 0.5, sz * (D / 2 + 0.002)), "woodDark")

    b.group("soil")
    iw, idp = W - 2 * t, D - 2 * t
    sy = 0.215
    b.box((iw, sy, idp), (0, sy / 2, 0), "soil")
    for rz in (-0.26, 0.0, 0.26):
        b.prism([(-0.14, 0), (0.14, 0), (0.1, 0.045), (-0.1, 0.045)], iw - 0.12, (0, sy, rz), "soil", axis="x", bevel=0.006)

    b.group("crops")
    carrot = {"grass": ("leaf", "leafLight"), "leafsFall": ("carrot", "apricot")}
    pumpkin = {"leafsFall": ("pumpkin", "orange"), "grass": ("leaf", "leafLight")}
    turnip = {"grass": ("leaf", "leafLight"), "woodBirch": ("paper", "paper")}
    ry = sy + 0.03
    for x in (-0.66, -0.3, 0.06, 0.42):
        b.kenney("nature", "crop_carrot", (x, ry, -0.26), carrot, fit={"h": 0.34}, yaw=x * 90)
    b.kenney("nature", "crop_pumpkin", (-0.5, ry, 0.0), pumpkin, fit={"w": 0.3})
    b.kenney("nature", "crop_pumpkin", (0.28, ry, 0.02), pumpkin, fit={"w": 0.24}, yaw=60)
    b.kenney("nature", "crop_turnip", (-0.05, ry, 0.27), turnip, fit={"h": 0.28})
    b.kenney("nature", "crop_turnip", (0.5, ry, 0.27), turnip, fit={"h": 0.26}, yaw=90)

    b.group("packets")
    for x, z, head, yaw in ((0.66, 0.2, "coral", -12), (-0.78, -0.12, "mint", 14)):
        _packet_on_stake(b, x, ry, z, head, yaw)
    for x, head, yaw in ((-0.2, "butter", 6), (0.2, "coral", -4)):
        _packet_leaning(b, x, D / 2 + 0.02, head, yaw)

    b.group("trowel")
    b.lathe([(0.014, 0), (0.014, 0.1), (0.018, 0.112), (0, 0.118)], (0.78, ry + 0.01, 0.3), "woodDark", seg=6, pitch=-10)
    b.box((0.05, 0.012, 0.11), (0.78, ry + 0.012, 0.3 + 0.115), "can", bevel=0.003, pitch=-10)

    b.group("watering can")
    cx, cz = -1.14, 0.5
    can_body = [(0, 0), (0.1, 0), (0.108, 0.014), (0.108, 0.2), (0.094, 0.214), (0.07, 0.214)]
    b.lathe(can_body, (cx, 0, cz), "can", seg=10)
    b.lathe([(0.07, 0.214), (0.07, 0.205), (0, 0.205)], (cx, 0, cz), "butter", seg=10)  # the opening
    # spout: a tapered tube to the +x/front side, and a rose on the end
    sp = [(cx + 0.085, 0.05, cz), (cx + 0.16, 0.115, cz), (cx + 0.225, 0.19, cz)]
    b.tube(sp, 0.026, "can", sides=5, radii=[0.034, 0.028, 0.021])
    ex, ey, ez = sp[-1]
    with b.at((ex + 0.012, ey + 0.012, ez), roll=-50):
        b.cyl(0.046, 0.03, (0, 0, 0), "butter", seg=8, r2=0.022)
    # handle: an arc over the top, from back to front
    hp = [(cx - 0.1, 0.2, cz), (cx - 0.15, 0.255, cz), (cx - 0.195, 0.2, cz), (cx - 0.195, 0.12, cz), (cx - 0.15, 0.06, cz), (cx - 0.108, 0.05, cz)]
    b.tube(hp, 0.014, "butter", sides=4)
    b.anchor("activity_can", cx - 0.1, 0.17, cz, 0)

    b.anchor("activity_p1", 0.0, 0, 0.95, 180)
    b.anchor("activity_gardener", 0.1, sy + 0.05, 0.28, 180)


def _packet_on_stake(b, x, y, z, head, yaw):
    with b.at((x, y, z), yaw=yaw):
        b.box((0.012, 0.22, 0.012), (0, 0.11 - 0.03, 0), "wood", bevel=0.002)
        b.box((0.085, 0.115, 0.01), (0, 0.19, 0.012), "paper", bevel=0.002)
        b.box((0.085, 0.032, 0.012), (0, 0.232, 0.014), head)
        b.sphere(0.018, (0, 0.165, 0.018), "leaf", seg=6, rings=3, scale=(1, 0.8, 0.5))


def _packet_leaning(b, x, z, head, yaw):
    with b.at((x, 0.0, z), yaw=yaw, pitch=-10):
        b.box((0.1, 0.14, 0.012), (0, 0.075, 0.0), "paper", bevel=0.002)
        b.box((0.1, 0.04, 0.014), (0, 0.125, 0.001), head)
        b.sphere(0.022, (0, 0.06, 0.007), "carrot" if head == "coral" else "leaf", seg=6, rings=3, scale=(1, 0.8, 0.5))
