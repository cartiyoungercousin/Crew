"""kit_import.py: raw kit model(s) -> a normalised, game-ready item GLB (before AO / LODs / variants).

blender -b --factory-startup -P tools/blender/kit_import.py -- job.json

job = {
  "report": "report.json", "outdir": "work/01_import", "root": "<repo root>",
  "packs": { "<pack id>": { "dir": "<folder of the raw models>", "ext": ".glb", "scale": 1.0,
                            "grade": {"sat": 0.85, "lift": 0.04} } },     # the per-pack unit-scale table
  "items": [ <item>, ... ]
}
item = {
  "id": "chairCushion",
  # one source model ...
  "pack": "furniture", "model": "chairCushion",
  # ... or a kit-bash recipe (several parts and procedural primitives, see below)
  "parts": [ part, ... ],
  "scale": 1.0,                  # multiplier on the pack scale (when there is no `fit`)
  "fit": {"h": 0.9},             # target size in metres (w = x, h = up, d = front-back); one key = uniform
  "yaw": 0,                      # degrees about the up axis, applied to the model before pivoting
  "recolor": {"carpet": "#8FA9C4"},   # base-colour overrides by material name (single models)
  "anchors": { "seat": {"x": 0, "y": 0.45, "z": 0, "yaw": 0}, ... },   # final item frame, three.js axes, yaw degrees
  "interact": true | false | {"x","z","yaw"},   # default: a stand-in-front spot 0.45 m past the front edge
  "seat": "on" | "front" | {x,y,z,yaw},         # seat anchor: on the item (chairs, sofas) or where the sitter goes (desks)
  "pivot": "back"                # wall items: origin at the back-bottom-centre instead of the bottom-centre
}
part = { "model": "table", "pack": "furniture", "fit": {...}, "scale": 1, "yaw": 0, "tilt": 0, "at": [x, y, z],
         "node": "balls", "recolor": {"wood": {"name": "felt", "color": "#3E8E6A"}} }
     | { "prim": "box|rounded_box|cylinder|cone|sphere|torus", "size": [w, h, d], "at": [x, y, z],
         "yaw": 0, "tilt": 0, "mat": "felt", "color": "#3E8E6A", "emissive": "#FFFFFF", "node": "ball_0" }
`at` is where the part's bottom-centre goes in the item frame (three.js axes: x right, y up, z toward the
viewer = the front of the item). `node` keeps a part (or several parts sharing a name) as its own mesh node with its
origin at its centre, so the game can move or spin it (pool balls, wheels); parts without `node` merge into the
item's one body mesh. Single models are pivoted to their bottom-centre; kit-bashes keep the frame they were authored
in (so anchors stay where the recipe put them) and only sit on y = 0.

Each item exports <outdir>/<id>.glb with: the body mesh (materials merged by name, UVs dropped when untextured), any
`node` meshes, and empties for every anchor (`seat`, `screen`, `board`, `interact`, `lamp`, `activity_*`).
The report carries dims, the grid-snapped footprint, triangle count, anchors and materials.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import common as C  # noqa: E402

GRADED = set()


def grade_images(ob, grade):
    """Pastel grade for textured packs: desaturate a little and lift toward cream (once per image)."""
    import numpy as np

    for slot in ob.material_slots:
        mat = slot.material
        if not (mat and mat.use_nodes):
            continue
        for n in mat.node_tree.nodes:
            if n.type != "TEX_IMAGE" or not n.image or n.image.name in GRADED:
                continue
            img = n.image
            GRADED.add(img.name)
            px = np.array(img.pixels[:], dtype=np.float32).reshape(-1, 4)
            rgb = px[:, :3]
            lum = (rgb * np.array([0.299, 0.587, 0.114], dtype=np.float32)).sum(axis=1, keepdims=True)
            rgb = lum + (rgb - lum) * grade["sat"]
            rgb = rgb * (1.0 - grade["lift"]) + np.array([0.98, 0.95, 0.90], dtype=np.float32) * grade["lift"]
            px[:, :3] = np.clip(rgb, 0.0, 1.0)
            img.pixels = px.ravel().tolist()
            img.pack()


def _recolor(ob, spec):
    """Base-colour overrides on an imported part; {mat: '#hex'} or {mat: {name, color}}."""
    if not spec:
        return
    for slot in ob.material_slots:
        mat = slot.material
        if not mat:
            continue
        key = C.stem(mat.name)
        if key not in spec:
            continue
        val = spec[key]
        color = val if isinstance(val, str) else val["color"]
        m2 = mat.copy()
        m2.name = val["name"] if not isinstance(val, str) else "%s_%s" % (key, color.lstrip("#").upper())
        C.set_base_color(m2, C.hex_to_linear(color))
        slot.material = m2


def _pack_path(job, pack_id, model):
    pack = job["packs"][pack_id]
    base = os.path.join(job["root"], pack["dir"]) if not os.path.isabs(pack["dir"]) else pack["dir"]
    path = os.path.join(base, model + pack.get("ext", ".glb"))
    if not os.path.exists(path):
        raise FileNotFoundError(path)
    return path, float(pack.get("scale", 1.0))


def _import_single(job, spec, pack_id, model):
    """Import one source model and merge it to a single mesh object (not yet scaled)."""
    path, pack_scale = _pack_path(job, pack_id, model)
    ms = C.import_model(path)
    for o in ms:
        _recolor(o, spec.get("recolor"))
    ob = C.join(ms, spec.get("name", model))
    C.merge_materials(ob)
    C.strip_extras(ob)
    grade = job["packs"][pack_id].get("grade")
    if grade:
        grade_images(ob, grade)
    return ob, pack_scale


def _scale_and_orient(ob, spec, pack_scale):
    mn, mx = C.bounds(ob)
    sx, sy, sz = C.fit_factors(mx - mn, spec.get("fit"), pack_scale * float(spec.get("scale", 1.0)))
    C.apply_scale(ob, sx, sy, sz)
    C.rotate_z(ob, spec.get("yaw", 0))
    C.rotate_x(ob, spec.get("tilt", 0))


def _place_part(ob, at):
    """Move a part so its bottom-centre sits at `at` (three.js axes)."""
    mn, mx = C.bounds(ob)
    centre = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    C.translate_verts(ob, -centre + C.t3(*at))


def _build_parts(job, item):
    """Kit-bash: build every part; returns [(part, object)]."""
    built = []
    for i, part in enumerate(item["parts"]):
        name = part.get("name", "%s_p%d" % (item["id"], i))
        if "prim" in part:
            w, h, d = part["size"]
            mat = C.make_material(
                part.get("mat", "prim_" + part["color"].lstrip("#")),
                part["color"],
                roughness=part.get("rough", 1.0),
                metallic=part.get("metal", 0.0),
                emission=part.get("emissive"),
            )
            ob = C.make_primitive(part["prim"], (w, d, h), mat, name=name, segments=part.get("segments", 16))
            C.rotate_z(ob, part.get("yaw", 0))
            C.rotate_x(ob, part.get("tilt", 0))
        else:
            ob, pack_scale = _import_single(job, part, part.get("pack", item.get("pack")), part["model"])
            ob.name = name
            _scale_and_orient(ob, part, pack_scale)
        _place_part(ob, part.get("at", [0, 0, 0]))
        built.append((part, ob))
    return built


def _group_nodes(item_id, built):
    """Join the parts without a `node` into the body; each named node becomes its own mesh with a centred origin."""
    body_parts = [ob for part, ob in built if not part.get("node")]
    nodes = {}
    for part, ob in built:
        if part.get("node"):
            nodes.setdefault(part["node"], []).append(ob)
    body = C.join(body_parts, item_id)
    C.merge_materials(body)
    C.strip_extras(body)
    out = [body]
    for name, obs in nodes.items():
        o = C.join(obs, name)
        C.merge_materials(o)
        C.strip_extras(o)
        mn, mx = C.bounds(o)
        centre = (mn + mx) / 2
        C.translate_verts(o, -centre)
        o.location = centre
        out.append(o)
    return body, out, sorted(nodes)


def _anchor_default(spec_value, default):
    if spec_value is True:
        return default
    return spec_value


def process(job, item):
    C.reset()
    GRADED.clear()
    res = {"notes": []}
    if "parts" in item:
        built = _build_parts(job, item)
        body, all_meshes, nodes = _group_nodes(item["id"], built)
        res["kitbash"] = [p.get("model") or p["prim"] for p, _ in built]
        res["nodes"] = nodes
        mn, mx = C.union_bounds(all_meshes)
        floor_shift = Vector((0, 0, -mn.z))  # sit on the floor; keep x/z as authored
        for o in all_meshes:
            if o is body:
                C.translate_verts(o, floor_shift)
            else:
                o.location = o.location + floor_shift
        mn, mx = C.union_bounds(all_meshes)
    else:
        body, pack_scale = _import_single(job, item, item["pack"], item["model"])
        body.name = item["id"]
        _scale_and_orient(body, item, pack_scale)
        all_meshes = [body]
        mn, mx = C.bounds(body)
        pivot = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
        if item.get("pivot") == "back":
            pivot = Vector(((mn.x + mx.x) / 2, mx.y, mn.z))  # back = three -z = Blender +y
        C.translate_verts(body, -pivot)
        mn, mx = C.bounds(body)
    body.data.name = item["id"]
    body.location = body.location if "parts" in item else (0, 0, 0)

    dims = mx - mn  # Blender: x width, y depth, z height
    w, d, h = dims.x, dims.y, dims.z
    cx, cz = (mn.x + mx.x) / 2, -(mn.y + mx.y) / 2  # centre in three.js x/z
    res["dims"] = {"w": round(w, 3), "h": round(h, 3), "d": round(d, 3)}
    res["footprint"] = {"w": C.snap_up(w), "d": C.snap_up(d), "dx": round(cx, 3) + 0.0, "dz": round(cz, 3) + 0.0}
    res["measured"] = {"w": round(w, 3), "d": round(d, 3)}

    # anchors (empties)
    anchors = {k: dict(v) for k, v in item.get("anchors", {}).items()}
    front = -mn.y  # three +z extent of the geometry (Blender -Y)
    inter = item.get("interact", True)
    if inter and "interact" not in anchors:
        anchors["interact"] = (
            {"x": cx, "y": 0, "z": front + 0.45, "yaw": 180}
            if inter is True
            else {"x": inter["x"], "y": 0, "z": inter["z"], "yaw": inter.get("yaw", 180)}
        )
    seat = item.get("seat")
    if seat and "seat" not in anchors:
        if seat == "front":
            anchors["seat"] = {"x": cx, "y": 0, "z": front + 0.45, "yaw": 180}
        elif seat == "on":
            anchors["seat"] = {"x": cx, "y": round(min(0.5, h * 0.5), 3), "z": cz, "yaw": 0}
        else:
            anchors["seat"] = dict(seat)
    placed = {}
    for name, a in anchors.items():
        e = C.add_empty(name, C.t3(a.get("x", 0), a.get("y", 0), a.get("z", 0)), a.get("yaw", 0))
        placed[name] = C.anchor_to_three(e)
        for extra in ("w", "h"):
            if extra in a:
                placed[name][extra] = a[extra]
    res["anchors"] = placed

    res["tris"] = sum(C.tri_count(o) for o in all_meshes)
    res["materials"] = sorted({m.name for o in all_meshes for m in C.mesh_materials(o)})
    res["flat_materials"] = sorted(
        {m.name: C.linear_to_hex(C.base_color(m)) for o in all_meshes for m in C.mesh_materials(o) if not C.has_image_texture(m)}.items()
    )
    res["textures"] = C.image_sizes()
    res["uv"] = len(body.data.uv_layers)
    out = os.path.join(job["outdir"], item["id"] + ".glb")
    res["bytes"] = C.export_glb(out, C.scene_objects_for_export())
    res["file"] = out
    return res


job = C.load_job()
os.makedirs(job["outdir"], exist_ok=True)
C.run_items(job, "kit_import", job["items"], lambda it: process(job, it))
