"""Shared helpers for the Crew Home asset pipeline (Blender 4.5, headless).

Every script in tools/blender/ is run like:

    blender -b --factory-startup -P tools/blender/<script>.py -- job.json

`job.json` is a JSON object; the script does its work and writes a JSON report to `job["report"]`.
Scripts are idempotent: they read their inputs, write their outputs (overwriting) and keep no state.

Coordinate conventions (the one place they are written down):
  * Models are authored in Blender Z-up and exported glTF Y-up. three.js (x, y, z) = Blender (x, -z, y)...
    so "front" (+z in three.js, the direction the Kenney kit faces) is Blender -Y, "up" is Blender +Z.
  * Item frame: bottom-centre pivot at the origin; width along x, depth along z (three), height along y.
  * `t3(x, y, z)` converts a three.js-style point to Blender; use it for every anchor and placement.
"""
import bpy
import json
import math
import os
import re
import sys
import time
import traceback
from mathutils import Euler, Vector

GRID = 0.25  # footprints and placement snap to this (metres)
SNAP_TOLERANCE = 0.06  # a footprint this close above a grid line still snaps down to it



def load_job():
    argv = sys.argv
    if "--" not in argv:
        raise SystemExit("usage: blender -b -P script.py -- job.json")
    with open(argv[argv.index("--") + 1], encoding="utf-8") as f:
        return json.load(f)


class Report:
    """Collects per-item results and timings, writes the JSON report even when an item fails."""

    def __init__(self, job, script):
        self.path = job["report"]
        self.data = {
            "script": script,
            "blender": bpy.app.version_string,
            "items": {},
            "errors": {},
        }
        self.t0 = time.perf_counter()

    def item(self, item_id, result):
        self.data["items"][item_id] = result

    def error(self, item_id, exc):
        self.data["errors"][item_id] = "".join(traceback.format_exception_only(type(exc), exc)).strip()
        print("ITEM FAILED", item_id)
        traceback.print_exc()

    def write(self):
        self.data["seconds"] = round(time.perf_counter() - self.t0, 3)
        os.makedirs(os.path.dirname(os.path.abspath(self.path)), exist_ok=True)
        with open(self.path, "w", encoding="utf-8") as f:
            json.dump(self.data, f, indent=1, sort_keys=True)
        print("REPORT_DONE", self.path, "errors=%d" % len(self.data["errors"]))


def run_items(job, script, items, fn):
    """Run fn(item) -> result dict for every item; one bad item never stops the others."""
    rep = Report(job, script)
    for item in items:
        t = time.perf_counter()
        try:
            res = fn(item) or {}
            res["seconds"] = round(time.perf_counter() - t, 3)
            rep.item(item["id"], res)
        except Exception as exc:  # noqa: BLE001 - report and continue
            rep.error(item["id"], exc)
    rep.write()
    return rep



def t3(x, y, z):
    """three.js (x right, y up, z toward the viewer) -> Blender (x, -z, y)."""
    return Vector((x, -z, y))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def select_only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    if objs:
        bpy.context.view_layer.objects.active = objs[0]


def tri_count(ob):
    me = ob.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def import_model(path):
    """Import a .glb/.gltf; returns the mesh objects with parents cleared and transforms applied."""
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.context.scene.objects if o not in before]
    ms = [o for o in new if o.type == "MESH"]
    others = [o for o in new if o.type != "MESH"]
    if not ms:
        raise RuntimeError("no meshes in " + path)
    select_only(ms)
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    for o in others:
        bpy.data.objects.remove(o, do_unlink=True)
    select_only(ms)
    bpy.ops.object.make_single_user(object=True, obdata=True)  # instanced meshes (two pillows) cannot be applied
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return ms


def stem(name):
    """Material name without Blender's '.001' duplicate suffix."""
    return re.sub(r"\.\d+$", "", name)


def has_image_texture(mat):
    return bool(mat and mat.use_nodes and any(n.type == "TEX_IMAGE" for n in mat.node_tree.nodes))


def base_color(mat):
    """The material's Base Color as (r, g, b, a) linear, or None when it comes from a texture."""
    if not mat or not mat.use_nodes:
        return tuple(mat.diffuse_color) if mat else None
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            inp = n.inputs["Base Color"]
            if inp.is_linked:
                return None
            return tuple(inp.default_value)
    return tuple(mat.diffuse_color)


def set_base_color(mat, rgb_linear):
    if not mat.use_nodes:
        mat.use_nodes = True
    for n in mat.node_tree.nodes:
        if n.type == "BSDF_PRINCIPLED":
            n.inputs["Base Color"].default_value = (rgb_linear[0], rgb_linear[1], rgb_linear[2], 1.0)
            mat.diffuse_color = (rgb_linear[0], rgb_linear[1], rgb_linear[2], 1.0)
            return
    raise RuntimeError("no Principled BSDF on " + mat.name)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c):
    return c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1 / 2.4)) - 0.055


def hex_to_linear(h):
    h = h.lstrip("#")
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))


def linear_to_hex(rgb):
    return "#" + "".join("%02X" % round(max(0, min(1, linear_to_srgb(c))) * 255) for c in rgb[:3])


def make_material(name, hex_color, roughness=1.0, metallic=0.0, emission=None):
    """A flat-colour Principled material (exports to glTF as baseColorFactor)."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    lin = hex_to_linear(hex_color)
    bsdf.inputs["Base Color"].default_value = (lin[0], lin[1], lin[2], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    mat.diffuse_color = (lin[0], lin[1], lin[2], 1.0)
    if emission:
        e = hex_to_linear(emission)
        bsdf.inputs["Emission Color"].default_value = (e[0], e[1], e[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


def merge_materials(ob):
    """Collapse duplicate material slots (same name stem) into one; drop unused slots."""
    first, remap = {}, {}
    for i, slot in enumerate(ob.material_slots):
        key = stem(slot.material.name) if slot.material else None
        if key in first:
            remap[i] = first[key]
        else:
            first[key] = i
    if remap:
        for p in ob.data.polygons:
            if p.material_index in remap:
                p.material_index = remap[p.material_index]
    select_only([ob])
    bpy.ops.object.material_slot_remove_unused()
    # rename survivors to their stem so the exported glTF has clean names
    for slot in ob.material_slots:
        if slot.material and slot.material.name != stem(slot.material.name):
            if stem(slot.material.name) not in bpy.data.materials:
                slot.material.name = stem(slot.material.name)


def join(objs, name):
    select_only(objs)
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def strip_extras(ob):
    """Drop what the game never reads: UVs on untextured meshes, vertex groups, shape keys, normal maps."""
    me = ob.data
    textured = any(has_image_texture(s.material) for s in ob.material_slots)
    if not textured:
        for uv in list(me.uv_layers):
            me.uv_layers.remove(uv)
    ob.vertex_groups.clear()
    if me.shape_keys:
        ob.shape_key_clear()
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    for slot in ob.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        nt = mat.node_tree
        for n in list(nt.nodes):
            if n.type == "NORMAL_MAP":
                nt.nodes.remove(n)
        for n in list(nt.nodes):
            if n.type == "TEX_IMAGE" and not n.outputs["Color"].is_linked and not n.outputs["Alpha"].is_linked:
                nt.nodes.remove(n)


def bounds(ob):
    """(min, max) of the object's vertices in world space (Blender axes)."""
    mw = ob.matrix_world
    co = [mw @ v.co for v in ob.data.vertices]
    mn = Vector((min(c.x for c in co), min(c.y for c in co), min(c.z for c in co)))
    mx = Vector((max(c.x for c in co), max(c.y for c in co), max(c.z for c in co)))
    return mn, mx


def union_bounds(objs):
    mns, mxs = zip(*(bounds(o) for o in objs))
    mn = Vector((min(v.x for v in mns), min(v.y for v in mns), min(v.z for v in mns)))
    mx = Vector((max(v.x for v in mxs), max(v.y for v in mxs), max(v.z for v in mxs)))
    return mn, mx


def apply_scale(ob, sx, sy, sz):
    ob.scale = (sx, sy, sz)
    select_only([ob])
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)


def fit_factors(dims, fit, base_scale):
    """Scale factors (sx, sy, sz in Blender axes) from a `fit` {w, h, d} and a pack scale.

    No fit -> uniform base_scale. One key -> uniform scale so that axis hits the target.
    Two or three keys -> each named axis hits its target; unnamed axes use the mean of the others.
    dims are Blender dims: x = width (w), y = depth (d), z = height (h).
    """
    if not fit:
        return base_scale, base_scale, base_scale
    axis = {"w": 0, "d": 1, "h": 2}
    f = {}
    for k, v in fit.items():
        if k not in axis:
            raise ValueError("fit keys are w, h, d (got %r)" % k)
        f[axis[k]] = v / dims[axis[k]]
    mean = sum(f.values()) / len(f)
    s = [f.get(i, mean) for i in range(3)]
    return s[0], s[1], s[2]


def rotate_z(ob, degrees):
    if not degrees:
        return
    ob.rotation_euler = Euler((0, 0, math.radians(degrees)), "XYZ")
    select_only([ob])
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)


def rotate_x(ob, degrees):
    if not degrees:
        return
    ob.rotation_euler = Euler((math.radians(degrees), 0, 0), "XYZ")
    select_only([ob])
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)


def translate_verts(ob, delta):
    for v in ob.data.vertices:
        v.co += delta
    ob.data.update()


def snap_up(v, q=GRID, tol=SNAP_TOLERANCE):
    return max(q, math.ceil((v - tol) / q - 1e-9) * q)


def add_empty(name, loc, yaw_deg=0.0, size=0.08):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = "ARROWS"
    e.empty_display_size = size
    e.location = loc
    e.rotation_euler = Euler((0, 0, math.radians(yaw_deg)), "XYZ")
    bpy.context.scene.collection.objects.link(e)
    return e


def empties():
    return [o for o in bpy.context.scene.objects if o.type == "EMPTY"]


def anchor_to_three(e):
    """An empty's pose back in three.js terms: {x, y, z, yaw (radians)}."""
    p = e.location
    return {
        "x": round(p.x, 4),
        "y": round(p.z, 4),
        "z": round(-p.y, 4),
        "yaw": round(e.rotation_euler.z, 4),
    }



def _finish_prim(ob, name, mat, smooth):
    ob.name = name
    ob.data.name = name
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    if smooth:
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def make_primitive(kind, size, material, name="prim", segments=16):
    """A kit-bash primitive centred on the origin. Sizes are Blender-axis metres: (x, y, z).

    box: size = (w, d, h); cylinder / cone: size = (diameter x, diameter y, height); sphere: size = (dx, dy, dz);
    torus: size = (outer diameter, outer diameter, tube diameter); rounded_box: like box with a small bevel.
    """
    mat = material
    if kind in ("box", "rounded_box"):
        bpy.ops.mesh.primitive_cube_add(size=1)
        ob = bpy.context.active_object
        ob.scale = size
        apply_scale(ob, *size)
        if kind == "rounded_box":
            select_only([ob])
            md = ob.modifiers.new("bevel", "BEVEL")
            md.width = min(size) * 0.18
            md.segments = 2
            md.limit_method = "ANGLE"
            bpy.ops.object.modifier_apply(modifier=md.name)
        return _finish_prim(ob, name, mat, kind == "rounded_box")
    if kind == "cylinder":
        bpy.ops.mesh.primitive_cylinder_add(vertices=segments, radius=0.5, depth=1)
    elif kind == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=segments, radius1=0.5, radius2=0.0, depth=1)
    elif kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=max(6, segments // 2), radius=0.5)
    elif kind == "torus":
        major = (size[0] - size[2]) / 2.0
        bpy.ops.mesh.primitive_torus_add(
            major_segments=segments * 2, minor_segments=8, major_radius=major, minor_radius=size[2] / 2.0
        )
        ob = bpy.context.active_object
        return _finish_prim(ob, name, mat, True)
    else:
        raise ValueError("unknown primitive " + kind)
    ob = bpy.context.active_object
    ob.scale = size
    apply_scale(ob, *size)
    return _finish_prim(ob, name, mat, kind in ("cylinder", "cone", "sphere"))



def export_glb(path, objs):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    select_only(objs)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_vertex_color="ACTIVE",
        export_active_vertex_color_when_no_material=True,
        export_yup=True,
        export_apply=True,
        export_cameras=False,
        export_lights=False,
        export_tangents=False,
        export_animations=False,
        export_image_format="AUTO",
    )
    return os.path.getsize(path)


def scene_objects_for_export():
    """Everything the item consists of: its meshes plus the anchor empties."""
    return meshes() + empties()


def mesh_materials(ob):
    return [s.material for s in ob.material_slots if s.material]


def image_sizes():
    return {i.name: [i.size[0], i.size[1]] for i in bpy.data.images if i.size[0] > 0 and i.type == "IMAGE"}
