#!/usr/bin/env python3
"""Work out the outlines of the working fields for the crop history. Used by crops.py.

A field here is ground worked as one piece as seen from the air, not an ownership piece. Each starts as a rough outline drawn by eye
over the 2023 photo (crops_outlines.json) and is then cut back by three independent layers, so the edges come from data:
  data/parcels.geojson   nothing outside the property outlines
  the public field layer USDA Agricultural Research Service field boundaries for Iowa (2019), used only to keep fields out of road
                         rights-of-way. Its own shapes are too coarse to use as fields here: it has one shape of 193 acres and one of 217.
  laser tree heights     ground under trees 2.5 m or taller, in clumps of about a third of an acre or more, is taken out (April 2020)
"""
import json, os, urllib.parse, urllib.request
import numpy as np
import shapely
from scipy import ndimage
from shapely.geometry import MultiPolygon, Polygon, shape
from shapely.ops import unary_union
import fetch_tiles as ft
import lidar_tiles as lt

ACRE = 4046.8564224
LAYER = "https://services1.arcgis.com/KNdRU5cN6ENqCTjk/arcgis/rest/services/IA_ACPFfields2019/FeatureServer/0"
AREA = "-91.6919,43.2252,-91.6425,43.2772"


def utm(geom):
    return shapely.transform(shape(geom), lambda p: np.column_stack(lt.utm15(p[:, 0], p[:, 1]))).buffer(0)


def field_layer(folder):
    path = os.path.join(folder, "field_layer.geojson")
    if not os.path.exists(path):
        ask = dict(geometry=AREA, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326, outFields="isAG", where="1=1", f="geojson")
        urllib.request.urlretrieve(LAYER + "/query?" + urllib.parse.urlencode(ask), path)
    return unary_union([utm(f["geometry"]) for f in json.load(open(path))["features"]])


def woods(folder):
    import affine, rasterio.features
    z = np.load(os.path.join(folder, "geotree.npz"))
    gx, gy = float(z["gx"]), float(z["gy"])
    tall = ndimage.uniform_filter(((z["dsm"] - z["dem"]) > 2.5).astype("f4"), 15) > .4
    tall = ndimage.binary_opening(tall, iterations=4)
    label, n = ndimage.label(tall)
    size = ndimage.sum(tall, label, range(1, n + 1))
    tall = np.isin(label, 1 + np.flatnonzero(size > 1200))
    grid = affine.Affine(1, 0, gx - .5, 0, -1, gy + .5)
    return unary_union([shape(g) for g, v in rasterio.features.shapes(tall.astype("u1"), mask=tall, transform=grid) if v]).buffer(0)


def build(folder, laser):
    farm = unary_union([utm(f["geometry"]) for f in json.load(open(os.path.join(ft.ROOT, "data", "parcels.geojson")))["features"]])
    allowed, trees, done, fields = field_layer(folder).buffer(4), woods(laser), Polygon(), []
    for rough in json.load(open(os.path.join(ft.HERE, "crops_outlines.json")))["fields"]:
        grass = rough["use"] == "grass"
        g = Polygon([(600000 + x, 4780000 + y) for x, y in rough["ring"]]).buffer(0)
        g = ((g & farm & allowed) - trees) - done
        r = 7 if grass else 9
        g = g.buffer(-r).buffer(r + 2).buffer(-2) & g                    # rounds off slivers narrower than a tractor pass or two
        pieces = [p for p in getattr(g, "geoms", [g]) if p.area > (1 if grass else .5) * ACRE]
        pieces = [Polygon(p.exterior, [h for h in p.interiors if Polygon(h).area > 1200]).simplify(1.5) for p in pieces]
        g = (pieces[0] if len(pieces) == 1 else MultiPolygon(pieces)) - done
        done = done | g
        fields.append(dict(number=rough["field"], use=rough["use"], shape=g))
    return fields
