#!/usr/bin/env python3
"""Satellite pictures of the farm, 1982 to 2003, from USGS Landsat (Collection 2 Level-2 surface reflectance).

Usage: python3 -I tools/landsat.py CLIP_FOLDER
Rebuilds every picture in data/satellite/ and data/satellite/satellite.json. Needs rasterio, numpy, Pillow.

CLIP_FOLDER holds one GeoTIFF per scene in SCENES below, named by its USGS product id (LT05_L2SP_026030_19840707_02_T1.tif),
with five bands: red, green, blue, QA_PIXEL and a mask that is 0 where there is no picture. Any missing clip can be had again
from Microsoft Planetary Computer, which needs no account (one line, ITEM being the product id):
  https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/-91.693,43.224,-91.641,43.2785.tif?collection=landsat-c2-l2
    &item=ITEM&assets=red&assets=green&assets=blue&assets=qa_pixel&dst_crs=EPSG:32615

How the pictures are made:
- True color only: red, green and blue as the satellite recorded them, no infrared, no sharpening, nothing painted over.
- One brightness setting for every growing-season picture, so years can be set side by side: reflectance = DN * 0.0000275 - 0.2,
  then (reflectance / 0.24) ** 0.67. At most about 1% of any of those pictures is clipped to full brightness. Snow is several times
  brighter than summer land, and the two winter pictures differ just as much from each other, so each has its own setting.
- Warped once, nearest neighbor, to Web Mercator over exactly the map's extent, on a grid of about 3.5 m. The 30 m squares
  keep their shape and size, and no detail is invented between them.
- Cloud, shadow and snow shares come from the USGS quality band. The farm's share counts squares whose center is inside data/parcels.geojson.
- Haze is not in the quality band. A picture is called hazy when even its darkest 1% of land is bright in blue light (over 0.03).
"""
import calendar, json, math, os, sys
import numpy as np
import rasterio
from PIL import Image
from rasterio.features import geometry_mask
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_geom

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "satellite")
R = 6378137.0
PER_TILE = 128                     # picture pixels per zoom-16 map tile, about 3.5 m
SUMMER = (0.24, 0.67)              # reflectance shown as full brightness, gamma
CLOUD, SNOW = 1 | 2 | 8 | 16, 32   # QA_PIXEL bits: fill, dilated cloud, cloud, cloud shadow; snow
HAZE = 0.03
SATELLITES = {"LT04": ("Landsat 4", "Thematic Mapper"), "LT05": ("Landsat 5", "Thematic Mapper"),
              "LE07": ("Landsat 7", "Enhanced Thematic Mapper Plus")}
WINTER = {"LT04_L2SP_026030_19821115_02_T1": (0.40, 0.67), "LT04_L2SP_025030_19830127_02_T1": (0.85, 0.85)}
JUNE = "Many fields still show bare soil or very young crops."
GREEN = "Woods show dark green. Fields are lighter green or tan."
SCENES = {
    "LT04_L2SP_026030_19821115_02_T1": "Mid November, with some snow on the ground.",
    "LT04_L2SP_025030_19830127_02_T1": "Late January. Snow covers the fields and the woods stand out dark.",
    "LT05_L2SP_026030_19840707_02_T1": GREEN,
    "LT05_L2SP_026030_19850811_02_T1": "Some cloud and cloud shadow, mostly in the south of the picture.",
    "LT05_L2SP_025030_19860908_02_T1": GREEN,
    "LT05_L2SP_026030_19870716_02_T1": "Taken 13 days before the tornado of July 29, 1987.",
    "LT05_L2SP_026030_19870801_02_T1": "Taken 3 days after the tornado of July 29, 1987. A narrow path cannot be seen at this scale.",
    "LT05_L2SP_025030_19880828_02_T1": GREEN,
    "LT05_L2SP_026030_19890705_02_T1": GREEN,
    "LT05_L2SP_025030_19900701_02_T1": GREEN,
    "LT05_L2SP_026030_19910812_02_T1": "The scattered bright specks are flaws in the satellite's recording, not things on the ground.",
    "LT05_L2SP_025030_19920823_02_T1": "Hazy air washed out the colors that day. Play skips this picture.",
    "LT05_L2SP_026030_19930614_02_T1": JUNE,
    "LT05_L2SP_025030_19940728_02_T1": "Hazy air washed out the colors that day. Play skips this picture.",
    "LT05_L2SP_025030_19950901_02_T1": GREEN,
    "LT05_L2SP_025030_19960615_02_T1": JUNE,
    "LT05_L2SP_025030_19970805_02_T1": GREEN,
    "LT05_L2SP_026030_19980628_02_T1": GREEN,
    "LE07_L2SP_026030_19990725_02_T1": GREEN,
    "LE07_L2SP_026030_20000609_02_T1": JUNE,
    "LE07_L2SP_025030_20010808_02_T1": GREEN,
    "LE07_L2SP_026030_20020818_02_T1": GREEN,
    "LT05_L2SP_025030_20030923_02_T1": "Early fall. Many fields have turned brown.",
}


def merc(lat, lon):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def share(flags, where):
    return round(100 * float(flags[where].mean()), 2)


def main(folder):
    with open(os.path.join(ROOT, "tiles", "layers.json")) as f:
        (s, w), (n, e) = bounds = json.load(f)["bounds"]
    with open(os.path.join(ROOT, "data", "parcels.geojson")) as f:
        farm_shapes = [transform_geom("EPSG:4326", "EPSG:32615", x["geometry"]) for x in json.load(f)["features"]]
    (x0, y0), (x1, y1) = merc(s, w), merc(n, e)
    tile = 2 * math.pi * R / 2 ** 16
    width, height = round((x1 - x0) / tile) * PER_TILE, round((y1 - y0) / tile) * PER_TILE
    grid = from_bounds(x0, y0, x1, y1, width, height)

    os.makedirs(OUT, exist_ok=True)
    scenes = []
    for item, caption in SCENES.items():
        with rasterio.open(os.path.join(folder, item + ".tif")) as src:
            raw, place, crs = src.read(), src.transform, src.crs
        assert raw.shape[0] == 5 and crs.to_epsg() == 32615, item + ": not the clip this script expects"
        out = np.zeros((5, height, width), "uint16")
        reproject(raw, out, src_transform=place, src_crs=crs, dst_transform=grid, dst_crs="EPSG:3857", resampling=Resampling.nearest)
        assert (out[4] > 0).all(), item + ": does not cover the whole map"

        reflectance = out[:3] * 0.0000275 - 0.2
        full, gamma = WINTER.get(item, SUMMER)
        picture = np.round(255 * np.clip(reflectance / full, 0, 1) ** gamma).astype("uint8")
        stamp = item.split("_")[3]
        date = "%s-%s-%s" % (stamp[:4], stamp[4:6], stamp[6:])
        name = date + ".webp"
        Image.fromarray(picture.transpose(1, 2, 0)).save(os.path.join(OUT, name), "WEBP", lossless=True, quality=100, method=6)

        farm = geometry_mask(farm_shapes, raw.shape[1:], place, invert=True)
        everywhere = np.ones((height, width), bool)
        hazy = item not in WINTER and float(np.percentile(reflectance[2], 1)) > HAZE
        satellite, sensor = SATELLITES[item[:4]]
        scenes.append({
            "date": date, "label": "%s %d, %s" % (calendar.month_name[int(stamp[4:6])], int(stamp[6:]), stamp[:4]),
            "file": name, "satellite": satellite, "sensor": sensor, "product": item, "caption": caption,
            "winter": item in WINTER, "hazy": hazy, "playback": item not in WINTER and not hazy,
            "farmCloudPct": share((raw[3] & CLOUD) > 0, farm), "pictureCloudPct": share((out[3] & CLOUD) > 0, everywhere),
            "farmSnowPct": share((raw[3] & SNOW) > 0, farm),
        })
        print(date, satellite, "hazy" if hazy else "", os.path.getsize(os.path.join(OUT, name)) // 1024, "KB")

    keep = {x["file"] for x in scenes}
    for name in os.listdir(OUT):
        if name.endswith(".webp") and name not in keep:
            os.remove(os.path.join(OUT, name))
    meta = {
        "about": "Built by tools/landsat.py. farmCloudPct counts cloud and cloud shadow inside the property lines, pictureCloudPct in the whole picture, both from the USGS quality band.",
        "credit": "Landsat imagery courtesy of the U.S. Geological Survey", "source": "USGS Landsat Collection 2 Level-2, via Microsoft Planetary Computer",
        "bounds": bounds, "width": width, "height": height, "cellMeters": 30, "cellFeet": 98,
        "scaleNote": "Taken from space. Each square of the picture is about 100 feet across, so it shows fields and woods, not buildings or trails.",
        "compareNote": "Crops, season and satellite differ from picture to picture, so a new color does not by itself mean the land changed.",
        "comparisons": [{
            "id": "tornado-1987", "title": "Before and after the 1987 tornado", "dates": ["1987-07-16", "1987-08-01"],
            "caption": "The tornado passed on July 29, 1987, between these two pictures. At this scale a narrow path cannot be seen, and nothing here is claimed to be tornado damage.",
        }],
        "scenes": sorted(scenes, key=lambda x: x["date"]),
    }
    with open(os.path.join(OUT, "satellite.json"), "w") as f:
        json.dump(meta, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
