"""thumbnails.py: toon renders of the vignette actors in ONE Blender process (contact sheet + clip frame strips).

blender -b --factory-startup -P tools/blender/vignettes/thumbnails.py -- job.json

Same look as the Home catalog thumbnails (tools/blender/thumbnails.py on branch `home`): every material is rebuilt as
base colour x baked vertex AO x a 3-band toon ramp (0.59 / 0.84 / 1.0, the game's gradientMap), warm key light from
the upper left, ink (#5A4636) inverted-hull outline, fixed isometric orthographic camera, transparent film. The
hulls are built from the *evaluated* (posed) meshes so skinned actors outline correctly.

job = { "out": dir, "sheet": path, "stripsDir": dir, "size": 320, "cols": 8, "bg": "#F3E6D3",
        "items": [ {id, label, glb, group, pose: {clip, frame} | null, yaw} ],
        "strips": [ {id, label, frames: [ {glb, clip?, frame?} ], yaw, size} ] }
Raw (uncompressed) GLBs only: Blender cannot import EXT_meshopt_compression.
"""

import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import vcommon as V  # noqa: E402

INK = "#5A4636"
BANDS = (0.59, 0.84, 1.0)
MARGIN = 1.18
OUTLINE_PX = 3.4  # at 640 px renders
KEY_DIR = Vector((-7.0, -2.5, 9.0))
CAM_DIR = Vector((1.0, -1.0, 1.0)).normalized()
SHADOW_THRESHOLD = 0.50
SHADOW_ALPHA = 0.30
BLOB_ALPHA = 0.34
RAMP_STOPS = ((0.0, BANDS[0]), (0.40, BANDS[1]), (0.72, BANDS[2]))
RENDER = 640


def glb_materials(path):
    with open(path, "rb") as fh:
        data = fh.read()
    ln = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + ln].decode("utf-8"))
    out = {}
    for m in doc.get("materials", []):
        pbr = m.get("pbrMetallicRoughness", {})
        out[m.get("name", "")] = tuple(pbr.get("baseColorFactor", [0.8, 0.8, 0.8, 1])[:3])
    return out



def setup_scene(size):
    sc = bpy.context.scene
    r = sc.render
    r.engine = "BLENDER_EEVEE_NEXT"
    r.film_transparent = True
    r.resolution_x = r.resolution_y = size
    r.resolution_percentage = 100
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.display_settings.display_device = "sRGB"
    ev = sc.eevee
    ev.taa_render_samples = 32
    ev.use_shadows = True
    ev.use_raytracing = False
    ev.shadow_ray_count = 3
    ev.shadow_step_count = 8
    w = bpy.data.worlds.new("world")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    amb = V.hex_to_linear("#FFF1DC")
    bg.inputs["Color"].default_value = (amb[0], amb[1], amb[2], 1)
    bg.inputs["Strength"].default_value = 0.42
    sc.world = w
    ld = bpy.data.lights.new("key", "SUN")
    ld.energy = 2.6
    ld.color = V.hex_to_linear("#FFF3DC")
    ld.angle = math.radians(2.0)
    ld.use_shadow = True
    key = bpy.data.objects.new("key", ld)
    sc.collection.objects.link(key)
    key.rotation_euler = (-KEY_DIR).to_track_quat("-Z", "Y").to_euler()
    cd = bpy.data.cameras.new("cam")
    cd.type = "ORTHO"
    cd.clip_start = 0.01
    cd.clip_end = 400
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam


def _ramp(nt):
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = RAMP_STOPS[0][0], (RAMP_STOPS[0][1],) * 3 + (1,)
    els[1].position, els[1].color = RAMP_STOPS[1][0], (RAMP_STOPS[1][1],) * 3 + (1,)
    e = els.new(RAMP_STOPS[2][0])
    e.color = (RAMP_STOPS[2][1],) * 3 + (1,)
    return ramp


_mat_cache = {}


def toon_material(name, rgb, ao_layer, emissive):
    key = (name, tuple(round(c, 4) for c in rgb), ao_layer, emissive)
    if key in _mat_cache:
        return _mat_cache[key]
    mat = bpy.data.materials.new("toon::" + name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    col = nt.nodes.new("ShaderNodeRGB")
    col.outputs[0].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    cur = col.outputs[0]
    if ao_layer and not emissive:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = ao_layer
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs[0].default_value = 1.0
        nt.links.new(cur, mul.inputs[6])
        nt.links.new(vc.outputs["Color"], mul.inputs[7])
        cur = mul.outputs[2]
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    ramp = _ramp(nt)
    nt.links.new(diff.outputs["BSDF"], s2r.inputs["Shader"])
    nt.links.new(s2r.outputs["Color"], bw.inputs["Color"])
    nt.links.new(bw.outputs["Val"], ramp.inputs["Fac"])
    shade = nt.nodes.new("ShaderNodeMix")
    shade.data_type = "RGBA"
    shade.blend_type = "MULTIPLY"
    shade.inputs[0].default_value = 1.0
    nt.links.new(cur, shade.inputs[6])
    nt.links.new(ramp.outputs["Color"], shade.inputs[7])
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(shade.outputs[2], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    mat.use_backface_culling = False
    _mat_cache[key] = mat
    return mat


def _ink_node(nt):
    em = nt.nodes.new("ShaderNodeEmission")
    c = V.hex_to_linear(INK)
    em.inputs["Color"].default_value = (c[0], c[1], c[2], 1)
    return em


def ink_material():
    m = bpy.data.materials.get("ink")
    if m:
        return m
    m = bpy.data.materials.new("ink")
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(_ink_node(nt).outputs[0], out.inputs["Surface"])
    m.use_backface_culling = True
    return m


def _radial(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (2, 2, 2)
    mp.inputs["Location"].default_value = (-1, -1, 0)
    gr = nt.nodes.new("ShaderNodeTexGradient")
    gr.gradient_type = "QUADRATIC_SPHERE"
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    com = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["X"], com.inputs["X"])
    nt.links.new(sep.outputs["Y"], com.inputs["Y"])
    nt.links.new(com.outputs[0], mp.inputs["Vector"])
    nt.links.new(mp.outputs[0], gr.inputs["Vector"])
    return gr.outputs["Fac"]


def shadow_material():
    m = bpy.data.materials.get("shadowfloor")
    if m:
        return m
    m = bpy.data.materials.new("shadowfloor")
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    diff = nt.nodes.new("ShaderNodeBsdfDiffuse")
    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    step = nt.nodes.new("ShaderNodeMath")
    step.operation = "LESS_THAN"
    step.inputs[1].default_value = SHADOW_THRESHOLD
    nt.links.new(diff.outputs[0], s2r.inputs[0])
    nt.links.new(s2r.outputs[0], bw.inputs[0])
    nt.links.new(bw.outputs[0], step.inputs[0])
    fall = nt.nodes.new("ShaderNodeMath")
    fall.operation = "MULTIPLY"
    nt.links.new(step.outputs[0], fall.inputs[0])
    nt.links.new(_radial(nt), fall.inputs[1])
    amt = nt.nodes.new("ShaderNodeMath")
    amt.operation = "MULTIPLY"
    amt.inputs[1].default_value = SHADOW_ALPHA
    nt.links.new(fall.outputs[0], amt.inputs[0])
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mx = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(amt.outputs[0], mx.inputs[0])
    nt.links.new(tr.outputs[0], mx.inputs[1])
    nt.links.new(_ink_node(nt).outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs["Surface"])
    m.surface_render_method = "BLENDED"
    return m


def blob_material():
    m = bpy.data.materials.get("blob")
    if m:
        return m
    m = bpy.data.materials.new("blob")
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    amt = nt.nodes.new("ShaderNodeMath")
    amt.operation = "MULTIPLY"
    amt.inputs[1].default_value = BLOB_ALPHA
    nt.links.new(_radial(nt), amt.inputs[0])
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mx = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(amt.outputs[0], mx.inputs[0])
    nt.links.new(tr.outputs[0], mx.inputs[1])
    nt.links.new(_ink_node(nt).outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs["Surface"])
    m.surface_render_method = "BLENDED"
    return m



def clear_item():
    for o in list(bpy.data.objects):
        if o.name in ("key", "cam"):
            continue
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.armatures, bpy.data.actions):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


def load(item):
    """Import the GLB and put it in its pose. Returns (mesh objects, materials dict)."""
    clear_item()
    mats = glb_materials(item["glb"])
    bpy.ops.import_scene.gltf(filepath=item["glb"])
    for o in [o for o in bpy.data.objects if o.name.startswith("Icosphere")]:
        bpy.data.objects.remove(o, do_unlink=True)
    pose = item.get("pose")
    for ob in bpy.data.objects:
        ad = ob.animation_data
        if not ad:
            continue
        for tr in ad.nla_tracks:
            tr.mute = True
        want = None
        if pose and ob.type == "ARMATURE":
            for tr in ad.nla_tracks:
                if tr.name == pose["clip"] and tr.strips:
                    want = tr.strips[0].action
        ad.action = want
        if want is not None and hasattr(ad, "action_slot") and want.slots:
            ad.action_slot = want.slots[0]
    bpy.context.scene.frame_set(int(pose["frame"]) if pose else 0)
    bpy.context.view_layer.update()
    return [o for o in bpy.context.scene.objects if o.type == "MESH"], mats


def evaluated_points(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in objs:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        pts += [ev.matrix_world @ v.co for v in me.vertices]
        ev.to_mesh_clear()
    return pts


def bounds(pts):
    return (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
            Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))


def yaw_scene(objs, yaw):
    if not yaw:
        return
    top = [o for o in bpy.context.scene.objects if o.parent is None and o.name not in ("key", "cam")]
    piv = bpy.data.objects.new("yaw", None)
    bpy.context.scene.collection.objects.link(piv)
    for o in top:
        o.parent = piv
    piv.rotation_euler = (0, 0, math.radians(yaw))
    bpy.context.view_layer.update()


def weld_hull(ob, thickness):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me0 = ev.to_mesh()
    bm = bmesh.new()
    bm.from_mesh(me0)
    ev.to_mesh_clear()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thickness
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(ob.name + "_ink")
    bm.to_mesh(me)
    bm.free()
    hull = bpy.data.objects.new(ob.name + "_ink", me)
    hull.matrix_world = ev.matrix_world
    bpy.context.scene.collection.objects.link(hull)
    me.materials.append(ink_material())
    return hull


def toonify(objs, mats, thickness, hulls=True):
    made = []
    for ob in objs:
        layer = None
        if ob.data.color_attributes:
            act = ob.data.color_attributes.active_color or ob.data.color_attributes[0]
            layer = act.name
        for slot in ob.material_slots:
            src = slot.material
            name = V_stem(src.name) if src else "fallback"
            rgb = mats.get(name) or mats.get(src.name if src else "", (0.8, 0.8, 0.8))
            slot.material = toon_material(name, rgb, layer, name.startswith("lit_"))
        for p in ob.data.polygons:
            p.use_smooth = p.use_smooth
        if hulls and ob.data.polygons:
            made.append(weld_hull(ob, thickness))
    return made


def V_stem(name):
    import re

    return re.sub(r"\.\d+$", "", name)


def frame_camera(cam, mn, mx, scale_override=None):
    centre = (mn + mx) / 2
    v = -CAM_DIR
    right = v.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(v).normalized()
    corners = [Vector((x, y, z)) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z)]
    rs = [(c - centre).dot(right) for c in corners]
    us = [(c - centre).dot(up) for c in corners]
    mid_r, mid_u = (min(rs) + max(rs)) / 2, (min(us) + max(us)) / 2
    span = max(max(rs) - min(rs), max(us) - min(us))
    target = centre + right * mid_r + up * mid_u
    cam.location = target + CAM_DIR * 60
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.ortho_scale = (scale_override or span * MARGIN)
    return cam.data.ortho_scale


def add_ground(mn, mx, scale):
    cx, cy = (mn.x + mx.x) / 2, (mn.y + mx.y) / 2
    dims = mx - mn
    blob = max(dims.x, dims.y) * 0.62 + 0.12
    for name, half, z, mat in (("ground", scale * 0.62, -0.002, shadow_material()), ("blob", blob, -0.001, blob_material())):
        bpy.ops.mesh.primitive_plane_add(size=half * 2, location=(cx, cy, z))
        g = bpy.context.active_object
        g.name = name
        g.data.materials.append(mat)


def render_still(path, cam, item, size, scale_override=None, centre_override=None, ground=True):
    objs, mats = load(item)
    yaw_scene(objs, item.get("yaw", 0))
    pts = evaluated_points(objs)
    mn, mx = bounds(pts)
    if centre_override is not None:
        mn, mx = centre_override
    scale = frame_camera(cam, mn, mx, scale_override)
    toonify(objs, mats, OUTLINE_PX / size * scale)
    if ground:
        add_ground(mn, mx, scale)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return (mn, mx, scale)



def read_png(path):
    im = bpy.data.images.load(path)
    w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    bpy.data.images.remove(im)
    return a


def downsample(a, k):
    h, w = a.shape[:2]
    a = a.reshape(h // k, k, w // k, k, 4).mean(axis=(1, 3))
    return a


def over(dst, src, x, y):
    """Alpha-composite src (h,w,4, premultiplied-ish straight alpha) onto dst at bottom-left offset (x, y)."""
    h, w = src.shape[:2]
    region = dst[y:y + h, x:x + w]
    sa = src[..., 3:4]
    region[..., :3] = src[..., :3] * sa + region[..., :3] * (1 - sa)
    region[..., 3:4] = sa + region[..., 3:4] * (1 - sa)


def label_image(text, width, height, scale_factor=1.0):
    """Render `text` (ink colour, transparent bg) with a text object and the Workbench engine."""
    sc = bpy.context.scene
    old = (sc.render.engine, sc.render.resolution_x, sc.render.resolution_y, sc.camera)
    clear_item()
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x, sc.render.resolution_y = width * 2, height * 2
    sc.display.shading.light = "FLAT"
    sc.display.shading.color_type = "SINGLE"
    sc.display.shading.single_color = V.hex_to_linear(INK)
    bpy.ops.object.text_add(location=(0, 0, 0))
    t = bpy.context.active_object
    t.data.body = text
    t.data.align_x = "CENTER"
    t.data.align_y = "CENTER"
    t.data.size = 1.0
    bpy.ops.object.convert(target="MESH")
    cam_d = bpy.data.cameras.new("lc")
    cam_d.type = "ORTHO"
    cam = bpy.data.objects.new("lc", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.location = (0, 0, 10)
    cam.rotation_euler = (0, 0, 0)
    dims = t.dimensions
    ref = 1.7 * width / height  # constant text height across labels
    cam_d.ortho_scale = max(ref, dims.x * 1.08)
    path = os.path.join(bpy.app.tempdir, "label.png")
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    a = read_png(path)
    bpy.data.objects.remove(t, do_unlink=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    sc.render.engine, sc.render.resolution_x, sc.render.resolution_y, sc.camera = old[0], old[1], old[2], old[3]
    return downsample(a, 2)


def main():
    job = json.load(open(sys.argv[sys.argv.index("--") + 1], encoding="utf-8"))
    V.reset()
    size = int(job.get("size", 320))
    sc, cam = setup_scene(RENDER)
    os.makedirs(job["out"], exist_ok=True)
    os.makedirs(job["stripsDir"], exist_ok=True)
    bg = V.hex_to_linear(job.get("bg", "#F3E6D3"))
    cell_px = {}
    # --- contact sheet cells
    for it in job["items"]:
        path = os.path.join(job["out"], it["id"] + ".png")
        render_still(path, cam, it, RENDER)
        cell_px[it["id"]] = downsample(read_png(path), RENDER // size)
        print("RENDERED", it["id"])
    cols = int(job.get("cols", 8))
    lab_h = 40
    pad = 14
    items_all = job["items"]
    rows = [items_all[i:i + cols] for i in range(0, len(items_all), cols)]  # one continuous flow, grouped by order
    W = cols * size + (cols + 1) * pad
    H = len(rows) * (size + lab_h + pad) + pad
    sheet = np.zeros((H, W, 4), dtype=np.float32)
    sheet[..., 0], sheet[..., 1], sheet[..., 2], sheet[..., 3] = bg[0], bg[1], bg[2], 1.0
    for ri, row in enumerate(rows):
        y_top = pad + ri * (size + lab_h + pad)
        for ci, it in enumerate(row):
            x = pad + ci * (size + pad)
            y = H - (y_top + size)  # bottom-left origin
            over(sheet, cell_px[it["id"]], x, y)
            lab = label_image(it["label"], size, lab_h - 8)
            lw = lab.shape[1]
            over(sheet, lab, x + (size - lw) // 2, H - (y_top + size + lab_h - 4))
    out_img = bpy.data.images.new("sheet", W, H, alpha=True)
    out_img.pixels.foreach_set(sheet.ravel())
    # convert the scene-linear values to sRGB on save (the pixels are display-referred already for
    # the renders)
    out_img.filepath_raw = job["sheet"]
    out_img.file_format = "PNG"
    out_img.save()
    print("SHEET", job["sheet"], W, H)

    # --- strips
    for st in job.get("strips", []):
        ssize = int(st.get("size", 256))
        frames = st["frames"]
        # pass 1: a shared camera frame
        mn_all = mx_all = None
        for fr in frames:
            objs, _m = load(fr)
            yaw_scene(objs, st.get("yaw", 0))
            mn, mx = bounds(evaluated_points(objs))
            mn_all = mn if mn_all is None else Vector((min(mn_all.x, mn.x), min(mn_all.y, mn.y), min(mn_all.z, mn.z)))
            mx_all = mx if mx_all is None else Vector((max(mx_all.x, mx.x), max(mx_all.y, mx.y), max(mx_all.z, mx.z)))
        tiles = []
        for i, fr in enumerate(frames):
            p = os.path.join(bpy.app.tempdir, "strip_%s_%d.png" % (st["id"], i))
            fr = dict(fr)
            fr["yaw"] = st.get("yaw", 0)
            objs, mats = load(fr)
            yaw_scene(objs, st.get("yaw", 0))
            scale = frame_camera(cam, mn_all, mx_all)
            toonify(objs, mats, OUTLINE_PX / RENDER * scale)
            add_ground(mn_all, mx_all, scale)
            sc.render.filepath = p
            bpy.ops.render.render(write_still=True)
            tiles.append(downsample(read_png(p), RENDER // ssize))
        n = len(tiles)
        Wt = n * ssize + (n + 1) * 8
        Ht = ssize + 8 * 2 + 36
        strip = np.zeros((Ht, Wt, 4), dtype=np.float32)
        strip[..., 0], strip[..., 1], strip[..., 2], strip[..., 3] = bg[0], bg[1], bg[2], 1.0
        for i, t in enumerate(tiles):
            over(strip, t, 8 + i * (ssize + 8), 36 + 8)
        lab = label_image(st["label"], Wt // 2, 30)
        over(strip, lab, (Wt - lab.shape[1]) // 2, 4)
        im = bpy.data.images.new("strip_" + st["id"], Wt, Ht, alpha=True)
        im.pixels.foreach_set(strip.ravel())
        im.filepath_raw = os.path.join(job["stripsDir"], st["id"] + ".png")
        im.file_format = "PNG"
        im.save()
        print("STRIP", st["id"], Wt, Ht)


main()
