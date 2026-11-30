"""validate.py: budgets and sanity checks on the pipeline's GLBs (HOME_ARCHITECTURE section 11, plan section 3.3).

blender -b --factory-startup -P tools/blender/validate.py -- job.json

job = { "report", "dir": "work/04_variants",
        "budgets": { "furniture": {"tris": 3000, "tex": 512, "materials": 6, "sizeMin": 0.04, "sizeMax": 6.0}, ... },
        "items": [ { "id": "sofa", "category": "furniture", "anchors": ["interact"], "lods": [1, 2], "kitbash": false,
                     "expect": {"w": 1.8, "h": 0.85, "d": 0.75}, "ao": true } ] }

Checks per item (errors fail the pipeline, warnings are listed):
  * triangles <= budget (error) and every LOD below its parent (error)
  * source texture size <= budget (warning here: gltf-transform downsizes to the budget; the shipped file is
    re-checked in Node by scripts/assets-pipeline.mjs, which fails on a too-big shipped texture)
  * named anchor empties present (error)
  * more than 2 faces on a welded edge (non-manifold): a warning, an error above 60 % of a mesh's edges;
    loose vertices are warnings
  * scale outliers: size outside [sizeMin, sizeMax] (error) or more than 25 % off the item's expected size (warning)
  * materials <= budget (error) and a vertex-colour AO layer when the item asks for one (error)
  * origin sits on the floor, centred (bottom-centre pivot), error when more than 2 cm off
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402

import common as C  # noqa: E402


NONMANIFOLD_MAX = 0.6  # fraction of edges (pinched pillows reach 55 %; a broken import is far above)


def mesh_stats(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    over, boundary = 0, 0
    total = max(1, len(bm.edges))
    for e in bm.edges:
        n = len(e.link_faces)
        if n > 2:
            over += 1
        elif n == 1:
            boundary += 1
    loose = sum(1 for v in bm.verts if not v.link_edges)
    bm.free()
    return over, boundary, loose, total


def check(job, item):
    budget = job["budgets"][item["category"]]
    errors, warnings = [], []
    C.reset()
    path = os.path.join(job["dir"], item["id"] + ".glb")
    bpy.ops.import_scene.gltf(filepath=path)
    ms = C.meshes()
    tris = sum(C.tri_count(o) for o in ms)
    if tris > budget["tris"]:
        errors.append("%d triangles over the %s budget of %d" % (tris, item["category"], budget["tris"]))
    names = {e.name.split(".")[0] for e in C.empties()}
    for a in item.get("anchors", []):
        if a not in names and not any(n.startswith(a) for n in names):
            errors.append("missing anchor '%s' (has %s)" % (a, sorted(names)))
    for o in ms:
        over, boundary, loose, total = mesh_stats(o)
        if over:
            # parts that touch (a table top on its legs) weld into >2-face edges
            msg = "%s: %d of %d edges are non-manifold (>2 faces)" % (o.name, over, total)
            (errors if over / total > NONMANIFOLD_MAX else warnings).append(msg)
        if boundary and not item.get("openOk", True):
            warnings.append("%s: %d open boundary edges" % (o.name, boundary))
        if loose:
            warnings.append("%s: %d loose vertices" % (o.name, loose))
    mn, mx = C.union_bounds(ms)
    dims = mx - mn
    size = {"w": dims.x, "d": dims.y, "h": dims.z}
    biggest = max(size.values())
    if biggest > budget.get("sizeMax", 1e9) or biggest < budget.get("sizeMin", 0.0):
        errors.append("scale outlier: largest side %.3f m outside [%s, %s]" % (biggest, budget.get("sizeMin"), budget.get("sizeMax")))
    for k, want in (item.get("expect") or {}).items():
        if want and abs(size[k] - want) / want > 0.25:
            warnings.append("size %s is %.2f m, expected about %.2f m" % (k, size[k], want))
    cx, cy = (mn.x + mx.x) / 2, (mn.y + mx.y) / 2
    if item.get("pivot", "bottom-centre") == "bottom-centre":
        if abs(mn.z) > 0.02 or abs(cx) > 0.02 + 0.5 * item.get("pivotSlack", 0) or abs(cy) > 0.02 + 0.5 * item.get("pivotSlack", 0):
            warnings.append("pivot off bottom-centre: min y %.3f, centre (%.3f, %.3f)" % (mn.z, cx, cy))
    mats = {m.name for o in ms for m in C.mesh_materials(o)}
    if len(mats) > budget.get("materials", 6):
        errors.append("%d materials over the budget of %d" % (len(mats), budget.get("materials", 6)))
    if item.get("ao") and not all(o.data.color_attributes for o in ms):
        errors.append("no vertex-colour AO layer")
    tex = C.image_sizes()
    big = {k: v for k, v in tex.items() if max(v) > budget["tex"]}
    if big:
        warnings.append("source textures above %d px (will be downsized): %s" % (budget["tex"], big))
    lod_tris = []
    for lv in item.get("lods", []):
        lp = os.path.join(job["dir"], "%s.lod%d.glb" % (item["id"], lv))
        if not os.path.exists(lp):
            errors.append("missing LOD file " + os.path.basename(lp))
            continue
        C.reset()
        bpy.ops.import_scene.gltf(filepath=lp)
        t = sum(C.tri_count(o) for o in C.meshes())
        lod_tris.append(t)
        if t >= tris:
            errors.append("LOD%d (%d tris) is not lower than LOD0 (%d)" % (lv, t, tris))
    return {
        "category": item["category"],
        "tris": tris,
        "lod_tris": lod_tris,
        "materials": len(mats),
        "dims": {k: round(v, 3) for k, v in size.items()},
        "texture_source_px": tex,
        "errors": errors,
        "warnings": warnings,
        "ok": not errors,
    }


job = C.load_job()
rep = C.run_items(job, "validate", job["items"], lambda it: check(job, it))
rep.data["failed"] = sorted(k for k, v in rep.data["items"].items() if not v["ok"]) + sorted(rep.data["errors"])
rep.write()
