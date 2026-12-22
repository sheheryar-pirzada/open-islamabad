"""Model Metrobus stations in Blender, each with its own roof over shared parts.

    npm run metro

Writes art/blender/metro-NAME.blend, to look at or adjust, and public/models/metro-NAME.glb for the game.
Platforms follow OpenStreetMap. The rest is by eye, with heights judged from the bus in this photo of PIMS:
https://commons.wikimedia.org/wiki/File:Islamabad_Metro_Bus.JPG (the near half is out of the picture, so
it is taken to mirror the far half) and from the inside of another station:
https://commons.wikimedia.org/wiki/File:Islamabad_Metro_Station_interior.jpg
7th Avenue and Stock Exchange follow photos (the ISE tower stands behind Stock
Exchange), and https://commons.wikimedia.org/wiki/File:Islamabad-Rawalpindi_Metrobus_Blue_Area_Station.jpg
The posters are made up. "stop" is a short plain one, made up in the same style, for every other stop of the line. The
game tilts it to its street and hangs up its name.

    npm run metro -- stop

makes just the ones named.

x is right and y is forward for someone looking out of the front, in metres from the middle of the mapped
platform. The bus lanes are z = 0. The object "solid" is what people walk on and bump into, never drawn.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
FLOOR, HALF = .45, 3.5  # the platform: height, and half its width
WALL, EAVE = 3.4, 4.6  # from the middle to the glass, and to the edge of the roof
HEAD = 2.95  # top of the doors, above the street
SURFACES = {  # colour, picture, metres to one repeat
    "roof": ("#ffffff", "roof", 6), "granite": ("#ffffff", "granite", 4.8), "louvre": ("#ffffff", "louvre", 1.2),
    "band": ("#ffffff", "band", 1.2),
    "clear": ("#ffffff", "clear", 1.55), "red": ("#7a2f2e", None, 0), "white": ("#e8e6df", None, 0),
    "steel": ("#9aa0a2", None, 0), "concrete": ("#a7a298", None, 0), "yellow": ("#d8a92a", None, 0),
    "dark": ("#1b2023", None, 0), "panel": ("#c3c6c4", None, 0), "post": ("#b3261f", None, 0),
    "stone": ("#ffffff", "stone", 3), "posters": ("#ffffff", "posters", 0), "asphalt": ("#4d5052", None, 0),
    "lamp": ("#fff4d6", None, 0), "soil": ("#5a4a38", None, 0), "leaf": ("#3f6330", None, 0),
}
drawn, solid = [], []


def pims(t):
    """Two humps with a dip between. `t` is metres from the middle of the roof."""
    t = abs(t)
    if t < 31:
        return 5.2 + 5.3 * (1 - math.cos(math.pi * t / 31)) / 2
    return 3.3 + 7.2 * max(1 - ((t - 31) / 30) ** 2, 0) ** .62


def seventh(t):
    """A shorter hump that ends high and open on the left, a dip, and a longer one that comes right down."""
    u = t + 11
    if u < -24:
        return 4.8 + 5.5 * math.cos(math.pi / 2 * min((-u - 24) / 26, 1))
    if u < 34:
        return 5.6 + 4.7 * (1 - math.cos(math.pi * u / (24 if u < 0 else 34))) / 2
    return 3.3 + 7 * max(1 - ((u - 34) / 38) ** 2, 0) ** .62


def exchange(t):
    """One long arch."""
    return 4 + 6.5 * (1 - min(abs(t) / 57.5, 1) ** 2.4)


def plain(t):
    """A low arch."""
    return 4.1 + 1.7 * (1 - min(abs(t) / 25.5, 1) ** 2.4)


FRAMES = [(k - 2.5) * 4.7 for k in range(6)]
STATIONS = {
    # ends      x of each end of the platform
    # cover     x of each end of the roof
    # fall      how much the street climbs for each metre of x
    # frames    middles of the white frames, from the middle of the roof
    # posts     how far out the red posts stand, behind and in front
    # open_left metres of roof beyond the glass at the left end
    # deck      outline of the raised bus lanes as (x, behind, in front), and how far its ends ramp down
    "pims": {"ends": (-64, 61), "cover": (-62.5, 59.5), "fall": -.0143, "roof": pims, "frames": FRAMES,
             "posts": (8.15, 8.15), "name": "PIMS STATION"},
    "7th-avenue": {"ends": (-62, 75), "cover": (-53, 69), "fall": -.0181, "roof": seventh, "frames": [f - 11 for f in FRAMES],
                   "open_left": 11, "deck": ([(-72, 8.1, 7.0), (-34, 8.1, 8.2), (50, 8.0, 8.2), (88, 7.5, 8.2)], 15),
                   "name": "7TH AVENUE STATION"},
    "stock-exchange": {"ends": (-58, 60.5), "cover": (-56, 58.5), "fall": .0096, "roof": exchange, "posts": (8.7, 7.0),
                       "striped": True, "posters": True, "name": "STOCK EXCHANGE STATION"},
    "stop": {"ends": (-28, 28), "cover": (-25.5, 25.5), "fall": 0, "roof": plain, "name": "METRO BUS"},
}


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


def pictures():
    rng = np.random.default_rng(5)
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    grain = lambda s: 1 + (rng.random((n, n, 1)) - .5) * s
    tone = lambda up, across: rng.random((up, across))[(y * up).astype(int), (x * across).astype(int)][..., None]
    seam = lambda up, across, w: ((np.minimum(y * up % 1, 1 - y * up % 1) < w * up) | (np.minimum(x * across % 1, 1 - x * across % 1) < w * across))[..., None]
    roof = hexed("#8c4b46") * (.88 + .2 * tone(5, 5)) * grain(.08) * np.where(seam(5, 5, .004), .66, 1)
    granite = hexed("#8d7d78") * (.92 + .13 * tone(8, 8)) * grain(.22) * np.where(seam(8, 8, .0025), .74, 1)
    blade = y * 8 % 1
    louvre = np.tile(hexed("#8b9091"), (n, n, 1)) * (.45 + .6 * blade[..., None]) * np.where(np.minimum(x, 1 - x) < .02, .6, 1)[..., None]
    clear = np.tile(hexed("#9fbdb8"), (n, n, 1)) * np.where(seam(1, 1, .008), .35, 1)
    band = np.tile(hexed("#c9cdcd"), (n, n, 1)) * np.where(np.minimum(x, 1 - x) < .025, .5, 1)[..., None]  # pale panels
    return {k: image(k, v) for k, v in {"roof": roof, "band": band, "granite": granite, "louvre": louvre, "clear": clear,
                                        "stone": rubble(rng), "posters": posters(rng)}.items()}


def rubble(rng):
    """Rough stones in pale mortar, repeating without a seam."""
    n, side = 512, 9
    y, x = np.mgrid[0:n, 0:n] / n * side
    near, second, which = np.full((n, n), 9.0), np.full((n, n), 9.0), np.zeros((n, n), int)
    spots = rng.random((side, side, 2)) * .8 + .1
    for j in range(-1, side + 1):
        for i in range(-1, side + 1):
            dy, dx = spots[j % side, i % side]
            d = np.hypot((x - i - dx) * .8, (y - j - dy) * 1.15)
            closer = d < near
            second = np.where(closer, near, np.minimum(second, d))
            which[closer] = (j % side) * side + i % side
            near = np.where(closer, d, near)
    tints = np.array([hexed(c) for c in ("#8f8776", "#7b766b", "#a09580", "#6f6b63", "#94846a")])[rng.integers(5, size=side * side)]
    stone = tints[which] * (1.1 - .35 * near[..., None]) * (1 + (rng.random((n, n, 1)) - .5) * .16)
    stone[second - near < .07] = hexed("#b5ae9f") * .92
    return stone


def posters(rng):
    """Three wide made-up posters side by side: a tulip field, a tree at dusk, and the hills."""
    h, w = 256, 512
    v, u = np.mgrid[0:h, 0:w].astype(float)
    v, u = v / h, u / h  # 0..1 up, 0..2 across
    tulips = hexed("#9fc7e0") * np.ones((h, w, 1))
    tulips[v < .72] = hexed("#4f7d3a")
    for k in range(900):
        y = .7 * (1 - k / 900)
        x, r = rng.uniform(0, 2), .012 + .05 * (.7 - y)
        c = hexed(rng.choice(["#d8323c", "#e8582f", "#f0b429", "#d64f8a"]))
        tulips[((u - x) / r) ** 2 + ((v - y) / (r * 1.4)) ** 2 < 1] = c * rng.uniform(.8, 1.1)
    dusk = hexed("#f2b36a") * (1 - v[..., None]) + hexed("#4a78a8") * v[..., None]
    dusk[v < .2] = hexed("#33502f")
    dusk[(abs(u - 1.25) < .02 + .03 * np.clip(.35 - v, 0, 1)) & (v > .15) & (v < .6)] = hexed("#2b211a")
    for _ in range(150):
        a, r = rng.uniform(0, 6.28), .3 * math.sqrt(rng.random())
        dusk[np.hypot(u - 1.25 - 1.35 * r * math.cos(a), v - .66 - .7 * r * math.sin(a)) < .055] = hexed("#3d6a35") * rng.uniform(.7, 1.25)
    hills = hexed("#dfe9ee") * (1 - v[..., None]) + hexed("#6fa5cf") * v[..., None]
    for k, (y, c) in enumerate(((.62, "#7f9fae"), (.48, "#5b8468"), (.3, "#3c6b3a"))):
        hills[v < y + sum(np.sin(u * f + k * 2.1) * .07 / g for f, g in ((3, 1), (7, 2), (17, 5)))] = hexed(c)
    return np.hstack([tulips, dusk, hills])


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


def prism(n):
    """Faces between two matching outlines of n points, going up one side and back down the other."""
    m = n // 2
    quads = [(i, i + 1, n - 2 - i, n - 1 - i) for i in range(m - 1)]
    return [*[q[::-1] for q in quads], *[tuple(n + i for i in q) for q in quads], *[(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]]


# --- a station ------------------------------------------------------------------------------

def beam(a, b, w, stuff="white"):
    """A square bar between two points."""
    a, b = Vector(a), Vector(b)
    way = (b - a).normalized()
    side = way.cross(Vector((0, 0, 1)) if abs(way.z) < .9 else Vector((1, 0, 0))).normalized() * w / 2
    up = side.cross(way).normalized() * w / 2
    p = [e + side * i + up * j for e in (a, b) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    thing(p, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)], stuff)


def station(ends, cover, roof, name, frames=(), posts=None, open_left=0, deck=None, striped=False, posters=False, **_):
    left, right = ends
    middle, reach = sum(cover) / 2, (cover[1] - cover[0]) / 2
    glass_left = middle - reach + open_left
    if deck:
        raised(*deck)
    height = lambda x: roof(min(max(x - middle, -reach), reach))
    # Closer together where the roof turns down at the ends.
    xs = [middle + reach * math.sin(k / 64 * math.pi / 2) for k in range(-64, 65)]
    line = lambda y, dz, low=-9: [Vector((x, y, max(height(x) + dz, low))) for x in xs]
    walls = [glass_left, *[x for x in xs if x > glass_left + .3]] if open_left else xs
    along = lambda y, dz, low=-9: [Vector((x, y, max(height(x) + dz, low))) for x in walls]

    # Platform, with ramps at the ends and a yellow line to stand behind.
    slab([(left, -HALF), (right, -HALF), (right, HALF), (left, HALF)], FLOOR, -1.2, "granite", True, "concrete")
    for s, x in ((-1, left), (1, right)):
        a, b = x + s * 5.5, 1.6
        thing([(x, -b, FLOOR), (x, b, FLOOR), (a, b, -.08), (a, -b, -.08)], [(0, 1, 2, 3)], "granite", True)
        for y in (-b, b):
            thing([(x, y, FLOOR), (a, y, -.08), (x, y, -.6)], [(0, 1, 2)], "concrete")
            pipe([(x + s * .1, y, FLOOR), (x + s * .1, y, FLOOR + .95), (a, y, .9), (a, y, -.1)], .03, "steel", 5)
    for s in (-1, 1):
        box((glass_left + middle + reach) / 2, s * (WALL - .62), FLOOR, middle + reach - glass_left - 3, .12, .008, "yellow")
        box((left + right) / 2, s * (HALF - .06), FLOOR - .16, right - left, .16, .165, "yellow")

    # The foot of the louvres, which run out where the roof comes down.
    hung = lambda y, dz: [Vector((x, y, height(x) - .4 - 1.1 * min(max((height(x) - 3.3) / 1.5, 0), 1) + dz)) for x in walls]

    # The roof: red sheets, a deep edge, and grey louvres or pale panels hung below it.
    ribbon(line(-EAVE, 0), line(EAVE, 0), "roof")
    ribbon(line(-EAVE, -.42), line(EAVE, -.42), "panel")
    for s in (-1, 1):
        ribbon(line(s * EAVE, -.42), line(s * EAVE, 0), "red")
        for x in spread(cover[0] + .5, cover[1] - .5, .9) if striped else []:  # dark gaps between red blocks
            beam((x, s * (EAVE + .01), height(x) - .43), (x, s * (EAVE + .01), height(x) + .02), .16, "dark")
        ribbon(hung(s * (WALL + .12), 0), along(s * (WALL + .12), -.4), "band" if striped else "louvre")
        ribbon(hung(s * (WALL + .15), -.12), hung(s * (WALL + .15), .02), "white")
        ribbon(along(s * WALL, -99, FLOOR), hung(s * WALL, 0), "clear")
    for x in (xs[0], xs[-1]):
        z = height(x)
        thing([(x, -EAVE, z - .42), (x, EAVE, z - .42), (x, EAVE, z), (x, -EAVE, z)], [(0, 1, 2, 3)], "red")
    count = 2 * (len(xs) // 2 + 1)
    few = xs[::2]
    thing([Vector((x, s * EAVE, z)) for s in (-1, 1) for x, z in [*[(x, height(x)) for x in few], *[(x, height(x) - .42) for x in reversed(few)]]],
          prism(count), "roof", True, show=False)

    # White steel, and a pair of sliding doors in every other bay.
    a, b = glass_left + .4, middle + reach - .4
    bays = round((b - a) / 4.7)
    columns = [a + (b - a) * k / bays for k in range(bays + 1)]
    beyond = [glass_left - open_left * k for k in (.45, .92)] if open_left else []
    for k, x in enumerate([*columns, *beyond]):
        top = height(x) - .42
        for s in (-1, 1):
            box(x, s * (WALL - .16), FLOOR, .22, .22, top - FLOOR, "white", walk=True)
        if top > HEAD + .5:
            beam((x, -WALL, top - .12), (x, WALL, top - .12), .2)
            low = max(top - 1.5, HEAD + .1)
            beam((x, -WALL, low), (x, WALL, low), .18)
            for s in (-1, 1):
                beam((x, s * (WALL - .2), low), (x, 0, top - .15), .1)
    for k, (a, b) in enumerate(zip(columns, columns[1:])):
        m, wide = (a + b) / 2, b - a
        tops = [height(x) - .5 for x in (a, b)]
        for s in (-1, 1):
            y = s * (WALL - .05)
            solid.append(box(m, y, FLOOR, wide, .2, max(tops) - FLOOR, "panel", show=False))
            for z in (HEAD, 5.1, 7.3):
                if z < min(tops) - .9:
                    beam((a, y, z), (b, y, z), .13)
            if posters and k % 3 != 1 and min(tops) > 7.2:
                n, z0, z1 = (k // 2 + (s > 0)) % 3, HEAD + .2, HEAD + 2.5
                u0, u1 = (n + .01) / 3, (n + .99) / 3
                if s > 0:
                    u0, u1 = u1, u0
                thing([(a + .16, y + s * .1, z0), (b - .16, y + s * .1, z0), (b - .16, y + s * .1, z1), (a + .16, y + s * .1, z1)],
                      [(0, 1, 2, 3)], "posters", uv=[(u0, .01), (u1, .01), (u1, .99), (u0, .99)])
            if k % 2 == 0 and min(tops) > 4.8:  # bracing over the doors
                beam((a, s * (WALL - .16), HEAD), (b, s * (WALL - .16), min(tops[1] - .3, HEAD + 3)), .11)
                beam((b, s * (WALL - .16), HEAD), (a, s * (WALL - .16), min(tops[0] - .3, HEAD + 3)), .11)
            if min(tops) < HEAD:
                continue
            if k % 2:
                for x in (m - 1.25, m, m + 1.25):
                    box(x, s * (WALL + .04), FLOOR, .07, .12, HEAD - FLOOR, "steel")
                box(m, s * (WALL + .04), HEAD - .22, 2.6, .2, .24, "steel")
                for x in (m - .12, m + .12):
                    box(x, s * (WALL - .06), FLOOR + .8, .04, .05, .7, "white")
            else:  # a rail to lean on
                for z in (.55, 1.0):
                    pipe([(a + .5, s * (WALL - .45), FLOOR + z), (b - .5, s * (WALL - .45), FLOOR + z)], .025, "steel", 5)
                for x in (a + .5, b - .5):
                    box(x, s * (WALL - .45), FLOOR, .05, .05, 1.0, "steel")
        z = max(max(tops) - 1.5, HEAD + .2)
        if k % 3 == 1 and min(tops) > HEAD + .6:
            box(m, 0, z - .1, .16, 2.4, .08, "lamp")

    # Ends of glass, with a way in under the name.
    for s, x in ((-1, glass_left + .15), (1, middle + reach - .15)):
        top = height(x) - .42
        for side in (-1, 1):
            y = side * (1.3 + WALL) / 2
            thing([(x, side * 1.3, FLOOR), (x, side * WALL, FLOOR), (x, side * WALL, top), (x, side * 1.3, top)], [(0, 1, 2, 3)], "clear",
                  uv=[(0, 0), (1.35, 0), (1.35, 1.6), (0, 1.6)])
            solid.append(box(x, y, FLOOR, .2, WALL - 1.3, top - FLOOR, "panel", show=False))
            box(x, side * 1.3, FLOOR, .16, .16, top - FLOOR, "white")
        box(x + s * .55, 0, top - .25, .14, 5.4, .72, "dark")
        lettering(name, min(.5, 7.4 / len(name)), lambda a, b: Vector((x + s * .64, s * a, top - .07 + b)), "yellow")

    # Inside: a covered stair to the underpass, seats, plants and signs hung from the steel.
    stair = middle + reach * .77
    box(stair, 0, FLOOR, 7, 1.9, 2.35, "panel", walk=True)
    box(stair, 0, FLOOR + 2.35, 7.3, 2.1, .1, "red")
    box(stair - 3.52, 0, FLOOR + .05, .06, 1.5, 2.0, "dark")
    lettering("UNDERPASS", .22, lambda a, b: Vector((stair - 3.56, -a, FLOOR + 2.1 + b)), "yellow")
    for k, x in enumerate(columns[3:-6:3]):
        for y in (-.32, .32):
            box(x, y, FLOOR + .42, 2.6, .5, .05, "steel", walk=True)
            box(x, y * .25, FLOOR + .5, 2.6, .05, .5, "steel")
        for a in (-1.1, 1.1):
            box(x + a, 0, FLOOR, .08, .8, .42, "steel")
        for a in (-1.9, 1.9):
            drum(x + a, 0, .24, FLOOR, FLOOR + .5, "white")
            drum(x + a, 0, .2, FLOOR + .5, FLOOR + .51, "soil")
            for j in range(9):
                t = j * 2.4
                tip = Vector((x + a + .34 * math.cos(t), .34 * math.sin(t), FLOOR + 1.0 + .06 * j))
                foot = Vector((x + a, 0, FLOOR + .5))
                bend = Vector((-math.sin(t), math.cos(t), 0)) * .09
                thing([foot, foot.lerp(tip, .6) + bend, tip, foot.lerp(tip, .6) - bend], [(0, 1, 2, 3)], "leaf")
        sign = x + 2.35
        if height(sign) > 4.4:
            top = height(sign) - .6
            box(sign, 0, 2.95, .1, 3.4, .5, "dark")
            for y in (-1.3, 1.3):
                beam((sign, y, 3.4), (sign, y, top), .04, "steel")
            for s in (-1, 1):
                lettering("SADDAR  |  SECRETARIAT", .21, lambda a, b: Vector((sign + s * .06, s * a, 3.12 + b)), "yellow")

    for k in range(3 if open_left else 0):  # cabinets outside, under the end of the roof
        box(glass_left - 3.2 - k * 2.5, -1.9, FLOOR, 2.3, 1.2, 2.1, "panel", walk=True)
        box(glass_left - 3.2 - k * 2.5, -1.9, FLOOR + 2.1, 2.4, 1.3, .08, "steel")
        box(glass_left - 3.2 - k * 2.5, -1.28, FLOOR + .1, .04, .03, 1.9, "dark")

    # The row of white frames that stands over the dip, tied corner to corner.
    top, y = 9.8, EAVE - .5
    for x in frames:
        x += middle
        for s in (-1, 1):
            z = height(x) - .1
            box(x, s * y, z, .36, .36, top - z, "white")
        beam((x, -y - .18, top - .16), (x, y + .18, top - .16), .32)
    for k, (a, b) in enumerate(zip(frames, frames[1:])):
        s = 1 if k % 2 else -1
        beam((middle + a, s * y, top - .16), (middle + b, -s * y, top - .16), .24)

    # Red posts between the bus lanes and the avenue.
    for y in (-posts[0], posts[1]) if posts else ():
        for k in range(round((right - left + 24) / 2.2) + 1):
            x = left - 12 + k * 2.2
            box(x, y, -.3, .13, .13, 1.15, "post")
            box(x, y, .72, .135, .135, .09, "yellow")


def raised(outline, run):
    """Bus lanes on a bank with rough stone walls, coming down to the street at each end.
    They go no deeper than the bridge that 7th Avenue passes under."""
    behind, front = [(x, -b) for x, b, _ in outline], [(x, f) for x, _, f in outline]
    slab([*behind, *front[::-1]], 0, -2.1, "asphalt", True, "stone")
    for s, k in ((-1, 0), (1, -1)):
        x, b, f = outline[k]
        p = [(x, -b, 0), (x, f, 0), (x + s * run, f, -.75), (x + s * run, -b, -.75)]
        thing(p, [(0, 1, 2, 3)], "asphalt", True)
        for y in (-b, f):
            thing([(x, y, 0), (x + s * run, y, -.75), (x + s * run, y, -2.1), (x, y, -2.1)], [(0, 1, 2, 3)], "stone")
    for side in (behind, front):
        for (x0, y0), (x1, y1) in zip(side, side[1:]):
            long, turn = math.hypot(x1 - x0, y1 - y0), math.atan2(y1 - y0, x1 - x0)
            x, y = (x0 + x1) / 2, (y0 + y1) / 2
            box(x, y, -.1, long, .4, .6, "stone", turn, walk=True)
            box(x, y, .5, long, .5, .1, "concrete", turn)


def spread(a, b, step):
    n = max(1, round((b - a) / step))
    return [a + (b - a) * k / n for k in range(n + 1)]


def drum(x, y, r, z0, z1, stuff, count=12):
    slab([(x + r * math.cos(k / count * math.tau), y + r * math.sin(k / count * math.tau)) for k in range(count)], z1, z0, stuff)


# --- output ----------------------------------------------------------------------------------------------

def join(name, things, fall):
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
    for v in bm.verts:  # the street slopes, and the platform with it; posts stay upright
        v.co.z += fall * v.co.x
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for stuff in slots:
        mesh.materials.append(bpy.data.materials[stuff])
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    print(f"{name:10} {sum(len(p.vertices) - 2 for p in mesh.polygons):6} triangles, {len(slots)} materials")
    return ob


def build(key):
    drawn.clear()
    solid.clear()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    made = pictures()
    for name, (colour, picture, _) in SURFACES.items():
        material = bpy.data.materials.new(name)
        material.use_nodes = True
        shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Roughness"].default_value = .8
        c = hexed(colour)
        shader.inputs["Base Color"].default_value = (*np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4), 1)
        if name == "clear":
            shader.inputs["Alpha"].default_value = .3
        if picture:
            node = material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = made[picture]
            material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
    plan = STATIONS[key]
    station(**plan)
    _, walk = join(f"metro-{key}", drawn, plan["fall"]), join("solid", solid, plan["fall"])
    for ob in set(drawn) | set(solid):
        bpy.data.objects.remove(ob)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / f"public/models/metro-{key}.glb"), export_format="GLB", export_yup=True,
                              export_animations=False, export_image_format="JPEG", export_image_quality=82)
    walk.hide_render = True
    walk.hide_set(True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / f"art/blender/metro-{key}.blend"), compress=True)


for key in sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else STATIONS:
    build(key)
