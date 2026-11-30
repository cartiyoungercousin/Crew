"""VRM Add-on for Blender (extension id 'vrm', v4.10.5) headless smoke test.

Always set a throwaway user dir first, e.g. (bash):
  export BLENDER_USER_RESOURCES=<scratch>/userdir
  BL="C:/Program Files/Blender Foundation/Blender 4.5/blender.exe"
  # 1) install (CLI, not a script):
  "$BL" -b --factory-startup --command extension install-file -r user_default -e <addon-vrm.zip>
  # 2) import + export round trip:
  "$BL" -b -P vrm_smoke.py -- <in.vrm> <out.vrm> [report.json]
Note: WITHOUT --factory-startup the user extension is loaded; with it, we enable it explicitly below.
"""
import bpy, sys, os, json, time, addon_utils

a = sys.argv[sys.argv.index("--") + 1:]
src, dst = a[0], a[1]
rep_path = a[2] if len(a) > 2 else None
rep = {"blender": bpy.app.version_string}

mods = [m for m in addon_utils.modules() if "vrm" in m.__name__.lower()]
rep["vrm_modules_found"] = [m.__name__ for m in mods]
enabled = [k for k in bpy.context.preferences.addons.keys() if "vrm" in k.lower()]
if not enabled:
    for m in mods:
        try:
            addon_utils.enable(m.__name__, default_set=True, persistent=False)
        except Exception as e:
            rep.setdefault("enable_errors", []).append(repr(e))
    enabled = [k for k in bpy.context.preferences.addons.keys() if "vrm" in k.lower()]
rep["enabled"] = enabled
rep["has_import_op"] = hasattr(bpy.ops.import_scene, "vrm")
rep["has_export_op"] = hasattr(bpy.ops.export_scene, "vrm")

t = time.perf_counter()
try:
    rep["import_result"] = list(bpy.ops.import_scene.vrm(filepath=src))
except Exception as e:
    rep["import_error"] = repr(e)
rep["import_s"] = round(time.perf_counter() - t, 3)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE']
rep["objects"] = len(bpy.data.objects)
rep["meshes"] = len([o for o in bpy.data.objects if o.type == 'MESH'])
rep["armatures"] = len(arm)
if arm:
    ext = arm[0].data.vrm_addon_extension
    rep["spec_version_imported"] = ext.spec_version
    rep["vrm0_humanoid_bones"] = len(ext.vrm0.humanoid.human_bones)
    rep["vrm1_present"] = hasattr(ext, "vrm1")
    bpy.ops.object.select_all(action='DESELECT')
    arm[0].select_set(True)
    bpy.context.view_layer.objects.active = arm[0]

for ver in ("1", "0"):
    out = dst if ver == "1" else dst.replace(".vrm", ".v0.vrm")
    t = time.perf_counter()
    try:
        if arm:
            arm[0].data.vrm_addon_extension.spec_version = ver + ".0"
        rep["export_v%s_result" % ver] = list(bpy.ops.export_scene.vrm(filepath=out))
        rep["export_v%s_bytes" % ver] = os.path.getsize(out)
    except Exception as e:
        rep["export_v%s_error" % ver] = repr(e)[:600]
    rep["export_v%s_s" % ver] = round(time.perf_counter() - t, 3)
print("VRM_REPORT " + json.dumps(rep))
if rep_path:
    json.dump(rep, open(rep_path, "w"), indent=1)
