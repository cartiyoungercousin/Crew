"""build_cast3.py: Jonah, Priya, Gus and Mei, four more full-size adult coworkers (cast v3), built like Maya and Theo.

blender -b --factory-startup -P tools/blender/roster/build_cast3.py -- <workdir> [ids...]

Same recipe as build_humans.py (which this reuses for the measurements, the face, the shape keys and the export): the Quaternius
Universal Base Characters (CC0) body and rig, a flat-palette skin, clothing as shells of the body faces (pushed out, smoothed,
straight hems), the pack's hairstyles (re-coloured, decimated) and a face the engine can animate. Each one is a different adult
in a different outfit: Jonah (a periwinkle hoodie), Priya (a long lilac cardigan), Gus (an older man in a knitted vest with his
sleeves rolled), Mei (a rose turtleneck and jeans). CREW_STAGE=preview writes pictures instead of the GLB.
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import build_humans as H  # noqa: E402
import rlib as R  # noqa: E402
import vcommon as V  # noqa: E402
from vcommon import Builder, mat  # noqa: E402

WORK = H.WORK
ONLY = H.ONLY
STAGE = H.STAGE

CAST = {
    "jonah": dict(
        sex="male",
        name="Jonah",
        skin="#7A4C35",
        eye="#2A1E19",
        hair="Hair_Buzzed",
        hair_color="#1E1A19",
        beard=None,
        top="#6F86D6",  # the hoodie
        top_trim="#5C72C2",  # ribbing
        pocket="#6279CB",
        string="#F4EFE6",
        trousers="#9AA0A8",  # joggers
        trousers_trim="#868C95",
        shoes="#F2EFE8",
        sole="#8E8579",
        accent="#6F86D6",
        body_soften=3,
    ),
    "priya": dict(
        sex="female",
        name="Priya",
        skin="#9A6240",
        eye="#2A1E19",
        hair="Hair_Long",
        hair_color="#231B1A",
        top="#EFE8DD",  # the tee under the cardigan
        cardigan="#B28FD6",
        cardigan_trim="#9873C0",
        trousers="#3F4A66",
        trousers_trim="#343E58",
        shoes="#A9794F",
        sole="#6A4E37",
        accent="#B28FD6",
    ),
    "gus": dict(
        sex="male",
        name="Gus",
        skin="#EDBE9E",
        eye="#3D4A52",
        hair="Hair_Buzzed",
        hair_color="#CFCBC4",
        brow="#DAD6CE",
        beard="Hair_Beard",
        top="#FFF9EE",  # the shirt
        vest="#8E3B46",
        vest_trim="#722F38",
        trousers="#B9AA8A",
        trousers_trim="#A09272",
        shoes="#6E4A38",
        sole="#3E2E26",
        accent="#8E3B46",
        body_soften=4,
        belly=0.034,
    ),
    "mei": dict(
        sex="female",
        name="Mei",
        skin="#F3CFAE",
        eye="#2A1E19",
        hair="Hair_Buns",
        hair_color="#1D1819",
        top="#E58FA8",  # the turtleneck
        top_trim="#D17794",
        trousers="#6F8FB8",  # jeans
        trousers_trim="#5F7EA6",
        shoes="#3F4A66",
        sole="#F4EFE6",
        accent="#E58FA8",
    ),
}

smooth = H.smoothstep


def plane_z(z):
    return (Vector((0, 0, z)), Vector((0, 0, 1)))


def plane_x(x):
    return (Vector((x, 0, 0)), Vector((1, 0, 0)))


def apply_world(ob):
    """Bake the object's own transform into its vertices (the pack's female hair carries a 0.01 scale and a rotation)."""
    mw = ob.matrix_world.copy()
    for v in ob.data.vertices:
        v.co = mw @ v.co
    ob.parent = None
    ob.matrix_world = Matrix.Identity(4)
    ob.data.update()


def add_hair(arm, style, color, tag, tris=900, crop=None):
    hair = R.import_hair(style)
    apply_world(hair)
    if crop is not None:
        bm = bmesh.new()
        bm.from_mesh(hair.data)
        drop = [f for f in bm.faces if crop(sum((v.co for v in f.verts), Vector()) / len(f.verts))]
        bmesh.ops.delete(bm, geom=drop, context="FACES")
        for v in list(bm.verts):
            if not v.link_faces:
                bm.verts.remove(v)
        bm.to_mesh(hair.data)
        bm.free()
    R.decimate(hair, tris, symmetric=False)
    R.set_material(hair, mat("%s_%s" % (tag, "hair" if style != "Hair_Beard" else "beard"), color))
    R.bind_to_bone(hair, "Head")
    R.arm_modifier(hair, arm)
    hair.name = hair.data.name = "Hair" if style != "Hair_Beard" else "Beard"
    return hair


def front_y(ob, x, z, window=0.02):
    """The most forward (smallest Y) vertex of `ob` near (x, z): where a string or a button sits."""
    ys = [v.co.y for v in ob.data.vertices if abs(v.co.x - x) < window and abs(v.co.z - z) < window]
    return min(ys) if ys else None



def clothes(pid, spec, arm, body, M):
    """(parts, collar_source) for one character; body is already bisected on every plane used here."""
    parts = []
    neck_cut = M.neck_z - 0.012
    mats = lambda suffix, key: mat("%s_%s" % (pid, suffix), spec[key])  # noqa: E731
    if pid == "jonah":
        hem = M.pelvis_z - 0.095
        wrist = M.wrist_x - 0.012
        hoodie = mats("hoodie", "top")
        rib = mats("rib", "top_trim")
        keep = H.torso_arm_keep(M, hem, wrist, neck_cut)
        main = R.shell(body, "jonah_hoodie", keep, 0.040, 8, 0.6, hoodie, clearance=0.026, skip_groups=("neck_01", "Head"))
        parts.append(main)
        # ribbing: the hem band and the cuffs, a touch thicker and darker
        parts.append(R.shell(body, "jonah_hem", lambda c: hem <= c.z < hem + 0.055 and abs(c.x) < 0.30, 0.046, 3, 0.5, rib, clearance=0.03, skip_groups=("neck_01", "Head")))
        for side in (1, -1):
            parts.append(R.shell(body, "jonah_cuff_%d" % side, lambda c, s=side: s * c.x > wrist - 0.055 and s * c.x < wrist + 0.002 and c.z > M.arm_z - 0.1, 0.040, 3, 0.5, rib, clearance=0.026))
        # the kangaroo pocket: a raised panel on the belly
        parts.append(
            R.shell(body, "jonah_pocket", lambda c: c.y < -0.02 and hem + 0.07 <= c.z < hem + 0.19 and abs(c.x) < 0.145, 0.056, 3, 0.5, mats("pocket", "pocket"), clearance=0.03, skip_groups=("neck_01", "Head"))
        )
        leg_hem = M.ankle_z + 0.06
        pants = mats("joggers", "trousers")
        parts.append(
            R.shell(
                body,
                "jonah_joggers",
                lambda c: c.z < hem + 0.02 and c.z > leg_hem and abs(c.x) < 0.30,
                lambda co: 0.016 - 0.008 * smooth(M.knee_z - 0.05, leg_hem, co.z),
                4,
                0.55,
                pants,
                clearance=0.006,
            )
        )
        parts.append(R.shell(body, "jonah_ankle", lambda c: leg_hem <= c.z < leg_hem + 0.05 and abs(c.x) < 0.30, 0.009, 2, 0.5, mats("ankle", "trousers_trim"), clearance=0.004))
        shoe, sole = mats("shoes", "shoes"), mats("sole", "sole")
        for side in (1, -1):
            parts.append(R.foot_shell(body, "jonah_shoe_%d" % side, side, M.ankle_z + 0.05, 0.014, shoe, sole, 0.024, smooth=2))
        return parts, main
    if pid == "priya":
        hem = M.pelvis_z - 0.17  # a long cardigan: mid-thigh
        top = mats("tee", "top")
        cardi = mats("cardigan", "cardigan")
        band = mats("band", "cardigan_trim")
        base_keep = H.torso_arm_keep(M, hem, M.wrist_x - 0.012, neck_cut)

        def open_front(c):
            return not (c.y < -0.01 and c.z > hem + 0.19 and abs(c.x) < 0.045)

        main = R.shell(body, "priya_cardigan", lambda c: base_keep(c) and open_front(c), 0.032, 8, 0.6, cardi, clearance=0.02, skip_groups=("neck_01", "Head"))
        parts.append(main)
        # the button band down both front edges, the hem and the cuffs
        parts.append(R.shell(body, "priya_front_band", lambda c: base_keep(c) and c.y < -0.01 and c.z > hem + 0.19 and 0.045 <= abs(c.x) < 0.075, 0.037, 3, 0.5, band, clearance=0.024, skip_groups=("neck_01", "Head")))
        parts.append(R.shell(body, "priya_hem", lambda c: hem <= c.z < hem + 0.04 and abs(c.x) < 0.30, 0.037, 3, 0.5, band, clearance=0.024))
        for side in (1, -1):
            parts.append(R.shell(body, "priya_cuff_%d" % side, lambda c, s=side: s * c.x > M.wrist_x - 0.07 and s * c.x < M.wrist_x - 0.011 and c.z > M.arm_z - 0.1, 0.0345, 3, 0.5, band, clearance=0.02))
        parts.append(R.shell(body, "priya_tee", H.torso_arm_keep(M, hem + 0.14, M.shoulder_x + 0.03, neck_cut), 0.012, 3, 0.6, top, clearance=0.007, skip_groups=("neck_01", "Head")))
        leg_hem = M.ankle_z + 0.045
        parts.append(
            R.shell(
                body,
                "priya_trousers",
                lambda c: c.z < M.pelvis_z + 0.02 and c.z > leg_hem and abs(c.x) < 0.30,
                lambda co: 0.009 + 0.012 * smooth(M.knee_z + 0.1, leg_hem, co.z),
                4,
                0.55,
                mats("trousers", "trousers"),
                clearance=0.006,
            )
        )
        shoe, sole = mats("shoes", "shoes"), mats("sole", "sole")
        for side in (1, -1):
            parts.append(R.foot_shell(body, "priya_shoe_%d" % side, side, M.ankle_z + 0.04, 0.011, shoe, sole, 0.018, smooth=2))
        return parts, main
    if pid == "gus":
        hem = M.pelvis_z - 0.075
        shirt = mats("shirt", "top")
        vest = mats("vest", "vest")
        vtrim = mats("vest_trim", "vest_trim")
        sleeve = M.elbow_x + 0.015  # rolled to just below the elbow

        def vest_keep(c):
            if c.z < hem or abs(c.x) > 0.30:
                return False
            if c.z < M.arm_z - 0.1:
                return True
            return abs(c.x) <= M.shoulder_x - 0.012 and c.z <= M.neck_z + 0.07

        parts.append(R.shell(body, "gus_shirt", H.torso_arm_keep(M, hem - 0.01, sleeve, neck_cut), 0.014, 4, 0.6, shirt, clearance=0.008, skip_groups=("neck_01", "Head")))
        for side in (1, -1):  # the rolled cuffs
            parts.append(R.shell(body, "gus_cuff_%d" % side, lambda c, s=side: s * c.x > sleeve - 0.05 and s * c.x < sleeve + 0.002 and c.z > M.arm_z - 0.1, 0.021, 3, 0.5, shirt, clearance=0.014))
        main = R.shell(body, "gus_vest", vest_keep, 0.030, 8, 0.6, vest, clearance=0.019, skip_groups=("neck_01", "Head"))
        parts.append(main)
        parts.append(R.shell(body, "gus_vest_hem", lambda c: vest_keep(c) and c.z < hem + 0.04, 0.035, 3, 0.5, vtrim, clearance=0.022, skip_groups=("neck_01", "Head")))
        leg_hem = M.ankle_z + 0.05
        parts.append(
            R.shell(
                body,
                "gus_trousers",
                lambda c: c.z < hem + 0.04 and c.z > leg_hem and abs(c.x) < 0.30,
                lambda co: 0.011 + 0.006 * smooth(M.knee_z, leg_hem, co.z),
                4,
                0.55,
                mats("trousers", "trousers"),
                clearance=0.006,
            )
        )
        shoe, sole = mats("shoes", "shoes"), mats("sole", "sole")
        for side in (1, -1):
            parts.append(R.foot_shell(body, "gus_shoe_%d" % side, side, M.ankle_z + 0.05, 0.013, shoe, sole, 0.021, smooth=2))
        return parts, parts[0]  # the collar follows the shirt's neckline
    # mei
    hem = M.pelvis_z - 0.06  # a cropped, slightly boxy turtleneck
    top = mats("turtleneck", "top")
    trim = mats("roll", "top_trim")
    main = R.shell(body, "mei_top", H.torso_arm_keep(M, hem, M.wrist_x - 0.012, neck_cut), 0.027, 10, 0.6, top, clearance=0.016, skip_groups=("neck_01", "Head"))
    parts.append(main)
    parts.append(R.shell(body, "mei_hem", lambda c: hem <= c.z < hem + 0.03 and abs(c.x) < 0.30, 0.031, 3, 0.5, trim, clearance=0.02))
    for side in (1, -1):
        parts.append(R.shell(body, "mei_cuff_%d" % side, lambda c, s=side: s * c.x > M.wrist_x - 0.05 and s * c.x < M.wrist_x - 0.011 and c.z > M.arm_z - 0.1, 0.0305, 3, 0.5, trim, clearance=0.016))
    # the turtleneck: a tube up the neck with a rolled top
    parts.append(R.shell(body, "mei_neck", lambda c: M.neck_z - 0.012 <= c.z < M.neck_z + 0.062 and abs(c.x) < 0.08, 0.0125, 3, 0.5, top, clearance=0.009))
    parts.append(R.shell(body, "mei_roll", lambda c: M.neck_z + 0.062 <= c.z < M.neck_z + 0.088 and abs(c.x) < 0.08, 0.0185, 3, 0.5, trim, clearance=0.013))
    leg_hem = M.ankle_z + 0.045
    parts.append(
        R.shell(
            body,
            "mei_jeans",
            lambda c: c.z < hem + 0.025 and c.z > leg_hem + 0.045 and abs(c.x) < 0.30,
            lambda co: 0.0085 + 0.003 * smooth(M.knee_z, leg_hem, co.z),
            4,
            0.55,
            mats("jeans", "trousers"),
            clearance=0.006,
        )
    )
    parts.append(R.shell(body, "mei_cuffs_up", lambda c: leg_hem <= c.z < leg_hem + 0.045 and abs(c.x) < 0.30, 0.0125, 2, 0.5, mats("jeans_trim", "trousers_trim"), clearance=0.007))
    shoe, sole = mats("shoes", "shoes"), mats("sole", "sole")
    for side in (1, -1):
        parts.append(R.foot_shell(body, "mei_shoe_%d" % side, side, M.ankle_z + 0.045, 0.011, shoe, sole, 0.02, smooth=2))
    return parts, main


def hood_and_strings(arm, main, M, spec):
    """Jonah's hood (a soft bag at the back of the neck) and his drawstrings."""
    b = Builder("hood")
    hood = mat("jonah_hood", spec["top"])
    inner = mat("jonah_hood_in", spec["top_trim"])
    cx, cy, cz = 0.0, M.neck_y + 0.100, M.neck_z + 0.018
    b.sphere((0.108, 0.064, 0.088), at=(cx, cy, cz), mat=hood, seg=16, rings=9, bone="spine_03")
    b.sphere((0.080, 0.050, 0.062), at=(cx, cy - 0.020, cz + 0.040), mat=inner, seg=12, rings=7, bone="spine_03")
    string = mat("jonah_string", spec["string"])
    for sx in (1, -1):
        x0, z0 = sx * 0.030, M.neck_z - 0.025
        z1 = M.neck_z - 0.175
        y0 = front_y(main, x0, z0) or -0.07
        y1 = front_y(main, sx * 0.034, z1) or -0.08
        b.line((x0, y0 - 0.010, z0), (sx * 0.034, y1 - 0.012, z1), 0.0042, mat=string, seg=6, bone="spine_03")
        b.sphere(0.0075, at=(sx * 0.034, y1 - 0.012, z1 - 0.004), mat=string, seg=6, rings=4, bone="spine_03")
    ob = V.mesh_obj("Hood", b, parent=arm)
    R.arm_modifier(ob, arm)
    return ob


def belly(body, M, amount):
    """An older man's soft middle: push the front of the belly out and smooth it (before any clothing is made from it)."""
    lo, hi = M.pelvis_z - 0.08, M.pelvis_z + 0.27
    mid = (lo + hi) / 2
    for v in body.data.vertices:
        co = v.co
        if lo < co.z < hi and co.y < M.neck_y - 0.02 and abs(co.x) < 0.22:
            k = math.cos((co.z - mid) / (hi - lo) * math.pi) ** 2 * (1 - (abs(co.x) / 0.22) ** 2)
            co.y -= amount * k
    body.data.update()



def build(pid):
    spec = CAST[pid]
    V.reset()
    arm, body, eyes_src, brows_src = R.load_base(spec["sex"])
    arm.name = arm.data.name = "rig"
    M = H.Measure(arm)
    H.measure_neck(M, body)
    H.prune_leaf_bones(arm)
    for o in (body, eyes_src, brows_src):
        H.drop_leaf_groups(o)
    body.name = body.data.name = "Body"
    if spec["sex"] == "male":
        R.soften(body, lambda co: co.z > M.pelvis_z - 0.1, iterations=spec.get("body_soften", 3), factor=0.5)
    if spec.get("belly"):
        belly(body, M, spec["belly"])
    # edge loops on every hem, cuff and band plane
    zs = {
        "jonah": [M.pelvis_z - 0.095, M.pelvis_z - 0.095 + 0.055, M.pelvis_z - 0.095 + 0.07, M.pelvis_z - 0.095 + 0.19, M.ankle_z + 0.06, M.ankle_z + 0.11],
        "priya": [M.pelvis_z - 0.17, M.pelvis_z - 0.17 + 0.04, M.pelvis_z - 0.17 + 0.14, M.pelvis_z - 0.17 + 0.19, M.ankle_z + 0.045],
        "gus": [M.pelvis_z - 0.085, M.pelvis_z - 0.075, M.pelvis_z - 0.075 + 0.04, M.ankle_z + 0.05],
        "mei": [M.pelvis_z - 0.06, M.pelvis_z - 0.06 + 0.03, M.pelvis_z - 0.035, M.ankle_z + 0.045, M.ankle_z + 0.09, M.neck_z + 0.062, M.neck_z + 0.088],
    }[pid]
    wr = M.wrist_x - 0.012
    xs = {
        "jonah": [0.04, wr, wr - 0.055, 0.145],
        "priya": [0.045, 0.075, wr, wr - 0.07, M.wrist_x - 0.011],
        "gus": [M.elbow_x + 0.015, M.elbow_x + 0.015 - 0.05],
        "mei": [wr, wr - 0.05, M.wrist_x - 0.011, 0.08],
    }[pid]
    planes = [plane_z(z) for z in zs] + [plane_z(M.neck_z - 0.012)]
    for x in xs:
        planes += [plane_x(x), plane_x(-x)]
    if pid != "gus":
        planes += [plane_x(M.elbow_x + 0.5 * (M.wrist_x - M.elbow_x)), plane_x(-(M.elbow_x + 0.5 * (M.wrist_x - M.elbow_x)))]
    R.bisect(body, planes)
    R.set_material(body, mat("%s_skin" % pid, spec["skin"]))
    eyes, brows, mouth, info = H.build_face(arm, body, eyes_src, brows_src, spec, M)
    bpy.data.objects.remove(eyes_src, do_unlink=True)
    parts, main = clothes(pid, spec, arm, body, M)
    extras = []
    tag = pid
    if pid == "gus":
        # a horseshoe of grey hair round a bare crown, and a full white beard
        extras.append(add_hair(arm, spec["hair"], spec["hair_color"], tag, 700, crop=lambda c: c.z > 1.70 and c.y < 0.0 and abs(c.x) < 0.075))
        extras.append(add_hair(arm, spec["beard"], spec["hair_color"], tag, 700))
    else:
        extras.append(add_hair(arm, spec["hair"], spec["hair_color"], tag, 1100 if pid != "priya" else 1500))
    if pid == "jonah":
        extras.append(hood_and_strings(arm, main, M, spec))
    collar_key = {"jonah": "top_trim", "priya": "cardigan_trim", "gus": "vest_trim", "mei": "top_trim"}[pid]
    if pid in ("jonah", "priya", "gus"):
        pts = R.boundary_points(main, M.neck_z - 0.1, M.neck_z + 0.2, xmax=0.14)
        if len(pts) > 6:
            radius = 0.0085
            cb = R.loop_tube(pts, Vector((0, M.neck_y, 0)), radius, mat("%s_collar" % pid, spec[collar_key]), "spine_03", "Collar")
            collar = V.mesh_obj("Collar", cb, parent=arm)
            R.arm_modifier(collar, arm)
            parts.append(collar)
    for o in parts:
        R.arm_modifier(o, arm)
    R.arm_modifier(body, arm)
    R.arm_modifier(brows, arm)
    return dict(arm=arm, body=body, eyes=eyes, brows=brows, mouth=mouth, clothes=parts, extras=extras, info=info, spec=spec)


def main():
    os.makedirs(WORK, exist_ok=True)
    for pid in CAST:
        if ONLY and pid not in ONLY:
            continue
        ctx = build(pid)
        if STAGE == "preview":
            R.preview(os.path.join(WORK, pid + "_prev.png"), views=("front", "back", "side"), size=900)
            R.preview(os.path.join(WORK, pid + "_head.png"), views=("front", "iso"), size=700, zoom=0.5, center=Vector((0, 0, 1.64 if ctx["spec"]["sex"] == "male" else 1.6)))
        else:
            H.finish(ctx, pid)


if __name__ == "__main__":
    main()
