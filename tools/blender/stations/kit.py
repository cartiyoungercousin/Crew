"""kit.py: a small procedural modelling kit for the hero leisure stations (Blender 4.5, headless, bmesh only).

Every station recipe (tools/blender/stations/<script>.py) is a `build(b)` function that draws into a `Builder`.
Geometry is authored in THREE.JS AXES (x right, y up, z toward the viewer = the front of the item), exactly like
the catalog specs and the defs' anchors, and converted to Blender (x, -z, y) once, at the end. Item frame: front
is +z; the runner recentres the finished item on x/z and sits it on y = 0 (anchors move with it), so a recipe can
be drawn around whatever origin is convenient.

What the kit does for you (the "hand-made" look):
  * every hard edge can carry a small bevel (`bevel=0.01`): toon bands read much better on a chamfered edge;
  * lathes (turned legs, bottles, lamp bases) with smooth sides and hard rims (sharp edges are marked, so the
    glTF exporter splits the normals there);
  * flat colour materials by name (palette token or #hex), `emissive` for the lit parts;
  * parts without `node` merge into the item's one body mesh; `node="ball_3"` keeps a part as its own node with a
    chosen origin (`origin=`, default its bounding-box centre) so the game can move, spin or swap it.

Triangle bookkeeping: `b.tris()` counts what a part set costs, the runner prints a per-part-group summary.
"""
import math
import os
import sys
from contextlib import contextmanager

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import common as C  # noqa: E402

# three.js (x, y, z) -> Blender (x, -z, y): a proper rotation (det +1), so winding is preserved
TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
FROM_BLENDER = TO_BLENDER.inverted()

PAL = {
    "coral": "#F28B82",
    "apricot": "#F6B26B",
    "butter": "#E8C547",
    "mint": "#7CC9A2",
    "sky": "#74B9E8",
    "periwinkle": "#8E9BEA",
    "lilac": "#C19BE0",
    "rose": "#EE8FB8",
    "floor": "#E3BE94",
    "floorEdge": "#B98D63",
    "wallA": "#FBF1E1",
    "wallB": "#F5E7D2",
    "trim": "#FFF9EE",
    "wainscot": "#EAD3B5",
    "terracotta": "#E0906A",
    "filing": "#A9BFD6",
    "ink": "#5A4636",
    "deskTop": "#D9A877",
    "darkWood": "#A9794F",
    "fabricBlue": "#8FA9C4",
    "neutral": "#DCD6CC",
    "rugTeal": "#9CC7BE",
    "rugCream": "#F6EBD8",
    "leafLight": "#8CC98A",
    "leafDark": "#5FA873",
    "paper": "#FFFDF6",
    "sticky": "#FFE7A3",
    "curtain": "#F6C9B8",
    # derived steps
    "walnut": "#8A5A3B",  # darkWood one step deeper (pool table, cue rack)
    "walnutDark": "#6E4630",
    "metalMedium": "#C7BFB2",
    "metalDark": "#8E8579",
    "slate": "#4A4A6A",  # the arcade's deck (periwinkle, darkened)
    "night": "#2B2A3A",  # the darkest cool tone: bezels, pocket holes
    "orange": "#F08A5D",  # the primary button / basketball
    "red": "#E5484D",  # semantic error red: flags, joystick ball
}


def rad(d):
    return math.radians(d)


def color(c):
    return PAL.get(c, c)


class Builder:
    def __init__(self, item_id, job=None):
        self.id = item_id
        self.job = job or {}
        self.mat_names = []  # global order
        self.mat_hex = {}  # name -> hex
        self.mat_emit = {}  # name -> hex of emission
        self.bms = {}  # node name (None = body) -> bmesh
        self.node_origin = {}  # node name -> Vector (three axes) or None for bbox centre
        self.anchors = {}  # name -> {x,y,z,yaw(deg), + extras}
        self.center = True
        self.groups = {}  # label -> tris (dev summary)
        self._group = "body"
        self._frames = [Matrix.Identity(4)]  # local frames pushed by `with b.at(...)`

    def mat(self, name, hexc, emissive=None):
        hexc = color(hexc)
        if name in self.mat_hex and (self.mat_hex[name] != hexc.upper() or self.mat_emit.get(name) != emissive):
            raise ValueError("material %r redefined with a different colour" % name)
        if name not in self.mat_hex:
            self.mat_names.append(name)
        self.mat_hex[name] = hexc.upper()
        if emissive:
            self.mat_emit[name] = color(emissive).upper()
        return name

    def _mi(self, name):
        if name not in self.mat_hex:
            raise KeyError("material %r not defined (b.mat(...) first)" % name)
        return self.mat_names.index(name)

    def group(self, label):
        """Dev bookkeeping only: tri counts are summed per label."""
        self._group = label

    def _target(self, node):
        return self.bms.setdefault(node, bmesh.new())

    @staticmethod
    def _pose(at, yaw=0, pitch=0, roll=0):
        return (
            Matrix.Translation(Vector(at))
            @ Matrix.Rotation(rad(yaw), 4, "Y")
            @ Matrix.Rotation(rad(pitch), 4, "X")
            @ Matrix.Rotation(rad(roll), 4, "Z")
        )

    def _place(self, bm, at, yaw=0, pitch=0, roll=0):
        bmesh.ops.transform(bm, matrix=self._frames[-1] @ self._pose(at, yaw, pitch, roll), verts=bm.verts)

    @contextmanager
    def at(self, pos, yaw=0, pitch=0, roll=0):
        """A local frame: inside the block every `at` is relative to this pose (a slanted control deck, a tilted
        screen, a sign leaning back). Frames nest. Use b.world(p) to get a point back in the item frame."""
        self._frames.append(self._frames[-1] @ self._pose(pos, yaw, pitch, roll))
        try:
            yield
        finally:
            self._frames.pop()

    def world(self, p):
        v = self._frames[-1] @ Vector(p)
        return (v.x, v.y, v.z)

    def _absorb(self, src, node, mat, smooth_default=None):
        """Copy a part's faces into the node's bmesh. `mat` is a material name or a callable(face) -> name."""
        tgt = self._target(node)
        vmap = {v: tgt.verts.new(v.co) for v in src.verts}
        n = 0
        for f in src.faces:
            try:
                nf = tgt.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            name = mat(f) if callable(mat) else mat
            nf.material_index = self._mi(name)
            nf.smooth = f.smooth if smooth_default is None else smooth_default
            n += len(f.verts) - 2
        for e in src.edges:
            te = tgt.edges.get((vmap[e.verts[0]], vmap[e.verts[1]]))
            if te is not None:
                te.smooth = e.smooth
        self.groups[self._group] = self.groups.get(self._group, 0) + n
        src.free()

    @staticmethod
    def _bevel(bm, width, segs=1, angle=28):
        if width <= 0:
            return
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > rad(angle)]
        if not edges:
            return
        res = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=width,
            offset_type="OFFSET",
            segments=segs,
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
        if segs > 1:
            for f in res["faces"]:
                f.smooth = True

    def box(self, size, at, mat, node=None, anchor="c", yaw=0, pitch=0, roll=0, bevel=0.0, segs=1, skip=()):
        """A box. size = (w, h, d) three axes; `at` is its centre (anchor 'c') or bottom-centre ('b').

        skip: faces to drop after bevelling, any of '+y' '-y' '+x' '-x' '+z' '-z' (hidden faces cost triangles).
        """
        w, h, d = size
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co = Vector((v.co.x * w, v.co.y * h, v.co.z * d))
        if anchor == "b":
            for v in bm.verts:
                v.co.y += h / 2
        self._bevel(bm, bevel, segs)
        if skip:
            self._skip_faces(bm, skip)
        self._place(bm, at, yaw, pitch, roll)
        self._absorb(bm, node, mat)

    @staticmethod
    def _skip_faces(bm, skip):
        axes = {"+y": (1, 1), "-y": (1, -1), "+x": (0, 1), "-x": (0, -1), "+z": (2, 1), "-z": (2, -1)}
        kill = []
        for f in bm.faces:
            for key in skip:
                ax, sg = axes[key]
                if f.normal[ax] * sg > 0.98:
                    kill.append(f)
                    break
        bmesh.ops.delete(bm, geom=kill, context="FACES")

    def prism(self, profile, width, at, mat, node=None, axis="x", yaw=0, pitch=0, roll=0, bevel=0.0, segs=1, bangle=28, smooth_deg=None):
        """Extrude a polygon along an axis. profile = [(a, b)...]: for axis 'x' it is (z, y) (a side silhouette
        extruded across the width), for axis 'z' it is (x, y) (a front silhouette), for axis 'y' it is (x, z) (a
        plan view extruded upward). `at` is the extrusion centre; for 'y' the bottom.
        bangle: only edges sharper than this get the bevel. smooth_deg: shade every face smooth and keep only the
        edges sharper than this hard (an arched top stays round while the caps stay crisp)."""
        bm = bmesh.new()
        h = width / 2.0

        def pt(a, b, t):
            if axis == "x":
                return Vector((t, b, a))
            if axis == "z":
                return Vector((a, b, t))
            return Vector((a, t, b))

        lo = [bm.verts.new(pt(a, b, -h if axis != "y" else 0.0)) for a, b in profile]
        hi = [bm.verts.new(pt(a, b, h if axis != "y" else width)) for a, b in profile]
        n = len(profile)
        bm.faces.new(lo)
        bm.faces.new(list(reversed(hi)))
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((lo[i], lo[j], hi[j], hi[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._bevel(bm, bevel, segs, bangle)
        if smooth_deg is not None:
            for f in bm.faces:
                f.smooth = True
            for e in bm.edges:
                if len(e.link_faces) == 2:
                    e.smooth = math.degrees(e.calc_face_angle(0.0)) <= smooth_deg
        self._place(bm, at, yaw, pitch, roll)
        self._absorb(bm, node, mat)

    def lathe(self, profile, at, mat, node=None, seg=8, mats=None, yaw=0, pitch=0, roll=0, scale=(1.0, 1.0), sharp=40, smooth=True):
        """Revolve a (radius, y) profile about the vertical axis. List it bottom to top for outward faces (a
        closed cross-section goes round clockwise as seen from the +x side, like (0,0) (r,0) (r,h) (0,h)).
        Points with radius 0 become single apex vertices. mats = optional per-band material names (band i lies
        between profile point i and i+1). Edges where the profile turns more than `sharp` degrees stay hard."""
        bm = bmesh.new()
        rings = []
        for r, y in profile:
            if r <= 1e-7:
                rings.append([bm.verts.new((0.0, y, 0.0))])
            else:
                rings.append(
                    [
                        bm.verts.new((r * scale[0] * math.cos(2 * math.pi * j / seg), y, r * scale[1] * math.sin(2 * math.pi * j / seg)))
                        for j in range(seg)
                    ]
                )
        bands = {}
        for i in range(len(profile) - 1):
            a, b = rings[i], rings[i + 1]
            for j in range(seg):
                k = (j + 1) % seg
                if len(a) == 1 and len(b) == 1:
                    continue
                if len(a) == 1:
                    f = bm.faces.new((a[0], b[k], b[j]))
                elif len(b) == 1:
                    f = bm.faces.new((a[j], b[0], a[k]))
                else:
                    f = bm.faces.new((a[j], b[j], b[k], a[k]))
                f.smooth = smooth
                bands[f] = i
        if smooth:
            # hard rims: ring i is sharp when the profile turns by more than `sharp` degrees there
            for i in range(1, len(profile) - 1):
                p0, p1, p2 = Vector(profile[i - 1]), Vector(profile[i]), Vector(profile[i + 1])
                d0, d1 = (p1 - p0), (p2 - p1)
                if d0.length < 1e-9 or d1.length < 1e-9:
                    continue
                if math.degrees(d0.angle(d1)) > sharp:
                    ring = rings[i]
                    if len(ring) > 1:
                        for j in range(seg):
                            e = bm.edges.get((ring[j], ring[(j + 1) % seg]))
                            if e:
                                e.smooth = False
            for idx in (0, len(profile) - 1):
                ring = rings[idx]
                if len(ring) > 1:
                    for j in range(seg):
                        e = bm.edges.get((ring[j], ring[(j + 1) % seg]))
                        if e:
                            e.smooth = False
        self._place(bm, at, yaw, pitch, roll)
        if mats:
            self._absorb(bm, node, lambda f: mats[bands.get(f, 0)] if f in bands else mats[0])
        else:
            self._absorb(bm, node, mat)

    def cyl(self, r, h, at, mat, node=None, seg=8, r2=None, anchor="b", bevel=0.0, **kw):
        """A cylinder or frustum (r at the bottom, r2 at the top); optional chamfer of `bevel` on both rims."""
        r2 = r if r2 is None else r2
        if bevel > 0:
            bv = min(bevel, r * 0.5, h * 0.4)
            prof = [(0, 0), (r - bv, 0), (r, bv), (r2, h - bv), (r2 - bv, h), (0, h)]
        else:
            prof = [(0, 0), (r, 0), (r2, h), (0, h)]
        y0 = at[1] - (h / 2 if anchor == "c" else 0)
        self.lathe(prof, (at[0], y0, at[2]), mat, node=node, seg=seg, **kw)

    def sphere(self, r, at, mat, node=None, seg=8, rings=4, bands=None, scale=(1, 1, 1), yaw=0, pitch=0, roll=0, smooth=True):
        """A UV sphere (or ellipsoid via scale=(sx, sy, sz)). bands(k) -> material for band k (0 = bottom)."""
        prof = []
        for k in range(rings + 1):
            t = math.pi * k / rings
            prof.append((max(0.0, r * math.sin(t)), -r * math.cos(t) * scale[1]))
        mats = [bands(k) for k in range(rings)] if bands else None
        self.lathe(prof, at, mat, node=node, seg=seg, mats=mats, scale=(scale[0], scale[2]), yaw=yaw, pitch=pitch, roll=roll, smooth=smooth)

    def quad(self, p0, p1, p2, p3, mat, node=None, flip=False):
        """One quad from four three-axis points (counter-clockwise seen from the front)."""
        bm = bmesh.new()
        vs = [bm.verts.new(p) for p in (p0, p1, p2, p3)]
        bm.faces.new(list(reversed(vs)) if flip else vs)
        self._place(bm, (0, 0, 0))
        self._absorb(bm, node, mat)

    def facing(self, pts, mat, want, node=None):
        """A quad from four three-axis points, flipped if needed so its normal points along `want` (a vector hint)."""
        p0, p1, p2 = pts[0], pts[1], pts[2]
        ux, uy, uz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        vx, vy, vz = p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]
        n = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
        flip = (n[0] * want[0] + n[1] * want[1] + n[2] * want[2]) < 0
        self.quad(*pts, mat, node=node, flip=flip)

    def plate(self, size, at, mat, node=None, yaw=0, pitch=0, roll=0, facing="+z", flip=False, both=False):
        """A flat quad of size (a, b) centred at `at`. facing: '+z' (front, a=w b=h), '+y' (top, a=w b=d)."""
        a, b = size[0] / 2, size[1] / 2
        bm = bmesh.new()
        if facing == "+z":
            pts = [(-a, -b, 0), (a, -b, 0), (a, b, 0), (-a, b, 0)]
        elif facing == "+y":
            pts = [(-a, 0, b), (a, 0, b), (a, 0, -b), (-a, 0, -b)]
        else:
            raise ValueError(facing)
        vs = [bm.verts.new(p) for p in pts]
        bm.faces.new(list(reversed(vs)) if flip else vs)
        if both:  # a second face the other way round: net strands and cloth are seen from both sides
            vb = [bm.verts.new(p) for p in pts]
            bm.faces.new(vb if flip else list(reversed(vb)))
        self._place(bm, at, yaw, pitch, roll)
        self._absorb(bm, node, mat)

    def gridplane(self, size, at, mat, nx, nz, node=None, yaw=0):
        """A flat top-facing sheet cut into nx x nz quads: big flat tops (felt, a mattress) need vertices of their
        own, or the baked vertex AO of the pipeline can only shade their four corners."""
        w, d = size
        bm = bmesh.new()
        vs = [[bm.verts.new((-w / 2 + w * i / nx, 0.0, -d / 2 + d * k / nz)) for k in range(nz + 1)] for i in range(nx + 1)]
        for i in range(nx):
            for k in range(nz):
                bm.faces.new((vs[i][k], vs[i][k + 1], vs[i + 1][k + 1], vs[i + 1][k]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces:
            if f.normal.y < 0:
                f.normal_flip()
        self._place(bm, at, yaw)
        self._absorb(bm, node, mat, smooth_default=False)

    def tube(self, points, r, mat, node=None, sides=3, caps=True, radii=None):
        """A thin prism along a polyline (net strands, cables, handles). radii = optional per-point radius."""
        pts = [Vector(p) for p in points]
        bm = bmesh.new()
        rings = []
        ref = Vector((0, 1, 0))
        for i, p in enumerate(pts):
            t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            if abs(t.dot(ref)) > 0.95:
                ref = Vector((1, 0, 0))
            n1 = t.cross(ref).normalized()
            n2 = t.cross(n1).normalized()
            rr = radii[i] if radii else r
            rings.append(
                [bm.verts.new(p + (n1 * math.cos(2 * math.pi * k / sides) + n2 * math.sin(2 * math.pi * k / sides)) * rr) for k in range(sides)]
            )
            ref = n1
        for i in range(len(rings) - 1):
            for k in range(sides):
                j = (k + 1) % sides
                bm.faces.new((rings[i][k], rings[i][j], rings[i + 1][j], rings[i + 1][k]))
        if caps:
            bm.faces.new(list(reversed(rings[0])))
            bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._place(bm, (0, 0, 0))
        self._absorb(bm, node, mat, smooth_default=False)

    def torus(self, R, r, at, mat, node=None, major=12, minor=4, yaw=0, pitch=0, roll=0, smooth=True):
        """A ring (major radius R, tube radius r) lying flat (axis = y)."""
        bm = bmesh.new()
        rings = []
        for i in range(major):
            a = 2 * math.pi * i / major
            c = Vector((R * math.cos(a), 0, R * math.sin(a)))
            radial = Vector((math.cos(a), 0, math.sin(a)))
            rings.append(
                [bm.verts.new(c + (radial * math.cos(2 * math.pi * k / minor) + Vector((0, 1, 0)) * math.sin(2 * math.pi * k / minor)) * r) for k in range(minor)]
            )
        for i in range(major):
            a, b = rings[i], rings[(i + 1) % major]
            for k in range(minor):
                j = (k + 1) % minor
                bm.faces.new((a[k], b[k], b[j], a[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces:
            f.smooth = smooth
        self._place(bm, at, yaw, pitch, roll)
        self._absorb(bm, node, mat, smooth_default=None)

    def frame(self, outer, inner, y0, h, at, mat, node=None, bevel=0.0, segs=1, skip=()):
        """A rectangular ring (a table's rail, a picture frame): outer and inner (w, d), from y0 up `h`."""
        ow, od = outer
        iw, idp = inner
        bm = bmesh.new()

        def rect(w, d, y):
            return [bm.verts.new((sx * w / 2, y, sz * d / 2)) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

        ob, ot, ib, it = rect(ow, od, 0), rect(ow, od, h), rect(iw, idp, 0), rect(iw, idp, h)
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((ot[i], ot[j], it[j], it[i]))  # top ring
            bm.faces.new((ob[j], ob[i], ib[i], ib[j]))  # bottom ring
            bm.faces.new((ob[i], ob[j], ot[j], ot[i]))  # outer wall
            bm.faces.new((ib[j], ib[i], it[i], it[j]))  # inner wall
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        self._bevel(bm, bevel, segs)
        if skip:
            self._skip_faces(bm, skip)
        self._place(bm, (at[0], at[1] + y0, at[2]))
        self._absorb(bm, node, mat)

    def anchor(self, name, x, y, z, yaw=0.0, **extra):
        """An empty exported with the GLB (and, for activity_*, listed in the def). Three axes, yaw in degrees."""
        self.anchors[name] = dict(x=x, y=y, z=z, yaw=yaw, **extra)

    def origin(self, node, xyz):
        """Where a node's own origin sits (three axes, authored frame). Default: its bounding-box centre."""
        self.node_origin[node] = Vector(xyz)

    def kenney(self, pack, model, at, mat_map, fit=None, scale=1.0, yaw=0, tilt=0, node=None, tint=None):
        """Bring in one CC0 model, repaint every material through `mat_map` {source name: (my name, #hex|token)},
        scale it ({w,h,d} targets, one key = uniform) and drop it with its bottom-centre at `at`."""
        job = self.job
        spec = job["packs"][pack]
        base = spec["dir"] if os.path.isabs(spec["dir"]) else os.path.join(job["root"], spec["dir"])
        path = os.path.join(base, model + spec.get("ext", ".glb"))
        if not os.path.exists(path):
            raise FileNotFoundError(path)
        before = set(bpy.data.objects)
        ms = C.import_model(path)
        ob = C.join(ms, "_tmp_%s" % model)
        C.merge_materials(ob)
        C.strip_extras(ob)
        mn, mx = C.bounds(ob)
        sx, sy, sz = C.fit_factors(mx - mn, fit, float(spec.get("scale", 1.0)) * scale)
        C.apply_scale(ob, sx, sy, sz)
        C.rotate_z(ob, yaw)
        C.rotate_x(ob, tilt)
        mn, mx = C.bounds(ob)
        centre = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
        C.translate_verts(ob, -centre)
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        names = [C.stem(s.material.name) if s.material else None for s in ob.material_slots]
        missing = sorted({n for n in names if n not in mat_map})
        if missing:
            raise KeyError("kenney %s: no colour for materials %s" % (model, missing))
        for f in bm.faces:
            nm, hx = mat_map[names[f.material_index]]
            self.mat(nm, hx)
            f.material_index = self._mi(nm)
        bmesh.ops.transform(bm, matrix=FROM_BLENDER, verts=bm.verts)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(at)), verts=bm.verts)
        tgt = self._target(node)
        vmap = {v: tgt.verts.new(v.co) for v in bm.verts}
        n = 0
        for f in bm.faces:
            try:
                nf = tgt.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = f.material_index
            nf.smooth = f.smooth
            n += len(f.verts) - 2
        self.groups[self._group] = self.groups.get(self._group, 0) + n
        bm.free()
        for o in set(bpy.data.objects) - before:
            bpy.data.objects.remove(o, do_unlink=True)
        return tint

    def tris(self):
        return sum(v for v in self.groups.values())
