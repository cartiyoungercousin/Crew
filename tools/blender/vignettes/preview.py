"""preview.py: quick Workbench previews of GLBs (development aid, not the shipped thumbnails).

blender -b --factory-startup -P tools/blender/vignettes/preview.py -- out_dir [--frame N] [--clip name] [--view front|iso|side|top] a.glb b.glb ...
Renders <out_dir>/<stem>.png, 640 px, transparent, flat material colours with studio light.
"""
import math, os, sys
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
out = argv.pop(0)
opts = {"frame": None, "clip": None, "view": "iso", "size": 640}
files = []
i = 0
while i < len(argv):
    if argv[i] in ("--frame", "--clip", "--view", "--size"):
        opts[argv[i][2:]] = argv[i + 1]; i += 2
    else:
        files.append(argv[i]); i += 1
os.makedirs(out, exist_ok=True)

def glb_colors(path):
    import json, struct
    with open(path, "rb") as fh:
        data = fh.read()
    ln = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + ln].decode("utf-8"))
    out = {}
    for m in doc.get("materials", []):
        bc = m.get("pbrMetallicRoughness", {}).get("baseColorFactor", [0.8, 0.8, 0.8, 1])
        out[m.get("name", "")] = tuple(bc)
    return out


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.film_transparent = True
    sc.render.resolution_x = sc.render.resolution_y = int(opts["size"])
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_cavity = False
    sc.display.shading.show_object_outline = True
    sc.display.shading.object_outline_color = (0.35, 0.27, 0.21)
    sc.display.render_aa = "8"
    sc.view_settings.view_transform = "Standard"
    cd = bpy.data.cameras.new("cam"); cd.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam); sc.camera = cam
    return sc, cam

for f in files:
    sc, cam = setup()
    bpy.ops.import_scene.gltf(filepath=f)
    for o in [o for o in bpy.context.scene.objects if o.name.startswith("Icosphere")]:
        bpy.data.objects.remove(o, do_unlink=True)
    colors = glb_colors(f)
    for m in bpy.data.materials:
        key = m.name.split(".")[0] if m.name not in colors else m.name
        if key in colors:
            m.diffuse_color = colors[key]
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if opts["clip"]:
        for ob in bpy.context.scene.objects:
            ad = ob.animation_data
            if not ad:
                continue
            hit = None
            for tr in ad.nla_tracks:
                tr.mute = True
                if tr.name == opts["clip"] and tr.strips:
                    hit = tr.strips[0].action
            if hit is not None:
                ad.action = hit
                if hasattr(ad, "action_slot") and hit.slots:
                    ad.action_slot = hit.slots[0]
            else:
                ad.action = None
    if opts["frame"] is not None:
        sc.frame_set(int(opts["frame"]))
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in meshes:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        pts += [ev.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c = (mn + mx) / 2
    d = {"iso": Vector((1, -1, 0.9)), "front": Vector((0, -1, 0.15)), "side": Vector((1, 0, 0.15)), "top": Vector((0, -0.01, 1)), "back": Vector((-1, 1, 0.9))}[opts["view"]].normalized()
    cam.location = c + d * 50
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    span = max((mx - mn).length, 0.1)
    cam.data.ortho_scale = span * 1.05
    cam.data.clip_end = 200
    path = os.path.join(out, os.path.splitext(os.path.basename(f))[0] + ("_" + opts["view"] if opts["view"] != "iso" else "") + ".png")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("PREVIEW", path, [round(x, 2) for x in (mx - mn)])
