"""rlib.py: shared helpers for the roster pipeline (people, animals, props), Blender 4.5 headless.

Run a builder like

    blender -b --factory-startup -P tools/blender/roster/build_humans.py -- <workdir> [ids...]

Each builder writes <workdir>/<id>.glb (raw: no meshopt yet) and <workdir>/<id>.meta.json. run.mjs drives the whole
pipeline (build, gltf-transform, copy into assets/, manifest).

Conventions (same as tools/blender/vignettes/vcommon.py, which this file reuses): Blender axes, Z up; a character
FACES -Y (exported as +Z, the office's "front"); its LEFT is +X; the origin is between the feet on the floor.
Flat palette colours only (Principled base colour -> glTF baseColorFactor); the engine swaps in the VRM toon
material (MToon, 0.012 ink outline) at load. Baked vertex AO is COLOR_0.
"""

import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "vignettes"))
import vcommon as V  # noqa: E402  (palette, mat(), Builder, bake_ao, select_only, ...)

ROOT = V.ROOT
INCOMING = V.INCOMING
BC = os.path.join(INCOMING, "quaternius", "base-characters", "Universal Base Characters[Standard]")
FARM = os.path.join(INCOMING, "quaternius", "farm-animals", "Blends")
VOL2 = os.path.join(INCOMING, "quaternius", "animal-pack-vol2", "Animal Pack Vol.2 by @Quaternius", "Blends")


def import_gltf(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in list(new):
        if o.name.startswith("Icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)
            new.remove(o)
    return new


def load_base(sex):
    """(armature, body, eyes, brows) of a Universal Base Character. The rest pose is already a T-pose."""
    objs = import_gltf(os.path.join(BC, "Base Characters", "Godot - UE", "Superhero_%s_FullBody.gltf" % sex.capitalize()))
    arm = next(o for o in objs if o.type == "ARMATURE")
    body = next(o for o in objs if o.type == "MESH" and o.name.lower().startswith("superhero"))
    eyes = next(o for o in objs if o.type == "MESH" and o.name.startswith("Eyes"))
    brows = next(o for o in objs if o.type == "MESH" and o.name.startswith("Eyebrows"))
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    return arm, body, eyes, brows


def import_hair(name):
    """A hairstyle from the pack, in character space (origin at 0), loose (not yet skinned)."""
    objs = import_gltf(os.path.join(BC, "Hairstyles", "Origin at 0", "glTF (Godot)", "%s.gltf" % name))
    return next(o for o in objs if o.type == "MESH")



def arm_modifier(mesh_ob, arm):
    for m in [m for m in mesh_ob.modifiers if m.type == "ARMATURE"]:
        mesh_ob.modifiers.remove(m)
    md = mesh_ob.modifiers.new("Armature", "ARMATURE")
    md.object = arm
    mesh_ob.parent = arm
    mesh_ob.matrix_parent_inverse = Matrix.Identity(4)
    return md


def bind_to_bone(ob, bone):
    ob.vertex_groups.clear()
    g = ob.vertex_groups.new(name=bone)
    g.add([v.index for v in ob.data.vertices], 1.0, "REPLACE")


def bisect(ob, planes):
    """Cut the mesh along planes [(point, normal)] so region borders (hems, cuffs) are straight edge loops."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    for co, no in planes:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, dist=1e-5)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def face_center(me, p):
    return sum((me.vertices[i].co for i in p.vertices), Vector()) / len(p.vertices)


def shell(src, name, keep, offset, smooth=0, smooth_factor=0.5, mat=None, clearance=0.0045, skip_groups=None, skip_at=0.5):
    """A clothing layer: a copy of the faces of `src` that `keep(centroid)` accepts, pushed out along the vertex
    normals by `offset` (a number or fn(co) -> metres), then Laplacian-smoothed so muscle and anatomy soften. Vertices
    on the border keep their offset position (so hems stay clean lines). Skin weights are inherited."""
    dup = src.copy()
    dup.data = src.data.copy()
    dup.name = dup.data.name = name
    bpy.context.scene.collection.objects.link(dup)
    dup.modifiers.clear()
    bm = bmesh.new()
    bm.from_mesh(dup.data)
    bm.faces.ensure_lookup_table()
    skip_idx = [src.vertex_groups[g].index for g in (skip_groups or []) if g in src.vertex_groups]
    dl = bm.verts.layers.deform.active

    def skipped(f):
        # faces mostly weighted to the neck / head bones are left bare (the neckline follows the
        # skin weights)
        if not skip_idx or dl is None:
            return False
        w = sum(sum(v[dl].get(i, 0.0) for i in skip_idx) for v in f.verts) / len(f.verts)
        return w >= skip_at

    drop = [f for f in bm.faces if skipped(f) or not keep(sum((v.co for v in f.verts), Vector()) / len(f.verts))]
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    bm.verts.ensure_lookup_table()
    for v in list(bm.verts):
        if not v.link_faces:
            bm.verts.remove(v)
    bm.normal_update()
    offs = offset if callable(offset) else (lambda co, o=offset: o)
    base = {v: (v.co.copy(), v.normal.copy()) for v in bm.verts}
    for v in bm.verts:
        v.co = v.co + v.normal * offs(v.co)
    border = {v for e in bm.edges if e.is_boundary for v in e.verts}
    inner = [v for v in bm.verts if v not in border]
    for _ in range(smooth):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=smooth_factor, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # smoothing shrinks limbs: never let the layer sink into the body.
    def clamp():
        for v, (p0, n0) in base.items():
            d = (v.co - p0).dot(n0)
            if d < clearance:
                v.co = v.co + n0 * (clearance - d)

    if clearance > 0:
        clamp()
        for _ in range(3):
            bmesh.ops.smooth_vert(bm, verts=inner, factor=0.35, use_axis_x=True, use_axis_y=True, use_axis_z=True)
            clamp()
    bm.normal_update()
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(dup.data)
    bm.free()
    dup.data.materials.clear()
    if mat is not None:
        dup.data.materials.append(bpy.data.materials[mat] if isinstance(mat, str) else mat)
    dup.data.update()
    return dup


def set_material(ob, m):
    ob.data.materials.clear()
    ob.data.materials.append(bpy.data.materials[m] if isinstance(m, str) else m)
    for p in ob.data.polygons:
        p.material_index = 0
        p.use_smooth = True


def join(target, others):
    V.select_only([target] + others)
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.join()
    return target


def rigid(ob, bone):
    """Weight every vertex to one bone (rigid parts: earrings, glasses, buttons)."""
    bind_to_bone(ob, bone)


def decimate(ob, tris, symmetric=True):
    cur = V.tris(ob)
    if cur <= tris:
        return
    md = ob.modifiers.new("dec", "DECIMATE")
    md.decimate_type = "COLLAPSE"
    md.ratio = tris / cur
    md.use_symmetry = symmetric
    md.symmetry_axis = "X"
    md.use_collapse_triangulate = True
    V.select_only([ob])
    bpy.ops.object.modifier_apply(modifier="dec")


def bounds(objs):
    pts = []
    for o in objs:
        mw = o.matrix_world
        pts.extend(mw @ v.co for v in o.data.vertices)
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return mn, mx


def head_vertices(body, arm, min_weight=0.5):
    """World-space positions of the body vertices that are mostly weighted to the Head bone."""
    gi = body.vertex_groups["Head"].index
    out = []
    for v in body.data.vertices:
        w = sum(g.weight for g in v.groups if g.group == gi)
        if w >= min_weight:
            out.append(v.co.copy())
    return out


def shape_key(ob, name, fn):
    """Add a shape key `name` whose vertex positions are fn(index, co) -> new co (the basis is created first)."""
    if ob.data.shape_keys is None:
        ob.shape_key_add(name="Basis", from_mix=False)
    key = ob.shape_key_add(name=name, from_mix=False)
    for i, d in enumerate(key.data):
        d.co = fn(i, ob.data.vertices[i].co.copy())
    return key



def export_glb(path, animations=False, morph=False):
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_vertex_color="ACTIVE",
        export_active_vertex_color_when_no_material=True,
        export_yup=True,
        export_apply=False,
        export_cameras=False,
        export_lights=False,
        export_tangents=False,
        export_animations=animations,
        export_animation_mode="NLA_TRACKS" if animations else "ACTIONS",
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_skins=True,
        export_morph=morph,
        export_morph_normal=False,
        export_extras=True,
        export_image_format="AUTO",
    )


def write_meta(workdir, aid, meta):
    with open(os.path.join(workdir, aid + ".meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=1)



def preview(path_png, views=("front", "iso"), size=720, objs=None, zoom=None, center=None):
    """Workbench renders of the current scene (flat material colours + studio light + ink outline)."""
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.film_transparent = False
    sc.render.resolution_x = size * len(views)
    sc.render.resolution_y = size
    sc.display.shading.light = "STUDIO"
    sc.display.shading.color_type = "MATERIAL"
    sc.display.shading.show_object_outline = True
    sc.display.shading.object_outline_color = (0.35, 0.27, 0.21)
    sc.display.render_aa = "8"
    sc.view_settings.view_transform = "Standard"
    if sc.world is None:
        sc.world = bpy.data.worlds.new("w")
    sc.world.color = (0.92, 0.9, 0.86)
    cams = []
    objs = objs or [o for o in bpy.context.scene.objects if o.type == "MESH"]
    mn, mx = bounds(objs)
    c = center if center is not None else (mn + mx) / 2
    span = zoom if zoom is not None else max((mx - mn).z, (mx - mn).y) * 1.12
    ds = {"front": Vector((0, -1, 0.05)), "iso": Vector((1, -1, 0.5)), "side": Vector((1, 0, 0.05)), "back": Vector((0, 1, 0.05)),
          "top": Vector((0, -0.2, 1))}
    # render each view into its own image then place side by side through the film (multiple renders
    # -> one strip)
    import array
    strips = []
    for name in views:
        cd = bpy.data.cameras.new("cam_" + name)
        cd.type = "ORTHO"
        cd.ortho_scale = span
        cd.clip_end = 200
        cam = bpy.data.objects.new("cam_" + name, cd)
        sc.collection.objects.link(cam)
        d = ds[name].normalized()
        cam.location = c + d * 30
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sc.camera = cam
        sc.render.resolution_x = size
        tmp = path_png.replace(".png", "_%s.png" % name)
        sc.render.filepath = tmp
        bpy.ops.render.render(write_still=True)
        strips.append(tmp)
    return strips



def foot_shell(src, name, side, z_top, offset, upper_mat, sole_mat, sole_z, smooth=2):
    """A shoe for one foot: the convex hull of the foot's vertices (toes merge into a wedge), pushed out and rounded, with
    a darker sole below `sole_z`. Skin weights come from the foot vertices, so it follows the ankle and the ball."""
    dup = src.copy()
    dup.data = src.data.copy()
    dup.name = dup.data.name = name
    bpy.context.scene.collection.objects.link(dup)
    dup.modifiers.clear()
    bm = bmesh.new()
    bm.from_mesh(dup.data)
    drop = [v for v in bm.verts if not (v.co.x * side > 0 and v.co.z < z_top and abs(v.co.x) < 0.30)]
    bmesh.ops.delete(bm, geom=drop, context="VERTS")
    res = bmesh.ops.convex_hull(bm, input=bm.verts[:], use_existing_faces=False)
    junk = list(res.get("geom_interior", [])) + list(res.get("geom_unused", []))
    junk_verts = [g for g in junk if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.delete(bm, geom=junk_verts, context="VERTS")
    for v in list(bm.verts):
        if not v.link_faces:
            bm.verts.remove(v)
    bm.normal_update()
    for v in bm.verts:
        v.co = v.co + v.normal * offset
    for _ in range(smooth):
        bmesh.ops.smooth_vert(bm, verts=bm.verts[:], factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    dup.data.materials.clear()
    dup.data.materials.append(upper_mat)
    dup.data.materials.append(sole_mat)
    bm.faces.ensure_lookup_table()
    for f in bm.faces:
        c = sum((v.co for v in f.verts), Vector()) / len(f.verts)
        f.material_index = 1 if c.z < sole_z else 0
        f.smooth = True
    bm.to_mesh(dup.data)
    bm.free()
    dup.data.update()
    return dup


def soften(ob, keep, iterations=5, factor=0.5):
    """Smooth the body surface inside a region (a muscular base becomes a softer build)."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    verts = [v for v in bm.verts if keep(v.co)]
    for _ in range(iterations):
        bmesh.ops.smooth_vert(bm, verts=verts, factor=factor, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()


def boundary_points(ob, zmin, zmax, xmax=0.2):
    """Boundary vertices of a shell between two heights (the neckline), world space."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    pts = []
    for e in bm.edges:
        if e.is_boundary:
            for v in e.verts:
                if zmin < v.co.z < zmax and abs(v.co.x) < xmax:
                    pts.append(v.co.copy())
    bm.free()
    uniq = []
    for p in pts:
        if not any((p - q).length < 1e-5 for q in uniq):
            uniq.append(p)
    return uniq


def loop_tube(points, centre, radius, mat, bone, name="Trim"):
    """A rounded trim tube along a closed loop of points (sorted by angle round `centre`)."""
    pts = sorted(points, key=lambda p: math.atan2(p.x - centre.x, p.y - centre.y))
    b = V.Builder(name)
    n = len(pts)
    for i in range(n):
        a, c = pts[i], pts[(i + 1) % n]
        b.line(a, c, radius, mat=mat, seg=6, bone=bone, )
        b.sphere(radius * 1.05, at=tuple(a), mat=mat, seg=6, rings=4, bone=bone)
    return b
