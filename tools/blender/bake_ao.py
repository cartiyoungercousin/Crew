"""bake_ao.py: bake ambient occlusion into vertex colours (a `COLOR_0` attribute in the exported glTF).

blender -b --factory-startup -P tools/blender/bake_ao.py -- job.json

job = { "report", "indir": "work/01_import", "lodDir": "work/02_lod", "outdir": "work/03_ao",
        "samples": 16, "floor": 0.55, "distance": 0.0,
        "items": [ {"id": "sofa", "ao": true, "ground": true, "lods": [1, 2]} ] }
`ground: false` skips the temporary floor plane (architecture modules that hang above y = 0: roofs, porch roofs).

The toon material multiplies the vertex colour in (a game-side detail), so this is what lets walk mode run without
post-processing AO. The values are remapped to [floor, 1] (art direction: "never below 0.55") so contact darkening
reads as a soft shade, not a hole. A temporary ground plane at y = 0 occludes the underside and bottoms of legs.
Cycles bake (CPU, `samples` per vertex; ~10-30 ms for a furniture piece). If a bake fails or comes out uniform the
script falls back to a BVH ray-cast AO so the pipeline still finishes. `ao: false` items (rugs, flat decor) are
copied through untouched. Writes <outdir>/<id>.glb and <outdir>/<id>.lodN.glb.
"""
import math
import os
import random
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import common as C  # noqa: E402


def add_ground(extent):
    bpy.ops.mesh.primitive_plane_add(size=max(extent * 6, 6), location=(0, 0, -0.0005))
    g = bpy.context.active_object
    g.name = "__ground"
    return g


def bake_object(ob, samples, floor, distance):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.world = sc.world or bpy.data.worlds.new("w")
    if distance > 0:
        sc.world.light_settings.use_ambient_occlusion = True
        sc.world.light_settings.distance = distance
    for a in list(ob.data.color_attributes):
        ob.data.color_attributes.remove(a)
    ca = ob.data.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
    ob.data.color_attributes.active_color = ca
    ob.data.color_attributes.render_color_index = ob.data.color_attributes.find("AO")
    C.select_only([ob])
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS", margin=0)
    vals = [d.color[0] for d in ca.data]
    if not vals or (max(vals) - min(vals)) < 0.02:
        raise RuntimeError("uniform bake")
    for d in ca.data:
        v = floor + (1.0 - floor) * d.color[0]
        d.color = (v, v, v, 1.0)
    return "cycles_bake"


def raycast_ao(ob, floor, rays=24, maxd=0.8):
    me = ob.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    ca = me.color_attributes.new("AO", "BYTE_COLOR", "CORNER")
    me.color_attributes.active_color = ca
    bm = bmesh.new()
    bm.from_mesh(me)
    bvh = BVHTree.FromBMesh(bm)
    rnd = random.Random(1)
    for li, loop in enumerate(me.loops):
        v = me.vertices[loop.vertex_index]
        n = (ob.matrix_world.to_3x3() @ v.normal).normalized()
        co = ob.matrix_world @ v.co
        a = n.cross(Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized()
        b = n.cross(a)
        hit = 0
        for _ in range(rays):
            u1, u2 = rnd.random(), rnd.random()
            rr, ph = math.sqrt(u1), 2 * math.pi * u2
            d = (a * rr * math.cos(ph) + b * rr * math.sin(ph) + n * math.sqrt(1 - u1)).normalized()
            if bvh.ray_cast(co + n * 1e-3, d, maxd)[0] is not None:
                hit += 1
        k = floor + (1 - floor) * (1 - hit / rays)
        ca.data[li].color = (k, k, k, 1)
    bm.free()
    return "raycast"


def bake_file(src, dst, job, ground=True):
    C.reset()
    bpy.ops.import_scene.gltf(filepath=src)
    ms = C.meshes()
    mn, mx = C.union_bounds(ms)
    extent = max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z)
    gp = add_ground(extent) if ground else None
    paths = []
    for ob in ms:
        try:
            paths.append(bake_object(ob, job.get("samples", 16), job.get("floor", 0.55), job.get("distance", 0.0)))
        except Exception as exc:  # noqa: BLE001
            print("bake fallback for", ob.name, exc)
            paths.append(raycast_ao(ob, job.get("floor", 0.55)))
    if gp is not None:
        bpy.data.objects.remove(gp)
    size = C.export_glb(dst, C.scene_objects_for_export())
    return paths, size


def process(job, item):
    src = os.path.join(job["indir"], item["id"] + ".glb")
    dst = os.path.join(job["outdir"], item["id"] + ".glb")
    res = {"lods": []}
    if not item.get("ao", True):
        shutil.copyfile(src, dst)
        res["ao"] = "skipped"
        for lv in item.get("lods", []):
            s = os.path.join(job["lodDir"], "%s.lod%d.glb" % (item["id"], lv))
            if os.path.exists(s):
                shutil.copyfile(s, os.path.join(job["outdir"], os.path.basename(s)))
        return res
    paths, size = bake_file(src, dst, job, item.get("ground", True))
    res.update({"ao": paths, "bytes": size})
    for lv in item.get("lods", []):
        s = os.path.join(job["lodDir"], "%s.lod%d.glb" % (item["id"], lv))
        if not os.path.exists(s):
            continue
        d = os.path.join(job["outdir"], os.path.basename(s))
        p, b = bake_file(s, d, job, item.get("ground", True))
        res["lods"].append({"level": lv, "ao": p, "bytes": b})
    return res


job = C.load_job()
os.makedirs(job["outdir"], exist_ok=True)
C.run_items(job, "bake_ao", job["items"], lambda it: process(job, it))
