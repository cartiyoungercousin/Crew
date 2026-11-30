"""Headless Blender asset pipeline smoke test (Crew Home phase spike).

Usage:
  blender -b --factory-startup -P pipeline_smoke.py -- job.json
job.json: {"items":[{"id":"desk","src":"path.glb"}], "outdir":"out", "report":"report.json",
           "thumb_id":"loungeSofa", "bake_samples":16}
Per item: import -> apply transforms -> join + merge materials -> pivot bottom-centre at origin
-> LOD1 (Decimate 0.5) -> AO bake into vertex colours (Cycles; fallback BVH raycast attr 'AO')
-> export LOD0/LOD1 GLB (export_vertex_color='ACTIVE'). Then a 256x256 transparent thumbnail
(Eevee first, then Workbench, then Cycles CPU). Writes a JSON report (timings s, tris, materials).
"""
import bpy, sys, json, time, os, math, random
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

job = json.load(open(sys.argv[sys.argv.index("--") + 1]))
OUT = job["outdir"]
os.makedirs(OUT, exist_ok=True)
SAMPLES = job.get("bake_samples", 16)


def tick(d, k, t0):
    d[k] = round(time.perf_counter() - t0, 4)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def meshes():
    return [o for o in bpy.context.scene.objects if o.type == 'MESH']


def tris(o):
    me = o.data
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def select_only(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def process(item):
    r = {"id": item["id"], "src_bytes": os.path.getsize(item["src"]), "timings": {}, "notes": []}
    tm = r["timings"]
    reset()
    t = time.perf_counter()
    bpy.ops.import_scene.gltf(filepath=item["src"])
    tick(tm, "import", t)
    ms = meshes()
    r["mesh_objects_in"] = len(ms)
    r["materials_before"] = len({s.material.name for o in ms for s in o.material_slots if s.material})
    r["material_slots_before"] = sum(len(o.material_slots) for o in ms)
    # 2 transforms
    t = time.perf_counter()
    select_only(ms)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for o in [o for o in bpy.context.scene.objects if o.type != 'MESH']:
        bpy.data.objects.remove(o)
    ms = meshes()
    select_only(ms)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    tick(tm, "apply_transforms", t)
    # 4 join + merge materials
    t = time.perf_counter()
    select_only(ms)
    if len(ms) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = item["id"]
    first = {}
    remap = {}
    for i, s in enumerate(ob.material_slots):
        key = s.material.name.split('.')[0] if s.material else None
        if key in first:
            remap[i] = first[key]
        else:
            first[key] = i
    if remap:
        for p in ob.data.polygons:
            if p.material_index in remap:
                p.material_index = remap[p.material_index]
        bpy.ops.object.material_slot_remove_unused()
    r["material_slots_after"] = len(ob.material_slots)
    r["materials_after"] = len({s.material.name for s in ob.material_slots if s.material})
    tick(tm, "join_merge", t)
    # 3 pivot bottom-centre -> world origin (Z-up after glTF import)
    t = time.perf_counter()
    co = [ob.matrix_world @ v.co for v in ob.data.vertices]
    mn = Vector((min(c.x for c in co), min(c.y for c in co), min(c.z for c in co)))
    mx = Vector((max(c.x for c in co), max(c.y for c in co), max(c.z for c in co)))
    piv = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    for v in ob.data.vertices:
        v.co -= piv
    ob.location = (0, 0, 0)
    r["size_xyz_m"] = [round(x, 3) for x in (mx - mn)]
    tick(tm, "pivot", t)
    # 5 LOD
    t = time.perf_counter()
    lod1 = ob.copy()
    lod1.data = ob.data.copy()
    lod1.name = item["id"] + "_lod1"
    bpy.context.scene.collection.objects.link(lod1)
    select_only([lod1])
    md = lod1.modifiers.new("Decimate", 'DECIMATE')
    md.ratio = 0.5
    bpy.ops.object.modifier_apply(modifier=md.name)
    r["tris_lod0"] = tris(ob)
    r["tris_lod1"] = tris(lod1)
    tick(tm, "lod", t)
    # 6 AO
    t = time.perf_counter()
    paths = []
    for o in (ob, lod1):
        p = None
        try:
            p = bake_ao(o)
        except Exception as e:
            r["notes"].append("bake failed on %s: %r; fallback raycast" % (o.name, e))
        if p is None:
            raycast_ao(o)
            p = "raycast"
        paths.append(p)
    r["ao_path"] = paths
    tick(tm, "ao", t)
    # 7 export
    t = time.perf_counter()
    f0 = os.path.join(OUT, item["id"] + ".glb")
    f1 = os.path.join(OUT, item["id"] + ".lod1.glb")
    for o, f in ((ob, f0), (lod1, f1)):
        select_only([o])
        bpy.ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True,
                                  export_vertex_color='ACTIVE',
                                  export_active_vertex_color_when_no_material=True,
                                  export_yup=True, export_apply=True)
    r["bytes_lod0"] = os.path.getsize(f0)
    r["bytes_lod1"] = os.path.getsize(f1)
    tick(tm, "export", t)
    if item["id"] == job.get("thumb_id"):
        t = time.perf_counter()
        r["thumb"] = thumb(ob, item["id"])
        tick(tm, "thumb", t)
    return r


def bake_ao(o):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = SAMPLES
    for a in list(o.data.color_attributes):
        o.data.color_attributes.remove(a)
    ca = o.data.color_attributes.new("AO", 'BYTE_COLOR', 'CORNER')
    o.data.color_attributes.active_color = ca
    select_only([o])
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS', margin=0)
    vals = [tuple(round(c, 3) for c in d.color) for d in ca.data[:200]]
    if len(set(vals)) < 2:
        raise RuntimeError("bake produced uniform colours")
    return "cycles_bake"


def raycast_ao(o, rays=24):
    me = o.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    ca = me.color_attributes.new("AO", 'BYTE_COLOR', 'CORNER')
    me.color_attributes.active_color = ca
    bm = bmesh.new()
    bm.from_mesh(me)
    bvh = BVHTree.FromBMesh(bm)
    rnd = random.Random(1)
    maxd = 1.0
    for li, loop in enumerate(me.loops):
        v = me.vertices[loop.vertex_index]
        n = v.normal.normalized()
        hit = 0
        a = n.cross(Vector((0, 0, 1)) if abs(n.z) < .9 else Vector((1, 0, 0))).normalized()
        b = n.cross(a)
        for _ in range(rays):
            u1, u2 = rnd.random(), rnd.random()
            rr = math.sqrt(u1)
            ph = 2 * math.pi * u2
            d = (a * rr * math.cos(ph) + b * rr * math.sin(ph) + n * math.sqrt(1 - u1)).normalized()
            if bvh.ray_cast(v.co + n * 1e-3, d, maxd)[0] is not None:
                hit += 1
        k = 1 - hit / rays
        ca.data[li].color = (k, k, k, 1)
    bm.free()


def thumb(ob, id_):
    sc = bpy.context.scene
    res = {"engine_tried": []}
    cam_d = bpy.data.cameras.new("c")
    cam_d.type = 'ORTHO'
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam
    dims = ob.dimensions
    ext = max(dims)
    cam_d.ortho_scale = ext * 1.6
    c = Vector((0, 0, dims.z / 2))
    direction = Vector((1, -1, 0.8)).normalized()
    cam.location = c + direction * ext * 6
    cam.rotation_euler = (c - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam_d.clip_end = 1000
    ld = bpy.data.lights.new("sun", 'SUN')
    ld.energy = 3
    sun = bpy.data.objects.new("sun", ld)
    sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(30))
    wd = bpy.data.worlds.new("w")
    wd.use_nodes = True
    wd.node_tree.nodes["Background"].inputs[1].default_value = 1.0
    wd.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.8, 0.8, 1)
    sc.world = wd
    r = sc.render
    r.resolution_x = r.resolution_y = 256
    r.resolution_percentage = 100
    r.film_transparent = True
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    png = os.path.join(OUT, "thumb_%s.png" % id_)
    for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_WORKBENCH', 'CYCLES'):
        t = time.perf_counter()
        try:
            r.engine = eng
            if eng == 'CYCLES':
                sc.cycles.device = 'CPU'
                sc.cycles.samples = 32
            if eng == 'BLENDER_WORKBENCH':
                sc.display.shading.light = 'STUDIO'
                sc.display.shading.color_type = 'MATERIAL'
            r.filepath = png
            bpy.ops.render.render(write_still=True)
            if not os.path.exists(png):
                raise RuntimeError("no file written")
            res["engine"] = eng
            res["seconds"] = round(time.perf_counter() - t, 3)
            res["engine_tried"].append(eng + ":ok")
            break
        except Exception as e:
            res["engine_tried"].append("%s:fail:%r" % (eng, e))
    res["png_bytes"] = os.path.getsize(png)
    try:
        r.image_settings.file_format = 'WEBP'
        r.image_settings.color_mode = 'RGBA'
        r.image_settings.quality = 85
        wp = os.path.join(OUT, "thumb_%s.webp" % id_)
        img = bpy.data.images.get("Render Result")
        img.save_render(wp, scene=sc)
        res["webp_bytes"] = os.path.getsize(wp)
    except Exception as e:
        res["webp"] = "fail:%r" % e
    return res


rep = {"blender": bpy.app.version_string, "items": []}
t0 = time.perf_counter()
for it in job["items"]:
    try:
        rep["items"].append(process(it))
    except Exception:
        import traceback
        rep["items"].append({"id": it["id"], "error": traceback.format_exc()})
rep["script_seconds"] = round(time.perf_counter() - t0, 3)
json.dump(rep, open(job["report"], "w"), indent=1)
print("REPORT_DONE")
