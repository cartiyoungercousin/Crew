"""lod.py: LOD1 (50 %) and LOD2 (20 %) for items over the triangle threshold (cars, nature). Everything else is skipped.

blender -b --factory-startup -P tools/blender/lod.py -- job.json

job = { "report", "indir": "<kit_import output>", "outdir": "work/02_lod", "threshold": 2000,
        "ratios": [0.5, 0.2], "items": [ {"id": "sedan"} ] }
Reads <indir>/<id>.glb. When the item has more triangles than `threshold`, writes <outdir>/<id>.lod1.glb and
<id>.lod2.glb (meshes only, no anchors; each mesh node is Decimate-collapsed separately so named parts such as
wheels survive). Smaller items are reported as skipped and get no LOD files.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402

import common as C  # noqa: E402


def import_item(path):
    bpy.ops.import_scene.gltf(filepath=path)
    return C.meshes()


def process(job, item):
    threshold = job.get("threshold", 2000)
    ratios = job.get("ratios", [0.5, 0.2])
    C.reset()
    ms = import_item(os.path.join(job["indir"], item["id"] + ".glb"))
    base = sum(C.tri_count(o) for o in ms)
    res = {"tris_lod0": base, "skipped": base <= threshold, "lods": []}
    if res["skipped"]:
        return res
    for level, ratio in enumerate(ratios, start=1):
        C.reset()
        ms = import_item(os.path.join(job["indir"], item["id"] + ".glb"))
        for e in C.empties():
            bpy.data.objects.remove(e)
        for ob in C.meshes():
            C.select_only([ob])
            md = ob.modifiers.new("lod", "DECIMATE")
            md.decimate_type = "COLLAPSE"
            md.ratio = ratio
            md.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier=md.name)
        tris = sum(C.tri_count(o) for o in C.meshes())
        out = os.path.join(job["outdir"], "%s.lod%d.glb" % (item["id"], level))
        size = C.export_glb(out, C.meshes())
        res["lods"].append({"level": level, "ratio": ratio, "tris": tris, "bytes": size, "file": out})
    return res


job = C.load_job()
os.makedirs(job["outdir"], exist_ok=True)
C.run_items(job, "lod", job["items"], lambda it: process(job, it))
