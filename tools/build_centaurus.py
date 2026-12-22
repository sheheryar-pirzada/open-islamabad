"""Model the Centaurus in Blender: three towers standing through the wavy roof of the mall.

    npm run centaurus

Writes art/blender/centaurus.blend, to look at or adjust, and public/models/centaurus.glb for the game.
The mall, the towers and their height follow OpenStreetMap. The wave of the roof, the facades and the
finishes are by eye from photos. Shop names and posters are made up.

x is right and y is forward for someone looking out of the front towards Jinnah Avenue, in metres from
the middle of the mall, so x is south-west. The forecourt is z = 0. The object "solid" is what people walk on and bump into, never drawn.
"""
import math
import random
import sys
from bisect import bisect_right
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
DEEP = -7  # how far walls go down; the ground falls away to the left
W, D = 88.9, 37.8  # half the mall
OVER = 3.2  # how far the roof reaches past the front and back
TOWERS = [(72.2, -5.2), (15.2, -3.9), (-38.2, -5.9)]
BASE, TOP, CROWN = 27, 99, 110  # where the storeys of a tower begin and end, and the top of its drum
FLOORS = 20
SURFACES = {  # colour, picture, metres to one repeat
    "stone": ("#ffffff", "stone", 12), "panel": ("#ffffff", "panel", 6), "roof": ("#ffffff", "roof", 6),
    "paving": ("#ffffff", "paving", 4.8), "glass": ("#ffffff", "glass", 12), "hall": ("#ffffff", "hall", 10),
    "shops": ("#ffffff", "shops", 0), "posters": ("#ffffff", "posters", 0),
    "trim": ("#c9cbca", None, 0), "steel": ("#8f9698", None, 0), "dark": ("#1b2023", None, 0),
    "louvre": ("#3a4144", None, 0), "deck": ("#8b8d8b", None, 0), "gold": ("#e2b04a", None, 0),
    "white": ("#eceae4", None, 0), "iron": ("#3b4043", None, 0), "lamp": ("#fff4d6", None, 0),
    "hedge": ("#3c5a2c", None, 0), "leaf": ("#55753a", None, 0), "soil": ("#5a4a38", None, 0),
    "red": ("#a8322c", None, 0), "green": ("#1f6a4c", None, 0), "blue": ("#24507e", None, 0), "plum": ("#5d2c55", None, 0),
}
drawn, solid = [], []


# --- pictures ------------------------------------------------------------------------

def image(name, rgb):
    """Row 0 is the bottom."""
    h, w, _ = rgb.shape
    made = bpy.data.images.new(name, w, h)
    made.pixels.foreach_set(np.dstack([np.clip(rgb, 0, 1), np.ones((h, w))]).astype(np.float32).ravel())
    made.file_format = "JPEG"
    made.pack()
    return made


def hexed(text):
    return np.array([int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def panes(rng, n, across, up, bar, rail, low, high, frame, blinds):
    """Glazing: each pane a little different, some with blinds part of the way down."""
    y, x = np.mgrid[0:n, 0:n] / n
    i, j = (y * up).astype(int), (x * across).astype(int)
    u, v = x * across % 1, y * up % 1
    tone = rng.random((up, across))[i, j][..., None]
    out = hexed(low) * (1 - tone) + hexed(high) * tone
    out = out * (.86 + .28 * v[..., None])
    drop = (rng.random((up, across)) * .7)[i, j]
    drawn_down = (rng.random((up, across)) < blinds)[i, j] & (v > 1 - drop)
    out[drawn_down] = out[drawn_down] * .55 + hexed("#8d9a98") * .3
    edge = (np.minimum(u, 1 - u) < bar) | (np.minimum(v, 1 - v) < rail)
    out[edge] = hexed(frame)
    return out


def pictures():
    rng = np.random.default_rng(7)
    grain = lambda h, w, s: 1 + (rng.random((h, w, 1)) - .5) * s

    n, rows = 1024, 20  # flat courses of stone in random lengths
    stone = np.zeros((n, n, 3))
    tints = [hexed(c) for c in ("#a89e8b", "#b5a88e", "#978f80", "#bfb398", "#b79a66", "#857d70", "#ada79a")]
    odds = [.22, .2, .17, .14, .09, .09, .09]
    for r in range(rows):
        y0, y1 = r * n // rows, (r + 1) * n // rows
        x, start = 0, int(rng.integers(n))
        while x < n:
            long = min(int(rng.uniform(1.2, 5) / 12 * n), n - x)
            long = n - x if n - x - long < 60 else long
            block = np.tile(tints[rng.choice(len(tints), p=odds)] * rng.uniform(.93, 1.07), (y1 - y0, long, 1))
            block[:2] *= .62
            block[:, :2] *= .74
            stone[y0:y1, (np.arange(x, x + long) + start) % n] = block
            x += long
    stone = stone * grain(n, n, .1)

    n = 512  # brushed metal panels, 1.5 m by 1.2 m
    y, x = np.mgrid[0:n, 0:n] / n
    tone = rng.random((5, 4))[(y * 5).astype(int), (x * 4).astype(int)][..., None]
    seam = (np.minimum(y * 5 % 1, 1 - y * 5 % 1) < .014) | (np.minimum(x * 4 % 1, 1 - x * 4 % 1) < .012)
    panel = hexed("#c4c6c3") * (.94 + .09 * tone) * grain(n, n, .03) * np.where(seam, .7, 1)[..., None]

    # Long roof sheets running down the slope, lapped every six metres.
    sheet = rng.random(12)[(y * 12).astype(int)][..., None]
    rib = np.minimum(y * 12 % 1, 1 - y * 12 % 1) < .05
    roof = hexed("#a9adae") * (.95 + .07 * sheet) * grain(n, n, .04) * np.where(rib, .8, 1)[..., None]
    roof[:, :3] *= .84

    tone = rng.random((8, 8))[(y * 8).astype(int), (x * 8).astype(int)][..., None]
    joint = (np.minimum(y * 8 % 1, 1 - y * 8 % 1) < .02) | (np.minimum(x * 8 % 1, 1 - x * 8 % 1) < .02)
    stripe = ((y * 8).astype(int) == 0)[..., None]
    paving = np.where(stripe, hexed("#8b8078"), hexed("#b9b2a5")) * (.9 + .14 * tone) * grain(n, n, .1) * np.where(joint, .74, 1)[..., None]

    glass = panes(rng, 1024, 8, 10, .024, .012, "#17303a", "#2c5663", "#66747a", .16)
    hall = panes(rng, 512, 4, 4, .02, .02, "#1a3c44", "#2f6670", "#aab2b2", 0)
    return {k: image(k, v) for k, v in {"stone": stone, "panel": panel, "roof": roof, "paving": paving, "glass": glass,
                                        "hall": hall, "shops": shops(rng), "posters": posters(rng)}.items()}


def shops(rng):
    """Eight lit windows side by side, each with things to sell and a pair of doors."""
    h, w = 256, 256
    out = np.zeros((h, w * 8, 3))
    v, u = np.mgrid[0:h, 0:w] / h  # 0..1 up, 0..1 across
    warm = [hexed(c) for c in ("#d8b98a", "#cfc3ae", "#c9a27c", "#d9cfba", "#b9bfc0", "#d2b27a", "#cdb7a6", "#c7c9bd")]
    for k in range(8):
        a = warm[k] * (.42 + .5 * v[..., None])
        a[v < .06] = hexed("#4a4643")
        for _ in range(26):  # goods, on rails and shelves
            x, y, bw, bh = rng.uniform(.02, .96), rng.choice([.1, .32, .54]), rng.uniform(.02, .07), rng.uniform(.08, .19)
            tint = np.clip(np.array([rng.random(), rng.random(), rng.random()]) * .28 + warm[k] * .42, 0, 1)
            a[(abs(u - x) < bw) & (v > y) & (v < y + bh)] = tint
        for y in (.09, .31, .53):
            a[(abs(v - y) < .006) & (abs(u - .5) > .16)] *= .4
        for x in (.2, .5, .8):  # ceiling lights
            a[np.hypot(u - x, (v - .93) * 1.6) < .035] = 1
        door = abs(u - .5) < .15
        a[door & (v < .74)] = a[door & (v < .74)] * .5 + hexed("#6b777a") * .28
        for x in (.0, .35, .5, .65, 1):
            a[(abs(u - x) < .009) & ((v < .74) | (abs(x - .5) > .1))] = hexed("#33383a")
        a[(abs(v - .74) < .01)] = hexed("#33383a")
        a[(abs(abs(u - .5) - .03) < .006) & (v > .3) & (v < .5)] = hexed("#d6d6d2")
        out[:, k * w:(k + 1) * w] = a
    return out


def posters(rng):
    """Four made-up posters: tea, a kite festival, a mountain holiday and cloth."""
    n = 256
    v, u = np.mgrid[0:n, 0:n] / n
    ring = lambda x, y, a, b=None: ((u - x) / a) ** 2 + ((v - y) / (b or a)) ** 2 < 1
    tea = np.tile(hexed("#b8452f"), (n, n, 1)) * (.8 + .35 * v[..., None])
    tea[ring(.5, .5, .36)] = hexed("#e9b75a")
    tea[(abs(u - .47) < .2 - (.55 - v) * .22) & (v > .3) & (v < .56)] = hexed("#f4efe4")
    tea[ring(.47, .56, .2, .045)] = hexed("#7d4520")
    tea[ring(.7, .46, .08) & ~ring(.7, .46, .05)] = hexed("#f4efe4")
    for x in (.4, .48, .56):
        tea[(abs(u - x - .015 * np.sin(v * 50)) < .009) & (v > .62) & (v < .78)] = hexed("#fff3d8")
    sky = hexed("#2f86b5") * (1 - v[..., None]) + hexed("#8fd0e6") * v[..., None]
    sky = sky[::-1].copy()
    for x, y, s, c in ((.3, .68, .16, "#e34b3c"), (.68, .78, .11, "#f4c534"), (.62, .42, .19, "#46a35c"), (.2, .32, .08, "#f08a2c")):
        d = abs(u - x) + abs(v - y)
        sky[d < s] = hexed(c)
        sky[(d < s) & ((u - x) * (v - y) > 0)] = hexed(c) * .78
        sky[(abs(u - x - .03 * np.sin((y - v) * 40)) < .005) & (v < y - s) & (v > y - s - .24)] = hexed("#ffffff")
    hills = hexed("#f0a45c") * (1 - v[..., None]) + hexed("#5b6fa8") * v[..., None]
    for k, (y, c) in enumerate((( .62, "#8c93b8"), (.46, "#5c6b96"), (.3, "#2c4a4c"))):
        line = y + sum(abs(np.sin(u * f + k * 2)) * .11 / g for f, g in ((5, 1), (11, 2), (23, 5))) - .05
        hills[v < line] = hexed(c)
        if not k:
            hills[(v < line) & (v > line - .035)] = hexed("#f6f3ee")
    cloth = np.tile(hexed("#31204a"), (n, n, 1))
    for k, c in enumerate(("#c63d6b", "#e0953a", "#2c9a8d", "#d9cba6")):
        x = .14 + k * .19 + .035 * np.sin(v * 9 + k)
        fold = (u > x) & (u < x + .17)
        cloth[fold] = (hexed(c) * (.72 + .4 * abs(np.sin((u - x) * 55))[..., None]))[fold]
        cloth[fold & (abs(v * 14 % 1 - .5) < .1)] *= 1.25
    return np.hstack([tea, sky, hills, cloth])


# --- shapes ------------------------------------------------------------------------------

def thing(verts, faces, stuff, walk=False, uv=None, show=True, smooth=False):
    mesh = bpy.data.meshes.new(stuff)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    if uv is None or walk:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.normal_update()
        if len(faces) == 1:  # a floor or a ramp, which only holds people up from its front
            bmesh.ops.reverse_faces(bm, faces=[f for f in bm.faces if f.normal.z < 0])
        bm.to_mesh(mesh)
        bm.free()
    layer = mesh.uv_layers.new(name="UVMap")
    repeat = SURFACES[stuff][2] or 1
    for face in mesh.polygons:
        face.use_smooth = smooth
        n = face.normal
        for loop in face.loop_indices:
            i = mesh.loops[loop].vertex_index
            if uv is not None:
                layer.data[loop].uv = uv[i]
                continue
            p = mesh.vertices[i].co
            if abs(n.z) > .7:
                layer.data[loop].uv = (p.x / repeat, p.y / repeat)
            else:  # along the wall, and up it
                along = Vector((-n.y, n.x, 0)).normalized()
                layer.data[loop].uv = (p.dot(along) / repeat, p.z / repeat)
    mesh.materials.append(bpy.data.materials[stuff])
    ob = bpy.data.objects.new(stuff, mesh)
    bpy.context.scene.collection.objects.link(ob)
    if show:
        drawn.append(ob)
    if walk:
        solid.append(ob)
    return ob


def slab(ring, top, bottom, stuff, walk=False, sides=None, show=True):
    """A flat shape with upright sides, which may be of something else. `ring` goes round once."""
    n = len(ring)
    up = [Vector((x, y, top)) for x, y in ring]
    down = [Vector((x, y, bottom)) for x, y in ring]
    if walk:  # one closed piece, so that it is solid all through
        thing([*down, *up], [tuple(range(n))[::-1], tuple(range(n, 2 * n)), *[(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]],
              stuff, True, show=False)
    if show:
        thing(up, [tuple(range(n))], stuff)
        thing([*down, *up], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], sides or stuff)


def box(x, y, z, w, d, h, stuff, turn=0.0, walk=False, show=True):
    """Standing on z."""
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z")
    p = [m @ Vector((a * w / 2, b * d / 2, c * h)) for c in (0, 1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return thing(p, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)], stuff, walk, show=show)


def pipe(path, radius, stuff, sides=6, closed=False):
    path = [Vector(p) for p in path]
    n, rings = len(path), []
    for i, p in enumerate(path):
        a, b = (path[i - 1], path[(i + 1) % n]) if closed else (path[max(i - 1, 0)], path[min(i + 1, n - 1)])
        way = (b - a).normalized()
        side = way.cross(Vector((.13, .21, .97))).normalized()
        up = side.cross(way)
        rings.append([p + (side * math.cos(t) + up * math.sin(t)) * radius for t in (k / sides * math.tau for k in range(sides))])
    faces = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) % n * sides + (k + 1) % sides, (i + 1) % n * sides + k)
             for i in range(n if closed else n - 1) for k in range(sides)]
    return thing([v for r in rings for v in r], faces, stuff, smooth=True)


def ribbon(low, high, stuff, smooth=True, rise=0.0):
    """A band between two lines of points, its picture laid by the metre along and up."""
    n, repeat, run = len(low), SURFACES[stuff][2] or 1, [0]
    for a, b in zip(low, low[1:]):
        run.append(run[-1] + (b - a).length)
    uv = [(r / repeat, rise / repeat) for r in run] + [(r / repeat, (rise + (h - l).length) / repeat) for r, l, h in zip(run, low, high)]
    return thing([*low, *high], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], stuff, uv=uv, smooth=smooth)


def railing(points, z, high=1.05):
    pts = [Vector((x, y, z)) for x, y in points]
    for h in (high, high * .55, high * .12):
        pipe([p + Vector((0, 0, h)) for p in pts], .028, "iron", 4)
    for a, b in zip(pts, pts[1:]):
        count = max(1, round((b - a).length / 1.6))
        for k in range(count + 1):
            p = a.lerp(b, k / count)
            box(p.x, p.y, z, .05, .05, high, "iron")
        middle = (a + b) / 2
        box(middle.x, middle.y, z, (b - a).length, .1, high, "iron", math.atan2(b.y - a.y, b.x - a.x), True, False)


def lettering(text, size, place, stuff):
    """`place(along, up)` says where each point goes, from the middle of the foot of the line."""
    curve = bpy.data.curves.new("text", "FONT")
    curve.body, curve.size, curve.align_x, curve.resolution_u = text, size, "CENTER", 2
    ob = bpy.data.objects.new("text", curve)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    faces = [tuple(p.vertices) for p in mesh.polygons]
    verts = [place(v.co.x, v.co.y) for v in mesh.vertices]
    bpy.data.objects.remove(ob)
    thing(verts, faces, stuff, uv=[(0, 0)] * len(verts))


# --- the wave ------------------------------------------------------------------------------

# Heights along the mall, from the left: up over two humps, then down almost to the ground.
WAVE = [(-92, 11.4), (-89, 12.6), (-80, 16.3), (-70, 20.2), (-59, 23.4), (-48, 24.6), (-36, 23.5), (-22, 20.4), (-9, 17.6),
        (2, 16.8), (13, 17.6), (26, 20.4), (38, 23.5), (49, 24.6), (60, 23.2), (70, 19.8), (80, 14.9), (89, 9.4), (95.5, 4.6)]


def wave(x):
    """Height of the top of the roof, smoothly through the points above."""
    xs = [p[0] for p in WAVE]
    i = min(max(bisect_right(xs, x) - 1, 0), len(WAVE) - 2)
    slope = lambda k: (WAVE[min(k + 1, len(WAVE) - 1)][1] - WAVE[max(k - 1, 0)][1]) / (xs[min(k + 1, len(xs) - 1)] - xs[max(k - 1, 0)])
    (x0, a), (x1, b) = WAVE[i], WAVE[i + 1]
    h = x1 - x0
    t = (x - x0) / h
    return ((2 * t**3 - 3 * t**2 + 1) * a + (t**3 - 2 * t**2 + t) * h * slope(i)
            + (3 * t**2 - 2 * t**3) * b + (t**3 - t**2) * h * slope(i + 1))


def spread(a, b, step):
    n = max(1, round((b - a) / step))
    return [a + (b - a) * k / n for k in range(n + 1)]


def over(x0, x1, y0, y1, lift, stuff):
    """A patch that lies on the roof."""
    xs = spread(x0, x1, 2)
    ribbon([Vector((x, y0, wave(x) + lift)) for x in xs], [Vector((x, y1, wave(x) + lift)) for x in xs], stuff)
    for y in (y0, y1):
        ribbon([Vector((x, y, wave(x) - .1)) for x in xs], [Vector((x, y, wave(x) + lift)) for x in xs], "trim")
    for x in (x0, x1):
        ribbon([Vector((x, y0, wave(x) - .3)), Vector((x, y1, wave(x) - .3))], [Vector((x, y0, wave(x) + lift)), Vector((x, y1, wave(x) + lift))], "trim")


def roof():
    xs = spread(WAVE[0][0], WAVE[-1][0], 2.2)
    line = lambda y, dz: [Vector((x, y, wave(x) + dz)) for x in xs]
    out, thick = D + OVER, .95
    ribbon(line(-out + .35, 0), line(out - .35, 0), "roof")
    for s in (-1, 1):  # a fat rounded edge
        ribbon(line(s * (out - .35), 0), line(s * out, -.3), "trim")
        ribbon(line(s * out, -.3), line(s * out, -.7), "trim")
        ribbon(line(s * out, -.7), line(s * (out - .3), -thick), "trim")
        ribbon(line(s * (out - .3), -thick), line(s * (D - .2), -thick), "panel")
    for x in (xs[0], xs[-1]):
        z = wave(x)
        ribbon([Vector((x, -out, z - thick)), Vector((x, out, z - thick))], [Vector((x, -out, z)), Vector((x, out, z))], "trim")
    end = [x for x in xs if x > W - 3]
    ribbon([Vector((x, -out, wave(x) - thick)) for x in end], [Vector((x, out, wave(x) - thick)) for x in end], "panel")
    # Skylights between the towers, with bars across.
    for middle in (-11.6, 43.8):
        a, b, y0, y1 = middle - 9.5, middle + 9.5, -27, 5
        over(a, b, y0, y1, .5, "hall")
        for x in spread(a, b, 3.2):
            pipe([(x, y0, wave(x) + .55), (x, y1, wave(x) + .55)], .09, "trim", 4)
        for y in spread(y0, y1, 5.4):
            pipe([(x, y, wave(x) + .55) for x in spread(a, b, 2.4)], .09, "trim", 4)
    for y in (-28, -17, -6, 5):  # louvres on the long slope
        over(86, 91.5, y, y + 6.5, .22, "louvre")
        for x in spread(86.3, 91.2, .8):
            box(x, y + 3.25, wave(x) + .1, .1, 6.4, .25, "steel")
    # What holds people up: the whole mall as one piece, and the overhang.
    whole = lambda half, x0, x1, under: thing(
        [Vector((x, s * half, z)) for s in (-1, 1) for line in ([(x, wave(x)) for x in spread(x0, x1, 4)],) for x, z in [*line, *[(x, under(x)) for x, _ in reversed(line)]]],
        prism(2 * len(spread(x0, x1, 4))), "roof", True, show=False)
    whole(D, -W, W, lambda x: DEEP)
    whole(out, xs[0], xs[-1], lambda x: wave(x) - thick)


def prism(n):
    """Faces between two matching outlines of n points, going up one side and back down the other."""
    m = n // 2
    quads = [(i, i + 1, n - 2 - i, n - 1 - i) for i in range(m - 1)]
    return [*[q[::-1] for q in quads], *[tuple(n + i for i in q) for q in quads], *[(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]]


# --- the mall --------------------------------------------------------------------------------

FRONT_BAYS, BACK_BAYS, BAY = (-18, 38), (-25, 32), 5.2
BAND = (9.3, 11.4)  # the strip window
SHOP = 4.6  # top of the shopfronts
NAMES = [("Chai Khana", "red"), ("Kitab Ghar", "green"), ("Libas", "plum"), ("Mithai", "red"), ("Khel Kood", "blue"), ("Gulab", "plum"),
         ("Zaiqa", "green"), ("Roshni", "blue"), ("Joota", "dark"), ("Ghari Saaz", "dark"), ("Khilona", "red"), ("Atta & Co", "green"),
         ("Chashma", "blue"), ("Rang", "plum"), ("Naan Stop", "red"), ("Dawakhana", "green"), ("Zewar", "dark"), ("Sofa Set", "blue")]


def wall(s, bays, foot):
    """The stone front or back, whose top follows the roof."""
    y, inner = s * D, s * (D - .45)
    at = lambda x, y, z: Vector((x, y, z))
    edges = [-W]
    for b in bays:
        edges += [b - BAY, b + BAY]
    edges.append(W)
    for a, b in zip(edges[::2], edges[1::2]):
        xs = spread(a, b, 2)
        top = [wave(x) - .9 for x in xs]
        ribbon([at(x, y, foot) for x in xs], [at(x, y, min(BAND[0], t)) for x, t in zip(xs, top)], "stone", False, foot)
        ribbon([at(x, y, min(BAND[1], t)) for x, t in zip(xs, top)], [at(x, y, t) for x, t in zip(xs, top)], "stone", False, BAND[1])
        ribbon([at(x, inner, min(BAND[0], t)) for x, t in zip(xs, top)], [at(x, inner, min(BAND[1], t)) for x, t in zip(xs, top)], "hall", False)
        for z in BAND:
            ribbon([at(x, inner, min(z, t)) for x, t in zip(xs, top)], [at(x, y + s * .12, min(z, t)) for x, t in zip(xs, top)], "trim", False)
        for x in spread(a, b, 4)[1:-1]:
            if wave(x) - .9 > BAND[1]:
                box(x, y - s * .25, BAND[0], .14, .4, BAND[1] - BAND[0], "trim")
        # A few long stones stand proud, to catch the light.
        rng = random.Random(int(a * 7 + s))
        for _ in range(int((b - a) * 1.1)):
            x, z, long = rng.uniform(a + 2.5, b - 2.5), foot + .6 * rng.randrange(int(26 / .6)), rng.uniform(1.5, 4)
            if (z + .6 < BAND[0] or z > BAND[1]) and z + .8 < min(wave(x - long / 2), wave(x + long / 2)) - .9 and foot <= z:
                box(x, y + s * .06, z + .03, long, .14, .54, "stone")


def bay(x, s, tall_sign, foot):
    """A tall glass entrance that leans out as it rises."""
    top = min(wave(x - BAY), wave(x + BAY)) - 1.15
    lean = lambda z: D + 1.3 + 1.5 * max(z, 0) / 18
    corner = lambda a, z: Vector((x + a * BAY, s * lean(z), z))
    ribbon([corner(-1, foot), corner(1, foot)], [corner(-1, top), corner(1, top)], "hall", False)
    for a in (-1, 1):
        ribbon([Vector((x + a * BAY, s * (D - .5), foot)), corner(a, foot)], [Vector((x + a * BAY, s * (D - .5), top)), corner(a, top)], "hall", False)
    thing([corner(-1, top), corner(1, top), Vector((x + BAY, s * (D - .5), top)), Vector((x - BAY, s * (D - .5), top))], [(0, 1, 2, 3)], "trim")
    for a in np.linspace(-1, 1, 5):
        pipe([corner(a, foot) + Vector((0, s * .06, 0)), corner(a, top) + Vector((0, s * .06, 0))], .13 if abs(a) == 1 else .07, "trim", 4)
    for z in spread(5, top, 2.6):
        pipe([corner(-1, z) + Vector((0, s * .06, 0)), corner(1, z) + Vector((0, s * .06, 0))], .07, "trim", 4)
    if tall_sign is not None:
        a, b, z0, z1 = -.86, .86, top - 9.6, top - .7
        p = [corner(i, z) + Vector((0, s * .28, 0)) for i, z in ((a, z0), (b, z0), (b, z1), (a, z1))]
        u0, u1 = (tall_sign + .01) / 4, (tall_sign + .99) / 4
        if s > 0:  # the right of the picture is on the left, seen from the front
            u0, u1 = u1, u0
        thing(p, [(0, 1, 2, 3)], "posters", uv=[(u0, .01), (u1, .01), (u1, .99), (u0, .99)])
    solid.append(box(x, s * (D + .6), foot, 2 * BAY, 2.2, top - foot, "trim", show=False))


def facing(s, y):
    """For lettering on the front (s = 1) or the back."""
    return lambda x0, z0: lambda a, b: Vector((x0 - s * a, y, z0 + b))


def mall():
    wall(1, FRONT_BAYS, SHOP)
    wall(-1, BACK_BAYS, -3)
    ribbon([Vector((-W, D, DEEP)), Vector((W, D, DEEP))], [Vector((-W, D, 0)), Vector((W, D, 0))], "stone", False)
    for k, x in enumerate(FRONT_BAYS):
        bay(x, 1, 0 if k == 1 else None, 0)
        # Doors under a canopy, with the name over them.
        y = D + 1.36
        box(x, y, 0, 7.2, .14, 3.1, "dark")
        for a in (-2.7, -.9, .9, 2.7):
            box(x + a, y + .1, .08, 1.62, .1, 2.9, "hall")
            box(x + a + (.6 if a in (-2.7, .9) else -.6), y + .2, .85, .05, .08, 1.1, "white")
        box(x, D + 3.6, 4.1, 13, 5.2, .45, "trim", walk=True)
        box(x, D + 6.22, 4.0, 13.1, .1, .65, "dark")
        for a in (-5.4, 5.4):
            box(x + a, D + 5.4, 0, .5, .5, 4.1, "panel", walk=True)
        for a in (-4, 0, 4):
            box(x + a, D + 3.8, 4.04, .5, .5, .07, "lamp")
        lettering("THE CENTAURUS", 1.25, facing(1, D + 5.9)(x, 4.75), "gold")
    for k, x in enumerate(BACK_BAYS):
        bay(x, -1, 2 if k == 1 else None, -3)
    # Shops along the front.
    edges = [-W + 1.5, *[x + a * (BAY + .3) for x in FRONT_BAYS for a in (-1, 1)], W - 1.5]
    n = 0
    for a, b in zip(edges[::2], edges[1::2]):
        stops = spread(a, b, 7.2)
        for x0, x1 in zip(stops, stops[1:]):
            name, colour = NAMES[n % len(NAMES)]
            k, middle, wide = (n * 5) % 8, (x0 + x1) / 2, x1 - x0
            y = D - .55
            thing([Vector((x0, y, 0)), Vector((x1, y, 0)), Vector((x1, y, 3.5)), Vector((x0, y, 3.5))], [(0, 1, 2, 3)], "shops",
                  uv=[((k + .996) / 8, .004), ((k + .004) / 8, .004), ((k + .004) / 8, .996), ((k + .996) / 8, .996)])
            box(middle, D - .25, 3.5, wide - .5, .7, 1.0, colour)
            lettering(name, .72, facing(1, D + .13)(middle, 3.76), "white")
            n += 1
        for x in stops:
            box(x, D - .1, 0, .55, .95, SHOP, "panel")
        box((a + b) / 2, D + .75, SHOP, b - a + .5, 2.3, .22, "trim", walk=True)
        for x in stops[:-1]:
            box(x + 3.5, D + .9, SHOP - .05, 1.2, .16, .05, "lamp")
    for a, b in ((-W, -W + 1.5), (W - 1.5, W)):
        box((a + b) / 2, D - .3, 0, 1.5, .6, SHOP, "stone")
    # The right end is glass behind raking props, the left a plain wall with a lower block against it.
    ys = spread(-D, D, 6)
    z = wave(W) - .8
    ribbon([Vector((W, y, -2)) for y in ys], [Vector((W, y, z)) for y in ys], "hall", False)
    for y in ys:
        box(W, y, -2, .5, .4, z + 2, "trim")
    for k in range(9):
        y = -36 + k * 9
        for side in (-2.7, 2.7):
            pipe([(91.3, y, -2), (94, y + side, wave(94) - .8)], .26, "white", 8)
        box(91.3, y, -2, 1.2, 1.2, 2.7, "panel", walk=True)
    ribbon([Vector((-W, y, DEEP)) for y in ys], [Vector((-W, y, wave(-W) - .8)) for y in ys], "stone", False, DEEP)
    ring = [(-W + .1, -30), (-W - 7.5, -30), (-W - 7.5, 32), (-W + .1, 32)]
    slab(ring, 8.2, DEEP, "deck", True, "stone")
    slab([(-W + .1, -30.2), (-W - 7.7, -30.2), (-W - 7.7, 32.2), (-W + .1, 32.2)], 8.9, 8.2, "trim")
    for y in spread(-26, 28, 6):
        box(-W - 7.52, y, 3.4, .16, 4.2, 2, "hall")
    # Air handling on that block.
    for k in range(6):
        y = -24 + k * 10
        box(-W - 3.8, y, 8.9, 3, 5.5, 1.6, "steel")
        for a in (-1.4, 1.4):
            drum(-W - 3.8, y + a, 1.0, 10.5, 10.75, "louvre")


def drum(x, y, r, z0, z1, stuff, count=14):
    slab([(x + r * math.cos(k / count * math.tau), y + r * math.sin(k / count * math.tau)) for k in range(count)], z1, z0, stuff)


# --- the towers ------------------------------------------------------------------------------------

CORNER = (10.2, 24.6)


def sides(out=0.0, fine=True):
    """The four faces of a tower, each a line of points that bows outwards: right, front, left, back."""
    (a, b), made = CORNER, []
    for turn, half, off, bow, count in ((0, b, a, 1.2, 12), (1, a, b, 2.4, 10), (2, b, a, 1.2, 12), (3, a, b, 2.0, 10)):
        line = []
        for k in range((count if fine else 4) + 1):
            t = 2 * k / (count if fine else 4) - 1
            slope = 2 * bow * t / half
            n = Vector((1, slope, 0)).normalized()
            p = Vector((off + bow * (1 - t * t), t * half, 0)) + n * out
            for _ in range(turn):
                p = Vector((-p.y, p.x, 0))
            line.append(p)
        made.append(line)
    return made


def oval(grow, count=56):
    a, b, e = 11.0 + grow, 26.2 + grow, 2 / 2.7
    power = lambda v: math.copysign(abs(v) ** e, v)
    return [Vector((a * power(math.cos(t)), b * power(math.sin(t)), 0)) for t in (k / count * math.tau for k in range(count))]


def tower(cx, cy, service, sign):
    middle = Vector((cx, cy, 0))
    up = lambda line, z: [p + middle + Vector((0, 0, z)) for p in line]
    height = (TOP - BASE) / FLOORS
    glass, face, fin, deep = sides(-.18), sides(.12), sides(.62), sides(-1.3)
    for i in range(4):
        end = i % 2 == 1
        band = 1.72 if end else 1.05  # broad pale stripes at the ends, thinner ones down the sides
        ribbon(up(glass[i], BASE), up(glass[i], TOP), "glass")
        for k in range(FLOORS + 1):
            z = BASE + k * height
            z1 = z + band if k < FLOORS else TOP + 1.3
            ribbon(up(face[i], z), up(face[i], z1), "panel", rise=z)
            ribbon(up(glass[i], z), up(face[i], z), "trim")
            ribbon(up(face[i], z1), up(glass[i], z1), "trim")
            if not end and k:  # a ledge to shade the glass
                ribbon(up(face[i], z), up(fin[i], z), "trim")
                ribbon(up(fin[i], z), up(fin[i], z - .09), "trim")
        # The open storey over the roof of the mall.
        ribbon(up(deep[i], 9), up(deep[i], BASE), "hall")
        ribbon(up(deep[i], BASE), up(face[i], BASE), "panel")
        ribbon(up(face[i], BASE - 1.1), up(face[i], BASE), "panel")
        ribbon(up(sides(-.5)[i], BASE - 1.1), up(face[i], BASE - 1.1), "panel")
        line = face[i]
        if i == 3:  # blank, but for a strip of window
            ribbon(up(line, 9), up(line, BASE - 4.6), "panel", rise=9)
            for t in (3, 7):
                p = line[t] + middle
                box(p.x, p.y, BASE - 4.6, .6, .5, 3.5, "panel")
        else:
            for t in range(1, len(line) - 1):
                if i == 1 or t % 2:
                    p = line[t] + middle
                    turn = math.atan2((line[t + 1] - line[t - 1]).y, (line[t + 1] - line[t - 1]).x)
                    box(p.x, p.y, 9, 1.0, 1.1, BASE - 9 - 1.1, "panel", turn)
    for a in (-1, 1):  # corners
        for b in (-1, 1):
            box(cx + a * (CORNER[0] + .02), cy + b * (CORNER[1] + .02), 9, 1.15, 1.15, TOP + 1.5 - 9, "panel")
        # A dark slot down each long side, edged in metal.
        x = cx + a * (CORNER[0] + 1.17)
        box(x, cy + 3.4, BASE, .5, 1.5, TOP + .9 - BASE, "dark")
        for y in (2.55, 4.25):
            box(x + a * .1, cy + y, BASE - 1.1, .75, .22, TOP + 2.4 - BASE, "trim")
    if service:  # a broad pier up both ends, to an opening in the drum
        for s, bow in ((1, 2.4), (-1, 2.0)):
            box(cx - 1.6, cy + s * (CORNER[1] + bow - .1), 9, 2.3, .9, TOP + 1.5 - 9, "panel")
    plan = [p for line in sides(.1) for p in line[:-1]]
    slab([(p.x + cx, p.y + cy) for p in plan], TOP + .45, TOP - .1, "deck")
    corner_rail = [p for line in sides(-.35, False) for p in line[:-1]]
    corner_rail = [(p.x + cx, p.y + cy) for p in [*corner_rail, corner_rail[0]]]
    pipe([(x, y, TOP + 2.3) for x, y in corner_rail], .035, "iron", 4)
    for x, y in corner_rail[:-1]:
        box(x, y, TOP + 1.2, .05, .05, 1.1, "iron")
    # The drum on top.
    loop = lambda grow, z: [*up(oval(grow), z), up(oval(grow), z)[0]]
    ribbon(loop(-.5, TOP + .4), loop(-.5, TOP + 1.9), "dark")
    gaps = set()
    if service:
        ring = oval(0)
        for s in (1, -1):
            gaps |= {k for k in range(len(ring)) if s * ring[k].y > 20 and abs((ring[k].x + ring[(k + 1) % len(ring)].x) / 2 + 1.9) < 1.7}
    outer = (loop(0, TOP + 1.9), loop(0, CROWN))
    openings(outer, gaps, TOP + 2.6, CROWN - 1.9)
    ribbon(loop(-.5, TOP + 1.9), loop(0, TOP + 1.9), "trim")
    ribbon(loop(0, CROWN), loop(-.55, CROWN), "trim")
    ribbon(loop(-.55, TOP + 5), loop(-.55, CROWN), "panel")
    deck = TOP + 6
    slab([(p.x + cx, p.y + cy) for p in oval(-.5)], deck, TOP + 5, "deck")
    pipe(loop(-.3, CROWN + .8)[:-1], .05, "steel", 4, True)
    for p in loop(-.3, CROWN)[:-1:2]:
        box(p.x, p.y, CROWN, .06, .06, .8, "steel")
    rng = random.Random(int(cx))
    box(cx, cy + 2, deck, 8, 11, 3.6, "panel")
    box(cx, cy + 2, deck + 3.6, 8.4, 11.4, .2, "deck")
    box(cx - 1.5, cy + 4, deck + 3.8, 3, 4, 1.6, "steel")
    for k in range(5):
        y = cy - 19 + k * 3.4
        for a in (-1, 1):
            box(cx + a * 3.6, y, deck + .3, 4.6, 2.5, rng.uniform(1.6, 2.4), "steel")
            drum(cx + a * 3.6, y, .95, deck + 2.4, deck + 2.95, "louvre", 10)
    for a in (-5.5, 5.5):
        drum(cx + a * .7, cy + 15, 2.1, deck, deck + 2.8, "white")
    pipe([(cx + 2, cy + 6, deck), (cx + 2, cy + 6, CROWN + 6)], .07, "steel", 5)
    if sign:
        # A dark band round the drum on the outer side, with the name in gold.
        ring = oval(.16, 280)
        part = sorted((p for p in ring if p.x * sign > 0 and -19 < p.y < 21), key=lambda p: p.y)
        ribbon(up(part, TOP + 3), up(part, CROWN - 1.1), "dark")
        bulge = lambda y: next(p.lerp(q, (y - p.y) / (q.y - p.y)).x for p, q in zip(part, part[1:]) if p.y <= y <= q.y + 1e-6)
        lettering("CENTAURUS", 5.6, lambda a, b: middle + Vector((bulge(1 + sign * a) + sign * .1, 1 + sign * a, TOP + 4.45 + b)), "gold")
    # Plain versions to bump into and land on.
    for ring, z0, z1 in (([p for line in sides(.1, False) for p in line[:-1]], DEEP, TOP + .45), (oval(0, 20), TOP, deck)):
        slab([(p.x + cx, p.y + cy) for p in ring], z1, z0, "deck", True, show=False)
    ring = [p + middle for p in oval(-.25, 20)]
    for a, b in zip(ring, [*ring[1:], ring[0]]):
        m = (a + b) / 2
        solid.append(box(m.x, m.y, deck - .5, (b - a).length + .1, .5, CROWN - deck + .5, "deck", math.atan2(b.y - a.y, b.x - a.x), show=False))


def openings(outer, gaps, low, high):
    """The skin of the drum, with frames where it is open to the plant behind."""
    (a, b), n = outer, len(outer[0]) - 1
    k = 0
    # Start just after an opening, so none is split by the ends of the list.
    first = next((i + 1 for i in range(n) if i in gaps and (i + 1) % n not in gaps), 0)
    order = [(first + i) % n for i in range(n)]
    while k < n:
        inside, start = order[k] in gaps, k
        while k < n and (order[k] in gaps) == inside:
            k += 1
        points = [order[i] for i in range(start, k)]
        points.append((points[-1] + 1) % n)
        level = lambda z: [Vector((a[i].x, a[i].y, z)) for i in points]
        z0, z1 = a[0].z, b[0].z
        if not inside:
            ribbon(level(z0), level(z1), "panel")
            continue
        ribbon(level(z0), level(low), "panel")
        ribbon(level(high), level(z1), "panel")
        middle = sum((Vector((p.x, p.y, 0)) for p in a[:-1]), Vector()) / n
        back = lambda z: [p.lerp(Vector((middle.x, middle.y, z)), .06) for p in level(z)]
        ribbon(back(low), back(high), "dark")
        ribbon(level(low), back(low), "trim")
        ribbon(level(high), back(high), "trim")
        for i in (0, -1):
            ribbon([level(low)[i], back(low)[i]], [level(high)[i], back(high)[i]], "trim")
        for t in (.3, .6):
            z = low + (high - low) * t
            pipe([level(z)[0].lerp(back(z)[0], .4), level(z)[-1].lerp(back(z)[-1], .4)], .1, "steel", 4)


# --- the forecourt ------------------------------------------------------------------------------------

EDGE, STEPS, RISE, RUN = 44.6, 19, .15, .36
LEFT, RIGHT, STAIR_END = -W - 7.5, 93, -62


def bushes(x0, x1, y, z, rng):
    n = int((x1 - x0) / .3)
    for k in range(n):
        r = .36 * rng.uniform(.8, 1.25)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
        verts = [v.co * rng.uniform(.8, 1.2) + Vector((x0 + (x1 - x0) * (k + .5) / n, y + (.24 if k % 2 else -.24), z + r * .6)) for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        thing(verts, faces, rng.choice(("hedge", "leaf")))


def forecourt():
    rng = random.Random(4)
    slab([(LEFT, D - 1), (RIGHT, D - 1), (RIGHT, EDGE), (LEFT, EDGE)], 0, DEEP, "paving", True, "stone")
    slab([(LEFT, 32), (-W, 32), (-W, D - 1), (LEFT, D - 1)], 0, DEEP, "paving", True, "stone")
    # Steps down to the street. The ground meets them higher on the right than on the left.
    for k in range(STEPS):
        y, z = EDGE + k * RUN, -k * RISE
        wide = [Vector((STAIR_END, y, 0)), Vector((RIGHT, y, 0))]
        lift = lambda line, dz, dy=0: [p + Vector((0, dy, dz)) for p in line]
        ribbon(lift(wide, z - RISE), lift(wide, z), "deck", False)
        ribbon(lift(wide, z - RISE), lift(wide, z - RISE, RUN), "paving", False)
    end = EDGE + STEPS * RUN
    thing([(STAIR_END, EDGE, 0), (RIGHT, EDGE, 0), (RIGHT, end, -STEPS * RISE), (STAIR_END, end, -STEPS * RISE)], [(0, 1, 2, 3)], "paving", True, show=False)
    for x in (STAIR_END - .2, RIGHT + .2):
        n = 8
        side = [Vector((x + a, EDGE + (end - EDGE) * k / n, 0)) for a in (-.25, .25) for k in range(n + 1)]
        level = lambda k: -STEPS * RISE * k / n + .5
        verts = [*[p + Vector((0, 0, level(i % (n + 1)))) for i, p in enumerate(side)], *[p + Vector((0, 0, DEEP)) for p in side]]
        m = n + 1
        faces = [f for k in range(n) for f in ((k, k + 1, m + k + 1, m + k), (k, k + 1, 2 * m + k + 1, 2 * m + k), (m + k, m + k + 1, 3 * m + k + 1, 3 * m + k), (2 * m + k, 2 * m + k + 1, 3 * m + k + 1, 3 * m + k))]
        faces += [(0, m, 3 * m, 2 * m), (n, m + n, 3 * m + n, 2 * m + n)]
        thing(verts, faces, "stone", True)
    railing([(STAIR_END - .4, EDGE - .2), (LEFT + .2, EDGE - .2), (LEFT + .2, 32.4)], 0)
    for x in (-45, 0, 60):  # handrails
        a, b = Vector((x, EDGE, 0)), Vector((x, end, -STEPS * RISE))
        pipe([a, a + Vector((0, 0, .95)), b + Vector((0, 0, .95)), b], .035, "steel", 5)
    for x in (-81, -68, -53, -32, -4, 8, 20, 56, 70, 83):
        box(x, 43, 0, 7, 1.5, .6, "stone", walk=True)
        box(x, 43, .6, 6.7, 1.2, .03, "soil")
        bushes(x - 3.1, x + 3.1, 43, .6, rng)
    for x in (-74.5, -60.5, -40, 14, 26.5, 49, 63, 76.5):  # lamps
        pipe([(x, 43.2, 0), (x, 43.2, 5.2)], .07, "iron", 6)
        box(x, 43.2, 5.2, 1.3, .3, .12, "iron")
        box(x, 43.2, 5.13, 1.1, .22, .07, "lamp")
    for x in (-27.6, -8.2, 28.6, 47.4):  # benches by the doors
        box(x, 41.4, .42, 2.4, .5, .08, "steel", walk=True)
        for a in (-.9, .9):
            box(x + a, 41.4, 0, .1, .45, .42, "iron")


# --- output ----------------------------------------------------------------------------------------------

def join(name, things):
    bm = bmesh.new()
    slots = []
    for ob in things:
        stuff = ob.data.materials[0].name
        if stuff not in slots:
            slots.append(stuff)
        first = len(bm.faces)
        bm.from_mesh(ob.data)
        bm.faces.ensure_lookup_table()
        for face in bm.faces[first:]:
            face.material_index = slots.index(stuff)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for stuff in slots:
        mesh.materials.append(bpy.data.materials[stuff])
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    print(f"{name:10} {sum(len(p.vertices) - 2 for p in mesh.polygons):6} triangles, {len(slots)} materials")
    return ob


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    made = pictures()
    for name, (colour, picture, _) in SURFACES.items():
        material = bpy.data.materials.new(name)
        material.use_nodes = True
        shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Roughness"].default_value = .15 if name in ("glass", "hall") else .8
        c = hexed(colour)
        shader.inputs["Base Color"].default_value = (*np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4), 1)
        if picture:
            node = material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = made[picture]
            material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
    roof()
    mall()
    for k, (x, y) in enumerate(TOWERS):
        tower(x, y, k < 2, (1, 0, -1)[k])
    forecourt()
    look, walk = join("centaurus", drawn), join("solid", solid)
    for ob in set(drawn) | set(solid):
        bpy.data.objects.remove(ob)
    (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/centaurus.glb"), export_format="GLB", export_yup=True,
                              export_animations=False, export_image_format="JPEG", export_image_quality=82)
    walk.hide_render = True
    walk.hide_set(True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/centaurus.blend"), compress=True)

    if "--preview" in sys.argv:
        out = sys.argv[sys.argv.index("--preview") + 1]
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = 3.5, (.8, -.5, .3)
        world = bpy.data.worlds.new("w")
        world.use_nodes = True
        next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (.5, .62, .75, 1)
        scene.world = world
        camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        for ob in (sun, camera):
            scene.collection.objects.link(ob)
        scene.camera = camera
        scene.view_settings.view_transform = "Standard"
        scene.render.resolution_x, scene.render.resolution_y = 1100, 720
        for name, at, to, lens in (("front", (-20, 330, 130), (0, 0, 48), 38), ("back", (150, -330, 30), (0, 0, 52), 38),
                                   ("doors", (20, 62, 3), (40, 38, 8), 24), ("top", (175, 105, 40), (60, 0, 38), 30)):
            camera.location = at
            camera.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
            camera.data.lens, camera.data.clip_end = lens, 1500
            scene.render.filepath = f"{out}/cen-{name}.png"
            bpy.ops.render.render(write_still=True)


main()
