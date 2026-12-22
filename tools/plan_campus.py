# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium", "shapely>=2.1"]
# ///
"""Take the plan of COMSATS University Islamabad out of OpenStreetMap.

    uv run tools/plan_campus.py

Reads data/islamabad.osm.pbf, which "npm run map" makes, and writes art/comsats-plan.json: buildings, areas, lines and
trees, in metres east and north of ORIGIN. tools/build_campus.py builds on it. It is kept in Git, since the model goes
by the numbers OpenStreetMap gives things, and those can change.
"""
import json
import math
from pathlib import Path

import osmium
import shapely

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = (33.65, 73.156)  # as in tools/build_campus.py and src/campus.ts
GROUNDS = 1585546346  # the university, in OpenStreetMap
_p = math.radians(33.70)  # as in tools/build_map.py
M_LAT = 111132.92 - 559.82 * math.cos(2 * _p) + 1.175 * math.cos(4 * _p)
M_LON = 111412.84 * math.cos(_p) - 93.5 * math.cos(3 * _p)
KEPT = ("name", "building", "height", "building:levels", "barrier", "highway", "leisure", "sport", "natural", "landuse", "amenity",
        "surface", "leaf_type", "leaf_cycle", "trees", "generator:source", "waterway")


def metres(nodes):
    return [((n.lon - ORIGIN[1]) * M_LON, (n.lat - ORIGIN[0]) * M_LAT) for n in nodes]


def tidy(points):
    return [[round(x, 1), round(y, 1)] for x, y in points]


areas, lines, trees, outline = [], [], [], None
for o in osmium.FileProcessor(str(ROOT / "data/islamabad.osm.pbf")).with_locations().with_areas():
    tags = {k: o.tags[k] for k in KEPT if k in o.tags}
    if o.is_node():
        if tags.get("natural") in ("tree", "shrub"):
            trees.append((metres([o.location])[0], tags))
    elif o.is_way():
        if tags and not o.is_closed() and all(n.location.valid() for n in o.nodes):
            lines.append((o.id, shapely.LineString(metres([n.location for n in o.nodes])), tags))
    elif o.is_area() and tags:
        for ring in o.outer_rings():
            shape = shapely.Polygon(metres(ring))
            if o.orig_id() == GROUNDS:
                outline = shape
            elif "indoor" not in o.tags and ("building" in o.tags or "building:part" not in o.tags):  # not the rooms
                areas.append((o.orig_id(), shape, tags))

if outline is None:
    raise SystemExit("The university is not in data/islamabad.osm.pbf any more.")
near = outline.buffer(3)
plan = {"outline": tidy(shapely.get_coordinates(shapely.orient_polygons(outline.simplify(.3)))[:-1]), "areas": [], "lines": [], "trees": []}
for i, shape, tags in areas:
    if not near.contains(shape.centroid) or not shape.intersects(outline) or shape.area > .5 * outline.area:
        continue
    ring = shapely.get_coordinates(shapely.orient_polygons(shape.simplify(.25)))[:-1]
    plan["areas"].append({"id": i, "ring": tidy(ring), **tags})
for i, line, tags in lines:
    if near.contains(line.centroid) or line.intersection(outline).length > 15:
        plan["lines"].append({"id": i, "points": tidy(line.coords), **tags})
for (x, y), tags in trees:
    if outline.contains(shapely.Point(x, y)):
        plan["trees"].append([round(x, 1), round(y, 1), tags.get("natural"), tags.get("leaf_type"), tags.get("leaf_cycle"), tags.get("trees")])

rows = ",\n".join(f'"{k}": [\n' + ",\n".join(json.dumps(v, ensure_ascii=False) for v in plan[k]) + "\n]" for k in plan)
(ROOT / "art/comsats-plan.json").write_text("{\n" + rows + "\n}\n")
print({k: len(v) for k, v in plan.items()})
