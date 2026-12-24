# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium", "numpy", "scipy", "shapely>=2.1", "rasterio"]
# ///
"""Turn the raw map data into the files the game loads (public/map).

    uv run tools/build_map.py

World axes: x = east, y = up, z = south, in metres from ORIGIN.

public/map/
  map.json     grid sizes, place names, sector outlines, landmark positions, traffic lights, roundabouts
  height.bin   uint16 ground height, decimetres above sea level, CELL metres apart
  horizon.bin  the same, coarser and wider, for the distant hills
  t_X_Z.bin    one TILE x TILE square. Coordinates are int16 decimetres from the
               tile centre. uint32 counts [boxes, polygons, lines, areas], then int16s:
                 box      x z width depth angle*10000 height
                 polygon  height n  (x z)*n
                 line     class width n  (x z)*n
                 area     class rings  (n (x z)*n)*rings
"""
import gzip
import json
import math
import re
import time
from collections import defaultdict
from multiprocessing import Pool
from pathlib import Path

import numpy as np
import osmium
import rasterio
import shapely
from scipy import ndimage
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent
DATA, OUT = ROOT / "data", ROOT / "public" / "map"
ROUTE = ROOT / "public" / "routes" / "red-line.json"

LAT0, LON0 = 33.70, 73.06
_p = math.radians(LAT0)
M_LAT = 111132.92 - 559.82 * math.cos(2 * _p) + 1.175 * math.cos(4 * _p)
M_LON = 111412.84 * math.cos(_p) - 93.5 * math.cos(3 * _p)

TILE = 2000
NX, NZ = 24, 22
X0, Z0 = -NX * TILE / 2, -NZ * TILE / 2
CELL = 31.25
HCELL = 250.0
HX, HZ = 45000.0, 33000.0  # half extents of the horizon grid

WEST, EAST = LON0 + X0 / M_LON, LON0 - X0 / M_LON
NORTH, SOUTH = LAT0 - Z0 / M_LAT, LAT0 + Z0 / M_LAT

ROADS = {  # class, width in metres (one carriageway). Main roads go by their lanes instead: see lanes_of
    "motorway": (0, 10.5), "trunk": (0, 10.5), "primary": (0, 7.2),
    "motorway_link": (1, 6), "trunk_link": (1, 6), "primary_link": (1, 6),
    "secondary": (1, 7.2), "secondary_link": (1, 6), "tertiary": (1, 7.2), "tertiary_link": (1, 5.5),
    "busway": (1, 7), "unclassified": (2, 6), "residential": (2, 6), "living_street": (2, 5),
    "service": (2, 4), "road": (2, 6), "pedestrian": (3, 4), "track": (3, 3), "footway": (3, 2),
    "path": (3, 1.5), "steps": (3, 2), "cycleway": (3, 2.5),
}
LANE_WIDTHS = {1: 5, 2: 7.2, 3: 10.5, 4: 14, 5: 17.5, 6: 21}  # 7 m is the busway's alone, which the game knows it by
RAIL, WATERWAY = 4, 5
WATERWAYS = {"river": 14, "canal": 8, "stream": 4, "drain": 3}
AREAS = {
    ("landuse", "residential"): 0, ("landuse", "commercial"): 1, ("landuse", "retail"): 1,
    ("landuse", "industrial"): 2, ("landuse", "grass"): 3, ("landuse", "cemetery"): 3,
    ("landuse", "farmland"): 3, ("landuse", "meadow"): 3, ("landuse", "orchard"): 5,
    ("landuse", "recreation_ground"): 3, ("natural", "grassland"): 3, ("natural", "scrub"): 5,
    ("natural", "sand"): 6, ("leisure", "park"): 4, ("leisure", "garden"): 4,
    ("leisure", "golf_course"): 4, ("landuse", "forest"): 5, ("natural", "wood"): 5,
    ("leisure", "pitch"): 7, ("natural", "water"): 8, ("landuse", "reservoir"): 8,
}
COMMERCIAL_AREA = 1
MONUMENT = (33.69341, 73.06828)  # centre of the petals as mapped in OSM
MOSQUE_FOUNTAIN = (33.72903, 73.03871)  # the round one, at the foot of the entrance steps
CHECKED_HEIGHTS = {  # important towers with no height in OSM, and plazas whose floors can be counted in videos of I-8 Markaz
    "Saudi Pak Tower": 80, "Pakland City Center": 20.5, "EOBI Building (Mall & Shopping Complex)": 17,
}

MODELLED = {  # and how far round each to clear, in metres
    "The Centaurus Mall": 13, "PIMS Metro Bus Station": 3, "Metro Bus Terminal 7th Avenue": 3,
    "Metro Bus Terminal Stock Exchange": 3, "Islamabad Model College for Boys F-7/3": 0,
    "COMSATS University Islamabad": 0,
}

UNDERPASS = "7th Avenue Underpass"  # the one below Jinnah Avenue
RAMP = 130  # length of the slope at each end
FLYOVER = "Jinnah Avenue Bridge"  # part of its name
SLOPE = 150  # metres of solid ramp at each end
RAISED = 32  # added to the kind of a line on a flyover
UNDER, CUT = 8, 16  # added to the kind of a line: below a bridge, and ending square where that begins

SECTOR = re.compile(r"([B-I])[- ]?(\d{1,2})(?:/(\d))?")  # F-7, or a quarter of it: F-7/2

_start = time.time()


def log(*args):
    print(f"[{time.time() - _start:5.1f}s]", *args, flush=True)


def project(lonlat):
    a = np.asarray(lonlat, dtype=float)
    return np.column_stack([(a[:, 0] - LON0) * M_LON, (LAT0 - a[:, 1]) * M_LAT])


# --- terrain ---------------------------------------------------------------

def read_dem():
    tiles = []
    for east in ("072", "073"):
        with rasterio.open(DATA / f"Copernicus_DSM_COG_10_N33_00_E{east}_00_DEM.tif") as src:
            tiles.append(src.read(1))
            if east == "072":
                t = src.transform
    dem = np.hstack(tiles)

    def sample(x, z):
        lon, lat = LON0 + x / M_LON, LAT0 - z / M_LAT
        return ndimage.map_coordinates(dem, [(lat - t.f) / t.e - 0.5, (lon - t.c) / t.a - 0.5], order=1, mode="nearest")
    return sample


def smoothstep(a, b, v):
    v = np.clip((v - a) / (b - a), 0, 1)
    return v * v * (3 - 2 * v)


def build_terrain():
    sample = read_dem()
    gx, gz = np.meshgrid(X0 + np.arange(NX * TILE / CELL + 1) * CELL, Z0 + np.arange(NZ * TILE / CELL + 1) * CELL)
    surface = sample(gx, gz)
    # The source measures rooftops and treetops. On flat land, strip those bumps
    # to recover the ground; on the hills, keep the measured shape.
    opened = ndimage.gaussian_filter(ndimage.grey_opening(surface, size=5), 1.5)
    dz, dx = np.gradient(ndimage.gaussian_filter(surface, 4), CELL)
    hilly = smoothstep(0.06, 0.18, np.hypot(dx, dz))
    ground = opened * (1 - hilly) + ndimage.gaussian_filter(surface, 0.5) * hilly
    hx, hz = np.meshgrid(np.arange(-HX, HX + 1, HCELL), np.arange(-HZ, HZ + 1, HCELL))
    horizon = sample(hx, hz)
    return ground, horizon


# --- OpenStreetMap ---------------------------------------------------------

def clip_osm():
    out = DATA / "islamabad.osm.pbf"
    src = DATA / "pakistan-latest.osm.pbf"
    if out.exists() and out.stat().st_mtime > src.stat().st_mtime:
        return out
    ways = set()
    with osmium.BackReferenceWriter(str(out), ref_src=str(src), overwrite=True) as w:
        for o in osmium.FileProcessor(str(src)).with_locations():
            if o.is_node():
                if len(o.tags) and WEST < o.location.lon < EAST and SOUTH < o.location.lat < NORTH:
                    w.add(o)
            elif o.is_way():
                if any(n.location.valid() and WEST < n.lon < EAST and SOUTH < n.lat < NORTH for n in o.nodes):
                    ways.add(o.id)
                    w.add(o)
            elif o.tags.get("type") == "multipolygon" and any(m.type == "w" and m.ref in ways for m in o.members):
                w.add(o)
    return out


def number(text):
    m = re.match(r"\s*(\d+(\.\d+)?)", text or "")
    return float(m[1]) if m else None


def tagged_height(t):
    h = number(t.get("height"))
    levels = number(t.get("building:levels"))
    if h is None and levels:
        h = levels * 3.4 + 1
    if h is None and t.get("building") in ("roof", "carport", "hut", "shed", "garage"):
        h = 3.2
    return h if h and 1 < h < 400 else math.nan


def one_way(t):
    return t.get("oneway") in ("yes", "-1") or t.get("junction") == "roundabout" or t.get("highway") == "motorway"


def tagged_lanes(t):
    lanes = int(number(t.get("lanes")) or 0)
    # A single lane both ways is a slip of the mapper's on roads this big.
    return lanes if lanes in LANE_WIDTHS and (lanes > 1 or one_way(t)) else None


def usual_lanes(path):
    """How many lanes most of each named road is tagged with, for the stretches that are not."""
    found = defaultdict(lambda: defaultdict(float))
    for o in osmium.FileProcessor(str(path), osmium.osm.NODE | osmium.osm.WAY).with_locations():
        if not o.is_way() or ROADS.get(o.tags.get("highway"), (9,))[0] > 1 or not o.tags.get("name"):
            continue
        lanes, pts = tagged_lanes(o.tags), [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
        if lanes and len(pts) > 1:
            found[o.tags["name"], one_way(o.tags)][lanes] += shapely.LineString(project(pts)).length
    return {road: max(lengths, key=lengths.get) for road, lengths in found.items()}


def lanes_of(t, usual):
    """Lanes of a main road, or None to go by its class. Links differ from the road they are named after."""
    lanes = tagged_lanes(t)
    if not lanes and not t["highway"].endswith("_link"):
        lanes = usual.get((t.get("name"), one_way(t)))
        if not lanes and t["highway"] == "trunk" and not one_way(t):
            lanes = 2
    return lanes


def sector_name(text):
    m = SECTOR.fullmatch((text or "").strip())
    return m and f"{m[1]}-{m[2]}" + (f"/{m[3]}" if m[3] else "")


def pack_sectors(outlines, places):
    """[name, [x, z] for its label, rings] of every sector and quarter with a known outline."""
    shapes = {name: shapely.union_all([shapely.make_valid(p) for p in polys]) for name, polys in outlines.items()}
    quarters = defaultdict(list)
    for name in shapes:
        if "/" in name:
            quarters[name.split("/")[0]].append(name)
    # Quarters are drawn round their houses. A hull takes in the markaz and the green belts between them.
    for sector, names in quarters.items():
        if sector not in shapes and len(names) > 2:
            shapes[sector] = shapely.union_all([shapes[n] for n in names]).convex_hull
    # Where some quarters are only points, the nearest point says more than the outline of the whole sector.
    for name in {sector_name(p[0]) for p in places} - {None}:
        if "/" in name and name not in shapes:
            shapes.pop(name.split("/")[0], None)
    out = []
    for name, shape in sorted(shapes.items()):
        parts = [p for p in shapely.get_parts(shape.simplify(2)) if p.geom_type == "Polygon" and p.area > 1000]
        parts = [p for p in parts if abs(p.centroid.x) < -X0 and abs(p.centroid.y) < -Z0]
        if parts:
            at = max(parts, key=lambda p: p.area).representative_point()
            rings = [np.rint(shapely.get_coordinates(p.exterior)[:-1]).astype(int).tolist() for p in parts]
            out.append([name, [round(at.x), round(at.y)], rings])
    return out


# --- traffic lights and crossings --------------------------------------------

STOP_BACK = 11  # metres from the middle of a junction to where cars stop, if only the middle is mapped
SAME_JUNCTION = 45  # metres between traffic lights that work together


def back_along(pts, i, step, far):
    """The place `far` metres back along a way from its point `i`, and the way it runs from there."""
    at, left = pts[i], far
    j = i
    while 0 <= j + step < len(pts):
        leg = pts[j + step] - pts[j]
        long = math.hypot(*leg)
        if long >= left:
            at = pts[j] + leg * (left / long)
            break
        at, left, j = pts[j + step], left - long, j + step
    run = pts[i] - at
    return at, run / (math.hypot(*run) or 1)


def read_signals(path):
    """Traffic lights as [x, z, heading, one-way, junction, phase, phases], one for each road that comes up to
    one, and crossings as [x, z, heading]. The heading is that of the traffic, as an angle from +x towards +z.
    Roads at one junction take turns, as they do in Islamabad: each has a phase of its own."""
    lights, crossings, ways = set(), set(), []
    met = defaultdict(int)  # how many ways lead off from each point
    for o in osmium.FileProcessor(str(path)).with_locations():
        t = o.tags
        if o.is_node():
            if t.get("highway") == "traffic_signals":
                lights.add(o.id)
            elif t.get("highway") == "crossing" and t.get("crossing") not in ("no", "unmarked"):
                crossings.add(o.id)
        elif o.is_way():
            style = ROADS.get(t.get("highway"))
            if not style or style[0] > 2 or t["highway"] in ("service", "busway") or t.get("tunnel") == "yes":
                continue
            nodes = [n for n in o.nodes if n.location.valid()]
            if len(nodes) > 1:
                ids = [n.ref for n in nodes]
                for k, ref in enumerate(ids):
                    met[ref] += (k > 0) + (k < len(ids) - 1)
                ways.append((ids, project([(n.lon, n.lat) for n in nodes]), one_way(t), t.get("oneway") == "-1"))

    junctions = np.array([pts[i] for ids, pts, _, _ in ways for i, ref in enumerate(ids) if met[ref] > 2])
    near = cKDTree(junctions)
    found, marked = [], {}
    for ids, pts, single, against in ways:
        for i, ref in enumerate(ids):
            if ref in crossings and ref not in marked:
                run = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
                marked[ref] = [*np.round(pts[i], 1).tolist(), round(math.atan2(run[1], run[0]), 3)]
            if ref not in lights:
                continue
            middle = met[ref] > 2
            for step in ([1] if against else [-1]) if single else [-1, 1]:
                if not 0 <= i + step < len(ids):
                    continue
                # Not on the short pieces inside a junction, between one carriageway and the other.
                behind = ids[i + step:(i + 5 * step if i + 5 * step >= 0 else None):step]
                if any(b in lights and math.dist(pts[i], pts[ids.index(b)]) < 32 for b in behind):
                    continue
                at, run = back_along(pts, i, step, STOP_BACK if middle else 6)
                if not middle:
                    at = pts[i]
                    # On a two-way road, one that is off to the side of a junction is for those coming up to it.
                    away, k = near.query(pts[i])
                    if not single and away < 40 and np.dot(junctions[k] - pts[i], run) < 0:
                        continue
                if any(math.dist(at, it[0]) < 9 and np.dot(run, it[1]) > 0.8 for it in found):
                    continue
                if abs(at[0]) < -X0 and abs(at[1]) < -Z0:
                    found.append((at, run, single))

    out = []
    if found:
        places = cKDTree(np.array([at for at, _, _ in found]))
        links = places.sparse_distance_matrix(places, SAME_JUNCTION)
        groups = connected_components(links, directed=False)[1]
        for group in range(groups.max() + 1):
            members = [found[k] for k in np.flatnonzero(groups == group)]
            first = math.atan2(members[0][1][1], members[0][1][0])
            turns = [round((math.atan2(run[1], run[0]) - first) / (math.pi / 2)) % 4 for _, run, _ in members]
            order = sorted(set(turns))
            for (at, run, single), turn in zip(members, turns):
                out.append([*np.round(at, 1).tolist(), round(math.atan2(run[1], run[0]), 3), int(single),
                            group, order.index(turn), len(order)])
    return out, [it for it in marked.values() if abs(it[0]) < -X0 and abs(it[1]) < -Z0]


def read_roundabouts(path):
    """The islands of roundabouts as [x, z, radius]. Some are mapped in several pieces, which share their ends."""
    pieces = []
    for o in osmium.FileProcessor(str(path)).with_locations():
        if not o.is_way() or o.tags.get("junction") != "roundabout" or o.tags.get("highway") not in ROADS:
            continue
        nodes = [n for n in o.nodes if n.location.valid()]
        ids, pts = {n.ref for n in nodes}, project([(n.lon, n.lat) for n in nodes])
        width = ROADS[o.tags["highway"]][1]
        for other in [it for it in pieces if it[0] & ids]:
            pieces.remove(other)
            ids, pts, width = ids | other[0], np.vstack([pts, other[1]]), max(width, other[2])
        pieces.append((ids, pts, width))
    out = []
    for _, pts, width in pieces:
        hull = shapely.convex_hull(shapely.multipoints(pts))
        x, z = hull.centroid.coords[0]
        away = np.hypot(*(pts - [x, z]).T)
        radius = away.min() - width / 2
        # Only whole ones that are round.
        if radius > 3 and away.max() < away.min() * 1.35 and abs(x) < -X0 and abs(z) < -Z0:
            out.append(np.round([x, z, radius], 1).tolist())
    return out


def read_osm(path):
    usual = usual_lanes(path)
    lines, areas, buildings, places, landmarks, avenue = [], [], [], [], {}, []
    sunk, bridges, deck = [], [], []  # where they are in `lines`
    outlines = defaultdict(list)  # of sectors and their quarters, by name
    for o in osmium.FileProcessor(str(path)).with_locations().with_areas():
        t = o.tags
        if o.is_node():
            if "place" in t:
                name = t.get("name:en") or t.get("name")
                if name and name.isascii():
                    places.append((name, t["place"], o.location.lon, o.location.lat))
        elif o.is_way():
            style = ROADS.get(t.get("highway"))
            if style and t.get("area") != "yes":
                lanes = lanes_of(t, usual) if style[0] < 2 and t["highway"] != "busway" else None
                style = (style[0], LANE_WIDTHS[lanes] if lanes else style[1])
            elif t.get("railway") == "rail":
                style = (RAIL, 3)
            elif t.get("waterway") in WATERWAYS:
                style = (WATERWAY, WATERWAYS[t["waterway"]])
            else:
                continue
            if t.get("tunnel") == "yes":
                continue
            pts = [(n.lon, n.lat) for n in o.nodes if n.location.valid()]
            if len(pts) > 1:
                lines.append((*style, shapely.LineString(project(pts))))
                if t.get("name") == UNDERPASS:
                    sunk.append(len(lines) - 1)
                elif t.get("bridge") == "yes":
                    bridges.append(len(lines) - 1)
                if FLYOVER in (t.get("name:en") or t.get("name") or "") or t.get("highway") == "busway":
                    deck.append(len(lines) - 1)
                if "Jinnah Avenue" in (t.get("name:en") or t.get("name") or ""):
                    avenue.append(lines[-1][-1])
        elif o.is_area():
            cls = next((AREAS[k, t[k]] for k in ("natural", "leisure", "landuse") if k in t and (k, t[k]) in AREAS), None)
            building = t.get("building", "no") not in ("no", "construction")
            sector = None
            if not building and ("place" in t or t.get("boundary") == "administrative" or t.get("landuse") == "residential"):
                sector = sector_name(t.get("name:en")) or sector_name(t.get("name"))
            name = t.get("name:en") or t.get("name")
            if cls is None and not building and not sector and name not in MODELLED:
                continue
            for outer in o.outer_rings():
                shell = project([(n.lon, n.lat) for n in outer])
                if len(shell) < 4:
                    continue
                holes = [project([(n.lon, n.lat) for n in r]) for r in o.inner_rings(outer)]
                poly = shapely.Polygon(shell, [h for h in holes if len(h) > 3])
                if building:
                    buildings.append((poly, CHECKED_HEIGHTS.get(name) or tagged_height(t)))
                if name in MODELLED or (building and name == "Faisal Mosque"):  # a building, or the grounds of several
                    landmarks[name] = poly
                if cls is not None:
                    areas.append((cls, poly))
                if sector:
                    outlines[sector].append(poly)
    return lines, areas, buildings, places, landmarks, shapely.union_all(avenue).buffer(150), sunk, bridges, deck, outlines


def cut_underpass(lines, sunk, bridges):
    """Measure the underpass, and mark where its roads go below each bridge. Returns it, and the ground it takes up."""
    ways = [shapely.get_coordinates(g) for g in shapely.get_parts(shapely.line_merge(shapely.union_all([lines[i][-1] for i in sunk])))]
    a, b = sorted(ways, key=lambda w: -np.hypot(*(w[-1] - w[0])))[:2]  # shorter ones further along share the name
    if (a[-1] - a[0]) @ (b[-1] - b[0]) < 0:
        b = b[::-1]
    start, end = (a[0] + b[0]) / 2, (a[-1] + b[-1]) / 2
    along = (end - start) / np.hypot(*(end - start))
    right = np.array([-along[1], along[0]])
    local = lambda p: np.column_stack([(p - start) @ right, (p - start) @ along])
    box = lambda half, s0, s1: shapely.Polygon([start + right * r + along * s for r, s in ((-half, s0), (half, s0), (half, s1), (-half, s1))])
    width = max(lines[i][1] for i in sunk)

    strip = box(14, 0, np.hypot(*(end - start)))
    covers = []
    for i in bridges:
        over = shapely.get_coordinates(shapely.intersection(lines[i][-1], strip))
        if len(over):
            s = local(over)[:, 1]
            covers.append([s.min() - lines[i][1] / 2 - 3.2, s.max() + lines[i][1] / 2 + 3.2])
    covers.sort()
    merged = covers[:1]
    for s0, s1 in covers[1:]:
        if s0 - merged[-1][1] < 15:
            merged[-1][1] = max(merged[-1][1], s1)
        else:
            merged.append([s0, s1])
    s0, s1 = merged[0][0] - RAMP, merged[-1][1] + RAMP

    # How far each carriageway is from the middle, where the slopes start and end.
    offsets = [[np.interp(s, *local(w)[:, ::-1].T) for s in (s0, s1)] for w in (a, b)]
    half = max(abs(o) for pair in offsets for o in pair) + width / 2 + 1.3
    for i in sunk:
        kind, wide, line = lines[i]
        roofs = shapely.union_all([box(30, c0 + .3, c1 - .3) for c0, c1 in merged])  # paint a little way in
        below, rest = shapely.intersection(line, roofs), shapely.difference(line, roofs)
        parts = [(kind | UNDER, wide, g) for g in shapely.get_parts(below) if g.length > .1]
        parts += [(kind | (CUT if parts else 0), wide, g) for g in shapely.get_parts(rest) if g.length > .1]
        lines[i] = parts[0]
        lines += parts[1:]
    at = lambda s: np.round(start + along * s, 2).tolist()
    info = {
        "name": UNDERPASS, "start": at(s0), "end": at(s1), "half": round(half, 2), "ramp": RAMP,
        "covers": [[round(c - s0, 2) for c in pair] for pair in merged],
        "roads": [{"from": round(p, 2), "to": round(q, 2), "width": width} for p, q in offsets],
    }
    return info, box(half + 1, s0, s1)


def raise_flyover(lines, deck):
    """Measure the flyover, mark the roads on it, and move the slip roads clear of its ramps. Returns it, and the ground it takes up."""
    ways = sorted((shapely.get_coordinates(lines[i][-1]) for i in deck if lines[i][0] == 0), key=lambda w: -np.hypot(*(w[-1] - w[0])))
    a, b = ways[:2]  # the rest are where it meets the street
    if (a[-1] - a[0]) @ (b[-1] - b[0]) < 0:
        b = b[::-1]
    start, end = (a[0] + b[0]) / 2, (a[-1] + b[-1]) / 2
    length = np.hypot(*(end - start))
    along = (end - start) / length
    right = np.array([-along[1], along[0]])
    local = lambda p: np.column_stack([(p - start) @ right, (p - start) @ along])
    place = lambda q: start + q[:, :1] * right + q[:, 1:] * along
    offset = lambda w: [float(np.interp(s, *local(w)[np.argsort(local(w)[:, 1])][:, ::-1].T)) for s in (0, length)]
    (a0, a1), (b0, b1) = sorted((offset(a), offset(b)))
    wide = max(lines[i][1] for i in deck if lines[i][0] == 0)
    edge = lambda s: np.interp(s, [0, length], [b0 - a0, b1 - a1]) / 2 + wide / 2 + .6
    middle = lambda s: np.interp(s, [0, length], [a0 + b0, a1 + b1]) / 2
    corners = [(middle(s) + side * edge(s), s) for side, s in ((-1, 0), (1, 0), (1, length), (-1, length))]
    ground = shapely.Polygon(place(np.array(corners)))

    bus = [[], []]
    for i in deck:
        kind, wide_, line = lines[i]
        inside, rest = shapely.intersection(line, ground), shapely.difference(line, ground)
        if inside.length < 1:
            continue
        if kind == 1:
            q = local(shapely.get_coordinates(inside))
            bus[0] += q[:, 1].tolist()
            bus[1] += q[:, 0].tolist()
        parts = [(kind | RAISED, wide_, g) for g in shapely.get_parts(inside) if g.length > .1]
        parts += [(kind, wide_, g) for g in shapely.get_parts(rest) if g.length > .1]
        lines[i] = parts[0]
        lines += parts[1:]
    order = np.argsort(bus[0])
    track = [float(np.interp(s, np.array(bus[0])[order], np.array(bus[1])[order])) for s in (0, length)]

    # The tiles are flat, so roads mapped a little under the edge of a ramp have to stand further out.
    near = ground.buffer(8)
    for i, (kind, width, line) in enumerate(lines):
        if kind > 2 or not line.intersects(near):
            continue
        q = local(shapely.get_coordinates(shapely.segmentize(line, 8)))
        s, off = q[:, 1], q[:, 0] - middle(q[:, 1])
        ease = lambda t: (lambda u: u * u * (3 - 2 * u))(np.clip(t, 0, 1))
        ramps = np.where(np.abs(s - length / 2) > length / 2 - SLOPE, 1, ease((SLOPE + 40 - np.minimum(s, length - s)) / 40))
        beside = ease(s / 40) * ease((length - s) / 40) * ramps
        clear = edge(s) + width / 2 + .7
        push = np.where(np.abs(off) > edge(s) - 6, np.maximum(clear - np.abs(off), 0), 0) * beside
        if push.max() > .05:
            q[:, 0] += np.sign(off) * push
            lines[i] = (kind, width, shapely.LineString(place(q)))

    # Two rows of piers, moved along or left out where they would stand on the roads beneath.
    below = [g.buffer(w / 2 + 1.4) for k, w, g in lines if k < 3 and g.intersects(ground)]
    below = shapely.union_all(below) if below else shapely.Point()
    piers = []
    for s in np.arange(SLOPE + 12, length - SLOPE - 6, 24):
        for side in (-1, 1):
            for shift in (0, 3, -3, 6, -6, 9, -9):
                q = np.array([[middle(s + shift) + side * edge(s) * .58, s + shift]])
                if not below.contains(shapely.Point(place(q)[0])):
                    piers.append(np.round(q[0], 2).tolist())
                    break
    info = {
        "name": FLYOVER, "start": np.round(start, 2).tolist(), "end": np.round(end, 2).tolist(), "slope": SLOPE,
        "roads": [[round(v, 2) for v in o] for o in ((a0, a1), (b0, b1))], "width": wide, "bus": [round(v, 2) for v in track], "piers": piers,
    }
    return info, ground.buffer(1)


def clear_lanes(polys, heights):
    """Trim buildings back from where the metro buses run, as traced by build_route.py, and from the platforms between
    the lanes, which have stations of their own in the game."""
    if not ROUTE.exists():
        return polys, heights
    points = json.loads(ROUTE.read_text())["points"]
    track = shapely.LineString([*points, points[0]])
    lanes = track.buffer(2.6) | track.buffer(7.5).buffer(-7.5)  # the lanes part only to go round a platform
    hit = shapely.intersects(polys, lanes)
    left, high = [], []
    for poly, height in zip(shapely.difference(polys[hit], lanes), heights[hit]):
        for part in shapely.get_parts(poly):
            if part.geom_type != "Polygon" or part.buffer(-1).area < 20:  # just a sliver
                continue
            # It may be drawn as the box round it, so that has to be out of the way too.
            if not shapely.oriented_envelope(part).intersects(track):
                left.append(part)
                high.append(height)
    log(f"{hit.sum()} buildings on the bus lanes, trimmed to {len(left)}")
    return np.concatenate([polys[~hit], np.array(left, object)]), np.concatenate([heights[~hit], high])


# --- Microsoft footprints ----------------------------------------------------

def read_ms(path):
    coords, sizes = [], []
    with gzip.open(path, "rt") as f:
        for line in f:
            ring = json.loads(line)["geometry"]["coordinates"][0]
            lon, lat = ring[0]
            if WEST < lon < EAST and SOUTH < lat < NORTH and len(ring) > 3:
                coords += ring
                sizes.append(len(ring))
    return (project(coords) if coords else np.empty((0, 2))), np.array(sizes, dtype=int)


# --- heights -----------------------------------------------------------------

def estimate_heights(polys, tagged, commercial, blue_area):
    """Tagged height where OSM has one. Otherwise a plausible guess from size and place.

    The elevation data cannot supply these: at 30 m it barely registers even the
    tallest towers (checked against tagged buildings, correlation about 0.1).
    """
    c = shapely.centroid(polys)
    area = shapely.area(polys)
    rng = np.random.default_rng(1)
    r = rng.random(len(polys))
    floors = np.select([area < 35, area < 90, area < 450], [1, 1 + (r > .45), 2 + (r > .75)], 2 + (r > .5) + (r > .85))

    def inside(shape):
        hit = np.zeros(len(polys), bool)
        hit[shapely.STRtree(c).query(shape, predicate="contains")] = True
        return hit
    floors = np.where(inside(shapely.union_all(commercial)) & (area > 90), floors + 1 + (r * 2.5).astype(int), floors)
    floors = np.where(inside(blue_area) & (area > 250), 4 + (r * r * 9).astype(int), floors)
    h = floors * 3.3 + 0.8 + rng.random(len(polys)) * 0.8
    return np.where(np.isnan(tagged), h, tagged)


# --- tiles -------------------------------------------------------------------

def dm(a):
    return np.clip(np.rint(np.asarray(a) * 10), -32768, 32767).astype("<i2")


def tile_of(x, z):
    return np.floor((x - X0) / TILE).astype(int), np.floor((z - Z0) / TILE).astype(int)


def pack_buildings(polys, heights):
    """Rectangular buildings become boxes. Large irregular ones keep their outline."""
    box = shapely.oriented_envelope(polys)
    fill = shapely.area(polys) / np.maximum(shapely.area(box), 1e-6)
    area = shapely.area(polys)
    outline = ((area > 140) & (fill < .8)) | ((area > 1500) & (fill < .93))
    ring = shapely.get_coordinates(shapely.get_exterior_ring(box)).reshape(-1, 5, 2)
    a, b = ring[:, 1] - ring[:, 0], ring[:, 2] - ring[:, 1]
    w, d = np.hypot(*a.T), np.hypot(*b.T)
    centre = ring[:, :4].mean(axis=1)
    angle = np.arctan2(-a[:, 1], a[:, 0])
    angle = (angle + math.pi / 2) % math.pi - math.pi / 2
    shrink = np.where(outline, 1, np.sqrt(np.clip(fill, .6, 1)))  # keep the true floor area
    size = np.sqrt(area) + heights
    ix, iz = tile_of(*centre.T)
    inside = (ix >= 0) & (ix < NX) & (iz >= 0) & (iz < NZ)
    boxes, shapes = defaultdict(list), defaultdict(list)
    cx, cz = X0 + (ix + .5) * TILE, Z0 + (iz + .5) * TILE
    flat = np.column_stack([dm(centre[:, 0] - cx), dm(centre[:, 1] - cz), dm(w * shrink), dm(d * shrink),
                            np.rint(angle * 10000).astype("<i2"), dm(heights)])
    order = np.argsort(-size)  # biggest first: distant tiles draw only the start of the list
    sel = order[(inside & ~outline)[order]]
    key = ix[sel] * NZ + iz[sel]
    by_tile = np.argsort(key, kind="stable")
    keys, starts = np.unique(key[by_tile], return_index=True)
    for k, idx in zip(keys, np.split(sel[by_tile], starts[1:])):
        boxes[divmod(int(k), NZ)] = flat[idx]
    simple = shapely.simplify(polys, .4)
    for i in order[(inside & outline)[order]]:
        p = shapely.get_coordinates(shapely.get_exterior_ring(simple[i]))[:-1]
        if len(p) > 2:
            shapes[int(ix[i]), int(iz[i])].append(
                np.concatenate([[dm(heights[i]), len(p)], dm(p - [cx[i], cz[i]]).ravel()]))
    return boxes, shapes


def pack_features(items, polygons):
    """Cut lines or areas to each tile they touch, with a margin so edges join up."""
    out = defaultdict(list)
    geoms = np.array([i[-1] for i in items])
    if polygons:
        geoms = shapely.make_valid(geoms)
    geoms = shapely.simplify(geoms, 1.0 if polygons else .3)
    tree = shapely.STRtree(geoms)
    for ix in range(NX):
        for iz in range(NZ):
            x, z = X0 + ix * TILE, Z0 + iz * TILE
            m = 20
            hits = np.sort(tree.query(shapely.box(x - m, z - m, x + TILE + m, z + TILE + m)))
            if not len(hits):
                continue
            centre = [x + TILE / 2, z + TILE / 2]
            for i, g in zip(hits, shapely.clip_by_rect(geoms[hits], x - m, z - m, x + TILE + m, z + TILE + m)):
                for part in shapely.get_parts(g):
                    if polygons and part.geom_type == "Polygon" and part.area > 20:
                        rings = [part.exterior, *part.interiors]
                        data = [[items[i][0], len(rings)]]
                        for r in rings:
                            p = shapely.get_coordinates(r)[:-1]
                            data += [[len(p)], dm(p - centre).ravel()]
                        out[ix, iz].append((items[i][0], np.concatenate(data)))
                    elif not polygons and part.geom_type == "LineString":
                        p = shapely.get_coordinates(part)
                        out[ix, iz].append((-(items[i][0] & 7), np.concatenate(
                            [[items[i][0], round(items[i][1] * 10), len(p)], dm(p - centre).ravel()])))
    # Draw order: areas by class, then lines from paths up to main roads.
    return {k: [d for _, d in sorted(v, key=lambda e: e[0])] for k, v in out.items()}


def write_tiles(boxes, shapes, lines, areas):
    total = 0
    for ix in range(NX):
        for iz in range(NZ):
            k = ix, iz
            b, s, l, a = boxes.get(k, []), shapes.get(k, []), lines.get(k, []), areas.get(k, [])
            parts = [np.ravel(b), *s, *l, *a]
            body = np.concatenate(parts).astype("<i2").tobytes()
            data = np.array([len(b), len(s), len(l), len(a)], "<u4").tobytes() + body
            (OUT / f"t_{ix}_{iz}.bin").write_bytes(data)
            total += len(data)
    return total


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with Pool() as pool:
        terrain_job = pool.apply_async(build_terrain)
        osm_path = clip_osm()
        ms_jobs = pool.map_async(read_ms, sorted(DATA.glob("ms-buildings-Pakistan-*.csv.gz")), chunksize=1)
        lines, areas, osm, places, landmarks, blue_area, sunk, bridges, deck, outlines = read_osm(osm_path)
        log(f"OSM: {len(lines)} lines, {len(areas)} areas, {len(osm)} buildings")
        ground, horizon = terrain_job.get()
        ms = ms_jobs.get()
        log(f"terrain {ground.shape}, {ground.min():.0f} to {ground.max():.0f} m")

        (OUT / "height.bin").write_bytes(np.rint(ground * 10).astype("<u2").tobytes())
        (OUT / "horizon.bin").write_bytes(np.rint(horizon * 10).astype("<u2").tobytes())

        coords, sizes = np.vstack([m[0] for m in ms]), np.concatenate([m[1] for m in ms])
        rings = shapely.linearrings(coords, indices=np.repeat(np.arange(len(sizes)), sizes))
        ms_polys = shapely.make_valid(shapely.polygons(rings))
        ms_polys = ms_polys[(shapely.get_type_id(ms_polys) == 3) & (shapely.area(ms_polys) > 12)]
        osm_polys = np.array([b[0] for b in osm])
        ok = shapely.is_valid(osm_polys) & (shapely.area(osm_polys) > 6)
        osm_polys, tagged = osm_polys[ok], np.array([b[1] for b in osm])[ok]
        # OSM is hand-drawn, so where both have a building, keep OSM's.
        i, j = shapely.STRtree(osm_polys).query(ms_polys, predicate="intersects")
        overlap = shapely.area(shapely.intersection(ms_polys[i], osm_polys[j]))
        keep = np.ones(len(ms_polys), bool)
        keep[i[overlap > .2 * shapely.area(ms_polys[i])]] = False
        duplicates = (~keep).sum()
        # Flyovers and metro stations get detected as buildings, so drop those lying on main roads.
        roads = np.array([g.buffer(width / 2 - 1) for kind, width, g in lines if kind <= 1])
        i, j = shapely.STRtree(roads).query(ms_polys, predicate="intersects")
        on_road = np.bincount(i, shapely.area(shapely.intersection(ms_polys[i], roads[j])), len(ms_polys))
        on_road = on_road > .25 * shapely.area(ms_polys)
        ms_polys = ms_polys[keep & ~on_road]
        log(f"buildings: {len(osm_polys)} OSM + {len(ms_polys)} Microsoft "
            f"(dropped {duplicates} duplicates, {on_road.sum()} on roads)")

        polys = np.concatenate([osm_polys, ms_polys])
        tagged = np.concatenate([tagged, np.full(len(ms_polys), np.nan)])
        # These have models of their own in the game.
        monument = shapely.Point(project([MONUMENT[::-1]])[0])
        hit = shapely.distance(shapely.centroid(polys), monument) < 75
        if "Faisal Mosque" in landmarks:
            # The courtyard, the pool beside the hall, and the forecourt round the fountain.
            site = landmarks["Faisal Mosque"].minimum_rotated_rectangle.buffer(8)
            site |= shapely.Point(project([MOSQUE_FOUNTAIN[::-1]])[0]).buffer(34)
            hit |= shapely.intersects(polys, landmarks["Faisal Mosque"].centroid.buffer(30)) | shapely.contains(site, shapely.centroid(polys))
        polys, tagged = polys[~hit], tagged[~hit]
        shops = [shapely.make_valid(p) for c, p in areas if c == COMMERCIAL_AREA]
        heights = estimate_heights(polys, tagged, shops, blue_area)
        for name, reach in MODELLED.items():  # the Centaurus has towers, and sheds against its walls
            if name not in landmarks:
                continue
            hit = shapely.contains(landmarks[name].buffer(reach), shapely.centroid(polys))
            polys, heights = polys[~hit], heights[~hit]

        underpass, trench = cut_underpass(lines, sunk, bridges)
        hit = shapely.intersects(polys, trench)
        polys, heights = polys[~hit], heights[~hit]
        flyover, below = raise_flyover(lines, deck)
        under = shapely.intersects(polys, below)
        polys, heights = polys[~under], heights[~under]
        log(f"{FLYOVER}: {len(flyover['piers'])} piers, {under.sum()} buildings cleared")
        log(f"{UNDERPASS}: under {len(underpass['covers'])} bridges, {hit.sum()} buildings cleared")
        polys, heights = clear_lanes(polys, heights)

        # A drain is too narrow to see beside the drives of a modelled place, and painted it would cover them.
        modelled = shapely.union_all([landmarks[name] for name in MODELLED if name in landmarks])
        lines = [it for it in lines if it[:2] != (WATERWAY, WATERWAYS["drain"]) or not it[2].intersects(modelled)]
        line_job = pool.apply_async(pack_features, (lines, False))
        area_job = pool.apply_async(pack_features, (areas, True))
        boxes, shapes = pack_buildings(polys, heights)
        log(f"{sum(map(len, boxes.values()))} boxes, {sum(map(len, shapes.values()))} outlines")
        size = write_tiles(boxes, shapes, line_job.get(), area_job.get())

    marks = {}
    for name, poly in landmarks.items():
        r = shapely.get_coordinates(shapely.oriented_envelope(poly))
        marks[name] = {"centre": [round(v, 1) for v in poly.centroid.coords[0]], "rect": np.round(r[:4], 1).tolist()}
    marks["Pakistan Monument"] = {"centre": np.round(monument.coords[0], 1).tolist(), "rect": []}
    out_places = []
    for name, kind, lon, lat in places:
        x, z = project([(lon, lat)])[0]
        if abs(x) < -X0 and abs(z) < -Z0:
            out_places.append([name, kind, round(x), round(z)])
    signals, crossings = read_signals(DATA / "islamabad.osm.pbf")
    roundabouts = read_roundabouts(DATA / "islamabad.osm.pbf")
    (OUT / "map.json").write_text(json.dumps({
        "tile": TILE, "nx": NX, "nz": NZ, "x0": X0, "z0": Z0, "cell": CELL,
        "horizon": {"cell": HCELL, "halfX": HX, "halfZ": HZ},
        "origin": [LAT0, LON0], "metresPerDegree": [M_LAT, M_LON],
        "landmarks": marks, "underpasses": [underpass], "flyovers": [flyover], "places": out_places,
        "sectors": pack_sectors(outlines, places),
        "signals": signals, "crossings": crossings, "roundabouts": roundabouts,
    }, ensure_ascii=False))
    log(f"wrote {NX * NZ} tiles, {size / 1e6:.1f} MB, plus {(ground.size + horizon.size) * 2 / 1e6:.1f} MB of terrain")


if __name__ == "__main__":
    main()
