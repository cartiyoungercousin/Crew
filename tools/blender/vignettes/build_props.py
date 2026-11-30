"""build_props.py: procedural vehicles and funny extras (Crew-Original): toy plane, runway light, hot-air balloon,
blimp, train, sailboat, circus tent, UFO, ferris wheel.

blender -b --factory-startup -P tools/blender/vignettes/build_props.py -- <workdir> [ids...]
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import vcommon as V  # noqa: E402
from vcommon import Builder, mat  # noqa: E402

args = V.args()
WORK = args[0] if args else os.path.join(V.ROOT, "work", "vignettes")
ONLY = args[1:]
TAU = 2 * math.pi
ORIGINAL = {"license": "Crew-Original", "packs": [], "derived": False, "original": True}


def adopt(child, parent):
    """Parent keeping the child's world transform."""
    bpy.context.view_layer.update()
    child.parent = parent
    child.matrix_parent_inverse = parent.matrix_world.inverted()
    return child


def node(name, builder, parent=None, at=None, rot=(0, 0, 0)):
    """A mesh node: builder geometry is authored in the node's own frame. `at` is its origin relative to the parent's
    origin (None: coincident with the parent); the world pose at build time is kept when parenting."""
    ob = builder.build(name)
    base = parent.matrix_world.translation.copy() if parent is not None else Vector((0, 0, 0))
    ob.location = base + Vector(at if at is not None else (0, 0, 0))
    ob.rotation_euler = V.Euler([math.radians(a) for a in rot], "XYZ")
    if parent is not None:
        adopt(ob, parent)
    return ob


def pivot(name, at, parent=None):
    e = V.empty(name, at=at, size=0.2)
    if parent is not None:
        adopt(e, parent)
    return e


def uv_quad(name, size, at, rot, mat_name, flip_u=False):
    """A flat double-sided quad (w x h) with UVs 0..1; local +X is its width, +Z its height; normal -Y."""
    w, h = size
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in ((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.new("UVMap")
    coords = [(0, 0), (1, 0), (1, 1), (0, 1)]
    if flip_u:
        coords = [(1 - u, v) for u, v in coords]
    for lp, c in zip(f.loops, coords):
        lp[uv].uv = c
    bm.to_mesh(me)
    bm.free()
    me.materials.append(bpy.data.materials[mat_name])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = at
    ob.rotation_euler = V.Euler([math.radians(a) for a in rot], "XYZ")
    return ob


def actor(aid, name, kind, fit, nodes, anchors, variants, notes, dims=None, ground=True):
    a = V.Actor(aid, name, kind, 1.0)
    a.fit = fit
    a.nodes = nodes
    a.anchors = anchors
    a.variants = variants
    a.source = dict(ORIGINAL)
    a.notes.extend(notes)
    a.ground = ground
    a.ao = False
    return a


def default_variant(name, extra=None):
    return [{"id": "default", "name": name, "materials": {}}] + (extra or [])



def toy_plane():
    mat("fuselage", "#F28B82")
    mat("wing", "#FFF9EE")
    mat("trim", "#F6B26B")
    mat("glass", "#BFD9EA")
    mat("tire", "#4A4547")
    mat("rim", "#DCD6CC")
    mat("strut", "#8E8579")
    mat("blade", "#D9A877")
    mat("hub", "#F5894A")
    mat("eye_w", "#FFFFFF")
    mat("eye", "#3A2E2A")
    mat("lit_wingtip_l", "#FF8A8A", emissive=True, emit="#FF3B3B", strength=2.0)
    mat("lit_wingtip_r", "#9AF5B8", emissive=True, emit="#3BFF7A", strength=2.0)
    mat("lit_beacon", "#FFFFFF", emissive=True, emit="#FFFFFF", strength=2.0)
    mat("lit_landing", "#FFF3C4", emissive=True, emit="#FFE9A8", strength=1.5)
    air = pivot("airframe", (0, 0, 0))
    b = Builder("fuselage")
    prof = [(-2.05, 0.0, 0.0), (-1.95, 0.32, 0.32), (-1.6, 0.6, 0.6), (-0.9, 0.78, 0.8), (0.2, 0.74, 0.76), (1.2, 0.5, 0.52), (2.0, 0.24, 0.26), (2.35, 0.0, 0.0)]
    b.loft([((0, y, 1.05), rx, rz) for y, rx, rz in prof], seg=10, mat="fuselage", caps=True)
    # high wings and tail
    for sx in (1, -1):
        b.plate([(0, -0.95), (sx * 2.7, -0.5), (sx * 2.7, 0.3), (0, 0.7)], 0.16, at=(0, 0, 1.0), mat="wing", plane="XY")
        b.plate([(0, 2.2), (sx * 1.15, 2.05), (sx * 1.1, 1.65), (0, 1.55)], 0.1, at=(0, 0, 1.35), mat="wing", plane="XY")
        b.sphere((0.1, 0.16, 0.08), at=(sx * 2.7, -0.1, 1.0), mat="lit_wingtip_l" if sx > 0 else "lit_wingtip_r", seg=6, rings=4)
        b.box((0.07, 0.07, 0.62), at=(sx * 0.62, -0.45, 0.58), mat="strut", rot=(0, sx * 14, 0))
        b.sphere((0.13, 0.1, 0.14), at=(sx * 0.5, -1.5, 1.34), mat="eye_w", seg=6, rings=4)
        b.sphere((0.07, 0.05, 0.08), at=(sx * 0.58, -1.57, 1.35), mat="eye", seg=5, rings=3)
    b.plate([(1.25, 1.3), (2.4, 1.3), (2.25, 2.35), (1.9, 2.4)], 0.12, mat="trim", plane="YZ")
    b.sphere(0.07, at=(0, 2.2, 2.42), mat="lit_beacon", seg=5, rings=3)
    b.sphere((0.42, 0.7, 0.34), at=(0, -0.2, 1.62), mat="glass", seg=8, rings=4)
    b.cyl(0.035, 0.85, at=(0, 1.95, 0.55), mat="strut", seg=4, axis="Z")
    node("fuselage", b, parent=air)
    pb = Builder("propeller")
    pb.box((0.17, 0.05, 1.55), mat="blade", smooth=False)
    pb.sphere(0.14, at=(0, -0.04, 0), mat="hub", seg=6, rings=4)
    prop = node("prop", pb, parent=air, at=(0, -2.17, 1.05))
    wheels = {}
    for nm, at, r, w in (("wheel_l", (0.8, -0.45, 0.34), 0.34, 0.2), ("wheel_r", (-0.8, -0.45, 0.34), 0.34, 0.2), ("wheel_tail", (0, 1.95, 0.13), 0.13, 0.08)):
        wb = Builder(nm)
        wb.cyl(r, w, axis="X", mat="tire", seg=8)
        wb.cyl(r * 0.5, w + 0.02, axis="X", mat="rim", seg=6)
        wheels[nm] = node(nm, wb, parent=air, at=at)
    V.bake_ao()

    def clipper(name, n, fn, loop=True):
        V.clip(name, n, fn, loop=loop)

    def common(f, t, clipname, prop_revs, wheel_revs, pitch=0.0, z=0.0, roll=0.0, bob=0.0):
        V.key_object(prop, clipname, f, rot=(0, -360 * prop_revs * t, 0))
        for w in wheels.values():
            V.key_object(w, clipname, f, rot=(-360 * wheel_revs * t, 0, 0))
        V.key_object(air, clipname, f, loc=(0, 0, z + bob), rot=(-pitch, roll, 0))

    clipper("prop", 6, lambda f, t: V.key_object(prop, "prop", f, rot=(0, -360 * t, 0)))
    clipper("taxi", 36, lambda f, t: common(f, t, "taxi", 3, 1, pitch=0.8 * math.sin(TAU * 2 * t), bob=0.015 * math.sin(TAU * 3 * t)))

    def takeoff(f, t):
        u = max(0.0, (t - 0.3) / 0.7)
        e = u * u * (3 - 2 * u)
        common(f, t, "takeoff", 5, 2.2, pitch=13 * e, z=0.9 * e * e, roll=1.5 * math.sin(TAU * t) * e, bob=0.01 * math.sin(TAU * 6 * t) * (1 - e))

    clipper("takeoff", 54, takeoff, loop=False)
    clipper("fly", 60, lambda f, t: common(f, t, "fly", 5, 0.4, pitch=1.5 * math.sin(TAU * t + 1), z=0.9, roll=7 * math.sin(TAU * t), bob=0.08 * math.sin(TAU * t + 0.6)))

    def landing(f, t):
        u = min(1.0, t / 0.72)
        e = 1 - (1 - u) ** 2
        z = 0.9 * (1 - e)
        pitch = 11 * (1 - e) + 2.5 * math.sin(TAU * t * 1.5) * max(0.0, t - 0.72) * (1 - t)
        common(f, t, "landing", 5, 0.4 + 1.8 * max(0.0, t - 0.72) / 0.28, pitch=pitch, z=z, roll=2 * math.sin(TAU * t) * (1 - e), bob=0.03 * math.sin(TAU * 5 * t) * max(0.0, t - 0.72))

    clipper("landing", 54, landing, loop=False)
    a = actor(
        "toy_plane", "Toy plane", "aircraft", ("max", 1.0),
        {"airframe": "airframe", "fuselage": "fuselage", "prop": "prop", "propeller": "prop", "wheels": ["wheel_l", "wheel_r", "wheel_tail"],
         "propellerPivot": "hub centre; spin about local Y (negative rotation.y = forward)", "wheelRadius": 0.34, "wheelCircumference": round(TAU * 0.34, 4)},
        {"origin": "ground under the main gear; nose is -z in Blender = +z in three.js. The airframe node carries the pitch / z of takeoff, fly and landing.",
         "wingLights": "lit_wingtip_l (red, +x) / lit_wingtip_r (green, -x); beacon on the fin: lit_beacon"},
        default_variant("Coral", [{"id": "sky", "name": "Sky", "materials": {"fuselage": "#74B9E8", "trim": "#F6B26B"}}, {"id": "butter", "name": "Butter", "materials": {"fuselage": "#E8C547", "trim": "#F28B82"}},
                                 {"id": "mint", "name": "Mint", "materials": {"fuselage": "#7CC9A2", "trim": "#FFF9EE"}}]),
        ["Clip `prop` spins the propeller node `prop` alone (6 frames per turn). Pose clips: taxi (loop), takeoff (rotation then lift, once), fly (loop) and landing (flare, touchdown bounce, once). The engine moves the actor along its path."],
        ground=True,
    )
    a.emissive_nodes = []
    return a



def runway_light():
    mat("base", "#8E8579")
    mat("stem", "#C7BFB2")
    mat("lit_runway", "#CFE8FF", emissive=True, emit="#9ED0FF", strength=2.5)
    b = Builder("post")
    b.cyl(0.24, 0.07, at=(0, 0, 0.035), mat="base", seg=8)
    b.cyl(0.05, 0.3, at=(0, 0, 0.22), mat="stem", seg=6)
    root = pivot("runway_light", (0, 0, 0))
    node("post", b, parent=root)
    lb = Builder("lamp")
    lb.sphere((0.15, 0.15, 0.11), mat="lit_runway", seg=8, rings=4)
    lamp = node("lamp", lb, parent=root, at=(0, 0, 0.42))
    V.bake_ao()

    def blink(f, t):
        V.key_object(lamp, "blink", f, scale=1.0 if t < 0.5 else 0.001)

    V.clip("blink", 30, blink)
    V.clip("glow", 30, lambda f, t: V.key_object(lamp, "glow", f, scale=1.0 + 0.12 * math.sin(TAU * t)))
    a = actor("runway_light", "Runway light", "prop", ("max", 0.12), {"lamp": "lamp"}, {"origin": "ground"},
              default_variant("Blue", [{"id": "amber", "name": "Amber", "materials": {"lit_runway": "#FFE3A8"}}, {"id": "green", "name": "Green", "materials": {"lit_runway": "#BFF5D0"}}]),
              ["Tiny taxiway / runway edge light. blink toggles the lamp node (scale 0.001); glow pulses it."])
    a.emissive_nodes = ["lamp"]
    return a



def hot_air_balloon():
    mat("stripe_a", "#F28B82")
    mat("stripe_b", "#FFF9EE")
    mat("wicker", "#C9955E")
    mat("wicker_dark", "#A9794F")
    mat("rope", "#8A5F3E")
    mat("metal", "#8E8579")
    mat("lit_burner", "#FFB347", emissive=True, emit="#FF8A2B", strength=3.0)
    root = pivot("balloon", (0, 0, 0))
    eb = Builder("envelope")
    prof = [(2.2, 0.55), (2.55, 1.15), (3.4, 1.75), (4.5, 1.9), (5.5, 1.45), (6.2, 0.8), (6.55, 0.0)]
    eb.loft([((0, 0, z), r, r) for z, r in prof], seg=8, mat="stripe_a", seg_mats=("stripe_a", "stripe_b"), caps=False, up=(0, 1, 0))
    eb.torus(0.58, 0.07, at=(0, 0, 2.2), mat="stripe_b", seg=8, tube=4)
    node("envelope", eb, parent=root)
    bb = Builder("basket")
    bb.box((1.1, 1.1, 0.75), at=(0, 0, 0.375), mat="wicker", bevel=0.05, smooth=False)
    bb.box((1.2, 1.2, 0.1), at=(0, 0, 0.78), mat="wicker_dark", smooth=False)
    for sx in (1, -1):
        for sy in (1, -1):
            a0 = Vector((sx * 0.5, sy * 0.5, 0.8))
            a1 = Vector((sx * 0.4, sy * 0.4, 2.2))
            bb.line(a0, a1, 0.018, mat="rope", seg=3)
    bb.box((0.35, 0.35, 0.12), at=(0, 0, 1.45), mat="metal", smooth=False)
    node("basket", bb, parent=root)
    fb = Builder("flame")
    fb.cyl(0.02, 0.6, at=(0, 0, 0.3), r2=0.14, mat="lit_burner", seg=6)
    flame = node("flame", fb, parent=root, at=(0, 0, 1.52))
    V.bake_ao()
    V.clip("float", 120, lambda f, t: (
        V.key_object(root, "float", f, loc=(0, 0, 0.1 * math.sin(TAU * t)), rot=(2.2 * math.sin(TAU * t + 0.5), 1.6 * math.sin(TAU * t), 1.5 * math.sin(TAU * t + 1.2))),
        V.key_object(flame, "float", f, scale=0.35 + 0.05 * math.sin(TAU * 4 * t))))

    def burn(f, t):
        V.key_object(root, "burn", f, loc=(0, 0, 0.06 * math.sin(math.pi * t)), rot=(1.2 * math.sin(TAU * t), 0.8 * math.sin(TAU * t + 1), 0))
        V.key_object(flame, "burn", f, scale=(1.0 + 0.35 * math.sin(TAU * 7 * t), 1.0 + 0.35 * math.sin(TAU * 7 * t), 1.0 + 0.5 * math.sin(TAU * 5 * t + 1)))

    V.clip("burn", 30, burn)
    # rest = burner low (float); the burn clip flares it
    a = actor("hot_air_balloon", "Hot-air balloon", "craft", ("max", 1.0),
              {"root": "balloon", "envelope": "envelope", "basket": "basket", "burner": "flame", "burnerGlow": "flame (material lit_burner)"},
              {"origin": "ground under the basket; swings about it. burner flame node `flame` sits above the basket (scale it for the glow)"},
              default_variant("Coral", [{"id": "sky", "name": "Sky", "materials": {"stripe_a": "#74B9E8"}}, {"id": "butter", "name": "Butter", "materials": {"stripe_a": "#E8C547"}},
                                       {"id": "lilac", "name": "Lilac", "materials": {"stripe_a": "#C19BE0"}}]),
              ["float (loop sway + bob) and burn (flame flare + small lift)."])
    a.emissive_nodes = ["flame"]
    return a



def blimp():
    mat("hull", "#FFF3D6")
    mat("band", "#F28B82")
    mat("fin", "#F28B82")
    mat("gondola", "#C7BFB2")
    mat("blade", "#D9A877")
    mat("strut", "#8E8579")
    mat("banner", "#FFFDF6")
    mat("lit_window", "#CFE4F2", emissive=True, emit="#FFE3AE", strength=1.5)
    mat("lit_nav_l", "#FF8A8A", emissive=True, emit="#FF3B3B", strength=2.0)
    mat("lit_nav_r", "#9AF5B8", emissive=True, emit="#3BFF7A", strength=2.0)
    mat("lit_beacon", "#FFFFFF", emissive=True, emit="#FFFFFF", strength=2.0)
    root = pivot("blimp", (0, 0, 0))
    zc = 1.95
    prof = [(-3.2, 0.0, 0.0), (-3.0, 0.55, 0.55), (-2.2, 0.95, 0.95), (-1.0, 1.1, 1.1), (0.4, 1.05, 1.05), (1.8, 0.75, 0.75), (2.8, 0.38, 0.38), (3.2, 0.0, 0.0)]
    hb = Builder("hull")
    hb.loft([((0, y, zc), rx, rz) for y, rx, rz in prof], seg=10, mat="hull", caps=True)
    mi = hb._mi("band")
    for f in hb.bm.faces:
        c = f.calc_center_median()
        if -2.5 < c.y < -2.1 or 2.0 < c.y < 2.35:
            f.material_index = mi
    for sx in (1, -1):
        hb.plate([(0, 2.1), (sx * 1.1, 3.0), (sx * 1.1, 2.55), (0, 1.5)], 0.08, at=(0, 0, zc), mat="fin", plane="XY")
        hb.sphere(0.06, at=(sx * 1.1, 2.85, zc), mat="lit_nav_l" if sx > 0 else "lit_nav_r", seg=5, rings=3)
    hb.plate([(1.5, 0), (3.05, 0), (2.7, 1.1), (1.9, 1.1)], 0.08, at=(0, 0, zc), mat="fin", plane="YZ")
    hb.sphere(0.06, at=(0, 2.7, zc + 1.1), mat="lit_beacon", seg=5, rings=3)
    hb.box((0.95, 1.9, 0.62), at=(0, -0.2, 0.31 + 0.05), mat="gondola", bevel=0.08, smooth=False)
    hb.box((0.97, 1.5, 0.28), at=(0, -0.2, 0.42), mat="lit_window", smooth=False)
    for sx in (1, -1):
        for yy in (-0.7, 0.5):
            hb.line((sx * 0.3, yy, 0.62), (sx * 0.6, yy, zc - 0.95), 0.025, mat="strut", seg=3)
    node("hull", hb, parent=root)
    props = []
    for nm, sx in (("propeller_l", 1), ("propeller_r", -1)):
        pb = Builder(nm)
        pb.box((0.08, 0.03, 0.62), mat="blade", smooth=False)
        pb.sphere(0.07, at=(0, -0.03, 0), mat="strut", seg=5, rings=3)
        props.append(node(nm, pb, parent=root, at=(sx * 0.62, -1.25, 0.3)))
    # blank banner: two UV-mapped quads (one per side), 1:3.6, readable from either side
    bl = uv_quad("banner_l", (2.5, 0.8), (1.11, -0.5, zc), (0, 0, 90), "banner", flip_u=False)
    br = uv_quad("banner_r", (2.5, 0.8), (-1.11, -0.5, zc), (0, 0, -90), "banner", flip_u=False)
    bnr = pivot("banner", (0, 0, 0), parent=root)
    adopt(bl, bnr)
    adopt(br, bnr)
    V.bake_ao()
    V.clip("fly", 60, lambda f, t: (
        V.key_object(root, "fly", f, loc=(0, 0, 0.07 * math.sin(TAU * t)), rot=(1.2 * math.sin(TAU * t + 1.0), 1.5 * math.sin(TAU * t), 1.0 * math.sin(TAU * t + 0.4))),
        [V.key_object(p, "fly", f, rot=(0, -360 * 4 * t, 0)) for p in props]))
    V.clip("idle", 90, lambda f, t: (
        V.key_object(root, "idle", f, loc=(0, 0, 0.05 * math.sin(TAU * t)), rot=(0.8 * math.sin(TAU * t + 1.0), 1.0 * math.sin(TAU * t), 0.6 * math.sin(TAU * t + 0.4))),
        [V.key_object(p, "idle", f, rot=(0, -360 * 1 * t, 0)) for p in props]))
    a = actor("blimp", "Blimp", "craft", ("max", 1.08),
              {"root": "blimp", "hull": "hull", "propellers": ["propeller_l", "propeller_r"], "banner": "banner", "bannerSides": ["banner_l", "banner_r"],
               "propellerPivot": "hub; spin about local Y"},
              {"origin": "ground under the gondola (the blimp floats 0.7 m above it); nose is +z in three.js",
               "banner": "node `banner` holds two blank quads (material `banner`, UVs 0..1, 2.5 x 0.8 m): swap the material's map for ad text. Left quad reads nose-left from its side."},
              default_variant("Cream", [{"id": "sky", "name": "Sky", "materials": {"hull": "#CFE9FA", "band": "#4B5C84", "fin": "#4B5C84"}}, {"id": "mint", "name": "Mint", "materials": {"hull": "#DDF3E6", "band": "#5FA873", "fin": "#5FA873"}}]),
              ["Blank banner on both sides; windows light up via lit_window."])
    a.emissive_nodes = []
    return a



def train():
    mat("loco", "#F28B82")
    mat("loco_dark", "#4A4D5A")
    mat("roof", "#FFF9EE")
    mat("car_a", "#74B9E8")
    mat("car_b", "#F6B26B")
    mat("tire", "#4A4547")
    mat("rim", "#DCD6CC")
    mat("metal", "#8E8579")
    mat("smoke", "#F4F1EA")
    mat("lit_window", "#CFE4F2", emissive=True, emit="#FFE3AE", strength=1.5)
    mat("lit_headlight", "#FFF3C4", emissive=True, emit="#FFE9A8", strength=2.0)
    root = pivot("train", (0, 0, 0))
    wheels = []

    def wheel(parent_pivot, name, at, r=0.38):
        wb = Builder(name)
        wb.cyl(r, 0.14, axis="X", mat="tire", seg=8)
        wb.cyl(r * 0.5, 0.16, axis="X", mat="rim", seg=6)
        w = node(name, wb, parent=parent_pivot, at=at)
        wheels.append(w)
        return w

    # engine (front, -y)
    eng = pivot("engine", (0, -3.9, 0), parent=root)
    eb = Builder("engine_body")
    eb.box((1.5, 3.4, 0.35), at=(0, 0, 0.55), mat="loco_dark", smooth=False)
    eb.cyl(0.62, 2.0, at=(0, -0.45, 1.25), axis="Y", mat="loco", seg=10)
    eb.box((1.45, 1.2, 1.45), at=(0, 1.1, 1.45), mat="loco", bevel=0.05, smooth=False)
    eb.box((1.65, 1.4, 0.14), at=(0, 1.1, 2.25), mat="roof", smooth=False)
    eb.cyl(0.2, 0.75, at=(0, -1.15, 2.05), r2=0.3, axis="Z", mat="loco_dark", seg=7)
    eb.sphere((0.3, 0.3, 0.26), at=(0, 0.1, 1.85), mat="metal", seg=7, rings=4)
    eb.box((1.1, 0.5, 0.4), at=(0, -2.05, 0.5), mat="loco_dark", taper=(0.5, 0.5), smooth=False)
    eb.box((0.34, 0.1, 0.34), at=(0, -1.48, 1.25), mat="lit_headlight", smooth=False)
    for sx in (1, -1):
        eb.box((0.05, 0.7, 0.55), at=(sx * 0.74, 1.1, 1.62), mat="lit_window", smooth=False)
    node("engine_body", eb, parent=eng)
    for i, (x, y) in enumerate(((0.8, -1.0), (-0.8, -1.0), (0.8, 0.95), (-0.8, 0.95))):
        wheel(eng, "wheel_e%d" % i, (x, y, 0.38))
    # two cars
    carz = []
    for k, (cy, colr) in enumerate(((-0.1, "car_a"), (3.7, "car_b")), start=1):
        car = pivot("car_%d" % k, (0, cy, 0), parent=root)
        cb = Builder("car_body")
        cb.box((1.5, 3.0, 0.3), at=(0, 0, 0.55), mat="loco_dark", smooth=False)
        cb.box((1.45, 2.9, 1.2), at=(0, 0, 1.3), mat=colr, bevel=0.05, smooth=False)
        cb.box((1.6, 3.05, 0.12), at=(0, 0, 1.96), mat="roof", smooth=False)
        for sx in (1, -1):
            for wy in (-0.85, 0, 0.85):
                cb.box((0.05, 0.6, 0.55), at=(sx * 0.74, wy, 1.45), mat="lit_window", smooth=False)
        cb.box((0.12, 0.5, 0.12), at=(0, -1.65, 0.6), mat="metal", smooth=False)
        node("car_%d_body" % k, cb, parent=car)
        for i, (x, y) in enumerate(((0.8, -0.95), (-0.8, -0.95), (0.8, 0.95), (-0.8, 0.95))):
            wheel(car, "wheel_c%d_%d" % (k, i), (x, y, 0.38))
        carz.append(car)
    puffs = []
    sm = pivot("smoke", (0, -3.9 - 1.15, 2.45), parent=root)
    for i in range(3):
        sb = Builder("puff_%d" % i)
        sb.sphere((0.28, 0.28, 0.24), mat="smoke", seg=6, rings=4)
        puffs.append(node("puff_%d" % i, sb, parent=sm))
    V.bake_ao()
    rad = 0.38

    def chug(f, t):
        for w in wheels:
            V.key_object(w, "chug", f, rot=(-360 * 2 * t, 0, 0))
        for i, g in enumerate([eng] + carz):
            V.key_object(g, "chug", f, loc=(g.location.x, g.location.y, 0.012 * math.sin(TAU * 4 * t + i * 1.3)), rot=(0.4 * math.sin(TAU * 4 * t + i * 1.3 + 0.6), 0.5 * math.sin(TAU * 2 * t + i), 0))
        for i, p in enumerate(puffs):
            u = (t * 1.0 + i / 3.0) % 1.0
            V.key_object(p, "chug", f, loc=(sm.location.x, sm.location.y - 0.5 * u, sm.location.z + 0.9 * u), scale=max(0.001, math.sin(math.pi * u) * (0.55 + 0.7 * u)))

    V.clip("chug", 40, chug)
    V.clip("idle", 60, lambda f, t: ([V.key_object(g, "idle", f, loc=(g.location.x, g.location.y, 0.005 * math.sin(TAU * 3 * t + i))) for i, g in enumerate([eng] + carz)],
                                     [V.key_object(p, "idle", f, loc=(sm.location.x, sm.location.y - 0.25 * ((t + i / 3.0) % 1.0), sm.location.z + 0.5 * ((t + i / 3.0) % 1.0)), scale=max(0.001, math.sin(math.pi * ((t + i / 3.0) % 1.0)) * 0.5)) for i, p in enumerate(puffs)]))
    a = actor("train", "Train", "vehicle", ("max", 1.08),
              {"root": "train", "groups": ["engine", "car_1", "car_2"], "wheels": [w.name for w in wheels], "smoke": "smoke", "smokePuffs": ["puff_0", "puff_1", "puff_2"],
               "wheelPivot": "wheel centre; spin about local X", "wheelRadius": rad, "wheelCircumference": round(TAU * rad, 4)},
              {"origin": "ground, centred on the whole train; the engine leads toward +z (three.js)"},
              default_variant("Coral", [{"id": "sky", "name": "Sky", "materials": {"loco": "#74B9E8", "car_a": "#F28B82", "car_b": "#E8C547"}}, {"id": "mint", "name": "Mint", "materials": {"loco": "#7CC9A2", "car_a": "#F6B26B", "car_b": "#C19BE0"}}]),
              ["Engine and two cars; each group is a node you can offset to lay the train round a curve."])
    a.emissive_nodes = []
    return a



def sailboat():
    mat("hull", "#FFFDF6")
    mat("stripe", "#F28B82")
    mat("deck", "#D9A877")
    mat("cabin", "#FFF9EE")
    mat("lit_window", "#CFE4F2", emissive=True, emit="#FFE3AE", strength=1.5)
    mat("mast", "#A9794F")
    mat("sail", "#FFFDF6")
    mat("sail_b", "#FFD3C8")
    mat("flag", "#F28B82")
    mat("lit_mast", "#FFFFFF", emissive=True, emit="#FFFFFF", strength=2.0)
    root = pivot("sailboat", (0, 0, 0))
    hb = Builder("hull")
    prof = [(-1.7, 0.0, 0.0), (-1.55, 0.33, 0.22), (-0.8, 0.62, 0.3), (0.4, 0.68, 0.3), (1.4, 0.56, 0.28), (1.72, 0.42, 0.24)]
    hb.loft([((0, y, 0.33), rx, rz) for y, rx, rz in prof], seg=8, mat="hull", caps=True)
    mi = hb._mi("stripe")
    for f in hb.bm.faces:
        c = f.calc_center_median()
        if c.z > 0.5:
            f.material_index = mi
    hb.box((0.95, 2.4, 0.06), at=(0, 0.1, 0.6), mat="deck", smooth=False)
    hb.box((0.8, 0.9, 0.34), at=(0, 0.75, 0.78), mat="cabin", bevel=0.03, smooth=False)
    for sx in (1, -1):
        hb.box((0.04, 0.5, 0.14), at=(sx * 0.41, 0.75, 0.82), mat="lit_window", smooth=False)
    hb.box((0.05, 0.4, 0.5), at=(0, 1.75, 0.1), mat="mast", smooth=False)  # rudder
    hb.cyl(0.05, 4.1, at=(0, -0.45, 2.65), mat="mast", seg=5)
    hb.sphere(0.06, at=(0, -0.45, 4.72), mat="lit_mast", seg=5, rings=3)
    node("hull", hb, parent=root)
    boom = pivot("boom", (0, -0.45, 0.85), parent=root)
    bb = Builder("sail_main")
    bb.cyl(0.03, 1.8, at=(0, 0.9, 0), axis="Y", mat="mast", seg=4)
    bb.plate([(0.05, 0.0), (1.75, 0.0), (0.05, 3.55)], 0.03, at=(0, 0, 0.05), mat="sail", plane="YZ")
    node("sail_main", bb, parent=boom)
    jb = Builder("sail_jib")
    jb.plate([(0, 0), (1.05, 0), (1.03, 3.45)], 0.03, mat="sail_b", plane="YZ")
    jib = node("sail_jib", jb, parent=root, at=(0, -1.55, 0.75))
    fl = Builder("flag")
    fl.plate([(0, 0.12), (0.7, 0.0), (0, -0.12)], 0.02, mat="flag", plane="YZ")
    flag = node("flag", fl, parent=root, at=(0, -0.45, 4.62))
    V.bake_ao(ground=False)

    def sail(f, t):
        p = TAU * t
        V.key_object(root, "sail", f, loc=(0, 0, 0.05 * math.sin(p)), rot=(2.0 * math.sin(p + 0.8), 4.0 * math.sin(p), 1.0 * math.sin(p + 2)))
        V.key_object(boom, "sail", f, rot=(0, 0, 5 * math.sin(p + 0.5)))
        V.key_object(jib, "sail", f, rot=(0, 0, 3 * math.sin(p + 0.9)))
        V.key_object(flag, "sail", f, rot=(0, 0, 14 * math.sin(3 * p)))

    V.clip("sail", 90, sail)
    V.clip("idle", 120, lambda f, t: (V.key_object(root, "idle", f, loc=(0, 0, 0.03 * math.sin(TAU * t)), rot=(1.2 * math.sin(TAU * t + 0.6), 2.5 * math.sin(TAU * t), 0)),
                                      V.key_object(flag, "idle", f, rot=(0, 0, 10 * math.sin(TAU * 2 * t)))))
    a = actor("sailboat", "Sailboat", "craft", ("max", 0.8),
              {"root": "sailboat", "hull": "hull", "boom": "boom", "mainSail": "sail_main", "jib": "sail_jib", "flag": "flag", "mast": "(part of hull)"},
              {"origin": "the water line, centred under the mast area; bow is +z in three.js. sail swings about `boom` (pivot at the mast)"},
              default_variant("Coral stripe", [{"id": "sky", "name": "Sky", "materials": {"stripe": "#74B9E8", "sail_b": "#D6EBFA", "flag": "#74B9E8"}}, {"id": "mint", "name": "Mint", "materials": {"stripe": "#7CC9A2", "sail_b": "#D8F1E2", "flag": "#7CC9A2"}}]),
              ["Origin sits on the water line (hull rests at z=0)."], ground=False)
    a.ground = False
    return a



def circus_tent():
    mat("tent_a", "#F28B82")
    mat("tent_b", "#FFF9EE")
    mat("door", "#5A4636")
    mat("lit_door", "#FFE3AE", emissive=True, emit="#FFC77A", strength=2.0)
    mat("pole", "#C7BFB2")
    mat("flag", "#E8C547")
    mat("trim", "#E8C547")
    root = pivot("tent", (0, 0, 0))
    b = Builder("tent_body")
    segs = 12
    b.loft([((0, 0, 0.0), 1.9, 1.9), ((0, 0, 1.3), 1.9, 1.9)], seg=segs, mat="tent_a", seg_mats=("tent_a", "tent_b"), caps=False, up=(0, 1, 0))
    b.loft([((0, 0, 1.3), 2.1, 2.1), ((0, 0, 2.15), 1.0, 1.0), ((0, 0, 3.3), 0.0, 0.0)], seg=segs, mat="tent_a", seg_mats=("tent_b", "tent_a"), caps=False, up=(0, 1, 0))
    b.torus(2.0, 0.06, at=(0, 0, 1.3), mat="trim", seg=12, tube=4)
    b.box((1.0, 0.06, 1.2), at=(0, -1.92, 0.6), mat="door", taper=(0.7, 1.0), smooth=False)
    b.box((0.7, 0.07, 0.9), at=(0, -1.93, 0.5), mat="lit_door", taper=(0.7, 1.0), smooth=False)
    b.cyl(0.04, 0.8, at=(0, 0, 3.6), mat="pole", seg=4)
    node("tent_body", b, parent=root)
    fb = Builder("flag")
    fb.plate([(0, 0.22), (0.9, 0.0), (0, -0.2)], 0.025, mat="flag", plane="YZ")
    flag = node("flag", fb, parent=root, at=(0, 0, 3.8))
    V.bake_ao()

    def popup(f, t):
        keys = [(0.0, 0.001, 0.001), (0.22, 1.15, 0.55), (0.45, 0.93, 1.2), (0.7, 1.04, 0.97), (1.0, 1.0, 1.0)]
        for (t0, xy0, z0), (t1, xy1, z1) in zip(keys, keys[1:]):
            if t0 <= t <= t1:
                k = (t - t0) / (t1 - t0)
                k = k * k * (3 - 2 * k)
                xy, z = xy0 + (xy1 - xy0) * k, z0 + (z1 - z0) * k
                break
        V.key_object(root, "popup", f, scale=(xy, xy, z))
        V.key_object(flag, "popup", f, rot=(0, 0, 18 * math.sin(TAU * 3 * t) * t))

    V.clip("popup", 36, popup, loop=False)
    V.clip("idle", 60, lambda f, t: (V.key_object(flag, "idle", f, rot=(0, 0, 14 * math.sin(TAU * 2 * t))), V.key_object(root, "idle", f, scale=(1.0, 1.0, 1.0 + 0.008 * math.sin(TAU * t)))))
    a = actor("circus_tent", "Circus tent", "prop", ("max", 0.8),
              {"root": "tent", "flag": "flag", "body": "tent_body", "door": "lit_door material (warm glow at night)"},
              {"origin": "ground, centred; the door faces +z (three.js)", "popup": "clip `popup` scales the root node 0 -> 1 with squash and overshoot (plays once); the final pose equals the rest pose"},
              default_variant("Red and cream", [{"id": "sky", "name": "Blue", "materials": {"tent_a": "#74B9E8"}}, {"id": "mint", "name": "Mint", "materials": {"tent_a": "#7CC9A2"}}, {"id": "lilac", "name": "Lilac", "materials": {"tent_a": "#C19BE0"}}]),
              ["Striped big top; pops up with an elastic scale-in."])
    a.emissive_nodes = []
    return a



def ufo():
    mat("saucer", "#C7CFE0")
    mat("saucer_dark", "#8E98AE")
    mat("dome", "#9FE8D0")
    mat("lit_ufo", "#F4FFB0", emissive=True, emit="#E4FF6A", strength=2.5)
    m = mat("lit_beam", "#CFFFE4", emissive=True, emit="#9FFFC8", strength=1.2)
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Alpha"].default_value = 0.32
    try:
        m.surface_render_method = "BLENDED"
    except Exception:  # noqa: BLE001
        pass
    root = pivot("ufo", (0, 0, 0))
    saucer = pivot("saucer", (0, 0, 3.2), parent=root)
    sb = Builder("saucer_body")
    prof = [(0.0, 0.35), (0.12, 0.9), (0.32, 1.55), (0.5, 1.5), (0.7, 0.95), (0.85, 0.0)]
    sb.loft([((0, 0, z), r, r) for z, r in prof], seg=10, mat="saucer", caps=True, up=(0, 1, 0))
    sb.torus(1.52, 0.1, at=(0, 0, 0.4), mat="saucer_dark", seg=10, tube=4)
    sb.sphere((0.75, 0.75, 0.5), at=(0, 0, 0.82), mat="dome", seg=8, rings=5)
    node("saucer_body", sb, parent=saucer, at=(0, 0, -0.3))
    lb = Builder("lights")
    for i in range(8):
        a = TAU * i / 8
        lb.sphere(0.11, at=(1.55 * math.cos(a), 1.55 * math.sin(a), 0.0), mat="lit_ufo", seg=5, rings=3)
    lights = node("lights", lb, parent=saucer, at=(0, 0, 0.1))
    beam = pivot("beam", (0, 0, 2.9), parent=root)
    bb = Builder("beam_cone")
    bb.loft([((0, 0, 0.0), 0.6, 0.6), ((0, 0, -2.9), 1.45, 1.45)], seg=10, mat="lit_beam", caps=False, up=(0, 1, 0), smooth=True)
    node("beam_cone", bb, parent=beam)
    V.bake_ao(ground=False)

    def hover(f, t):
        p = TAU * t
        V.key_object(saucer, "hover", f, loc=(0, 0, 3.2 + 0.12 * math.sin(p)), rot=(3 * math.sin(p + 0.7), 3.5 * math.sin(p), 0))
        V.key_object(lights, "hover", f, rot=(0, 0, 360 * t))

    V.clip("hover", 90, hover)

    def pulse(f, t):
        hover(f, t)  # the beam rides with the saucer
        k = 1.0 + 0.07 * math.sin(TAU * 3 * t)
        V.key_object(beam, "beam", f, scale=(k, k, 1.0))
        V.key_object(saucer, "beam", f, loc=(0, 0, 3.2 + 0.12 * math.sin(TAU * t)), rot=(3 * math.sin(TAU * t + 0.7), 3.5 * math.sin(TAU * t), 0))
        V.key_object(lights, "beam", f, rot=(0, 0, 360 * t))

    # `beam`: loop with the beam on (hover pose + pulse)
    V.begin_clip("beam", 90, True)
    for f in range(91):
        t = f / 90
        k = 1.0 + 0.07 * math.sin(TAU * 3 * t)
        V.key_object(beam, "beam", f, scale=(k, k, 1.0))
        V.key_object(saucer, "beam", f, loc=(0, 0, 3.2 + 0.12 * math.sin(TAU * t)), rot=(3 * math.sin(TAU * t + 0.7), 3.5 * math.sin(TAU * t), 0))
        V.key_object(lights, "beam", f, rot=(0, 0, 360 * t))
    V.end_clip("beam")

    def beam_on(f, t):
        e = t * t * (3 - 2 * t)
        V.key_object(beam, "beam_on", f, scale=(max(0.001, e), max(0.001, e), max(0.001, e)))
        V.key_object(saucer, "beam_on", f, loc=(0, 0, 3.2 + 0.12 * math.sin(TAU * t * 0.2)))

    V.clip("beam_on", 18, beam_on, loop=False)
    V.clip("beam_off", 12, lambda f, t: V.key_object(beam, "beam_off", f, scale=(max(0.001, 1 - t * t), max(0.001, 1 - t * t), max(0.001, 1 - t * t))), loop=False)
    a = actor("ufo", "UFO", "craft", ("max", 0.8),
              {"root": "ufo", "saucer": "saucer", "lights": "lights", "beam": "beam", "beamCone": "beam_cone",
               "beamNote": "pivot at the saucer's underside; scale it (beam_on / beam_off clips) and pulse it"},
              {"origin": "the ground point under the saucer (where the beam lands); the saucer hovers 3.2 m up. Pair with the cow's `abducted` clip."},
              default_variant("Mint saucer", [{"id": "lilac", "name": "Lilac", "materials": {"saucer": "#D6C8EE", "dome": "#E0C8F7", "lit_beam": "#F1E1FF"}}, {"id": "peach", "name": "Peach", "materials": {"saucer": "#F2D3C0", "dome": "#FFE0A8"}}]),
              ["Beam cone (lit_beam, translucent emissive) and rim lights (lit_ufo) are separate materials/nodes."])
    a.emissive_nodes = ["lights", "beam_cone"]
    a.ground = False
    return a



def ferris_wheel():
    mat("frame", "#F6B26B")
    mat("frame_dark", "#C9955E")
    mat("rim", "#FFF9EE")
    mat("cabin_a", "#F28B82")
    mat("cabin_b", "#74B9E8")
    mat("cabin_c", "#E8C547")
    mat("cabin_roof", "#FFF9EE")
    mat("lit_bulb", "#FFE9A8", emissive=True, emit="#FFD36A", strength=2.5)
    root = pivot("ferris_wheel", (0, 0, 0))
    hub_z = 3.2
    fb = Builder("frame")
    for yy in (0.55, -0.55):
        for sx in (1, -1):
            a0 = Vector((0, yy, hub_z))
            a1 = Vector((sx * 1.45, yy, 0.0))
            fb.line(a0, a1, 0.09, mat="frame", seg=4)
        fb.box((3.2, 0.14, 0.12), at=(0, yy, 0.06), mat="frame_dark", smooth=False)
    fb.cyl(0.14, 1.3, at=(0, 0, hub_z), axis="Y", mat="frame_dark", seg=6)
    node("frame", fb, parent=root)
    wheel = pivot("wheel", (0, 0, hub_z), parent=root)
    wb = Builder("wheel_body")
    for yy in (0.4, -0.4):
        wb.torus(2.5, 0.06, at=(0, yy, 0), mat="rim", rot=(90, 0, 0), seg=20, tube=4)
    for i in range(8):
        a = TAU * i / 8
        for yy in (0.4, -0.4):
            wb.line((0, yy, 0), (2.5 * math.cos(a), yy, 2.5 * math.sin(a)), 0.035, mat="rim", seg=3)
    wb.cyl(0.2, 1.0, axis="Y", mat="frame_dark", seg=6)
    wb.sphere(0.2, at=(0, -0.58, 0), mat="lit_bulb", seg=6, rings=4)  # warm lamp at the hub, facing the viewer
    node("wheel_body", wb, parent=wheel)
    bulbs = Builder("bulbs")
    for i in range(12):
        a = TAU * (i + 0.5) / 12
        for yy in (0.4, -0.4):
            if (i % 2 == 0) == (yy > 0):
                bulbs.sphere(0.075, at=(2.5 * math.cos(a), yy, 2.5 * math.sin(a)), mat="lit_bulb", seg=5, rings=3)
    node("bulbs", bulbs, parent=wheel)
    cabins = []
    cols = ("cabin_a", "cabin_b", "cabin_c")
    for i in range(8):
        a = TAU * i / 8
        p = pivot("gondola_%d" % i, (2.5 * math.cos(a), 0, hub_z + 2.5 * math.sin(a)), parent=wheel)
        gb = Builder("gondola")
        gb.line((0, 0.0, 0), (0, 0, -0.3), 0.03, mat="frame_dark", seg=3)
        gb.box((0.62, 0.7, 0.42), at=(0, 0, -0.55), mat=cols[i % 3], bevel=0.04, smooth=False)
        gb.box((0.74, 0.82, 0.07), at=(0, 0, -0.3), mat="cabin_roof", smooth=False)
        node("gondola_%d_body" % i, gb, parent=p)
        cabins.append((p, a))
    V.bake_ao()

    N = 240

    def spin(f, t):
        ang = 360.0 * t
        V.key_object(wheel, "spin", f, rot=(0, ang, 0))
        for p, a in cabins:
            V.key_object(p, "spin", f, rot=(0, -ang + 0.0, 0))

    # gondola pivots are children of the wheel node
    V.clip("spin", N, spin)
    V.clip("idle", 60, lambda f, t: [V.key_object(p, "idle", f, rot=(2 * math.sin(TAU * t + i), 2.5 * math.sin(TAU * t + i * 0.7), 0)) for i, (p, a) in enumerate(cabins)])
    a = actor("ferris_wheel", "Ferris wheel", "prop", ("max", 1.0),
              {"root": "ferris_wheel", "wheel": "wheel", "gondolas": ["gondola_%d" % i for i in range(8)], "bulbs": "bulbs (material lit_bulb)",
               "spin": "clip `spin` is one full turn in 8 s; the gondolas counter-rotate to stay upright (loop it, scale timeScale for speed)"},
              {"origin": "ground, centred; the wheel faces +z (three.js), axle height 3.2 m"},
              default_variant("Sunny", [{"id": "pastel", "name": "Pastel", "materials": {"cabin_a": "#C19BE0", "cabin_b": "#7CC9A2", "cabin_c": "#EE8FB8", "frame": "#74B9E8"}}]),
              ["Rotating wheel with 8 gondolas and warm bulbs (lit_bulb)."])
    a.emissive_nodes = ["bulbs"]
    return a


def bridge():
    mat("stone", "#C7BFB2")
    mat("stone_dark", "#A89F92")
    mat("bed", "#8E8579")
    mat("rail", "#6F6A66")
    mat("sleeper", "#A9794F")
    mat("moss", "#8CC98A")
    root = pivot("bridge", (0, 0, 0))
    L, W, H = 7.4, 2.4, 1.7
    pts = [(-L / 2, 0), (-L / 2, H), (L / 2, H), (L / 2, 0), (2.5, 0)]
    arch = []
    for i in range(1, 9):
        a = math.pi * i / 9.0
        arch.append((2.5 * math.cos(a), 1.25 * math.sin(a)))
    pts += arch + [(-2.5, 0)]
    b = Builder("bridge_body")
    b.plate(pts, W, at=(0, 0, 0), mat="stone", plane="YZ")
    for sx in (1, -1):
        b.box((0.22, L, 0.42), at=(sx * (W / 2 - 0.11), 0, H + 0.21), mat="stone_dark", smooth=False)
    b.box((W - 0.44, L, 0.14), at=(0, 0, H + 0.07), mat="bed", smooth=False)
    for sx in (1, -1):
        b.box((0.09, L, 0.12), at=(sx * 0.48, 0, H + 0.2), mat="rail", smooth=False)
    for i in range(11):
        b.box((1.5, 0.24, 0.07), at=(0, -L / 2 + 0.45 + i * 0.65, H + 0.18), mat="sleeper", smooth=False)
    node("bridge_body", b, parent=root)
    V.bake_ao()
    a = actor("bridge", "Little railway bridge", "prop", ("max", 1.08),
              {"root": "bridge", "body": "bridge_body"},
              {"origin": "ground, centred; the track runs along z (three.js); the rails sit 1.7 m above the origin (authored m)", "rails": "top of the sleepers at y = 1.88 m authored"},
              default_variant("Stone", [{"id": "warm", "name": "Warm stone", "materials": {"stone": "#E3CDA8", "stone_dark": "#C9B28C"}}, {"id": "mossy", "name": "Mossy", "materials": {"stone": "#B7C9A8", "stone_dark": "#97AE86"}}]),
              ["Static (no clips); stone arch with parapets, rails and sleepers for the train."])
    a.emissive_nodes = []
    return a


BUILDERS = {
    "bridge": bridge,
    "toy_plane": toy_plane,
    "runway_light": runway_light,
    "hot_air_balloon": hot_air_balloon,
    "blimp": blimp,
    "train": train,
    "sailboat": sailboat,
    "circus_tent": circus_tent,
    "ufo": ufo,
    "ferris_wheel": ferris_wheel,
}
V.run(BUILDERS, WORK, ONLY)
