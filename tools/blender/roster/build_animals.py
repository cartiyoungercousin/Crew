"""build_animals.py: the pug (Quaternius Farm Animals, CC0) and the cat (Quaternius Animal Pack Vol.2, CC0) as roster characters.

blender -b --factory-startup -P tools/blender/roster/build_animals.py -- <workdir> [ids...]

Each animal keeps its own rig and its own clips (the pug: Idle, Walk, Run, Jump, Death; the cat: Idle, Walking) re-timed to
30 fps; the engine adds the rest procedurally (sitting at the desk, typing on a tiny laptop, head tilts, hops...). Bones are
renamed to one vocabulary so the runtime pose code is shared: root, hips, torso, neck, head, tail1..n and
leg<F|B><L|R>_<girdle|upper|lower|paw>. Models are normalised so the top of the head stands at 1 unit; `crew` extras on the
armature node carry the anchors the engine needs (mouth, back, head top, body length).
"""

import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import rlib as R  # noqa: E402
import farmlib as FL  # noqa: E402
import vcommon as V  # noqa: E402

args = V.args()
WORK = args[0] if args else os.path.join(V.ROOT, "work", "roster")
ONLY = [a for a in args[1:] if not a.startswith("--")]

FARM_SOURCE = {"license": "CC0-1.0", "packs": ["Quaternius Farm Animals"], "derived": True}
VOL2_SOURCE = {"license": "CC0-1.0", "packs": ["Quaternius Animal Pack Vol.2 (Animated Animales Low Poly)"], "derived": True}

ANIMALS = {
    "pug": dict(
        blend="Pug",
        source=FARM_SOURCE,
        note="Derived work: Quaternius Farm Animals pug (CC0; the pack has no License file, CC0 is stated on https://quaternius.com/packs/farmanimal.html, checked 2026-11-18), re-scaled, recoloured to the toon palette, bones renamed and clips re-timed to 30 fps.",
        recolor={"Beige": ("fur", "#EBCDA0"), "Brown": ("mask", "#5A4636")},
        rename={
            "root": "root", "Body": "body", "Back": "back", "Hips": "hips", "Torso": "torso", "Shoulders": "shoulders",
            "Neck": "neck", "Head": "head",
            "FrontLeg.R": "legFR_girdle", "FrontUpLeg.R": "legFR_upper", "FrontLowLeg.R": "legFR_lower",
            "FrontLeg.L": "legFL_girdle", "FrontUpLeg.L": "legFL_upper", "FrontLowLeg.L": "legFL_lower",
            "BackLeg.R": "legBR_girdle", "BackUpLeg.R": "legBR_upper", "BackLowLeg.R": "legBR_lower",
            "BackLeg.L": "legBL_girdle", "BackUpLeg.L": "legBL_upper", "BackLowLeg.L": "legBL_lower",
            "FrontFoot.R": "ikFR", "FrontFoot.L": "ikFL", "BackFoot.R": "ikBR", "BackFoot.L": "ikBL",
        },
        clips={"Idle": "Idle", "Walk": "Walk", "Run": "Run", "Jump": "Jump", "Death": "Death"},
        loops={"Idle", "Walk", "Run"},
        length=0.42,
        bake=True,
        face_axis=None,
        head_bone="head",
    ),
    "cat": dict(
        blend="Cat",
        folder=R.VOL2,
        source=VOL2_SOURCE,
        note="Derived work: Quaternius Animal Pack Vol.2 cat (Animated Animales Low Poly; CC0 per https://opengameart.org/content/animated-animales-low-poly, the zip has no License file), turned to face -Y, re-scaled, recoloured to the toon palette, bones renamed and clips re-timed to 30 fps.",
        recolor={"Grey": ("coat", "#F0A860"), "White": ("cream", "#FFF1DC"), "Pink": ("nose", "#F2A9A0")},
        rename={
            "Bone": "hips", "Bone.001": "torso", "Bone.002": "neck", "Bone.003": "head",
            "Bone.004": "tail1", "Bone.005": "tail2", "Bone.006": "tail3", "Bone.007": "tail4",
            "Bone.014": "legFR_upper", "Bone.015": "legFR_lower", "Bone.016": "legFR_paw",
            "Bone.017": "legFL_upper", "Bone.018": "legFL_lower", "Bone.019": "legFL_paw",
            "Bone.008": "legBL_upper", "Bone.009": "legBL_lower", "Bone.010": "legBL_paw",
            "Bone.011": "legBR_upper", "Bone.012": "legBR_lower", "Bone.013": "legBR_paw",
            "IKFrontRight": "ikFR", "IKFrontLeft": "ikFL", "IKBackRight": "ikBR", "IKBackLeft": "ikBL",
        },
        clips={"Idle": "Idle", "Walk": "Walking"},
        loops={"Idle", "Walk"},
        length=0.50,
        bake=False,
        face_axis="+X",
        head_bone="head",
    ),
    "dog": dict(
        blend="Dog",
        folder=R.VOL2,
        source=VOL2_SOURCE,
        note="Derived work: Quaternius Animal Pack Vol.2 dog (Animated Animales Low Poly; CC0 per https://opengameart.org/content/animated-animales-low-poly, the zip has no License file), its object transforms baked, re-scaled, split into a golden coat with cream paws, chest, muzzle and tail tip and darker ears by region, recoloured to the toon palette, bones renamed and clips re-timed to 30 fps.",
        recolor={"Dog": ("fur", "#D79A55")},
        regions=[
            ("cream", "#FFF1DC", lambda u, w, z: z < 0.13 or (u > 0.86 and z < 0.72) or (u > 0.55 and z < 0.5 and abs(w) < 0.16) or (u < 0.05 and z > 0.35)),
            ("ear", "#9A6236", lambda u, w, z: u > 0.62 and z > 0.9 and abs(w) > 0.16),
        ],
        rename={
            "Bone": "hips", "Bone.001": "torso", "Bone.002": "neck", "Bone.003": "head",
            "Bone.004": "tail1", "Bone.005": "tail2", "Bone.006": "tail3", "Bone.007": "tail4",
            "Bone.014": "legFR_upper", "Bone.015": "legFR_lower", "Bone.016": "legFR_paw",
            "Bone.017": "legFL_upper", "Bone.018": "legFL_lower", "Bone.019": "legFL_paw",
            "Bone.008": "legBL_upper", "Bone.009": "legBL_lower", "Bone.010": "legBL_paw",
            "Bone.011": "legBR_upper", "Bone.012": "legBR_lower", "Bone.013": "legBR_paw",
            "IKFrontRight": "ikFR", "IKFrontLeft": "ikFL", "IKBackRight": "ikBR", "IKBackLeft": "ikBL",
        },
        clips={"Idle": "Idle", "Walk": "Walking"},
        loops={"Idle", "Walk"},
        length=0.56,
        bake=True,
        face_axis="+X",
        head_bone="head",
    ),
}


def append_blend(path):
    before_a = set(bpy.data.actions)
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = list(src.objects)
        dst.actions = list(src.actions)
    objs = [o for o in dst.objects if o is not None]
    for o in objs:
        bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    acts = {}
    for a in bpy.data.actions:
        if a in before_a:
            continue
        a.use_fake_user = True
        base = a.name.rsplit(".", 1)[0] if a.name.rsplit(".", 1)[-1].isdigit() else a.name
        acts[base] = a
    arm = next(o for o in objs if o.type == "ARMATURE")
    mesh = next(o for o in objs if o.type == "MESH")
    return arm, mesh, acts


def split_regions(mesh, aid, regions):
    """Give polygons in some regions their own material (a two-tone coat on a one-material mesh). A region is
    (name, hex, fn(u, w, z)): u 0..1 from tail to nose, w metres across the body (0 = the middle), z 0..1 of the head's top
    height. Regions are tested in order; the first that matches wins; the rest keep the coat."""
    world = mesh.matrix_world
    pts = [world @ v.co for v in mesh.data.vertices]
    x0, x1 = min(p.x for p in pts), max(p.x for p in pts)
    y0, y1 = min(p.y for p in pts), max(p.y for p in pts)
    z0 = min(p.z for p in pts)
    head_idx = mesh.vertex_groups["Bone.003"].index if "Bone.003" in mesh.vertex_groups else mesh.vertex_groups["head"].index
    head_top = max((world @ v.co).z for v in mesh.data.vertices if any(g.group == head_idx and g.weight > 0.5 for g in v.groups))
    cy = (y0 + y1) / 2
    base = len(mesh.data.materials)
    for name, hexv, _fn in regions:
        mesh.data.materials.append(V.mat("%s_%s" % (aid, name), hexv))
    for p in mesh.data.polygons:
        c = sum((world @ mesh.data.vertices[i].co for i in p.vertices), Vector()) / len(p.vertices)
        u = (c.x - x0) / (x1 - x0)
        z = (c.z - z0) / (head_top - z0)
        for k, (_n, _h, fn) in enumerate(regions):
            if fn(u, c.y - cy, z):
                p.material_index = base + k
                break


def build(aid):
    spec = ANIMALS[aid]
    V.reset()
    path = os.path.join(spec.get("folder", R.FARM), spec["blend"] + ".blend")
    arm, mesh, acts = append_blend(path)
    for o in (arm, mesh):
        if o.animation_data:
            o.animation_data_clear()
    if spec["bake"]:
        # The pug: its object transforms (armature scale, mesh rotation) are baked into the data at
        # its authored size
        pts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
        dims = Vector((max(p.x for p in pts) - min(p.x for p in pts), max(p.y for p in pts) - min(p.y for p in pts), 0))
        FL.bake_transforms(arm, mesh, acts, spec["length"] / (dims.x if spec["face_axis"] == "+X" else dims.y))
        pts = [v.co.copy() for v in mesh.data.vertices]
        mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        shift = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
        for v in mesh.data.vertices:
            v.co -= shift
        V.select_only([arm])
        bpy.ops.object.mode_set(mode="EDIT")
        for b in arm.data.edit_bones:
            b.head -= shift
            b.tail -= shift
        bpy.ops.object.mode_set(mode="OBJECT")
        mesh.data.update()
    # (The cat keeps its file's units, orientation (+X) and IK rig untouched
    for slot in mesh.material_slots:
        new_name, hexv = spec["recolor"][slot.material.name]
        slot.material = V.mat("%s_%s" % (aid, new_name), hexv)
    if spec.get("regions"):
        split_regions(mesh, aid, spec["regions"])
    for p in mesh.data.polygons:
        p.use_smooth = True
    for md in mesh.modifiers:
        if md.type == "ARMATURE":
            md.object = arm
    # clips -> NLA tracks (30 fps), then rename the bones (fixes the action paths of strips in use)
    ad = arm.animation_data_create()
    ad.action = None
    clip_meta = {}
    for clip, src in spec["clips"].items():
        n = int(round((acts[src].frame_range[1] - acts[src].frame_range[0]) * V.FPS / 24.0))
        act = FL.retime(acts[src], n)
        tr = ad.nla_tracks.new()
        tr.name = clip
        st = tr.strips.new(clip, 0, act)
        st.name = clip
        clip_meta[clip] = {"frames": n, "loop": clip in spec["loops"], "duration": round(n / V.FPS, 4)}
    for old, new in spec["rename"].items():
        if old in arm.data.bones:
            arm.data.bones[old].name = new
    arm.name = arm.data.name = "rig"
    mesh.name = mesh.data.name = "skin"
    world = mesh.matrix_world
    all_pts = [world @ v.co for v in mesh.data.vertices]
    head_idx = mesh.vertex_groups[spec["head_bone"]].index
    head_pts = [world @ v.co for v in mesh.data.vertices if any(g.group == head_idx and g.weight > 0.5 for g in v.groups)]
    head_top = max(p.z for p in head_pts)
    fwd = -1 if spec["face_axis"] is None else 1  # which blender axis the face points along: -Y (pug) or +X (cat)
    if spec["face_axis"] is None:
        nose = min(head_pts, key=lambda p: p.y)
    else:
        nose = max(head_pts, key=lambda p: p.x)
    cx = (max(p.x for p in all_pts) + min(p.x for p in all_pts)) / 2
    cy = (max(p.y for p in all_pts) + min(p.y for p in all_pts)) / 2
    body_pts = [p for p in all_pts if p.z < head_top]  # the tail may stand taller than the head
    ground = min(p.z for p in all_pts)
    length = (max(p.y for p in all_pts) - min(p.y for p in all_pts)) if spec["face_axis"] is None else (max(p.x for p in all_pts) - min(p.x for p in all_pts))
    mid = [p for p in body_pts if abs((p.y - cy) if spec["face_axis"] is None else (p.x - cx)) < 0.12 * length]
    back_z = max(p.z for p in mid)
    return dict(arm=arm, mesh=mesh, clips=clip_meta, head_top=head_top - ground, nose=nose, cx=cx, cy=cy, ground=ground, back_z=back_z - ground, length=length, spec=spec)


def add_eyes(ctx, aid):
    """Two cartoon eyes (a sclera or iris sphere, a pupil and a highlight) rigid to the head, with a blink shape key."""
    spec, arm, mesh = ctx["spec"], ctx["arm"], ctx["mesh"]
    world = mesh.matrix_world
    head_idx = mesh.vertex_groups[spec["head_bone"]].index
    pts = [world @ v.co for v in mesh.data.vertices if any(g.group == head_idx and g.weight > 0.5 for g in v.groups)]
    xs, ys, zs = [p.x for p in pts], [p.y for p in pts], [p.z for p in pts]
    w, hgt = (max(xs) - min(xs)), (max(zs) - min(zs))
    cat = spec["face_axis"] == "+X"
    # forward axis of the face in blender space
    if cat:
        length = max(xs) - min(xs)
        width = max(ys) - min(ys)
        front = max(xs)
        pos = lambda side, f, z: Vector((front - f * length, side * width * 0.5, z))  # noqa: E731
        radius = width * 0.092
        fwd = Vector((1, 0, 0))
    else:
        length = max(ys) - min(ys)
        width = max(xs) - min(xs)
        front = min(ys)
        pos = lambda side, f, z: Vector((side * width * 0.5, front + f * length, z))  # noqa: E731
        radius = width * 0.086
        fwd = Vector((0, -1, 0))
    ez = max(zs) - hgt * 0.40
    b = V.Builder("eyes")
    base = V.mat("%s_eye_base" % aid, "#FFFFFF" if not cat else "#E8C547")
    pupil = V.mat("%s_eye_pupil" % aid, "#2B2B30")
    shine = V.mat("eye_shine", "#FFFFFF")
    for side in (1, -1):
        c = pos(side * (0.5 if not cat else 0.44), 0.40 if not cat else 0.30, ez)
        b.sphere((radius, radius, radius * 1.1), at=tuple(c), mat=base, seg=12, rings=8, bone=spec["head_bone"])
        pc = c + fwd * radius * 0.5
        b.sphere((radius * 0.62, radius * 0.62, radius * 0.72), at=tuple(pc), mat=pupil, seg=10, rings=6, bone=spec["head_bone"])
        sc = c + fwd * radius * 0.86 + Vector((0, 0, radius * 0.3)) + (Vector((0.0, 0.0, 0.0)))
        b.sphere((radius * 0.22,) * 3, at=tuple(sc), mat=shine, seg=6, rings=4, bone=spec["head_bone"])
    eyes = V.mesh_obj("Eyes", b)
    R.arm_modifier(eyes, arm)
    ctr = Vector((0, 0, ez))
    R.shape_key(eyes, "blink", lambda i, co: Vector((co.x, co.y, ctr.z + (co.z - ctr.z) * 0.12)))
    return eyes


def finish(ctx, aid):
    add_eyes(ctx, aid)
    spec = ctx["spec"]
    arm, mesh = ctx["arm"], ctx["mesh"]
    nose = ctx["nose"]
    gl = lambda p: [round(float(p.x - ctx["cx"]), 4), round(float(p.z - ctx["ground"]), 4), round(float(-(p.y - ctx["cy"])), 4)]  # noqa: E731
    anchors = {
        "nose": gl(nose),
        "back": [0.0, round(ctx["back_z"], 4), 0.0],
        "headTop": round(ctx["head_top"], 4),
        "bodyLength": round(ctx["length"], 4),
    }
    crew = {
        "kind": "quadruped",
        "anchors": anchors,
        "clips": ctx["clips"],
        # model-space placement: the engine centres the body on x and z, rests it on the ground and
        # turns it by faceYaw
        "center": [round(float(ctx["cx"]), 4), round(float(ctx["ground"]), 4), round(float(-ctx["cy"]), 4)],
        "faceYaw": 0.0 if spec["face_axis"] is None else -90.0,
    }
    arm["crew"] = json.dumps(crew)
    os.makedirs(WORK, exist_ok=True)
    path = os.path.join(WORK, aid + ".glb")
    R.export_glb(path, animations=True, morph=True)
    tris = V.tris(mesh)
    R.write_meta(WORK, aid, {"id": aid, "name": aid, "tris": tris, "crew": crew, "source": spec["source"], "note": spec["note"]})
    print("BUILT", aid, tris, "tris")


def main():
    for aid in ANIMALS:
        if ONLY and aid not in ONLY:
            continue
        ctx = build(aid)
        if os.environ.get("CREW_STAGE") == "preview":
            ad = ctx["arm"].animation_data
            tr = next(t for t in ad.nla_tracks if t.name == "Walk")
            act = tr.strips[0].action
            for t in ad.nla_tracks:
                t.mute = True
            ad.action = act
            if hasattr(ad, "action_slot") and act.slots:
                ad.action_slot = act.slots[0]
            bpy.context.scene.frame_set(int(os.environ.get("CREW_FRAME", "10")))
            add_eyes(ctx, aid)
            hp = [ctx["mesh"].matrix_world @ v.co for v in ctx["mesh"].data.vertices]
            R.preview(os.path.join(WORK, aid + "_prev.png"), views=("side", "front"), size=600)
        else:
            finish(ctx, aid)


main()
