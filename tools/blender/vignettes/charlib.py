"""charlib.py: the Universal Base Characters (Quaternius, CC0) -> low-poly chibi vignette people.

Steps (see build_people.py for the per-person recipes):
  1. import the base body (12k tris) + its 65-bone universal rig, and the UAL1/UAL2 animation libraries (same rig:
     the actions apply as-is);
  2. decimate the body to ~1k tris (symmetric), fold the finger weights into the hands and drop the
     finger / leaf bones (22 bones left), bisect clean hem lines, then give every face a flat outfit material by region;
  3. chibi: scale the head and its hair by ~1.3x about the neck (the rig is untouched, so UAL clips still fit);
  4. replace the textured eyes by two dark dots; add outfit parts as rigid-skinned primitives;
  5. clips: UAL actions pushed as NLA tracks (idle / walk / run), plus hand-posed wave / cheer / specials built with
     `chain_point` (aim the arm bones along armature-space directions) on top of the sampled idle.
"""

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

import vcommon as V

BC = os.path.join(V.INCOMING, "quaternius", "base-characters")
UAL1 = os.path.join(V.INCOMING, "animations", "UAL1", "Universal Animation Library[Standard]", "Unreal-Godot", "UAL1_Standard.glb")
UAL2 = os.path.join(V.INCOMING, "animations", "UAL2", "Universal Animation Library 2[Standard]", "Unreal-Godot", "UAL2_Standard.glb")

KEEP_BONES = [
    "root", "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head",
    "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l", "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r",
    "thigh_l", "calf_l", "foot_l", "ball_l", "thigh_r", "calf_r", "foot_r", "ball_r",
]


def import_gltf(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    ico = [o for o in new if o.name.startswith("Icosphere")]
    keep = [o for o in new if o not in ico]
    for o in ico:
        bpy.data.objects.remove(o, do_unlink=True)
    return keep


def load_actions(paths=(UAL1, UAL2)):
    """name -> Action for every animation in the UAL files (objects are discarded, actions kept)."""
    out = {}
    for p in paths:
        objs = import_gltf(p)
        for o in objs:
            bpy.data.objects.remove(o, do_unlink=True)
    for a in bpy.data.actions:
        a.use_fake_user = True
        base = a.name.split(".")[0] if a.name.rsplit(".", 1)[-1].isdigit() else a.name
        out.setdefault(base, a)
    return out


def assign(arm, act):
    ad = arm.animation_data_create()
    ad.action = act
    if hasattr(ad, "action_slot") and act.slots:
        ad.action_slot = act.slots[0]


def load_base(sex):
    path = os.path.join(BC, "Base Characters", "Godot - UE", "Superhero_%s_FullBody.gltf" % sex.capitalize())
    objs = import_gltf(path)
    arm = next(o for o in objs if o.type == "ARMATURE")
    body = next(o for o in objs if o.type == "MESH" and o.name.lower().startswith("superhero"))
    eyes = next(o for o in objs if o.type == "MESH" and o.name.startswith("Eyes"))
    # eye centres (rest pose, armature space = world here)
    pts = [eyes.matrix_world @ v.co for v in eyes.data.vertices]
    left = [p for p in pts if p.x > 0]
    right = [p for p in pts if p.x < 0]

    def mid(ps):
        return Vector((sum(p.x for p in ps) / len(ps), sum(p.y for p in ps) / len(ps), sum(p.z for p in ps) / len(ps)))

    eye_l, eye_r = mid(left), mid(right)
    for o in objs:
        if o not in (arm, body):
            bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    return arm, body, eye_l, eye_r



def _remove_armature_modifier(ob):
    mods = [m for m in ob.modifiers if m.type == "ARMATURE"]
    arm = mods[0].object if mods else None
    for m in mods:
        ob.modifiers.remove(m)
    return arm


def decimate(ob, target, smooth=2):
    """Symmetric collapse decimation to ~target tris (armature modifier set aside), then a little smoothing so the
    facets read as soft shapes. Vertex-group weights survive the collapse."""
    arm = _remove_armature_modifier(ob)
    cur = V.tris(ob)
    md = ob.modifiers.new("dec", "DECIMATE")
    md.decimate_type = "COLLAPSE"
    md.ratio = min(1.0, target / cur)
    md.use_symmetry = True
    md.symmetry_axis = "X"
    md.use_collapse_triangulate = True
    V.select_only([ob])
    bpy.ops.object.modifier_apply(modifier="dec")
    if smooth:
        sm = ob.modifiers.new("sm", "SMOOTH")
        sm.factor = 0.5
        sm.iterations = smooth
        bpy.ops.object.modifier_apply(modifier="sm")
    if arm:
        V.arm_modifier(ob, arm)


FINGERS = ("index", "middle", "ring", "pinky", "thumb")


def fold_weights(ob):
    """Move finger / leaf bone weights to the hand (or foot) bone and drop those vertex groups."""
    vg = ob.vertex_groups
    remap = {}
    for g in vg:
        n = g.name
        if n in KEEP_BONES:
            continue
        side = n[-1] if n.endswith(("_l", "_r")) else ""
        if n.startswith(FINGERS):
            remap[g.index] = "hand_" + side
        elif n.startswith("ball_leaf"):
            remap[g.index] = "ball_" + side
        else:
            remap[g.index] = "pelvis"
    new_w = {}
    for v in ob.data.vertices:
        acc = {}
        for ge in v.groups:
            name = vg[ge.group].name if ge.group not in remap else remap[ge.group]
            acc[name] = acc.get(name, 0.0) + ge.weight
        new_w[v.index] = acc
    for g in list(vg):
        vg.remove(g)
    for name in KEEP_BONES:
        vg.new(name=name)
    for vi, acc in new_w.items():
        top = sorted(acc.items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in top) or 1.0
        for name, w in top:
            vg[name].add([vi], w / tot, "REPLACE")


def prune_bones(arm):
    V.select_only([arm])
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm.data.edit_bones
    for b in list(eb):
        if b.name not in KEEP_BONES:
            eb.remove(b)
    bpy.ops.object.mode_set(mode="OBJECT")
    for a in bpy.data.actions:
        for fc in list(a.fcurves) if hasattr(a, "fcurves") else []:
            pass


def proportion(arm, objs, leg_k=0.8, arm_k=0.9, split_z=None, shoulder_x=None):
    """Chibi proportions applied to the RIG and the meshes alike (so skinning stays valid at rest): legs shorter by
    leg_k below the hip, arms shorter by arm_k beyond the shoulder. Bone directions are preserved, so the UAL clips
    (rotation channels) still fit. Returns the z shift above the hip."""
    split_z = split_z if split_z is not None else arm.data.bones["pelvis"].head_local.z
    shoulder_x = shoulder_x if shoulder_x is not None else arm.data.bones["upperarm_l"].head_local.x
    shift = split_z * (1.0 - leg_k)

    def fz(z):
        return z * leg_k if z < split_z else z - shift

    def fx(x):
        ax = abs(x)
        return x if ax <= shoulder_x else math.copysign(shoulder_x + (ax - shoulder_x) * arm_k, x)

    V.select_only([arm])
    bpy.ops.object.mode_set(mode="EDIT")
    for b in arm.data.edit_bones:
        for v in (b.head, b.tail):
            v.z = fz(v.z)
            v.x = fx(v.x)
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objs:
        for v in o.data.vertices:
            v.co = Vector((fx(v.co.x), v.co.y, fz(v.co.z)))
        o.data.update()
    return shift


def bisect(ob, planes):
    """Cut the mesh along planes [(point, normal)] so hems/stripes are straight lines."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for co, no in planes:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-5)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def centroid(ob, p):
    return sum((ob.data.vertices[i].co for i in p.vertices), Vector()) / len(p.vertices)


def assign_regions(ob, rule, mats):
    """rule(centroid) -> material name (a key of mats) or 'del' (the face is removed). Builds the slots in order."""
    me = ob.data
    me.materials.clear()
    index = {}
    for name, m in mats.items():
        me.materials.append(m)
        index[name] = len(me.materials) - 1
    kill = []
    for p in me.polygons:
        r = rule(centroid(ob, p))
        if r == 'del':
            kill.append(p.index)
            p.material_index = 0
        else:
            p.material_index = index[r]
        p.use_smooth = True
    if kill:
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in kill], context='FACES')
        bm.to_mesh(me)
        bm.free()
        me.update()


def remesh_body(body, voxel=0.04):
    """Voxel-remesh the body into one clean closed shell and carry the skin weights over (nearest source vertex)."""
    arm = _remove_armature_modifier(body)
    src = body
    dst = src.copy()
    dst.data = src.data.copy()
    bpy.context.scene.collection.objects.link(dst)
    dst.modifiers.clear()
    dst.vertex_groups.clear()
    for g in src.vertex_groups:
        dst.vertex_groups.new(name=g.name)
    V.select_only([dst])
    md = dst.modifiers.new("rem", "REMESH")
    md.mode = "VOXEL"
    md.voxel_size = voxel
    bpy.ops.object.modifier_apply(modifier="rem")
    dt = dst.modifiers.new("dt", "DATA_TRANSFER")
    dt.object = src
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "NEAREST"
    dt.layers_vgroup_select_src = "ALL"
    dt.layers_vgroup_select_dst = "NAME"
    bpy.ops.object.modifier_apply(modifier="dt")
    name = src.name
    bpy.data.objects.remove(src, do_unlink=True)
    dst.name = dst.data.name = name
    if arm:
        V.arm_modifier(dst, arm)
    return dst


def head_pivot(arm):
    return arm.data.bones["neck_01"].head_local.copy()


def scale_head(ob, arm, k, pivot=None, extra_objs=()):
    """Scale the vertices weighted to Head/neck_01 about the neck: s = 1 + (k-1)*w_head (+ half of neck weight)."""
    pivot = pivot if pivot is not None else head_pivot(arm)
    for o in [ob] + list(extra_objs):
        vg = o.vertex_groups
        h = vg["Head"].index if "Head" in vg else -1
        n = vg["neck_01"].index if "neck_01" in vg else -1
        for v in o.data.vertices:
            wh = sum(g.weight for g in v.groups if g.group == h)
            wn = sum(g.weight for g in v.groups if g.group == n)
            s = 1.0 + (k - 1.0) * min(1.0, wh + 0.4 * wn)
            if s != 1.0:
                v.co = pivot + (v.co - pivot) * s
        o.data.update()


def import_hair(name):
    path = os.path.join(BC, "Hairstyles", "glTF (Godot)", "%s.gltf" % name)
    objs = import_gltf(path)
    ms = [o for o in objs if o.type == "MESH"]
    return ms[0]


def decimate_plain(ob, target):
    cur = V.tris(ob)
    md = ob.modifiers.new("dec", "DECIMATE")
    md.decimate_type = "COLLAPSE"
    md.ratio = min(1.0, target / cur)
    md.use_symmetry = True
    md.symmetry_axis = "X"
    md.use_collapse_triangulate = True
    V.select_only([ob])
    bpy.ops.object.modifier_apply(modifier="dec")


def bind_to_bone(ob, bone):
    ob.vertex_groups.clear()
    g = ob.vertex_groups.new(name=bone)
    g.add([v.index for v in ob.data.vertices], 1.0, "REPLACE")


def merge_into(target, others):
    """Join `others` into `target` (all must already carry vertex groups for the same armature)."""
    V.select_only([target] + others)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
    return target



def bone_dir(arm, name):
    b = arm.data.bones[name]
    return (b.tail_local - b.head_local).normalized()


def chain_point(arm, bones, dirs):
    """Local quaternions that aim each bone of a chain along an ARMATURE-space direction, parent first.
    Returns {bone: quaternion}. Shortest-arc swing, no extra twist."""
    out = {}
    dtot = Matrix.Identity(3)
    for name, d in zip(bones, dirs):
        r = bone_dir(arm, name)
        cur = dtot @ r
        dx = cur.rotation_difference(Vector(d).normalized()).to_matrix()
        rm = V.rest_rot(arm, name)
        out[name] = (rm.inverted() @ dtot.inverted() @ dx @ dtot @ rm).to_quaternion()
        dtot = dx @ dtot
    return out


def side_vec(side, abd, fwd, up):
    """Armature-space direction: side +1 = character's left (+X), -1 = right; fwd +1 = forward (-Y)."""
    return Vector((side * abd, -fwd, up)).normalized()


def sample(arm, act, frames=None):
    """Per-frame {bone: (quat, loc)} of an action on this armature (frames 0..N)."""
    assign(arm, act)
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    out = []
    sc = bpy.context.scene
    for f in range(f0, f1 + 1):
        sc.frame_set(f)
        out.append({pb.name: (pb.rotation_quaternion.copy(), pb.location.copy()) for pb in arm.pose.bones})
    arm.animation_data.action = None
    return out


def palm_pos(arm, bone):
    """Armature-space head of a posed bone (call view_layer.update() first)."""
    return arm.pose.bones[bone].head.copy()


def retime(act, new_len):
    """A copy of `act` stretched/squeezed to `new_len` frames (keyframes only; for bringing another rig's loop to a
    shared period)."""
    a = act.copy()
    f0, f1 = act.frame_range
    k = new_len / max(1.0, (f1 - f0))
    for fc in a.fcurves:
        for kp in fc.keyframe_points:
            kp.co.x = (kp.co.x - f0) * k
            kp.handle_left.x = (kp.handle_left.x - f0) * k
            kp.handle_right.x = (kp.handle_right.x - f0) * k
    return a


def nla_push(ob, act, clip, start=0):
    ad = ob.animation_data_create()
    ad.action = None
    tr = ad.nla_tracks.new()
    tr.name = clip
    st = tr.strips.new(clip, start, act)
    st.name = clip
    return st


def keep_actions_for(arm, act, bones=KEEP_BONES):
    """A copy of `act` that only animates the bones the actor keeps (smaller GLB)."""
    a = act.copy()
    for fc in list(a.fcurves):
        dp = fc.data_path
        if dp.startswith('pose.bones["'):
            bn = dp.split('"')[1]
            if bn not in bones:
                a.fcurves.remove(fc)
    return a
