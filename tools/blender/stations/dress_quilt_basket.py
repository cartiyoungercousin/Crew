"""Quilt basket (0.53 x 0.44 x 0.44): a woven oval basket (rope-ribbed bands in two timber tones, a rim, two rope handles) holding a folded
patchwork quilt (a coral underfold, a cream top fold with a four-by-three patchwork of butter, mint, coral and sky) and a corner
draped over the front rim.

Materials (7): weaveA, weaveB, quilt, coral, sky, butter, mint. Variants recolour the quilt.
"""
import dress_common as D  # noqa: F401

R = 0.205  # the basket's mean radius along x
ZS = 0.96  # the depth squeeze
TOP = 0.37  # the rim height


def basket_profile():
    prof = [(0.0, 0.0), (R - 0.03, 0.0)]
    mats = ["weaveB"]
    y = 0.0
    n = 7
    step = (TOP - 0.02) / n
    for i in range(n):
        ra = R + 0.012 + 0.006 * i / n + (0.01 if i % 2 == 0 else 0.0)
        prof.append((ra, y + 0.004))
        mats.append("weaveB" if i % 2 else "weaveA")
        y += step
        prof.append((ra, y))
        mats.append("weaveB" if i % 2 else "weaveA")
    # the rim: out, over and down inside
    prof += [(R + 0.032, TOP), (R + 0.012, TOP + 0.008), (R - 0.006, TOP - 0.012), (R - 0.006, 0.05), (0.0, 0.05)]
    mats += ["weaveA", "weaveA", "weaveB", "weaveB", "weaveB"]
    return prof, mats[: len(prof) - 1]


def build(b):
    b.mat("weaveA", "deskTop")
    b.mat("weaveB", "#C99B68")
    b.mat("quilt", "rugCream")
    for n in ("coral", "sky", "butter", "mint"):
        b.mat(n, n)

    b.group("basket")
    prof, mats = basket_profile()
    b.lathe(prof, (0, 0, 0), "weaveA", seg=14, mats=mats, scale=(1.0, ZS))
    for sx in (-1, 1):  # rope handles
        pts = [(sx * (R + 0.02), 0.27, -0.06), (sx * (R + 0.042), 0.3, -0.045), (sx * (R + 0.052), 0.315, 0.0), (sx * (R + 0.042), 0.3, 0.045), (sx * (R + 0.02), 0.27, 0.06)]
        b.tube(pts, 0.012, "weaveB", sides=4)

    b.group("quilt")
    b.box((0.37, 0.07, 0.31), (0.0, TOP - 0.02, 0.0), "coral", bevel=0.012, segs=2)
    b.box((0.4, 0.06, 0.32), (0.0, TOP + 0.03, 0.0), "quilt", bevel=0.012, segs=2)
    top = TOP + 0.06
    cols = ["butter", "mint", "coral", "sky"]
    for i in range(4):
        for j in range(3):
            b.box((0.088, 0.008, 0.088), (-0.135 + i * 0.09, top + 0.004, -0.095 + j * 0.095), cols[(i + j) % 4], bevel=0.002)
    # a corner of the quilt draped over the front rim
    b.box((0.2, 0.13, 0.02), (0.07, TOP - 0.05, 0.2), "sky", bevel=0.006, pitch=-6)
    b.box((0.2, 0.045, 0.03), (0.07, TOP + 0.015, 0.185), "sky", bevel=0.01, segs=2)
