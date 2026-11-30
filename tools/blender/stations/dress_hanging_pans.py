"""Hanging pans (1.0 wide, hangs on the wall): a steel rail on two timber brackets with S-hooks holding a frying pan, a copper pot, a mint
enamel saucepan, a ladle and a spatula. Pans and pots hang by their long handles with their faces toward the room. Back on the wall
plane (z = 0); the lowest thing (the frying pan's rim) is y = 0, the rail is about 0.5 above.

Materials (7): rail, steel, copper, enamel, slate, night, wood. Variants recolour the enamel and the copper.
"""
import dress_common as D

RAIL_Y = 0.5
RZ = 0.07  # the rail and the hanging plane


def pan(b, x, y, r, depth, body, rim, inner_r, handle_len, handle_mat="slate", handle_w=0.03):
    """A round vessel facing +z, centred (x, y); a straight handle up to the rail."""
    with b.at((x, y, RZ - depth / 2), pitch=90):
        b.cyl(r, depth, (0, 0, 0), body, seg=14, r2=r * 1.06, bevel=0.004)
        b.cyl(r * 1.06, 0.01, (0, depth, 0), rim, seg=14)
        b.cyl(inner_r, 0.004, (0, depth + 0.01, 0), "night", seg=14)
    top = y + r * 0.9
    b.box((handle_w, handle_len, 0.02), (x, top + handle_len / 2, RZ), handle_mat, bevel=0.004)
    b.cyl(0.011, 0.02, (x, top + handle_len - 0.01, RZ + 0.0), "night", seg=6, roll=0)  # the hanging hole (a dark dot)
    return top + handle_len


def s_hook(b, x, y_top, y_low):
    b.box((0.008, y_top - y_low, 0.008), (x, (y_top + y_low) / 2, RZ), "steel")


def build(b):
    D.wall(b)
    b.mat("rail", "metalDark")
    b.mat("steel", "metalMedium")
    b.mat("copper", "terracotta")
    b.mat("enamel", "mint")
    b.mat("slate", "slate")
    b.mat("night", "night")
    b.mat("wood", "deskTop")

    b.group("rail")
    b.cyl(0.011, 0.98, (0.49, RAIL_Y, RZ), "rail", seg=8, roll=90)
    for sx in (-1, 1):
        b.box((0.03, 0.05, RZ + 0.012), (sx * 0.47, RAIL_Y, (RZ + 0.012) / 2), "wood", bevel=0.005, skip=("-z",))
        b.box((0.032, 0.012, 0.012), (sx * 0.47, RAIL_Y + 0.0, 0.0 + 0.006), "wood")  # the plate on the wall

    b.group("vessels")
    # frying pan (slate), centre y so that its rim touches y = 0
    top = pan(b, -0.37, 0.125, 0.125, 0.035, "slate", "steel", 0.105, 0.22)
    s_hook(b, -0.37, RAIL_Y, top - 0.02)
    top = pan(b, -0.13, 0.19, 0.075, 0.1, "copper", "steel", 0.06, 0.19, handle_mat="wood")
    s_hook(b, -0.13, RAIL_Y, top - 0.02)
    top = pan(b, 0.1, 0.2, 0.067, 0.08, "enamel", "steel", 0.053, 0.19, handle_mat="wood")
    s_hook(b, 0.1, RAIL_Y, top - 0.02)

    b.group("utensils")
    # ladle: a long steel stick, a deep bowl facing out
    b.box((0.014, 0.34, 0.014), (0.29, 0.29, RZ), "steel")
    b.sphere(0.047, (0.29, 0.105, RZ), "steel", seg=10, rings=4, scale=(1, 1, 0.5))
    b.cyl(0.034, 0.004, (0.29, 0.105, RZ + 0.021), "night", seg=8, anchor="c", pitch=90)
    s_hook(b, 0.29, RAIL_Y, 0.46)
    # spatula: a wooden handle and a slotted steel turner
    b.box((0.02, 0.21, 0.018), (0.41, 0.35, RZ), "wood", bevel=0.004)
    b.box((0.012, 0.05, 0.016), (0.41, 0.235, RZ), "steel")
    b.box((0.075, 0.1, 0.012), (0.41, 0.175, RZ), "steel", bevel=0.003)
    for sx in (-1, 0, 1):
        b.box((0.008, 0.05, 0.004), (0.41 + sx * 0.02, 0.17, RZ + 0.007), "night")
    s_hook(b, 0.41, RAIL_Y, 0.46)
