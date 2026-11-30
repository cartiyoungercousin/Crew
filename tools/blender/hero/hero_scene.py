"""The landing page's hero vignette: the Crew mug as a small felt-and-clay character at work (Blender 4.5, Cycles, headless).

    blender -b --factory-startup -P tools/blender/hero/hero_scene.py -- [options]

Options (all optional):
    --variant A|B|C     A = the mug on a cushion at a low wooden table with a laptop and a desk lamp (the one the page uses)
                        B = the mug standing at a desk with a tiny monitor and keyboard
                        C = the mug on a cushion, laptop on the floor, nothing else (the most minimal)
    --still OUT.png     render one frame (see --t) to OUT.png
    --t SECONDS         the moment of the loop for --still (default 5.0: the check is up)
    --frames DIR        render the whole loop as DIR/f_0001.png ... (RGBA, 16-bit, transparent film + shadow catcher)
    --range A-B         only frames A..B of --frames (1-based, inclusive)
    --res WxH           output size in pixels (default 1440x1080: the page shows it at up to about 720x540 CSS px, sharp on 2x screens)
    --samples N         Cycles samples (default 256, adaptive, denoised)
    --mood day|night    day = the light page (bright, airy), night = the dark page (the room dim, the lamp and the screen glowing)
    --fps N             frames per second of the loop (default 30)
    --save PATH.blend   save the built scene (lights, camera, the keyed loop) to PATH.blend

The whole scene is built from primitives here: no imported models, textures or fonts, so the .blend and every frame are original
work. The loop is keyed frame by frame from the functions in `pose_at(t)`, so frame 1 follows the last frame seamlessly.
Colours are Crew's: cream #FFF1DC, terracotta #E5805C, toast #EACBA2, espresso #3B2B26, amber steam #F5B04F, coral #F08A5D.
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(name, default=None):
    if name in argv:
        i = argv.index(name)
        return argv[i + 1] if i + 1 < len(argv) else True
    return default


VARIANT = opt("--variant", "A")
FPS = int(opt("--fps", 30))
LOOP = 10.0  # seconds
NFRAMES = int(round(LOOP * FPS))
RES = [int(v) for v in opt("--res", "1440x1080").split("x")]
SAMPLES = int(opt("--samples", 256))
NIGHT = opt("--mood", "day") == "night"
TAU = math.tau


def lin(h):
    h = h.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


CREAM = "#FFF1DC"
TERRA = "#E5805C"
TOAST = "#EACBA2"
ESPRESSO = "#3B2B26"
AMBER = "#F5B04F"
CORAL = "#F08A5D"
WOOD = "#C8925F"
WOOD_DARK = "#B98356"
CUSHION = "#E9A86B"
BLUSH = "#F29C8A"
INKTILE = "#4A3B32"
SAGE = "#9DBF8F"
RUG = "#E6C49C" if NIGHT else "#F2D6B3"
SCREEN_GLOW = 2.6 if NIGHT else 1.4
RUG_BAND = "#E9A27E"

_mats = {}


def principled(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes["Principled BSDF"]
    return m, nt, p


def fuzz_bump(nt, p, scale=380.0, strength=0.12, distance=0.004):
    """A fine fibre-like bump (felt): noise -> bump -> normal."""
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = 6.0
    n.inputs["Roughness"].default_value = 0.65
    b = nt.nodes.new("ShaderNodeBump")
    b.inputs["Strength"].default_value = strength
    b.inputs["Distance"].default_value = distance
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    nt.links.new(n.outputs["Fac"], b.inputs["Height"])
    nt.links.new(b.outputs["Normal"], p.inputs["Normal"])


def felt(name, hexcol, sheen=0.55, sss=0.12, rough=0.88, bump=0.1):
    if name in _mats:
        return _mats[name]
    m, nt, p = principled(name)
    p.inputs["Base Color"].default_value = lin(hexcol)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Sheen Weight"].default_value = sheen
    p.inputs["Sheen Roughness"].default_value = 0.45
    p.inputs["Sheen Tint"].default_value = (1, 0.97, 0.92, 1)
    p.inputs["Subsurface Weight"].default_value = sss
    p.inputs["Subsurface Radius"].default_value = (0.9, 0.55, 0.4)
    p.inputs["Subsurface Scale"].default_value = 0.035
    p.inputs["Specular IOR Level"].default_value = 0.25
    if bump:
        fuzz_bump(nt, p, strength=bump)
    _mats[name] = m
    return m


def clay(name, hexcol, rough=0.62, sss=0.18, sheen=0.15):
    if name in _mats:
        return _mats[name]
    m, nt, p = principled(name)
    p.inputs["Base Color"].default_value = lin(hexcol)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Subsurface Weight"].default_value = sss
    p.inputs["Subsurface Radius"].default_value = (1.0, 0.6, 0.45)
    p.inputs["Subsurface Scale"].default_value = 0.04
    p.inputs["Sheen Weight"].default_value = sheen
    p.inputs["Specular IOR Level"].default_value = 0.35
    fuzz_bump(nt, p, scale=140.0, strength=0.035, distance=0.003)
    _mats[name] = m
    return m


def glossy(name, hexcol, rough=0.18):
    if name in _mats:
        return _mats[name]
    m, nt, p = principled(name)
    p.inputs["Base Color"].default_value = lin(hexcol)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Coat Weight"].default_value = 0.6
    p.inputs["Coat Roughness"].default_value = 0.08
    _mats[name] = m
    return m


def glow(name, hexcol, strength=2.0, base=None):
    if name in _mats:
        return _mats[name]
    m, nt, p = principled(name)
    p.inputs["Base Color"].default_value = lin(base or hexcol)
    p.inputs["Roughness"].default_value = 0.5
    p.inputs["Emission Color"].default_value = lin(hexcol)
    p.inputs["Emission Strength"].default_value = strength
    _mats[name] = m
    return m


def wood(name, hexcol, dark):
    if name in _mats:
        return _mats[name]
    m, nt, p = principled(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.0, 7.0, 1.0)
    w = nt.nodes.new("ShaderNodeTexWave")
    w.wave_type = "BANDS"
    w.bands_direction = "X"
    w.inputs["Scale"].default_value = 1.6
    w.inputs["Distortion"].default_value = 1.6
    w.inputs["Detail"].default_value = 3.0
    w.inputs["Detail Scale"].default_value = 1.2
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = lin(dark)
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[1].color = lin(hexcol)
    ramp.color_ramp.elements[1].position = 0.75
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], w.inputs["Vector"])
    nt.links.new(w.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = 0.66
    p.inputs["Sheen Weight"].default_value = 0.12
    p.inputs["Subsurface Weight"].default_value = 0.05
    p.inputs["Specular IOR Level"].default_value = 0.3
    b = nt.nodes.new("ShaderNodeBump")
    b.inputs["Strength"].default_value = 0.05
    b.inputs["Distance"].default_value = 0.002
    nt.links.new(w.outputs["Fac"], b.inputs["Height"])
    nt.links.new(b.outputs["Normal"], p.inputs["Normal"])
    _mats[name] = m
    return m


def mug_body_mat(height):
    """Cream clay with the logo's terracotta band, by object-space height."""
    m, nt, p = principled("mug_body")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    div = nt.nodes.new("ShaderNodeMath")
    div.operation = "DIVIDE"
    div.inputs[1].default_value = height
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = "CONSTANT"
    cr.elements[0].position = 0.0
    cr.elements[0].color = lin(CREAM)
    e = cr.elements.new(0.34)
    e.color = lin(TERRA)
    cr.elements[1].position = 0.47
    cr.elements[1].color = lin(CREAM)
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], div.inputs[0])
    nt.links.new(div.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = 0.55
    p.inputs["Subsurface Weight"].default_value = 0.15
    p.inputs["Subsurface Radius"].default_value = (1.0, 0.65, 0.45)
    p.inputs["Subsurface Scale"].default_value = 0.04
    p.inputs["Sheen Weight"].default_value = 0.2
    p.inputs["Specular IOR Level"].default_value = 0.35
    fuzz_bump(nt, p, scale=150.0, strength=0.03, distance=0.003)
    return m


def CATCH_M():
    return glow("catchlight", "#FFFDF8", 2.2, base="#FFFFFF")


def steam_mat():
    """Soft, warm, slightly see-through steam: light amber with a faint glow, so it reads as vapour, not as flames."""
    if "steam" in _mats:
        return _mats["steam"]
    m, nt, p = principled("steam")
    p.inputs["Base Color"].default_value = lin("#FFE6C4")
    p.inputs["Roughness"].default_value = 0.9
    p.inputs["Sheen Weight"].default_value = 0.6
    p.inputs["Sheen Tint"].default_value = (1, 0.95, 0.88, 1)
    p.inputs["Subsurface Weight"].default_value = 0.35
    p.inputs["Subsurface Radius"].default_value = (1.0, 0.7, 0.45)
    p.inputs["Subsurface Scale"].default_value = 0.05
    p.inputs["Emission Color"].default_value = lin("#FFD39A")
    p.inputs["Emission Strength"].default_value = 0.45 if NIGHT else 0.2
    p.inputs["Alpha"].default_value = 0.6
    _mats["steam"] = m
    return m


COLL = None


def adopt(obj):
    """Move an object (new, or just made by an operator in whatever collection is active) into the hero collection."""
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    COLL.objects.link(obj)
    return obj


def link(obj):
    return adopt(obj)


def smooth(obj):
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj


def subsurf(obj, levels=2):
    m = obj.modifiers.new("subsurf", "SUBSURF")
    m.levels = 1
    m.render_levels = levels
    return obj


def bevel(obj, width, segments=5):
    m = obj.modifiers.new("bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "NONE"
    m.harden_normals = False
    return obj


def mesh_obj(name, bm, mat):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    link(ob)
    if mat:
        ob.data.materials.append(mat)
    return smooth(ob)


def lathe(name, profile, mat, segs=72):
    """Revolve (r, z) points round Z. Points with r == 0 become single pole vertices."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(TAU * j / segs), r * math.sin(TAU * j / segs), z)) for j in range(segs)])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for j in range(segs):
                bm.faces.new((a[0], b[j], b[(j + 1) % segs]))
        elif len(b) == 1:
            for j in range(segs):
                bm.faces.new((a[j], b[0], a[(j + 1) % segs]))
        else:
            for j in range(segs):
                bm.faces.new((a[j], b[j], b[(j + 1) % segs], a[(j + 1) % segs]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return mesh_obj(name, bm, mat)


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


def rounded_box(name, size, radius, mat, loc=(0, 0, 0), segments=5):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = size
    bpy.ops.object.transform_apply(scale=True)
    adopt(ob)
    bevel(ob, radius, segments)
    if mat:
        ob.data.materials.append(mat)
    return smooth(ob)


def ellipsoid(name, scale, mat, loc=(0, 0, 0), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=1, location=loc, rotation=rot)
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = scale
    adopt(ob)
    if mat:
        ob.data.materials.append(mat)
    return smooth(ob)


def cylinder(name, radius, depth, mat, loc=(0, 0, 0), rot=(0, 0, 0), verts=48, r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=radius, radius2=r2, depth=depth, location=loc, rotation=rot)
    ob = bpy.context.active_object
    ob.name = name
    adopt(ob)
    if mat:
        ob.data.materials.append(mat)
    return ob


def tube(name, pts, radius, mat, radii=None, caps=True, res=8):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = res
    cu.use_fill_caps = caps
    cu.resolution_u = 12
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*p, 1.0)
        if radii:
            sp.points[i].radius = radii[i]
    sp.use_endpoint_u = True
    sp.order_u = 4 if len(pts) >= 4 else len(pts)
    ob = bpy.data.objects.new(name, cu)
    link(ob)
    if mat:
        cu.materials.append(mat)
    return ob


def empty(name, loc=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.1
    link(e)
    if parent:
        e.parent = parent
    e.location = loc
    return e


def parent(child, par, keep=False):
    if keep:
        mw = child.matrix_world.copy()
        child.parent = par
        child.matrix_world = mw
    else:
        child.parent = par
    return child


EYE = (0.052, 0.03, 0.07)  # the eyes: a squashed glossy sphere (x, depth, height)
STEAM_R = 0.044  # the steam strands' thickest radius
STEAM_X = (-0.15, 0.0, 0.15)  # where the three strands leave the coffee
STEAM_H = (0.52, 0.74, 0.44)  # how tall each one rises
STEAM_N = 9


def steam_points(k, t):
    """The control points of steam strand k at loop moment t: a soft S that widens as it rises, with its wave travelling upward
    (one wave every 2.5 s, so whole cycles fit the 10 s loop) and a slow breathing of its height."""
    pts = []
    for i in range(STEAM_N):
        u = i / (STEAM_N - 1)
        ph = u * TAU * 1.0 - TAU * t / 2.5 + k * 2.1
        amp = 0.022 + 0.062 * u
        x = STEAM_X[k] * (1 + 0.35 * u) + amp * math.sin(ph)
        y = 0.03 * math.cos(u * 4 + k) + 0.025 * u * math.cos(ph)
        z = H - 0.1 + u * STEAM_H[k] * (1 + 0.07 * math.sin(TAU * t / 5.0 + k * 1.9))
        pts.append((x, y, z))
    return pts
R = 0.42  # mug radius
H = 0.95  # mug height
W = 0.055  # wall


def on_mug(angle, z, out=0.0):
    """A point on the mug's outer wall; angle 0 = the face (-Y), positive = towards +X."""
    a = -math.pi / 2 + angle
    return Vector(((R + out) * math.cos(a), (R + out) * math.sin(a), z))


def build_mug(standing=False):
    """Returns a dict of the rig: root (bottom centre, the squash pivot), body parts, arms, eyes, steam."""
    rig = {}
    root = empty("mug_root")
    rig["root"] = root
    body_mat = mug_body_mat(H)
    c = 0.13
    prof = [(0, 0)] + arc(R - c, c, c, -math.pi / 2, 0, 10)[0:] + [(R, H * 0.5)] + arc(R - W / 2, H - W / 2, W / 2, 0, math.pi, 10) + [
        (R - W, H - 0.2),
        (0, H - 0.2),
    ]
    body = lathe("mug_body", prof, body_mat)
    subsurf(body, 2)
    parent(body, root)
    rig["body"] = body
    coffee = cylinder("coffee", R - W + 0.002, 0.02, glossy("coffee", "#4A2E22", 0.22), loc=(0, 0, H - 0.075), verts=72)
    smooth(coffee)
    parent(coffee, root)
    # crema ring: a thin torus just inside the rim
    bpy.ops.mesh.primitive_torus_add(major_radius=R - W - 0.02, minor_radius=0.018, location=(0, 0, H - 0.066),
                                     major_segments=72, minor_segments=12)
    crema = bpy.context.active_object
    crema.name = "crema"
    adopt(crema)
    crema.scale = (1, 1, 0.35)
    crema.data.materials.append(clay("crema", "#9A6440", rough=0.5, sss=0.0))
    smooth(crema)
    parent(crema, root)

    # handle: a C on the character's right side (+X), like the logo's
    hz, hr = 0.5, 0.17
    pts = []
    for i in range(9):
        a = math.pi / 2 - math.pi * i / 8
        pts.append((-(R - 0.03 + (hr + 0.02) * math.cos(a) * 0.95), 0.0, hz + hr * math.sin(a)))
    handle = tube("handle", pts, 0.055, clay("cream", CREAM, rough=0.55))
    parent(handle, root)

    # face
    eye_m = glossy("eye", "#2E211C", 0.16)
    rig["eyes"] = []
    for s in (-1, 1):
        p = on_mug(s * 0.3, 0.66, -0.012)
        eye = ellipsoid(f"eye_{'L' if s < 0 else 'R'}", EYE, eye_m, loc=p,
                        rot=(0, 0, -math.pi / 2 + s * 0.3 + math.pi / 2))
        parent(eye, root)
        rig["eyes"].append(eye)
        for j, (lx, lz, r) in enumerate(((-0.34 * s, 0.42, 0.018), (0.3 * s, -0.4, 0.009))):
            ly = -math.sqrt(max(0.0, 1 - lx * lx - lz * lz)) - 0.02
            spark = ellipsoid(f"catch_{s}_{j}", (r / EYE[0], r / EYE[1] * 0.35, r / EYE[2]), CATCH_M(), loc=(lx, ly, lz))
            parent(spark, eye)
        ch = ellipsoid(f"cheek_{s}", (0.058, 0.012, 0.036), felt("blush", BLUSH, sheen=0.3, bump=0.04), loc=on_mug(s * 0.52, 0.58, -0.004),
                       rot=(0, 0, s * 0.52))
        parent(ch, root)
    mouth_pts = []
    for i in range(7):
        u = -1 + 2 * i / 6
        mouth_pts.append(tuple(on_mug(u * 0.1, 0.585 - 0.028 * (1 - u * u), 0.004)))
    mouth = tube("mouth", mouth_pts, 0.011, eye_m)
    parent(mouth, root)

    # arms: shoulder pivots, a soft capsule each, hands at the tips
    arm_m = clay("cream", CREAM, rough=0.55)
    rig["arms"] = []
    for s in (-1, 1):
        sh = empty(f"shoulder_{s}", loc=tuple(on_mug(s * 0.95, 0.44, -0.04)), parent=root)
        arm = ellipsoid(f"arm_{s}", (0.056, 0.056, 0.2), arm_m, loc=(0, 0, -0.17))
        parent(arm, sh)
        rig["arms"].append(sh)
    # legs: little stubs, forward when sitting, down when standing
    leg_m = clay("cream", CREAM)
    rig["legs"] = []
    for s in (-1, 1):
        hip = empty(f"hip_{s}", loc=(s * 0.17, -0.22, 0.09), parent=root)
        leg = ellipsoid(f"leg_{s}", (0.07, 0.07, 0.13), leg_m, loc=(0, 0, -0.08))
        parent(leg, hip)
        hip.rotation_euler = (0, 0, 0) if standing else (math.radians(-80), 0, 0)
        rig["legs"].append(hip)

    # steam: three amber strands rising from the coffee
    steam_m = steam_mat()
    rig["steam"] = []
    # a brush-stroke taper mapped onto whatever part of the strand is showing, so both ends are
    # always soft points
    tcu = bpy.data.curves.new("steam_taper", "CURVE")
    tsp = tcu.splines.new("NURBS")
    tpts = [(0, 0.05), (0.12, 0.75), (0.35, 1.0), (0.7, 0.8), (1.0, 0.05)]
    tsp.points.add(len(tpts) - 1)
    for i, (x, y) in enumerate(tpts):
        tsp.points[i].co = (x, y, 0, 1)
    tsp.use_endpoint_u = True
    tsp.order_u = 3
    taper = bpy.data.objects.new("steam_taper", tcu)
    link(taper)
    taper.hide_render = True
    taper.hide_viewport = True
    for k in range(len(STEAM_X)):
        st = tube(f"steam_{k}", steam_points(k, 0.0), STEAM_R, steam_m)
        st.data.taper_object = taper
        st.data.use_map_taper = True
        parent(st, root)
        rig["steam"].append(st)
    return rig



def build_laptop(loc, rot_z=0.0, scale=1.0):
    root = empty("laptop", loc=loc)
    root.rotation_euler = (0, 0, rot_z)
    root.scale = (scale,) * 3
    shell = clay("laptop_shell", "#D9C3A5", rough=0.5, sss=0.05)
    base = rounded_box("laptop_base", (0.5, 0.32, 0.03), 0.012, shell, loc=(0, 0, 0.015))
    parent(base, root)
    deck = rounded_box("laptop_deck", (0.42, 0.15, 0.006), 0.003, clay("keys_bed", "#BFA486", rough=0.6), loc=(0, 0.045, 0.031))
    parent(deck, root)
    key_m = clay("keys", "#F6E9D6", rough=0.6, sss=0.05)
    for row in range(3):
        for col in range(9):
            k = rounded_box(f"key_{row}_{col}", (0.036, 0.036, 0.012), 0.005, key_m,
                            loc=(-0.17 + col * 0.0425, 0.0 + row * 0.045, 0.036), segments=2)
            parent(k, root)
    pad = rounded_box("trackpad", (0.12, 0.07, 0.004), 0.004, clay("keys_bed", "#BFA486"), loc=(0, -0.105, 0.031))
    parent(pad, root)
    hinge = empty("laptop_hinge", loc=(0, 0.155, 0.03), parent=root)
    hinge.rotation_euler = (math.radians(-12), 0, 0)
    lid = rounded_box("laptop_lid", (0.5, 0.018, 0.32), 0.009, shell, loc=(0, 0.0, 0.16))
    parent(lid, hinge)
    screen = rounded_box("laptop_screen", (0.44, 0.004, 0.26), 0.006, glow("screen", "#FFE2B8", SCREEN_GLOW, base="#2A211C"), loc=(0, -0.01, 0.165))
    parent(screen, hinge)
    # a little mug on the lid's back (Crew's own mark): a cream dot
    logo = cylinder("lid_mark", 0.03, 0.006, clay("cream", CREAM), loc=(0, 0.011, 0.17), rot=(math.pi / 2, 0, 0), verts=32)
    smooth(logo)
    parent(logo, hinge)
    return root


def build_table(loc, w=1.25, d=0.56, h=0.42):
    root = empty("table", loc=loc)
    wm = wood("wood", WOOD, WOOD_DARK)
    top = rounded_box("table_top", (w, d, 0.06), 0.022, wm, loc=(0, 0, h - 0.03))
    parent(top, root)
    for sx in (-1, 1):
        for sy in (-1, 1):
            leg = cylinder(f"table_leg_{sx}_{sy}", 0.032, h - 0.06, wm, loc=(sx * (w / 2 - 0.09), sy * (d / 2 - 0.08), (h - 0.06) / 2),
                           r2=0.024, verts=24)
            smooth(leg)
            parent(leg, root)
    return root


def build_mushroom_lamp(loc, scale=1.0):
    """A short table lamp with a felt dome: the light inside spills onto the table and glows through the shade."""
    root = empty("lamp", loc=loc)
    root.scale = (scale,) * 3
    body = clay("lamp_body", "#3E302A", rough=0.45, sss=0.0, sheen=0.05)
    base = lathe("lamp_base", [(0, 0)] + arc(0.07, 0.012, 0.012, -math.pi / 2, math.pi / 2, 6) + [(0, 0.024)], body, segs=48)
    subsurf(base, 1)
    parent(base, root)
    stem = cylinder("lamp_stem", 0.014, 0.17, body, loc=(0, 0, 0.1), verts=20)
    smooth(stem)
    parent(stem, root)
    m, nt, p = principled("shade_glow")
    p.inputs["Base Color"].default_value = lin(AMBER)
    p.inputs["Roughness"].default_value = 0.85
    p.inputs["Sheen Weight"].default_value = 0.5
    p.inputs["Subsurface Weight"].default_value = 0.6
    p.inputs["Subsurface Radius"].default_value = (1.0, 0.6, 0.3)
    p.inputs["Subsurface Scale"].default_value = 0.06
    p.inputs["Emission Color"].default_value = lin("#FFB869")
    p.inputs["Emission Strength"].default_value = 1.1 if NIGHT else 0.35
    fuzz_bump(nt, p, strength=0.06)
    rs, hs = 0.15, 0.11
    prof = [(0, 0.17 + hs)] + [(rs * math.sin(a), 0.17 + hs * math.cos(a)) for a in [math.pi / 2 * i / 12 for i in range(1, 13)]]
    prof += [(rs + 0.008, 0.165), (rs - 0.01, 0.168), (0, 0.17 + hs - 0.03)]
    shade = lathe("lamp_shade", prof, m, segs=64)
    subsurf(shade, 2)
    parent(shade, root)
    bulb = ellipsoid("lamp_bulb", (0.04,) * 3, glow("bulb", "#FFD9A0", 10.0), loc=(0, 0, 0.19))
    parent(bulb, root)
    ld = bpy.data.lights.new("lamp_light", "POINT")
    ld.energy = 16.0 if NIGHT else 5.0
    ld.color = (1.0, 0.76, 0.48)
    ld.shadow_soft_size = 0.04
    lo = bpy.data.objects.new("lamp_light", ld)
    link(lo)
    lo.location = (0, 0, 0.16)
    parent(lo, root)
    return root


def build_lamp(loc, rot_z=0.0):
    root = empty("lamp", loc=loc)
    root.rotation_euler = (0, 0, rot_z)
    metal = clay("lamp_body", "#3E302A", rough=0.45, sss=0.0, sheen=0.05)
    base = cylinder("lamp_base", 0.075, 0.025, metal, loc=(0, 0, 0.0125), verts=48)
    bevel(base, 0.008, 3)
    smooth(base)
    parent(base, root)
    arm1 = cylinder("lamp_arm1", 0.012, 0.36, metal, loc=(0, 0, 0.19), rot=(math.radians(-12), 0, 0), verts=16)
    smooth(arm1)
    parent(arm1, root)
    j = ellipsoid("lamp_joint", (0.022,) * 3, metal, loc=(0, 0.037, 0.365))
    parent(j, root)
    arm2 = cylinder("lamp_arm2", 0.011, 0.26, metal, loc=(0, -0.07, 0.42), rot=(math.radians(-65), 0, 0), verts=16)
    smooth(arm2)
    parent(arm2, root)
    head = empty("lamp_head", loc=(0, -0.185, 0.47), parent=root)
    head.rotation_euler = (math.radians(-35), 0, 0)
    shade = cylinder("lamp_shade", 0.105, 0.13, felt("shade", CORAL, sheen=0.35, sss=0.1, bump=0.05), loc=(0, 0, -0.03), verts=48, r2=0.045)
    sol = shade.modifiers.new("solid", "SOLIDIFY")
    sol.thickness = 0.008
    # open the bottom: delete the wide cap
    me = shade.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bot = [f for f in bm.faces if f.calc_center_median().z < -0.06 and len(f.verts) > 4]
    bmesh.ops.delete(bm, geom=bot, context="FACES")
    bm.to_mesh(me)
    bm.free()
    bevel(shade, 0.004, 2)
    smooth(shade)
    parent(shade, head)
    bulb = ellipsoid("lamp_bulb", (0.035,) * 3, glow("bulb", "#FFD9A0", 12.0), loc=(0, 0, -0.07))
    parent(bulb, head)
    ld = bpy.data.lights.new("lamp_light", "SPOT")
    ld.energy = 30.0
    ld.color = (1.0, 0.78, 0.52)
    ld.spot_size = math.radians(95)
    ld.spot_blend = 0.8
    ld.shadow_soft_size = 0.05
    lo = bpy.data.objects.new("lamp_light", ld)
    link(lo)
    lo.location = (0, 0, -0.06)
    parent(lo, head)
    return root


def build_bubble(loc):
    root = empty("bubble", loc=loc)
    pad = empty("bubble_pad", parent=root)
    m = felt("bubble", "#FFF8EE", sheen=0.5, sss=0.15, bump=0.06)
    body = rounded_box("bubble_body", (0.42, 0.11, 0.27), 0.05, m, loc=(0, 0, 0))
    subsurf(body, 2)
    parent(body, pad)
    tail = cylinder("bubble_tail", 0.06, 0.1, m, loc=(-0.11, 0, -0.16), rot=(math.pi, 0, math.radians(-18)), r2=0.008, verts=24)
    sx = tail.modifiers.new("bevel", "BEVEL")
    sx.width = 0.01
    sx.segments = 3
    tail.scale = (1, 0.5, 1)
    smooth(tail)
    parent(tail, pad)
    dot_m = clay("dots", ESPRESSO, rough=0.5, sss=0.0)
    dots = []
    for i in range(3):
        d = ellipsoid(f"dot_{i}", (0.026,) * 3, dot_m, loc=(-0.085 + i * 0.085, -0.06, 0.0))
        parent(d, pad)
        dots.append(d)
    pts = [(-0.085, -0.062, 0.0), (-0.03, -0.062, -0.055), (0.095, -0.062, 0.075)]
    ck = []
    for i in range(12):
        u = i / 11 * 2
        a, b = (pts[0], pts[1]) if u <= 1 else (pts[1], pts[2])
        f = u if u <= 1 else u - 1
        ck.append(tuple(a[j] + (b[j] - a[j]) * f for j in range(3)))
    check = tube("check", ck, 0.024, felt("check", CORAL, sheen=0.3, bump=0.03))
    check.data.splines[0].order_u = 2
    parent(check, pad)
    return {"root": root, "pad": pad, "dots": dots, "check": check}


def build_bean(loc):
    root = empty("bean", loc=loc)
    m = clay("bean", "#8E5B38", rough=0.5, sss=0.08)
    b = ellipsoid("bean_body", (0.075, 0.055, 0.1), m)
    parent(b, root)
    pts = []
    for i in range(9):
        u = -1 + 2 * i / 8
        pts.append((0.012 * math.sin(u * 3), -0.053 * math.cos(u * 1.2) + 0.002, u * 0.085))
    g = tube("bean_groove", pts, 0.008, clay("bean_groove", "#4A2C1C", rough=0.6, sss=0.0))
    parent(g, root)
    return root


def build_rug(loc, radius=1.2):
    """A round felt rug under the table and the cushion: it grounds the little scene like a diorama. A toast field with a
    terracotta band near the edge, by object-space radius."""
    m, nt, p = principled("rug")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    ln = nt.nodes.new("ShaderNodeVectorMath")
    ln.operation = "LENGTH"
    div = nt.nodes.new("ShaderNodeMath")
    div.operation = "DIVIDE"
    div.inputs[1].default_value = radius
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = "EASE"
    cr.elements[0].position = 0.0
    cr.elements[0].color = lin(RUG)
    for pos, col in ((0.78, RUG), (0.80, RUG_BAND), (0.86, RUG_BAND), (0.88, RUG)):
        e = cr.elements.new(pos)
        e.color = lin(col)
    cr.elements[-1].position = 1.0
    cr.elements[-1].color = lin(RUG)
    nt.links.new(tc.outputs["Object"], ln.inputs[0])
    nt.links.new(ln.outputs["Value"], div.inputs[0])
    nt.links.new(div.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = 0.92
    p.inputs["Sheen Weight"].default_value = 0.6
    p.inputs["Sheen Roughness"].default_value = 0.5
    p.inputs["Subsurface Weight"].default_value = 0.08
    p.inputs["Specular IOR Level"].default_value = 0.2
    fuzz_bump(nt, p, scale=300.0, strength=0.12)
    t = 0.035
    prof = [(0, 0)] + arc(radius - t / 2, t / 2, t / 2, -math.pi / 2, math.pi / 2, 8) + [(0, t)]
    rug = lathe("rug", prof, m, segs=128)
    subsurf(rug, 1)
    rug.location = loc
    return rug


def build_cookies(loc):
    """A small saucer with two chocolate-chip cookies, one leaning on the other."""
    root = empty("cookies", loc=loc)
    plate = lathe("saucer", [(0, 0.0), (0.1, 0.0)] + arc(0.13, 0.016, 0.012, -math.pi / 2, math.pi / 2, 6) + [(0.1, 0.016), (0, 0.01)],
                  clay("saucer", "#FFF6EA", rough=0.35, sss=0.05), segs=64)
    subsurf(plate, 1)
    parent(plate, root)
    dough = clay("cookie", "#D69A5C", rough=0.75, sss=0.12)
    chip = clay("chip", "#4A2C1E", rough=0.45, sss=0.0)
    for k, (pos, rot) in enumerate((((-0.015, 0.0, 0.03), (0.0, 0.0, 0.0)), ((0.03, 0.035, 0.06), (math.radians(28), math.radians(-14), 0.4)))):
        c = empty(f"cookie_{k}", loc=pos, parent=root)
        c.rotation_euler = rot
        body = cylinder(f"cookie_body_{k}", 0.075, 0.02, dough, verts=40)
        bevel(body, 0.008, 3)
        smooth(body)
        parent(body, c)
        for j in range(6):
            a = j * 2.1 + k
            rr = 0.02 + 0.04 * ((j * 7 + k * 3) % 5) / 4
            ch = ellipsoid(f"chip_{k}_{j}", (0.011, 0.011, 0.007), chip, loc=(rr * math.cos(a), rr * math.sin(a), 0.01))
            parent(ch, c)
    return root


def build_sparkles(n=3):
    """Little four-point stars that pop round the bubble when the check lands."""
    m = glow("sparkle", "#FFB347", 0.9, base=AMBER)
    out = []
    for k in range(n):
        bm = bmesh.new()
        pts = []
        for i in range(8):
            a = TAU * i / 8 + math.pi / 2
            r = 1.0 if i % 2 == 0 else 0.3
            pts.append(bm.verts.new((r * math.cos(a), 0.0, r * math.sin(a))))
        face = bm.faces.new(pts)
        ext = bmesh.ops.extrude_face_region(bm, geom=[face])
        moved = [v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, verts=moved, vec=(0, 0.25, 0))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        ob = mesh_obj(f"sparkle_{k}", bm, m)
        bev = ob.modifiers.new("bevel", "BEVEL")
        bev.width = 0.06
        bev.segments = 3
        out.append(ob)
    return out


def build_terminal(loc):
    root = empty("terminal", loc=loc)
    tile = rounded_box("term_tile", (0.3, 0.06, 0.24), 0.04, felt("term", INKTILE, sheen=0.35, bump=0.06))
    subsurf(tile, 2)
    parent(tile, root)
    om = felt("prompt", AMBER, sheen=0.3, bump=0.02)
    chev = tube("term_chev", [(-0.085, -0.035, 0.045), (-0.035, -0.035, 0.0), (-0.085, -0.035, -0.045)], 0.017, om)
    chev.data.splines[0].order_u = 2
    parent(chev, root)
    us = rounded_box("term_cursor", (0.08, 0.02, 0.026), 0.009, om, loc=(0.045, -0.03, -0.04))
    parent(us, root)
    return root


def build_progress(loc):
    root = empty("progress", loc=loc)
    tile = rounded_box("prog_tile", (0.36, 0.06, 0.2), 0.04, felt("bubble", "#FFF8EE"))
    subsurf(tile, 2)
    parent(tile, root)
    track = rounded_box("prog_track", (0.26, 0.02, 0.05), 0.022, felt("track", TOAST, bump=0.02), loc=(0, -0.03, -0.02))
    parent(track, root)
    fill = rounded_box("prog_fill", (0.17, 0.024, 0.052), 0.022, felt("check", CORAL), loc=(-0.045, -0.032, -0.02))
    parent(fill, root)
    for i in range(2):
        ln = rounded_box(f"prog_line{i}", (0.12 - i * 0.04, 0.016, 0.022), 0.009, felt("track", TOAST), loc=(-0.07 + i * -0.02, -0.03, 0.05))
        parent(ln, root)
    return root


def build_monitor(loc, rot_z=0.0):
    root = empty("monitor", loc=loc)
    root.rotation_euler = (0, 0, rot_z)
    shell = clay("laptop_shell", "#D9C3A5")
    frame = rounded_box("mon_frame", (0.56, 0.08, 0.4), 0.05, shell, loc=(0, 0, 0.36))
    parent(frame, root)
    scr = rounded_box("mon_screen", (0.48, 0.01, 0.31), 0.02, glow("screen", "#FFE2B8", SCREEN_GLOW, base="#2A211C"), loc=(0, 0.04, 0.37))
    parent(scr, root)
    neck = cylinder("mon_neck", 0.03, 0.14, shell, loc=(0, 0, 0.1), verts=24)
    smooth(neck)
    parent(neck, root)
    foot = rounded_box("mon_foot", (0.24, 0.16, 0.025), 0.012, shell, loc=(0, 0, 0.012))
    parent(foot, root)
    return root



def reset():
    global COLL
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    COLL = bpy.data.collections.new("hero")
    bpy.context.scene.collection.children.link(COLL)


def setup_render(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for t in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = t
            prefs.get_devices()
            ok = False
            for d in prefs.devices:
                d.use = d.type == t
                ok = ok or d.use
            if ok:
                scene.cycles.device = "GPU"
                break
        except Exception:
            pass
    c = scene.cycles
    c.samples = SAMPLES
    c.use_adaptive_sampling = True
    c.adaptive_threshold = 0.01
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    try:
        c.denoising_use_gpu = True
    except Exception:
        pass
    c.max_bounces = 8
    c.diffuse_bounces = 4
    c.glossy_bounces = 3
    c.transmission_bounces = 2
    c.caustics_reflective = False
    c.caustics_refractive = False
    c.blur_glossy = 1.0
    c.seed = 7
    scene.render.film_transparent = True
    scene.render.use_persistent_data = True
    scene.render.resolution_x, scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = NFRAMES
    scene.render.use_motion_blur = True
    scene.render.motion_blur_shutter = 0.45
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "16"
    scene.render.image_settings.compression = 15
    scene.render.dither_intensity = 0.0


def setup_world(scene):
    w = bpy.data.worlds.new("hero_world")
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = lin("#3A2A20" if NIGHT else "#F4E6D4")
    bg.inputs["Strength"].default_value = 0.12 if NIGHT else 0.3


def area(name, loc, target, size, energy, color, shape="DISK", size_y=None):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = shape
    ld.size = size
    if size_y:
        ld.size_y = size_y
    ld.energy = energy
    ld.color = color
    ob = bpy.data.objects.new(name, ld)
    link(ob)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    return ob


def build_scene():
    reset()
    scene = bpy.context.scene
    setup_render(scene)
    setup_world(scene)
    S = {}
    # ground: shadow catcher only (the page's own background shows through)
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0))
    g = bpy.context.active_object
    g.name = "ground"
    adopt(g)
    g.is_shadow_catcher = True
    g.data.materials.append(clay("ground", "#F2E3CF", rough=0.9, sss=0.0))

    standing = VARIANT == "B"
    rig = build_mug(standing=standing)
    S["rig"] = rig
    root = rig["root"]

    if VARIANT == "A":
        cush = lathe("cushion", [(0, 0)] + arc(0.5, 0.07, 0.07, -math.pi / 2, math.pi / 2, 12) + [(0, 0.14)], felt("cushion", CUSHION, sheen=0.6))
        subsurf(cush, 2)
        cush.location = (0, 0.05, 0)
        root.location = (0, 0.05, 0.13)
        table = build_table((0, -0.68, 0.035), w=1.2, d=0.52, h=0.4)
        S["laptop"] = build_laptop((0.0, -0.6, 0.435), rot_z=math.radians(180), scale=0.82)
        S["lamp"] = build_mushroom_lamp((0.43, -0.6, 0.435), scale=1.1)
        S["cookies"] = build_cookies((-0.4, -0.72, 0.435))
        S["rug"] = build_rug((0, -0.3, 0.0), radius=1.02)
        cush.location = (0, 0.05, 0.035)
        root.location = (0, 0.05, 0.165)
        area("screen_glow", (0, -0.7, 0.595), (0, 0.4, 0.7), 0.3, 3.2 if NIGHT else 1.0, (1.0, 0.86, 0.66))
        S["bubble"] = build_bubble((-0.78, -0.15, 1.55))
        S["bean"] = build_bean((0.92, -0.35, 1.25))
        S["term"] = build_terminal((-1.02, -0.55, 0.85))
        cam_loc, cam_tgt, lens = (-1.3, -5.0, 2.45), (-0.04, -0.34, 0.72), 51
        focus = (0, -0.4, 0.8)
    elif VARIANT == "B":
        table = build_table((0, -0.05, 0), w=1.7, d=0.9, h=0.5)
        root.location = (-0.2, 0.05, 0.5 + 0.17)
        S["monitor"] = build_monitor((0.38, 0.1, 0.5), rot_z=math.radians(-35))
        kb = rounded_box("keyboard", (0.42, 0.14, 0.03), 0.01, clay("laptop_shell", "#D9C3A5"), loc=(0.2, -0.22, 0.515))
        S["bubble"] = build_bubble((-0.95, -0.1, 1.9))
        S["bean"] = build_bean((0.95, -0.3, 1.6))
        S["prog"] = build_progress((1.0, -0.4, 1.05))
        cam_loc, cam_tgt, lens = (-1.1, -5.2, 2.9), (0.0, -0.1, 0.95), 50
        focus = (-0.2, -0.3, 1.2)
    else:
        cush = lathe("cushion", [(0, 0)] + arc(0.5, 0.07, 0.07, -math.pi / 2, math.pi / 2, 12) + [(0, 0.14)], felt("cushion", CUSHION, sheen=0.6))
        subsurf(cush, 2)
        root.location = (0, 0.05, 0.13)
        S["laptop"] = build_laptop((0.0, -0.6, 0.0), rot_z=math.radians(180), scale=1.15)
        S["bubble"] = build_bubble((-0.75, -0.2, 1.45))
        S["bean"] = build_bean((0.8, -0.4, 1.15))
        S["prog"] = build_progress((0.95, -0.5, 0.55))
        cam_loc, cam_tgt, lens = (-1.2, -4.8, 2.3), (0.0, -0.25, 0.6), 52
        focus = (0, -0.4, 0.7)

    if NIGHT:
        key = area("key", (2.1, -2.6, 4.3), (0, -0.2, 0.6), 3.6, 15.0, (0.82, 0.86, 1.0))
        rim = area("rim", (-2.4, 2.6, 2.6), (0, 0, 0.8), 2.2, 130.0, (1.0, 0.72, 0.46))
        fill = area("fill", (-3.2, -3.2, 1.4), (0, -0.2, 0.6), 4.0, 7.0, (0.8, 0.85, 1.0))
        top = area("top", (0, 0.4, 4.2), (0, 0, 0), 2.5, 7.0, (1.0, 0.9, 0.8))
    else:
        key = area("key", (2.1, -2.6, 4.3), (0, -0.2, 0.6), 3.6, 150.0, (1.0, 0.9, 0.78))
        rim = area("rim", (-2.4, 2.6, 2.6), (0, 0, 0.8), 2.2, 200.0, (1.0, 0.83, 0.64))
        fill = area("fill", (-3.2, -3.2, 1.4), (0, -0.2, 0.6), 4.0, 45.0, (0.92, 0.94, 1.0))
        top = area("top", (0, 0.4, 4.2), (0, 0, 0), 2.5, 40.0, (1.0, 0.95, 0.88))
    for ob in (rim, fill):  # only the key and the top light cast shadows on the floor (short, soft, under things)
        ob.data.use_shadow = False

    cam_d = bpy.data.cameras.new("cam")
    cam_d.lens = lens
    cam_d.sensor_width = 36
    cam = bpy.data.objects.new("cam", cam_d)
    link(cam)
    cam.location = cam_loc
    cam.rotation_euler = (Vector(cam_tgt) - Vector(cam_loc)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    f = empty("focus", loc=focus)
    cam_d.dof.use_dof = True
    cam_d.dof.focus_object = f
    cam_d.dof.aperture_fstop = 4.0
    cam_d.dof.aperture_blades = 7
    S["cam"] = cam
    # sparkles round the bubble, facing the camera
    b = S["bubble"]["root"]
    S["sparkles"] = []
    for k, (off, size) in enumerate(SPARKLES):
        sp = build_sparkles(1)[0]
        sp.name = f"sparkle_{k}"
        sp.parent = b
        d = Vector(cam_loc) - (b.location + Vector(off))
        sp.location = off
        sp.rotation_euler = d.to_track_quat("-Y", "Z").to_euler()
        sp.scale = (0.0, 0.0, 0.0)
        S["sparkles"].append((sp, size))
    return S



def smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def ease_io(t):
    t = min(1.0, max(0.0, t))
    return t * t * t * (t * (6 * t - 15) + 10)


def back_out(t, s=1.9):
    t = min(1.0, max(0.0, t)) - 1
    return 1 + t * t * ((s + 1) * t + s)


def damped(t, freq=2.6, decay=5.5):
    """0 at t=0, a decaying wobble after (for follow-through)."""
    if t <= 0:
        return 0.0
    return math.exp(-decay * t) * math.sin(TAU * freq * t)


def window(t, a, b, ramp=0.35):
    """1 inside [a, b] on the loop circle, with soft ramps; handles windows that wrap past LOOP."""
    def one(x):
        return smoothstep(a - ramp, a, x) * (1 - smoothstep(b, b + ramp, x))
    return max(one(t), one(t + LOOP), one(t - LOOP))


# where the sparkles pop (offsets from the bubble), their size and their delay after the check
SPARKLES = [((0.3, -0.06, 0.24), 0.05), ((-0.3, -0.06, 0.2), 0.036), ((0.33, -0.06, -0.16), 0.03)]
T_POP = 0.5  # bubble appears with the thinking dots
T_DONE = 4.2  # dots -> check, the happy hop
T_AWAY = 7.7  # bubble leaves
T0 = float(opt("--t0", 5.6))  # the loop starts here: the check is up, the mug at rest (frame 1 = the poster)
T_TYPE_OFF = 3.9
T_TYPE_ON = 8.5


def pose_at(t):
    """Everything that moves, as plain numbers for the loop moment t (seconds, 0 <= t < LOOP)."""
    P = {}
    typing = window(t, T_TYPE_ON - LOOP, T_TYPE_OFF, 0.4)
    f = 3.5
    for k, ph in ((0, 0.0), (1, math.pi)):
        s = math.sin(TAU * f * t + ph)
        tap = max(0.0, s) ** 2
        P[f"arm{k}"] = (-1.18 - typing * 0.14 * tap + (1 - typing) * 0.05, 0.0, (0.42 if k == 0 else -0.42))
    # the happy hop after the check
    th = t - (T_DONE + 0.12)
    hop = 0.0
    sq = 0.0
    if 0 <= th < 0.9:
        # anticipation squash, jump (stretch), land squash, settle
        if th < 0.12:
            sq = -0.09 * math.sin(math.pi * th / 0.12)
        elif th < 0.46:
            u = (th - 0.12) / 0.34
            hop = 0.085 * math.sin(math.pi * u)
            sq = 0.07 * math.sin(math.pi * u)
        else:
            u = th - 0.46
            sq = -0.075 * math.exp(-7 * u) * math.cos(TAU * 2.4 * u)
    cheer = smoothstep(T_DONE + 0.1, T_DONE + 0.35, t) * (1 - smoothstep(T_DONE + 1.0, T_DONE + 1.5, t))
    for k in (0, 1):
        x, y, z = P[f"arm{k}"]
        P[f"arm{k}"] = (x - cheer * 0.75, y, z + (-cheer * 0.55 if k == 0 else cheer * 0.55))
    breathe = 0.012 * math.sin(TAU * t / 2.5)
    type_bob = 0.006 * typing * math.sin(TAU * 2 * f * t) ** 2
    sz = 1 + breathe + sq - type_bob
    sxy = 1 / math.sqrt(sz)
    P["root_scale"] = (sxy, sxy, sz)
    P["root_z"] = hop
    P["root_rot"] = (math.radians(1.2) * math.sin(TAU * t / 5.0) - 0.02 * typing, 0.0,
                     math.radians(2.2) * math.sin(TAU * t / 10.0 + 0.6) + math.radians(1.5) * cheer)
    # blinks (and happy squint after the check)
    eye = 1.0
    for tb in (2.3, 6.9, 9.4):
        d = abs(t - tb)
        if d < 0.09:
            eye = min(eye, 0.12 + 0.88 * (d / 0.09) ** 2)
    squint = smoothstep(T_DONE + 0.15, T_DONE + 0.3, t) * (1 - smoothstep(T_DONE + 1.1, T_DONE + 1.35, t))
    eye = min(eye, 1 - 0.75 * squint)
    P["eye"] = eye
    # bubble: pop in, dots pulse, check draws, float, leave
    a = back_out((t - T_POP) / 0.5, 2.2) if t >= T_POP else 0.0
    leave = ease_io((t - T_AWAY) / 0.42) if t >= T_AWAY else 0.0
    pre = 0.06 * math.sin(math.pi * min(1, max(0, (t - (T_AWAY - 0.2)) / 0.3))) if T_AWAY - 0.2 <= t < T_AWAY + 0.1 else 0.0
    sc = max(0.0, a * (1 - leave) + pre * (1 - leave))
    done = t - T_DONE
    pop_sq = damped(done, 2.8, 6.0) * 0.12 if done > 0 else 0.0
    P["bubble_scale"] = (sc * (1 + pop_sq), sc, sc * (1 - pop_sq))
    P["bubble_bob"] = 0.025 * math.sin(TAU * t / 5.0 + 1.0)
    P["bubble_rot"] = math.radians(3.0) * math.sin(TAU * t / 10.0)
    for i in range(3):
        pulse = max(0.0, math.sin(TAU * (t * 1.2 - i * 0.18))) ** 3
        gone = 1 - smoothstep(T_DONE - 0.05, T_DONE + 0.12, t)
        P[f"dot{i}"] = (1 + 0.38 * pulse) * gone
    P["cursor"] = ((t + 0.5) % 1.0) < 0.55  # the terminal's cursor blinks once a second (on in the poster frame)
    P["check"] = ease_io((t - (T_DONE + 0.05)) / 0.32) if t >= T_DONE else 0.0
    for k in range(len(SPARKLES)):
        ts = t - (T_DONE + 0.2 + 0.12 * k)
        grow = back_out(ts / 0.3, 2.4) if ts > 0 else 0.0
        fade = 1 - ease_io((ts - 0.5) / 0.4) if ts > 0.5 else 1.0
        tw = 1 + 0.12 * math.sin(TAU * 3 * max(ts, 0))
        P[f"sparkle{k}"] = (max(0.0, grow * fade * tw), 0.9 * max(ts, 0) * (1 if k % 2 == 0 else -1))
    # props: slow drift, whole cycles per loop
    P["bean"] = (0.04 * math.sin(TAU * t / 5.0 + 2.0), t / LOOP * TAU, math.radians(25) + 0.15 * math.sin(TAU * t / 10.0))
    P["side"] = (0.03 * math.sin(TAU * t / 5.0 + 3.6), math.radians(4) * math.sin(TAU * t / 10.0 + 1.3))
    # steam: three soft strands, always there, their waves rising and their tips reaching and
    # settling (no pops)
    for k in range(len(STEAM_X)):
        end = 0.86 + 0.14 * math.sin(TAU * t / 5.0 + k * 2.3)
        thick = 1 + 0.1 * math.sin(TAU * t / 2.5 + k * 1.4)
        P[f"steam{k}"] = (0.0, end, math.radians(6) * math.sin(TAU * (t / 10.0 + k * 0.3)), thick, 0.0, steam_points(k, t))
    return P


def apply_pose(S, P, base):
    rig = S["rig"]
    root = rig["root"]
    root.scale = P["root_scale"]
    root.location = (base["root"][0], base["root"][1], base["root"][2] + P["root_z"])
    root.rotation_euler = P["root_rot"]
    for k, sh in enumerate(rig["arms"]):
        sh.rotation_euler = P[f"arm{k}"]
    for e in rig["eyes"]:
        e.scale = (EYE[0], EYE[1], EYE[2] * P["eye"])
    b = S["bubble"]
    b["pad"].scale = P["bubble_scale"]
    b["root"].location = (base["bubble"][0], base["bubble"][1], base["bubble"][2] + P["bubble_bob"])
    b["root"].rotation_euler = (0, 0, P["bubble_rot"])
    for i, d in enumerate(b["dots"]):
        v = 0.026 * P[f"dot{i}"]
        d.scale = (v, v, v)
        d.hide_render = v < 1e-4
    ck = b["check"].data
    ck.bevel_factor_end = max(0.001, P["check"])
    b["check"].hide_render = P["check"] <= 0.0
    for k, (sp, size) in enumerate(S.get("sparkles", [])):
        v, spin = P[f"sparkle{k}"]
        sp.scale = (size * v,) * 3
        sp.delta_rotation_euler = (0, spin, 0)
        sp.hide_render = v < 1e-3
    bean = S["bean"]
    bean.location = (base["bean"][0], base["bean"][1], base["bean"][2] + P["bean"][0])
    bean.rotation_euler = (P["bean"][2], 0.3, P["bean"][1])
    cur = bpy.data.objects.get("term_cursor")
    if cur:
        cur.hide_render = not P["cursor"]
    for key in ("term", "prog"):
        if key in S:
            ob = S[key]
            ob.location = (base[key][0], base[key][1], base[key][2] + P["side"][0])
            ob.rotation_euler = (0, P["side"][1], math.radians(14))
    for k, st in enumerate(rig["steam"]):
        s0, s1, rz, thick, dz, pts = P[f"steam{k}"]
        for i, pt in enumerate(st.data.splines[0].points):
            pt.co = (*pts[i], 1.0)
        st.data.bevel_factor_start = min(s0, 0.999)
        st.data.bevel_factor_end = max(s1, 0.001)
        st.data.bevel_depth = STEAM_R * max(thick, 0.02)
        st.hide_render = s1 - s0 < 0.02 or thick < 0.03
        st.rotation_euler = (0, 0, rz)
        st.location = (0, 0, dz)


def key_all(S, frame):
    rig = S["rig"]
    obs = [rig["root"], *rig["arms"], *rig["eyes"], S["bubble"]["pad"], S["bubble"]["root"], *S["bubble"]["dots"], S["bubble"]["check"],
           S["bean"], *rig["steam"]]
    for key in ("term", "prog"):
        if key in S:
            obs.append(S[key])
    cur = bpy.data.objects.get("term_cursor")
    if cur:
        cur.keyframe_insert("hide_render", frame=frame)
    for sp, _ in S.get("sparkles", []):
        sp.keyframe_insert("scale", frame=frame)
        sp.keyframe_insert("delta_rotation_euler", frame=frame)
        sp.keyframe_insert("hide_render", frame=frame)
    for ob in obs:
        ob.keyframe_insert("location", frame=frame)
        ob.keyframe_insert("rotation_euler", frame=frame)
        ob.keyframe_insert("scale", frame=frame)
        ob.keyframe_insert("hide_render", frame=frame)
    for cu in [S["bubble"]["check"].data, *[s.data for s in rig["steam"]]]:
        cu.keyframe_insert("bevel_factor_start", frame=frame)
        cu.keyframe_insert("bevel_factor_end", frame=frame)
    for st in rig["steam"]:
        st.data.keyframe_insert("bevel_depth", frame=frame)
        for pt in st.data.splines[0].points:
            pt.keyframe_insert("co", frame=frame)


def bake_loop(S):
    base = {"root": tuple(S["rig"]["root"].location), "bubble": tuple(S["bubble"]["root"].location), "bean": tuple(S["bean"].location)}
    for key in ("term", "prog"):
        if key in S:
            base[key] = tuple(S[key].location)
    S["base"] = base
    # one key past the end too, so motion blur at the last frame sees the next loop's first frame
    for fr in range(0, NFRAMES + 2):
        t = (T0 + (fr - 1) / FPS) % LOOP
        apply_pose(S, pose_at(t), base)
        key_all(S, fr)
    for ob in bpy.data.objects:
        ad = ob.animation_data
        if ad and ad.action:
            for fc in ad.action.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"
    for cu in bpy.data.curves:
        ad = cu.animation_data
        if ad and ad.action:
            for fc in ad.action.fcurves:
                for kp in fc.keyframe_points:
                    kp.interpolation = "LINEAR"


def main():
    S = build_scene()
    bake_loop(S)
    scene = bpy.context.scene
    save = opt("--save")
    if save:
        # only the scene's data, without the window layout: that would carry this computer's home
        # folder into the repo.
        bpy.data.libraries.write(os.path.abspath(save), {scene}, path_remap="RELATIVE", fake_user=False, compress=True)
        print("saved", save)
    still = opt("--still")
    if still:
        t = float(opt("--t", 5.0))
        scene.frame_set(1 + int(round((t - T0) * FPS)) % NFRAMES)
        scene.render.filepath = os.path.abspath(still)
        bpy.ops.render.render(write_still=True)
        print("wrote", still)
    frames = opt("--frames")
    if frames:
        os.makedirs(frames, exist_ok=True)
        a, b = 1, NFRAMES
        rng = opt("--range")
        if rng:
            a, b = [int(v) for v in rng.split("-")]
        for fr in range(a, b + 1):
            out = os.path.join(frames, f"f_{fr:04d}.png")
            if os.path.exists(out):
                continue
            scene.frame_set(fr)
            scene.render.filepath = out
            bpy.ops.render.render(write_still=True)
        print("frames done", a, b)


main()
