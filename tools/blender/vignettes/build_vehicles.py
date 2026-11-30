"""build_vehicles.py: Kenney car-kit vehicles (flattened to palette materials, wheel nodes) + the bus.

blender -b --factory-startup -P tools/blender/vignettes/build_vehicles.py -- <workdir> [ids...]
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import charlib as CL  # noqa: E402
import vcommon as V  # noqa: E402
from vcommon import Builder, mat  # noqa: E402

args = V.args()
WORK = args[0] if args else os.path.join(V.ROOT, "work", "vignettes")
ONLY = args[1:]
KENNEY = os.path.join(V.INCOMING, "kenney", "kenney_car-kit", "Models", "GLB format")
SOURCE = {"license": "CC0-1.0", "packs": ["Kenney Car Kit"], "derived": True}
NOTE = "Derived work: Kenney Car Kit (CC0) flattened from its colormap to palette materials, wheels decimated and kept as nodes."

WHEELS = {
    "wheel-front-left": "wheel_fl",
    "wheel-front-right": "wheel_fr",
    "wheel-back-left": "wheel_rl",
    "wheel-back-right": "wheel_rr",
}
SCALE = 1.6  # Kenney units -> believable metres (a sedan ends up ~4.1 m)


def palette(paint):
    return {
        "paint": mat("paint", paint),
        "glass": mat("glass", "#BFD9EA"),
        "trim": mat("trim", "#6C7189"),
        "trim_dark": mat("trim_dark", "#44464F"),
        "plate": mat("plate", "#FFF9EE"),
        "sign": mat("sign", "#DCD6CC"),
        "lit_headlight": mat("lit_headlight", "#FFF3C4", emissive=True, emit="#FFE9A8"),
        "lit_taillight": mat("lit_taillight", "#F2575B", emissive=True, emit="#FF4B4B"),
        "tire": mat("tire", "#4A4547"),
        "rim": mat("rim", "#DCD6CC"),
    }


def cell_role(pc, row, wheel):
    if wheel:
        return "rim" if (pc, row) in ((6, 2), (0, 3)) else "tire"
    if row == 1:
        return "paint"
    return {
        (3, 2): "trim",
        (2, 2): "trim_dark",
        (1, 2): "trim_dark",
        (4, 2): "trim_dark",
        (0, 3): "glass",
        (6, 2): "plate",
        (5, 2): "sign",
        (1, 3): "lit_headlight",
        (2, 3): "lit_taillight",
    }.get((pc, row), "trim")


def import_flat(model, paint):
    objs = CL.import_gltf(os.path.join(KENNEY, model + ".glb"))
    meshes = [o for o in objs if o.type == "MESH"]
    pal = palette(paint)
    for o in meshes:
        me = o.data
        uv = me.uv_layers.active.data
        wheel = o.name.split(".")[0].startswith("wheel")
        me.materials.clear()
        idx = {}
        for p in me.polygons:
            u = sum(uv[l].uv[0] for l in p.loop_indices) / p.loop_total
            v = sum(uv[l].uv[1] for l in p.loop_indices) / p.loop_total
            role = cell_role(int(u * 8), int((1 - v) * 4), wheel)
            if role not in idx:
                me.materials.append(pal[role])
                idx[role] = len(me.materials) - 1
            p.material_index = idx[role]
        for layer in list(me.uv_layers):
            me.uv_layers.remove(layer)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    return meshes


def to_metres(meshes, f=SCALE):
    for o in meshes:
        o.parent = None
    for o in meshes:
        o.data.transform(Matrix.Scale(f, 4))
        o.location = o.location * f


def decimate(ob, tris):
    cur = V.tris(ob)
    md = ob.modifiers.new("dec", "DECIMATE")
    md.decimate_type = "COLLAPSE"
    md.ratio = min(1.0, tris / cur)
    V.select_only([ob])
    bpy.ops.object.modifier_apply(modifier="dec")


def wheel_clips(body, wheels, spin_deg, bob):
    def drive(f, t):
        for w in wheels.values():
            V.key_object(w, "drive", f, rot=(-spin_deg * t, 0, 0))
        s = math.sin(2 * math.pi * 2 * t)
        V.key_object(body, "drive", f, loc=(0, 0, bob * s), rot=(0.7 * math.sin(2 * math.pi * 2 * t + 1.0), 0, 0))

    V.clip("drive", 30, drive)
    V.clip("idle", 30, lambda f, t: V.key_object(body, "idle", f, loc=(0, 0, 0.004 * math.sin(2 * math.pi * 6 * t))))


def vehicle_actor(aid, name, fit, body, wheels, rad, variants, source, notes):
    mn, mx = V.world_bounds(evaluated=False)
    dims = mx - mn
    a = V.Actor(aid, name, "vehicle", 1.0)
    a.fit = ("max", fit)
    a.ao = False
    a.dims = (dims.x, dims.y, dims.z)
    a.nodes = {
        "body": "body",
        "wheels": list(wheels),
        "wheelPivot": "each wheel node's origin is the wheel centre; spin about local X (negative rotation.x = rolling forward)",
        "wheelRadius": round(rad, 4),
        "wheelCircumference": round(2 * math.pi * rad, 4),
    }
    a.anchors = {"origin": "ground, centred under the body; front is +z", "paintMaterial": "paint"}
    a.variants = [{"id": "default", "name": variants[0][0], "materials": {}}] + [
        {"id": vid, "name": vname, "materials": {"paint": vcol}} for vid, vname, vcol in variants[1:]
    ]
    a.source = source
    a.notes.extend(notes)
    return a


def kenney_vehicle(aid, name, model, paint, variants, fit, extra=None, wheel_tris=100, notes=None):
    meshes = import_flat(model, paint)
    to_metres(meshes)
    wheels, bodies = {}, []
    for o in meshes:
        key = o.name.split(".")[0]
        if key in WHEELS:
            wheels[WHEELS[key]] = o
        else:
            bodies.append(o)
    body = CL.merge_into(bodies[0], bodies[1:]) if len(bodies) > 1 else bodies[0]
    body.name = body.data.name = "body"
    for o in wheels.values():
        decimate(o, wheel_tris)
    allm = [body] + list(wheels.values())
    mn, mx = V.world_bounds(allm, evaluated=False)
    shift = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    body.location -= shift
    for o in wheels.values():
        o.location -= shift
    for n_, o in wheels.items():
        o.name = o.data.name = n_
    if extra:
        extra(body, wheels)
    w0 = wheels["wheel_fl"]
    wmn, wmx = V.world_bounds([w0], evaluated=False)
    rad = (wmx.z - wmn.z) / 2
    V.bake_ao()
    wheel_clips(body, wheels, 720.0, 0.012)
    return vehicle_actor(aid, name, fit, body, wheels, rad, variants, dict(SOURCE), [NOTE] + (notes or []))


def sedan():
    return kenney_vehicle("car_sedan", "Sedan", "sedan", "#F28B82",
                          [("Coral",), ("sky", "Sky", "#74B9E8"), ("mint", "Mint", "#7CC9A2"), ("butter", "Butter", "#E8C547")], 0.9)


def sports():
    return kenney_vehicle("car_sports", "Sports hatchback", "hatchback-sports", "#74B9E8",
                          [("Sky",), ("coral", "Coral", "#F28B82"), ("lilac", "Lilac", "#C19BE0"), ("butter", "Butter", "#E8C547")], 0.95)


def suv():
    return kenney_vehicle("car_suv", "SUV", "suv", "#7CC9A2",
                          [("Mint",), ("periwinkle", "Periwinkle", "#8E9BEA"), ("apricot", "Apricot", "#F6B26B"), ("rose", "Rose", "#EE8FB8")], 0.95)


def taxi():
    return kenney_vehicle("car_taxi", "Taxi", "taxi", "#E8C547",
                          [("Taxi yellow",), ("cream", "Cream", "#FFF1C9"), ("mint", "Mint", "#7CC9A2")], 0.95)


def delivery():
    return kenney_vehicle("van_delivery", "Delivery van", "delivery", "#F6B26B",
                          [("Apricot",), ("sky", "Sky", "#74B9E8"), ("mint", "Mint", "#7CC9A2"), ("rose", "Rose", "#EE8FB8")], 1.0)


def icecream():
    def extra(body, wheels):
        mat("cone", "#E0B070")
        mat("scoop_a", "#FFC8DC")
        mat("scoop_b", "#FFF3D8")
        mat("cherry", "#E5484D")
        mat("awning", "#FF9FB8")
        mn, mx = V.world_bounds([body], evaluated=False)
        top = mx.z
        cx = (mn.x + mx.x) / 2
        cy = mn.y + (mx.y - mn.y) * 0.55
        cb = Builder("roof_cone")
        cb.cyl(0.02, 0.75, at=(0, 0, 0.375), r2=0.36, mat="cone", seg=8)  # waffle cone, point down
        cb.sphere(0.4, at=(0, 0, 0.82), mat="scoop_a", seg=8, rings=5)
        cb.sphere(0.34, at=(0, 0, 1.2), mat="scoop_b", seg=8, rings=5)
        cb.sphere(0.07, at=(0, 0, 1.52), mat="cherry", seg=5, rings=3)
        cone = cb.build("roof_cone")
        cone.location = (cx, cy, top + 0.02)
        hb = Builder("hatch")
        half = (mx.x - mn.x) / 2
        zc = mn.z + (top - mn.z) * 0.58
        for sx in (1, -1):
            hb.box((0.05, 1.0, 0.62), at=(cx + sx * (half + 0.01), cy - 0.2, zc), mat="plate", smooth=False)
            hb.box((0.28, 1.12, 0.07), at=(cx + sx * (half + 0.12), cy - 0.2, zc + 0.38), mat="awning", smooth=False, rot=(0, sx * 18, 0))
        CL.merge_into(body, [hb.build("hatch")])

    return kenney_vehicle("van_icecream", "Ice-cream van", "van", "#9DE0C8",
                          [("Mint",), ("pink", "Strawberry", "#FFB3CB"), ("butter", "Lemon", "#FFE08A"), ("sky", "Blueberry", "#A9D3F7")], 0.95,
                          extra=extra, notes=["The cone on the roof is its own node (roof_cone): it can spin or bob."])


def bus():
    mat("paint", "#F2C94C")
    mat("roof", "#FFF9EE")
    mat("stripe", "#F5894A")
    mat("lit_window", "#CFE4F2", emissive=True, emit="#FFE3AE")
    mat("lit_headlight", "#FFF3C4", emissive=True, emit="#FFE9A8")
    mat("lit_taillight", "#F2575B", emissive=True, emit="#FF4B4B")
    mat("trim", "#4A4D5A")
    mat("door", "#8FB4CC")
    L, W, H = 7.4, 2.3, 2.6
    z0 = 0.42
    b = Builder("body")
    b.box((W, L, H * 0.72), at=(0, 0, z0 + H * 0.36), mat="paint", bevel=0.18)
    b.box((W - 0.06, L - 0.06, H * 0.2), at=(0, 0, z0 + H * 0.72 + H * 0.05), mat="roof", bevel=0.14)
    b.box((W + 0.02, L - 0.1, 0.22), at=(0, 0, z0 + H * 0.28), mat="stripe", smooth=False)
    for sx in (1, -1):
        b.box((0.04, L - 1.9, 0.78), at=(sx * (W / 2), 0.35, z0 + H * 0.56), mat="lit_window", smooth=False)
        if sx == 1:
            b.box((0.04, 0.95, 1.3), at=(sx * (W / 2), -L / 2 + 0.95, z0 + H * 0.4), mat="door", smooth=False)
        b.box((0.3, 0.16, 0.22), at=(sx * (W / 2 - 0.45), -L / 2 - 0.02, z0 + 0.45), mat="lit_headlight", smooth=False)
        b.box((0.3, 0.12, 0.2), at=(sx * (W / 2 - 0.45), L / 2 + 0.02, z0 + 0.45), mat="lit_taillight", smooth=False)
    b.box((W - 0.5, 0.05, 0.85), at=(0, -L / 2 - 0.005, z0 + H * 0.56), mat="lit_window", smooth=False)
    b.box((W - 0.9, 0.05, 0.6), at=(0, L / 2 + 0.005, z0 + H * 0.56), mat="lit_window", smooth=False)
    b.box((W - 0.3, 0.2, 0.25), at=(0, -L / 2 - 0.04, z0 + 0.2), mat="trim", smooth=False)
    body = b.build("body")
    wheels = {}
    spots = {"wheel_fl": (1, -2.4), "wheel_fr": (-1, -2.4), "wheel_rl": (1, 2.3), "wheel_rr": (-1, 2.3)}
    for nm, (x, y) in spots.items():
        w = import_flat("wheel-default", "#F2C94C")[0]
        w.data.transform(Matrix.Scale(1.9, 4))
        decimate(w, 90)
        if x < 0:
            w.data.transform(Matrix.Rotation(math.pi, 4, "Z"))
        wmn, wmx = V.world_bounds([w], evaluated=False)
        w.location = (x * (W / 2 - 0.1), y, (wmx.z - wmn.z) / 2)
        w.name = w.data.name = nm
        wheels[nm] = w
    V.bake_ao()
    wheel_clips(body, wheels, 540.0, 0.02)
    wmn, wmx = V.world_bounds([wheels["wheel_fl"]], evaluated=False)
    a = vehicle_actor("bus", "Bus", 1.08, body, wheels, (wmx.z - wmn.z) / 2,
                      [("School yellow",), ("sky", "Sky", "#74B9E8"), ("mint", "Mint", "#7CC9A2"), ("coral", "Coral", "#F28B82")],
                      {"license": "Crew-Original", "packs": [], "derived": False, "original": True},
                      ["Body built in Blender (Crew-Original); the four wheels are the Kenney Car Kit wheel (CC0, https://kenney.nl/assets/car-kit), recoloured and decimated."])
    a.variants[1]["materials"]["stripe"] = "#FFF9EE"
    a.variants[2]["materials"]["stripe"] = "#FFF9EE"
    a.variants[3]["materials"]["stripe"] = "#FFF9EE"
    return a


BUILDERS = {
    "car_sedan": sedan,
    "car_sports": sports,
    "car_suv": suv,
    "car_taxi": taxi,
    "van_delivery": delivery,
    "van_icecream": icecream,
    "bus": bus,
}
V.run(BUILDERS, WORK, ONLY)
