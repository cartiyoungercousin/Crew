"""montage.py: tile PNGs into one sheet (Blender + numpy, no extra dependencies).

blender -b --factory-startup -P tools/blender/vignettes/montage.py -- out.png columns a.png b.png ...
Images must share a size. The background stays transparent (alpha is kept).
"""
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
out, cols, files = argv[0], int(argv[1]), argv[2:]
imgs = []
for f in files:
    im = bpy.data.images.load(f)
    w, h = im.size
    arr = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
    imgs.append(arr)
h, w = imgs[0].shape[:2]
rows = (len(imgs) + cols - 1) // cols
sheet = np.zeros((rows * h, cols * w, 4), dtype=np.float32)
for i, a in enumerate(imgs):
    r, c = divmod(i, cols)
    y0 = (rows - 1 - r) * h  # Blender images are bottom-up
    sheet[y0:y0 + h, c * w:(c + 1) * w] = a
res = bpy.data.images.new("sheet", cols * w, rows * h, alpha=True)
res.pixels.foreach_set(sheet.ravel())
res.filepath_raw = out
res.file_format = "PNG"
res.save()
print("MONTAGE", out, cols * w, rows * h)
