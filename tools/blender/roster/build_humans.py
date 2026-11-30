"""build_humans.py: Maya and Theo, two full-size adult coworkers built from the Quaternius Universal Base Characters (CC0).

blender -b --factory-startup -P tools/blender/roster/build_humans.py -- <workdir> [ids...]

Normal adult proportions (the vignette chibi heads are background-only). The pack's body is bare geometry with a painted
suit, so the clothes are real layers: shells of the body faces (trousers, top, cardigan, shoes) pushed out and smoothed so
muscle and anatomy soften, with straight hems. Hair is from the pack (Theo) or built from curl clusters on a scalp cap
(Maya: the free pack has no curly hairstyle). The face is geometry the engine can animate: eyes, brows and a mouth with
shape keys (blink, happy, sad, surprised, angry, open) exported as morph targets. The rig is the pack's own 65-bone
universal skeleton, in a T-pose, so the UAL clips retarget onto it exactly like they do onto a VRM.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import rlib as R  # noqa: E402
import vcommon as V  # noqa: E402
from vcommon import Builder, mat  # noqa: E402

args = V.args()
WORK = args[0] if args else os.path.join(V.ROOT, "work", "roster")
ONLY = [a for a in args[1:] if not a.startswith("--")]
STAGE = os.environ.get("CREW_STAGE", "full")

SOURCE = {
    "license": "CC0-1.0",
    "packs": ["Quaternius Universal Base Characters"],
    "derived": True,
}
NOTE = (
    "Derived work: Quaternius Universal Base Characters (CC0: rig, body, eyes, brows, hair) re-coloured to flat palette "
    "materials, with clothing layers, face shape keys and extra hair built in Blender (Crew-Original). Animated at run "
    "time by the Quaternius Universal Animation Library (CC0) through the retargeter."
)

LEAF = ("_leaf_", "_04_leaf")

PEOPLE = {
    "maya": dict(
        sex="female",
        name="Maya",
        skin="#C58B62",
        skin_shade="#B07650",
        eye="#3A2A22",
        hair_color="#3A271F",
        top="#E8C547",
        top_trim="#D2AE35",
        trousers="#4B5C84",
        trousers_trim="#3E4D70",
        shoes="#FFF9EE",
        sole="#DCD6CC",
        accent="#E0906A",
    ),
    "theo": dict(
        sex="male",
        name="Theo",
        skin="#E8B48C",
        skin_shade="#D49B72",
        eye="#4A3426",
        hair_color="#6A4A36",
        top="#FFF9EE",  # the tee under the cardigan
        cardigan="#6FA582",
        cardigan_trim="#5A8F6E",
        trousers="#8A93A8",
        trousers_trim="#737C92",
        shoes="#8A5F4A",
        sole="#4A3A30",
        accent="#6FA582",
    ),
}


def fmat(name, hexv):
    return mat(name, hexv)



class Measure:
    """T-pose landmarks read off the rig (Blender metres)."""

    def __init__(self, arm):
        B = arm.data.bones
        self.pelvis_z = B["pelvis"].head_local.z
        self.neck_z = B["neck_01"].head_local.z
        self.head_z = B["Head"].head_local.z
        self.shoulder_x = B["upperarm_l"].head_local.x
        self.elbow_x = B["lowerarm_l"].head_local.x
        self.wrist_x = B["hand_l"].head_local.x
        self.knee_z = B["calf_l"].head_local.z
        self.ankle_z = B["foot_l"].head_local.z
        self.thigh_z = B["thigh_l"].head_local.z
        self.chest_z = B["spine_03"].head_local.z
        self.arm_z = B["upperarm_l"].head_local.z
        self.neck_y = B["neck_01"].head_local.y
        self.neck_r = 0.06


def measure_neck(M, body):
    """Radius of the neck column just above its base (from the body vertices)."""
    ring = [v.co for v in body.data.vertices if M.neck_z + 0.025 < v.co.z < M.neck_z + 0.045 and abs(v.co.x) < 0.1]
    if ring:
        M.neck_r = max(math.hypot(p.x, p.y - M.neck_y) for p in ring)
    return M.neck_r


def in_leg(co, m):
    return co.z < m.pelvis_z - 0.04 and abs(co.x) < 0.30


def prune_leaf_bones(arm):
    V.select_only([arm])
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    for b in list(eb):
        if "leaf" in b.name:
            eb.remove(b)
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"


def leaf_parent(name):
    """The joint a pruned leaf bone's weight goes to: index_04_leaf_l -> index_03_l, ball_leaf_l -> ball_l."""
    if name.startswith("ball_leaf"):
        return "ball_" + name[-1]
    parts = name.split("_")  # e.g. index 04 leaf l
    return "%s_03_%s" % (parts[0], parts[-1])


def drop_leaf_groups(ob):
    """Fold the weights of the leaf (fingertip / toe-tip) bones into their parents, then remove those groups. Without
    this the exporter parks the fingertip vertices on a 'neutral bone' that never moves (long spikes from the hands)."""
    vg = ob.vertex_groups
    leaves = {g.index: leaf_parent(g.name) for g in vg if "leaf" in g.name}
    if not leaves:
        return
    for v in ob.data.vertices:
        add = {}
        for ge in v.groups:
            if ge.group in leaves:
                add[leaves[ge.group]] = add.get(leaves[ge.group], 0.0) + ge.weight
        for name, w in add.items():
            if name not in vg:
                vg.new(name=name)
            vg[name].add([v.index], w, "ADD")
    for g in [g for g in vg if "leaf" in g.name]:
        vg.remove(g)



def eye_centers(eyes):
    pts = [eyes.matrix_world @ v.co for v in eyes.data.vertices]
    left = [p for p in pts if p.x > 0]
    right = [p for p in pts if p.x < 0]

    def mid(ps):
        return Vector((sum(p.x for p in ps) / len(ps), sum(p.y for p in ps) / len(ps), sum(p.z for p in ps) / len(ps)))

    return mid(left), mid(right)


def build_face(arm, body, eyes_src, brows_src, spec, M):
    """Eyes (an ellipsoid pair with a highlight), brows and a mouth, skinned to Head, with shape keys."""
    el, er = eye_centers(eyes_src)
    ez = (el.z + er.z) / 2
    ey = el.y
    eye_x = el.x
    # head size from the skull vertices
    hv = R.head_vertices(body, arm)
    face_front = min(v.y for v in hv)  # most forward (Blender -Y) head vertex
    chin_z = min(v.z for v in hv)
    face_h = ez - chin_z
    iris = fmat("%s_eye" % spec["name"].lower(), spec["eye"])
    white = fmat("eye_white", "#FFFFFF")
    b = Builder("eyes")
    for sx in (1, -1):
        c = (sx * eye_x, ey - 0.0035, ez)
        b.sphere((0.0072, 0.0045, 0.0092), at=c, mat=iris, seg=14, rings=8, bone="Head")
        b.sphere((0.0022, 0.0016, 0.0024), at=(sx * eye_x - 0.0016 * sx, ey - 0.0076, ez + 0.0032), mat=white, seg=6, rings=4, bone="Head")
    eyes = V.mesh_obj("Eyes", b, parent=arm)
    R.arm_modifier(eyes, arm)

    # brows: the pack's eyebrow mesh, recoloured
    brows = brows_src
    brows.name = brows.data.name = "Brows"
    R.set_material(brows, fmat("%s_brow" % spec["name"].lower(), spec.get("brow", spec["hair_color"])))
    # mouth: a small curved tube on the lower face
    mz = chin_z + face_h * 0.34
    near = [v.y for v in hv if abs(v.x) < 0.012 and abs(v.z - mz) < 0.006]
    my = (min(near) if near else face_front + 0.012) - 0.0015
    mouth_m = fmat("mouth", "#8E4A48")
    mb = Builder("mouth")
    rings = []
    n = 9
    for i in range(n):
        t = (i / (n - 1)) * 2 - 1
        x = t * 0.0165
        z = mz - 0.0011 * (1 - t * t) * 0.0  # flat line at rest; shape keys curve it
        rings.append(((x, my, z), 0.0016 if 0 < i < n - 1 else 0.0004, 0.0016 if 0 < i < n - 1 else 0.0004))
    mb.loft(rings, seg=6, mat=mouth_m, bone="Head", caps=True)
    mouth = V.mesh_obj("Mouth", mb, parent=arm)
    R.arm_modifier(mouth, arm)
    return eyes, brows, mouth, dict(ez=ez, ey=ey, eye_x=eye_x, mz=mz, my=my, chin_z=chin_z, front=face_front)


def face_keys(eyes, brows, mouth, info):
    ez, eye_x = info["ez"], info["eye_x"]

    def eye_fn(scale_z, dz=0.0, scale_x=1.0):
        def f(i, co):
            return Vector((eye_x * (1 if co.x > 0 else -1) + (co.x - eye_x * (1 if co.x > 0 else -1)) * scale_x, co.y, ez + dz + (co.z - ez) * scale_z))

        return f

    R.shape_key(eyes, "blink", eye_fn(0.10))
    R.shape_key(eyes, "happy", eye_fn(0.42, dz=-0.0012))
    R.shape_key(eyes, "sad", eye_fn(0.8, dz=-0.0018))
    R.shape_key(eyes, "surprised", eye_fn(1.22, scale_x=1.1))
    R.shape_key(eyes, "angry", eye_fn(0.7, dz=-0.0006))
    bz = sum((brows.matrix_world @ v.co).z for v in brows.data.vertices) / len(brows.data.vertices)

    def brow_fn(raise_=0.0, tilt=0.0):
        # tilt > 0: the inner end drops (angry), tilt < 0: the inner end rises (sad)
        def f(i, co):
            side = 1 if co.x > 0 else -1
            inner = 1.0 - min(1.0, abs(co.x) / (eye_x * 1.9))
            return Vector((co.x, co.y, co.z + raise_ - tilt * (inner - 0.5) * 0.012))

        return f

    R.shape_key(brows, "surprised", brow_fn(raise_=0.011))
    R.shape_key(brows, "happy", brow_fn(raise_=0.004))
    R.shape_key(brows, "sad", brow_fn(raise_=0.002, tilt=-1.0))
    R.shape_key(brows, "angry", brow_fn(raise_=-0.004, tilt=1.0))
    mz, my = info["mz"], info["my"]

    def mouth_fn(curve=0.0, open_=0.0, narrow=1.0):
        def f(i, co):
            x = co.x * narrow
            u = min(1.0, abs(co.x) / 0.0165)
            z = co.z + curve * u * u * 0.006 - curve * 0.002
            if open_:
                z = co.z - open_ * 0.0075 * (1 - u * u)
            return Vector((x, co.y, z))

        return f

    R.shape_key(mouth, "smile", mouth_fn(curve=1.0))
    R.shape_key(mouth, "sad", mouth_fn(curve=-0.8))
    R.shape_key(mouth, "open", mouth_fn(open_=1.0, narrow=0.65))



def curls(spec_name, arm, color, seed=3):
    """Maya's curls: clusters of soft spheres around the crown and sides on a scalp cap, falling to the shoulders."""
    rnd = random.Random(seed)
    b = Builder("curls")
    m = fmat("%s_hair" % spec_name, color)
    cx, cy, cz = 0.0, 0.012, 1.69  # head centre (Blender)
    # scalp cap: a slightly flattened sphere
    b.sphere((0.092, 0.101, 0.088), at=(cx, cy + 0.006, cz + 0.014), mat=m, seg=18, rings=10, bone="Head")
    # curl ring: spheres on a dome shell
    placed = []
    for ring in range(5):
        elev = math.radians(18 + ring * 17)
        count = 11 - ring * 2
        for k in range(count):
            az = 2 * math.pi * (k + rnd.random() * 0.4) / count
            r = 0.104 + rnd.random() * 0.012
            x = cx + math.sin(az) * math.cos(elev) * r
            y = cy + 0.006 + math.cos(az) * math.cos(elev) * r * 1.02
            z = cz + 0.002 + math.sin(elev) * r * 0.96
            if y < cy - 0.045 and z < cz + 0.045 and abs(x) < 0.07:
                continue  # leave the face open: forehead line and cheeks
            s = 0.026 + rnd.random() * 0.01
            placed.append((x, y, z, s))
    # a fringe of curls around the hairline and a few at the nape / shoulders
    for k in range(9):
        a = math.radians(-70 + k * 17.5)
        placed.append((math.sin(a) * 0.092, cy - 0.052 - 0.004 * abs(math.sin(a)), cz + 0.062 - 0.006 * abs(a), 0.023))
    for k in range(7):
        a = math.radians(95 + k * 25)
        placed.append((math.sin(a) * 0.1, cy + 0.07 + 0.01 * rnd.random(), cz - 0.012 - 0.03 * rnd.random(), 0.026))
    for k in range(6):
        sx = -1 if k % 2 else 1
        placed.append((sx * (0.095 + 0.008 * rnd.random()), cy + 0.03 + 0.012 * (k // 2), cz - 0.045 - 0.028 * (k // 2), 0.026))
    for x, y, z, s in placed:
        b.sphere((s, s * 0.98, s * 0.95), at=(x, y, z), mat=m, seg=8, rings=6, bone="Head")
    ob = V.mesh_obj("Hair", b, parent=arm)
    R.arm_modifier(ob, arm)
    return ob


def hoops(arm, color):
    b = Builder("hoops")
    m = fmat("brass", color)
    for sx in (1, -1):
        b.torus(0.0125, 0.0022, at=(sx * 0.0885, 0.016, 1.636), mat=m, rot=(0, 90, 0), seg=14, tube=5, bone="Head")
    ob = V.mesh_obj("Hoops", b, parent=arm)
    R.arm_modifier(ob, arm)
    return ob


def glasses(arm, info, color="#4A4547"):
    b = Builder("glasses")
    m = fmat("frame", color)
    ez, ey, ex = info["ez"], info["ey"], info["eye_x"]
    for sx in (1, -1):
        b.torus(0.0135, 0.0013, at=(sx * ex, ey - 0.0105, ez), mat=m, rot=(90, 0, 0), seg=18, tube=5, bone="Head")
    b.box((0.0125, 0.002, 0.002), at=(0, ey - 0.0105, ez + 0.003), mat=m, bone="Head")
    for sx in (1, -1):
        b.box((0.0018, 0.098, 0.002), at=(sx * (ex + 0.0145), ey + 0.036, ez + 0.0005), mat=m, bone="Head")
    ob = V.mesh_obj("Glasses", b, parent=arm)
    R.arm_modifier(ob, arm)
    return ob



def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def torso_arm_keep(M, hem, sleeve_x, neck_cut):
    """Predicate for a top: from the hem up to the neckline, and the arms out to sleeve_x."""
    sx = M.shoulder_x

    def keep(c):
        if c.z < hem or abs(c.x) > sleeve_x:
            return False
        if c.z < M.arm_z - 0.1:
            return True  # ribs, waist and hips (wider than the shoulder joint)
        if abs(c.x) <= sx + 0.015:
            return c.z <= M.neck_z + 0.07  # the neckline itself follows the skin weights (skip_groups)
        return c.z < M.arm_z + 0.1

    return keep


def clothes(spec, arm, body, M):
    """Returns the clothing objects. Body must already be bisected on every hem / cuff plane."""
    parts = []
    who = spec["name"].lower()
    neck_cut = M.neck_z - 0.012
    if who == "maya":
        hem_top = M.pelvis_z - 0.075  # a sweater that lands just below the hip bones
        sleeve = M.elbow_x + 0.5 * (M.wrist_x - M.elbow_x)
        top_mat = fmat("maya_top", spec["top"])
        pants = fmat("maya_trousers", spec["trousers"])
        shoe = fmat("maya_shoes", spec["shoes"])
        parts.append(R.shell(body, "maya_top", torso_arm_keep(M, hem_top, sleeve, neck_cut), 0.026, 10, 0.6, top_mat, clearance=0.016, skip_groups=("neck_01", "Head")))
        leg_hem = M.ankle_z + 0.035
        parts.append(
            R.shell(
                body,
                "maya_trousers",
                lambda c: c.z < hem_top + 0.02 and c.z > leg_hem and abs(c.x) < 0.30,
                lambda co: 0.009 + 0.026 * smoothstep(M.knee_z + 0.15, leg_hem, co.z),
                4,
                0.55,
                pants,
                clearance=0.006,
            )
        )
        sole = fmat("maya_sole", spec["sole"])
        for side in (1, -1):
            parts.append(R.foot_shell(body, "maya_shoe_%d" % side, side, M.ankle_z + 0.03, 0.011, shoe, sole, 0.019, smooth=2))
    else:  # theo
        hem = M.pelvis_z - 0.085
        cardi = fmat("theo_cardigan", spec["cardigan"])
        tee = fmat("theo_tee", spec["top"])
        pants = fmat("theo_trousers", spec["trousers"])
        shoe = fmat("theo_shoes", spec["shoes"])
        leg_hem = M.ankle_z + 0.05
        base_keep = torso_arm_keep(M, hem, M.wrist_x - 0.012, neck_cut)

        def cardi_keep(c):
            if not base_keep(c):
                return False
            # open front: a V from the chest down the middle
            return not (c.y < -0.01 and c.z > hem + 0.04 and abs(c.x) < 0.04)

        parts.append(R.shell(body, "theo_cardigan", cardi_keep, 0.034, 8, 0.6, cardi, clearance=0.02, skip_groups=("neck_01", "Head")))
        parts.append(R.shell(body, "theo_tee", torso_arm_keep(M, hem, M.shoulder_x + 0.03, neck_cut), 0.012, 3, 0.6, tee, clearance=0.007, skip_groups=("neck_01", "Head")))
        parts.append(
            R.shell(
                body,
                "theo_trousers",
                lambda c: c.z < hem + 0.02 and c.z > leg_hem and abs(c.x) < 0.30,
                lambda co: 0.009 + 0.004 * smoothstep(M.knee_z, leg_hem, co.z),
                4,
                0.55,
                pants,
                clearance=0.006,
            )
        )
        sole = fmat("theo_sole", spec["sole"])
        for side in (1, -1):
            parts.append(R.foot_shell(body, "theo_shoe_%d" % side, side, M.ankle_z + 0.05, 0.012, shoe, sole, 0.021, smooth=2))
    return parts



def build(pid):
    spec = PEOPLE[pid]
    V.reset()
    arm, body, eyes_src, brows_src = R.load_base(spec["sex"])
    arm.name = arm.data.name = "rig"
    M = Measure(arm)
    measure_neck(M, body)
    prune_leaf_bones(arm)
    for o in (body, eyes_src, brows_src):
        drop_leaf_groups(o)
    body.name = body.data.name = "Body"
    # edge loops on every hem and cuff plane
    planes = [
        (Vector((0, 0, M.pelvis_z - (0.075 if pid == "maya" else 0.085))), Vector((0, 0, 1))),
        (Vector((0, 0, M.pelvis_z - (0.075 if pid == "maya" else 0.085) + 0.035)), Vector((0, 0, 1))),
        (Vector((0, 0, M.ankle_z + (0.035 if pid == "maya" else 0.05))), Vector((0, 0, 1))),
        (Vector((0, 0, M.neck_z - 0.012)), Vector((0, 0, 1))),
        (Vector((0.04, 0, 0)), Vector((1, 0, 0))),
        (Vector((-0.04, 0, 0)), Vector((1, 0, 0))),
        (Vector((M.elbow_x + 0.5 * (M.wrist_x - M.elbow_x), 0, 0)), Vector((1, 0, 0))),
        (Vector((-(M.elbow_x + 0.5 * (M.wrist_x - M.elbow_x)), 0, 0)), Vector((1, 0, 0))),
        (Vector((M.wrist_x - 0.012, 0, 0)), Vector((1, 0, 0))),
        (Vector((-(M.wrist_x - 0.012), 0, 0)), Vector((1, 0, 0))),
    ]
    if pid == "theo":
        R.soften(body, lambda co: co.z > M.pelvis_z - 0.1, iterations=3, factor=0.5)
    R.bisect(body, planes)
    skin = fmat("%s_skin" % pid, spec["skin"])
    R.set_material(body, skin)
    eyes, brows, mouth, info = build_face(arm, body, eyes_src, brows_src, spec, M)
    bpy.data.objects.remove(eyes_src, do_unlink=True)
    clothes_parts = clothes(spec, arm, body, M)
    extras = []
    if pid == "maya":
        extras.append(curls(pid, arm, spec["hair_color"]))
        extras.append(hoops(arm, "#E8C547"))
    else:
        hair = R.import_hair("Hair_SimpleParted")
        R.decimate(hair, 900, symmetric=False)
        R.set_material(hair, fmat("theo_hair", spec["hair_color"]))
        R.bind_to_bone(hair, "Head")
        R.arm_modifier(hair, arm)
        beard = R.import_hair("Hair_Beard")
        R.decimate(beard, 700, symmetric=False)
        R.set_material(beard, fmat("theo_beard", spec["hair_color"]))
        R.bind_to_bone(beard, "Head")
        R.arm_modifier(beard, arm)
        extras += [hair, beard, glasses(arm, info)]
    collar_color = spec["top_trim"] if pid == "maya" else spec["cardigan_trim"]
    main_top = clothes_parts[0]
    pts = R.boundary_points(main_top, M.neck_z - 0.1, M.neck_z + 0.2, xmax=0.14)
    if len(pts) > 6:
        cb = R.loop_tube(pts, Vector((0, M.neck_y, 0)), 0.0085, fmat("%s_collar" % pid, collar_color), "spine_03", "Collar")
        collar = V.mesh_obj("Collar", cb, parent=arm)
        R.arm_modifier(collar, arm)
        clothes_parts.append(collar)
    for o in clothes_parts:
        R.arm_modifier(o, arm)
    R.arm_modifier(body, arm)
    R.arm_modifier(brows, arm)
    return dict(arm=arm, body=body, eyes=eyes, brows=brows, mouth=mouth, clothes=clothes_parts, extras=extras, info=info, spec=spec)


def finish(ctx, pid):
    face_keys(ctx["eyes"], ctx["brows"], ctx["mouth"], ctx["info"])
    arm = ctx["arm"]
    arm.location = (0, 0, 0)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    names = {o.name for o in meshes}
    path = os.path.join(WORK, pid + ".glb")
    os.makedirs(WORK, exist_ok=True)
    R.export_glb(path, animations=False, morph=True)
    tris = sum(V.tris(o) for o in meshes)
    R.write_meta(
        WORK,
        pid,
        {
            "id": pid,
            "name": ctx["spec"]["name"],
            "tris": tris,
            "meshes": sorted(names),
            "materials": sorted({m.name for o in meshes for m in o.data.materials if m}),
            "source": SOURCE,
            "note": NOTE,
        },
    )
    print("BUILT", pid, tris, "tris")


def main():
    os.makedirs(WORK, exist_ok=True)
    for pid in PEOPLE:
        if ONLY and pid not in ONLY:
            continue
        ctx = build(pid)
        if STAGE == "preview":
            R.preview(os.path.join(WORK, pid + "_prev.png"), views=("front", "iso"), size=900)
            R.preview(os.path.join(WORK, pid + "_head.png"), views=("front", "iso"), size=700, zoom=0.5, center=Vector((0, 0, 1.64)))
            c = os.environ.get("CREW_CENTER")
            if c:
                cc = Vector([float(x) for x in c.split(",")])
                R.preview(os.path.join(WORK, pid + "_zoom.png"), views=tuple(os.environ.get("CREW_VIEWS", "front,side").split(",")), size=700, zoom=float(os.environ.get("CREW_ZOOM", "0.6")), center=cc)
        else:
            finish(ctx, pid)


if __name__ == "__main__":
    main()
