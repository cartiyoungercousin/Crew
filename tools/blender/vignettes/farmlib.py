"""farmlib.py: the Quaternius farm animals (CC0) as vignette actors.

The .blend files carry a 28-bone rig and Idle / Walk / WalkSlow / Run / Jump / Death actions at 24 fps. We append the
rig + mesh + actions, bake every object transform into the data (Sheep and Pug carry scales / rotations), scale to
real-ish metres, recolour to the toon palette and push the clips onto NLA tracks at 30 fps.
"""

import os

import bmesh
import bpy
from mathutils import Matrix, Vector

import vcommon as V

FARM = os.path.join(V.INCOMING, "quaternius", "farm-animals", "Blends")
SRC_FPS = 24.0

# material name in the blend -> (our name, palette colour)
RECOLOR = {
    "Cow": {"White": ("hide", "#FFF9EE"), "Black": ("patch", "#4A4547"), "Pink": ("nose", "#F2A9A0")},
    "Horse": {"Material.003": ("coat", "#A9744F"), "Material.006": ("mane", "#3F3A3C")},
    "Llama": {"Brown": ("patch", "#B58863"), "Grey": ("shade", "#9A9AA0"), "White": ("wool", "#FFF9EE")},
    "Pig": {"Material": ("hoof", "#8A5F4A"), "Material.003": ("skin", "#F4B4B0")},
    "Pug": {"Beige": ("fur", "#EBCDA0"), "Brown": ("face", "#5A4636")},
    "Sheep": {"Black": ("face", "#4A4547"), "White": ("wool", "#FFF9EE")},
    "Zebra": {"Black": ("stripe", "#4A4547"), "White": ("coat", "#FFF9EE")},
}


def append_blend(name):
    path = os.path.join(FARM, name + ".blend")
    before_a = set(bpy.data.actions)
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.objects = list(src.objects)
        dst.actions = list(src.actions)
    objs = [o for o in dst.objects if o is not None]
    for o in objs:
        bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.update()  # matrix_world is stale until the depsgraph runs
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


def bake_transforms(arm, mesh, acts, factor):
    """Bake object transforms (armature scale, mesh rotation / scale) and a uniform `factor` into bones and vertices."""
    arm_s = arm.matrix_world.to_scale()[0]
    to_world = mesh.matrix_world.copy()
    S = Matrix.Scale(factor, 4)
    for v in mesh.data.vertices:
        v.co = (S @ to_world) @ v.co
    mesh.data.update()
    V.select_only([arm])
    aw = arm.matrix_world.copy()
    bpy.ops.object.mode_set(mode="EDIT")
    for b in arm.data.edit_bones:
        b.head = (S @ aw) @ b.head
        b.tail = (S @ aw) @ b.tail
    bpy.ops.object.mode_set(mode="OBJECT")
    mesh.parent = None
    arm.matrix_world = Matrix.Identity(4)
    mesh.matrix_world = Matrix.Identity(4)
    mesh.parent = arm
    mesh.matrix_parent_inverse = Matrix.Identity(4)
    k = arm_s * factor
    for a in acts.values():
        for fc in a.fcurves:
            if fc.data_path.endswith(".location"):
                for kp in fc.keyframe_points:
                    kp.co.y *= k
                    kp.handle_left.y *= k
                    kp.handle_right.y *= k


def recolor(mesh, name):
    table = RECOLOR[name]
    for slot in mesh.material_slots:
        old = slot.material
        new_name, hexv = table[old.name]
        m = V.mat(new_name, hexv)
        slot.material = m


def decimate(mesh, tris):
    cur = V.tris(mesh)
    if tris is None or cur <= tris:
        return
    arm = None
    for md in list(mesh.modifiers):
        if md.type == "ARMATURE":
            arm = md.object
            mesh.modifiers.remove(md)
    d = mesh.modifiers.new("dec", "DECIMATE")
    d.decimate_type = "COLLAPSE"
    d.ratio = tris / cur
    d.use_symmetry = True
    d.symmetry_axis = "X"
    V.select_only([mesh])
    bpy.ops.object.modifier_apply(modifier="dec")
    if arm:
        V.arm_modifier(mesh, arm)


def retime(act, frames, src_fps=SRC_FPS):
    """A copy of `act` brought to `frames` frames (at the scene fps)."""
    a = act.copy()
    f0, f1 = act.frame_range
    k = frames / max(1.0, (f1 - f0))
    for fc in a.fcurves:
        for kp in fc.keyframe_points:
            kp.co.x = (kp.co.x - f0) * k
            kp.handle_left.x = (kp.handle_left.x - f0) * k
            kp.handle_right.x = (kp.handle_right.x - f0) * k
    return a


def load_animal(name, prefix="", target_len=None, target_h=None, tris=None):
    arm, mesh, acts = append_blend(name)
    for o in (arm, mesh):
        o.animation_data_clear() if o.animation_data else None
    # the animals face -Y already; size them
    pts = [mesh.matrix_world @ v.co for v in mesh.data.vertices]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    dims = mx - mn
    if target_len:
        factor = target_len / dims.y
    elif target_h:
        factor = target_h / dims.z
    else:
        factor = 1.0
    bake_transforms(arm, mesh, acts, factor)
    # centre on x/y, rest on the ground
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
    recolor(mesh, name)
    decimate(mesh, tris)
    for md in mesh.modifiers:
        if md.type == "ARMATURE":
            md.object = arm
    arm.name = arm.data.name = prefix + "rig"
    mesh.name = mesh.data.name = prefix + "body"
    return {"arm": arm, "mesh": mesh, "acts": acts, "name": name, "shift": shift}


def push_clip(animal, clip, action_name, frames, repeat=1):
    """Push the animal's action (retimed to `frames` frames per repeat) onto an NLA track named `clip`."""
    act = retime(animal["acts"][action_name], frames)
    ad = animal["arm"].animation_data_create()
    ad.action = None
    tr = ad.nla_tracks.new()
    tr.name = clip
    st = tr.strips.new(clip, 0, act)
    st.name = clip
    if repeat > 1:
        st.repeat = repeat
    return frames * repeat


def push_pug_clips(animal, mapping):
    """mapping {clip: (action, frames per cycle, total frames)}: the cycle repeats to fill the total."""
    for clip, (action, total) in mapping.items():
        cycle = total
        rep = 1
        if clip in ("walk", "run"):
            rep = 2
            cycle = total // 2
        push_clip(animal, clip, action, cycle, rep)
