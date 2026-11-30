"""station_build.py: procedural hero stations -> a normalised item GLB (the same contract as kit_import.py).

blender -b --factory-startup -P tools/blender/station_build.py -- job.json

job = { "report", "outdir": "work/01_import", "root": "<repo root>", "packs": {...same table as kit_import...},
        "items": [ { "id": "poolTable", "script": "pool_table" , "interact": true | {x,z,yaw} | false } ] }

Each item runs tools/blender/stations/<script>.py, whose `build(b)` draws into a kit.Builder (see kit.py). This
runner then recentres the item on x/z, sits it on y = 0, converts to Blender axes, creates the mesh objects (the
body plus one per `node=` part), the flat-colour materials (emissive ones export as glTF emissive factors) and the
anchor empties, exports `<outdir>/<id>.glb` and writes the same report entries as kit_import.py, so lod / bake_ao /
recolor / validate / gltf-transform treat these items like every other one. Extra report keys:
  custom      every material name (all of them are authored here, so the def keeps the colours as written)
  emissive    the names of the glowing materials
  tri_groups  dev summary: triangles per `b.group(...)` label
Anchors named like a node (the arcade's `screen`) are not exported as empties: the mesh node IS the anchor.
"""
import importlib.util
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "stations"))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import common as C  # noqa: E402
import kit  # noqa: E402


def load_recipe(script):
    path = os.path.join(HERE, "stations", script + ".py")
    spec = importlib.util.spec_from_file_location("station_" + script, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def bbox3(bms, extra_nodes=()):
    pts = [v.co for bm in bms for v in bm.verts]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def process(job, item):
    C.reset()
    b = kit.Builder(item["id"], job)
    recipe = load_recipe(item["script"])
    recipe.build(b)
    if None not in b.bms:
        raise RuntimeError("recipe drew no body geometry")

    mn, mx = bbox3(b.bms.values())
    shift = Vector((-(mn.x + mx.x) / 2, -mn.y, -(mn.z + mx.z) / 2)) if b.center else Vector((0.0, -mn.y, 0.0))
    dims3 = mx - mn  # three axes: x width, y height, z depth
    res = {"notes": [], "kitbash": [item["script"]], "authored_bbox": [[round(v, 3) for v in mn], [round(v, 3) for v in mx]]}

    # ---- materials
    mats = {}
    for name in b.mat_names:
        mats[name] = C.make_material(name, b.mat_hex[name], emission=b.mat_emit.get(name))

    # ---- objects
    objs = {}
    nodes = []
    for node, bm in b.bms.items():
        bmesh.ops.transform(bm, matrix=Matrix.Translation(shift), verts=bm.verts)
        if node is None:
            origin = Vector((0.0, 0.0, 0.0))
        else:
            nodes.append(node)
            if node in b.node_origin:
                origin = b.node_origin[node] + shift
            else:
                a, z = bbox3([bm])
                origin = (a + z) / 2
            bmesh.ops.transform(bm, matrix=Matrix.Translation(-origin), verts=bm.verts)
        bmesh.ops.transform(bm, matrix=kit.TO_BLENDER, verts=bm.verts)
        used = sorted({f.material_index for f in bm.faces})
        remap = {g: i for i, g in enumerate(used)}
        for f in bm.faces:
            f.material_index = remap[f.material_index]
        me = bpy.data.meshes.new(item["id"] if node is None else node)
        bm.to_mesh(me)
        bm.free()
        for g in used:
            me.materials.append(mats[b.mat_names[g]])
        ob = bpy.data.objects.new(item["id"] if node is None else node, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = kit.TO_BLENDER @ origin
        objs[node] = ob
    all_meshes = list(objs.values())
    bpy.context.view_layer.update()  # matrix_world of the new node objects, for the measurements below

    # ---- measurements (Blender axes: x width, y depth, z height)
    mnb, mxb = C.union_bounds(all_meshes)
    dims = mxb - mnb
    w, d, h = dims.x, dims.y, dims.z
    cx, cz = (mnb.x + mxb.x) / 2, -(mnb.y + mxb.y) / 2
    res["dims"] = {"w": round(w, 3), "h": round(h, 3), "d": round(d, 3)}
    res["footprint"] = {"w": C.snap_up(w), "d": C.snap_up(d), "dx": round(cx, 3) + 0.0, "dz": round(cz, 3) + 0.0}
    res["measured"] = {"w": round(w, 3), "d": round(d, 3)}

    # ---- anchors
    anchors = {k: dict(v) for k, v in b.anchors.items()}
    front = -mnb.y
    inter = item.get("interact", True)
    if inter and "interact" not in anchors:
        anchors["interact"] = (
            {"x": cx, "y": 0, "z": front + 0.45, "yaw": 180}
            if inter is True
            else {"x": inter["x"], "y": 0, "z": inter["z"], "yaw": inter.get("yaw", 180)}
        )
    placed = {}
    for name, a in anchors.items():
        # recipe anchors are in the authored frame: move them with the item
        authored = name in b.anchors
        x = a.get("x", 0) + (shift.x if authored else 0)
        y = a.get("y", 0) + (shift.y if authored else 0)
        z = a.get("z", 0) + (shift.z if authored else 0)
        if name in b.bms:  # the mesh node is the anchor (the arcade's glowing `screen`)
            placed[name] = {"x": round(x, 4), "y": round(y, 4), "z": round(z, 4), "yaw": round(kit.rad(a.get("yaw", 0)), 4)}
        else:
            e = C.add_empty(name, C.t3(x, y, z), a.get("yaw", 0))
            placed[name] = C.anchor_to_three(e)
        for extra in ("w", "h"):
            if extra in a:
                placed[name][extra] = a[extra]
    res["anchors"] = placed

    res["tris"] = sum(C.tri_count(o) for o in all_meshes)
    res["tri_groups"] = dict(sorted(b.groups.items(), key=lambda kv: -kv[1]))
    res["nodes"] = sorted(nodes)
    res["materials"] = sorted(b.mat_names)
    res["flat_materials"] = sorted([[n, b.mat_hex[n]] for n in b.mat_names])
    res["custom"] = sorted(b.mat_names)
    res["emissive"] = sorted(b.mat_emit)
    res["textures"] = {}
    res["uv"] = 0
    out = os.path.join(job["outdir"], item["id"] + ".glb")
    res["bytes"] = C.export_glb(out, C.scene_objects_for_export())
    res["file"] = out
    return res


if __name__ == "__main__":
    job = C.load_job()
    os.makedirs(job["outdir"], exist_ok=True)
    C.run_items(job, "station_build", job["items"], lambda it: process(job, it))
