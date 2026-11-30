"""arch_build.py: architecture kit recipes -> one GLB per module (the same contract as station_build.py).

blender -b --factory-startup -P tools/blender/arch_build.py -- job.json

job = { "report", "outdir": "work/01_arch", "root": "<repo root>",
        "sets": ["interior", ...]      # optional filter (default: every registered module)
        "only": ["interior/s200", ...] # optional filter by global id
      }

Every recipe in tools/blender/architecture/*.py is imported (they register themselves with `@arch.module`), then each
selected module is built at its FINAL frame (no re-centring, see arch.py), converted from three.js axes to Blender, given
flat-colour materials (alpha for glass, emission for the night lights), anchor empties, optional nested nodes (doors, the
elevator cab), and exported as <outdir>/<set>__<id>.glb. The report carries what the def needs: the authored bounding box,
size, triangles, materials (colour, alpha, emission), nodes, anchors, sockets and free-form lists.
"""
import importlib.util
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "architecture"))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import arch  # noqa: E402
import common as C  # noqa: E402
import kit  # noqa: E402

ARCH_DIR = os.path.join(HERE, "architecture")
RECIPE_FILES = ["interior", "vertical", "pool", "cottage", "house", "villa", "street", "tower", "skyscraper", "night", "castle"]


def load_recipes():
    for name in RECIPE_FILES:
        path = os.path.join(ARCH_DIR, name + ".py")
        if not os.path.exists(path):
            continue
        spec = importlib.util.spec_from_file_location("arch_recipe_" + name, path)
        mod = importlib.util.module_from_spec(spec)
        sys.modules["arch_recipe_" + name] = mod
        spec.loader.exec_module(mod)
    return arch.REGISTRY


def bbox3(bms):
    pts = [v.co for bm in bms for v in bm.verts]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def make_arch_material(name, hex_color, emission=None, alpha=None):
    mat = C.make_material(name, hex_color, emission=emission)
    if alpha is not None:
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Alpha"].default_value = alpha
        mat.surface_render_method = "BLENDED"
        mat.diffuse_color = (mat.diffuse_color[0], mat.diffuse_color[1], mat.diffuse_color[2], alpha)
    return mat


def build_module(job, spec):
    """Build one registered module into the current (reset) scene. Returns (builder, report dict)."""
    C.reset()
    b = arch.ArchBuilder(spec.gid, job)
    spec.fn(b)
    if not b.anchors:
        b.anchor("base", 0, 0, 0, virtual=True)
    if not b.sockets:
        raise RuntimeError("%s defines no sockets" % spec.gid)
    if not b.bms:
        raise RuntimeError("%s drew no geometry" % spec.gid)
    mn, mx = bbox3(b.bms.values())
    res = {"notes": [], "authored_bbox": [[round(v, 4) for v in mn], [round(v, 4) for v in mx]]}

    mats = {}
    for name in b.mat_names:
        mats[name] = make_arch_material(name, b.mat_hex[name], emission=b.mat_emit.get(name), alpha=b.mat_alpha.get(name))

    objs = {}
    nodes = []
    for node, bm in b.bms.items():
        if node is None:
            origin = Vector((0.0, 0.0, 0.0))
        else:
            nodes.append(node)
            if node in b.node_origin:
                origin = b.node_origin[node]
            else:
                a, z = bbox3([bm])
                origin = (a + z) / 2
            bmesh.ops.transform(bm, matrix=Matrix.Translation(-origin), verts=bm.verts)
        bmesh.ops.transform(bm, matrix=kit.TO_BLENDER, verts=bm.verts)
        used = sorted({f.material_index for f in bm.faces})
        remap = {g: i for i, g in enumerate(used)}
        for f in bm.faces:
            f.material_index = remap[f.material_index]
        me = bpy.data.meshes.new(spec.id if node is None else node)
        bm.to_mesh(me)
        bm.free()
        for g in used:
            me.materials.append(mats[b.mat_names[g]])
        ob = bpy.data.objects.new(spec.id if node is None else node, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = kit.TO_BLENDER @ origin
        objs[node] = ob
    bpy.context.view_layer.update()
    # nested nodes (the elevator cab's doors): parent keeping the world transform
    for child, parent in b.nest_of.items():
        co, po = objs[child], objs[parent]
        co.parent = po
        co.matrix_parent_inverse = po.matrix_world.inverted()
    all_meshes = list(objs.values())
    bpy.context.view_layer.update()

    # anchors: empties (named like the anchor) + report entries (three axes, yaw in radians)
    placed = {}
    for name, a in b.anchors.items():
        if a.get("virtual"):  # def-only anchor (no empty in the GLB)
            placed[name] = {"x": round(a["x"], 4), "y": round(a["y"], 4), "z": round(a["z"], 4), "yaw": round(math.radians(a.get("yaw", 0)), 4)}
        else:
            e = C.add_empty(name, C.t3(a["x"], a["y"], a["z"]), a.get("yaw", 0))
            placed[name] = C.anchor_to_three(e)
        for k, v in a.items():
            if k not in ("x", "y", "z", "yaw"):
                placed[name][k] = v
    res["anchors"] = placed
    res["sockets"] = b.sockets
    res["lists"] = b.lists
    res["meta"] = b.meta
    res["tris"] = sum(C.tri_count(o) for o in all_meshes)
    res["tri_groups"] = dict(sorted(b.groups.items(), key=lambda kv: -kv[1]))
    res["nodes"] = sorted(nodes)
    used = sorted({m.name for o in all_meshes for m in C.mesh_materials(o)})
    res["materials"] = used
    res["flat_materials"] = sorted([[n, b.mat_hex[n]] for n in used])
    res["emissive"] = sorted(n for n in b.mat_emit if n in used)
    res["alpha"] = {k: v for k, v in b.mat_alpha.items() if k in used}
    res["bbox"] = {"min": [round(v, 4) for v in mn], "max": [round(v, 4) for v in mx]}
    res["size"] = {"w": round(mx.x - mn.x, 4), "h": round(mx.y - mn.y, 4), "d": round(mx.z - mn.z, 4)}
    res["kind"] = spec.kind
    res["set"] = spec.set
    res["id"] = spec.id
    res["cls"] = spec.cls
    res["lod"] = spec.lod
    res["ground"] = spec.ground
    res["ao"] = spec.ao
    res["desc"] = spec.desc
    res["tags"] = list(spec.tags)
    res["footprint"] = spec.footprint
    res["footprint_from"] = spec.footprint_from
    out = os.path.join(job["outdir"], "%s__%s.glb" % (spec.set, spec.id))
    res["bytes"] = C.export_glb(out, C.scene_objects_for_export())
    res["file"] = out
    return b, res


def selected(reg, job):
    sets = set(job.get("sets") or [])
    only = set(job.get("only") or [])
    out = []
    for gid, spec in reg.items():
        if only and gid not in only:
            continue
        if sets and spec.set not in sets:
            continue
        out.append(spec)
    return out


if __name__ == "__main__":
    job = C.load_job()
    os.makedirs(job["outdir"], exist_ok=True)
    reg = load_recipes()
    specs = selected(reg, job)
    items = [{"id": s.gid} for s in specs]
    by = {s.gid: s for s in specs}
    C.run_items(job, "arch_build", items, lambda it: build_module(job, by[it["id"]])[1])
