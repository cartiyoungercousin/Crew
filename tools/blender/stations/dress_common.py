"""dress_common.py: shared helpers for the interior dressing recipes (tools/blender/stations/dress_*.py).

Wall items (frames, boards, cabinets, rails): the item's BACK is the wall plane z = 0 of the authored frame, the depth runs
toward +z (the front), x is centred on 0 and the item's lowest point sits at y = 0 (so the def's `mountY` is the height of its
bottom edge above the floor). Call `wall(b)` first: it stops the station runner (station_build.py) re-centring the item on z, so
the origin stays on the wall line (the def's footprint then carries dz = d / 2, like the Kenney wall lamp's).

Everything here draws into a kit.Builder; shapes are small and chunky (details proud of their base by 1 cm or more) so the toon
ramp and the ink outline read at thumbnail size.
"""
import math

import bmesh
import props  # noqa: F401  (re-exported: mug, book_row, controller, pillow ...)


def wall(b):
    """Authored on the wall line: keep z = 0 as the wall plane (see the module docstring)."""
    b.center = False


def vframe(b, w, h, depth, border, cy, mat, cx=0.0, z0=0.0, bevel=0.005):
    """A picture-frame ring in the xy plane, back at z0, `depth` thick toward +z, `border` wide. Centre (cx, cy)."""
    with b.at((cx, cy, z0), pitch=90):
        b.frame((w, h), (w - 2 * border, h - 2 * border), 0.0, depth, (0, 0, 0), mat, bevel=bevel, skip=("-y",))


def vsheet(b, w, h, cx, cy, z, mat, nx=6, ny=6):
    """A front-facing (+z) flat sheet cut into nx x ny quads. The pipeline bakes ambient occlusion per vertex: a big plate with only
    four vertices comes out uniformly grey (the corners are all next to a frame), so recessed plates need vertices of their own."""
    bm = bmesh.new()
    vs = [[bm.verts.new((cx - w / 2 + w * i / nx, cy - h / 2 + h * j / ny, z)) for j in range(ny + 1)] for i in range(nx + 1)]
    for i in range(nx):
        for j in range(ny):
            bm.faces.new((vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]))
    b._place(bm, (0, 0, 0))
    b._absorb(bm, None, mat, smooth_default=False)


def vbox(b, w, h, thick, cx, cy, z0, mat, bevel=0.0, grid=None, **kw):
    """A flat panel on the wall: w x h, `thick` toward +z from z0 (the face against the wall is dropped). grid=(nx, ny) swaps its
    front face for a subdivided sheet (see vsheet) so the baked occlusion can shade it as a gradient."""
    b.box((w, h, thick), (cx, cy, z0 + thick / 2), mat, bevel=bevel, skip=(("-z", "+z") if grid else ("-z",)), **kw)
    if grid:
        vsheet(b, w, h, cx, cy, z0 + thick, mat, *grid)


def disc(b, r, cx, cy, z0, thick, mat, seg=12, bevel=0.0):
    """A round plate facing +z: radius r, `thick` toward +z from z0."""
    with b.at((cx, cy, z0), pitch=90):
        b.cyl(r, thick, (0, 0, 0), mat, seg=seg, bevel=bevel)


def zprism(b, pts, cx, cy, z0, thick, mat, roll=0.0, bevel=0.0):
    """A flat shape (front silhouette `pts` = [(x, y)...], relative to (cx, cy)) from z0 toward +z by `thick`."""
    b.prism(pts, thick, (cx, cy, z0 + thick / 2), mat, axis="z", roll=roll, bevel=bevel)


def bump_profile(x0, x1, ybase, hl, hp, hr, peak=0.5, n=8):
    """A hill silhouette (x, y): flat base ybase from x0 to x1; the ridge runs from height hl at the left edge up to hp at
    `peak` (0-1 along x) and down to hr at the right edge."""
    pts = [(x0, ybase), (x1, ybase)]
    for i in range(n, -1, -1):
        u = i / n
        v = u / peak * 0.5 if u < peak else 0.5 + (u - peak) / (1 - peak) * 0.5
        base_h = hl + (hr - hl) * u
        base_p = hl + (hr - hl) * peak
        h = base_h + (hp - base_p) * (0.5 - 0.5 * math.cos(2 * math.pi * v))
        pts.append((x0 + (x1 - x0) * u, ybase + h))
    return pts


def hill(b, x0, x1, ybase, hl, hp, hr, z0, thick, mat, peak=0.5, n=8):
    zprism(b, bump_profile(x0, x1, ybase, hl, hp, hr, peak, n), 0, 0, z0, thick, mat)


def peak_tri(x0, x1, ybase, ytop, apex=0.5, notch=None):
    """A mountain silhouette (a triangle, optionally with a snow-cap notch is handled by a second shape)."""
    return [(x0, ybase), (x1, ybase), (x0 + (x1 - x0) * apex, ytop)]


def leaf_profile(L, W, n=4, k=1.0):
    """A leaf in plan (x along the length, z across): base at the origin, belly toward the tip when k > 1."""
    up, dn = [], []
    for i in range(1, n):
        t = i / n
        hw = W / 2 * math.sin(math.pi * (t**k)) ** 0.85
        up.append((L * t, hw))
        dn.append((L * t, -hw))
    return [(0.0, 0.0)] + up + [(L, 0.0)] + list(reversed(dn))


def leaf(b, at, yaw, tilt, L, W, mat, k=1.0, thick=0.008, n=4):
    """A flat leaf starting at `at`, pointing out along yaw (0 = +x) and tilted up by `tilt` degrees."""
    with b.at(at, yaw=yaw):
        b.prism(leaf_profile(L, W, n, k), thick, (0, 0, 0), mat, axis="y", roll=tilt)


def flower_pot(b, at, r, h, mat, soil=None, seg=10):
    """A tapered pot with a lip and a soil top; `at` is the bottom centre. Returns the y of the soil surface."""
    prof = [(0, 0), (r * 0.66, 0), (r * 0.7, 0.012), (r * 0.94, h - 0.03), (r, h - 0.03), (r, h), (r * 0.9, h)]
    x, y, z = at
    b.lathe(prof, at, mat, seg=seg)
    if soil:
        b.lathe([(r * 0.9, h - 0.025), (0, h - 0.025)], at, soil, seg=seg)
    return y + h - 0.025


def book(b, at, size, cover, pages, yaw=0.0, bevel=0.0):
    """A hardback lying flat. size = (w, t, d); the spine is on the -x side; pages show on the other three. `at` = bottom
    centre. Three small boxes: a bottom board, a top board and the page block (the spine is the left end of the boards)."""
    w, t, d = size
    x, y, z = at
    bd = min(0.007, t * 0.2)
    with b.at((x, y, z), yaw=yaw):
        b.box((w, bd, d), (0, bd / 2, 0), cover, bevel=bevel)
        b.box((w, bd, d), (0, t - bd / 2, 0), cover, bevel=bevel)
        b.box((w - 0.016, t - 2 * bd, d - 0.01), (0.005, t / 2, -0.002), pages)
        b.box((0.012, t - 2 * bd, d), (-w / 2 + 0.006, t / 2, 0), cover)  # the spine


def stack_books(b, at, specs, pages, yaw=0.0):
    """A stack of lying books from `at` (bottom centre) upward. specs = [(w, t, d, cover, dx, dz, dyaw)...]. Returns the top y."""
    x, y, z = at
    top = y
    for (w, t, d, cover, dx, dz, dyaw) in specs:
        book(b, (x + dx, top, z + dz), (w, t, d), cover, pages, yaw=yaw + dyaw)
        top += t
    return top


def table_lamp(b, at, base_mat, stem_mat, shade_mat, h=0.36, shade_r=0.115, base_r=0.055):
    """A bedside lamp: round ceramic foot, short stem, drum shade (emissive) that is wider at the bottom.
    `at` = bottom centre of the foot; total height h. Returns the shade's centre (for the light anchor)."""
    x, y, z = at
    b.lathe([(0, 0), (base_r, 0), (base_r * 1.15, 0.03), (base_r * 0.9, 0.08), (0.022, 0.115), (0.022, 0.135)], at, base_mat, seg=10)
    b.cyl(0.012, h - 0.16, (x, y + 0.135, z), stem_mat, seg=6)
    sh0 = h - 0.17
    b.lathe(
        [(shade_r, sh0), (shade_r * 0.78, h - 0.012), (shade_r * 0.7, h), (0, h)],
        at,
        shade_mat,
        seg=10,
    )
    b.cyl(0.02, 0.014, (x, y + h - 0.004, z), stem_mat, seg=6)  # finial
    return (x, y + sh0 + 0.07, z)
