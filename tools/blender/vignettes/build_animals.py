"""build_animals.py: farm animals (Quaternius, CC0) plus the procedural giraffe, elephant, ducks and whale.

blender -b --factory-startup -P tools/blender/vignettes/build_animals.py -- <workdir> [ids...]
"""

import math
import random
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import farmlib as FL  # noqa: E402
import vcommon as V  # noqa: E402
from vcommon import Builder, mat  # noqa: E402

args = V.args()
WORK = args[0] if args else os.path.join(V.ROOT, "work", "vignettes")
ONLY = args[1:]
TAU = 2 * math.pi
ORIGINAL = {"license": "Crew-Original", "packs": [], "derived": False, "original": True}
FARM_SOURCE = {"license": "CC0-1.0", "packs": ["Quaternius Farm Animals"], "derived": True}
FARM_NOTE = (
    "Derived work: Quaternius Farm Animals (CC0) re-scaled, recoloured to the toon palette, grounded and re-timed to 30 fps. "
    "The pack ships without a License file; CC0 is stated on https://quaternius.com/packs/farmanimal.html (checked 2026-11-18)."
)

FARM = {
    # id: (blend, display name, authored length m, world max edge, variants [(id, name, {material:
    # hex})])
    "cow": ("Cow", "Cow", 2.4, 0.78, [("default", "Holstein", {}), ("brown", "Brown", {"patch": "#9A6A4F", "hide": "#FFF1DC"}), ("pink", "Strawberry", {"patch": "#F4A6B8"})]),
    "horse": ("Horse", "Horse", 2.4, 0.9, [("default", "Chestnut", {}), ("black", "Black", {"coat": "#4A4547", "mane": "#2E2A2C"}), ("palomino", "Palomino", {"coat": "#E8C58A", "mane": "#FFF4DC"})]),
    "llama": ("Llama", "Llama", 1.7, 0.7, [("default", "Cream", {}), ("brown", "Brown", {"wool": "#C79A72", "shade": "#8A6A52"}), ("rose", "Rose", {"wool": "#F6D0DC"})]),
    "pig": ("Pig", "Pig", 1.3, 0.55, [("default", "Pink", {}), ("spotted", "Spotted", {"skin": "#EFD2C0"}), ("rose", "Rose", {"skin": "#F28BA8"})]),
    "sheep": ("Sheep", "Sheep", 1.25, 0.5, [("default", "Woolly", {}), ("cream", "Cream", {"wool": "#F6E7C9"}), ("lilac", "Lilac", {"wool": "#DCCAF2"})]),
    "zebra": ("Zebra", "Zebra", 2.2, 0.9, [("default", "Classic", {}), ("pastel", "Pastel", {"stripe": "#8E9BEA"}), ("rose", "Rose", {"stripe": "#C75A7A"})]),
    "pug": ("Pug", "Pug", 0.7, 0.42, [("default", "Fawn", {}), ("black", "Black", {"fur": "#4A4547", "face": "#2E2A2C"}), ("cream", "Cream", {"fur": "#F7E6C8"})]),
}


def to_30(n):
    return int(round(n * V.FPS / 24.0))


def farm(aid):
    blend, name, length, fit, variants = FARM[aid]
    an = FL.load_animal(blend, prefix="", target_len=length, tris=None)
    arm, mesh, acts = an["arm"], an["mesh"], an["acts"]
    arm.name = arm.data.name = "rig"
    mesh.name = mesh.data.name = "body"
    V.bake_ao()
    frames = {}
    for clip, src in (("idle", "Idle"), ("walk", "Walk"), ("run", "Run"), ("jump", "Jump")):
        n = to_30(acts[src].frame_range[1] - acts[src].frame_range[0])
        frames[clip] = FL.push_clip(an, clip, src, n)
        V.register_clip(clip, n, clip != "jump")
    if aid == "cow":
        cow_abducted(an)
    a = V.Actor(aid, name, "animal", 1.0)
    a.fit = ("max", fit)
    a.nodes = {"armature": "rig", "mesh": "body"}
    a.anchors = {"origin": "between the feet on the ground; faces +z"}
    a.variants = [{"id": v[0], "name": v[1], "materials": v[2]} for v in variants]
    a.source = dict(FARM_SOURCE)
    a.notes.append(FARM_NOTE)
    a.ao = False
    mn, mx = V.world_bounds()
    a.dims = (mx.x - mn.x, mx.y - mn.y, mx.z - mn.z)
    return a


def cow_abducted(an):
    """A funny extra: the cow floats up in the beam, legs dangling and paddling, slowly spinning."""
    arm = an["arm"]
    n = 60
    V.begin_clip("abducted", n, True)
    for f in range(n + 1):
        t = f / n
        s = math.sin(TAU * t)
        c = math.cos(TAU * t)
        for side in ("L", "R"):
            ph = 0.0 if side == "L" else math.pi
            sw = math.sin(TAU * t + ph)
            V.key_bone(arm, "abducted", f, "FrontUpLeg." + side, rot=(-28 * sw - 18, 0, 0))
            V.key_bone(arm, "abducted", f, "FrontLowLeg." + side, rot=(26 + 14 * math.cos(TAU * t + ph), 0, 0))
            V.key_bone(arm, "abducted", f, "BackUpLeg." + side, rot=(24 * sw + 20, 0, 0))
            V.key_bone(arm, "abducted", f, "BackLowLeg." + side, rot=(-30 - 12 * math.cos(TAU * t + ph), 0, 0))
        V.key_bone(arm, "abducted", f, "Neck", rot=(-14 + 6 * s, 0, 0))
        V.key_bone(arm, "abducted", f, "Head", rot=(10 * c, 0, 0))
        V.key_bone(arm, "abducted", f, "Tail1", rot=(0, 0, 18 * s))
        V.key_object(arm, "abducted", f, loc=(0, 0, 0.04 * s), rot=(2 * s, 0, 360 * t))
    V.end_clip("abducted")



def skinned(b, arm, name="body"):
    ob = b.build(name)
    V.arm_modifier(ob, arm)
    return ob


def blend_weights(y, centres):
    """Linear weights between neighbouring bone centres [(bone, y)] sorted by y."""
    cs = sorted(centres, key=lambda c: c[1])
    if y <= cs[0][1]:
        return {cs[0][0]: 1.0}
    if y >= cs[-1][1]:
        return {cs[-1][0]: 1.0}
    for (b0, y0), (b1, y1) in zip(cs, cs[1:]):
        if y0 <= y <= y1:
            k = (y - y0) / (y1 - y0)
            return {b0: 1 - k, b1: k}
    return {cs[-1][0]: 1.0}


def finish(aid, name, kind, fit, arm_or_none, variants, source, notes, nodes, anchors, ao=True, dims=None):
    a = V.Actor(aid, name, kind, 1.0)
    a.fit = fit
    a.variants = variants
    a.source = source
    a.notes.extend(notes)
    a.nodes = nodes
    a.anchors = anchors
    a.ao = ao
    return a



def giraffe():
    fur, spot, dark, horn = "#F6C36B", "#C98A4B", "#5A4636", "#8A5F3E"
    mat("fur", fur)
    mat("spot", spot)
    mat("dark", dark)
    mat("horn", horn)
    mat("belly", "#FFE9B8")
    legs = {"fl": (0.3, -0.62), "fr": (-0.3, -0.62), "bl": (0.3, 0.78), "br": (-0.3, 0.78)}
    specs = [
        ("root", None, (0, 0, 0), (0, 0, 0.4)),
        ("hips", "root", (0, 0.55, 2.45), (0, 0.55, 2.9)),
        ("chest", "hips", (0, -0.35, 2.5), (0, -0.35, 2.95)),
        ("neck1", "chest", (0, -0.85, 2.8), (0, -1.1, 3.7)),
        ("neck2", "neck1", (0, -1.1, 3.7), (0, -1.3, 4.5)),
        ("neck3", "neck2", (0, -1.3, 4.5), (0, -1.4, 5.0)),
        ("head", "neck3", (0, -1.4, 5.0), (0, -1.75, 5.15)),
        ("tail", "hips", (0, 1.15, 2.55), (0, 1.45, 1.9)),
    ]
    for k, (x, y) in legs.items():
        up = "hips" if k[0] == "b" else "chest"
        specs.append(("leg_%s_up" % k, up, (x, y, 2.25), (x, y, 1.2)))
        specs.append(("leg_%s_low" % k, "leg_%s_up" % k, (x, y, 1.2), (x, y, 0.12)))
    arm = V.make_armature("rig", specs)
    b = Builder("body")
    b.sphere((0.6, 0.8, 0.64), at=(0, 0.52, 2.45), mat="fur", seg=10, rings=6, bone="hips")
    b.sphere((0.57, 0.74, 0.64), at=(0, -0.3, 2.58), mat="fur", seg=10, rings=6, bone="chest")
    # neck: one smooth loft, weights blended between the three neck bones
    ys = [2.8, 3.25, 3.7, 4.1, 4.5, 4.75, 5.0]
    cx = [(-0.85 - (z - 2.8) * 0.12) for z in ys]
    rr = [0.32, 0.27, 0.24, 0.22, 0.2, 0.19, 0.18]
    rings = [((0, cx[i], ys[i]), rr[i], rr[i]) for i in range(len(ys))]
    cent = [("chest", 2.85), ("neck1", 3.3), ("neck2", 4.1), ("neck3", 4.8)]
    rb = [blend_weights(z, cent) for z in ys]
    b.loft(rings, seg=7, mat="fur", ring_bones=rb, caps=False)
    b.sphere((0.24, 0.36, 0.24), at=(0, -1.5, 5.1), mat="fur", seg=8, rings=5, bone="head")
    b.box((0.26, 0.3, 0.2), at=(0, -1.85, 5.02), mat="belly", bevel=0.04, bone="head")
    b.sphere((0.04, 0.03, 0.05), at=(0, -2.0, 5.05), mat="dark", seg=5, rings=3, bone="head")
    for sx in (1, -1):
        b.sphere((0.045, 0.05, 0.065), at=(sx * 0.21, -1.62, 5.17), mat="dark", seg=5, rings=3, bone="head")
        b.sphere((0.045, 0.12, 0.07), at=(sx * 0.21, -1.4, 5.2), mat="fur", seg=5, rings=3, bone="head", rot=(0, 0, sx * 40))
        b.cyl(0.035, 0.24, at=(sx * 0.08, -1.42, 5.36), mat="horn", seg=5, bone="head")
        b.sphere(0.06, at=(sx * 0.08, -1.42, 5.5), mat="dark", seg=5, rings=3, bone="head")
    for k, (x, y) in legs.items():
        up = "leg_%s_up" % k
        low = "leg_%s_low" % k
        b.cyl(0.19, 1.05, at=(x, y, 1.72), mat="fur", r2=0.15, seg=6, axis="Z", bone=up)
        b.cyl(0.15, 1.1, at=(x, y, 0.66), mat="fur", r2=0.12, seg=6, axis="Z", bone=low)
        b.box((0.3, 0.36, 0.14), at=(x, y - 0.03, 0.07), mat="dark", bone=low, bevel=0.02)
    b.line((0, 1.15, 2.5), (0, 1.45, 1.95), 0.03, mat="fur", bone="tail")
    b.sphere(0.07, at=(0, 1.47, 1.9), mat="dark", seg=5, rings=3, bone="tail")
    # spots: small face patches on the neck and legs, flat discs on the big body spheres
    b.paint_faces("spot", p=0.3, seed=4, only_mat="fur", bones={"neck1", "neck2", "neck3", "leg_fl_up", "leg_fr_up", "leg_bl_up", "leg_br_up"})
    rnd = random.Random(7)
    for (cx, cy, cz, rx, ry, rz, bone) in ((0, 0.52, 2.45, 0.6, 0.8, 0.64, "hips"), (0, -0.3, 2.58, 0.57, 0.74, 0.64, "chest")):
        for _ in range(7):
            th = rnd.uniform(-math.pi * 0.8, math.pi * 0.8)
            ph = rnd.uniform(0.9, 2.3)
            x, y, z = rx * math.sin(ph) * math.cos(th) * 0.97, ry * math.sin(ph) * math.sin(th) * 0.97, rz * math.cos(ph) * 0.97
            if abs(x) < 0.1:
                continue
            nrm = Vector((x / rx**2, y / ry**2, z / rz**2)).normalized()
            eul = nrm.to_track_quat("Z", "Y").to_euler()
            b.sphere((rnd.uniform(0.1, 0.17), rnd.uniform(0.1, 0.17), 0.045), at=(cx + x, cy + y, cz + z), mat="spot", seg=6, rings=3, bone=bone, rot=tuple(math.degrees(a) for a in eul))
    ob = skinned(b, arm)

    def gait(f, t, amp, clip, bob):
        phi = TAU * t
        for k in legs:
            ph = phi + (0.0 if k in ("fl", "br") else math.pi)
            V.key_bone(arm, clip, f, "leg_%s_up" % k, rot=(-amp * math.sin(ph), 0, 0))
            V.key_bone(arm, clip, f, "leg_%s_low" % k, rot=(amp * 1.5 * max(0.0, math.cos(ph)), 0, 0))
        V.key_bone(arm, clip, f, "hips", rot=(1.2 * math.sin(2 * phi), 0, 0), loc=(0, 0, bob * abs(math.sin(phi))))
        V.key_bone(arm, clip, f, "neck1", rot=(-5 * math.sin(phi + 0.6), 0, 2 * math.sin(phi)))
        V.key_bone(arm, clip, f, "neck2", rot=(-4 * math.sin(phi + 1.0), 0, 0))
        V.key_bone(arm, clip, f, "head", rot=(5 * math.sin(phi + 1.6), 0, 0))
        V.key_bone(arm, clip, f, "tail", rot=(0, 0, 25 * math.sin(phi * 2)))

    V.clip("walk", 48, lambda f, t: gait(f, t, 24, "walk", 0.05))
    V.clip("run", 24, lambda f, t: gait(f, t, 38, "run", 0.12))

    def idle(f, t):
        phi = TAU * t
        V.key_bone(arm, "idle", f, "neck1", rot=(3 * math.sin(phi), 0, 3 * math.sin(phi + 1.4)))
        V.key_bone(arm, "idle", f, "neck2", rot=(2 * math.sin(phi + 0.8), 0, 4 * math.sin(phi + 1.4)))
        V.key_bone(arm, "idle", f, "neck3", rot=(2 * math.sin(phi + 1.2), 0, 0))
        V.key_bone(arm, "idle", f, "head", rot=(5 * math.sin(2 * phi), 0, 0))
        V.key_bone(arm, "idle", f, "tail", rot=(0, 0, 14 * math.sin(phi * 2)))

    V.clip("idle", 90, idle)
    a = finish("giraffe", "Giraffe", "animal", ("h", 1.0), arm,
               [{"id": "default", "name": "Classic", "materials": {}}, {"id": "pastel", "name": "Rose", "materials": {"fur": "#F7C4D0", "spot": "#D88AA0", "belly": "#FFE6EC"}},
                {"id": "mint", "name": "Mint", "materials": {"fur": "#B5E0C4", "spot": "#6FB48C", "belly": "#EAF8EE"}}],
               ORIGINAL, ["Procedural Blender build: long neck, ossicones, spots as per-face material patches."],
               {"armature": "rig", "mesh": "body"}, {"origin": "between the feet on the ground; faces +z", "head": "bone head (ossicones are part of the mesh)"})
    return a



def elephant():
    skin, dark = "#B9C3D6", "#8E98AE"
    mat("skin", skin)
    mat("skin_dark", dark)
    mat("tusk", "#FFF4DC")
    mat("eye", "#3A2E2A")
    mat("ear_in", "#F4B8C4")
    legs = {"fl": (0.4, -0.55), "fr": (-0.4, -0.55), "bl": (0.4, 0.7), "br": (-0.4, 0.7)}
    specs = [
        ("root", None, (0, 0, 0), (0, 0, 0.3)),
        ("hips", "root", (0, 0.5, 1.55), (0, 0.5, 1.95)),
        ("chest", "hips", (0, -0.4, 1.6), (0, -0.4, 2.0)),
        ("head", "chest", (0, -0.95, 1.8), (0, -1.45, 1.8)),
        ("trunk1", "head", (0, -1.4, 1.65), (0, -1.65, 1.1)),
        ("trunk2", "trunk1", (0, -1.65, 1.1), (0, -1.85, 0.62)),
        ("trunk3", "trunk2", (0, -1.85, 0.62), (0, -1.85, 0.25)),
        ("ear_l", "head", (0.4, -0.95, 2.05), (1.0, -0.95, 1.95)),
        ("ear_r", "head", (-0.4, -0.95, 2.05), (-1.0, -0.95, 1.95)),
        ("tail", "hips", (0, 1.15, 1.7), (0, 1.45, 1.0)),
    ]
    for k, (x, y) in legs.items():
        specs.append(("leg_" + k, "hips" if k[0] == "b" else "chest", (x, y, 1.35), (x, y, 0.1)))
    arm = V.make_armature("rig", specs)
    b = Builder("body")
    b.sphere((0.74, 0.95, 0.82), at=(0, 0.35, 1.6), mat="skin", seg=10, rings=6, bone="hips")
    b.sphere((0.72, 0.9, 0.8), at=(0, -0.45, 1.62), mat="skin", seg=10, rings=6, bone="chest")
    b.sphere((0.56, 0.58, 0.6), at=(0, -1.0, 1.82), mat="skin", seg=10, rings=6, bone="head")
    # trunk: smooth loft with blended weights
    ys = [(-1.25, 1.72), (-1.45, 1.4), (-1.65, 1.1), (-1.77, 0.82), (-1.85, 0.55), (-1.86, 0.3)]
    rad = [0.26, 0.2, 0.16, 0.13, 0.11, 0.1]
    rings = [((0, y, z), rad[i], rad[i]) for i, (y, z) in enumerate(ys)]
    cent = [("head", 1.72), ("trunk1", 1.25), ("trunk2", 0.75), ("trunk3", 0.35)]
    rb = [blend_weights(z, cent) for _, z in ys]
    b.loft(rings, seg=6, mat="skin", ring_bones=rb, caps=True)
    for sx in (1, -1):
        b.sphere((0.055, 0.04, 0.07), at=(sx * 0.3, -1.45, 1.95), mat="eye", seg=5, rings=3, bone="head")
        b.cyl(0.07, 0.55, at=(sx * 0.28, -1.5, 1.38), r2=0.015, mat="tusk", seg=5, axis="Z", rot=(sx * 0 - 35, 0, sx * 10), bone="head")
        e = "ear_l" if sx > 0 else "ear_r"
        b.sphere((0.42, 0.06, 0.45), at=(sx * 0.85, -0.95, 1.95), mat="skin", seg=7, rings=4, bone=e)
        b.sphere((0.3, 0.07, 0.32), at=(sx * 0.82, -0.97, 1.93), mat="ear_in", seg=6, rings=3, bone=e)
    for k, (x, y) in legs.items():
        b.cyl(0.24, 1.3, at=(x, y, 0.72), mat="skin", r2=0.21, seg=7, axis="Z", bone="leg_" + k)
        b.cyl(0.26, 0.12, at=(x, y, 0.06), mat="skin_dark", seg=7, axis="Z", bone="leg_" + k)
    b.line((0, 1.2, 1.65), (0, 1.45, 1.0), 0.04, mat="skin", bone="tail")
    b.sphere(0.07, at=(0, 1.47, 0.95), mat="skin_dark", seg=5, rings=3, bone="tail")
    ob = skinned(b, arm)

    def walk(f, t):
        phi = TAU * t
        for k in legs:
            ph = phi + (0.0 if k in ("fl", "br") else math.pi)
            V.key_bone(arm, "walk", f, "leg_" + k, rot=(-14 * math.sin(ph), 0, 0), loc=(0, 0, 0.03 * max(0.0, math.cos(ph))))
        V.key_bone(arm, "walk", f, "hips", rot=(0, 1.2 * math.sin(phi), 0), loc=(0, 0, 0.03 * abs(math.sin(phi))))
        V.key_bone(arm, "walk", f, "head", rot=(3 * math.sin(2 * phi), 0, 0))
        for i, tb in enumerate(("trunk1", "trunk2", "trunk3")):
            V.key_bone(arm, "walk", f, tb, rot=(7 * math.sin(phi + i * 0.7), 0, 4 * math.sin(phi + i * 0.7 + 1.0)))
        V.key_bone(arm, "walk", f, "ear_l", rot=(0, 0, 10 * math.sin(2 * phi)))
        V.key_bone(arm, "walk", f, "ear_r", rot=(0, 0, -10 * math.sin(2 * phi)))
        V.key_bone(arm, "walk", f, "tail", rot=(0, 0, 18 * math.sin(2 * phi)))

    V.clip("walk", 60, walk)

    def idle(f, t):
        phi = TAU * t
        V.key_bone(arm, "idle", f, "chest", rot=(0.8 * math.sin(phi), 0, 0))
        for i, tb in enumerate(("trunk1", "trunk2", "trunk3")):
            V.key_bone(arm, "idle", f, tb, rot=(5 * math.sin(phi + i * 0.8), 0, 8 * math.sin(phi + i * 0.8 + 1.0)))
        V.key_bone(arm, "idle", f, "ear_l", rot=(0, 0, 14 * math.sin(2 * phi)))
        V.key_bone(arm, "idle", f, "ear_r", rot=(0, 0, -14 * math.sin(2 * phi)))
        V.key_bone(arm, "idle", f, "tail", rot=(0, 0, 14 * math.sin(phi)))
        V.key_bone(arm, "idle", f, "head", rot=(2 * math.sin(phi + 0.5), 0, 0))

    V.clip("idle", 90, idle)

    def trumpet(f, t):
        # lift the trunk, ears out, a little rear-up of the head, hold, relax
        u = math.sin(math.pi * min(1.0, t * 1.0)) ** 0.7
        V.key_bone(arm, "trumpet", f, "head", rot=(-14 * u, 0, 0))
        V.key_bone(arm, "trumpet", f, "trunk1", rot=(-42 * u, 0, 0))
        V.key_bone(arm, "trumpet", f, "trunk2", rot=(-40 * u, 0, 0))
        V.key_bone(arm, "trumpet", f, "trunk3", rot=(-34 * u + 6 * math.sin(TAU * 6 * t) * u, 0, 0))
        V.key_bone(arm, "trumpet", f, "ear_l", rot=(0, 0, -35 * u))
        V.key_bone(arm, "trumpet", f, "ear_r", rot=(0, 0, 35 * u))
        V.key_bone(arm, "trumpet", f, "chest", rot=(-4 * u, 0, 0))

    V.clip("trumpet", 60, trumpet, loop=False)
    return finish("elephant", "Elephant", "animal", ("max", 0.8), arm,
                  [{"id": "default", "name": "Blue-grey", "materials": {}}, {"id": "rose", "name": "Rose", "materials": {"skin": "#F2C4D0", "skin_dark": "#D79AAE"}},
                   {"id": "lilac", "name": "Lilac", "materials": {"skin": "#D3C2EC", "skin_dark": "#AE98D2"}}],
                  ORIGINAL, ["Procedural Blender build; the trunk is a 3-bone chain (trunk1..3), ears are bones (ear_l / ear_r)."],
                  {"armature": "rig", "mesh": "body", "trunk": ["trunk1", "trunk2", "trunk3"], "ears": ["ear_l", "ear_r"]},
                  {"origin": "between the feet on the ground; faces +z"})



def whale():
    mat("whale", "#7FA6D8")
    mat("whale_belly", "#EAF2FB")
    mat("eye", "#3A2E2A")
    mat("blush", "#F4A6A0")
    specs = [
        ("root", None, (0, 0, 0.9), (0, -0.4, 0.9)),
        ("b0", "root", (0, -2.4, 0.9), (0, -1.2, 0.9)),
        ("b1", "b0", (0, -1.2, 0.9), (0, 0.0, 0.9)),
        ("b2", "b1", (0, 0.0, 0.9), (0, 1.3, 0.9)),
        ("b3", "b2", (0, 1.3, 0.9), (0, 2.4, 0.95)),
        ("fluke", "b3", (0, 2.4, 0.95), (0, 3.0, 1.0)),
        ("fin_l", "b1", (0.8, -0.7, 0.55), (1.5, -0.35, 0.3)),
        ("fin_r", "b1", (-0.8, -0.7, 0.55), (-1.5, -0.35, 0.3)),
    ]
    arm = V.make_armature("rig", specs)
    prof = [(-2.6, 0.0, 0.0), (-2.45, 0.5, 0.45), (-2.0, 0.85, 0.78), (-1.1, 1.0, 0.92), (0.0, 0.98, 0.9), (1.2, 0.72, 0.68), (2.1, 0.4, 0.4), (2.7, 0.18, 0.2), (2.95, 0.0, 0.0)]
    rings = [((0, y, 0.92 + (0.05 if y > 1.5 else 0)), rx, rz) for y, rx, rz in prof]
    cent = [("b0", -1.8), ("b1", -0.6), ("b2", 0.65), ("b3", 1.85), ("fluke", 2.8)]
    rb = [blend_weights(y, cent) for y, _, _ in prof]
    b = Builder("body")
    b.loft(rings, seg=10, mat="whale", ring_bones=rb, caps=True, up=(0, 0, 1))
    # belly: lower faces get the light colour
    mi = b._mi("whale_belly")
    for f in b.bm.faces:
        c = f.calc_center_median()
        if c.z < 0.78 and c.y < 1.3:
            f.material_index = mi
    for sx in (1, -1):
        b.sphere((0.07, 0.06, 0.12), at=(sx * 0.62, -1.95, 1.18), mat="eye", seg=5, rings=3, bone="b0")
        b.sphere((0.1, 0.05, 0.06), at=(sx * 0.7, -1.9, 0.9), mat="blush", seg=5, rings=3, bone="b0")
        fb = "fin_l" if sx > 0 else "fin_r"
        b.plate([(0, 0.2), (0.8, 0.0), (0.7, -0.35), (0, -0.25)], 0.09, at=(sx * 0.85, -0.6, 0.55), mat="whale", plane="XY", rot=(0, 0, 0), bone=fb)
        fl = "fluke"
        b.plate([(0, 0), (0.9 * sx, 0.5), (1.15 * sx, 0.1), (0.95 * sx, -0.2), (0.3 * sx, -0.1)], 0.1, at=(0, 2.7, 1.0), mat="whale", plane="XY", bone=fl)
    ob = skinned(b, arm)

    def swim(f, t):
        phi = TAU * t
        for i, bn in enumerate(("b0", "b1", "b2", "b3", "fluke")):
            V.key_bone(arm, "swim", f, bn, rot=(-(3 + 4 * i) * math.sin(phi - i * 0.9), 0, 0))
        V.key_bone(arm, "swim", f, "root", loc=(0, 0, 0.07 * math.sin(phi + 0.5)))
        V.key_bone(arm, "swim", f, "fin_l", rot=(0, 0, 10 * math.sin(2 * phi)))
        V.key_bone(arm, "swim", f, "fin_r", rot=(0, 0, -10 * math.sin(2 * phi)))

    V.clip("swim", 72, swim)

    def breach(f, t):
        arc = math.sin(math.pi * t)
        pitch = -52 * math.cos(math.pi * t)  # nose up first (negative about X), then dive
        V.key_bone(arm, "breach", f, "root", rot=(pitch, 0, 0), loc=(0, -2.8 * (t - 0.5), -1.7 + 3.6 * arc))
        curl = math.sin(math.pi * t)
        V.key_bone(arm, "breach", f, "b1", rot=(-8 * curl, 0, 0))
        V.key_bone(arm, "breach", f, "b2", rot=(-14 * curl, 0, 0))
        V.key_bone(arm, "breach", f, "b3", rot=(-20 * curl, 0, 0))
        V.key_bone(arm, "breach", f, "fluke", rot=(-25 * math.sin(TAU * t * 1.5) * curl, 0, 0))
        V.key_bone(arm, "breach", f, "fin_l", rot=(0, 0, 35 * curl))
        V.key_bone(arm, "breach", f, "fin_r", rot=(0, 0, -35 * curl))

    V.clip("breach", 72, breach, loop=False)

    def idle(f, t):
        phi = TAU * t
        V.key_bone(arm, "idle", f, "root", loc=(0, 0, 0.05 * math.sin(phi)), rot=(1.5 * math.sin(phi + 0.8), 0, 0))
        V.key_bone(arm, "idle", f, "fluke", rot=(-8 * math.sin(phi + 1.2), 0, 0))

    V.clip("idle", 90, idle)
    a = finish("whale", "Whale", "animal", ("max", 1.0), arm,
               [{"id": "default", "name": "Blue", "materials": {}}, {"id": "rose", "name": "Rose", "materials": {"whale": "#E9A4BC", "whale_belly": "#FFEAF0"}},
                {"id": "mint", "name": "Mint", "materials": {"whale": "#8FD0B4", "whale_belly": "#EDFBF3"}}],
               ORIGINAL, ["Procedural Blender build. The breach clip carries its own arc through the root bone (it starts below the waterline: origin z=0 is the waterline)."],
               {"armature": "rig", "mesh": "body"},
               {"origin": "the water line under the body centre; faces +z. breach: root dips to z=-1.7 m and rises 1.9 m above the waterline", "spout": "none: use particles above the head (bone b0)"})
    a.ground = False
    return a



def duck_parts(prefix, s, body_col, beak_col, parent_empty, at):
    """One duck as three rigid nodes: body (body, neck, head, beak, tail, wings) and two feet."""
    root = V.empty(prefix, at=at, size=0.1)
    b = Builder(prefix + "_body")
    b.sphere((0.2 * s, 0.32 * s, 0.2 * s), at=(0, 0, 0.28 * s), mat="duck", seg=8, rings=5)
    b.sphere((0.12 * s, 0.14 * s, 0.14 * s), at=(0, -0.3 * s, 0.5 * s), mat="duck", seg=7, rings=4)
    b.box((0.09 * s, 0.14 * s, 0.04 * s), at=(0, -0.43 * s, 0.48 * s), mat="beak", bevel=0.01 * s, smooth=False)
    for sx in (1, -1):
        b.sphere((0.02 * s, 0.02 * s, 0.025 * s), at=(sx * 0.07 * s, -0.37 * s, 0.55 * s), mat="eye", seg=4, rings=3)
        b.sphere((0.05 * s, 0.17 * s, 0.1 * s), at=(sx * 0.19 * s, 0.05 * s, 0.31 * s), mat="duck_wing", seg=5, rings=3)
    b.cyl(0.003, 0.15 * s, at=(0, 0.35 * s, 0.37 * s), mat="duck_wing", r2=0.07 * s, seg=5, axis="Y", rot=(-20, 0, 0))
    body = b.build(prefix + "_body")
    body.parent = root
    feet = []
    for sx, nm in ((1, "l"), (-1, "r")):
        fb = Builder(prefix + "_foot_" + nm)
        fb.plate([(-0.05 * s, 0.0), (0.05 * s, 0.0), (0.07 * s, -0.12 * s), (0.0, -0.16 * s), (-0.07 * s, -0.12 * s)], 0.012 * s, mat="beak", plane="XY")
        f = fb.build(prefix + "_foot_" + nm)
        f.parent = root
        f.location = (sx * 0.08 * s, -0.02 * s, 0.01)
        feet.append(f)
    return root, body, feet


def ducks():
    mat("duck", "#FFF3B0")
    mat("duck_wing", "#F6D868")
    mat("beak", "#F5894A")
    mat("eye", "#3A2E2A")
    group = V.empty("ducks", at=(0, 0, 0))
    members = []
    layout = [("duck_mother", 1.0, "#FFF9EE", (0.0, -0.55, 0.0)), ("duckling_0", 0.42, "#FFE98A", (-0.14, 0.15, 0.0)), ("duckling_1", 0.42, "#FFE98A", (0.14, 0.6, 0.0)), ("duckling_2", 0.42, "#FFE98A", (-0.06, 1.05, 0.0))]
    for i, (nm, s, col, at) in enumerate(layout):
        root, body, feet = duck_parts(nm, s, col, "#F5894A", group, at)
        root.parent = group
        members.append((root, body, feet, i))
    mother_body = members[0][1]
    mat("duck_mother", "#FFF9EE")
    # mother is white-cream: swap material on her body part 0 only
    for slot in mother_body.material_slots:
        if slot.material.name == "duck":
            slot.material = bpy.data.materials["duck_mother"]
    # ducklings: leave "duck" colour as is (yellow)
    for root, body, feet, i in members[1:]:
        pass

    def waddle(f, t):
        for root, body, feet, i in members:
            ph = TAU * t + i * 0.9
            k = 1.0 if i == 0 else 1.7  # ducklings take quicker steps
            ph2 = TAU * t * (1 if i == 0 else 2) + i * 0.9
            s = 1.0 if i == 0 else 0.42
            V.key_object(body, "waddle", f, loc=(0, 0, 0.025 * s * abs(math.sin(ph2))), rot=(0, 7 * math.sin(ph2), 3 * math.sin(ph2)))
            for j, ft in enumerate(feet):
                p = ph2 + (0 if j == 0 else math.pi)
                V.key_object(ft, "waddle", f, loc=(ft.location.x, -0.02 * s + 0.07 * s * math.sin(p), 0.01 + 0.05 * s * max(0.0, math.cos(p))))

    V.clip("waddle", 40, waddle)

    def idle(f, t):
        for root, body, feet, i in members:
            ph = TAU * t + i * 1.3
            s = 1.0 if i == 0 else 0.42
            V.key_object(body, "idle", f, rot=(3 * math.sin(ph), 0, 2 * math.sin(ph * 0.5)), loc=(0, 0, 0.004 * math.sin(ph * 2)))

    V.clip("idle", 60, idle)
    a = finish("ducks", "Mother duck and ducklings", "animal", ("max", 0.5), None,
               [{"id": "default", "name": "Cream mother", "materials": {}}, {"id": "mallard", "name": "Mallard", "materials": {"duck_mother": "#C7A57A"}}],
               ORIGINAL, ["Procedural Blender build: rigid nodes, no skeleton. Ducklings line up behind the mother (+y) and take two steps per mother step."],
               {"group": "ducks", "mother": "duck_mother", "ducklings": ["duckling_0", "duckling_1", "duckling_2"], "feet": "<duck>_foot_l / <duck>_foot_r"},
               {"origin": "ground, centred on the group; the mother leads toward +z, ducklings trail behind"})
    return a


BUILDERS = {
    **{aid: (lambda aid=aid: farm(aid)) for aid in FARM},
    "giraffe": giraffe,
    "elephant": elephant,
    "ducks": ducks,
    "whale": whale,
}
V.run(BUILDERS, WORK, ONLY)
