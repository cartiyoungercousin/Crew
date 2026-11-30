"""preview.py: build station recipes and render them from several sides (a dev loop, not part of the pipeline).

blender -b --factory-startup -P tools/blender/stations/preview.py -- job.json

job = { "report": "r.json", "outdir": "<png dir>", "glbdir": "<glb dir>", "root": "<repo root>", "packs": {...},
        "size": 640, "items": [ { "id": "poolTable", "script": "pool_table", "views": [0, 90, 180, 270] } ] }

Builds each item exactly like station_build.py (no AO bake, no optimisation), then renders it with the
catalogue's toon rig (thumbnails.py) turned by each view angle (degrees about the up axis; 0 = the item's front
toward the camera's right). Output: <outdir>/<id>_<view>.png. Prints triangles and per-group triangle counts.
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "stations"))
import common as C  # noqa: E402
import station_build as SB  # noqa: E402
import thumbnails as T  # noqa: E402


def main():
    job = C.load_job()
    os.makedirs(job["outdir"], exist_ok=True)
    os.makedirs(job["glbdir"], exist_ok=True)
    built = {}
    for it in job["items"]:
        sub = dict(job)
        sub["outdir"] = job["glbdir"]
        res = SB.process(sub, it)
        built[it["id"]] = res
        print("BUILT %s tris=%d dims=%s materials=%d bbox=%s groups=%s" % (it["id"], res["tris"], res["dims"], len(res["materials"]), res["authored_bbox"], res["tri_groups"]))
    C.reset()
    sc, cam, _key = T.setup_scene(int(job.get("size", 640)))
    out = {}
    for it in job["items"]:
        res = built[it["id"]]
        mats = dict(res["flat_materials"])
        for v in it.get("views", [0]):
            item = {"id": "%s_%d" % (it["id"], v), "glb": res["file"], "materials": mats, "yaw": math.radians(v)}
            out[item["id"]] = T.render_item(item, sc, cam, int(job.get("size", 640)), job["outdir"])
    import json

    with open(job["report"], "w", encoding="utf-8") as f:
        json.dump({"built": {k: {"tris": v["tris"], "dims": v["dims"], "footprint": v["footprint"], "groups": v["tri_groups"], "anchors": v["anchors"]} for k, v in built.items()}, "renders": out}, f, indent=1)
    print("PREVIEW_DONE")


main()
