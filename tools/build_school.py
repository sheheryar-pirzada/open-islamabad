"""Model Islamabad Model College for Boys, F-7/3, in Blender.

    npm run school

Writes art/blender/imcb-f73.blend, to look at or adjust, and public/models/imcb-f73.glb for the game.
Outlines follow OpenStreetMap and the Microsoft footprints. The rest is by eye from the cover picture of
https://www.facebook.com/imcbf73/ and from stills of these films of the campus:
https://www.youtube.com/watch?v=-ZzjtGPyj-g https://www.youtube.com/watch?v=U9H387MATcg
https://www.youtube.com/watch?v=dZTKC6j792o https://www.youtube.com/watch?v=CNDBh9HFERk
Heights, the courtyard and the two small blocks by the mosque are guesses.

x runs along Street 1, from the junction with Street 2 towards the south-east, and y runs from Street 1 to the
playground, in metres from ORIGIN. z = 0 is the floor of the main building, FLOOR metres above sea level.
Paving is laid on the ground of public/map, so run "npm run map" first, and this again if the terrain changes.
The object "solid" is what people walk on and bump into, never drawn.
"""
import json
import math
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
MAP = ROOT / "public/map"
ORIGIN = (33.7278167, 73.0586248)  # as in src/school.ts
FLOOR = 580.6  # as in src/school.ts
ALONG = (.5555, .8315)  # x of the model, as metres east and south. src/school.ts faces along y
ARABIC = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"
# "Read, in the name of your Lord who created", as joined letters from left to right, since Blender does not join them.
VERSE = "\ufed6\ufee0\ufea7 \ufef1\ufeac\ufedf\ufe8d \ufeda\ufe91\ufead \ufee2\ufeb3\ufe8e\ufe91 \ufe83\ufeae\ufed7\ufe8d"
SURFACES = {  # colour, picture, metres to one repeat
    "brick": ("#ffffff", "brick", 2), "tan": ("#ffffff", "tan", 2), "stone": ("#ffffff", "stone", 3), "window": ("#ffffff", "window", 0),
    "jali": ("#ffffff", "jali", 1.2), "lattice": ("#ffffff", "lattice", .8), "paving": ("#ffffff", "paving", 4),
    "cream": ("#e3d9b8", None, 0), "white": ("#eeebe0", None, 0), "maroon": ("#a94447", None, 0),
    "pillar": ("#ffffff", "pillar", 1.6), "blue": ("#1d57a8", None, 0), "roof": ("#b9b3a2", None, 0),
    "asphalt": ("#b3aea2", None, 0), "lawn": ("#8fab58", None, 0), "door": ("#8f9aa0", None, 0),
    "dark": ("#23282b", None, 0), "iron": ("#3b4043", None, 0), "steel": ("#a3a8a8", None, 0), "bus": ("#e9b21c", None, 0),
    "green": ("#1f8a5a", None, 0), "gold": ("#d9b44a", None, 0), "tank": ("#2f64a8", None, 0), "red": ("#c0392f", None, 0),
    "terracotta": ("#b5523a", None, 0),
}
drawn, solid = [], []


# --- the ground of the game -----------------------------------------------------------

info = json.loads((MAP / "map.json").read_text())
heights = np.fromfile(MAP / "height.bin", "<u2").reshape(-1, round(info["nx"] * info["tile"] / info["cell"]) + 1) / 10
EAST = (ORIGIN[1] - info["origin"][1]) * info["metresPerDegree"][1]
SOUTH = (info["origin"][0] - ORIGIN[0]) * info["metresPerDegree"][0]


def bed(x, y):
    """The same as bed() in src/world.ts, from FLOOR."""
    a = (EAST + x * ALONG[0] + y * ALONG[1] - info["x0"]) / info["cell"]
    b = (SOUTH + x * ALONG[1] - y * ALONG[0] - info["z0"]) / info["cell"]
    i, j = int(a), int(b)
    a, b = a - i, b - j
    h10, h01 = heights[j, i + 1], heights[j + 1, i]
    if a + b <= 1:
        h = heights[j, i]
        return h + (h10 - h) * a + (h01 - h) * b - FLOOR
    h = heights[j + 1, i + 1]
    return h + (h01 - h) * (1 - a) + (h10 - h) * (1 - b) - FLOOR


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


def pictures():
    rng = np.random.default_rng(73)
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    grain = lambda s: 1 + (rng.random((n, n, 1)) - .5) * s
    gap = lambda v, w: np.minimum(v % 1, 1 - v % 1) < w

    def bricks(colour, mortar, rows, across):
        row = (y * rows).astype(int)
        shift = x * across + (row % 2) * .5
        tone = rng.random((rows, across))[row, shift.astype(int) % across][..., None]
        joint = (gap(y * rows, .09) | gap(shift, .04))[..., None]
        return np.where(joint, hexed(mortar), hexed(colour) * (.82 + .32 * tone)) * grain(.12)

    brick = bricks("#b0543a", "#a48a78", 26, 8)
    paving = bricks("#cfc8b8", "#a19a88", 10, 10)
    tan = bricks("#cfa876", "#b8a58a", 26, 8)
    # Dark brick with a zigzag of paler ends.
    pillar = bricks("#96504a", "#a5857a", 20, 6)
    pillar = np.where((gap(x * 2 + np.abs(y * 4 % 2 - 1) * .5, .07) & ~gap(y * 20, .12))[..., None], hexed("#c79a86"), pillar)
    # Two panes side by side, with a row of small ones above.
    window = hexed("#33424a") * (.75 + .5 * y[..., None]) * np.ones((n, n, 1))
    bars = (np.minimum(x, 1 - x) < .03) | (abs(x - .5) < .022) | (np.minimum(y, 1 - y) < .03) | (abs(y - .7) < .02)
    grille = gap(x * 8, .05) | gap(y * 6, .04)
    window = np.where(grille[..., None], window * .72, window)
    window[bars] = hexed("#ded9c6")
    # Pierced blocks: round holes in squares.
    hole = np.hypot(x * 4 % 1 - .5, y * 4 % 1 - .5) < .36
    jali = np.where((hole & ~(abs(y * 4 % 1 - .5) < .06))[..., None], hexed("#3a3a33"), hexed("#d8cfb2")) * grain(.05)
    slats = gap((x + y) * 5, .16) | gap((x - y) * 5, .16)
    lattice = np.where(slats[..., None], hexed("#eeece4"), hexed("#55694a"))
    return {k: image(k, v) for k, v in {"brick": brick, "tan": tan, "paving": paving, "pillar": pillar, "window": window, "jali": jali,
                                        "lattice": lattice, "stone": rubble(rng)}.items()}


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


def beam(a, b, w, stuff="white"):
    """A square bar between two points."""
    a, b = Vector(a), Vector(b)
    way = (b - a).normalized()
    side = way.cross(Vector((0, 0, 1)) if abs(way.z) < .9 else Vector((1, 0, 0))).normalized() * w / 2
    up = side.cross(way).normalized() * w / 2
    p = [e + side * i + up * j for e in (a, b) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    thing(p, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)], stuff)


def spread(a, b, step):
    n = max(1, round((b - a) / step))
    return [a + (b - a) * k / n for k in range(n + 1)]


def drum(x, y, r, z0, z1, stuff, count=12):
    slab([(x + r * math.cos(k / count * math.tau), y + r * math.sin(k / count * math.tau)) for k in range(count)], z1, z0, stuff)


def lettering(text, size, place, stuff, font=None):
    """`place(along, up)` says where each point goes, from the middle of the foot of the line."""
    curve = bpy.data.curves.new("text", "FONT")
    curve.body, curve.size, curve.align_x, curve.resolution_u = text, size, "CENTER", 2
    if font:
        curve.font = bpy.data.fonts.load(font, check_existing=True)
    ob = bpy.data.objects.new("text", curve)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    faces = [tuple(p.vertices) for p in mesh.polygons]
    verts = [place(v.co.x, v.co.y) for v in mesh.vertices]
    bpy.data.objects.remove(ob)
    thing(verts, faces, stuff, uv=[(0, 0)] * len(verts))


def block(x0, x1, y0, y1, z0, z1, stuff, walk=True, show=True):
    return box((x0 + x1) / 2, (y0 + y1) / 2, z0, x1 - x0, y1 - y0, z1 - z0, stuff, walk=walk, show=show)


def facing(ob, way):
    """Turn the faces of an open surface to look along `way`. Physics takes the other side to be inside something."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.normal_update()
    bmesh.ops.reverse_faces(bm, faces=[f for f in bm.faces if f.normal.dot(way(f.calc_center_median())) < 0])
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def sheet(xs, ys, height, stuff, skirt=None, wall=False):
    """Ground laid over a grid, with sides of `skirt` going down into the earth. Only as a `wall` do they stop
    people, since where two sheets meet they would trip on them."""
    n, verts = len(xs), [(x, y, height(x, y)) for y in ys for x in xs]
    faces = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(len(ys) - 1) for i in range(n - 1)]
    thing(verts, faces, stuff)
    solid.append(facing(thing(verts, faces, stuff, show=False), lambda at: Vector((0, 0, 1))))
    if skirt:
        for line in ([(x, ys[0]) for x in xs], [(x, ys[-1]) for x in xs], [(xs[0], y) for y in ys], [(xs[-1], y) for y in ys]):
            m = len(line)
            side = [(x, y, height(x, y)) for x, y in line] + [(x, y, min(height(x, y), bed(x, y)) - .6) for x, y in line]
            ob = thing(side, [(i, i + 1, m + i + 1, m + i) for i in range(m - 1)], skirt)
            if wall:
                middle = Vector(((xs[0] + xs[-1]) / 2, (ys[0] + ys[-1]) / 2, 0))
                solid.append(facing(ob, lambda at: at - middle))


class Wall:
    """An upright face from a to b, for hanging things on. `out` is to the right of the way from a to b."""

    def __init__(self, a, b):
        self.a, self.b = Vector((*a, 0)), Vector((*b, 0))
        self.long = (self.b - self.a).length
        self.way = (self.b - self.a).normalized()
        self.out = Vector((self.way.y, -self.way.x, 0))

    def at(self, s, z, off=0.0):
        return self.a + self.way * s + self.out * off + Vector((0, 0, z))

    def panel(self, s0, s1, z0, z1, stuff, off=.03, tiled=False):
        p = [self.at(s0, z0, off), self.at(s1, z0, off), self.at(s1, z1, off), self.at(s0, z1, off)]
        thing(p, [(0, 1, 2, 3)], stuff, uv=None if tiled else [(0, 0), (1, 0), (1, 1), (0, 1)])

    def bar(self, s0, s1, z0, z1, stuff, deep, walk=False):
        c = self.at((s0 + s1) / 2, z0, deep / 2)
        box(c.x, c.y, z0, s1 - s0, deep, z1 - z0, stuff, math.atan2(self.way.y, self.way.x), walk)

    def bays(self, z0, storeys, tall, wide, sill=.95, head=.55, lights=2, fin=.38, stuff="cream", ends=0.0, doors=False):
        """Upright fins the full height, a ledge at each floor, and windows between."""
        cuts = spread(ends, self.long - ends, wide)
        for s in cuts:
            s = min(max(s, .15), self.long - .15)
            self.bar(s - .15, s + .15, z0 - .3, z0 + storeys * tall, stuff, fin)
        for k in range(storeys):
            z = z0 + k * tall
            self.bar(ends, self.long - ends, z + sill - .12, z + sill, stuff, fin * .6)
            self.bar(ends, self.long - ends, z + tall - head, z + tall - head + .14, stuff, fin * .8)
            for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
                w = (b - a - .5) / lights
                for j in range(lights):
                    s = a + .25 + j * w
                    if doors and k == 0 and (i * lights + j) % 4 == 1:
                        self.panel(s + .1, s + w - .1, z, z + 2.3, "door")
                    else:
                        self.panel(s + .06, s + w - .06, z + sill, z + tall - head, "window")


def flat(x0, x1, y0, y1, z, lip=.45, over=.0, stuff="cream"):
    """A flat roof behind a low parapet."""
    block(x0 - over, x1 + over, y0 - over, y1 + over, z, z + .16, stuff)
    block(x0 + .2, x1 - .2, y0 + .2, y1 - .2, z + .16, z + .18, "roof", walk=False)
    for a, b, c, d in ((x0, x1, y0, y0 + .2), (x0, x1, y1 - .2, y1), (x0, x0 + .2, y0, y1), (x1 - .2, x1, y0, y1)):
        block(a, b, c, d, z + .16, z + lip, stuff)


def flight(a, b, half, steps, stuff="roof", sides=None):
    """Steps from the middle of the foot, a, to the middle of the head, b. People walk up a ramp."""
    a, b = Vector(a), Vector(b)
    run = Vector((b.x - a.x, b.y - a.y, 0))
    way = run.normalized()
    side = Vector((-way.y, way.x, 0)) * half
    for k in range(steps):
        c = a + run * ((k + .5) / steps)
        top = a.z + (b.z - a.z) * (k + 1) / steps
        box(c.x, c.y, a.z - .5, run.length / steps, half * 2, top - a.z + .5, stuff, math.atan2(way.y, way.x))
    thing([a - side, a + side, b + side, b - side], [(0, 1, 2, 3)], stuff, True, show=False)
    for s in (-1, 1) if sides else ():
        rail = []
        for e in (side * s * (1 + .06 / half), side * s * (1 + .18 / half)):
            rail += [a + e - Vector((0, 0, .5)), b + e - Vector((0, 0, .5)), b + e + Vector((0, 0, .95)), a + e + Vector((0, 0, .95))]
        thing(rail, [(0, 1, 2, 3), (7, 6, 5, 4), *[(k, 4 + k, 4 + (k + 1) % 4, (k + 1) % 4) for k in range(4)]], sides, True)


# --- the school ------------------------------------------------------------------------------

STOREY = 3.5
LANE = [(-36, -.2), (-20, -1.3), (0, -1.9), (40, -2.5), (50, -3.0)]  # height of the lane behind the classrooms
YARD = (30, 76, -42.5, 18)


def lane(x, _=0):
    return float(np.interp(x, *zip(*LANE)))


def laid(x, y):
    """Paving, clear of the grass that the game grows, and coming down to the street at the gates."""
    return bed(x, y) + float(np.interp(y, (-46, -38), (.04, .32)))


def garden(x, y):
    return max(-.12, laid(x, y))


def precinct():
    """Gardens, the car park, and the lane between the classrooms and the playground."""
    for y0, y1, stuff in ((-39, -32.6, "lawn"), (-32.6, -28.4, "paving"), (-28.4, -9, "lawn")):  # edge to edge, so feet do not catch
        sheet(spread(-44, 25, 3), spread(y0, y1, 3), garden, stuff, "stone")
    up = lambda x, y: float(np.interp(y, (-42.5, -34), (bed(x, y) + .05, garden(x, y) + .04)))
    sheet(spread(25, 30, 2.5), spread(-42.5, -11, 2), up, "paving", "stone")
    sheet(spread(-26, 26, 4), spread(-8, 15, 4), lambda x, y: garden(x, y), "lawn")
    x0, x1, y0, y1 = YARD
    sheet(spread(x0, x1, 3), spread(y0, y1, 3), laid, "asphalt", "stone")
    sheet(spread(42.4, 49.6, 2.4), spread(-46, y0, 1.2), laid, "asphalt")
    slope = lambda x, y: np.interp(y, (18, 31), (laid(x, 18), lane(x)))
    sheet(spread(40.5, 50, 3), spread(18, 31, 2), lambda x, y: float(slope(x, y)), "asphalt", "stone")
    sheet(spread(-36, 50, 3), spread(29.6, 47, 3), lane, "asphalt", "stone", True)

    # The broad steps up to the hall, where the school sits on assembly days.
    top, foot = -.08, laid(37, -24)
    count = max(3, round((top - foot) / .42))
    for k in range(count):
        z = foot + (top - foot) * (k + 1) / count
        block(30, 37 - 7 * k / count, -33, -15.4, foot - 1, z, "white" if k % 2 else "roof", walk=False)
    thing([(37, -33, foot), (37, -15.4, foot), (30, -15.4, top), (30, -33, top)], [(0, 1, 2, 3)], "white", True, show=False)
    block(29.8, 30.1, -42.4, -33, -3, .75, "white")

    # Seats and a stone wall going down to the playground.
    for x, wide in ((-14, 20), (18, 24)):
        x0, x1 = x - wide / 2, x + wide / 2
        ends = [(lane(x) - .02), max(bed(x, 53), bed(x, 47)) + .05]
        n = max(2, round((ends[0] - ends[1]) / .4))
        for k in range(n):
            block(x0, x1, 47, 53 - 6 * k / n, ends[1] - 1.6, ends[1] + (ends[0] - ends[1]) * (k + 1) / n, "stone" if k == 0 else "roof", walk=False)
        thing([(x0, 53, ends[1]), (x1, 53, ends[1]), (x1, 47, ends[0]), (x0, 47, ends[0])], [(0, 1, 2, 3)], "roof", True, show=False)
    for a, b in ((-36, -24.2), (-3.8, 5.8), (30.2, 50)):
        for p, q in zip(spread(a, b, 6), spread(a, b, 6)[1:]):
            railing([(p, 46.8), (q, 46.8)], lane((p + q) / 2))


def lattice_fence(points):
    """The low white fence round the gardens, with gold knobs on its posts."""
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        long = math.hypot(x1 - x0, y1 - y0)
        cuts = spread(0, long, 2.4)
        w = Wall((x0, y0), (x1, y1))
        for a, b in zip(cuts, cuts[1:]):
            p, q = w.at(a, 0), w.at(b, 0)
            z = min(garden(p.x, p.y), garden(q.x, q.y))
            m = (p + q) / 2
            box(m.x, m.y, z, b - a, .05, .75, "lattice", math.atan2(w.way.y, w.way.x), True)
        for s in cuts:
            p = w.at(s, 0)
            z = garden(p.x, p.y)
            box(p.x, p.y, z, .1, .1, .9, "white")
            drum(p.x, p.y, .075, z + .9, z + 1.03, "gold", 6)


def hall():
    """The auditorium: a blue gable to the street, and maroon walls to the car park."""
    x0, x1, y0, y1, eave, ridge = 3, 25, -28, -9, 6.6, 8.3
    mid = (x0 + x1) / 2
    block(x0, x1, y0, y1, -3, eave, "cream")
    ring = [(x0, eave), (x1, eave), (mid, ridge)]
    for y in (y0 + .02, y1 - .02):
        thing([(x, y, z) for x, z in ring], [(0, 1, 2)], "cream")
    for a, b in (((x0, eave), (mid, ridge)), ((mid, ridge), (x1, eave))):
        thing([(a[0], y0, a[1]), (b[0], y0, b[1]), (b[0], y1, b[1]), (a[0], y1, a[1])], [(0, 1, 2, 3)], "roof", True)
    front = Wall((x0, y0), (x1, y0))
    long = front.long
    # The board follows the gable.
    low, slope = 5.35, lambda s: eave + (ridge - eave) * (1 - abs(s - long / 2) / (long / 2)) + .25
    ss = [-.1, long / 2, long + .1]
    face = [front.at(s, low, .45) for s in ss] + [front.at(s, slope(s), .45) for s in ss]
    thing(face, [(0, 1, 4, 3), (1, 2, 5, 4)], "blue")
    back = [front.at(s, z, .0) for s, z in [(ss[0], low), (ss[1], low), (ss[2], low), *[(s, slope(s)) for s in ss]]]
    thing(face + back, [(0, 1, 7, 6), (1, 2, 8, 7), (3, 4, 10, 9), (4, 5, 11, 10), (0, 3, 9, 6), (2, 5, 11, 8)], "blue")
    write = lambda size, text, z: lettering(text, size, lambda a, b: front.at(long / 2 + a, z + b, .48), "white")
    write(.92, "ISLAMABAD MODEL COLLEGE FOR BOYS", 6.35)
    write(.55, "F-7/3, ISLAMABAD", 5.62)
    for r, off, stuff in ((.56, .47, "gold"), (.47, .48, "green"), (.3, .49, "white")):  # a plain crest
        c = front.at(long / 2, 7.75, off)
        thing([c + Vector((r * math.cos(t), 0, r * math.sin(t))) for t in (k / 20 * math.tau for k in range(20))], [tuple(range(20))], stuff)
    # Tall windows between slim white posts, with pale brick piers.
    piers = spread(.3, long - .3, 5.4)
    for s in piers:
        front.bar(s - .3, s + .3, -1, 5.4 if 1 < s < long - 1 else 7.1, "tan", .55)
    for a, b in zip(piers, piers[1:]):
        w = (b - a - .6) / 3
        for j in range(3):
            s = a + .3 + j * w
            front.panel(s + .1, s + w - .1, .9, 2.85, "window")
            front.panel(s + .1, s + w - .1, 2.85, 4.8, "window")
            if j:
                front.bar(s - .1, s + .1, -.5, 4.9, "white", .3)
    front.bar(0, long, .72, .88, "white", .22)
    front.bar(0, long, 4.82, 5.0, "white", .3)
    for k in range(5):  # flags along the gable
        s = 2 + k * (long - 4) / 4
        p = front.at(s, slope(s) - .2, .2)
        pipe([p, p + Vector((0, 0, 3.4))], .035, "steel", 5)
        thing([p + Vector((dx, 0, dz)) for dx, dz in ((0, 3.3), (.65, 3.15), (1.25, 3.25), (1.25, 2.5), (.65, 2.4), (0, 2.55))],
              [(0, 1, 4, 5), (1, 2, 3, 4)], ("green", "gold", "green", "blue", "red")[k])

    # Maroon walls either side of three tall lights.
    side = Wall((x1, y0), (x1, y1))
    for a, b in ((0, 8.2), (13.6, side.long)):
        side.bar(a, b, -3, 7.0, "maroon", .5)
    for k in range(3):
        s = 8.35 + k * 1.75
        side.panel(s + .1, s + 1.5, .3, 3.2, "window")
        side.panel(s + .1, s + 1.5, 3.2, 6.1, "window")
    for k in range(4):
        side.bar(8.2 + k * 1.75, 8.42 + k * 1.75, -.5, 7.3, "white", .7)
    side.bar(8.2, 13.7, 6.15, 6.75, "cream", .45)
    other = Wall((x0, y1), (x0, y0))
    other.bays(0, 1, 5.4, 4.6, sill=1.2)


def entrance():
    """The office and library: a brick wall that rises towards its corner, and a white portico."""
    x0, x1, y0, y1, top = -27, -3, -23, -9, 3.9
    block(x0, x1, y0, y1, -2, top, "cream")
    flat(x0, x1, y0, y1, top, .5, .3)
    a, b = -20, x1
    # In the photo the wall stands a little proud of the block behind.
    p = [(a, y0 - .45), (b + .1, y0 - .45), (b + .1, y0 - .05), (a, y0 - .05)]
    low = [Vector((x, y, -2)) for x, y in p]
    high = [Vector((x, y, 3.9 if x == a else 4.9)) for x, y in p]
    thing([*low, *high], [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)], "brick", True)
    face = Wall((a, y0 - .45), (b, y0 - .45))
    for k, word in enumerate(("UNITY", "FAITH", "DISCIPLINE")):
        s, z = 12.4 + k * .25, 2.95 - k * .42
        face.panel(s, s + 1.8, z, z + .34, "blue" if k else "white", .04)
        lettering(word, .27, lambda u, v: face.at(s + .9 + u, z + .08 + v, .06), "white" if k else "dark")
    Wall((x1, y0), (x1, y1)).bays(0, 1, 3.7, 3.5, fin=.25)
    Wall((x0, y0), (a, y0)).bays(0, 1, 3.7, 3.5, fin=.25)
    # Portico over the drive.
    px0, px1, py0, z = -18.5, -11.5, -34, 3.75
    ground = garden(-15, -30)
    for x in (px0 + .5, px1 - .5):
        for y in (py0 + .5, y0 - 1.8):
            g = garden(x, y)
            drum(x, y, .24, g, z, "white", 12)
            box(x, y, g, .75, .75, .3, "white")
            solid.append(box(x, y, g, .5, .5, z - g, "white", show=False))
    block(px0 - .5, px1 + .5, py0 - .4, y0, z, z + .42, "white")
    m = (px0 + px1) / 2
    g0, g1 = z + .42, z + 1.6
    for y in (py0 - .4, y0 - .5):
        thing([(px0 - .7, y, g0), (px1 + .7, y, g0), (m, y, g1)], [(0, 1, 2)], "white")
    for x in (px0 - .7, px1 + .7):
        thing([(x, py0 - .5, g0), (m, py0 - .5, g1), (m, y0 - .5, g1), (x, y0 - .5, g0)], [(0, 1, 2, 3)], "white", True)
    thing([(m + .34 * math.cos(t), py0 - .43, g0 + .52 + .34 * math.sin(t)) for t in (k / 16 * math.tau for k in range(16))], [tuple(range(16))], "blue")
    Wall((px0, y0 - .45), (px1, y0 - .45)).panel(2.2, 4.8, max(0, ground), max(0, ground) + 2.5, "dark", .05)
    for x in (-10, -9, -8, -7, -6, -5):  # flower pots along the brick
        g = garden(x, -24.3)
        drum(x, -24.3, .27, g, g + .42, "red", 8)
        for t in range(5):
            tip = Vector((x + .4 * math.cos(t * 1.26), -24.3 + .4 * math.sin(t * 1.26), g + 1.0))
            foot = Vector((x, -24.3, g + .4))
            bend = Vector((-math.sin(t * 1.26), math.cos(t * 1.26), 0)) * .15
            thing([foot, foot.lerp(tip, .6) + bend, tip, foot.lerp(tip, .6) - bend], [(0, 1, 2, 3)], "lawn")
    lattice_fence([(-10, -28), (2, -28.2)])
    lattice_fence([(-10, -33), (24, -33)])
    lattice_fence([(-40, -33), (-20, -33)])


def classrooms():
    """Two storeys along the playground, with a stair tower, joined to a wing beside Street 2."""
    y0, y1, top = 15, 27, 2 * STOREY
    block(-38, 26, y0, y1, -4, top, "cream")
    flat(-38, 26, y0, y1, top, .55, .12)
    block(-38, 26, 27, 29.6, -4, -.05, "roof")  # a walk at the foot of the windows
    for a, b in ((-37.6, -5), (4, 25.6)):
        railing([(p, 29.4) for p in spread(a, b, 8)], -.05)
    # Seen from the lane, right to left.
    Wall((-4.5, y1), (-38, y1)).bays(0, 2, STOREY, 3.9, doors=True)
    Wall((26, y1), (.5, y1)).bays(0, 2, STOREY, 3.9, doors=True)
    block(-4.5, .5, y1 - 5, y1 + .7, -4, top + 2.7, "cream")
    block(-5.1, 1.1, y1 - 5.6, y1 + 1.3, top + 2.7, top + 2.95, "cream", walk=False)
    tower = Wall((.5, y1 + .7), (-4.5, y1 + .7))
    for z in (2.6, 6.2, 8.3):
        tower.panel(1.2, 3.8, z, z + 1.15, "jali", tiled=True)
    tower.panel(1.8, 3.2, 0, 2.2, "dark")
    flight((-2, 32.2, lane(-2)), (-2, 29.6, -.05), 1.4, 10, sides="white")
    Wall((-38, y0), (26, y0)).bays(0, 2, STOREY, 4, lights=2)

    block(-38, -27, -34, y0, -4, top, "cream")
    flat(-38, -27, -34, y0, top, .55, .12)
    Wall((-38, y1), (-38, -34)).bays(0, 2, STOREY, 4.1)
    Wall((-38, -34), (-27, -34)).bays(0, 2, STOREY, 3.7)
    Wall((-27, -34), (-27, -23.5)).bays(0, 2, STOREY, 3.5)
    Wall((-27, -8.8), (-27, y0)).bays(0, 2, STOREY, 4)
    # Covered ways with pierced walls round the courtyard.
    for x0, x1, ya, yb in ((-27, 26, -9, -6.2), (-.5, 2.3, -6.2, 15)):
        block(x0, x1, ya, yb, 3.1, 3.35, "cream")
        block(x0, x1, ya, yb, -1.5, .0, "roof")
    w = Wall((26, -6.2), (-27, -6.2))
    for a, b in zip(spread(0, 53, 5.3), spread(0, 53, 5.3)[1:]):
        w.bar(a - .15, a + .15, 0, 3.1, "white", .3, True)
        if int(a) % 3:
            w.bar(a + .15, b - .15, 0, 3.1, "jali", .1, True)
    for y in spread(-4, 14, 4.5):
        for x in (-.4, 2.2):
            box(x, y, 0, .28, .28, 3.1, "white", walk=True)


def verse_block():
    """The tall block at the corner of the car park: a gable with the verse, over a lower front."""
    x0, x1, y0, y1 = 26, 40, -11, 27
    foot = min(laid(40, -11), laid(40, 10)) - .8
    eave, ridge = 2 * STOREY + .5, 9.6
    block(x0, x1, y0, y1, foot, eave, "cream")
    m = (x0 + x1) / 2
    for y in (y0, y1):
        thing([(x0, y, eave), (x1, y, eave), (m, y, ridge)], [(0, 1, 2)], "cream")
    for x in (x0, x1):
        thing([(x, y0 - .3, eave), (m, y0 - .3, ridge), (m, y1 + .3, ridge), (x, y1 + .3, eave)], [(0, 1, 2, 3)], "roof", True)
    # To the car park: a low floor of stores, then two rows of windows deep between their fins.
    face = Wall((x1, y0), (x1, y1))
    face.bays(.1, 2, STOREY + .1, 3.8, fin=.6)
    face.bar(0, face.long, -.25, .1, "cream", .9)
    for k, s in enumerate(spread(1.5, face.long - 14, 3.8)):
        z = laid(x1, y0 + s)
        if k % 2:
            face.panel(s, s + 1.1, z, z + 2.1, "door")
        else:
            face.panel(s, s + 1.8, z + .9, z + 2.1, "window")
    # The lower front under the verse, one storey with a deep flat edge.
    ya = -15.2
    block(x0 + .3, x1 + 1.4, ya, y0, foot, 3.0, "cream")
    block(x0 - .1, x1 + 2.0, ya - .7, y0, 3.0, 3.42, "cream")
    front = Wall((x0 + .3, ya), (x1 + 1.4, ya))
    front.bays(0, 1, 3.0, 2.5, sill=1.0, head=.5, fin=.25)
    Wall((x1 + 1.4, ya), (x1 + 1.4, y0)).bays(0, 1, 3.0, 4, fin=.25)
    gable = Wall((x0, y0), (x1, y0))
    lettering(VERSE, 1.75, lambda a, b: gable.at(gable.long / 2 + a, 5.6 + b, .06), "green", ARABIC)
    # A basketball hoop for the car park.
    x, y = 46, -12
    g = laid(x, y)
    pipe([(x, y, g), (x, y, g + 2.9), (x, y - 1.1, g + 3.3)], .07, "steel", 6)
    box(x, y - 1.15, g + 2.9, 1.8, .06, 1.1, "white")
    pipe([(x + .23 * math.cos(t), y - 1.42 + .23 * math.sin(t), g + 3.05) for t in (k / 10 * math.tau for k in range(10))], .02, "red", 4, True)


def verandahs(x0, x1, y0, y1, z, storeys, bay, column, rail, wall="cream", roof="cream", tower=None, edge=None, foot=None):
    """Rooms behind open galleries, which look towards +y."""
    deep, tall = 2.4, 3.4
    if foot is None:
        foot = min(bed(x, y) for x in (x0, x1) for y in (y0, y1)) - .8
    block(x0, x1, y0, y1, foot, z, "roof")
    block(x0, x1, y0, y1 - deep, z, z + storeys * tall, wall)
    rooms, front = Wall((x1, y1 - deep), (x0, y1 - deep)), Wall((x1, y1), (x0, y1))
    cuts = spread(.2, front.long - .2, bay)
    for k in range(storeys):
        base = z + k * tall
        block(x0 - .1, x1 + .1, y1 - deep, y1 + .1, base + tall - .3, base + tall, roof if k == storeys - 1 else (edge or wall))
        for s in cuts:
            front.bar(s - .2, s + .2, base, base + tall - .3, column, -.4, True)
        for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
            rooms.panel(a + .5, a + 1.5, base, base + 2.2, "door")
            rooms.panel(a + 2.0, min(a + 3.6, b - .3), base + 1, base + 2.4, "window")
            if k:
                front.bar(a, b, base, base + .85, rail, -.12, True)
    top = z + storeys * tall
    flat(x0, x1, y0, y1, top, .4, .45, roof)
    behind = Wall((x0, y0), (x1, y0))
    behind.bays(z, storeys, tall, bay, sill=1.3, fin=.15, stuff=wall)
    if tower:
        block(tower, tower + 4, y0 + .3, y1 - deep, top, top + 2.2, wall)
        block(tower - .5, tower + 4.5, y0 - .2, y1 - deep + .5, top + 2.2, top + 2.42, roof)


def blocks():
    """The other buildings round the two grounds."""
    # The long white block across the end of the playground, which looks along it.
    # It is made lying along x, then turned about its corner.
    first = len(drawn), len(solid)
    x, y, long = -39.5, 49, 67
    z = max(bed(x, y), bed(x, y + long)) + .1
    verandahs(0, long, -10.5, 0, z, 2, 4.2, "white", "white", "white", "white", tower=long - 9, foot=z - 4)
    turn = Matrix.Translation((x, y + long, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z")
    for ob in {*drawn[first[0]:], *solid[first[1]:]}:
        ob.data.transform(turn)

    # The newer block by Street 1, with dark brick columns and maroon edges.
    z = max(bed(60, -27), bed(97, -27)) + .5
    verandahs(60, 97, -39, -27, z, 2, 4.1, "pillar", "maroon", "cream", "maroon", tower=89, edge="maroon")
    ends = Wall((60, -29.4), (60, -39))
    ends.bar(0, ends.long, z, z + 6.8, "pillar", .15)
    g = laid(52.6, -28.2)
    flight((52.6, -28.2, g), (60, -28.2, z + 3.4), .9, 20, sides="maroon")
    solid.append(block(60, 62.4, -29.4, -27, z + 3.3, z + 3.4, "roof", walk=False, show=False))

    # Brick rooms at the far end of the lower ground.
    z = max(bed(120, -36), bed(140, -36)) + .25
    verandahs(120, 140, -47, -36, z, 1, 4, "white", "white", "brick", "terracotta")

    mosque()
    for x0, x1, ya, yb, stuff in ((77, 90, 31, 42, "cream"), (95, 105, 28, 38, "brick")):
        z = max(bed(x, y) for x in (x0, x1) for y in (ya, yb)) + .15
        block(x0, x1, ya, yb, z - 2.5, z + 3.3, stuff)
        flat(x0, x1, ya, yb, z + 3.3, .3, .4)
        for w in (Wall((x0, yb), (x0, ya)), Wall((x0, ya), (x1, ya))):
            w.bays(z, 1, 3.3, 3.2, sill=1.1, fin=.12, stuff=stuff, doors=True)
    drum(83, 36, .8, z + 3.4, z + 5.0, "tank", 12)


def mosque():
    x0, x1, y0, y1 = 50.5, 59, 29, 40
    z = max(laid(50, 29), lane(50)) + .15
    block(x0, x1, 18.5, y1, z - 3, z, "roof")
    block(x0, x1, y0, y1, z, z + 3.7, "cream")
    ring = lambda out, up: [(a, b, z + up) for a, b in ((x0 - out, y0 - out), (x1 + out, y0 - out), (x1 + out, y1 + out), (x0 - out, y1 + out))]
    thing(ring(.05, 3.5) + ring(1.1, 4.0) + ring(1.1, 4.2),
          [*[(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)], *[(4 + i, 4 + (i + 1) % 4, 8 + (i + 1) % 4, 8 + i) for i in range(4)], (8, 9, 10, 11)], "cream")
    for w, count in ((Wall((x0, y1), (x0, y0)), 4), (Wall((x1, y1), (x0, y1)), 3), (Wall((x1, y0), (x1, y1)), 4)):
        step = w.long / count
        for k in range(count):  # arched windows in terracotta frames
            c = (k + .5) * step
            for r, stuff, off, low in ((.95, "terracotta", .05, .7), (.68, "dark", .08, .95), (.68, "lattice", .09, .95)):
                if stuff == "lattice":
                    w.panel(c - .5, c + .5, 1 + z, 2.0 + z, "window", off)
                    continue
                arch = [(-r, low), (r, low), *[(r * math.cos(t), 2.1 + r * math.sin(t)) for t in (j / 10 * math.pi for j in range(11))]]
                thing([w.at(c + a, z + b, off) for a, b in arch], [tuple(range(len(arch)))], stuff)
    # The ablution room beside it, and the minaret.
    block(x0 + .4, x1, 18.5, y0, z, z + 2.8, "cream")
    thing([(x0 - .2, 18, z + 2.8), (x0 - .2, y0, z + 2.8), (x1 + .2, y0, z + 3.2), (x1 + .2, 18, z + 3.2)], [(0, 1, 2, 3)], "dark", True)
    room = Wall((x0 + .4, y0), (x0 + .4, 18.5))
    room.panel(2, 3.8, z + .9, z + 2.2, "window")
    room.panel(6, 7, z, z + 2.1, "door")
    mx, my, t = 57.3, 31, z + 4.2
    box(mx, my, t, 1.2, 1.2, .9, "green")
    for r0, r1, a, b, stuff in ((.48, .34, .9, 4.6, "white"), (.62, .62, 4.6, 4.8, "green"), (.26, .26, 4.8, 5.8, "white"), (.42, .02, 5.8, 6.9, "green")):
        n = 10
        verts = [(mx + r * math.cos(k / n * math.tau), my + r * math.sin(k / n * math.tau), t + h) for r, h in ((r0, a), (r1, b)) for k in range(n)]
        thing(verts, [*[(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)], tuple(range(n, 2 * n))], stuff)


def school_bus(x, y, turn, z, body="bus"):
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z")
    first = len(drawn)
    box(0, 0, .55, 9.6, 2.4, 2.35, body)
    box(0, 0, 2.9, 9.2, 2.2, .14, "white")
    for y0, s in ((-1.2, 1), (1.2, -1)):
        w = Wall((-4.8, -1.2), (4.8, -1.2)) if s > 0 else Wall((4.8, 1.2), (-4.8, 1.2))
        for k in range(7):
            w.panel(.5 + k * 1.24, 1.62 + k * 1.24, 1.75, 2.6, "window", .02)
        w.panel(0, 9.6, 1.02, 1.1, "dark", .02)
        lettering("ISLAMABAD MODEL COLLEGE FOR BOYS F-7/3", .34, lambda a, b: w.at(4.8 + a, 1.25 + b, .03), "dark")
        for a in (-3, 2.9):
            n = 12
            ring = [(a + .5 * math.cos(k / n * math.tau), y0 - s * .03, .5 + .5 * math.sin(k / n * math.tau)) for k in range(n)]
            thing(ring + [(p[0], p[1] + s * .3, p[2]) for p in ring], [tuple(range(n)), *[(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]], "dark")
    for w in (Wall((4.8, -1.2), (4.8, 1.2)), Wall((-4.8, 1.2), (-4.8, -1.2))):
        w.panel(.15, 2.25, 1.5, 2.7, "window", .02)
        w.panel(.1, 2.3, .55, .8, "dark", .04)
    for ob in drawn[first:]:
        ob.data.transform(m)
    solid.append(box(x, y, z, 9.6, 2.4, 3, body, turn, show=False))


def yard():
    """Buses, the shelter they park under, and the wall round it all."""
    school_bus(45.3, 27, math.pi / 2, float(np.interp(27, (18, 31), (laid(45.3, 18), lane(45.3)))))
    school_bus(14, 32.2, 0, lane(14))
    school_bus(70.5, 9, math.pi / 2, laid(70.5, 9))
    school_bus(66.5, 9, math.pi / 2, laid(66.5, 9), "white")
    x0, x1, y0, y1 = 63.5, 73.5, -16, 16
    z = max(laid(x, y) for x in (x0, x1) for y in (y0, y1)) + 3.6
    for y in spread(y0, y1, 6.4):
        for x in (x0 + .3, x1 - .3):
            g = laid(x, y)
            box(x, y, g, .12, .12, z - g, "steel", walk=True)
        beam((x0, y, z), (x1, y, z + .5), .12, "steel")
    thing([(x0 - .3, y0 - .4, z + .05), (x0 - .3, y1 + .4, z + .05), (x1 + .3, y1 + .4, z + .6), (x1 + .3, y0 - .4, z + .6)], [(0, 1, 2, 3)], "steel", True)
    for a, b in zip(spread(-20, 18, 6), spread(-20, 18, 6)[1:]):  # above the lower ground
        railing([(75.8, a), (75.8, b)], laid(75.8, (a + b) / 2))

    # The white wall, on the line of the mapped grounds, with blue gates to Street 1.
    for i, (p, q) in enumerate(zip(GROUNDS, GROUNDS[1:] + GROUNDS[:1])):
        w = Wall(p, q)
        gates = [w.long * (160 - g) / 206 for g in (46, 27.5)] if i == len(GROUNDS) - 1 else []
        cuts = spread(0, w.long, 4)
        for g, half in zip(gates, (3.6, 2.0)):
            cuts = [s for s in cuts if abs(s - g) > half + .4] + [g - half, g + half]
        cuts.sort()
        for a, b in zip(cuts, cuts[1:]):
            u, v = w.at(a, 0), w.at(b, 0)
            c = (u + v) / 2
            low, high = sorted((bed(u.x, u.y), bed(v.x, v.y)))
            turn = math.atan2(w.way.y, w.way.x)
            if any(a < g < b for g in gates):
                for s in (u, v):  # the leaves stand open, inwards
                    box(s.x, s.y, low - .5, .5, .5, 3.4, "white", turn, True)
                    d = s + w.out * (b - a) / 4
                    box(d.x, d.y, low + .15, .08, (b - a) / 2, 2.2, "tank", turn, True)
                continue
            box(c.x, c.y, low - .5, b - a, .22, high - low + 2.6, "white", turn, True)
            box(c.x, c.y, high + 2.1, b - a, .34, .1, "white", turn)


GROUNDS = [(-46, -39), (-51, 119), (-32, 134), (-3, 133), (35, 123), (83, 105), (98, 73), (115, 32), (119, -8), (149, -18), (160, -49)]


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


bpy.ops.wm.read_factory_settings(use_empty=True)
made = pictures()
for name, (colour, picture, _) in SURFACES.items():
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Roughness"].default_value = .8
    c = hexed(colour)
    shader.inputs["Base Color"].default_value = (*np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4), 1)
    if picture:
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = made[picture]
        material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
for part in (precinct, hall, entrance, classrooms, verse_block, blocks, yard):
    part()
_, walk = join("imcb-f73", drawn), join("solid", solid)
for ob in set(drawn) | set(solid):
    bpy.data.objects.remove(ob)
bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/imcb-f73.glb"), export_format="GLB", export_yup=True,
                          export_animations=False, export_image_format="JPEG", export_image_quality=82)
walk.hide_render = True
walk.hide_set(True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/imcb-f73.blend"), compress=True)
