"""vehicle_prep.py: a Kenney car -> a garage-ready GLB with named wheels and a door anchor.

blender -b --factory-startup -P tools/blender/vehicle_prep.py -- job.json

job = { "report", "outdir": "work/01_import", "root": "<repo root>",
        "packs": { "car": { "dir": "...", "ext": ".glb", "scale": 1.4 } },
        "items": [ { "id": "sedan", "pack": "car", "model": "sedan", "fit": {"w": 2.0}, "recolor": {...} } ] }

Same normalisation as kit_import.py (unit scale, bottom-centre pivot, footprint snapped to 0.25) but the car is NOT
joined into one mesh: the wheels stay separate nodes so the garage can spin and bounce them:
  nodes   body, wheel_fl, wheel_fr, wheel_rl, wheel_rr   (each wheel's origin is its own centre, so rotating the
                                                          node spins it in place)
  empties door  (where the avatar stands to get in: the driver's side, facing the car), seat (inside), interact
Front of the car is +z (three.js), like the rest of the kit. Output goes where kit_import writes, so the next stages
(lod, bake_ao, recolor) treat a car like any other item.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import common as C  # noqa: E402

WHEEL_NAMES = {
    "wheel-front-left": "wheel_fl",
    "wheel-front-right": "wheel_fr",
    "wheel-back-left": "wheel_rl",
    "wheel-back-right": "wheel_rr",
    "wheel-rear-left": "wheel_rl",
    "wheel-rear-right": "wheel_rr",
}


def process(job, item):
    C.reset()
    pack = job["packs"][item["pack"]]
    base = pack["dir"] if os.path.isabs(pack["dir"]) else os.path.join(job["root"], pack["dir"])
    path = os.path.join(base, item["model"] + pack.get("ext", ".glb"))
    ms = C.import_model(path)
    named = {}
    for o in ms:
        key = o.name.split(".")[0]
        named[key] = o
    wheels = {WHEEL_NAMES[k]: o for k, o in named.items() if k in WHEEL_NAMES}
    if len(wheels) != 4:
        raise RuntimeError("expected 4 wheel meshes, found %s in %s" % (sorted(named), item["model"]))
    bodies = [o for k, o in named.items() if k not in WHEEL_NAMES]
    for o in bodies:
        C.merge_materials(o)
    body = C.join(bodies, "body")
    C.strip_extras(body)
    for o in wheels.values():
        C.strip_extras(o)
    parts = [body] + list(wheels.values())
    # recolour (shared colormap material: only flat-colour recolours make sense; usually none)
    mn, mx = C.union_bounds(parts)
    sx, sy, sz = C.fit_factors(mx - mn, item.get("fit"), float(pack.get("scale", 1.0)) * float(item.get("scale", 1.0)))
    for o in parts:
        o.scale = (sx, sy, sz)
    C.select_only(parts)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mn, mx = C.union_bounds(parts)
    pivot = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    for o in parts:
        C.translate_verts(o, -pivot)
    mn, mx = C.union_bounds(parts)
    # wheels spin around their own centre: move each origin to the bounds centre without moving the
    # geometry
    for name, o in wheels.items():
        wmn, wmx = C.bounds(o)
        centre = (wmn + wmx) / 2
        C.translate_verts(o, -centre)
        o.location = centre
    for name, o in wheels.items():
        o.name = name
        o.data.name = name
    body.name = "body"
    body.data.name = "%s_body" % item["id"]
    dims = mx - mn
    w, d, h = dims.x, dims.y, dims.z
    front = -mn.y
    left = mn.x  # driver's side (-x) edge
    anchors = {
        "door": {"x": left - 0.55, "y": 0.0, "z": 0.1, "yaw": 90},
        "seat": {"x": left * 0.45, "y": h * 0.35, "z": 0.2, "yaw": 0},
        "interact": {"x": left - 0.55, "y": 0.0, "z": 0.1, "yaw": 90},
    }
    placed = {}
    for name, a in anchors.items():
        e = C.add_empty(name, C.t3(a["x"], a["y"], a["z"]), a["yaw"])
        placed[name] = C.anchor_to_three(e)
    res = {
        "dims": {"w": round(w, 3), "h": round(h, 3), "d": round(d, 3)},
        "footprint": {"w": C.snap_up(w), "d": C.snap_up(d), "dx": 0.0, "dz": 0.0},
        "anchors": placed,
        "wheels": sorted(wheels),
        "tris": sum(C.tri_count(o) for o in parts),
        "materials": sorted({m.name for o in parts for m in C.mesh_materials(o)}),
        "textures": C.image_sizes(),
        "front_z": round(front, 3),
    }
    out = os.path.join(job["outdir"], item["id"] + ".glb")
    res["bytes"] = C.export_glb(out, C.scene_objects_for_export())
    res["file"] = out
    return res


job = C.load_job()
os.makedirs(job["outdir"], exist_ok=True)
C.run_items(job, "vehicle_prep", job["items"], lambda it: process(job, it))
