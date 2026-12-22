# /// script
# requires-python = ">=3.12"
# dependencies = ["osmium", "numpy", "scipy", "shapely>=2.1"]
# ///
"""Trace the Metrobus Red Line, Saddar to Pak Secretariat and back, for the buses to follow.

    uv run tools/build_route.py

Reads data/islamabad.osm.pbf, which "npm run map" makes, and writes public/routes/red-line.json:

  points   [x, z] every STEP metres round the whole circuit, in the world axes of build_map.py
  cross    metres along, each way, of the place where they change sides
  stops    [name, metres along, direction], where direction is 0 to the Secretariat and 1 to Saddar

The track is OpenStreetMap's. It is one line where the lanes run side by side, and two round each
platform. The one-way lanes put the platforms of Rawalpindi, up to Faiz Ahmad Faiz, on the left of the
buses, and those of Islamabad on their right. So they keep right in the one and left in the other, and
change over once in between. The short tunnels under junctions are not dug in the game, nor is
the flyover through Rawalpindi built, so buses stay on the street there.

build_map.py also reads the result, to keep buildings off the lanes.
"""
import heapq
import json
import math
from collections import defaultdict
from pathlib import Path

import numpy as np
import osmium
from scipy.ndimage import gaussian_filter1d

ROOT = Path(__file__).resolve().parent.parent
LAT0, LON0 = 33.70, 73.06  # as in build_map.py
_p = math.radians(LAT0)
M_LAT = 111132.92 - 559.82 * math.cos(2 * _p) + 1.175 * math.cos(4 * _p)
M_LON = 111412.84 * math.cos(_p) - 93.5 * math.cos(3 * _p)

STEP = 4
LANE = 1.8  # from the middle of the track to the middle of a lane
SADDAR = (33.59288, 73.05481), (33.59306, 73.05507)  # where the track leaves the terminus, and arrives
SECRETARIAT = (33.73318, 73.09325), (33.73323, 73.09325)  # the end of the track, and where the loop round the terminus starts
STOPS = [  # south to north. Names differ a little from the map's, which has several spellings
    ("Saddar", 33.5935, 73.05583), ("Marir Chowk", 33.59979, 73.06297), ("Liaquat Bagh", 33.60607, 73.06582),
    ("Committee Chowk", 33.61385, 73.06508), ("Waris Khan", 33.6208, 73.06613), ("Chandni Chowk", 33.62998, 73.07195),
    ("Rehmanabad", 33.63609, 73.07489), ("6th Road", 33.64361, 73.07789), ("Shamsabad", 33.65044, 73.08034),
    ("Faizabad", 33.66134, 73.08295), ("IJP Road", 33.6565, 73.07198), ("Potohar", 33.66096, 73.06544),
    ("Khayaban-e-Johar", 33.66916, 73.05928), ("Faiz Ahmad Faiz", 33.67530, 73.05460),
    ("Kashmir Highway", 33.68503, 73.04723), ("Chaman", 33.69018, 73.04276), ("Ibn-e-Sina", 33.69604, 73.03837),
    ("Katchery", 33.70248, 73.0418), ("PIMS", 33.7059, 73.04844), ("Stock Exchange", 33.71151, 73.05902),
    ("7th Avenue", 33.71826, 73.07192), ("Shaheed-e-Millat", 33.72141, 73.07795), ("Parade Ground", 33.7246, 73.08407),
    ("Pak Secretariat", 33.73513, 73.09232),
]


def project(lat, lon):
    return (lon - LON0) * M_LON, (LAT0 - lat) * M_LAT


def read_track():
    """Every stretch of busway, as edges between nodes."""
    where, edges = {}, defaultdict(list)
    for way in osmium.FileProcessor(str(ROOT / "data/islamabad.osm.pbf"), osmium.osm.NODE | osmium.osm.WAY).with_locations():
        if not way.is_way() or way.tags.get("highway") != "busway":
            continue
        nodes = [n for n in way.nodes if n.location.valid()]
        for n in nodes:
            where[n.ref] = project(n.lat, n.lon)
        both = way.tags.get("oneway") != "yes"
        for a, b in zip(nodes, nodes[1:]):
            edges[a.ref].append((b.ref, both))
            if both:
                edges[b.ref].append((a.ref, both))
    return where, edges


def drive(where, edges, start, goal):
    """The shortest way that obeys the one-way lanes, as (from, to, two-way) for each piece."""
    best, came, heap = {start: 0}, {}, [(0, start)]
    while heap:
        far, here = heapq.heappop(heap)
        if here == goal:
            break
        if far > best[here]:
            continue
        for there, both in edges[here]:
            d = far + math.dist(where[here], where[there])
            if d < best.get(there, math.inf):
                best[there], came[there] = d, (here, both)
                heapq.heappush(heap, (d, there))
    if goal not in best:
        raise SystemExit("The busway in the map is broken somewhere, so there is no way through.")
    pieces, here = [], goal
    while here != start:
        before, both = came[here]
        pieces.append((where[before], where[here], both))
        here = before
    return pieces[::-1]


def even(points, extra, step):
    """Points a fixed distance apart round a closed line, and other values to match."""
    closed = np.vstack([points, points[:1]])
    along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(closed, axis=0).T))])
    n = round(along[-1] / step)
    s = np.arange(n) * along[-1] / n
    out = np.column_stack([np.interp(s, along, closed[:, k]) for k in (0, 1)])
    return out, [np.interp(s, along, np.append(e, e[0])) for e in extra]


def sides(points, way, single):
    """1 where buses keep left and -1 where they keep right, going by where the other lane is beside each platform."""
    half = int(np.argmin(points[:, 1]))
    side = np.zeros(len(points))
    for own, other in ((slice(0, half), slice(half, None)), (slice(half, None), slice(0, half))):
        for k in np.flatnonzero(single[own])[::10] + (own.start or 0):
            to = points[other][single[other]] - points[k]
            near = to[np.argmin((to ** 2).sum(axis=1))]
            side[k] = np.sign(near[1] * way[k, 0] - near[0] * way[k, 1])  # the other lane is on the right, or not
    known = np.flatnonzero(side)
    n = len(points)
    # Elsewhere, as at the nearest platform.
    spots, values = np.concatenate([known - n, known, known + n]), np.tile(side[known], 3)
    i = np.clip(np.searchsorted(spots, np.arange(n)), 1, len(spots) - 1)
    return np.where(np.arange(n) - spots[i - 1] < spots[i] - np.arange(n), values[i - 1], values[i])


def main():
    where, edges = read_track()
    nearest = lambda place: min(where, key=lambda k: math.dist(where[k], project(*place)))
    leave, arrive, end, loop = (nearest(p) for p in (*SADDAR, *SECRETARIAT))
    platform = nearest(STOPS[-1][1:])  # the loop starts and ends at one point, so go by way of this
    pieces = [*drive(where, edges, leave, end), *drive(where, edges, loop, platform), *drive(where, edges, platform, end),
              *drive(where, edges, end, arrive)]

    # A point every metre or so, and whether the line is for this direction alone.
    points, single = [], []
    for a, b, both in pieces:
        n = max(1, round(math.dist(a, b)))
        for k in range(n):
            points.append([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
            single.append(float(not both))
    points, (single,) = even(np.array(points), (single,), 1)
    smooth = gaussian_filter1d(points, 5, axis=0, mode="wrap")  # round off the corners of the map
    # More so at Saddar, where the two ends of the track do not quite meet.
    gap = np.minimum(np.arange(len(points)), len(points) - np.arange(len(points)))
    ease = np.clip(1.5 - gap / 40, 0, 1)[:, None]
    points = smooth * (1 - ease) + gaussian_filter1d(points, 11, axis=0, mode="wrap") * ease
    way = np.roll(points, -1, axis=0) - np.roll(points, 1, axis=0)
    way /= np.hypot(*way.T)[:, None]
    side = sides(points, way, single > .5)
    left = gaussian_filter1d(np.where(single > .5, 0, LANE * side), 12, mode="wrap")
    points = points + np.column_stack([way[:, 1], -way[:, 0]]) * left[:, None]  # left is (dz, -dx)

    points, _ = even(points, (), STEP)
    length = len(points) * np.hypot(*np.diff(np.vstack([points, points[:1]]), axis=0).T).mean()
    gap = length / len(points)
    half = int(np.argmin(points[:, 1]))  # the far side of the loop, which is as far north as they go
    # The two directions meet in the middle of the track once, away from the ends.
    there, back = points[:half], points[half:]
    apart = np.array([np.hypot(*(back - p).T).min() for p in there])
    a = 200 + int(np.argmin(apart[200:-200]))
    b = half + int(np.argmin(np.hypot(*(back - there[a]).T)))
    stops = []
    for way_, (lo, hi) in enumerate(((0, half), (half, len(points)))):
        for name, lat, lon in STOPS:
            d = np.hypot(*(points[lo:hi] - project(lat, lon)).T)
            k = lo + int(np.argmin(d))
            stops.append([name, round(k * gap, 1), way_])
            print(f"{name:18} {'to Saddar' if way_ else 'to Secretariat':15} {k * gap / 1000:6.2f} km   {d.min():5.1f} m from the track")
    stops.sort(key=lambda s: s[1])
    out = ROOT / "public/routes/red-line.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"length": round(float(length), 2), "points": np.round(points, 2).tolist(), "cross": [round(a * gap, 1), round(b * gap, 1)], "stops": stops}, separators=(",", ":")))
    print(f"{length / 1000:.1f} km round, {len(points)} points, {out.stat().st_size // 1024} KB")


main()
