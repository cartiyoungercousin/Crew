"""Encode a PNG sequence to VP9 WebM or H.264 MP4 with Blender's own FFmpeg (there is no ffmpeg on the build machine).

    blender -b --factory-startup -P tools/blender/hero/hero_encode.py -- --frames DIR --out FILE --codec vp9|h264 --kbps N --fps N

DIR holds f_0001.png ... (already flattened onto the page colour: 8-bit RGB). The view transform is Standard, so the sequencer
passes the pixels through unchanged (sRGB in, sRGB out) apart from the YUV conversion.
"""
import bpy
import os
import sys

argv = sys.argv[sys.argv.index("--") + 1:]


def opt(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


frames_dir = os.path.abspath(opt("--frames"))
out = os.path.abspath(opt("--out"))
codec = opt("--codec", "vp9")
kbps = int(opt("--kbps", 600))
fps = int(opt("--fps", 30))
gop = int(opt("--gop", fps * 5))

files = sorted(f for f in os.listdir(frames_dir) if f.startswith("f_") and f.endswith(".png"))
if not files:
    raise SystemExit("no frames in " + frames_dir)

scene = bpy.context.scene
img = bpy.data.images.load(os.path.join(frames_dir, files[0]))
w, h = img.size
bpy.data.images.remove(img)

se = scene.sequence_editor_create()
coll = getattr(se, "strips", None) or se.sequences
strip = coll.new_image(name="frames", filepath=os.path.join(frames_dir, files[0]), channel=1, frame_start=1)
for f in files[1:]:
    strip.elements.append(f)

scene.frame_start = 1
scene.frame_end = len(files)
r = scene.render
r.resolution_x, r.resolution_y = w, h
r.resolution_percentage = 100
r.fps = fps
r.fps_base = 1.0
r.use_sequencer = True
r.use_compositing = False
r.dither_intensity = 0.0
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0.0
scene.view_settings.gamma = 1.0
scene.sequencer_colorspace_settings.name = "sRGB"

r.image_settings.file_format = "FFMPEG"
r.image_settings.color_mode = "RGB"
ff = r.ffmpeg
if codec == "vp9":
    ff.format = "WEBM"
    ff.codec = "WEBM"
else:
    ff.format = "MPEG4"
    ff.codec = "H264"
    ff.use_max_b_frames = True
    ff.max_b_frames = 3
ff.constant_rate_factor = "NONE"
ff.ffmpeg_preset = "BEST"
ff.video_bitrate = kbps
ff.minrate = 0
ff.maxrate = kbps * 2
ff.buffersize = kbps * 4
ff.gopsize = gop
ff.audio_codec = "NONE"
r.use_file_extension = False
r.filepath = out
if os.path.exists(out):
    os.remove(out)
bpy.ops.render.render(animation=True)
print("encoded", out, os.path.getsize(out), "bytes", w, "x", h, len(files), "frames")
