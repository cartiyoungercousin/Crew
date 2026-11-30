"""build_props.py: the beanbag, the newspaper, a tiny laptop and a pencil (all Crew-Original, toon palette, authored in office units).

blender -b --factory-startup -P tools/blender/roster/build_props.py -- <workdir> [ids...]

Office units: 1 unit is roughly a metre at toy scale (a character is about 1.4 tall, the desk top 0.6 high). Origins are on
the floor (or the table) under the object's centre; the front faces -Y (glTF +Z), like every other model.
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import rlib as R  # noqa: E402
import vcommon as V  # noqa: E402
from vcommon import Builder, mat  # noqa: E402

args = V.args()
WORK = args[0] if args else os.path.join(V.ROOT, "work", "roster")
ONLY = [a for a in args[1:] if not a.startswith("--")]
ORIGINAL = {"license": "Crew-Original", "packs": [], "derived": False, "original": True}


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def beanbag():
    """A squashy bag chair: six gore panels in two tones, a dent to sit in, a taller back, a little carry handle."""
    cover = mat("beanbag_cover", "#8E9BEA")
    alt = mat("beanbag_alt", "#A9B4F2")
    seam = mat("beanbag_seam", "#6F7DD0")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=14, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co
        r = math.hypot(x, y)
        ang = math.atan2(x, y)
        # body: wide and low, flat on the floor, belly slightly pinched toward the top
        sx, sy, sz = 0.52, 0.5, 0.34
        zz = z * sz + sz  # 0 .. 2 sz
        zz = max(zz, 0.0)
        if z < -0.78:
            zz = 0.0  # flat bottom
        belly = 1.0 - 0.18 * smoothstep(0.5, 1.0, z)
        nx, ny = x * sx * belly, y * sy * belly
        # the back (toward +Y) stands taller, the dent sits a little forward of the middle
        back = smoothstep(-0.1, 0.9, ny / 0.5)
        zz += 0.15 * back * smoothstep(0.1, 0.8, z)
        dent = math.exp(-(((nx) / 0.2) ** 2 + ((ny + 0.06) / 0.23) ** 2))
        zz -= 0.19 * dent * smoothstep(0.2, 1.0, z)
        v.co = Vector((nx, ny, zz))
    bm.normal_update()
    for f in bm.faces:
        c = sum((v.co for v in f.verts), Vector()) / len(f.verts)
        gore = int(((math.atan2(c.x, c.y) + math.pi) / (2 * math.pi)) * 6) % 6
        f.material_index = gore % 2
        f.smooth = True
    me = bpy.data.meshes.new("beanbag")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(cover)
    me.materials.append(alt)
    ob = bpy.data.objects.new("beanbag", me)
    bpy.context.scene.collection.objects.link(ob)
    # a carry handle at the back (the gore panels already read as seams)
    b = Builder("beanbag_trim")
    b.torus(0.05, 0.011, at=(0, 0.45, 0.33), mat=seam, rot=(90, 0, 0), seg=14, tube=5)
    trim = V.mesh_obj("trim", b)
    root = V.empty("beanbag_root")
    ob.parent = root
    trim.parent = root
    return root, [ob, trim]


def newspaper():
    """A two-page spread held in front of the reader; `page_flip` is the right-hand page's top sheet, hinged at the fold."""
    paper = mat("paper", "#FFFDF6")
    paper2 = mat("paper_back", "#F2EBDD")
    ink = mat("print", "#8E8579")
    head = mat("headline", "#4B5C84")
    photo = mat("photo", "#F28B82")
    w, h = 0.21, 0.30  # one page
    root = V.empty("newspaper_root")

    def page(name, side, with_art):
        b = Builder(name)
        b.box((w, 0.004, h), at=(side * w / 2, 0, h / 2), mat=paper, bevel=0.0006)
        if with_art:
            b.box((w * 0.78, 0.0014, 0.03), at=(side * w * 0.5, -0.0027, h * 0.86), mat=head)
            b.box((w * 0.34, 0.0014, 0.075), at=(side * w * 0.3, -0.0027, h * 0.62), mat=photo)
            for i in range(8):
                b.box((w * 0.34, 0.0012, 0.006), at=(side * w * 0.7, -0.0027, h * (0.74 - i * 0.058)), mat=ink)
                b.box((w * 0.34, 0.0012, 0.006), at=(side * w * 0.3, -0.0027, h * (0.44 - i * 0.042)), mat=ink)
        return b

    left = V.mesh_obj("page_left", page("page_left", -1, True))
    left.parent = root
    right = V.mesh_obj("page_right", page("page_right", 1, True))
    right.parent = root
    # the sheet that turns: slightly in front of the right page, hinged on the fold (x = 0)
    flip = V.mesh_obj("page_flip", page("page_flip", 1, False))
    flip.location = (0, -0.006, 0)
    flip.parent = root
    fb = Builder("flip_lines")
    for i in range(10):
        fb.box((w * 0.7, 0.0012, 0.006), at=(w * 0.5, -0.0027, h * (0.88 - i * 0.075)), mat=ink)
    fl = V.mesh_obj("page_flip_text", fb)
    fl.parent = flip
    return root, [left, right, flip, fl]


def laptop():
    """A laptop sized for a pug or a cat: 0.3 wide, lid open about 105 degrees, a glowing screen."""
    shell = mat("laptop_shell", "#C7BFB2")
    dark = mat("laptop_dark", "#8E8579")
    key = mat("laptop_keys", "#E7E1D6")
    screen = mat("lit_laptop_screen", "#CFE9F7", emissive=True, strength=1.0, emit="#CFE9F7")
    code = mat("laptop_code", "#74B9E8")
    root = V.empty("laptop_root")
    b = Builder("base")
    b.box((0.30, 0.20, 0.014), at=(0, 0, 0.007), mat=shell, bevel=0.003)
    b.box((0.26, 0.085, 0.002), at=(0, -0.03, 0.0145), mat=key)
    for i in range(4):
        b.box((0.255, 0.012, 0.0035), at=(0, -0.055 + i * 0.022, 0.0155), mat=dark)
    b.box((0.09, 0.05, 0.002), at=(0, 0.065, 0.0145), mat=dark)
    base = V.mesh_obj("laptop_base", b)
    base.parent = root
    lb = Builder("lid")
    lb.box((0.30, 0.012, 0.19), at=(0, 0, 0.095), mat=shell, bevel=0.003)
    lb.box((0.27, 0.002, 0.16), at=(0, -0.0065, 0.098), mat=screen)
    for i in range(5):
        lb.box((0.1 + 0.02 * (i % 3), 0.0016, 0.008), at=(-0.06 + 0.02 * (i % 2), -0.0075, 0.145 - i * 0.026), mat=code)
    lid = V.mesh_obj("laptop_lid", lb)
    lid.location = (0, 0.1, 0.014)
    lid.rotation_euler = (math.radians(-15), 0, 0)  # leaned back
    lid.parent = root
    return root, [base, lid]


def pencil():
    root = V.empty("pencil_root")
    yellow = mat("pencil_body", "#E8C547")
    wood = mat("pencil_wood", "#F4D9B0")
    lead = mat("pencil_lead", "#4A4547")
    pink = mat("pencil_eraser", "#F2A9A0")
    b = Builder("pencil")
    L = 0.2
    b.cyl(0.0095, L, at=(0, 0, 0.0095), mat=yellow, axis="Y", seg=6, smooth=False)
    b.cyl(0.0095, 0.03, at=(0, -L / 2 - 0.012, 0.0095), mat=wood, axis="Y", seg=6, r2=0.0025, smooth=False)
    b.cyl(0.0035, 0.012, at=(0, -L / 2 - 0.024, 0.0095), mat=lead, axis="Y", seg=6, smooth=False)
    b.cyl(0.0097, 0.022, at=(0, L / 2 + 0.01, 0.0095), mat=pink, axis="Y", seg=6, smooth=False)
    ob = V.mesh_obj("pencil", b)
    ob.parent = root
    return root, [ob]


def mug():
    """A coffee mug for the avatar's sip: 0.085 tall, handle on +X (the avatar's left when held in the right hand)."""
    ceramic = mat("mug_ceramic", "#FFF9EE")
    coffee = mat("mug_coffee", "#8A5A3B")
    root = V.empty("mug_root")
    b = Builder("mug")
    b.cyl(0.04, 0.085, at=(0, 0, 0.0425), mat=ceramic, seg=14, smooth=True)
    b.cyl(0.034, 0.004, at=(0, 0, 0.081), mat=coffee, seg=14, smooth=True)
    b.torus(0.024, 0.0065, at=(0.047, 0, 0.045), mat=ceramic, rot=(90, 0, 0), seg=12, tube=5)
    ob = V.mesh_obj("mug", b)
    ob.parent = root
    return root, [ob]


PROPS = {
    "mug": (mug, "A coffee mug for the owner avatar's sip."),
    "beanbag": (beanbag, "Beanbag chair in the toon palette: six gore panels, a dent to sit in, a taller back and a carry handle."),
    "newspaper": (newspaper, "Two-page newspaper spread with a hinged sheet (page_flip) for the page-turn."),
    "laptop": (laptop, "Tiny laptop for the animal characters' typing pose (0.3 wide, glowing screen)."),
    "pencil": (pencil, "A pencil to knock off the desk (the cat)."),
}


def main():
    os.makedirs(WORK, exist_ok=True)
    for pid, (fn, note) in PROPS.items():
        if ONLY and pid not in ONLY:
            continue
        V.reset()
        root, meshes = fn()
        for o in meshes:
            if o.type == "MESH":
                for p in o.data.polygons:
                    p.use_smooth = o.data.polygons[0].use_smooth
        # light vertex AO so the toon shading has some depth in the folds
        if pid in ("beanbag",):
            V.bake_ao([o for o in meshes if o.type == "MESH"], ground=True, samples=24, floor=0.7, rest=False)
        R.export_glb(os.path.join(WORK, pid + ".glb"), animations=False, morph=False)
        mn, mx = R.bounds([o for o in bpy.context.scene.objects if o.type == "MESH"])
        R.write_meta(
            WORK,
            pid,
            {
                "id": pid,
                "tris": sum(V.tris(o) for o in bpy.context.scene.objects if o.type == "MESH"),
                "size": [round(mx.x - mn.x, 3), round(mx.y - mn.y, 3), round(mx.z - mn.z, 3)],
                "source": ORIGINAL,
                "note": note,
            },
        )
        if os.environ.get("CREW_STAGE") == "preview":
            R.preview(os.path.join(WORK, pid + "_prev.png"), views=("front", "iso"), size=500)
        print("BUILT", pid)


main()
