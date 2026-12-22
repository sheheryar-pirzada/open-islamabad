"""Model the Islamabad campus of COMSATS University, on Park Road, in Blender.

    npm run campus

Writes art/blender/comsats.blend, to look at or adjust, and for the game public/models/comsats.glb and comsats.json,
which has the edge of the grounds, what is under a roof, and the trees.
Outlines, walls, courts and trees are from OpenStreetMap, by way of tools/plan_campus.py. The rest is by eye from
https://commons.wikimedia.org/wiki/File:Comsats_back_view.jpg https://commons.wikimedia.org/wiki/File:Mosque_of_comsats.jpg
and from stills of these films of the campus:
https://www.youtube.com/watch?v=BMliiwLhhW8 https://www.youtube.com/watch?v=4XalcgWkdf8
https://www.youtube.com/watch?v=Bj-TqNa1j7M https://www.youtube.com/watch?v=58kAq0UHRsU
https://www.youtube.com/watch?v=WQUysUDcV1k
Heights go by the number of floors. The gate, the backs of the blocks and the small buildings are guesses.

x is east and y is north, in metres from ORIGIN. z = 0 is FLOOR metres above sea level.
Things are set on the ground of public/map, so run "npm run map" first, and this again if the terrain changes.
The object "solid" is what people walk on and bump into, never drawn.
"""
import json
import math
import random
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
MAP = ROOT / "public/map"
ORIGIN = (33.65, 73.156)  # as in tools/plan_campus.py and src/campus.ts
FLOOR = 495.0  # as in src/campus.ts
SURFACES = {  # colour, picture, metres to one repeat
    "brick": ("#ffffff", "brick", 2), "cream": ("#ffffff", "cream", 3.5), "peach": ("#ffffff", "peach", 3.7), "stone": ("#ffffff", "stone", 3),
    "window": ("#ffffff", "window", 0), "green window": ("#ffffff", "green", 0), "glass": ("#ffffff", "glass", 0),
    "paving": ("#ffffff", "paving", 3), "walk": ("#ffffff", "walk", 2), "roof": ("#ffffff", "roof", 9), "solar": ("#ffffff", "solar", 2),
    "sheet": ("#ffffff", "sheet", 2), "hedge": ("#ffffff", "hedge", 1.5), "pattern": ("#ffffff", "pattern", .8), "concrete": ("#ffffff", "concrete", 2.4),
    "trim": ("#e6d3a6", None, 0), "lintel": ("#8d4d3c", None, 0), "panel": ("#8b8374", None, 0), "bronze": ("#4d4335", None, 0),
    "salmon": ("#dcb296", None, 0), "rust": ("#a5472f", None, 0), "white": ("#eeece4", None, 0), "steel": ("#b6bab9", None, 0),
    "dark": ("#1d2224", None, 0), "iron": ("#30363a", None, 0), "gold": ("#d9b13c", None, 0), "sage": ("#5f8f5a", None, 0),
    "blue sheet": ("#2b86b5", None, 0), "golden hedge": ("#a8a437", None, 0), "clay": ("#a9553f", None, 0),
    "court": ("#5d8a72", None, 0), "hard court": ("#8e9391", None, 0), "sand": ("#c9b184", None, 0), "purple": ("#5a2a86", None, 0),
    "blue": ("#2a5fae", None, 0), "flag": ("#0f5a34", None, 0), "water": ("#5b8fa0", None, 0), "tyre": ("#202224", None, 0),
    "car white": ("#e8e8e4", None, 0), "car silver": ("#9da3a6", None, 0), "car black": ("#2a2d30", None, 0), "car red": ("#8c2a26", None, 0),
}
plan = json.loads((ROOT / "art/comsats-plan.json").read_text())
AREAS = {it["id"]: it for it in plan["areas"]}
LINES = {it["id"]: it for it in plan["lines"]}
made = {name: ([], [], [], []) for name in SURFACES}  # corners, faces, their places in the picture, and which are smooth
hard = ([], [])
roofs = []
rng = random.Random(1998)


# --- the ground of the game -----------------------------------------------------------

info = json.loads((MAP / "map.json").read_text())
heights = np.fromfile(MAP / "height.bin", "<u2").reshape(-1, round(info["nx"] * info["tile"] / info["cell"]) + 1) / 10
EAST = (ORIGIN[1] - info["origin"][1]) * info["metresPerDegree"][1]
SOUTH = (info["origin"][0] - ORIGIN[0]) * info["metresPerDegree"][0]


def bed(x, y):
    """The same as bed() in src/world.ts, from FLOOR."""
    a, b = (EAST + x - info["x0"]) / info["cell"], (SOUTH - y - info["z0"]) / info["cell"]
    i, j = int(a), int(b)
    a, b = a - i, b - j
    h10, h01 = heights[j, i + 1], heights[j + 1, i]
    h = heights[j, i] if a + b <= 1 else heights[j + 1, i + 1]
    return float(h + (h10 - h) * a + (h01 - h) * b if a + b <= 1 else h + (h01 - h) * (1 - a) + (h10 - h) * (1 - b)) - FLOOR


def low(ring):
    return min(bed(*p) for p in ring)


def high(ring):
    return max(bed(*p) for p in ring)


# --- pictures ------------------------------------------------------------------------

def hexed(text):
    return np.array([int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def image(name, rgb):
    """Row 0 is the bottom."""
    h, w, _ = rgb.shape
    it = bpy.data.images.new(name, w, h)
    it.pixels.foreach_set(np.dstack([np.clip(rgb, 0, 1), np.ones((h, w))]).astype(np.float32).ravel())
    it.file_format = "JPEG"
    it.pack()
    return it


def pictures():
    dice = np.random.default_rng(45550)

    def grid(n):
        y, x = np.mgrid[0:n, 0:n] / n
        return x, y, lambda s: 1 + (dice.random((n, n, 1)) - .5) * s

    def soft(n, step):
        """Smooth blotches from 0 to 1, repeating without a seam."""
        spots = dice.random((step, step))
        at = np.arange(n) / n * step
        i, f = at.astype(int), at % 1
        f = f * f * (3 - 2 * f)
        rows = spots[i] * (1 - f[:, None]) + spots[(i + 1) % step] * f[:, None]
        return (rows[:, i] * (1 - f) + rows[:, (i + 1) % step] * f)[..., None]

    gap = lambda v, w: np.minimum(v % 1, 1 - v % 1) < w
    x, y, grain = grid(512)

    def bricks(colour, mortar, rows, across, ends=None):
        row = (y * rows).astype(int)
        shift = x * across + (row % 2) * .5
        which = shift.astype(int) % across
        tone = dice.random((rows, across))[row, which][..., None]
        wall = hexed(colour) * (.8 + .36 * tone)
        if ends:  # pale brick ends in every other course, which show from far off as dots
            dot = (row % 4 == 1) & (which % 2 == 0) & (abs(shift % 1 - .5) < .27)
            wall = np.where(dot[..., None], hexed(ends) * (.85 + .3 * tone), wall)
        joint = (gap(y * rows, .09) | gap(shift, .035))[..., None]
        return np.where(joint, hexed(mortar), wall) * grain(.1)

    out = {"brick": bricks("#a65540", "#9a7a69", 24, 8, "#c48a72"), "walk": bricks("#b08478", "#8d7468", 12, 6)}
    x, y, grain = grid(256)

    def render(colour, joint):
        """Plaster, with the fine grooves that run round these blocks."""
        return hexed(colour) * (.95 + .08 * soft(256, 4)) * np.where(gap(y * 3, .012)[..., None], joint, 1) * grain(.03)

    out["cream"], out["peach"] = render("#ecd49f", .86), render("#cfb08a", .88)
    out["roof"] = hexed("#a39d91") * (.72 + .4 * soft(256, 5)) * (.9 + .2 * soft(256, 16)) * grain(.08)
    out["concrete"] = np.where(gap(y * 4, .025)[..., None], .78, 1) * hexed("#c4beb0") * (.82 + .25 * soft(256, 6)) * grain(.06)
    out["paving"] = np.where((gap(x * 10, .05) | gap(y * 10, .05))[..., None], .88, 1) * hexed("#c98d83") * (.85 + .2 * soft(256, 8)) * grain(.05)
    leaves = soft(256, 32) * .6 + soft(256, 64) * .4
    out["hedge"] = hexed("#4c7030") * (.45 + .95 * leaves) * grain(.3)
    ribs = .5 + .5 * np.sin(x * 14 * math.tau)[..., None]
    out["sheet"] = hexed("#bdbcb4") * (.78 + .22 * ribs) * (.88 + .16 * soft(256, 4))
    cell = gap(x * 6, .03) | gap(y * 6, .03)
    edge = (np.minimum(x, 1 - x) < .02) | (np.minimum(y, 1 - y) < .02)
    out["solar"] = np.where(edge[..., None], hexed("#b9bfc4"), np.where(cell[..., None], hexed("#566a80"), hexed("#26364c") * (.9 + .2 * soft(256, 6))))
    hole = (abs(x * 4 % 1 - .5) + abs(y * 4 % 1 - .5) < .36)[..., None]
    out["pattern"] = np.where(hole, hexed("#a87a60"), hexed("#dcb296")) * grain(.04)

    def light(tint, frame, lines):
        """One light of a window: darker at the top, in the shade of the lintel."""
        glass = hexed(tint) * (1.15 - .75 * np.clip(y - .55, 0, 1)[..., None]) * (.9 + .2 * soft(256, 3))
        glass = np.where((y > .9)[..., None], glass * .55, glass)
        return np.where(lines[..., None], hexed(frame), glass)

    thin = (np.minimum(y, 1 - y) < .035) | (abs(y - .68) < .02)
    window = light("#476067", "#3a4142", thin | (np.minimum(x, 1 - x) < .2))
    out["window"] = np.where((np.minimum(x, 1 - x) < .15)[..., None], hexed("#e2cd9c"), window)
    out["green"] = light("#2f8a63", "#54402f", thin | (np.minimum(x, 1 - x) < .05) | (abs(x - .5) < .03))
    out["glass"] = light("#3f5a5e", "#2b3133", gap(x * 3, .035) | gap(y * 2, .03))
    # Rough stones in pale mortar.
    side, n = 9, 256
    near, second, which = np.full((n, n), 9.0), np.full((n, n), 9.0), np.zeros((n, n), int)
    spots = dice.random((side, side, 2)) * .8 + .1
    for j in range(-1, side + 1):
        for i in range(-1, side + 1):
            dy, dx = spots[j % side, i % side]
            d = np.hypot((x * side - i - dx) * .8, (y * side - j - dy) * 1.15)
            closer = d < near
            second = np.where(closer, near, np.minimum(second, d))
            which[closer] = (j % side) * side + i % side
            near = np.where(closer, d, near)
    tints = np.array([hexed(c) for c in ("#8f8776", "#7b766b", "#a09580", "#6f6b63", "#94846a")])[dice.integers(5, size=side * side)]
    stone = tints[which] * (1.1 - .35 * near[..., None]) * grain(.16)
    stone[second - near < .07] = hexed("#b5ae9f") * .92
    out["stone"] = stone
    return {k: image(k, v) for k, v in out.items()}


# --- shapes ------------------------------------------------------------------------------

def thing(verts, faces, stuff, uv=None, smooth=False):
    """`uv` is a place in the picture for each corner. Without it the picture is laid on by the metre."""
    corners, all_faces, places, soft = made[stuff]
    first = len(corners)
    verts = [Vector(v) for v in verts]
    corners.extend(verts)
    repeat = SURFACES[stuff][2] or 1
    for face in faces:
        all_faces.append([first + i for i in face])
        soft.append(smooth)
        if uv is not None:
            places.append([uv[i] for i in face])
            continue
        n = Vector()
        for i, j in zip(face, face[1:] + face[:1]):
            n += (verts[i] - verts[face[0]]).cross(verts[j] - verts[face[0]])
        n.normalize()
        if abs(n.z) > .7:
            places.append([(verts[i].x / repeat, verts[i].y / repeat) for i in face])
        else:  # along the wall, and up it
            along = Vector((-n.y, n.x, 0)).normalized()
            places.append([(verts[i].dot(along) / repeat, verts[i].z / repeat) for i in face])


def block(verts, faces):
    """Something closed for people to bump into, turned so that its faces look outwards."""
    verts = [Vector(v) for v in verts]
    size = sum(verts[f[0]].dot(verts[f[i]].cross(verts[f[i + 1]])) for f in faces for i in range(1, len(f) - 1))
    first = len(hard[0])
    hard[0].extend(verts)
    hard[1].extend([first + i for i in (f if size > 0 else f[::-1])] for f in faces)


def floor(verts, faces):
    """Something open for people to stand on, turned to look up."""
    first = len(hard[0])
    hard[0].extend(Vector(v) for v in verts)
    for f in faces:
        a, b, c = (Vector(verts[i]) for i in f[:3])
        hard[1].append([first + i for i in (f if (b - a).cross(c - a).z > 0 else f[::-1])])


def column(ring, z0, z1):
    """The corners and faces of a closed prism."""
    n = len(ring)
    return ([(x, y, z) for z in (z0, z1) for x, y in ring],
            [list(range(n))[::-1], list(range(n, 2 * n)), *[[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]])


def slab(ring, z0, z1, stuff, sides=None, walk=False):
    verts, faces = column(ring, z0, z1)
    thing(verts, [faces[1]], stuff)
    thing(verts, faces[2:], sides or stuff)
    if walk:
        block(verts, faces)


def turned(x, y, w, d, turn=0.0):
    c, s = math.cos(turn), math.sin(turn)
    return [(x + a * w / 2 * c - b * d / 2 * s, y + a * w / 2 * s + b * d / 2 * c) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def box(x, y, z, w, d, h, stuff, turn=0.0, walk=False):
    """Standing on z."""
    slab(turned(x, y, w, d, turn), z, z + h, stuff, walk=walk)


def circle(x, y, r, count=16, start=0.0, sweep=math.tau):
    full = abs(sweep - math.tau) < 1e-6
    return [(x + r * math.cos(start + sweep * k / count), y + r * math.sin(start + sweep * k / count)) for k in range(count if full else count + 1)]


def pipe(a, b, radius, stuff, sides=5):
    a, b = Vector(a), Vector(b)
    way = (b - a).normalized()
    side = way.cross(Vector((.13, .21, .97))).normalized()
    up = side.cross(way)
    verts = [p + (side * math.cos(t) + up * math.sin(t)) * radius for p in (a, b) for t in (k / sides * math.tau for k in range(sides))]
    thing(verts, [[k, (k + 1) % sides, sides + (k + 1) % sides, sides + k] for k in range(sides)], stuff, smooth=True)


def turn_shape(x, y, profile, stuff, sides=16, smooth=True):
    """A shape turned about an upright line. `profile` is radius and height, going up."""
    verts = [(x + r * math.cos(t), y + r * math.sin(t), z) for r, z in profile for t in (k / sides * math.tau for k in range(sides))]
    thing(verts, [[i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k]
                  for i in range(len(profile) - 1) for k in range(sides)], stuff, smooth=smooth)


def spread(a, b, step):
    n = max(1, round((b - a) / step))
    return [a + (b - a) * k / n for k in range(n + 1)]


def drape(ring, stuff, height=lambda x, y: bed(x, y) + .06, step=6, walk=False):
    """A flat shape laid over the ground, or over any `height`."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x, y, 0)) for x, y in ring])
    for axis in (0, 1):
        values = [p[axis] for p in ring]
        for v in spread(min(values), max(values), step)[1:-1]:
            at, way = Vector((0, 0, 0)), Vector((0, 0, 0))
            at[axis], way[axis] = v, 1
            bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=at, plane_no=way)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.verts.index_update()
    verts, faces = [(v.co.x, v.co.y, height(v.co.x, v.co.y)) for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces]
    bm.free()
    thing(verts, faces, stuff)
    if walk:
        floor(verts, faces)


def inset(ring, d):
    """The ring moved inwards by d. It goes round anticlockwise."""
    out, n = [], len(ring)
    for i in range(n):
        a, p, b = (Vector(ring[k % n]) for k in (i - 1, i, i + 1))
        u, v = (p - a).normalized(), (b - p).normalized()
        nu, nv = Vector((-u.y, u.x)), Vector((-v.y, v.x))
        m = nu + nv
        out.append(tuple(p + m * (d / max(.35, 1 + nu.dot(nv)))))
    return out


def lettering(text, size, place, stuff):
    """`place(along, up)` says where each point goes, from the middle of the foot of the line."""
    curve = bpy.data.curves.new("text", "FONT")
    curve.body, curve.size, curve.align_x, curve.resolution_u = text, size, "CENTER", 1
    ob = bpy.data.objects.new("text", curve)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    thing([place(v.co.x, v.co.y) for v in mesh.vertices], [list(p.vertices) for p in mesh.polygons], stuff, uv=[(0, 0)] * len(mesh.vertices))
    bpy.data.objects.remove(ob)


class Wall:
    """An upright face from a to b, for hanging things on. `out` is to the right of the way from a to b."""
    curved = False

    def __init__(self, a, b):
        self.a, self.b = Vector((*a, 0)), Vector((*b, 0))
        self.long = (self.b - self.a).length
        self.way = (self.b - self.a).normalized()
        self.out = Vector((self.way.y, -self.way.x, 0))

    def at(self, s, z, off=0.0):
        return self.a + self.way * s + self.out * off + Vector((0, 0, z))

    def cuts(self, s0, s1):
        return spread(s0, s1, 2.2) if self.curved else [s0, s1]

    def panel(self, s0, s1, z0, z1, stuff, off=.03, across=1.0, up=1.0):
        """A picture, repeated `across` and `up`."""
        cuts = self.cuts(s0, s1)
        verts = [self.at(s, z, off) for z in (z0, z1) for s in cuts]
        n = len(cuts)
        uv = [((s - s0) / (s1 - s0) * across, v) for v in (0, up) for s in cuts]
        thing(verts, [[i, i + 1, n + i + 1, n + i] for i in range(n - 1)], stuff, uv=uv)

    def bar(self, s0, s1, z0, z1, stuff, deep, back=0.0, walk=False):
        """Stands out by `deep`, and goes `back` into the building."""
        cuts = self.cuts(s0, s1)
        ring = [tuple(self.at(s, 0, deep).xy) for s in cuts] + [tuple(self.at(s, 0, -back).xy) for s in cuts[::-1]]
        verts, faces = column(ring, z0, z1)
        n = len(cuts)
        hidden = [] if back else [2 + n]  # the side against the wall
        thing(verts, [f for i, f in enumerate(faces) if i not in hidden], stuff)
        if walk:
            block(verts, faces)

    def shape(self, points, stuff, off=.03):
        thing([self.at(s, z, off) for s, z in points], [list(range(len(points)))], stuff)


class Arc(Wall):
    """A wall that curves from a to b by way of m."""
    curved = True

    def __init__(self, a, m, b):
        super().__init__(a, b)
        (ax, ay), (bx, by), (cx, cy) = a, m, b
        d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
        p, q, r = ax * ax + ay * ay, bx * bx + by * by, cx * cx + cy * cy
        self.centre = Vector(((p * (by - cy) + q * (cy - ay) + r * (ay - by)) / d, (p * (cx - bx) + q * (ax - cx) + r * (bx - ax)) / d, 0))
        self.radius = (Vector((*a, 0)) - self.centre).length
        self.bulge = 1 if (Vector((*m, 0)) - (self.a + self.b) / 2).dot(self.out) > 0 else -1
        turn = lambda p: math.atan2(p[1] - self.centre.y, p[0] - self.centre.x)
        self.start = turn(a)
        self.sweep = (turn(b) - self.start + math.pi) % math.tau - math.pi
        self.long = abs(self.sweep) * self.radius

    def at(self, s, z, off=0.0):
        t = self.start + self.sweep * s / self.long
        r = self.radius + off * self.bulge
        return self.centre + Vector((r * math.cos(t), r * math.sin(t), z))

    def points(self, step=3.0):
        return [tuple(self.at(s, 0).xy) for s in spread(0, self.long, step)]


def walls(ring):
    return [Wall(a, b) for a, b in zip(ring, ring[1:] + ring[:1])]


def nearest(faces, x, y):
    """The wall that passes closest to a point."""
    def far(w):
        s = min(max((Vector((x, y, 0)) - w.a).dot(w.way), 0), w.long)
        return (w.a + w.way * s - Vector((x, y, 0))).length
    return min(faces, key=far)


# --- parts of buildings ------------------------------------------------------------------------

def shell(ring, foot, bands, lip=.8, cap="trim", roof="roof", under=True):
    """Walls in bands of (top, stuff) from the foot up, a roof behind a parapet, and a solid block to bump into."""
    z = foot
    n = len(ring)
    for top, stuff in bands:
        verts = [(x, y, h) for h in (z, top) for x, y in ring]
        thing(verts, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], stuff)
        z = top
    inner = inset(ring, .28)
    outer = inset(ring, -.06)
    m = 2 * n
    rim = [(x, y, z) for x, y in outer] + [(x, y, z) for x, y in inner] + [(x, y, z - lip) for x, y in inner]
    thing(rim, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], cap)
    thing(rim, [[n + i, n + (i + 1) % n, m + (i + 1) % n, m + i] for i in range(n)], bands[-1][1])
    thing(rim, [list(range(m, m + n))], roof)
    edge = [(x, y, h) for h in (z - .14, z) for x, y in outer]
    thing(edge, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], cap)
    block(*column(ring, foot, z))
    if under:
        roofs.append(ring)


def lights(w, s, z, count, wide=.62, tall=1.55, stuff="window", head="lintel", sill="lintel"):
    """A row of narrow lights between a brick lintel and sill, centred on s."""
    half = count * wide / 2
    w.panel(s - half, s + half, z, z + tall, stuff, .03, across=count)
    if head:
        w.bar(s - half - .14, s + half + .14, z + tall, z + tall + .2, head, .13)
    if sill:
        w.bar(s - half - .14, s + half + .14, z - .16, z, sill, .16)


def arched(w, s, z, wide, tall, stuff="window", count=3, rise=.38):
    """A window under a low brick arch."""
    half, n = wide / 2, 6
    w.panel(s - half, s + half, z, z + tall, stuff, .03, across=count)
    arch = [(s + half * math.cos(t), z + tall + rise * math.sin(t)) for t in (k / n * math.pi for k in range(n + 1))]
    w.shape(arch, "dark")
    over = [(s + (half + .26) * math.cos(t), z + tall + (rise + .24) * math.sin(t)) for t in (k / n * math.pi for k in range(n + 1))]
    verts = [w.at(*p, .07) for p in arch] + [w.at(*p, .07) for p in over]
    thing(verts, [[i, i + 1, n + 2 + i, n + 1 + i] for i in range(n)], "trim")
    w.bar(s - half - .15, s + half + .15, z - .16, z, "trim", .16)


def groups(long, pitch, full, margin=.7):
    """Where windows go along a wall, and how many lights each has: fewer at the ends of a long one."""
    room = long - 2 * margin
    if room < 1.1:
        return []
    if room < full * .62 + .3:
        return [(long / 2, 2 if room > 1.5 else 1)]
    n = max(1, round(room / pitch))
    step = room / n
    return [(margin + step * (k + .5), 2 if n > 3 and k in (0, n - 1) else full) for k in range(n)]


BASE, STOREY = 4.0, 3.5  # height of the brick ground floor, and of those above


def front(w, z, floors, pitch=4.2, full=4, skip=()):
    """An arched brick ground floor, and cream floors above with their windows in groups. `skip` is stretches to leave bare."""
    if w.long < 1.2:
        return
    w.bar(0, w.long, z + BASE - .34, z + BASE, "lintel", .1)
    for s, count in groups(w.long, pitch, full):
        half = count * .31
        if any(a - half < s < b + half for a, b in skip):
            continue
        if count > 1:
            arched(w, s, z + 1.0, count * .62 + .1, 1.55, count=count)
        for k in range(floors):
            lights(w, s, z + BASE + k * STOREY + .95, count)


def coolers(ring, z, count, d=1.4):
    """Air conditioners in rows behind the parapet."""
    inner = walls(inset(ring, d))
    long = [w for w in inner if w.long > 6]
    total = sum(w.long for w in long)
    for w in long:
        n = round(count * w.long / total)
        start = rng.uniform(.5, max(.6, w.long - n * 1.15 - 1))
        for k in range(min(n, int((w.long - 1) / 1.15))):
            p = w.at(start + k * 1.15, 0)
            turn = math.atan2(w.way.y, w.way.x)
            box(p.x, p.y, z + .25, .95, .38, 1.0, "white", turn)
            q = p + w.out * .2
            face = [q + w.way * (.32 * math.cos(t)) + Vector((0, 0, z + .75 + .32 * math.sin(t))) for t in (j / 8 * math.tau for j in range(8))]
            thing(face, [list(range(8))], "dark")


def steps(w, s, half, z, top, count=5, stuff="walk", tread=.36):
    """Steps down from a door in a wall, with a ramp for people to walk on."""
    for k in range(count):
        w.bar(s - half, s + half, z - .6, z + (top - z) * (count - k) / count, stuff, tread * (k + 1))
    d = tread * count
    ramp = [w.at(s - half, top), w.at(s + half, top), w.at(s + half, z, d + .2), w.at(s - half, z, d + .2)]
    floor(ramp, [[0, 1, 2, 3]])


def outside(w, s, off=2.0):
    p = w.at(s, 0, off)
    return bed(p.x, p.y)


def stair_tower(w, s0, s1, z, top, floors, name=None):
    """The brick stair of a faculty block: a rounded glass bay, small square windows, and the door below."""
    w.bar(s0, s1, z - 2, top, "brick", .7, back=5.5)
    w.bar(s0 - .08, s1 + .08, top, top + .18, "trim", .8, back=5.6)
    mid = s0 + (s1 - s0) * .42
    a, b = z + BASE + 1.6, top - 1.7
    n = 6
    ring = [(mid - 1.25 * math.cos(t), .7 + 1.0 * math.sin(t)) for t in (k / n * math.pi for k in range(n + 1))]
    rows = round((b - a) / 1.7)
    for (p, d), (q, e) in zip(ring, ring[1:]):
        face = [w.at(p, a, d), w.at(q, a, e), w.at(q, b, e), w.at(p, b, d)]
        thing(face, [[0, 1, 2, 3]], "glass", uv=[(0, 0), (.34, 0), (.34, rows / 2), (0, rows / 2)])
    for low_, high_, grow in ((a - .5, a, .18), (b, b + .9, .12)):  # the sill it rests on, and its head
        edge = [(mid + (p - mid) * (1 + grow), d + grow) for p, d in ring]
        m = len(edge)
        verts = [w.at(p, h, d) for h in (low_, high_) for p, d in edge]
        thing(verts, [[i, i + 1, m + i + 1, m + i] for i in range(m - 1)] + [list(range(m))[::-1], list(range(m, 2 * m))], "brick")
    w.panel(mid - .9, mid + .9, z + 2.7, a - .5, "glass", .74, across=.7, up=1)
    w.panel(mid - 1.1, mid + 1.1, z, z + 2.5, "glass", .74, across=1, up=.5)
    for k in range(floors + 1):
        for j in (0, .55):
            y = z + BASE + (k + j) * STOREY + .3
            if y < top - 2:
                w.panel(s1 - 1.5, s1 - 1.05, y, y + .5, "dark", .73)
    w.bar(mid - 1.7, mid + 1.7, z + 2.6, z + 2.85, "trim", 2.2)
    steps(w, mid, 1.7, outside(w, mid, 3), z, 4)
    if name:
        spot = s0 - 3 if s0 > 5 else s1 + 3
        lettering(name, .62, lambda u, v: w.at(spot + u, z + BASE + floors * STOREY + .1 + v, .06), "gold")


def penthouse(x, y, w, d, z, h, turn, stuff="cream", cap="trim"):
    slab(turned(x, y, w, d, turn), z, z + h, "roof", sides=stuff)
    slab(turned(x, y, w + .3, d + .3, turn), z + h, z + h + .14, "roof", sides=cap)


def ring_of(i, d=0.0):
    ring = [tuple(p) for p in AREAS[i]["ring"]]
    return inset(ring, d) if d else ring


# --- the blocks ------------------------------------------------------------------------------

def faculty(i, name, centre, white):
    """Five floors, with a brick stair tower in the middle of two sides."""
    ring = ring_of(i)
    z = high(ring) + .15
    foot, floors = low(ring) - 1.5, 4
    top = z + BASE + floors * STOREY + .9
    shell(ring, foot, [(z + BASE, "brick"), (top, "cream")])
    x, y = centre
    turn = math.atan2(14.0, -21.6)  # along the long sides
    across = Vector((math.cos(turn + math.pi / 2), math.sin(turn + math.pi / 2)))  # towards the lawn or away
    faces = walls(ring)
    way = Vector((-.83, .555))  # north-west, over the lawn
    for w in faces:
        look = w.out.xy.dot(way)
        if w.long > 9 and abs(look) > .9:
            s0 = w.long * .5 - 3.9
            stair_tower(w, s0, s0 + 7.4, z, top + 3.4, floors, name if look > 0 else None)
            front(w, z, floors, 3.4, 2, skip=[(s0 - .4, s0 + 7.8)])
        else:
            front(w, z, floors, 2.9, 2)
    deck = top - .8
    penthouse(x, y, 15, 11, deck, 3.0, turn)
    slab(turned(x, y, 13.6, 10, turn), deck + 3.1, deck + 3.4, "white" if white else "dark", sides="steel")
    p = Vector((x, y)) - across * 9
    penthouse(p.x, p.y, 8, 6, deck, 2.4, turn)
    coolers(ring, deck, 34)
    coolers(ring, deck, 14, 3.0)


def balconies(w, s0, s1, z, floors):
    """Open galleries in a brick frame."""
    top = z + BASE + floors * STOREY + .9
    for a, b in ((s0, s0 + .9), (s1 - .9, s1)):
        w.bar(a, b, z - 2, top + .2, "brick", 2.3, walk=True)
    w.bar(s0, s1, top - 1.5, top + .2, "brick", 2.3)
    for k in range(floors + 1):
        y = z + (BASE + (k - 1) * STOREY if k else 0)
        w.bar(s0 + .9, s1 - .9, y - .35 if k else z - 2, y, "trim", 2.2)
        w.panel(s0 + 1.6, s0 + 3.2, y, y + 2.3, "bronze", .05)
        w.panel(s0 + 3.6, s1 - 1.4, y + .9, y + 2.4, "window", .05, across=4)
        if k:
            for h in (.25, .55, .85, 1.1):
                pipe(w.at(s0 + .9, y + h, 2.1), w.at(s1 - .9, y + h, 2.1), .035, "steel", 4)


def entrance_tower(w, s0, s1, z, top, name=None, arch=False):
    """A brick tower with a tall gridded window over the way in."""
    w.bar(s0, s1, z - 2, top, "brick", .8, back=5)
    w.bar(s0 - .08, s1 + .08, top, top + .18, "trim", .9, back=5.1)
    mid, half = (s0 + s1) / 2, min(1.9, (s1 - s0) * .29)
    a, b = z + BASE + 1.2, z + BASE + 2 * STOREY + .9
    w.panel(mid - half, mid + half, a, b, "glass", .84, across=1.4, up=2.5)
    if arch:
        w.shape([(mid + half * math.cos(t), b + half * .7 * math.sin(t)) for t in (k / 8 * math.pi for k in range(9))], "dark", .84)
    w.panel(mid - half, mid + half, z, z + 3.6, "glass", .84, across=1.4, up=1.3)
    for e in (-1, 1):
        w.bar(mid + e * (half + .2) - .18, mid + e * (half + .2) + .18, z, z + BASE, "trim", .95)
    w.bar(mid - half - .5, mid + half + .5, z + 3.7, z + BASE + .1, "trim", 1.9)
    steps(w, mid, half + .6, outside(w, mid, 3), z, 5)
    if name:
        lettering(name, .55, lambda u, v: w.at(mid + u, top - 1.3 + v, .86), "gold")


def academic_two():
    ring = ring_of(407172475)
    z = high(ring) + .1
    foot, floors = low(ring) - 1.5, 3
    top = z + BASE + floors * STOREY + .9
    shell(ring, foot, [(z + BASE, "brick"), (top, "cream")])
    faces = walls(ring)
    gallery, porch = nearest(faces, -22, 35), nearest(faces, -39, 15)
    for w in faces:
        if w is gallery:
            balconies(w, 1, 8.6, z, floors)
            front(w, z, floors, skip=[(0, 9.4)])
        elif w is porch:
            entrance_tower(w, .3, 7.2, z, top + 2.2, "ACADEMIC BLOCK II")
            front(w, z, floors, skip=[(0, 7.6)])
        else:
            front(w, z, floors)
    deck, turn = top - .8, math.atan2(30, 18)
    for x, y, a, b, stuff in ((-29, 8, 11, 8, "brick"), (3, 33, 10, 7, "cream"), (-12, 33, 7, 6, "cream"), (-14, -14, 9, 7, "cream"), (-2, -6, 6, 5, "cream")):
        penthouse(x, y, a, b, deck, 2.6, turn, stuff)
    coolers(ring, deck, 46)


def academic_one():
    ring = [p for p in ring_of(407172480) if not (p[0] < 25.6 and 142 < p[1] < 152)]
    z = high(ring) + .1
    foot, floors = low(ring) - 1.5, 3
    top = z + BASE + floors * STOREY + .9
    shell(ring, foot, [(z + BASE, "brick"), (top, "cream")])
    faces = walls(ring)
    door = nearest(faces, 25, 126.3)
    for w in faces:
        if w is door:
            entrance_tower(w, .2, w.long - .2, z, top + 2, "ACADEMIC BLOCK I", arch=True)
        else:
            front(w, z, floors)
    # Rounded balconies, one over another.
    x, y, r = 26.2, 147.2, 2.9
    half = lambda r: circle(x, y, r, 10, math.pi * .5, math.pi)
    for k in range(1, floors + 1):
        h = z + BASE + (k - 1) * STOREY
        slab(half(r), h - .3, h, "trim")
        ring_ = half(r)
        inner = half(r - .15)
        n = len(ring_)
        verts = [(*p, h + e) for e in (0, 1.05) for p in ring_] + [(*p, h + e) for e in (0, 1.05) for p in inner]
        thing(verts, [[i, i + 1, n + i + 1, n + i] for i in range(n - 1)] + [[2 * n + i, 2 * n + i + 1, 3 * n + i + 1, 3 * n + i] for i in range(n - 1)]
              + [[n + i, n + i + 1, 3 * n + i + 1, 3 * n + i] for i in range(n - 1)], "cream")
    slab(half(r + .1), top - 1.4, top - .3, "cream")
    slab(half(r - .1), foot, z + .2, "brick", walk=True)
    for t in (2.2, 4.1):
        px, py = x + 2.4 * math.cos(t), y + 2.4 * math.sin(t)
        turn_shape(px, py, [(.2, z), (.2, top - 1.4)], "trim", 8)
    deck = top - .8
    for x, y, a, b, t in ((42, 146, 9, 7, 1.7), (24, 112, 9, 7, -.6), (38, 95, 8, 6, 1.2), (43, 125, 7, 6, 1.4)):
        penthouse(x, y, a, b, deck, 2.6, t)
    coolers(ring, deck, 40)
    for i in (1586080506, 1586088534):  # panels on racks
        c, way, long, short = frame(ring_of(i))
        side = Vector((-way.y, way.x))
        for t in spread(-short / 2 + 2, short / 2 - 2, 5):
            for s in spread(-long / 2 + 3, long / 2 - 3, 6.4):
                p = c + way * s + side * t
                if all(inside(ring, *q) for q in turned(p.x, p.y, 6.6, 4, math.atan2(way.y, way.x))):
                    drape(turned(p.x, p.y, 6, 3.4, math.atan2(way.y, way.x)), "solar", lambda x, y, p=p: deck + 1.5 - (y - p.y) * .3, step=20)
                    for e in (-2.6, 2.6):
                        q = p + way * e
                        pipe((*q, deck), (*q, deck + 1.5), .05, "steel", 4)


def physics():
    """All brick, with a hollow curved front and a tall plain tower."""
    curve = Arc((-13.6, 85.6), (-12.0, 83), (-12.5, 80.3))
    ring = ring_of(407172479)
    hollow = [i for i, (x, y) in enumerate(ring) if x < -11.5 and 80.2 < y < 86.2]
    ring = ring[:hollow[0]] + curve.points(1.4) + ring[hollow[-1] + 1:]
    z = high(ring) + .1
    foot, floors, tall = low(ring) - 1.5, 4, 3.6
    top = z + floors * tall + 1.0
    shell(ring, foot, [(top, "brick")])
    faces = walls(ring)
    for w in faces:
        near = w.at(w.long / 2, 0)
        if near.x < -11.5 and 71 < near.y < 85.8 or w.long < 1.6:
            continue
        for s, count in groups(w.long, 3.3, 2):
            for k in range(floors):
                lights(w, s, z + k * tall + 1.0, count, .72, 1.5, head="trim", sill="trim")
    curve.panel(.5, curve.long - .3, z, z + 6.4, "green window", .04, across=4, up=4)
    curve.bar(.3, curve.long - .1, z + 6.4, z + 6.8, "trim", .5)
    for k in (2, 3):
        lights(curve, curve.long / 2, z + k * tall + .9, 5, .7, 1.3, head="trim", sill="trim")
    steps(curve, curve.long / 2, 2.3, outside(curve, curve.long / 2, 3), z, 5)
    # The tower stands in front of the south-west corner.
    slab(turned(-11.6, 75.6, 6.2, 7.6, .02), foot, top + 3.6, "roof", sides="brick", walk=True)
    slab(turned(-11.6, 75.6, 6.4, 7.8, .02), top + 3.6, top + 3.8, "roof", sides="trim")
    west = Wall((-14.72, 79.4), (-14.72, 71.8))
    west.panel(1.0, 1.35, z + 2, top + 2.4, "dark", .02)
    lettering("DEPARTMENT OF PHYSICS", .42, lambda u, v: west.at(4.5 + u, top + 2.2 + v, .04), "gold")
    penthouse(2, 82, 8, 6, top - .8, 2.4, 1.0, "brick")
    coolers(ring, top - .8, 16)


def library():
    """The Junaid Zaidi Library: a bow of brick behind a tall frame with a clock."""
    old = AREAS[263826933]["ring"]
    east, middle, north = (Arc((-104.5, -92.3), (-107.3, -82.0), (-114.9, -70.6)), Arc((-114.9, -70.6), (-123.3, -61.6), (-135.4, -56.6)),
                           Arc((-135.4, -56.6), (-147.5, -54.2), (-159.4, -56.4)))
    back = [tuple(p) for p in old if p[0] < -156 and p[1] < -57 or p[1] < -78 and not (p[0] > -114)]
    ring = east.points() + middle.points()[1:] + north.points()[1:] + back
    z = high(ring) + .5
    foot, tall, floors = low(ring) - 1.6, 3.7, 3
    top = z + floors * tall + 1.4
    shell(ring, foot, [(top, "brick")])
    for w in (east, north):
        for s in spread(2, w.long - 1.2, 3.1):
            for k in range(floors):
                lights(w, s, z + k * tall + 1.15, 2, .8, 1.55, head="trim", sill="trim")
            w.panel(s - .6, s + .6, z - .55, z - .1, "dark")
    front_edges = set(east.points() + middle.points() + north.points())
    for w in walls(ring):
        if tuple(w.a.xy) in front_edges and tuple(w.b.xy) in front_edges:
            continue
        for s, _ in groups(w.long, 3.4, 2):
            for k in range(floors):
                lights(w, s, z + k * tall + 1.15, 2, .8, 1.55, head="trim", sill="trim")

    w, long, crown = middle, middle.long, top + 4.0
    w.bar(0, long, foot, crown - .4, "panel", .7, back=7, walk=True)
    for a, b in ((0, 2.7), (long - 2.7, long)):
        w.bar(a, b, foot, crown, "brick", 2.0, back=7.4, walk=True)
    w.bar(2.7, long - 2.7, crown - 1.7, crown, "brick", 2.0, back=7.4)
    w.bar(2.7, long - 2.7, crown - 2.1, crown - 1.7, "panel", 1.7)
    w.bar(-.12, long + .12, crown, crown + .2, "trim", 2.15, back=7.5)
    w.bar(.2, long - .2, crown + .2, crown + .22, "roof", 1.8, back=7.2)
    n = 5
    step = (long - 5.8) / n
    for i in range(n):
        s = 2.9 + step * (i + .5)
        for k in range(floors):
            if i == 2 and k < 2:
                continue
            w.panel(s - 1.25, s + 1.25, z + k * tall + .5, z + k * tall + 2.9, "glass", .74, across=1, up=1)
        if i != 2:
            w.panel(s - 1.15, s + 1.15, z + 12.1, z + 14.0, "glass", .74, across=.67, up=1)
            w.panel(s - .45, s + .45, z + 12.6, z + 13.4, "white", .77)
    for i in range(n + 1):  # joints between the panels
        s = 2.9 + step * i
        w.bar(s - .05, s + .05, z, crown - 2.1, "bronze", .73)
    # The name, and the clock over it.
    mid = long / 2
    w.bar(mid - 6.8, mid + 6.8, z + 10.75, z + 11.85, "bronze", .85)
    lettering("JUNAID ZAIDI LIBRARY", .95, lambda u, v: w.at(mid + u, z + 10.98 + v, .9), "trim")
    w.bar(mid - 1.2, mid + 1.2, z + 12.0, z + 14.3, "dark", .85)
    for k in range(12):
        t = k / 12 * math.tau
        r0, r1 = (.72, .98) if k % 3 else (.62, 1.0)
        c, e = math.cos(t), math.sin(t)
        hw = .045
        w.shape([(mid + c * r - e * o, z + 13.15 + e * r + c * o) for r, o in ((r0, -hw), (r1, -hw), (r1, hw), (r0, hw))], "white", .88)
    for t, r, hw in ((math.radians(152), .5, .05), (math.radians(-60), .8, .035)):
        c, e = math.cos(t), math.sin(t)
        w.shape([(mid + c * a - e * o, z + 13.15 + e * a + c * o) for a, o in ((-.1, -hw), (r, -hw), (r, hw), (-.1, hw))], "white", .89)
    # The brick doorway, two floors high.
    for e in (-1, 1):
        w.bar(mid + e * 2.05 - .75, mid + e * 2.05 + .75, foot, z + 7.4, "brick", 2.6, walk=True)
    w.bar(mid - 2.8, mid + 2.8, z + 6.4, z + 7.4, "brick", 2.6)
    w.bar(mid - 3.1, mid + 3.1, z + 7.4, z + 7.65, "trim", 2.9)
    w.panel(mid - 1.3, mid + 1.3, z, z + 6.4, "glass", 1.0, across=1, up=2.5)

    # Half-round steps, over the plaza.
    c = w.at(mid, 0, 2.4)
    ground = bed(c.x, c.y) + .08
    look = math.atan2(*(w.at(mid, 0, 1) - w.at(mid, 0)).yx)
    count = 5
    for k in range(count):
        r = 6.4 - k * .42
        slab(circle(c.x, c.y, r, 18, look - math.pi / 2, math.pi), ground - .6, ground + (z - ground) * (k + 1) / count, "panel" if k % 2 else "trim")
    outer, inner = circle(c.x, c.y, 6.7, 18, look - math.pi / 2, math.pi), circle(c.x, c.y, 4.6, 18, look - math.pi / 2, math.pi)
    m = len(outer)
    floor([(*p, ground) for p in outer] + [(*p, z) for p in inner], [[i, i + 1, m + i + 1, m + i] for i in range(m - 1)])
    floor([(*p, z) for p in inner], [list(range(m))])
    gap = [w.at(mid - 1.4, z, .6), w.at(mid + 1.4, z, .6), w.at(mid + 1.4, z, 2.8), w.at(mid - 1.4, z, 2.8)]
    floor(gap, [[0, 1, 2, 3]])
    thing(gap, [[0, 1, 2, 3]], "panel")
    # A long ramp with a rail beside them, along the north wing.
    for k, (a, b) in enumerate(zip(spread(1, 15, 3.5), spread(1, 15, 3.5)[1:])):
        h = z - .1 - (k + .5) / 4 * (z - ground) * .8
        north.bar(a, b, foot, h, "panel", 2.0, walk=True)
        for e in (.5, 1.0):
            pipe(north.at(a, h + e, 1.9), north.at(b, h + e, 1.9), .03, "iron", 4)

    deck = top - .8
    slab(turned(-140, -66, 10, 7, .1), deck, deck + 2.6, "roof", sides="brick")
    slab(turned(-116.5, -82, 7, 6, 1.0), deck, deck + 2.6, "roof", sides="brick")
    for x, y, t in ((-148, -64, .05), (-152, -68, .05), (-112, -88, 1.2)):  # sloping racks of panels
        drape(turned(x, y, 6.5, 3.4, t), "solar", lambda px, py, x=x, y=y: deck + 1.3 + (py - y) * .35, step=20)
        for e in (-2.5, 2.5):
            pipe((x + e, y, deck), (x + e, y, deck + 1.25), .05, "steel", 4)
    coolers(ring, deck, 30, 2.2)

    # The pink plaza, its low wall, and the flags.
    edge = [(-146.5, -53.2), (-142, -48.6), (-136, -45.6), (-129.5, -44.4), (-122.5, -44.8), (-115.5, -48.0), (-110.8, -53.6), (-108.6, -60.5), (-108.4, -67), (-109.6, -73.4)]
    bay = [tuple(east.at(s, 0, -.2).xy) for s in spread(16, east.long, 3)] + middle.points() + [tuple(north.at(s, 0, -.2).xy) for s in spread(0, 11, 3)]
    drape(edge[::-1] + bay, "paving", step=5)
    for a, b in zip(edge, edge[1:]):
        if a == (-122.5, -44.8):
            continue  # the way in, by the round steps
        strip([a, b], .4, .55, "rust")
    x, y = -118.6, -46.2
    for k, r in enumerate((3.9, 3.2, 2.5)):
        slab(circle(x, y, r, 20), bed(x, y) - .5, bed(x, y) + .08 + .09 * k, "paving", walk=True)
    for (x, y), kind in (((-124.5, -50.5), "university"), ((-120.0, -52.3), "pakistan"), ((-116.2, -55.5), "university")):
        flag(x, y, 11 if kind == "pakistan" else 9, kind)
    for x, y in ((-131, -50), (-113, -60), (-126.5, -56)):  # tubs of flowers
        turn_shape(x, y, [(.55, bed(x, y)), (.8, bed(x, y) + .6), (0, bed(x, y) + .75)], "clay", 10)


def flag(x, y, tall, kind):
    g = bed(x, y)
    turn_shape(x, y, [(.35, g), (.35, g + .4), (.07, g + .4), (.05, g + tall)], "white", 6)
    block(*column(turned(x, y, .3, .3), g, g + 3))
    wave = lambda s: .22 * math.sin(s * 2.4)
    cloth = lambda s0, s1, z0, z1, stuff, off=0: thing(
        [(x + .06 + s, y + wave(s) + off, g + tall - 1.7 + z) for z in (z0, z1) for s in spread(s0, s1, .4)],
        [[i, i + 1, len(spread(s0, s1, .4)) + i + 1, len(spread(s0, s1, .4)) + i] for i in range(len(spread(s0, s1, .4)) - 1)], stuff)
    if kind == "pakistan":
        cloth(0, .6, 0, 1.6, "white")
        cloth(.6, 2.4, 0, 1.6, "flag")
        for off in (-.02, .02):
            s = 1.5
            moon = [(s + .42 * math.cos(t), .8 + .42 * math.sin(t)) for t in (k / 10 * 4.4 + 1.4 for k in range(11))]
            bite = [(s + .12 + .35 * math.cos(t), .87 + .35 * math.sin(t)) for t in (k / 10 * 4.0 + 1.6 for k in range(11))]
            verts = [(x + .06 + a, y + wave(a) + off, g + tall - 1.7 + b) for a, b in moon + bite]
            thing(verts, [[i, i + 1, 12 + i, 11 + i] for i in range(10)], "white")
    else:
        cloth(0, .7, 0, 1.4, "purple")  # its own colours, with a plain round badge
        cloth(.7, 2.1, 0, 1.4, "white")
        for off in (-.02, .02):
            badge = [(1.4 + .42 * math.cos(t), .7 + .42 * math.sin(t)) for t in (k / 12 * math.tau for k in range(12))]
            thing([(x + .06 + a, y + wave(a) + off, g + tall - 1.7 + b) for a, b in badge], [list(range(12))], "blue")


def academic_three():
    """Management and life sciences: piers and green glass under a sloping steel canopy."""
    ring = ring_of(1159392020)
    z = high(ring) + .1
    foot, tall, floors = low(ring) - 1.5, 3.8, 4
    top = z + floors * tall + .6
    shell(ring, foot, [(top, "peach")])
    faces = walls(ring)
    for w in faces:
        if w.long < 4:
            continue
        cuts = spread(.4, w.long - .4, 4.6)
        ends = 1 if len(cuts) > 5 else 0
        for s in cuts:
            w.bar(s - .24, s + .24, foot, top, "peach", .55)
        for k in range(1, floors):
            w.bar(0, w.long, z + k * tall - .2, z + k * tall + .08, "peach", .4)
        for i, (a, b) in enumerate(zip(cuts, cuts[1:])):
            for k in range(floors):
                y = z + k * tall
                if k == floors - 1 and ends <= i < len(cuts) - 1 - ends:
                    w.panel(a + .3, b - .3, y + .2, y + 3.4, "green window", .05, across=3, up=2)
                else:
                    for s in ((a * 3 + b) / 4 + .06, (a + b * 3) / 4 - .06):
                        lights(w, s, y + 1.0, 1, 1.6, 1.6, "green window", None, "trim")
        # The canopy leans out over the top floor.
        a, b = cuts[ends], cuts[-1 - ends]
        rim = [w.at(a, top + .2, -2.6), w.at(b, top + .2, -2.6), w.at(b, top + 1.5, 1.9), w.at(a, top + 1.5, 1.9)]
        thing(rim + [p - Vector((0, 0, .22)) for p in rim], [[0, 1, 2, 3], [7, 6, 5, 4], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]], "steel")
        for s in cuts[ends:len(cuts) - ends]:
            pipe(w.at(s, top - 1.0, .5), w.at(s, top + 1.2, 1.6), .06, "steel", 4)
    door = nearest(faces, 5, -230)
    mid = door.long * .5
    door.bar(mid - 4, mid + 4, foot, z + 3.9, "brick", 1.6, walk=True)
    door.panel(mid - 2.2, mid + 2.2, z, z + 3.0, "glass", 1.64, across=1.6, up=1.2)
    door.bar(mid - 4.4, mid + 4.4, z + 3.9, z + 4.25, "trim", 3.0)
    lettering("ACADEMIC BLOCK III", .5, lambda u, v: door.at(mid + u, z + 3.2 + v, 1.64), "gold")
    deck, turn = top - .8, math.atan2(34, 28)
    penthouse(-19, -236, 16, 12, deck, 2.2, turn, "peach")
    penthouse(-32, -238, 7, 6, deck, 2.6, turn, "peach")
    coolers(ring, deck, 24, 3.6)


def student_centre():
    """The students' service centre: brick fins and glass at one end, and ribbons of windows along the plaza."""
    ring = ring_of(1097694453)
    z = high(ring) + .1
    foot, tall = low(ring) - 1.5, 3.9
    top = z + 2 * tall + 1.0
    shell(ring, foot, [(z + tall, "peach"), (top, "peach")], roof="white")
    # The mapped front is broken by small steps, so it is dressed as one wall.
    w = Wall((-75.2, -155.4), (-99.8, -134.6))
    w.bar(0, w.long, foot, top, "peach", .5, back=1.5, walk=True)
    w.bar(0, 8, foot, top + 2.6, "peach", .9, back=6, walk=True)
    for s in (.35, 7.65):
        w.bar(s - .35, s + .35, foot, top + 4.4, "brick", 2.0, back=1, walk=True)
    for k in range(3):
        w.panel(.8, 7.2, z + k * tall + .25, z + k * tall + 3.0, "glass", .95, across=2.2, up=1.2)
        w.bar(.7, 7.3, z + k * tall + 3.0, z + k * tall + 3.9, "bronze", 1.1)
    for k in range(2):
        w.panel(8.6, w.long - .8, z + k * tall + .6, z + k * tall + 2.8, "glass", .54, across=6, up=1)
    w.bar(8.2, w.long, z + 3.1, z + 3.5, "bronze", 3.4)
    for s in spread(10, w.long - 1, 5):
        w.bar(s - .1, s + .1, bed(-88, -142) - .5, z + 3.1, "bronze", 3.3, back=-3.1)
    lettering("STUDENT SERVICE CENTER", .62, lambda u, v: w.at(w.long / 2 + 4 + u, z + 6.9 + v, .54), "bronze")
    for w in walls(ring):
        if w.long > 8 and not (w.out.x > .4 and w.out.y > .4):
            for s, _ in groups(w.long, 4.6, 4):
                arched(w, s, z + .7, 2.6, 1.9, count=4, rise=.8)
                lights(w, s, z + tall + 1.0, 4)
    penthouse(-108, -172, 8, 6, top - .8, 2.6, .9, "peach")
    # Raised beds on the plaza before it.
    for i in (1585559639, 1585560119, 1585560120):
        strip(LINES[i]["points"], .35, .5, "brick")


def cafe():
    """The old cafeteria: a stepped brick wall with three arches, under a roof on yellow posts."""
    ring = ring_of(1159392034)
    z = high(ring) + .05
    foot = low(ring) - 1
    shell(ring, foot, [(z + 3.4, "brick")], lip=.3, roof="sheet")
    w = max(walls(ring), key=lambda w: w.out.x - w.out.y * .3 if w.long > 8 else -9)
    mid = w.long / 2
    for a, b, h in ((0, w.long, 3.4), (mid - w.long * .36, mid + w.long * .36, 4.2), (mid - 3.4, mid + 3.4, 5.0)):
        w.bar(a, b, foot, z + h, "brick", .35)
    for s, half in ((mid, 2.3), (mid - w.long * .3, 1.3), (mid + w.long * .3, 1.3)):
        spring = z + (1.9 if half > 2 else 2.0)
        w.shape([(s - half, z), (s + half, z), *[(s + half * math.cos(t), spring + half * .62 * math.sin(t)) for t in (k / 10 * math.pi for k in range(11))]], "dark", .4)
        for k in range(3):
            w.bar(s - half * .5 + k * half * .5 - .04, s - half * .5 + k * half * .5 + .04, z, spring + half * .5, "gold", .45)
    shade = ring_of(1585856232)
    drape(shade, "sheet", lambda x, y: z + 4.2, step=8)
    for x, y in shade:
        turn_shape(x, y, [(.07, bed(x, y)), (.07, z + 4.2)], "gold", 5)


def mosque():
    ring = ring_of(764428279)
    z = high(ring) + .5
    foot, top = low(ring) - 1.2, z + 7.0
    hall = [(-25.2, 226.4), (-11.7, 207.1), (6.9, 220.1), (-5.6, 238.0), (-12.6, 235.2)]
    wing = [(-14.4, 238.2), (-12.6, 235.2), (-5.6, 238.0), (5.4, 245.6), (2.3, 249.8)]
    shell(hall, foot, [(z + 1.2, "brick"), (top, "salmon")], lip=.5, cap="white")
    shell(wing, foot, [(z + .6, "brick"), (z + 5.2, "salmon")], lip=.5, cap="white")
    for w in walls(hall):
        w.bar(0, w.long, top - .75, top - .5, "rust", .05)
        w.panel(0, w.long, z + 3.7, z + 4.1, "pattern", .03, across=round(w.long / .8), up=.5)

    def pointed(w, s, half, sill, spring, stuff, off, ends=8):
        """A pointed arch: each side is part of a wider circle."""
        r = half * 1.5
        reach = math.acos((r - half) / r)
        side = [(half - r + r * math.cos(t), spring + r * math.sin(t)) for t in (reach * k / ends for k in range(ends + 1))]
        w.shape([(s - half, sill), (s + half, sill), *[(s + a, b) for a, b in side], *[(s - a, b) for a, b in side[-2::-1]]], stuff, off)

    south, east = Wall(hall[1], hall[2]), Wall(hall[2], hall[3])
    pointed(south, 6.6, 1.55, z + .8, z + 2.9, "rust", .05)
    pointed(south, 6.6, 1.3, z + .95, z + 2.9, "dark", .08)
    for k in (-1, 0, 1):
        south.bar(6.6 + k * .65 - .03, 6.6 + k * .65 + .03, z + .95, z + 4.2, "bronze", .11)
    south.bar(16.2, south.long + .4, foot, z + 5.2, "salmon", 1.2, back=1, walk=True)
    south.bar(16.2, south.long + .4, foot, z + 1.2, "brick", 1.25, back=1)
    south.bar(16.1, south.long + .5, z + 5.2, z + 5.35, "white", 1.3, back=1)
    south.panel(16.2, south.long, z + 3.7, z + 4.1, "pattern", 1.24, across=8, up=.5)
    south.panel(14.1, 15.5, z, z + 2.3, "bronze", .06)
    steps(south, 14.8, 1.2, outside(south, 14.8, 3), z, 5, "white")
    for s in (2, 4, 9.5, 11.5):  # low windows to the basement
        south.panel(s - .7, s + .7, z + .3, z + .85, "dark", .04)
    # Two folded white arches over the doors.
    for s in (8.2, 12.6):
        p = [(s - 2.2, z), (s + 2.2, z), (s + 2.2, z + 3.4), (s, z + 5.4), (s - 2.2, z + 3.4)]
        verts = [east.at(a, b, d) for d in (2.6, 0) for a, b in p]
        thing(verts, [[0, 1, 2, 3, 4], [1, 6, 7, 2], [2, 7, 8, 3], [3, 8, 9, 4], [4, 9, 5, 0]], "white")
        pointed(east, s, 1.45, z, z + 1.9, "dark", 2.64)
        for e in (-1, 1):
            east.bar(s + e * 2.0 - .2, s + e * 2.0 + .2, foot, z + 3.2, "white", 2.6, walk=True)
    for s in (3, 17.5):
        pointed(east, s, .7, z + 2.0, z + 3.0, "dark", .05)
    long_wing = Wall(wing[2], wing[3])
    long_wing.panel(4, 5.3, z, z + 2.3, "bronze", .05)
    long_wing.panel(8, 10.5, z + 2.6, z + 3.4, "pattern", .05, across=3, up=1)

    # The dome, low over the hall, with small lights round its foot.
    x, y, r = -9.4, 222.4, 6.2
    turn_shape(x, y, [(r + .25, top - .5), (r + .25, top + .3), (r, top + .3)], "salmon", 28, smooth=False)
    turn_shape(x, y, [(r * math.cos(t), top + .3 + 2.6 * math.sin(t)) for t in (k / 7 * math.pi / 2 for k in range(8))], "salmon", 28)
    for k in range(18):
        t = k / 18 * math.tau
        box(x + (r - .25) * math.cos(t), y + (r - .25) * math.sin(t), top + .3, .5, .35, .75, "white", t + math.pi / 2)
    # The minaret.
    x, y, h, turn = -7.4, 239.2, z + 18.5, math.atan2(13, 18.6)
    slab(turned(x, y, 2.6, 2.6, turn), foot, h, "rust", walk=True)
    for w in walls(turned(x, y, 2.6, 2.6, turn)):
        w.panel(.55, 2.05, z + 1.5, h - .8, "pattern", .04, across=2, up=20)
    slab(turned(x, y, 3.0, 3.0, turn), h, h + .25, "rust")
    for w in walls(turned(x, y, 2.4, 2.4, turn)):
        for s in (.25, 2.15):
            w.bar(s - .25, s + .25, h + .25, h + 2.2, "rust", 0, back=.45)
        w.shape([(0, h + 1.5), *[(1.2 - .7 * math.cos(t), h + 1.5 + .6 * math.sin(t)) for t in (k / 6 * math.pi for k in range(7))], (2.4, h + 1.5), (2.4, h + 2.6), (0, h + 2.6)], "rust", 0)
    turn_shape(x, y, [(1.35, h + 2.5), (1.2, h + 3.0), (.7, h + 3.5), (0, h + 3.8)], "rust", 12)
    pipe((x, y, h + 3.6), (x, y, h + 4.6), .05, "steel")
    moon = [(.42 * math.cos(t), .42 * math.sin(t)) for t in (k / 12 * 5.0 + 2.2 for k in range(13))]
    bite = [(.34 * math.cos(t) + .06, .34 * math.sin(t) + .1) for t in (k / 12 * 4.7 + 2.35 for k in range(13))]
    c, s = math.cos(turn), math.sin(turn)
    thing([(x + a * c, y + a * s, h + 5.0 + b) for a, b in moon + bite], [[i, i + 1, 14 + i, 13 + i] for i in range(12)], "steel")

    # The court where people take off their shoes, and its lamps.
    court = [(8.2, 219.2), (19.2, 229.4), (12.2, 239.8), (5.6, 249.8), (4.2, 245.6), (-4.6, 238.4)]
    verts = [(px, py, max(z - .25, bed(px, py) + .08)) for px, py in court]
    drape(court, "paving", lambda x, y: max(z - .2, bed(x, y) + .08), step=20, walk=True)
    for (ax, ay, az), (bx, by, bz) in zip(verts, verts[1:4]):
        wall = Wall((ax, ay), (bx, by))
        gap = [(0, wall.long * .4), (wall.long * .6, wall.long)] if (ax, ay) == court[1] else [(0, wall.long)]
        for a, b in gap:
            wall.bar(a, b, foot, z + .3, "stone", .4, walk=True)
        for s in spread(.4, wall.long - .4, 5):
            p = wall.at(s, 0, .2)
            turn_shape(p.x, p.y, [(.16, foot), (.16, z + 1.7), (.24, z + 1.7), (.24, z + 1.85)], "salmon", 8)
            turn_shape(p.x, p.y, [(0, z + 1.85), (.24, z + 2.0), (.28, z + 2.15), (.2, z + 2.35), (0, z + 2.42)], "white", 8)
        if len(gap) == 2:
            steps(wall, wall.long / 2, wall.long * .1, outside(wall, wall.long / 2, 2), z - .2, 4, "white")


def halls():
    """The plainer buildings: two floors of windows, or long sheds with metal roofs."""
    for i, name in ((1097694462, "SSBC"), (1097694463, None)):
        ring = ring_of(i)
        z = high(ring) + .1
        foot, top = low(ring) - 1, z + 8.2
        shell(ring, foot, [(z + 1.1 if not name else z + 3.4, "brick"), (top, "peach")])
        for w in walls(ring):
            for s, _ in groups(w.long, 3.6, 3):
                for k in range(2):
                    lights(w, s, z + k * 3.8 + 1.0, 1, 1.7, 1.6, "green window", "trim", "trim")
        if name:
            w = nearest(walls(ring), 69, -223)
            w.bar(.5, 4.6, foot, z + 5.2, "brick", .5)
            lettering(name, .8, lambda u, v: w.at(2.5 + u, z + 4.1 + v, .55), "gold")
            w.bar(5.4, 10.4, z + 3.2, z + 3.6, "peach", 3.4)
            for s in (5.7, 10.1):
                w.bar(s - .2, s + .2, foot, z + 3.2, "peach", 3.3, back=-2.9, walk=True)
            w.panel(6.6, 9.2, z, z + 2.8, "glass", .06, across=1.2, up=1.2)
        coolers(ring, top - .8, 14)

    for i, tall, wall in ((1097694478, 3.6, "peach"), (1540312613, 5.2, "concrete")):
        ring = ring_of(i)
        z = high(ring) + .1
        shell(ring, low(ring) - 1, [(z + tall, wall)], lip=.1)
        gable(ring, z + tall, 1.5, "sheet")
        for w in walls(ring):
            if w.long > 14:
                for s in spread(2, w.long - 2, 4.0):
                    lights(w, s, z + 1.2, 2, .8, 1.3, head="trim", sill="trim")
                w.panel(w.long / 2 - 1, w.long / 2 + 1, z, z + 2.5, "bronze", .06)


def gable(ring, z, rise, stuff, over=.6):
    """A low pitched roof on the rectangle round a shape."""
    c, along, long, short = frame(ring)
    side = Vector((-along.y, along.x))
    p = lambda a, b, h: (*(c + along * a + side * b), h)
    a, b = long / 2 + over, short / 2 + over
    thing([p(-a, -b, z - .1), p(a, -b, z - .1), p(a, 0, z + rise), p(-a, 0, z + rise), p(-a, b, z - .1), p(a, b, z - .1)], [[0, 1, 2, 3], [3, 2, 5, 4]], stuff)
    thing([p(e * long / 2, q, h) for e in (-1, 1) for q, h in ((-short / 2, z), (short / 2, z), (0, z + rise))], [[0, 1, 2], [3, 4, 5]], "concrete")


def frame(ring):
    """The rectangle round a shape, along its longest side: its middle, the way it lies, its length and its width."""
    best = None
    for a, b in zip(ring, ring[1:] + ring[:1]):
        way = (Vector(b) - Vector(a))
        if way.length < 1:
            continue
        way.normalize()
        side = Vector((-way.y, way.x))
        s, t = [Vector(p).dot(way) for p in ring], [Vector(p).dot(side) for p in ring]
        size = (max(s) - min(s)) * (max(t) - min(t))
        if best is None or size < best[0]:
            best = size, way, side, s, t
    _, way, side, s, t = best
    c = way * (max(s) + min(s)) / 2 + side * (max(t) + min(t)) / 2
    long, short = max(s) - min(s), max(t) - min(t)
    return (c, way, long, short) if long >= short else (c, side, short, long)


# --- cars and shelters -------------------------------------------------------------------------------

PAINTS = ["car white"] * 5 + ["car silver"] * 3 + ["car black"] * 2 + ["car red"]


def car(x, y, turn):
    """A parked car, low and plain."""
    g = bed(x, y) + .02
    m = Matrix.Translation((x, y, g)) @ Matrix.Rotation(turn, 4, "Z")
    paint = rng.choice(PAINTS)
    small = rng.random() < .5
    long = 1.75 if small else 2.1
    body = [(-long, .3), (-long, .82), (-long * .96, .9), (long * .45, .92), (long * .97, .74), (long, .3)]
    cabin = [(-long * (.95 if small else .72), .88), (-long * (.8 if small else .42), 1.42), (long * .12, 1.44), (long * .5, .9)]
    for shape, half, top, stuff in ((body, .82, .82, paint), (cabin, .76, .62, "dark")):
        n = len(shape)
        lean = lambda h: half if h < 1.2 else top
        verts = [m @ Vector((a, e * lean(h), h)) for e in (-1, 1) for a, h in shape]
        thing(verts, [list(range(n)), list(range(n, 2 * n))[::-1], *[[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]], stuff)
    lid = [m @ Vector((a, e * .63, 1.46)) for a, e in ((cabin[1][0] - .02, -1), (cabin[2][0] + .02, -1), (cabin[2][0] + .02, 1), (cabin[1][0] - .02, 1))]
    thing(lid, [[0, 1, 2, 3]], paint)
    for a in (-long * .62, long * .62):
        for e in (-1, 1):
            wheel = [m @ Vector((a + .31 * math.cos(t), e * .84, .31 + .31 * math.sin(t))) for t in (k / 8 * math.tau for k in range(8))]
            thing(wheel, [list(range(8))], "tyre")
    block(*column([tuple((m @ Vector((a, b, 0))).xy) for a, b in ((-long, -.82), (long, -.82), (long, .82), (-long, .82))], g, g + 1.4))


def shelter(ring, stuff, low_, high_, post, full):
    """A sloping roof on posts, over a row of parked cars. `full` is how many of the places are taken."""
    c, way, long, short = frame(ring)
    side = Vector((-way.y, way.x))
    height = lambda x, y: bed(x, y) + low_ + (high_ - low_) * ((Vector((x, y)) - c).dot(side) / short + .5)
    drape(ring, stuff, height, step=8)
    roofs.append(ring)
    sides = (-short * .36, short * .36) if short > 5 else (0,)
    for t in sides:
        spots = spread(-long / 2 + .8, long / 2 - .8, 5.4)
        for s in spots:
            p = c + way * s + side * t
            box(p.x, p.y, bed(*p) - .2, .14, .14, height(*p) - bed(*p) + .15, post, math.atan2(way.y, way.x), walk=True)
        for s, e in zip(spots, spots[1:]):
            p, q = c + way * s + side * t, c + way * e + side * t
            pipe((*p, height(*p) - .12), (*q, height(*q) - .12), .06, post, 4)
    for s in spread(-long / 2 + .8, long / 2 - .8, 5.4):
        p, q = c + way * s - side * short * .46, c + way * s + side * short * .46
        pipe((*p, height(*p) - .1), (*q, height(*q) - .1), .06, post, 4)
        if short > 5:
            pipe((*p, height(*p) - .75), (*q, height(*q) - .75), .04, post, 4)
    rows = (0,) if short < 10 else (-short / 4, short / 4)
    for t in rows:
        for s in spread(-long / 2 + 1.8, long / 2 - 1.8, 2.75):
            if rng.random() < full:
                p = c + way * s + side * (t + rng.uniform(-.3, .3))
                car(p.x, p.y, math.atan2(side.y, side.x) + rng.uniform(-.04, .04) + (math.pi if rng.random() < .3 else 0))


def bus(x, y, turn):
    """One of the university's own: white, with a blue stripe."""
    g = bed(x, y)
    m = Matrix.Translation((x, y, g)) @ Matrix.Rotation(turn, 4, "Z")
    solid_ring = [tuple((m @ Vector(p)).xy) for p in ((-5.2, -1.22, 0), (5.2, -1.22, 0), (5.2, 1.22, 0), (-5.2, 1.22, 0))]
    slab(solid_ring, g + .55, g + 3.0, "car white", walk=True)
    sides = walls(solid_ring)
    for k, w in enumerate(sides):
        w.panel(0, w.long, g + 1.15, g + 1.45, "blue", .02)
        if k in (0, 2):
            for j in range(7):
                w.panel(.6 + j * 1.35, 1.8 + j * 1.35, g + 1.75, g + 2.6, "glass", .02, across=.7, up=.5)
            for a in (2.1, 8.0):
                w.shape([(a + .5 * math.cos(t), g + .5 + .5 * math.sin(t)) for t in (j / 12 * math.tau for j in range(12))], "tyre", .03)
            lettering("COMSATS", .42, lambda u, v: w.at(5.2 + u, g + .7 + v, .03), "blue")
        else:
            w.panel(.15, w.long - .15, g + 1.6, g + 2.75, "glass", .02, across=.8, up=.6)
    for e in (-.8, .8):  # the rack on its roof
        pipe(m @ Vector((-4.6, e, 3.25)), m @ Vector((3.4, e, 3.25)), .03, "steel", 4)


def shelters():
    solar = [i for i, it in AREAS.items() if it.get("generator:source") == "solar" and "building" in it]
    for i in solar:
        shelter(ring_of(i), "solar", 3.3, 5.0, "steel", .62)
    for i, stuff, post in ((1159392021, "sheet", "sage"), (1159392037, "sheet", "sage"), (1159392040, "sheet", "sage"),
                           (1586149998, "blue sheet", "steel"), (1586151394, "blue sheet", "steel"), (1586152239, "blue sheet", "steel")):
        if i in AREAS:
            shelter(ring_of(i), stuff, 2.7, 3.3, post, .7)
    for i in (1159464259, 1159464261):
        shelter(ring_of(i), "sheet", 4.0, 4.6, "steel", 0)
        c, way, long, short = frame(ring_of(i))
        side = Vector((-way.y, way.x))
        for s in spread(-long / 2 + 2, long / 2 - 2, 3.6):
            p = c + way * s
            bus(p.x, p.y, math.atan2(side.y, side.x))
    ring = ring_of(1540312606)  # the open roof by the N block
    z = high(ring) + 3.6
    gable(ring, z, 1.2, "sheet", 0)
    roofs.append(ring)
    for x, y in ring:
        box(x, y, bed(x, y) - .3, .2, .2, z - bed(x, y) + .3, "steel", walk=True)


# --- the small buildings, and the grounds ---------------------------------------------------------------------

def small():
    done = {263826933, 407172475, 407172476, 407172477, 407172479, 407172480, 764428279, 1097694453, 1097694462, 1097694463, 1159392020, 1097694478,
            1540312613, 1159392034, 1585856232, 1159392021, 1159392037, 1159392040, 1586149998, 1586151394, 1586152239, 1159464259,
            1159464261, 1540312606, 1584539381, 1586100543}
    for i, it in AREAS.items():
        kind = it.get("building")
        if not kind or i in done or it.get("generator:source") == "solar":
            continue
        ring = ring_of(i)
        c, way, long, short = frame(ring)
        z = high(ring) + .08
        foot = low(ring) - .8
        if long * short < 9 or kind in ("roof", "container") and long * short < 60:
            box(c.x, c.y, foot, long, short, z - foot + 2.5, "white", math.atan2(way.y, way.x), walk=True)
            roofs.append(ring)
            continue
        if i == 1585416065:  # the round one, brick below and cream above
            r = math.sqrt(long * short) / 2
            ring = circle(c.x, c.y, r, 24)
            shell(ring, foot, [(z + 3.4, "brick"), (z + 7.6, "cream")])
            w = nearest(walls(ring), c.x - 3, c.y - 8)
            w.panel(.1, w.long - .1, z, z + 2.6, "glass", .06, across=1, up=1.2)
            continue
        if kind == "greenhouse":
            slab(ring, foot, z + .4, "concrete", walk=True)
            slab(inset(ring, .1), z + .4, z + 2.2, "white", sides="green window")
            gable(ring, z + 2.2, 1.1, "white", .1)
            roofs.append(ring)
            continue
        if it.get("name") in ("Gate",) or kind == "guardhouse" or kind == "cabin":
            shell(ring, foot, [(z + 1, "brick"), (z + 3, "peach")], lip=.3)
        else:
            tall = 3.4 * int(float(it.get("building:levels", 1) if str(it.get("building:levels", "1")).replace(".", "").isdigit() else 1) or 1)
            wall = ("peach", "concrete", "white")[i % 3] if long * short < 260 else "peach"
            shell(ring, foot, [(z + min(tall, 10.2) + .4, wall)], lip=.4)
        for w in walls(ring):
            if w.long > 3:
                for s, _ in groups(w.long, 3.6, 2):
                    lights(w, s, z + 1.0, 2, .6, 1.2, head="trim", sill="trim")
    # Watchtowers, at the corners by the road.
    for x, y in ((39.0, 303.4), (-163.5, 77.5)):
        g = bed(x, y)
        for a, b in turned(x, y, 2.2, 2.2):
            box(a, b, g - .3, .14, .14, 5.0, "steel", walk=True)
        slab(turned(x, y, 2.6, 2.6), g + 4.6, g + 5.7, "steel")
        slab(turned(x, y, 3.4, 3.4), g + 7.2, g + 7.35, "sheet")
        for a, b in turned(x, y, 2.4, 2.4):
            pipe((a, b, g + 5.6), (a, b, g + 7.2), .05, "steel", 4)


def strip(points, wide, tall, stuff, sunk=.4, top=None, posts=None, walk=True, step=7.0):
    """A wall or hedge along a line, stepping with the ground."""
    for p, q in zip(points, points[1:]):
        w = Wall(p, q)
        if w.long < .3:
            continue
        for a, b in zip(spread(0, w.long, step), spread(0, w.long, step)[1:]):
            u, v = w.at(a, 0), w.at(b, 0)
            lo, hi = sorted((bed(u.x, u.y), bed(v.x, v.y)))
            w.bar(a, b, lo - sunk, hi + tall, stuff, wide / 2, back=wide / 2, walk=walk)
            if top:
                w.bar(a, b, hi + tall, hi + tall + .1, top, wide / 2 + .06, back=wide / 2 + .06)
            if posts:
                w.bar(a - .15, a + .15, lo - sunk, hi + tall + .25, posts, wide / 2 + .09, back=wide / 2 + .09)


def fence(points, tall=1.2, stuff="iron", gap=2.4):
    for p, q in zip(points, points[1:]):
        w = Wall(p, q)
        if w.long < .4:
            continue
        cuts = spread(0, w.long, gap)
        for a, b in zip(cuts, cuts[1:]):
            u, v = w.at(a, 0), w.at(b, 0)
            u.z, v.z = bed(u.x, u.y), bed(v.x, v.y)
            for h in (tall * .15, tall * .55, tall * .95):
                pipe(u + Vector((0, 0, h)), v + Vector((0, 0, h)), .022, stuff, 3)
            pipe(u - Vector((0, 0, .1)), u + Vector((0, 0, tall)), .035, stuff, 4)
            block(*column([tuple(w.at(s, 0, o).xy) for s, o in ((a, .04), (b, .04), (b, -.04), (a, -.04))], min(u.z, v.z) - .1, max(u.z, v.z) + tall))


def grounds():
    """Walls, gates, hedges, fences, lamps and gardens."""
    for i in (1585546347, 1586100595, 1588053700, 1540287665, 1540287666, 1588053869, 1588053871, 1588053872, 1588053702, 1588053701, 154971378):
        points = LINES[i]["points"]
        if i == 1540287665:
            points = points[:-1]
        strip(points, .2, 2.3, "concrete", top="trim", posts="concrete")
    strip(LINES[1585546345]["points"], .5, 3.6, "stone", top="trim")  # the tall one round the cricket ground
    for i in (1585842617, 1585842618, 1584883279, 1584883683):
        strip(LINES[i]["points"], .4, .9, "stone", top="trim")

    fancy = {1584424982, 1588068785, 1588068786}  # these stand in hedges
    for i, it in LINES.items():
        kind = it.get("barrier")
        if kind == "hedge" or i in fancy:
            strip(it["points"], .9, .85, "hedge", sunk=.2, step=5)
            if i in fancy:
                strip([(x, y) for x, y in it["points"]], 1.7, .4, "golden hedge", sunk=.2, walk=False, step=5)
        elif kind == "fence" and i not in (1097694468, 1585559639, 1585560119, 1585560120):
            fence(it["points"])

    # Gate 1: brick piers, a beam across each way through, and bars.
    piers = [(77.6, 272.8), (87.1, 266.5), (91.2, 263.8), (99.4, 258.5)]
    turn = math.atan2(piers[3][1] - piers[0][1], piers[3][0] - piers[0][0])
    g = max(bed(*p) for p in piers)
    for x, y in piers:
        box(x, y, bed(x, y) - .5, 1.1, 1.1, g - bed(x, y) + 5.6, "brick", turn, True)
        box(x, y, g + 5.1, 1.4, 1.4, .25, "trim", turn)
    for a, b in ((0, 1), (2, 3)):
        w = Wall(piers[a], piers[b])
        w.bar(.5, w.long - .5, g + 4.1, g + 4.9, "panel", .3, back=.3)
        pipe(w.at(1, g + .9, -1.4), w.at(3.2, g + 3.9, -1.4), .06, "rust")
        box(*w.at(1, 0, -1.4).xy, g - .3, .3, .3, 1.3, "gold", turn, True)
    w = Wall(piers[1], piers[2])
    w.bar(0, w.long, g + 4.1, g + 6.6, "panel", .4, back=.4)
    for x, y, a, b in ((157.5, 219.6, 166.9, 214.8), (125.9, -246.2, 137.3, -256.5)):  # gates 2 and 3
        for px, py in ((x, y), (a, b)):
            box(px, py, bed(px, py) - .5, .8, .8, 3.9, "brick", math.atan2(b - y, a - x), True)
        w = Wall((x, y), (a, b))
        for s, e in ((.4, 1), (w.long - .4, -1)):  # the leaves stand open
            p = w.at(s, 0, -w.long * .22)
            box(p.x, p.y, bed(p.x, p.y) + .1, .08, w.long * .42, 2.2, "steel", math.atan2(b - y, a - x), True)

    # The university's name, on a dark slab that looks towards the road.
    w = Wall((66.5, 285.6), (55.5, 294.8))
    g = max(outside(w, 0, 1), outside(w, w.long, 1))
    w.bar(0, w.long, g - 1, g + 4.2, "bronze", .9, walk=True)
    w.bar(-.6, w.long + .6, g - 1, g + .5, "brick", 1.5, walk=True)
    lettering("COMSATS University", 1.15, lambda u, v: w.at(w.long / 2 + u, g + 2.2 + v, .94), "white")
    lettering("Islamabad", .95, lambda u, v: w.at(w.long / 2 + u, g + 1.0 + v, .94), "white")
    mid = w.long / 2
    disc = lambda r, off, stuff: w.shape([(mid + r * math.cos(t), g + 5.0 + r * math.sin(t)) for t in (k / 24 * math.tau for k in range(24))], stuff, off)
    w.bar(mid - 1.2, mid + 1.2, g + 4.2, g + 5.0, "bronze", .8)
    for r, off, stuff in ((1.5, .9, "purple"), (1.18, .93, "white"), (.95, .96, "blue")):  # a plain round badge
        disc(r, off, stuff)
        disc(r, .75 - off + .9, stuff)

    # White lamps along the drives.
    for i, off in ((528461940, 4.2), (1540287689, 4.6), (1585353498, 4.6)):
        carry = 6.0
        points = LINES[i]["points"]
        for p, q in zip(points, points[1:]):
            w = Wall(p, q)
            while carry < w.long:
                at = w.at(carry, 0, off)
                g = bed(at.x, at.y)
                if not any(inside(r, at.x, at.y) for r in roofs):
                    turn_shape(at.x, at.y, [(.11, g), (.05, g + 7.4)], "white", 6)
                    tip = at - w.out * 1.7
                    pipe((at.x, at.y, g + 7.3), (tip.x, tip.y, g + 7.9), .04, "white", 4)
                    box(tip.x, tip.y, g + 7.84, .7, .26, .12, "dark", math.atan2(w.out.y, w.out.x))
                    block(*column(turned(at.x, at.y, .22, .22), g, g + 6))
                carry += 28
            carry -= w.long

    # The two round beds on the great lawn: one a cross of hedges, the other a paved place to sit.
    x, y = -176, -18
    for t in range(4):
        ring = circle(x, y, 6.6, 7, t * math.pi / 2 + .1, math.pi / 2 - .2)
        strip(ring, .8, .7, "hedge", sunk=.2, step=3)
        c, s = math.cos(t * math.pi / 2 + .1), math.sin(t * math.pi / 2 + .1)
        strip([(x + 1 * c, y + 1 * s), (x + 6.4 * c, y + 6.4 * s)], .6, .5, "hedge", sunk=.2, step=3)
    x, y = -143, 14
    strip(circle(x, y, 6.8, 22, .4, math.tau - .5), .9, .7, "hedge", sunk=.2, step=3)
    drape(turned(x, y, 8.6, 5.4, -.7), "panel", step=3, walk=True)
    for k in range(-2, 3):
        px, py = x + k * 1.5 * math.cos(-.7), y + k * 1.5 * math.sin(-.7)
        box(px, py, bed(px, py), .9, .9, .5, "trim", -.7, True)

    for i in (1543043144, 1543043146):  # fountains
        c, _, long, short = frame(ring_of(i))
        g, r = bed(*c), math.sqrt(long * short) / 1.8
        slab(circle(*c, r, 16), g - .3, g + .5, "water", sides="stone", walk=True)
        turn_shape(*c, [(.3, g + .4), (.18, g + 1.2), (.9, g + 1.45), (.95, g + 1.6), (0, g + 1.5)], "trim", 12)


def sports():
    """Courts, their lines and nets, and lights to play by."""
    def lines(c, way, long, short, extra=()):
        side = Vector((-way.y, way.x))
        def mark(a, b, p, q):
            p, q = Vector((a, b)), Vector((p, q))
            u = (q - p).normalized() * .04
            v = Vector((-u.y, u.x))
            ring = [c + way * r.x + side * r.y for r in (p - u - v, q + u - v, q + u + v, p - u + v)]
            drape([tuple(r) for r in ring], "white", lambda x, y: bed(x, y) + .1, step=8)
        a, b = long / 2, short / 2
        for e in ((-a, -b, a, -b), (a, -b, a, b), (a, b, -a, b), (-a, b, -a, -b), *extra):
            mark(*e)

    def net(c, way, half, tall, low_=0.0):
        side = Vector((-way.y, way.x))
        a, b = c - side * half, c + side * half
        for p in (a, b):
            pipe((*p, bed(*p)), (*p, bed(*p) + tall), .05, "steel")
        for h in spread(low_ + .1, tall, .22):
            pipe((*a, bed(*a) + h), (*b, bed(*b) + h), .012, "iron", 3)
        pipe((*a, bed(*a) + tall), (*b, bed(*b) + tall), .035, "white", 4)

    def hoop(p, way):
        g = bed(*p)
        pipe((*p, g), (*p, g + 2.7), .09, "steel")
        tip = p + way * 1.2
        pipe((*p, g + 2.7), (*tip, g + 3.4), .07, "steel")
        turn = math.atan2(way.y, way.x)
        box(tip.x, tip.y, g + 2.9, .06, 1.8, 1.1, "white", turn)
        ring = [(*(tip + way * .3 + Vector((.23 * math.cos(t), .23 * math.sin(t)))), g + 3.05) for t in (k / 10 * math.tau for k in range(11))]
        for u, v in zip(ring, ring[1:]):
            pipe(u, v, .02, "rust", 3)

    def lamp(x, y):
        g = bed(x, y)
        turn_shape(x, y, [(.12, g), (.07, g + 8)], "steel", 6)
        box(x, y, g + 8, 1.8, .3, .5, "dark")
        block(*column(turned(x, y, .25, .25), g, g + 6))

    # Tennis, on a red court with green markings, beside Academic Block III.
    c, way, long, short = frame(ring_of(1097694464))
    drape(ring_of(1097694464), "clay")
    a, b = min(long - 3, 23.8), min(short - 3, 11)
    side = Vector((-way.y, way.x))
    drape([tuple(c + way * p + side * q) for p, q in ((-a / 2, -b / 2), (a / 2, -b / 2), (a / 2, b / 2), (-a / 2, b / 2))], "court", lambda x, y: bed(x, y) + .08)
    lines(c, way, a, b, ((-a / 2, -b * .375, a / 2, -b * .375), (-a / 2, b * .375, a / 2, b * .375), (-a * .27, -b * .375, -a * .27, b * .375),
                         (a * .27, -b * .375, a * .27, b * .375), (-a * .27, 0, a * .27, 0)))
    net(c, way, b / 2 + .6, 1.0)
    fence([tuple(p) for p in inset(ring_of(1097694464), -.4)], 3.2, "sage", 3.6)

    c, way, long, short = frame(ring_of(1097694465))
    drape(ring_of(1097694465), "hard court")
    lines(c, way, long - 2, short - 2, ((0, -short / 2 + 1, 0, short / 2 - 1),))
    for e in (-1, 1):
        hoop(c + way * e * (long / 2 - .6), way * -e)
    c, way, long, short = frame(ring_of(1097694466))
    drape(ring_of(1097694466), "hard court")
    side = Vector((-way.y, way.x))
    for e in (-1, 1):  # two badminton courts
        m, wide = c + way * e * long / 4, min(5.6, long / 2 - 1)
        lines(m, side, min(13.4, short - 1), wide, ((-2, -wide / 2, -2, wide / 2), (2, -wide / 2, 2, wide / 2)))
        net(m, side, wide / 2 + .2, 1.55, .75)
    c, way, long, short = frame(ring_of(1097694467))
    drape(ring_of(1097694467), "sand")
    net(c, way, short / 2 - 1, 2.4, 1.3)
    c, way, long, short = frame(ring_of(1159392016))
    drape(ring_of(1159392016), "hard court")
    for e in (-1, 1):  # table tennis
        p = c + way * e * long / 4
        turn = math.atan2(way.y, way.x)
        box(p.x, p.y, bed(*p), .5, 1.0, .7, "concrete", turn, True)
        box(p.x, p.y, bed(*p) + .7, 2.7, 1.5, .08, "blue", turn)
        box(p.x, p.y, bed(*p) + .78, .03, 1.6, .15, "white", turn)

    # The cricket ground: the strip, its creases and stumps, and a rope round the field.
    c, way, long, short = frame(ring_of(1570307837))
    drape(ring_of(1570307837), "sand", lambda x, y: bed(x, y) + .05)
    for e in (-1, 1):
        p = c + way * e * 10
        g = bed(*p)
        side = Vector((-way.y, way.x))
        for k in (-1, 0, 1):
            q = p + side * k * .11
            pipe((*q, g), (*q, g + .71), .02, "trim", 4)
    field = inset(ring_of(1097694473), 5)
    for (ax, ay), (bx, by) in zip(field, field[1:] + field[:1]):
        pipe((ax, ay, bed(ax, ay) + .08), (bx, by, bed(bx, by) + .08), .07, "white", 4)

    for x, y in ((-12, -281), (22, -262), (29, -293), (0, -318), (57, -300), (37, -272)):
        lamp(x, y)
    # The arch over the way in.
    w = Wall((40.5, -262.5), (45.5, -259.2))
    g = outside(w, w.long / 2, 0)
    for s in (0, w.long):
        w.bar(s - .4, s + .4, g - .4, g + 2.9, "concrete", .4, back=.4, walk=True)
    span = lambda r: [w.at(w.long / 2 - r * math.cos(t), g + 2.6 + r * .55 * math.sin(t)) for t in (k / 12 * math.pi for k in range(13))]
    inner, outer = span(w.long / 2), span(w.long / 2 + .75)
    thing([*inner, *outer], [[i, i + 1, 14 + i, 13 + i] for i in range(12)], "white")
    lettering("SPORTS COMPLEX", .4, lambda u, v: w.at(w.long / 2 + (w.long / 2 + .18 + v) * math.sin(u / 2.75), g + 2.6 + (w.long / 2 + .18 + v) * .55 * math.cos(u / 2.75), .03), "rust")


# --- output ----------------------------------------------------------------------------------------------

def inside(ring, x, y):
    found = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            found = not found
    return found


def trees():
    """Kind, place and size of each tree that is mapped, and some in the woods that are only mapped as an area."""
    kinds = ["shade", "eucalyptus", "pine", "palm", "shrub"]  # as in src/campus.ts
    out = []
    plaza = [(-146.5, -53.2), (-129.5, -44.4), (-115.5, -48.0), (-108.4, -67), (-114, -72), (-136, -56)]
    free = lambda x, y, d: not any(inside(r, x, y) or min(math.dist((x, y), p) for p in r) < d for r in roofs) and not inside(plaza, x, y)

    def add(kind, x, y, size):
        out.append([kinds.index(kind), round(x, 1), round(y, 1), round(size, 2)])

    for x, y, natural, leaf, cycle, sort in plan["trees"]:
        if not free(x, y, .8):
            continue
        roll = rng.random()
        if natural == "shrub":
            add("shrub", x, y, rng.uniform(.35, .6))
        elif sort == "date_palms":
            add("palm", x, y, .6)
        elif leaf == "needleleaved":
            add("pine", x, y, rng.uniform(.45, .7))
        else:
            add("eucalyptus" if roll < .1 else "palm" if roll < .13 else "shade", x, y, rng.uniform(.5, .82))
    for it in plan["areas"]:
        if it.get("natural") not in ("wood", "tree_row"):
            continue
        ring = [tuple(p) for p in it["ring"]]
        xs, ys = zip(*ring)
        for x in np.arange(min(xs) + 2, max(xs), 5.5):
            for y in np.arange(min(ys) + 2, max(ys), 5.5):
                px, py = x + rng.uniform(-1.5, 1.5), y + rng.uniform(-1.5, 1.5)
                if inside(ring, px, py) and free(px, py, 1.5) and all(math.hypot(px - t[1], py - t[2]) > 4 for t in out):
                    add("eucalyptus" if rng.random() < .3 else "shade", px, py, rng.uniform(.55, .85))
    return out


def mesh_of(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob, mesh


bpy.ops.wm.read_factory_settings(use_empty=True)
drawings = pictures()
for part in (library, academic_one, academic_two, physics, student_centre, academic_three, cafe, mosque, halls, shelters, small, sports, grounds):
    part()
faculty(407172476, "FACULTY BLOCK I", (-39, -45), False)
faculty(407172477, "FACULTY BLOCK II", (-67, -86.5), True)

total = 0
for name, (colour, picture, _) in SURFACES.items():
    verts, faces, places, soft = made[name]
    if not faces:
        print("not used:", name)
        continue
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Roughness"].default_value = .8
    c = hexed(colour)
    shader.inputs["Base Color"].default_value = (*np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4), 1)
    if picture:
        node = material.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = drawings[picture]
        material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
    ob, mesh = mesh_of(name, verts, faces)
    mesh.materials.append(material)
    if picture:
        layer = mesh.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", [v for face in places for at in face for v in at])
    mesh.polygons.foreach_set("use_smooth", soft)
    count = sum(len(f) - 2 for f in faces)
    total += count
    print(f"{name:14} {count:7} triangles")
walk, mesh = mesh_of("solid", *hard)
mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))  # never seen, and smaller so
print(f"{'solid':14} {sum(len(f) - 2 for f in hard[1]):7} triangles\n{'all drawn':14} {total:7}")

bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/comsats.glb"), export_format="GLB", export_yup=True,
                          export_animations=False, export_image_format="JPEG", export_image_quality=82)
rounded = lambda ring: [[round(x, 1), round(y, 1)] for x, y in ring]
(ROOT / "public/models/comsats.json").write_text(json.dumps(
    {"grounds": plan["outline"], "roofs": [rounded(r) for r in roofs], "trees": trees()}, separators=(",", ":")) + "\n")
walk.hide_render = True
walk.hide_set(True)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/comsats.blend"), compress=True)
