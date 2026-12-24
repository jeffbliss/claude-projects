"""Rebuild the top-of-everything surface (treetops, roofs) from the raw laser points, because the
published 1 m surface model understates tree heights here by a third or more.

For each 1 m cell: the highest return that is not flagged as noise. Cells no return fell in take
the ground height. Writes OUT/geotree.npz with the same ground model and the new surface, in the
form tools/lidar_tiles.py and tools/build_3d.py read.

Usage: python3 tools/pointcloud_surface.py LAZ_DIR CACHE_DIR OUT_DIR
"""
import glob, os, sys
import numpy as np
import laspy
from scipy import ndimage

laz_dir, cache, out = sys.argv[1:4]
z = np.load(os.path.join(cache, "geotree.npz"))
dem, gx, gy = z["dem"], float(z["gx"]), float(z["gy"])
rows, cols = dem.shape
top = np.full(rows * cols, -np.inf, np.float32)
for path in sorted(glob.glob(os.path.join(laz_dir, "*.laz"))):
    with laspy.open(path) as reader:
        for pts in reader.chunk_iterator(4_000_000):
            cls = np.asarray(pts.classification)
            keep = (cls != 7) & (cls != 18)
            x, y, h = np.asarray(pts.x)[keep], np.asarray(pts.y)[keep], np.asarray(pts.z)[keep].astype(np.float32)
            c, r = (x - gx).astype(np.int64), (gy - y).astype(np.int64)
            ok = (c >= 0) & (c < cols) & (r >= 0) & (r < rows)
            flat, h = r[ok] * cols + c[ok], h[ok]
            order = np.argsort(h)                      # ascending, so the highest write lands last
            tmp = np.full(rows * cols, -np.inf, np.float32)
            tmp[flat[order]] = h[order]
            np.maximum(top, tmp, out=top)
    print(" ", os.path.basename(path)[-15:], flush=True)
top = top.reshape(rows, cols)
ground = np.where(np.isnan(dem), np.nanmedian(dem), dem)
above = np.where(np.isfinite(top), top - ground, 0)
# A lone return far above all its neighbours is a bird or a stray, not a tree.
spike = above - ndimage.maximum_filter(above, footprint=np.array([[1, 1, 1], [1, 0, 1], [1, 1, 1]], bool)) > 8
above = np.clip(np.where(spike | (above > 50), ndimage.median_filter(above, 3), above), 0, 50)
above = ndimage.grey_closing(above, size=(3, 3))    # fill one-cell gaps between branches so crowns read as crowns
dsm = (ground + above).astype(np.float32)
os.makedirs(out, exist_ok=True)
np.savez_compressed(os.path.join(out, "geotree.npz"), dem=dem, dsm=dsm, gx=gx, gy=gy)
t = above[above > 3] * 3.28084
print("canopy over 10 ft: median %.0f ft, 90th %.0f, 99th %.0f, max %.0f; old surface 99th %.0f ft"
      % (np.median(t), np.percentile(t, 90), np.percentile(t, 99), t.max(), np.nanpercentile((z["dsm"] - dem), 99) * 3.28084))
