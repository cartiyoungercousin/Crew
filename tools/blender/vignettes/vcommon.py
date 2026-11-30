"""vcommon.py: shared helpers for the vignette actor pipeline (Blender 4.5, headless).

Every build script in tools/blender/vignettes/ is run like

    blender -b --factory-startup -P tools/blender/vignettes/build_<group>.py -- <workdir> [actor ids...]

and writes <workdir>/<id>.glb (raw: no meshopt yet) plus <workdir>/<id>.meta.json (the draft of <id>.actor.json).
tools/blender/vignettes/run.mjs drives the whole thing (build, gltf-transform, copy into assets/).

Conventions (the one place they are written down)
  * Blender axes, Z up. An actor FACES -Y, which glTF/three.js export as +Z (the Kenney kit and the office use +Z as
    "front"). Its LEFT is +X. The origin is the ground-contact centre (feet / wheels sit on z = 0).
  * Models are authored at believable metres (person ~1.5 m chibi, sedan ~4 m). actor.json `scale` is the uniform
    multiplier that brings the actor to office world units (the desk is 1.8 x 0.9 units).
  * Flat palette colours only (no textures): Principled materials export as baseColorFactor. Baked vertex AO is
    COLOR_0 (0.55..1, the toon material multiplies it). Night lights are separate materials named `lit_*`.
  * Animation clips are NLA tracks named after the clip; export_animation_mode NLA_TRACKS turns each into one glTF
    animation (armature bones and rigid nodes in the same clip).
"""

import json
import math
import os
import random
import sys
import time
import traceback

import bmesh
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

FPS = 30
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
INCOMING = os.path.join(ROOT, "assets", "incoming")

PAL = {
    "ink": "#5A4636",
    "cream": "#FFF9EE",
    "paper": "#FFFDF6",
    "coral": "#F28B82",
    "apricot": "#F6B26B",
    "butter": "#E8C547",
    "mint": "#7CC9A2",
    "sky": "#74B9E8",
    "periwinkle": "#8E9BEA",
    "lilac": "#C19BE0",
    "rose": "#EE8FB8",
    "leaf": "#8CC98A",
    "leafDark": "#5FA873",
    "terracotta": "#E0906A",
    "wood": "#D9A877",
    "woodDark": "#A9794F",
    "neutral": "#DCD6CC",
    "metalMid": "#C7BFB2",
    "metalDark": "#8E8579",
    "tire": "#4A4547",
    "glass": "#CFE9F7",
    "lamp": "#FFE3AE",
    "orange": "#F5894A",
    "hivis": "#E9F05A",
    "red": "#E5484D",
    "navy": "#4B5C84",
    "denim": "#6F8FB8",
    "skinA": "#F4CBA6",
    "skinB": "#E2AC82",
    "skinC": "#C58B62",
    "skinD": "#8F5D3F",
    "skinE": "#F7D9C3",
    "white": "#FFFFFF",
    "snow": "#F4F1EA",
    "sea": "#6FB7C9",
    "night": "#2B3566",
}


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h):
    h = PAL.get(h, h).lstrip("#")
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))


def linear_to_hex(rgb):
    def f(c):
        c = max(0.0, min(1.0, c))
        c = c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055
        return "%02X" % round(max(0.0, min(1.0, c)) * 255)

    return "#" + "".join(f(c) for c in rgb[:3])


def shade(h, k):
    """A darker (k<1) or lighter (k>1) version of a hex colour, in linear space."""
    lin = [max(0.0, min(1.0, c * k)) for c in hex_to_linear(h)]
    return linear_to_hex(lin)


def mix(a, b, t):
    la, lb = hex_to_linear(a), hex_to_linear(b)
    return linear_to_hex([la[i] * (1 - t) + lb[i] * t for i in range(3)])


def mat(name, color, emissive=False, strength=1.0, emit=None):
    """A flat-colour material (cached by name). `lit_*` materials carry the emission the night lights switch on:
    base colour is the daytime look, `emit` (default: the same colour) the night glow."""
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    lin = hex_to_linear(color)
    bsdf.inputs["Base Color"].default_value = (lin[0], lin[1], lin[2], 1.0)
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 0.0
    if emissive:
        el = hex_to_linear(emit) if emit else lin
        bsdf.inputs["Emission Color"].default_value = (el[0], el[1], el[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    else:
        bsdf.inputs["Emission Strength"].default_value = 0.0
    m.diffuse_color = (lin[0], lin[1], lin[2], 1.0)
    return m


def mat_hex(m):
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    return linear_to_hex(bsdf.inputs["Base Color"].default_value[:3])



def args():
    argv = sys.argv
    return argv[argv.index("--") + 1 :] if "--" in argv else []


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.unit_settings.system = "METRIC"


ALIASES = {"hot-air-balloon": "balloon", "circus-tent": "tent"}  # the engine's ids (art-refine manifest)


def norm_id(aid):
    """Ids are lowercase with hyphens, matching the vignette engine's manifest ids."""
    aid = aid.replace("_", "-")
    return ALIASES.get(aid, aid)


def run(builders, workdir, only=None):
    """Run builders {id: fn()} (each fn builds the scene from scratch and returns an Actor); one failure never stops
    the others. Writes <workdir>/<id>.glb and .meta.json and a run report."""
    os.makedirs(workdir, exist_ok=True)
    report = {"blender": bpy.app.version_string, "items": {}, "errors": {}}
    for aid, fn in builders.items():
        if only and aid not in only and norm_id(aid) not in only:
            continue
        t0 = time.perf_counter()
        try:
            reset()
            actor = fn()
            actor.id = norm_id(actor.id)
            res = actor.export(workdir)
            res["seconds"] = round(time.perf_counter() - t0, 2)
            report["items"][aid] = res
            print("BUILT", aid, res.get("tris"), "tris", res["seconds"], "s")
        except Exception as exc:  # noqa: BLE001 - report and continue
            report["errors"][aid] = "".join(traceback.format_exception_only(type(exc), exc)).strip()
            print("FAILED", aid)
            traceback.print_exc()
    path = os.path.join(workdir, "report_%s.json" % os.path.splitext(os.path.basename(__file_of_caller()))[0])
    with open(path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1, sort_keys=True)
    print("REPORT_DONE errors=%d" % len(report["errors"]))


def __file_of_caller():
    for line in reversed(sys.argv):
        if line.endswith(".py"):
            return line
    return "builders.py"



def _rot(rot):
    return Euler([math.radians(a) for a in rot], "XYZ").to_matrix().to_4x4()


def xf(at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    sx, sy, sz = tuple(scale) if hasattr(scale, "__len__") else (scale,) * 3
    return Matrix.Translation(Vector(at)) @ _rot(rot) @ Matrix.Diagonal((sx, sy, sz, 1.0))


class Builder:
    """Accumulates primitives into ONE mesh (one draw call per material). Positions are Blender metres.

    Every shape takes `mat` (a material name registered with add_mat or a PAL token via mat()), an optional `bone`
    (rigid skinning: weight 1.0 to that vertex group) and `smooth` (round shapes default to smooth shading).
    """

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []
        self.groups = {}

    def _mi(self, m):
        if isinstance(m, str):
            m = bpy.data.materials[m]
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def _group(self, bone):
        if bone not in self.groups:
            self.groups[bone] = len(self.groups)
        return self.groups[bone]

    def _merge(self, tb, m, smooth, bone, matrix=None, tb_groups=None):
        if matrix is not None:
            bmesh.ops.transform(tb, matrix=matrix, verts=tb.verts)
        mlist = [self._mi(x) for x in m] if isinstance(m, (list, tuple)) else None
        mi = None if mlist else self._mi(m)
        vmap = {}
        dl = self.bm.verts.layers.deform.verify() if bone else None
        tdl = tb.verts.layers.deform.active
        if tdl is not None and dl is None:
            dl = self.bm.verts.layers.deform.verify()
        for v in tb.verts:
            nv = self.bm.verts.new(v.co)
            if bone:
                nv[dl][self._group(bone)] = 1.0
            elif tdl is not None:
                for gname, w in v[tdl].items():
                    pass
                for gi, w in v[tdl].items():
                    nv[dl][self._group(tb_groups[gi])] = w
            vmap[v] = nv
        n0 = len(self.bm.faces)
        for f in tb.faces:
            try:
                nf = self.bm.faces.new([vmap[v] for v in f.verts])
            except ValueError:
                continue
            nf.material_index = mlist[f.material_index % len(mlist)] if mlist else mi
            nf.smooth = smooth
        tb.free()
        return len(self.bm.faces) - n0

    def box(self, size, at=(0, 0, 0), mat="cream", rot=(0, 0, 0), bevel=0.0, bone=None, smooth=False, taper=None):
        """size = (x, y, z). `taper` = (top_x_scale, top_y_scale) narrows the +Z face (a wedge/loaf)."""
        tb = bmesh.new()
        bmesh.ops.create_cube(tb, size=1.0)
        if taper:
            for v in tb.verts:
                if v.co.z > 0:
                    v.co.x *= taper[0]
                    v.co.y *= taper[1]
        for v in tb.verts:
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        if bevel > 0:
            bmesh.ops.bevel(tb, geom=tb.edges[:], offset=bevel, offset_type="OFFSET", segments=1, affect="EDGES")
        return self._merge(tb, mat, smooth, bone, xf(at, rot))

    def sphere(self, r, at=(0, 0, 0), mat="cream", rot=(0, 0, 0), seg=8, rings=5, bone=None, smooth=True):
        """r = radius or (rx, ry, rz)."""
        rx, ry, rz = tuple(r) if hasattr(r, "__len__") else (r, r, r)
        tb = bmesh.new()
        bmesh.ops.create_uvsphere(tb, u_segments=seg, v_segments=rings, radius=1.0)
        return self._merge(tb, mat, smooth, bone, xf(at, rot, (rx, ry, rz)))

    def cyl(self, r, h, at=(0, 0, 0), mat="cream", axis="Z", seg=8, r2=None, caps=True, bone=None, smooth=True,
            rot=(0, 0, 0), squash=1.0):
        """A cylinder / cone frustum of radius r (r2 at the +axis end) and height h centred on `at`.
        `squash` scales the cross-section's second axis (an oval tube)."""
        tb = bmesh.new()
        bmesh.ops.create_cone(tb, cap_ends=caps, cap_tris=False, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
        if squash != 1.0:
            for v in tb.verts:
                v.co.y *= squash
        base = {"Z": Matrix.Identity(4), "X": _rot((0, 90, 0)), "Y": _rot((-90, 0, 0))}[axis]
        return self._merge(tb, mat, smooth, bone, xf(at, rot) @ base)

    def plate(self, pts, thick, at=(0, 0, 0), mat="cream", plane="XY", rot=(0, 0, 0), bone=None, smooth=False):
        """A flat polygon (2D points) extruded `thick` about its plane. plane 'XY' -> thickness along Z, 'XZ' -> along
        Y, 'YZ' -> along X. Points are (a, b) in that plane's two axes (XZ: a=x, b=z; YZ: a=y, b=z)."""
        tb = bmesh.new()
        t2 = thick / 2.0

        def p3(a, b, s):
            if plane == "XY":
                return Vector((a, b, s))
            if plane == "XZ":
                return Vector((a, s, b))
            return Vector((s, a, b))

        top = [tb.verts.new(p3(a, b, t2)) for a, b in pts]
        bot = [tb.verts.new(p3(a, b, -t2)) for a, b in pts]
        tb.faces.new(top)
        tb.faces.new(list(reversed(bot)))
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            tb.faces.new([bot[i], bot[j], top[j], top[i]])
        bmesh.ops.recalc_face_normals(tb, faces=tb.faces[:])
        return self._merge(tb, mat, smooth, bone, xf(at, rot))

    def loft(self, rings, seg=8, mat="cream", at=(0, 0, 0), rot=(0, 0, 0), bone=None, smooth=True, caps=True,
             up=(0, 0, 1), ring_bones=None, seg_mats=None):
        """A tube through rings [(centre, rx, ry)] (centre is a (x, y, z) point; rx lateral, ry the other axis).
        Each ring is oriented perpendicular to the path. Zero radius ends close to a point."""
        tb = bmesh.new()
        pts = [Vector(r[0]) for r in rings]
        up = Vector(up)
        grid = []
        tdl = None
        tb_groups = []
        if ring_bones:
            tdl = tb.verts.layers.deform.verify()
            for rb in ring_bones:
                for bn in rb:
                    if bn not in tb_groups:
                        tb_groups.append(bn)
        for i, (c, rx, ry) in enumerate(rings):
            a = pts[max(i - 1, 0)]
            b = pts[min(i + 1, len(pts) - 1)]
            t = (b - a).normalized()
            lat = t.cross(up)
            if lat.length < 1e-4:
                lat = t.cross(Vector((1, 0, 0)))
            lat.normalize()
            nrm = lat.cross(t).normalized()
            ring = []
            for k in range(seg):
                ang = 2 * math.pi * k / seg
                nv = tb.verts.new(Vector(c) + lat * (rx * math.cos(ang)) + nrm * (ry * math.sin(ang)))
                if ring_bones:
                    for bn, w in ring_bones[i].items():
                        nv[tdl][tb_groups.index(bn)] = w
                ring.append(nv)
            grid.append(ring)
        for i in range(len(grid) - 1):
            for k in range(seg):
                k2 = (k + 1) % seg
                nf = tb.faces.new([grid[i][k], grid[i][k2], grid[i + 1][k2], grid[i + 1][k]])
                nf.material_index = k % len(seg_mats) if seg_mats else 0
        if caps:
            tb.faces.new(list(reversed(grid[0])))
            tb.faces.new(grid[-1])
        bmesh.ops.remove_doubles(tb, verts=tb.verts[:], dist=1e-5)
        bmesh.ops.recalc_face_normals(tb, faces=tb.faces[:])
        return self._merge(tb, list(seg_mats) if seg_mats else mat, smooth, bone, xf(at, rot), tb_groups=tb_groups)

    def torus(self, major, minor, at=(0, 0, 0), mat="cream", rot=(0, 0, 0), seg=16, tube=6, bone=None):
        tb = bmesh.new()
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            c = Vector((math.cos(a) * major, math.sin(a) * major, 0))
            radial = Vector((math.cos(a), math.sin(a), 0))
            row = []
            for j in range(tube):
                b = 2 * math.pi * j / tube
                row.append(tb.verts.new(c + radial * (minor * math.cos(b)) + Vector((0, 0, minor * math.sin(b)))))
            ring.append(row)
        for i in range(seg):
            i2 = (i + 1) % seg
            for j in range(tube):
                j2 = (j + 1) % tube
                tb.faces.new([ring[i][j], ring[i][j2], ring[i2][j2], ring[i2][j]])
        bmesh.ops.recalc_face_normals(tb, faces=tb.faces[:])
        return self._merge(tb, mat, True, bone, xf(at, rot))

    def line(self, a, b, r, mat="ink", seg=4, bone=None):
        """A thin square-ish rod between two points (strings, leashes, ropes)."""
        a, b = Vector(a), Vector(b)
        d = b - a
        mid = (a + b) / 2
        rot_q = d.to_track_quat("Z", "Y")
        tb = bmesh.new()
        bmesh.ops.create_cone(tb, cap_ends=True, cap_tris=False, segments=seg, radius1=r, radius2=r, depth=d.length)
        m = Matrix.Translation(mid) @ rot_q.to_matrix().to_4x4()
        return self._merge(tb, mat, False, bone, m)

    def paint_faces(self, mat_name, p=0.2, seed=1, bones=None, only_mat=None, min_area=0.0):
        """Re-material a random share of faces (the giraffe's spots). Optionally only faces whose vertices all carry one of
        `bones` (rigid skin groups) and that currently use `only_mat`."""
        rnd = random.Random(seed)
        mi = self._mi(mat_name)
        om = self._mi(only_mat) if only_mat else None
        dl = self.bm.verts.layers.deform.active
        inv = {v: k for k, v in self.groups.items()}
        n = 0
        for f in self.bm.faces:
            if om is not None and f.material_index != om:
                continue
            if bones and dl is not None:
                ok = all(any(inv.get(g) in bones for g in v[dl].keys()) for v in f.verts)
                if not ok:
                    continue
            if f.calc_area() < min_area:
                continue
            if rnd.random() < p:
                f.material_index = mi
                n += 1
        return n

    def build(self, name=None, parent=None):
        name = name or self.name
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        for bone, idx in sorted(self.groups.items(), key=lambda kv: kv[1]):
            ob.vertex_groups.new(name=bone)
        if parent is not None:
            ob.parent = parent
        return ob


def link(ob, parent=None):
    if ob.name not in bpy.context.scene.objects:
        bpy.context.scene.collection.objects.link(ob)
    if parent is not None:
        ob.parent = parent
    return ob


def empty(name, at=(0, 0, 0), parent=None, rot=(0, 0, 0), size=0.1, display="PLAIN_AXES"):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = display
    e.empty_display_size = size
    e.location = at
    e.rotation_euler = Euler([math.radians(a) for a in rot], "XYZ")
    bpy.context.scene.collection.objects.link(e)
    if parent is not None:
        e.parent = parent
    return e


def mesh_obj(name, builder, at=(0, 0, 0), parent=None, rot=(0, 0, 0)):
    ob = builder.build(name)
    ob.location = at
    ob.rotation_euler = Euler([math.radians(a) for a in rot], "XYZ")
    if parent is not None:
        ob.parent = parent
    return ob


def select_only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]


def tris(ob):
    me = ob.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def all_meshes():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def world_bounds(objs=None, evaluated=True):
    """(min, max) over the meshes' vertices in world space at the current pose (Blender axes)."""
    objs = objs or all_meshes()
    pts = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        if evaluated:
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            mw = ev.matrix_world
            pts.extend(mw @ v.co for v in me.vertices)
            ev.to_mesh_clear()
        else:
            mw = o.matrix_world
            pts.extend(mw @ v.co for v in o.data.vertices)
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx



def make_armature(name, specs, at=(0, 0, 0)):
    """specs: [(bone, parent_or_None, head, tail)] in armature space (Blender axes). Returns the armature object."""
    ad = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, ad)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = at
    select_only([ob])
    bpy.ops.object.mode_set(mode="EDIT")
    made = {}
    for bname, parent, head, tail in specs:
        b = ad.edit_bones.new(bname)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if (b.tail - b.head).length < 1e-4:
            b.tail = b.head + Vector((0, 0, 0.05))
        if parent:
            b.parent = made[parent]
        made[bname] = b
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in ob.pose.bones:
        pb.rotation_mode = "QUATERNION"
    return ob


def arm_modifier(mesh_ob, arm):
    md = mesh_ob.modifiers.new("Armature", "ARMATURE")
    md.object = arm
    mesh_ob.parent = arm
    return md


def rest_rot(arm, bone):
    return arm.data.bones[bone].matrix_local.to_3x3()


def local_quat(arm, bone, euler_deg):
    """The pose-bone quaternion that rotates `bone` by `euler_deg` about the ARMATURE axes (X lateral, Y fore-aft,
    Z vertical), relative to its parent's pose: q = R^-1 D R with R the bone's rest orientation."""
    R = rest_rot(arm, bone)
    D = Euler([math.radians(a) for a in euler_deg], "XYZ").to_matrix()
    return (R.inverted() @ D @ R).to_quaternion()


def local_vec(arm, bone, vec):
    return rest_rot(arm, bone).inverted() @ Vector(vec)


def quat_between(a, b):
    return Vector(a).normalized().rotation_difference(Vector(b).normalized())


_clips = {}  # clip name -> {"frames": n, "loop": bool, "targets": {ob: action}}


def _action_for(ob, clip):
    entry = _clips[clip]
    if ob not in entry["targets"]:
        ad = ob.animation_data_create()
        act = bpy.data.actions.new("%s|%s" % (clip, ob.name))
        ad.action = act
        entry["targets"][ob] = act
        entry.setdefault("rest", {})[ob] = (ob.location.copy(), ob.rotation_euler.copy(), ob.scale.copy())
    ob.animation_data.action = entry["targets"][ob]
    return entry["targets"][ob]


def _key(ob, path, frame, index=-1, bone=None):
    if bone is not None:
        ob.keyframe_insert(data_path='pose.bones["%s"].%s' % (bone, path), index=index, frame=frame, group=bone)
    else:
        ob.keyframe_insert(data_path=path, index=index, frame=frame)


def key_object(ob, clip, frame, loc=None, rot=None, scale=None):
    """Key a rigid node: loc (m), rot (euler degrees XYZ), scale."""
    _action_for(ob, clip)
    if loc is not None:
        ob.location = loc
        _key(ob, "location", frame)
    if rot is not None:
        ob.rotation_mode = "XYZ"
        ob.rotation_euler = Euler([math.radians(a) for a in rot], "XYZ")
        _key(ob, "rotation_euler", frame)
    if scale is not None:
        ob.scale = scale if isinstance(scale, (tuple, list, Vector)) else (scale,) * 3
        _key(ob, "scale", frame)


def key_bone(arm, clip, frame, bone, rot=None, loc=None, quat=None, loc_local=None):
    """Key a bone: rot = euler degrees about ARMATURE axes (see local_quat); loc = armature-space offset (m)."""
    _action_for(arm, clip)
    pb = arm.pose.bones[bone]
    pb.rotation_mode = "QUATERNION"
    if quat is not None:
        pb.rotation_quaternion = quat
    elif rot is not None:
        pb.rotation_quaternion = local_quat(arm, bone, rot)
    _key(arm, "rotation_quaternion", frame, bone=bone)
    if loc is not None:
        pb.location = local_vec(arm, bone, loc)
        _key(arm, "location", frame, bone=bone)
    if loc_local is not None:
        pb.location = loc_local
        _key(arm, "location", frame, bone=bone)


def begin_clip(name, frames, loop=True):
    _clips[name] = {"frames": frames, "loop": loop, "targets": {}}


def end_clip(name):
    """Move the recorded actions onto NLA tracks named after the clip, then clear the active actions."""
    entry = _clips[name]
    for ob, act in entry["targets"].items():
        ad = ob.animation_data
        ad.action = None
        tr = ad.nla_tracks.new()
        tr.name = name
        st = tr.strips.new(name, 0, act)
        st.name = name
    # restore rest values so later clips start clean
    for ob in entry["targets"]:
        if ob in entry.get("rest", {}) and ob.type != "ARMATURE":
            ob.location, ob.rotation_euler, ob.scale = entry["rest"][ob]
        if ob.type == "ARMATURE":
            for pb in ob.pose.bones:
                pb.rotation_quaternion = (1, 0, 0, 0)
                pb.location = (0, 0, 0)
                pb.scale = (1, 1, 1)


def clip(name, frames, fn, loop=True, ease=None):
    """Record a clip: fn(f, t) is called for f = 0..frames (t = f / frames) and keys whatever it likes via
    key_object / key_bone(clip=name). The last frame equals the first for looping clips if fn is periodic."""
    begin_clip(name, frames, loop)
    for f in range(frames + 1):
        fn(f, f / frames)
    end_clip(name)


def register_clip(name, frames, loop=True):
    """Record clip metadata for a clip whose NLA track was pushed by hand (an imported/retimed action)."""
    _clips[name] = {"frames": frames, "loop": loop, "targets": {}}


def clip_infos():
    return {n: {"frames": e["frames"], "loop": e["loop"], "duration": round(e["frames"] / FPS, 4)} for n, e in _clips.items()}


def reset_clips():
    _clips.clear()



def _ground(extent):
    bpy.ops.mesh.primitive_plane_add(size=max(extent * 8, 8), location=(0, 0, -0.0006))
    g = bpy.context.active_object
    g.name = "__ground"
    return g


def _bake_object(ob, samples, floor):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.world = sc.world or bpy.data.worlds.new("w")
    for a in list(ob.data.color_attributes):
        ob.data.color_attributes.remove(a)
    ca = ob.data.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
    ob.data.color_attributes.active_color = ca
    ob.data.color_attributes.render_color_index = ob.data.color_attributes.find("AO")
    select_only([ob])
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS", margin=0)
    vals = [d.color[0] for d in ca.data]
    uniform = not vals or (max(vals) - min(vals)) < 0.02
    lit = {i for i, s in enumerate(ob.material_slots) if s.material and s.material.name.startswith("lit_")}
    polys = ob.data.polygons
    for p in polys:
        for li in p.loop_indices:
            v = 1.0 if (p.material_index in lit or uniform) else floor + (1.0 - floor) * ca.data[li].color[0]
            ca.data[li].color = (v, v, v, 1.0)
    return "uniform" if uniform else "cycles"


def bake_ao(objs=None, ground=True, samples=16, floor=0.55, rest=True):
    """Cycles CPU AO into a `AO` colour attribute on every mesh, remapped to [floor, 1]; lit_* faces stay 1.
    Armatures are held at their rest pose; a temporary ground plane (z = 0) occludes undersides."""
    objs = objs or all_meshes()
    arms = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]
    if rest:
        for a in arms:
            a.data.pose_position = "REST"
    mn, mx = world_bounds(objs)
    extent = max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z)
    g = _ground(extent) if ground else None
    modes = []
    for ob in objs:
        try:
            modes.append(_bake_object(ob, samples, floor))
        except Exception as exc:  # noqa: BLE001
            print("AO bake failed for", ob.name, exc)
            modes.append("failed")
    if g is not None:
        bpy.data.objects.remove(g, do_unlink=True)
    for a in arms:
        a.data.pose_position = "POSE"
    bpy.context.scene.render.engine = "BLENDER_EEVEE_NEXT"
    return modes



class Actor:
    """What a build function returns: collects metadata and exports the scene."""

    def __init__(self, aid, name, kind, scale, **meta):
        self.id = aid
        self.name = name
        self.kind = kind
        self.scale = scale
        self.meta = meta
        self.nodes = {}
        self.emissive_nodes = []
        self.notes = []
        self.variants = []
        self.anchors = {}
        self.rest_pose = {}
        self.ao = True
        self.ao_rest = True
        self.ground = True
        self.source = None
        self.fit = None  # ('h' | 'max', world size): scale is computed so the authored size hits it
        self.dims = None  # authored (w, d, h) override measured in a pose

    def export(self, workdir):
        if self.ao:
            modes = bake_ao(ground=self.ground, rest=self.ao_rest)
        else:
            modes = []
        if self.dims is not None:
            dims = Vector(self.dims)
        else:
            mn, mx = world_bounds()
            dims = mx - mn
        if self.fit:
            key, val = self.fit
            ref = dims.z if key == 'h' else max(dims.x, dims.y, dims.z)
            self.scale = round(val / ref, 4)
        lit = sorted({m.name for o in all_meshes() for m in (s.material for s in o.material_slots) if m and m.name.startswith("lit_")})
        n_tris = sum(tris(o) for o in all_meshes())
        for o in bpy.context.scene.objects:
            if o.type == "MESH":
                o["tris"] = tris(o)
        path = os.path.join(workdir, self.id + ".glb")
        bpy.ops.export_scene.gltf(
            filepath=path,
            export_format="GLB",
            use_selection=False,
            export_vertex_color="ACTIVE",
            export_active_vertex_color_when_no_material=True,
            export_yup=True,
            export_apply=True,
            export_cameras=False,
            export_lights=False,
            export_tangents=False,
            export_animations=bool(_clips),
            export_animation_mode="NLA_TRACKS",
            export_force_sampling=True,
            export_optimize_animation_size=True,
            export_skins=True,
            export_morph=False,
            export_extras=False,
            export_image_format="AUTO",
        )
        mats = sorted({m.name for o in all_meshes() for m in (s.material for s in o.material_slots) if m})
        meta = {
            "id": self.id,
            "name": self.name,
            "kind": self.kind,
            "scale": self.scale,
            "authoredSize": {"w": round(dims.x, 4), "h": round(dims.z, 4), "d": round(dims.y, 4)},
            "clips": clip_infos(),
            "nodes": self.nodes,
            "anchors": self.anchors,
            "emissive": {"materials": lit, "nodes": self.emissive_nodes},
            "variants": self.variants,
            "restPose": self.rest_pose,
            "materials": mats,
            "tris": n_tris,
            "notes": self.notes,
            "ao": modes,
        }
        if self.source:
            meta["source"] = self.source
        meta.update(self.meta)
        with open(os.path.join(workdir, self.id + ".meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=1)
        reset_clips()
        return {"tris": n_tris, "bytes": os.path.getsize(path), "dims": [round(dims.x, 3), round(dims.y, 3), round(dims.z, 3)]}
