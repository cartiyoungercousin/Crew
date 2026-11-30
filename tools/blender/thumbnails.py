"""thumbnails.py: render the catalog thumbnails for ALL items in ONE Blender process.

blender -b --factory-startup -P tools/blender/thumbnails.py -- job.json

Eevee's first render pays a ~14 s shader compile; later renders reuse it, so everything goes through a
single process and a single persistent scene (objects are swapped, the camera/lights/world stay).

job = { "report", "outdir": "<where the 512 px PNGs go>", "size": 512,
        "items": [ { "id", "glb": "path.glb", "scale": 1 | [sx,sy,sz], "yaw": 0,
                     "lift": 0.012, "extras": [ {prim...} ],   # extras: a plinth under tiny items (the mouse pad)
                     "with": [ {"glb", "scale", "yaw", "materials", "at": [x, z]} ] } ,     # with: a set (mouse + keyboard)
                   { "id", "parts": [ {prim...} ] }                     # procedural stand-in (no model)
                   { "id", "swatch": {"kind": "floor"|"wall", "colors": ["#..", "#.."]} } ] }

The look matches the game (ART_DIRECTION section 3 and 4), not a CAD viewport:
  * toon shading: every material is rebuilt as  base colour x baked vertex AO x a 3-band ramp
    (0.59 / 0.84 / 1.0, the game's gradientMap) driven by a Shader-to-RGB of a diffuse BSDF, so the sun's
    real cast shadow bands too; Standard view transform (AgX washes colours out);
  * warm key light from the upper left (the game's key offset -7, 9, 2.5), soft warm ambient;
  * an ink outline (#5A4636): an inverted hull, welded so hard edges do not crack;
  * fixed 3/4 isometric camera (orthographic, 35.26 degrees), transparent background, soft contact shadow
    plus the sun's cast shadow;
  * scale-aware framing: the frame snaps to FRAME_CLASSES (fixed metres across the thumbnail), so a mug is drawn
    at the same scale as a mouse and a sofa at the same scale as a bed, and small items no longer fill the frame;
  * wall paints show a small room corner (two wall faces over a floor strip), floor paints their planks.
The PNGs are downsampled to 256 px WebP by scripts/assets-pipeline.mjs (sharp, Lanczos).
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import json  # noqa: E402
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import common as C  # noqa: E402

INK = "#5A4636"
BANDS = (0.59, 0.84, 1.0)  # the game's gradientMap: bytes [150, 150, 215, 255]
MARGIN = 1.12  # an item's largest projected extent x this must fit its size class's frame
# Scale-aware framing: the ortho frame is NOT fitted to each item (that made a mouse as big as a
# sofa)
FRAME_CLASSES = (0.32, 0.5, 0.8, 1.3, 2.1, 3.4, 5.4, 8.6)
OUTLINE_PX = 4.2  # ink width in render pixels (at 512; about 2 px in the 256 thumbnail)
KEY_DIR = Vector((-7.0, -2.5, 9.0))  # the game's key-light offset (three -7, 9, 2.5) in Blender axes
CAM_DIR = Vector((1.0, -1.0, 1.0)).normalized()  # from +x, front (-y) and above: true isometric elevation

SHADOW_THRESHOLD = 0.50  # a floor pixel darker than this (diffuse brightness) is in the sun's shadow
SHADOW_ALPHA = 0.30
BLOB_ALPHA = 0.34
RAMP_STOPS = ((0.0, BANDS[0]), (0.40, BANDS[1]), (0.72, BANDS[2]))


with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "palette.json"), encoding="utf-8") as _f:
    PALETTE = json.load(_f)


def snap_color(name, lin, overrides):
    """What the game (toon.ts toonify) draws for a flat Kenney material: def override, else by-name token, else nearest."""
    if name in overrides:
        return C.hex_to_linear(overrides[name])
    named = PALETTE["kenneyTokens"].get(name)
    if named:
        return C.hex_to_linear(named)
    targets = set(PALETTE["kenneyTokens"].values()) | set(PALETTE["snapExtra"])
    best, best_d = None, 1e9
    for h in targets:
        t = C.hex_to_linear(h)
        d = sum((lin[i] - t[i]) ** 2 for i in range(3))
        if d < best_d:
            best, best_d = t, d
    return best



def setup_scene(size):
    sc = bpy.context.scene
    r = sc.render
    r.engine = "BLENDER_EEVEE_NEXT"
    r.film_transparent = True
    r.resolution_x = r.resolution_y = size
    r.resolution_percentage = 100
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    r.image_settings.compression = 15
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.0
    sc.view_settings.gamma = 1.0
    sc.display_settings.display_device = "sRGB"
    ev = sc.eevee
    ev.taa_render_samples = 48
    ev.use_shadows = True
    ev.use_raytracing = False
    ev.shadow_ray_count = 3
    ev.shadow_step_count = 8

    # warm soft ambient (hemisphere sky #FFF6E8 / ground #E6CDB0 in the game: one flat warm colour
    # here)
    w = bpy.data.worlds.new("world")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    amb = C.hex_to_linear("#FFF1DC")
    bg.inputs["Color"].default_value = (amb[0], amb[1], amb[2], 1)
    bg.inputs["Strength"].default_value = 0.42
    sc.world = w

    # key light: warm sun from the upper left, narrow penumbra (cartoon shadows are crisp)
    ld = bpy.data.lights.new("key", "SUN")
    ld.energy = 2.6
    kc = C.hex_to_linear("#FFF3DC")
    ld.color = kc
    ld.angle = math.radians(2.0)
    ld.use_shadow = True
    key = bpy.data.objects.new("key", ld)
    sc.collection.objects.link(key)
    key.rotation_euler = (-KEY_DIR).to_track_quat("-Z", "Y").to_euler()

    cd = bpy.data.cameras.new("cam")
    cd.type = "ORTHO"
    cd.clip_start = 0.01
    cd.clip_end = 200
    cam = bpy.data.objects.new("cam", cd)
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam, key



def _ramp_node(nt):
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = RAMP_STOPS[0][0], (RAMP_STOPS[0][1],) * 3 + (1,)
    els[1].position, els[1].color = RAMP_STOPS[1][0], (RAMP_STOPS[1][1],) * 3 + (1,)
    e = els.new(RAMP_STOPS[2][0])
    e.color = (RAMP_STOPS[2][1],) * 3 + (1,)
    return ramp


def find_texture(sock, depth=0):
    """The image behind a socket, looking through the glTF importer's vertex-colour multiply nodes."""
    if depth > 6 or not sock.is_linked:
        return None
    node = sock.links[0].from_node
    if node.type == "TEX_IMAGE":
        return node.image
    for inp in node.inputs:
        found = find_texture(inp, depth + 1)
        if found is not None:
            return found
    return None


def toon_material(src, ao_layer, overrides):
    """Rebuild one material as base colour x AO x 3-band toon ramp (emission, so the bands ARE the shading)."""
    tex = None
    base = (0.8, 0.8, 0.8, 1.0)
    alpha_mode = "OPAQUE"
    glow = None  # emissive materials (lit marquees, screens, lamp shades) are drawn unshaded, as the game does
    if src.use_nodes:
        for n in src.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                base = tuple(n.inputs["Base Color"].default_value)
                if "Emission Color" in n.inputs and not n.inputs["Emission Color"].is_linked:
                    ec = tuple(n.inputs["Emission Color"].default_value)
                    if n.inputs["Emission Strength"].default_value > 0.01 and max(ec[:3]) > 0.04:
                        glow = ec
                if n.inputs["Base Color"].is_linked:
                    tex = find_texture(n.inputs["Base Color"])
                if n.inputs["Alpha"].is_linked:
                    alpha_mode = "MASK"
    if tex is None:
        rgb = snap_color(C.stem(src.name), base[:3], overrides)
        base = (rgb[0], rgb[1], rgb[2], 1.0)
    key = "toon::%s::%s::%s%s" % (src.name, ao_layer or "", "tex" if tex is not None else "%.4f%.4f%.4f" % base[:3], "::glow" if glow else "")
    mat = bpy.data.materials.get(key)
    if mat:
        return mat
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")

    if tex is not None:
        col = nt.nodes.new("ShaderNodeTexImage")
        col.image = tex
        col.interpolation = "Linear"
        color_out, alpha_out = col.outputs["Color"], col.outputs["Alpha"]
    else:
        col = nt.nodes.new("ShaderNodeRGB")
        col.outputs[0].default_value = base
        color_out, alpha_out = col.outputs[0], None

    cur = color_out
    if ao_layer:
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
    diff.inputs["Color"].default_value = (1, 1, 1, 1)
    s2r = nt.nodes.new("ShaderNodeShaderToRGB")
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    ramp = _ramp_node(nt)
    nt.links.new(diff.outputs["BSDF"], s2r.inputs["Shader"])
    nt.links.new(s2r.outputs["Color"], bw.inputs["Color"])
    nt.links.new(bw.outputs["Val"], ramp.inputs["Fac"])

    shade = nt.nodes.new("ShaderNodeMix")
    shade.data_type = "RGBA"
    shade.blend_type = "MULTIPLY"
    shade.inputs[0].default_value = 1.0
    nt.links.new(cur, shade.inputs[6])
    nt.links.new(ramp.outputs["Color"], shade.inputs[7])

    emit = nt.nodes.new("ShaderNodeEmission")
    if glow:
        emit.inputs["Color"].default_value = (glow[0], glow[1], glow[2], 1.0)
    else:
        nt.links.new(shade.outputs[2], emit.inputs["Color"])
    final = emit.outputs["Emission"]
    if alpha_out is not None and alpha_mode == "MASK":
        cut = nt.nodes.new("ShaderNodeMath")
        cut.operation = "GREATER_THAN"
        cut.inputs[1].default_value = 0.5
        nt.links.new(alpha_out, cut.inputs[0])
        tr = nt.nodes.new("ShaderNodeBsdfTransparent")
        mx = nt.nodes.new("ShaderNodeMixShader")
        nt.links.new(cut.outputs[0], mx.inputs[0])
        nt.links.new(tr.outputs[0], mx.inputs[1])
        nt.links.new(final, mx.inputs[2])
        final = mx.outputs[0]
    nt.links.new(final, out.inputs["Surface"])
    mat.use_backface_culling = False
    return mat


# The rig's own materials carry a "__thumb_" prefix
def ink_material():
    mat = bpy.data.materials.get("__thumb_ink")
    if mat:
        return mat
    mat = bpy.data.materials.new("__thumb_ink")
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    c = C.hex_to_linear(INK)
    em.inputs["Color"].default_value = (c[0], c[1], c[2], 1)
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    mat.use_backface_culling = True
    return mat


def _ink_emission(nt):
    em = nt.nodes.new("ShaderNodeEmission")
    c = C.hex_to_linear(INK)
    em.inputs["Color"].default_value = (c[0], c[1], c[2], 1)
    return em


def _radial(nt):
    """0..1 radial falloff over a plane's generated coordinates (1 in the middle, 0 at the edge)."""
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (2, 2, 2)
    mp.inputs["Location"].default_value = (-1, -1, 0)
    gr = nt.nodes.new("ShaderNodeTexGradient")
    gr.gradient_type = "QUADRATIC_SPHERE"
    # a plane's generated z is degenerate (0.5 here): keep only x and y
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    com = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["X"], com.inputs["X"])
    nt.links.new(sep.outputs["Y"], com.inputs["Y"])
    nt.links.new(com.outputs[0], mp.inputs["Vector"])
    nt.links.new(mp.outputs[0], gr.inputs["Vector"])
    return gr.outputs["Fac"]


def shadow_material():
    """Invisible floor that only shows the sun's cast shadow (shader-to-rgb of a diffuse), faded at its edge."""
    mat = bpy.data.materials.get("__thumb_shadowfloor")
    if mat:
        return mat
    mat = bpy.data.materials.new("__thumb_shadowfloor")
    mat.use_nodes = True
    nt = mat.node_tree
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
    nt.links.new(_ink_emission(nt).outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs["Surface"])
    mat.surface_render_method = "BLENDED"
    return mat


def blob_material():
    """A soft contact shadow: radial gradient in ink colour."""
    mat = bpy.data.materials.get("__thumb_blob")
    if mat:
        return mat
    mat = bpy.data.materials.new("__thumb_blob")
    mat.use_nodes = True
    nt = mat.node_tree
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
    nt.links.new(_ink_emission(nt).outputs[0], mx.inputs[2])
    nt.links.new(mx.outputs[0], out.inputs["Surface"])
    mat.surface_render_method = "BLENDED"
    return mat



def clear_item():
    for o in list(bpy.data.objects):
        if o.name in ("key", "cam"):
            continue
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for d in list(coll):
            if d.users == 0 and not d.name.startswith("__thumb_"):
                coll.remove(d)


def make_part(item, tag, p):
    """One primitive stand-in part ({prim, size [w, h, d], at, color, mat, yaw}) with its bottom-centre at `at`."""
    w, h, d = p["size"]
    mname = p.get("mat", "m_" + p["color"].lstrip("#"))
    item.setdefault("materials", {})[mname] = p["color"]
    mat = C.make_material(mname, p["color"], emission=None)
    ob = C.make_primitive(p["prim"], (w, d, h), mat, name="%s_%s" % (item["id"], tag), segments=p.get("segments", 20))
    C.rotate_z(ob, p.get("yaw", 0))
    x, y, z = p.get("at", [0, 0, 0])
    mn, mx = C.bounds(ob)
    C.translate_verts(ob, -Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z)) + C.t3(x, y, z))
    return ob


def import_for_render(item):
    """Bring in the item's meshes (anchors dropped), apply the def's scale / yaw, return the mesh objects."""
    if "glb" in item:
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=item["glb"])
        new = [o for o in bpy.context.scene.objects if o not in before]
        ms = [o for o in new if o.type == "MESH"]
        for o in [o for o in new if o.type != "MESH"]:
            bpy.data.objects.remove(o)
        C.select_only(ms)
        bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
        sc = item.get("scale", 1)
        sx, sy, sz = (sc, sc, sc) if isinstance(sc, (int, float)) else (sc[0], sc[2], sc[1])  # def [x,y,z] three -> blender
        for o in ms:
            o.scale = (sx, sy, sz)
        C.select_only(ms)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        # def yaw (radians, three Y) about the item's own origin
        yaw = float(item.get("yaw", 0))
        if abs(yaw) > 1e-6:
            for o in ms:
                o.rotation_mode = "XYZ"  # glTF nodes may arrive as quaternions, which ignore rotation_euler
                o.rotation_euler = (0, 0, yaw)
            C.select_only(ms)
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        # sit on the floor and centre on x/y of the union bounds (defs have bottom-centre pivots
        # already
        mn, mx = C.union_bounds(ms)
        shift = Vector((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z + float(item.get("lift", 0))))
        for o in ms:
            C.translate_verts(o, shift)
        # tiny items sit on a plinth of their own (a mouse on its pad): "extras" are primitive parts
        # drawn under it
        for i, p in enumerate(item.get("extras", [])):
            ms.append(make_part(item, "x%d" % i, p))
        for sub in item.get("with", []):
            sub = dict(sub, id=item["id"])
            item.setdefault("materials", {}).update(sub.get("materials", {}))
            extra = import_for_render(sub)
            ax, az = sub.get("at", [0, 0])
            for o in extra:
                C.translate_verts(o, C.t3(ax, 0, az))
            ms += extra
        return ms
    if "parts" in item:
        return [make_part(item, str(i), p) for i, p in enumerate(item["parts"])]
    if "swatch" in item:
        sw = item["swatch"]
        cols = sw["colors"]
        objs = []
        if sw["kind"] == "floor":
            n = 4
            plank = 1.6 / n
            for i in range(n):
                item.setdefault("materials", {})["sw_%d" % (i % len(cols))] = cols[i % len(cols)]
                mat = C.make_material("sw_%d" % (i % len(cols)), cols[i % len(cols)])
                ob = C.make_primitive("box", (plank - 0.012, 1.6, 0.07), mat, name="plank%d" % i)
                C.translate_verts(ob, Vector((-0.8 + plank * (i + 0.5), 0, 0.035)))
                objs.append(ob)
        else:  # wall: a small room corner, two wall faces (upper colour over a wainscot band) on a floor strip
            top, low = cols[0], cols[1] if len(cols) > 1 else cols[0]
            item["materials"] = {
                "sw_top": top, "sw_low": low, "sw_trim": "#FFF9EE", "sw_floor": "#E3BE94", "sw_seam": "#B98D63",
            }
            m_top, m_low = C.make_material("sw_top", top), C.make_material("sw_low", low)
            m_trim, m_floor = C.make_material("sw_trim", "#FFF9EE"), C.make_material("sw_floor", "#E3BE94")
            m_seam = C.make_material("sw_seam", "#B98D63")
            size, th, hh, wain, fl = 1.5, 0.07, 1.25, 0.46, 0.05
            floor = C.make_primitive("box", (size, size, fl), m_floor, name="floor")
            C.translate_verts(floor, Vector((0, 0, fl / 2)))
            objs = [floor]
            for k in range(1, 4):  # plank seams on the floor strip
                seam = C.make_primitive("box", (size - 0.02, 0.012, 0.004), m_seam, name="seam%d" % k)
                C.translate_verts(seam, Vector((0, -size / 2 + size * k / 4, fl + 0.002)))
                objs.append(seam)
            for name, along_x in (("back", True), ("left", False)):
                dx, dy = (size, th) if along_x else (th, size)
                pos = Vector((0, size / 2 - th / 2, 0)) if along_x else Vector((-size / 2 + th / 2, 0, 0))
                up = C.make_primitive("box", (dx, dy, hh - wain), m_top, name=name + "_up")
                C.translate_verts(up, pos + Vector((0, 0, fl + wain + (hh - wain) / 2)))
                lo = C.make_primitive("box", (dx + (0 if along_x else 0.014), dy + (0.014 if along_x else 0), wain), m_low, name=name + "_low")
                C.translate_verts(lo, pos + Vector((0.0 if along_x else 0.007, -0.007 if along_x else 0.0, fl + wain / 2)))
                cap = C.make_primitive("box", (dx + (0 if along_x else 0.03), dy + (0.03 if along_x else 0), 0.04), m_trim, name=name + "_cap")
                C.translate_verts(cap, pos + Vector((0.0 if along_x else 0.015, -0.015 if along_x else 0.0, fl + wain)))
                objs += [up, lo, cap]
        return objs
    raise ValueError("item needs glb, parts or swatch")


def weld_hull(ob, thickness):
    """An inverted-hull ink shell: a welded copy pushed out along smooth normals, normals flipped."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * thickness
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(ob.name + "_ink")
    bm.to_mesh(me)
    bm.free()
    hull = bpy.data.objects.new(ob.name + "_ink", me)
    hull.matrix_world = ob.matrix_world
    bpy.context.scene.collection.objects.link(hull)
    me.materials.append(ink_material())
    return hull


def frame(cam, objs):
    """Fit the ortho camera: same margin for every item, bbox centred."""
    mn, mx = C.union_bounds(objs)
    centre = (mn + mx) / 2
    v = -CAM_DIR  # camera -> target
    right = v.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(v).normalized()
    corners = [Vector((x, y, z)) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z)]
    rs = [(c - centre).dot(right) for c in corners]
    us = [(c - centre).dot(up) for c in corners]
    mid_r, mid_u = (min(rs) + max(rs)) / 2, (min(us) + max(us)) / 2
    span = max(max(rs) - min(rs), max(us) - min(us))
    target = centre + right * mid_r + up * mid_u
    cam.location = target + CAM_DIR * 30
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    need = span * MARGIN
    ortho = next((c for c in FRAME_CLASSES if c >= need), need)
    cam.data.ortho_scale = ortho
    return ortho, mn, mx


def render_item(item, sc, cam, size, outdir):
    clear_item()
    objs = import_for_render(item)
    scale, mn, mx = frame(cam, objs)
    dims = mx - mn
    thickness = OUTLINE_PX / size * scale
    # materials: toon everywhere; remember AO layer per mesh
    hulls = []
    for ob in objs:
        layer = None
        if ob.data.color_attributes:
            act = ob.data.color_attributes.active_color or ob.data.color_attributes[0]
            layer = act.name
        textured_alpha = False
        for i, slot in enumerate(ob.material_slots):
            if slot.material is None:
                slot.material = C.make_material("fallback", "#CCCCCC")
            src = slot.material
            textured_alpha = textured_alpha or (src.use_nodes and any(
                n.type == "BSDF_PRINCIPLED" and n.inputs["Alpha"].is_linked for n in src.node_tree.nodes))
            slot.material = toon_material(src, layer, item.get("materials", {}))
        if not ob.material_slots:
            ob.data.materials.append(toon_material(C.make_material("fallback", "#CCCCCC"), layer, item.get("materials", {})))
        for p in ob.data.polygons:
            p.use_smooth = False
        if not textured_alpha:
            hulls.append(weld_hull(ob, thickness))
    # ground: transparent, shows the sun's cast shadow and a soft contact blob
    radius = scale * 0.62  # the cast shadow fades out before the frame edge instead of being cut by it
    blob = max(dims.x, dims.y) * 0.62 + 0.12
    for name, half, z, mat in (
        ("ground", radius, -0.002, shadow_material()),
        ("blob", blob, -0.001, blob_material()),
    ):
        bpy.ops.mesh.primitive_plane_add(size=half * 2, location=(0, 0, z))
        gp = bpy.context.active_object
        gp.name = name
        gp.data.materials.append(mat)
    out = os.path.join(outdir, item["id"] + ".png")
    sc.render.filepath = out
    bpy.ops.render.render(write_still=True)
    return {
        "png": out,
        "dims": {"w": round(dims.x, 3), "d": round(dims.y, 3), "h": round(dims.z, 3)},
        "frame": round(scale, 3),
        "frame_class": FRAME_CLASSES.index(scale) if scale in FRAME_CLASSES else len(FRAME_CLASSES),
        "metres_per_px": round(scale / size, 5),
    }


def main():
    job = C.load_job()
    size = int(job.get("size", 512))
    C.reset()
    sc, cam, _key = setup_scene(size)
    os.makedirs(job["outdir"], exist_ok=True)
    C.run_items(job, "thumbnails", job["items"], lambda it: render_item(it, sc, cam, size, job["outdir"]))



if __name__ == "__main__":
    main()
