"""recolor.py: colour options as glTF KHR_materials_variants, from palette tokens.

blender -b --factory-startup -P tools/blender/recolor.py -- job.json

job = { "report", "indir": "work/03_ao", "outdir": "work/04_variants", "palette": "tools/blender/palette.json",
        "items": [ { "id": "loungeSofa",
                     "variants": [ { "id": "sky", "name": "Sky", "colors": { "carpet": "sky" } } ] } ] }

`colors` maps a material name in the model to a palette token (or a #RRGGBB value). The output GLB has ONE file per
item: variant 0 is "default" (the model's own materials, what a placed item with `variant: null` shows), then one
variant per entry. Each variant clones only the materials it changes; primitives whose material is not changed map to
the original. This script patches the GLB's JSON chunk directly (no scene work), so it needs nothing from bpy and it
leaves the binary chunk and vertex colours untouched. Items without variants are copied through. The report lists each
variant's swatch (the hex of the first colour it sets) for the catalog.
"""
import json
import os
import shutil
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

JSON_CHUNK = 0x4E4F534A
BIN_CHUNK = 0x004E4942


def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, version, _length = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError("not a glb: " + path)
    off, doc, extra = 12, None, []
    while off < len(data):
        clen, ctype = struct.unpack_from("<II", data, off)
        body = data[off + 8 : off + 8 + clen]
        if ctype == JSON_CHUNK:
            doc = json.loads(body.decode("utf-8"))
        else:
            extra.append((ctype, body))
        off += 8 + clen
    return doc, extra


def write_glb(path, doc, chunks):
    js = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    body = struct.pack("<II", len(js), JSON_CHUNK) + js
    for ctype, payload in chunks:
        pad = b"\x00" * ((4 - len(payload) % 4) % 4)
        body += struct.pack("<II", len(payload) + len(pad), ctype) + payload + pad
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body)


def resolve(palette, value):
    if value.startswith("#"):
        return value.upper()
    if value not in palette:
        raise KeyError("unknown palette token %r" % value)
    return palette[value].upper()


def add_variants(doc, variants, palette):
    mats = doc.get("materials", [])
    by_name = {m.get("name"): i for i, m in enumerate(mats)}
    names = ["default"] + [v["id"] for v in variants]
    clones = []  # per variant: {orig material index: clone index}
    swatches = []
    for v in variants:
        mapping, first = {}, None
        for mat_name, color in v["colors"].items():
            if mat_name not in by_name:
                raise KeyError("material %r not in the model (has %s)" % (mat_name, sorted(by_name)))
            idx = by_name[mat_name]
            hexv = resolve(palette, color)
            first = first or hexv
            clone = json.loads(json.dumps(mats[idx]))
            pbr = clone.setdefault("pbrMetallicRoughness", {})
            if "baseColorTexture" in pbr:
                raise ValueError("material %r is textured; variants recolour flat materials only" % mat_name)
            lin = C.hex_to_linear(hexv)
            alpha = (pbr.get("baseColorFactor") or [1, 1, 1, 1])[3]
            pbr["baseColorFactor"] = [round(lin[0], 5), round(lin[1], 5), round(lin[2], 5), alpha]
            clone["name"] = "%s_%s" % (mat_name, v["id"])
            mats.append(clone)
            mapping[idx] = len(mats) - 1
        clones.append(mapping)
        swatches.append(first)
    doc["extensions"] = doc.get("extensions", {})
    doc["extensions"]["KHR_materials_variants"] = {"variants": [{"name": n} for n in names]}
    used = doc.setdefault("extensionsUsed", [])
    if "KHR_materials_variants" not in used:
        used.append("KHR_materials_variants")
    touched = 0
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            m = prim.get("material")
            if m is None:
                continue
            if not any(m in c for c in clones):
                continue
            mappings = [{"material": m, "variants": [0]}]
            for i, c in enumerate(clones, start=1):
                mappings.append({"material": c.get(m, m), "variants": [i]})
            prim.setdefault("extensions", {})["KHR_materials_variants"] = {"mappings": mappings}
            touched += 1
    return swatches, touched


def process(job, palette, item):
    src = os.path.join(job["indir"], item["id"] + ".glb")
    dst = os.path.join(job["outdir"], item["id"] + ".glb")
    variants = item.get("variants") or []
    # LOD files ride along unchanged (variants apply to the main model only)
    for lv in (1, 2):
        s = os.path.join(job["indir"], "%s.lod%d.glb" % (item["id"], lv))
        if os.path.exists(s):
            shutil.copyfile(s, os.path.join(job["outdir"], os.path.basename(s)))
    if not variants:
        shutil.copyfile(src, dst)
        return {"variants": []}
    doc, chunks = read_glb(src)
    swatches, touched = add_variants(doc, variants, palette)
    write_glb(dst, doc, chunks)
    return {
        "variants": [{"id": v["id"], "name": v["name"], "swatch": s} for v, s in zip(variants, swatches)],
        "primitives_mapped": touched,
        "bytes": os.path.getsize(dst),
    }


job = C.load_job()
os.makedirs(job["outdir"], exist_ok=True)
with open(job["palette"], encoding="utf-8") as f:
    PALETTE = json.load(f)["tokens"]
C.run_items(job, "recolor", job["items"], lambda it: process(job, PALETTE, it))
