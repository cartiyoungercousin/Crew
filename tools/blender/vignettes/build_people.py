"""build_people.py: the six vignette people (marshal, jogger, mail carrier, balloon kid, juggler, dog walker).

blender -b --factory-startup -P tools/blender/vignettes/build_people.py -- <workdir> [ids...]
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Matrix, Quaternion, Vector  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import charlib as CL  # noqa: E402
import farmlib as FL  # noqa: E402
import vcommon as V  # noqa: E402
from vcommon import Builder, mat  # noqa: E402

args = V.args()
WORK = args[0] if args else os.path.join(V.ROOT, "work", "vignettes")
ONLY = args[1:]
NOTE = (
    "Derived work: Quaternius Universal Base Characters (rig and body, voxel-remeshed, decimated, re-proportioned and "
    "re-coloured; head, hands and shoes rebuilt as primitives; hair decimated) with animations retargeted from the "
    "Quaternius Universal Animation Library. Both CC0."
)
SOURCE = {
    "license": "CC0-1.0",
    "packs": ["Quaternius Universal Base Characters", "Quaternius Universal Animation Library 1 and 2"],
    "derived": True,
}


class Ctx:
    pass


def build_person(spec):
    """Everything except the clips: returns a Ctx (rig, merged body mesh, measured heights)."""
    c = Ctx()
    c.spec = spec
    c.acts = CL.load_actions()
    arm, body, _el, _er = CL.load_base(spec["sex"])
    arm.name = arm.data.name = "rig"
    c.arm = arm
    CL.fold_weights(body)
    body = CL.remesh_body(body, spec.get("voxel", 0.026))
    CL.decimate(body, spec.get("body_tris", 440), smooth=2)

    hair = None
    if spec.get("hair"):
        hair = CL.import_hair(spec["hair"])
        CL.decimate_plain(hair, spec.get("hair_tris", 170))
        CL.bind_to_bone(hair, "Head")

    CL.prune_bones(arm)
    CL.proportion(arm, [o for o in (body, hair) if o], leg_k=spec.get("leg_k", 0.78), arm_k=spec.get("arm_k", 0.88))

    B = arm.data.bones
    c.z_neck = z_neck = B["neck_01"].head_local.z
    c.shoulder_x = shoulder_x = B["upperarm_l"].head_local.x
    c.wrist_x = wrist_x = B["hand_l"].head_local.x - 0.025
    elbow_x = B["lowerarm_l"].head_local.x
    pelvis_z = B["pelvis"].head_local.z
    spine1_z = B["spine_01"].head_local.z
    c.waist_z = waist_z = pelvis_z + 0.55 * (spine1_z - pelvis_z)
    knee_z = B["calf_l"].head_local.z
    thigh_z = B["thigh_l"].head_local.z
    c.shoe_z = shoe_z = B["foot_l"].head_local.z + 0.02
    sleeve = spec.get("sleeve", "short")
    sleeve_x = {"none": shoulder_x - 0.01, "short": shoulder_x + 0.5 * (elbow_x - shoulder_x), "long": wrist_x}[sleeve]
    coat = spec.get("coat")  # fraction of waist..knee the coat hangs down (None: shirt tucked at the waist)
    top_hem_z = waist_z if coat is None else waist_z - coat * (waist_z - knee_z)
    pant_hem = spec.get("pant_hem")
    pant_hem_z = None if pant_hem is None else thigh_z - pant_hem * (thigh_z - knee_z)
    band_z = [(waist_z + a * (z_neck - waist_z), waist_z + b * (z_neck - waist_z)) for a, b in spec.get("bands", [])]
    has_vest = bool(spec.get("vest"))

    # the base head (box) before it is replaced by a sphere
    vs = [v.co for v in body.data.vertices if v.co.z > z_neck + 0.03 and abs(v.co.x) < 0.2]
    hmn = Vector((min(p.x for p in vs), min(p.y for p in vs), min(p.z for p in vs)))
    hmx = Vector((max(p.x for p in vs), max(p.y for p in vs), max(p.z for p in vs)))
    base_c, base_h = (hmn + hmx) / 2, (hmx - hmn) / 2

    planes = [((0, 0, z_neck + 0.02), (0, 0, 1)), ((0, 0, top_hem_z), (0, 0, 1)), ((0, 0, shoe_z), (0, 0, 1))]
    for sx in (1, -1):
        for xx in (shoulder_x - 0.01, sleeve_x, wrist_x):
            planes.append(((sx * xx, 0, 0), (1, 0, 0)))
    if pant_hem_z:
        planes.append(((0, 0, pant_hem_z), (0, 0, 1)))
    for z0, z1 in band_z:
        planes += [((0, 0, z0), (0, 0, 1)), ((0, 0, z1), (0, 0, 1))]
    seen, uniq = set(), []
    for co, no in planes:
        key = (round(sum(co[i] * no[i] for i in range(3)), 3), tuple(no))
        if key not in seen:
            seen.add(key)
            uniq.append((co, no))
    CL.bisect(body, uniq)

    def rule(p):
        x, _y, z = p
        ax = abs(x)
        if z > z_neck + 0.02:
            return "del"
        if ax > shoulder_x - 0.01 and z > thigh_z + 0.1:
            if ax > wrist_x:
                return "del"
            return "shirt" if ax < sleeve_x else "skin"
        if z >= top_hem_z - 1e-4:
            for z0, z1 in band_z:
                if z0 - 1e-4 <= z <= z1 + 1e-4 and ax < shoulder_x:
                    return "reflect"
            return "vest" if has_vest else "shirt"
        if z < shoe_z:
            return "del"
        if pant_hem_z and z < pant_hem_z:
            return "skin"
        return "pants"

    pal = spec["colors"]
    mats = {}
    for name in ("skin", "shirt", "vest", "reflect", "pants"):
        if name in pal:
            mats[name] = mat(name, pal[name])

    def rule2(p):
        r = rule(p)
        if r not in mats and r != "del":
            r = {"vest": "shirt", "reflect": "shirt"}.get(r, r)
        return r

    print("TRIS after bisect", V.tris(body))
    CL.assign_regions(body, rule2, mats)
    print("TRIS body final", V.tris(body), "hair", V.tris(hair) if hair else 0)

    # chibi head: sphere (replaces the base head) + hair scaled with it
    k = spec.get("head_k", 1.4)
    pivot = B["neck_01"].head_local.copy()
    hc = pivot + (base_c - pivot) * k
    hr = Vector((base_h.x * 1.0, base_h.y * 0.95, base_h.z * 1.0)) * k
    c.hc, c.hr, c.k, c.pivot = hc, hr, k, pivot
    if hair:
        CL.scale_head(hair, arm, k, pivot=pivot)
        hair.data.materials.clear()
        hair.data.materials.append(mat("hair", pal["hair"]))
        for p in hair.data.polygons:
            p.use_smooth = True
        V.link(hair)
        V.arm_modifier(hair, arm)

    ex = Builder("extras")
    mat("skin", pal["skin"])
    if spec.get("dome_hair"):
        mat("hair", pal["hair"])
        dome(ex, c, "hair", z0=0.02, scale=1.055, seg=10)
        for sx in (1, -1):
            ex.sphere((hr.x * 0.16, hr.y * 0.3, hr.z * 0.3), at=(hc.x + sx * hr.x * 0.98, hc.y + hr.y * 0.1, hc.z + hr.z * 0.1), mat="hair", seg=5, rings=3, bone="Head")
    if spec.get("bob"):
        ex.sphere((hr.x * 0.98, hr.y * 0.62, hr.z * 0.9), at=(hc.x, hc.y + hr.y * 0.5, hc.z - 0.12 * hr.z), mat="hair", seg=8, rings=5, bone="Head")
    if spec.get("buns"):
        for sx in (1, -1):
            ex.sphere(hr.x * 0.34, at=(hc.x + sx * hr.x * 0.62, hc.y + hr.y * 0.15, hc.z + hr.z * 0.86), mat="hair", seg=7, rings=4, bone="Head")
    mat("shoes", pal["shoes"])
    mat("eye", pal.get("eye", "#3A2E2A"))
    mat("blush", pal.get("blush", "#F4A6A0"))
    ex.sphere(hr, at=hc, mat="skin", seg=9, rings=6, bone="Head")
    # eyes + cheeks on the front of the ellipsoid
    for sx in (1, -1):
        for (dx, dz, rx, rz, name, ry, sg, rg) in (
            (0.36, -0.02, 0.15, 0.2, "eye", 0.05, 6, 3),
            (0.62, -0.30, 0.13, 0.09, "blush", 0.04, 5, 3),
        )[: 2 if spec.get("blush", True) else 1]:
            ux, uz = sx * dx, dz
            wy = math.sqrt(max(0.05, 1 - ux * ux - uz * uz))
            at = (hc.x + ux * hr.x, hc.y - wy * hr.y + 0.004, hc.z + uz * hr.z)
            ex.sphere((rx * hr.x, ry * hr.y + 0.006, rz * hr.z), at=at, mat=name, seg=sg, rings=rg, bone="Head")
    hand_r = spec.get("hand_r", 0.052)
    for s, side in ((1, "l"), (-1, "r")):
        hp = B["hand_" + side].head_local
        ex.sphere((hand_r * 1.15, hand_r, hand_r * 0.95), at=(hp.x + s * 0.025, hp.y, hp.z), mat="skin", seg=6, rings=4, bone="hand_" + side)
        fp = B["foot_" + side].head_local
        ex.sphere((0.062, 0.125, 0.07), at=(fp.x, fp.y - 0.04, shoe_z - 0.035), mat="shoes", seg=7, rings=4, bone="foot_" + side)
    c.ex = ex
    c.body = body
    c.hair = hair
    c.pal = pal
    return c


def finish_person(c, accessories):
    """Add accessory geometry, merge everything into one skinned mesh called `body`."""
    ex = c.ex
    if accessories:
        accessories(c, ex)
    eo = ex.build("extras")
    print("TRIS extras", V.tris(eo))
    V.arm_modifier(eo, c.arm)
    parts = [eo] + ([c.hair] if c.hair else [])
    CL.merge_into(c.body, parts)
    c.body.name = c.body.data.name = "body"
    c.body.parent = c.arm
    return c.body


def to_bone(ob, arm, bone):
    """Parent `ob` to a bone keeping its current world transform (set matrix_world first)."""
    world = ob.matrix_world.copy()
    ob.parent = arm
    ob.parent_type = "BONE"
    ob.parent_bone = bone
    bpy.context.view_layer.update()
    ob.matrix_world = world


def dome(ex, c, mat_name, z0=0.3, scale=1.05, cuff=1.0, seg=10, y_off=0.008, bone="Head"):
    """A cap that hugs the head ellipsoid from height z0 (fraction of the head radius, 0 = ear level) to the crown."""
    hc, hr = c.hc, c.hr
    zs = [z0 + (0.96 - z0) * i / 4 for i in range(5)] + [1.04]
    rings = []
    for i, zf in enumerate(zs):
        rf = scale * math.sqrt(max(0.0, 1 - min(zf, 1.0) ** 2)) if zf < 1.0 else 0.0
        if i == 0:
            rf *= cuff
        rings.append(((hc.x, hc.y + y_off, hc.z + hr.z * zf), hr.x * rf, hr.y * rf))
    ex.loft(rings, seg=seg, mat=mat_name, bone=bone, smooth=True, caps=True)


def axis_matrix(origin, direction):
    """A world matrix with local +Z along `direction` at `origin`."""
    q = Vector((0, 0, 1)).rotation_difference(Vector(direction).normalized())
    return Matrix.Translation(origin) @ q.to_matrix().to_4x4()



def sampled(c, name):
    a = c.acts[name]
    samples = CL.sample(c.arm, a)
    # loop closure: if the last frame differs from the first, drop it and close on frame 0
    def diff(s0, s1):
        return sum(1 - abs(s0[b][0].dot(s1[b][0])) for b in ("pelvis", "thigh_l", "upperarm_l", "spine_03"))

    if diff(samples[0], samples[-1]) > 0.002:
        samples = samples[:-1] + [samples[0]]
    return samples


def arm_quats(c, side, up_dir, low_dir):
    """Aim one arm: side 'l'/'r'; returns the local quaternions for clavicle/upperarm/lowerarm/hand."""
    names = ["clavicle_" + side, "upperarm_" + side, "lowerarm_" + side]
    b = c.arm.data.bones
    dirs = [b[names[0]].tail_local - b[names[0]].head_local, Vector(up_dir), Vector(low_dir)]
    q = CL.chain_point(c.arm, names, dirs)
    q["hand_" + side] = Quaternion()
    return q


def compose(c, clip, base, over=None, frames=None, hold=None, per_frame=None):
    """Record clip `clip` as the UAL action `base` (sampled) with optional overrides.
    over(f, t) -> {"quat": {bone: Quaternion}, "dloc": {bone: Vector in armature space}}; hold(t) the same, merged
    underneath (an arm that holds a prop in every clip)."""
    samples = c.samples[base]
    n_src = len(samples) - 1
    n = frames or n_src
    V.begin_clip(clip, n, True)
    arm = c.arm
    for f in range(n + 1):
        t = f / n
        s = samples[min(n_src, int(round(t * n_src)))]
        ov = {"quat": {}, "dloc": {}}
        if hold:
            h = hold(t)
            ov["quat"].update(h.get("quat", {}))
        if over:
            o = over(f, t)
            ov["quat"].update(o.get("quat", {}))
            ov["dloc"].update(o.get("dloc", {}))
        for bone in CL.KEEP_BONES:
            q = ov["quat"].get(bone, s[bone][0])
            V.key_bone(arm, clip, f, bone, quat=q)
        for bone in ("root", "pelvis"):
            loc = s[bone][1].copy()
            if bone in ov["dloc"]:
                loc = loc + V.local_vec(arm, bone, ov["dloc"][bone])
            V.key_bone(arm, clip, f, bone, loc_local=loc)
        if per_frame:
            per_frame(f, t)
        if f in (0, n):
            for ob, sc in getattr(c, "static", {}).get(clip, getattr(c, "static", {}).get("*", [])):
                V.key_object(ob, clip, f, scale=sc)
    V.end_clip(clip)


def leg_quats(c, thigh, calf, foot):
    out = {}
    for side in ("l", "r"):
        out["thigh_" + side] = V.local_quat(c.arm, "thigh_" + side, (thigh, 0, 0))
        out["calf_" + side] = V.local_quat(c.arm, "calf_" + side, (calf, 0, 0))
        out["foot_" + side] = V.local_quat(c.arm, "foot_" + side, (foot, 0, 0))
    return out


def wave_over(c, side="r", hold_other=None):
    s = 1 if side == "l" else -1

    def over(f, t):
        sw = math.sin(2 * math.pi * 3 * t)
        up = CL.side_vec(s, 0.85, 0.12, 0.55)
        low = Vector((s * (0.28 + 0.5 * sw), -0.12, 1.0))
        return {"quat": arm_quats(c, side, up, low)}

    return over


def cheer_over(c):
    def over(f, t):
        pump = math.sin(2 * math.pi * 2 * t)
        q = {}
        for side, s in (("l", 1), ("r", -1)):
            up = CL.side_vec(s, 0.5 + 0.1 * pump, 0.05, 0.85)
            low = CL.side_vec(s, 0.35 - 0.25 * pump, 0.1, 1.0)
            q.update(arm_quats(c, side, up, low))
        # two small jumps per loop: crouch, spring, land
        j = math.sin(math.pi * 2 * t)  # -1..1
        air = max(0.0, j)
        crouch = max(0.0, -j)
        q.update(leg_quats(c, -32 * crouch - 6 * air, 62 * crouch + 8 * air, -30 * crouch + 10 * air))
        dz = 0.17 * air - 0.07 * crouch
        return {"quat": q, "dloc": {"pelvis": Vector((0, 0, dz))}}

    return over



def standard_clips(c, wave_side="r", hold=None, extra=None):
    c.samples = {n: sampled(c, n) for n in ("Idle_Loop", "Walk_Loop", "Jog_Fwd_Loop")}
    compose(c, "idle", "Idle_Loop", hold=hold)
    compose(c, "walk", "Walk_Loop", hold=hold)
    compose(c, "run", "Jog_Fwd_Loop", hold=hold)
    compose(c, "wave", "Idle_Loop", over=wave_over(c, wave_side), hold=hold, frames=60)
    compose(c, "cheer", "Idle_Loop", over=cheer_over(c), hold=hold, frames=30)
    if extra:
        extra()


def idle_pose_for_ao(c):
    CL.assign(c.arm, c.acts["Idle_Loop"])
    bpy.context.scene.frame_set(0)
    bpy.context.view_layer.update()


def end_ao(c):
    mn, mx = V.world_bounds()
    c.dims = (mx.x - mn.x, mx.y - mn.y, mx.z - mn.z)
    c.arm.animation_data.action = None
    for pb in c.arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)


def person_actor(c, aid, name, fit_h, variants, nodes=None, anchors=None):
    a = V.Actor(aid, name, "person", 1.0)
    a.fit = ("h", fit_h)
    a.variants = variants
    a.nodes = {"armature": "rig", "mesh": "body"}
    if nodes:
        a.nodes.update(nodes)
    a.anchors = anchors or {}
    a.anchors.setdefault("origin", "between the feet, on the ground; faces +z; left hand is +x")
    a.ao = False
    a.dims = c.dims
    a.source = dict(SOURCE)
    a.notes.append(NOTE)
    return a



def person():
    pal = dict(skin=V.PAL["skinB"], shirt="#74B9E8", pants="#4B5C84", shoes="#5A4636", hair="#5A4636")
    spec = dict(sex="male", hair=None, dome_hair=True, colors=pal, sleeve="short", head_k=1.4)
    c = build_person(spec)
    finish_person(c, None)
    idle_pose_for_ao(c)
    V.bake_ao(rest=False)
    end_ao(c)
    standard_clips(c, wave_side="r")
    return person_actor(
        c,
        "person",
        "Person",
        0.50,
        [
            {"id": "default", "name": "Sky shirt", "materials": {}},
            {"id": "coral", "name": "Coral", "materials": {"shirt": "#F28B82", "pants": "#6F8FB8", "hair": "#8A4F2E"}},
            {"id": "mint", "name": "Mint", "materials": {"shirt": "#7CC9A2", "pants": "#4A4D5A", "hair": "#2E221B"}},
            {"id": "butter", "name": "Butter", "materials": {"shirt": "#E8C547", "pants": "#8E9BEA", "hair": "#C58B62", "skin": "#C58B62"}},
        ],
        anchors={"tint": "materials shirt, pants, hair, skin, shoes: the engine can recolour per vignette"},
    )



def marshal():
    pal = dict(skin=V.PAL["skinB"], shirt="#F4F1EA", vest="#EDF25E", reflect="#E8E8E0", pants="#4B5C84", shoes="#5A4636", hair="#4A3A32")
    spec = dict(sex="male", hair="Hair_Buzzed", colors=pal, vest=True, bands=[(0.30, 0.46)], sleeve="short", head_k=1.4)
    c = build_person(spec)
    mat("defender", "#F5894A")
    mat("defender_pad", "#5A4636")
    mat("baton", "#F5894A")
    mat("lit_baton", "#FFB06A", emissive=True, strength=1.0)

    def acc(c, ex):
        hc, hr = c.hc, c.hr
        for sx in (1, -1):
            ex.cyl(0.052, 0.045, at=(hc.x + sx * (hr.x + 0.012), hc.y + 0.01, hc.z - 0.005), axis="X", mat="defender", seg=7, bone="Head")
        pts = []
        for i in range(7):
            th = math.pi * i / 6.0
            pts.append(((hr.x + 0.02) * math.cos(th) + hc.x, hc.y + 0.01, hc.z + (hr.z + 0.02) * math.sin(th) * 0.98 - 0.005))
        ex.loft([(p, 0.011, 0.011) for p in pts], seg=4, mat="defender", bone="Head", smooth=False, caps=True)

    finish_person(c, acc)
    arm = c.arm
    batons = {}
    for side, s in (("l", 1), ("r", -1)):
        bb = Builder("baton_" + side)
        bb.cyl(0.017, 0.24, at=(0, 0, 0.12), mat="baton", seg=5, smooth=True)
        bb.cyl(0.02, 0.07, at=(0, 0, 0.275), mat="lit_baton", seg=5, smooth=True)
        ob = bb.build("baton_" + side)
        hp = arm.data.bones["hand_" + side].head_local
        ob.matrix_world = axis_matrix(Vector((hp.x + s * 0.035, hp.y, hp.z)), Vector((s * 1.0, 0, 0)))
        to_bone(ob, arm, "hand_" + side)
        batons[side] = ob
    idle_pose_for_ao(c)
    V.bake_ao(rest=False)
    end_ao(c)

    def batons_over(f, t):
        # "come ahead" signal: both forearms sweep up and in, together
        ph = math.sin(2 * math.pi * 2 * t)
        q = {}
        for side, s in (("l", 1), ("r", -1)):
            up = CL.side_vec(s, 0.8, 0.35, 0.35)
            low = Vector((s * (0.5 + 0.38 * ph), -0.5, 0.8))
            q.update(arm_quats(c, side, up, low))
        return {"quat": q}

    def extra():
        compose(c, "wave_batons", "Idle_Loop", over=batons_over, frames=48)

    standard_clips(c, wave_side="r", extra=extra)
    a = person_actor(
        c,
        "marshal",
        "Ground marshal",
        0.52,
        [
            {"id": "default", "name": "Hi-vis yellow", "materials": {}},
            {"id": "orange", "name": "Hi-vis orange", "materials": {"vest": "#F5894A", "defender": "#EDF25E", "pants": "#3E4A66"}},
            {"id": "navy", "name": "Night shift", "materials": {"vest": "#8FF0B5", "shirt": "#8E9BEA", "pants": "#4A4547"}},
        ],
        nodes={"batons": ["baton_l", "baton_r"], "batonTips": "lit_baton material (orange glow at night)"},
    )
    a.emissive_nodes = ["baton_l", "baton_r"]
    a.anchors["batonGrip"] = "baton nodes are children of hand_l / hand_r, pointing along the forearm"
    return a



def jogger():
    pal = dict(skin=V.PAL["skinD"], shirt="#7CC9A2", pants="#F28B82", shoes="#FFFDF6", hair="#3A2E2A")
    spec = dict(sex="female", hair=None, buns=True, dome_hair=True, colors=pal, sleeve="none", pant_hem=0.35, head_k=1.4)
    c = build_person(spec)
    mat("band", "#F28B82")

    def acc(c, ex):
        hc, hr = c.hc, c.hr
        z = hc.z + hr.z * 0.45
        s = math.sqrt(max(0.05, 1 - 0.45 ** 2))
        ring = [
            ((hc.x + math.cos(2 * math.pi * i / 12) * hr.x * s * 1.03, hc.y + math.sin(2 * math.pi * i / 12) * hr.y * s * 1.03, z), 0.012, 0.016)
            for i in range(13)
        ]
        # closed band: path around the head; loft rings are perpendicular to the path
        ex.loft(ring, seg=4, mat="band", bone="Head", smooth=False, caps=False, up=(0, 0, 1))
        # shorts waistband + sweat wristbands
        for side, sx in (("l", 1), ("r", -1)):
            wp = c.arm.data.bones["lowerarm_" + side].tail_local
            ex.cyl(0.04, 0.045, at=(wp.x - sx * 0.04, wp.y, wp.z), axis="X", mat="band", seg=8, bone="lowerarm_" + side)

    finish_person(c, acc)
    idle_pose_for_ao(c)
    V.bake_ao(rest=False)
    end_ao(c)
    standard_clips(c, wave_side="r")
    return person_actor(
        c,
        "jogger",
        "Jogger",
        0.50,
        [
            {"id": "default", "name": "Mint", "materials": {}},
            {"id": "sky", "name": "Sky", "materials": {"shirt": "#74B9E8", "pants": "#8E9BEA", "band": "#E8C547"}},
            {"id": "sunny", "name": "Sunny", "materials": {"shirt": "#E8C547", "pants": "#4B5C84", "band": "#EE8FB8", "hair": "#8A4F2E"}},
        ],
    )



def mail_carrier():
    pal = dict(skin=V.PAL["skinE"], shirt="#74B9E8", pants="#4B5C84", shoes="#5A4636", hair="#8A4F2E")
    spec = dict(sex="male", hair=None, dome_hair=True, colors=pal, sleeve="short", pant_hem=0.30, head_k=1.4)
    c = build_person(spec)
    mat("cap", "#4B5C84")
    mat("cap_brim", "#3A4766")
    mat("bag", "#C28A58")
    mat("bag_flap", "#A9794F")
    mat("strap", "#8A5F3E")
    mat("letter", "#FFFDF6")

    def acc(c, ex):
        hc, hr = c.hc, c.hr
        dome(ex, c, "cap", z0=0.42, scale=1.07, seg=10)
        brim = [(-hr.x * 0.78, 0), (hr.x * 0.78, 0), (hr.x * 0.66, -hr.y * 0.65), (0, -hr.y * 0.95), (-hr.x * 0.66, -hr.y * 0.65)]
        ex.plate(brim, 0.012, at=(hc.x, hc.y - hr.y * 0.62, hc.z + hr.z * 0.40), mat="cap_brim", plane="XY", bone="Head", rot=(-6, 0, 0))
        # satchel on the left hip, strap across the chest
        z0 = c.waist_z
        ex.box((0.11, 0.30, 0.25), at=(c.shoulder_x - 0.0 + 0.02, 0.04, z0 - 0.04), mat="bag", bevel=0.02, bone="spine_01", smooth=False)
        ex.box((0.125, 0.32, 0.07), at=(c.shoulder_x + 0.02, 0.04, z0 + 0.06), mat="bag_flap", bevel=0.012, bone="spine_01", smooth=False)
        ex.box((0.02, 0.05, 0.04), at=(c.shoulder_x + 0.075, 0.04, z0 + 0.03), mat="letter", bone="spine_01")
        ex.line((-0.125, -0.085, c.z_neck - 0.12), (c.shoulder_x - 0.02, -0.06, z0 + 0.05), 0.014, mat="strap", bone="spine_02")

    finish_person(c, acc)
    idle_pose_for_ao(c)
    V.bake_ao(rest=False)
    end_ao(c)
    standard_clips(c, wave_side="r")
    return person_actor(
        c,
        "mail_carrier",
        "Mail carrier",
        0.52,
        [
            {"id": "default", "name": "Postal blue", "materials": {}},
            {"id": "red", "name": "Postal red", "materials": {"shirt": "#F28B82", "cap": "#E5484D", "cap_brim": "#C23A40", "bag": "#E0906A"}},
            {"id": "green", "name": "Park green", "materials": {"shirt": "#8CC98A", "cap": "#5FA873", "cap_brim": "#4A8C5C", "pants": "#6B6F5A"}},
        ],
        anchors={"satchel": "box on the left hip (+x), strap across the chest"},
    )



def balloon_kid():
    pal = dict(skin=V.PAL["skinC"], shirt="#E8C547", pants="#F28B82", shoes="#FFFDF6", hair="#3A2E2A")
    spec = dict(sex="male", hair="Hair_Buzzed", colors=pal, sleeve="short", pant_hem=0.35, head_k=1.55, hair_tris=180, leg_k=0.74, arm_k=0.82)
    c = build_person(spec)
    mat("balloon", "#EE8FB8")
    mat("balloon_hi", "#FFD0E4")
    mat("string", "#FFF9EE")
    finish_person(c, None)
    arm = c.arm
    # balloon: a node parented to the right hand, floating along the forearm direction
    bb = Builder("balloon")
    bb.line((0, 0, 0.02), (0, 0, 0.42), 0.006, mat="string", seg=3)
    bb.sphere((0.21, 0.21, 0.25), at=(0, 0, 0.66), mat="balloon", seg=10, rings=7)
    bb.cyl(0.004, 0.05, at=(0, 0, 0.40), mat="balloon", r2=0.03, seg=6, axis="Z")
    bb.sphere((0.05, 0.03, 0.07), at=(-0.07, -0.12, 0.74), mat="balloon_hi", seg=6, rings=4)
    balloon = bb.build("balloon")
    hp = arm.data.bones["hand_r"].head_local
    # at rest the arm is in the T pose (forearm along -x): aim the balloon's +Z along it (it follows
    # the bone later)
    balloon.matrix_world = axis_matrix(Vector((hp.x - 0.03, hp.y, hp.z)), Vector((-1, 0, 0)))
    to_bone(balloon, arm, "hand_r")
    idle_pose_for_ao(c)
    V.bake_ao(rest=False)
    end_ao(c)

    def hold(t):
        sway = math.sin(2 * math.pi * t)
        up = CL.side_vec(-1, 0.55, 0.42, 0.35)
        low = Vector((-(0.18 + 0.05 * sway), -0.25, 1.0))
        return {"quat": arm_quats(c, "r", up, low)}

    standard_clips(c, wave_side="l", hold=hold)
    a = person_actor(
        c,
        "balloon_kid",
        "Kid with a balloon",
        0.40,
        [
            {"id": "default", "name": "Pink balloon", "materials": {}},
            {"id": "sky", "name": "Sky balloon", "materials": {"balloon": "#74B9E8", "balloon_hi": "#D0ECFF", "shirt": "#F28B82", "pants": "#4B5C84"}},
            {"id": "sun", "name": "Sunny balloon", "materials": {"balloon": "#E8C547", "balloon_hi": "#FFF1B8", "shirt": "#7CC9A2", "pants": "#8E9BEA"}},
        ],
        nodes={"balloon": "balloon", "balloonString": "included in the balloon node"},
        anchors={"balloon": "child of the hand_r bone; floats along the forearm direction (the right arm is held up in every clip)"},
    )
    return a



def juggler():
    pal = dict(skin=V.PAL["skinA"], shirt="#EE8FB8", pants="#8E9BEA", shoes="#E8C547", hair="#F5894A")
    spec = dict(sex="female", hair=None, buns=True, dome_hair=True, colors=pal, sleeve="long", head_k=1.4)
    c = build_person(spec)
    mat("hat", "#E8C547")
    mat("hat_pom", "#F28B82")
    mat("ruff", "#FFFDF6")
    mat("ball_a", "#F28B82")
    mat("ball_b", "#74B9E8")
    mat("ball_c", "#E8C547")

    def acc(c, ex):
        hc, hr = c.hc, c.hr
        ex.cyl(hr.x * 0.55, hr.z * 1.5, at=(hc.x, hc.y + 0.01, hc.z + hr.z * 1.25), mat="hat", r2=0.0, seg=8, bone="Head")
        ex.sphere(0.035, at=(hc.x, hc.y + 0.01, hc.z + hr.z * 2.02), mat="hat_pom", seg=6, rings=4, bone="Head")
        nz = c.z_neck + 0.01
        ex.torus(0.105, 0.03, at=(0, c.pivot.y, nz), mat="ruff", seg=10, tube=4, bone="neck_01")

    finish_person(c, acc)
    arm = c.arm
    balls = []
    for i, m in enumerate(("ball_a", "ball_b", "ball_c")):
        bb = Builder("ball_%d" % i)
        bb.sphere(0.046, mat=m, seg=7, rings=5)
        ob = bb.build("ball_%d" % i)
        ob.parent = arm
        ob.location = (0, -0.3, 1.0)
        ob.scale = (0.001, 0.001, 0.001)  # hidden outside the juggle clip
        balls.append(ob)
    idle_pose_for_ao(c)
    V.bake_ao(rest=False)
    end_ao(c)
    standard_clips(c, wave_side="r")

    # juggle: a 3-ball cascade, 6 beats (one ball makes two throws), 6 frames per beat, loops
    BEAT = 6
    N = 6 * BEAT

    def hand_pose(side, t):
        s = 1 if side == "l" else -1
        ph = 2 * math.pi * (3 * t + (0.0 if side == "l" else 0.5))
        up = CL.side_vec(s, 0.18, 0.12, -0.95)
        low = Vector((s * (0.1 + 0.34 * math.cos(ph)), -0.78, 0.45 + 0.15 * math.sin(ph)))
        return arm_quats(c, side, up, low)

    # palm positions per frame: pose the arms, read the hand heads
    palms = {}
    for f in range(N + 1):
        for side in ("l", "r"):
            for bn, q in hand_pose(side, f / N).items():
                arm.pose.bones[bn].rotation_quaternion = q
        bpy.context.view_layer.update()
        palms[f] = {s: arm.pose.bones["hand_" + s].head.copy() + Vector((0, -0.03, 0.03)) for s in ("l", "r")}
    for pb in arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)

    def ball_pos(i, f):
        # ball i is offset by 2 beats; each 3-beat leg it flies from one hand to the other
        tb = ((f / BEAT) - 2 * i) % 6.0
        leg = int(tb // 3)  # 0: left -> right, 1: right -> left
        u = (tb % 3) / 3.0
        t0 = int(round(f - (tb - leg * 3) * BEAT))
        t1 = t0 + 3 * BEAT
        src, dst = ("l", "r") if leg == 0 else ("r", "l")
        pos = palms[t0 % N][src].lerp(palms[t1 % N][dst], u)
        pos.z += 0.5 * 4 * u * (1 - u)
        return pos

    def per_frame(f, t):
        for i, b in enumerate(balls):
            V.key_object(b, "juggle", f, loc=tuple(ball_pos(i, f)), scale=1.0 + 0.03 * math.sin(2 * math.pi * (f / N + i / 3.0)))

    compose(c, "juggle", "Idle_Loop", over=lambda f, t: {"quat": {**hand_pose("l", t), **hand_pose("r", t)}}, frames=N, per_frame=per_frame)
    a = person_actor(
        c,
        "juggler",
        "Juggler",
        0.52,
        [
            {"id": "default", "name": "Rose", "materials": {}},
            {"id": "circus", "name": "Circus", "materials": {"shirt": "#E5484D", "pants": "#FFFDF6", "hat": "#74B9E8", "shoes": "#5A4636"}},
            {"id": "mint", "name": "Mint", "materials": {"shirt": "#7CC9A2", "pants": "#E8C547", "hat": "#C19BE0", "hat_pom": "#FFFDF6"}},
        ],
        nodes={"balls": ["ball_0", "ball_1", "ball_2"], "ballsNote": "hidden at rest (scale 0.001); the juggle clip scales them to 1 and flies them"},
    )
    a.rest_pose = {"ball_%d" % i: {"scale": 0.001} for i in range(3)}
    return a



def dog_walker():
    pal = dict(skin=V.PAL["skinB"], shirt="#C19BE0", pants="#6F8FB8", shoes="#8A5F3E", hair="#6B4A3A")
    spec = dict(sex="female", hair=None, dome_hair=True, bob=True, blush=False, colors=pal, sleeve="long", head_k=1.4, body_tris=270, coat=0.22)
    c = build_person(spec)
    mat("beanie", "#F6B26B")
    mat("scarf", "#FFFDF6")
    mat("leash", "#E5484D")

    def acc(c, ex):
        hc, hr = c.hc, c.hr
        dome(ex, c, "beanie", z0=0.34, scale=1.06, cuff=1.07, seg=10)
        ex.sphere(0.04, at=(hc.x, hc.y + 0.008, hc.z + hr.z * 1.06), mat="beanie", seg=6, rings=3, bone="Head")
        ex.torus(0.11, 0.032, at=(0, c.pivot.y, c.z_neck + 0.005), mat="scarf", seg=9, tube=4, bone="neck_01")

    finish_person(c, acc)
    arm = c.arm

    # the pug (Quaternius farm animals) walks ahead on the right side
    pug = FL.load_animal("Pug", prefix="pug_", target_len=0.62, tris=330)
    pug["arm"].location = (-0.34, -0.78, 0.0)
    pug["arm"].rotation_euler = (0, 0, 0)
    pug_arm = pug["arm"]
    # leash: hand -> collar (static; the right arm is held in the same pose in every clip)
    hold_up = CL.side_vec(-1, 0.45, 0.45, -0.75)
    hold_low = CL.side_vec(-1, 0.1, 0.9, -0.3)

    def hold(t):
        sway = math.sin(2 * math.pi * t)
        low = Vector(hold_low) + Vector((0, 0, 0.02 * sway))
        return {"quat": arm_quats(c, "r", hold_up, low)}

    # measure the right palm in the held pose
    for bn, q in arm_quats(c, "r", hold_up, hold_low).items():
        arm.pose.bones[bn].rotation_quaternion = q
    bpy.context.view_layer.update()
    palm = arm.pose.bones["hand_r"].head.copy()
    for pb in arm.pose.bones:
        pb.rotation_quaternion = (1, 0, 0, 0)
    collar = Vector((pug_arm.location.x, pug_arm.location.y - 0.17, 0.33))
    lb = Builder("leash")
    mid = (palm + collar) / 2
    mid.z -= 0.08
    lb.line(palm, mid, 0.007, mat="leash", seg=3)
    lb.line(mid, collar, 0.007, mat="leash", seg=3)
    lb.sphere(0.016, at=collar, mat="leash", seg=5, rings=3)
    leash = lb.build("leash")
    leash.parent = arm

    idle_pose_for_ao(c)
    V.bake_ao(rest=False)
    end_ao(c)
    standard_clips(c, wave_side="l", hold=hold)
    # push the pug's clips onto the same tracks
    FL.push_pug_clips(pug, {"idle": ("Idle", 60), "walk": ("Walk", 32), "run": ("Run", 22), "wave": ("Idle", 60), "cheer": ("Jump", 30)})
    a = person_actor(
        c,
        "dog_walker",
        "Dog walker and pug",
        0.52,
        [
            {"id": "default", "name": "Lilac", "materials": {}},
            {"id": "coral", "name": "Coral", "materials": {"shirt": "#F28B82", "beanie": "#74B9E8", "pants": "#4B5C84"}},
            {"id": "mint", "name": "Mint", "materials": {"shirt": "#7CC9A2", "beanie": "#E8C547", "pants": "#8A6F5A", "fur": "#E8D2B4"}},
        ],
        nodes={"pug": "pug_rig", "pugMesh": "pug_body", "leash": "leash"},
        anchors={"leash": "static node: hand_r (held pose) to the pug's collar; the pug trots at 2x the walker's step rate"},
    )
    return a


BUILDERS = {
    "person": person,
    "marshal": marshal,
    "jogger": jogger,
    "mail_carrier": mail_carrier,
    "balloon_kid": balloon_kid,
    "juggler": juggler,
    "dog_walker": dog_walker,
}

if __name__ == "__main__" or True:
    V.run(BUILDERS, WORK, ONLY)
