"""Model the city kit in Blender: trees, and the parts that dress ordinary buildings and streets.

    npm run kit

Writes art/blender/city-kit.blend, to look at or adjust, and public/models/city-kit.glb
for the game. Everything shares one material: a small picture of leaves, tinted by
vertex colours. Its lower right corner is plain white, for all the solid parts.

Names in the .glb: <plant>-0 is the close-up version, -1 the middle one, -2 the distant one.
"""
import math
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
SIZE = 1024  # leaf picture, three cells across and two down
CELLS = {"broad": (0, 0), "pine": (1, 0), "slender": (2, 0), "palm": (0, 1), "shrub": (1, 1), "solid": (2, 1)}


# --- leaf picture ------------------------------------------------------------

def leaf_picture():
    cell = SIZE // 3
    rgba = np.zeros((SIZE, SIZE, 4), np.float32)
    rgba[..., :3] = 0.8  # the colour behind the gaps shows at leaf edges, so keep it leaf-like
    rng = random.Random(4)

    def leaf(img, x, y, angle, length, width, tone):
        r = int(length) + 2
        x0, y0 = max(int(x) - r, 0), max(int(y) - r, 0)
        x1, y1 = min(int(x) + r, cell), min(int(y) + r, cell)
        if x1 <= x0 or y1 <= y0:
            return
        yy, xx = np.mgrid[y0:y1, x0:x1]
        dx, dy = xx - x, yy - y
        u = (dx * math.cos(angle) + dy * math.sin(angle)) / length  # 0 at the stalk, 1 at the tip
        v = (-dx * math.sin(angle) + dy * math.cos(angle)) / width
        edge = np.sin(np.clip(u, 0, 1) * math.pi) ** 0.7
        a = np.clip((edge - np.abs(v)) * width * 0.8, 0, 1) * ((u > 0) & (u < 1))
        light = tone * (0.86 + 0.14 * np.sign(v)) * (1 - 0.35 * np.exp(-np.abs(v) * 9))
        part = img[y0:y1, x0:x1]
        part[..., :3] = part[..., :3] * (1 - a[..., None]) + light[..., None] * a[..., None]
        part[..., 3] = np.maximum(part[..., 3], a)

    def spray(img, twigs, along, length, width, spread, reach=0.47):
        c = cell / 2
        for t in range(twigs):
            a = t / twigs * math.tau + rng.uniform(-0.25, 0.25)
            for k in range(along):
                d = (k + rng.random()) / along * cell * reach
                x, y = c + math.cos(a) * d, c + math.sin(a) * d
                side = a + rng.choice((-1, 1)) * rng.uniform(*spread)
                leaf(img, x, y, side, length * rng.uniform(.7, 1.15), width * rng.uniform(.8, 1.1), rng.uniform(.62, 1))

    def picture(name, draw):
        cx, cy = CELLS[name]
        img = rgba[cy * cell:(cy + 1) * cell, cx * cell:(cx + 1) * cell]
        draw(img)
        img[:3] = img[-3:] = (0.8, 0.8, 0.8, 0)  # keep neighbours from bleeding in
        img[:, :3] = img[:, -3:] = (0.8, 0.8, 0.8, 0)

    picture("broad", lambda i: spray(i, 13, 15, 38, 12, (0.3, 1.1), 0.4))
    picture("pine", lambda i: spray(i, 15, 26, 52, 1.9, (0.15, 0.6), 0.36))
    picture("slender", lambda i: spray(i, 11, 13, 56, 6, (0.2, 0.8), 0.36))
    picture("shrub", lambda i: spray(i, 13, 18, 24, 9, (0.3, 1.2), 0.42))

    def frond(img):  # stalk along the bottom to top, leaflets on both sides
        for k in range(46):
            y = 6 + k / 46 * (cell - 40)
            long = cell * 0.44 * math.sin(math.pi * (0.12 + 0.82 * k / 46)) ** 0.6
            for s in (-1, 1):
                leaf(img, cell / 2, y, math.pi / 2 - s * rng.uniform(0.75, 1.0), long, 5, rng.uniform(.65, 1))
        img[4:cell - 30, cell // 2 - 2:cell // 2 + 2] = (0.75, 0.7, 0.5, 1)
    picture("palm", frond)
    cx, cy = CELLS["solid"]
    rgba[cy * cell:, cx * cell:] = 1

    image = bpy.data.images.new("leaves", SIZE, SIZE, alpha=True)
    image.pixels.foreach_set(rgba.ravel())
    image.pack()
    return image


def uv_of(name, u, v):
    cx, cy = CELLS[name]
    cell = SIZE // 3
    return ((cx + 0.01 + 0.98 * u) * cell / SIZE, (cy + 0.01 + 0.98 * v) * cell / SIZE)


# --- mesh building -------------------------------------------------------------

def srgb(text):
    c = [int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return Vector([v / 12.92 if v < .04045 else ((v + .055) / 1.055) ** 2.4 for v in c])


class Build:
    """Collects faces, then makes one object. Colours are linear."""

    def __init__(self):
        self.v, self.f, self.uv, self.c, self.n = [], [], [], [], []

    def face(self, points, colour, uv=None, normals=None):
        points = [Vector(p) for p in points]
        flat = (points[1] - points[0]).cross(points[2] - points[0]).normalized()
        base = len(self.v)
        self.v += points
        self.f.append(tuple(range(base, base + len(points))))
        self.uv += uv or [uv_of("solid", .5, .5)] * len(points)
        self.c += colour if isinstance(colour, list) else [colour] * len(points)
        self.n += normals or [flat] * len(points)

    def box(self, x, y, z, w, d, h, colour, turn=0.0):
        """Standing on z, centred on (x, y)."""
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z")
        p = [m @ Vector((sx * w / 2, sy * d / 2, sz * h)) for sz in (0, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for a, b, c, e in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)):
            self.face([p[a], p[b], p[c], p[e]], colour)

    def tube(self, path, radii, sides, colour, cap=False):
        rings, outs = [], []
        for i, p in enumerate(path):
            way = (Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(i - 1, 0)])).normalized()
            side = way.cross(Vector((0.3, 1, 0.1))).normalized()
            up = side.cross(way)
            out = [side * math.cos(a) + up * math.sin(a) for a in (k / sides * math.tau for k in range(sides))]
            outs.append(out)
            rings.append([Vector(p) + o * radii[i] for o in out])
        shade = colour if isinstance(colour, list) else [colour] * len(path)
        for i in range(len(path) - 1):
            for k in range(sides):
                m = (k + 1) % sides
                self.face([rings[i][m], rings[i][k], rings[i + 1][k], rings[i + 1][m]],
                          [shade[i], shade[i], shade[i + 1], shade[i + 1]],
                          normals=[outs[i][m], outs[i][k], outs[i + 1][k], outs[i + 1][m]])
        if cap:
            self.face(list(reversed(rings[-1])), shade[-1])

    def card(self, at, size, cell, colour, centre, rng, facing=None):
        """A square of leaves, lit as though it were part of a rounded crown."""
        way = facing or Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, .8))).normalized()
        a = way.orthogonal().normalized()
        a.rotate(Matrix.Rotation(rng.uniform(0, math.tau), 3, way))
        b = way.cross(a)
        p = [at + (a * u + b * v) * size / 2 for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        n = [((q - centre).normalized() + Vector((0, 0, .35))).normalized() for q in p]
        self.face(p, colour, [uv_of(cell, u, v) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))], n)

    def finish(self, name, material, at):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(self.uv, np.float32).ravel())
        layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.column_stack([np.array(self.c, np.float32), np.ones(len(self.c))]).astype(np.float32).ravel())
        mesh.color_attributes.active_color = layer
        mesh.color_attributes.render_color_index = 0
        mesh.materials.append(material)
        mesh.shade_smooth()
        mesh.normals_split_custom_set_from_vertices(self.n)
        ob = bpy.data.objects.new(name, mesh)
        ob.location = at
        bpy.context.scene.collection.objects.link(ob)
        return ob


# --- plants --------------------------------------------------------------------

def crown_points(rng, count, middle, size, hollow=.55):
    """Spread through an egg shape, mostly near its surface."""
    out = []
    for i in range(count):
        z = 1 - 2 * (i + .5) / count
        a = i * 2.39996 + rng.uniform(-.3, .3)
        r = math.sqrt(1 - z * z)
        d = rng.uniform(hollow, 1)
        out.append(Vector(middle) + Vector((r * math.cos(a) * size[0] * d, r * math.sin(a) * size[1] * d, z * size[2] * d)))
    return out


def depth_shade(p, middle, size, colour, rng):
    """Darker underneath and inside, where less light gets in."""
    q = p - Vector(middle)
    out = min(math.sqrt((q.x / size[0]) ** 2 + (q.y / size[1]) ** 2 + (q.z / size[2]) ** 2), 1)
    k = (.45 + .4 * out + .22 * q.z / size[2]) * rng.uniform(.85, 1.15)
    return colour * k


def blob(b, middle, size, colour, rng, rings=2, sides=5):
    """The distant version of a crown."""
    m = Vector(middle)
    wobble = [[rng.uniform(.82, 1.12) for _ in range(sides)] for _ in range(rings)]

    def at(i, k):
        z = math.cos(math.pi * (i + .6) / (rings + .2))
        a = (k + i * .5) / sides * math.tau
        r = math.sqrt(max(1 - z * z, 0)) * wobble[i][k % sides]
        return m + Vector((r * math.cos(a) * size[0], r * math.sin(a) * size[1], z * size[2]))
    top, low = m + Vector((0, 0, size[2])), m - Vector((0, 0, size[2] * .9))

    def put(*ps):
        b.face(ps, [colour * (.55 + .25 * (p.z - m.z) / size[2]) for p in ps], normals=[((p - m).normalized() + Vector((0, 0, .35))).normalized() for p in ps])
    for k in range(sides):
        put(top, at(0, k), at(0, k + 1))
        for i in range(rings - 1):
            put(at(i, k), at(i + 1, k), at(i, k + 1))
            put(at(i, k + 1), at(i + 1, k), at(i + 1, k + 1))
        put(low, at(rings - 1, k + 1), at(rings - 1, k))


BARK, PALE_BARK = srgb("#82766a"), srgb("#b5aa98")


def leafy(level, rng, height, middle, size, leaf, cell, bark, girth, limbs, clusters, card):
    b = Build()
    if level == 2:
        b.tube([(0, 0, -.3), (0, 0, middle[2])], [girth, girth * .5], 3, bark * .8)
        blob(b, middle, (size[0] * .92, size[1] * .92, size[2] * .92), leaf, rng)
        return b
    sides = 7 if level == 0 else 4
    fork = middle[2] - size[2] * .8
    lean = Vector((rng.uniform(-.25, .25), rng.uniform(-.25, .25), 0))
    b.tube([(0, 0, -.4), (0, 0, .25), lean * .5 + Vector((0, 0, fork * .6)), lean + Vector((0, 0, fork)), Vector(middle) + Vector((0, 0, size[2] * .4))],
           [girth * 1.5, girth * 1.05, girth * .85, girth * .75, girth * .15], sides, [bark * .7, bark * .9, bark, bark * .8, bark * .5])
    if level == 0:
        for p in crown_points(rng, limbs, middle, [s * .7 for s in size], .9):
            start = lean + Vector((0, 0, fork * rng.uniform(.8, 1)))
            b.tube([start, start.lerp(p, .5) + Vector((0, 0, .25)), p], [girth * .5, girth * .32, girth * .08], 4, [bark * .8, bark * .7, bark * .5])
    n = clusters if level == 0 else max(clusters // 3, 8)
    each, big = (5, card) if level == 0 else (3, card * 1.55)
    for p in crown_points(rng, n, middle, size):
        for _ in range(each):
            q = p + Vector([rng.gauss(0, card * .22) for _ in range(3)])
            b.card(q, big * rng.uniform(.8, 1.2), cell, depth_shade(q, middle, size, leaf, rng), Vector(middle), rng)
    return b


def shade_tree(level):
    return leafy(level, random.Random(11), 9, (0, 0, 5.9), (3.7, 3.5, 2.9), srgb("#6f8f45"), "broad", BARK, .24, 9, 42, 1.75)


def eucalyptus(level):
    return leafy(level, random.Random(5), 16, (0, 0, 10.6), (2.3, 2.2, 5.4), srgb("#8a9f6c"), "slender", PALE_BARK, .2, 10, 42, 1.8)


def chir_pine(level):
    rng = random.Random(8)
    b, leaf = Build(), srgb("#64803f")
    b.tube([(0, 0, -.5), (0, 0, 6), (.15, 0, 13.6)], [.27, .2, .04], (7, 4, 3)[level], [BARK * .7, BARK, BARK * .7])
    if level == 2:
        for z, r, h in ((7.2, 2.5, 2.2), (11.3, 1.7, 2.8)):
            blob(b, (0, 0, z), (r, r, h), leaf, rng, 2, 5)
        return b
    tiers = 9 if level == 0 else 6
    for t in range(tiers):
        f = t / (tiers - 1)
        z, reach = 5 + 8.3 * f, 3.0 * (1 - f) ** .7 + .55
        arms = (6 if level == 0 else 4) if f < .9 else 3
        for k in range(arms):
            a = k / arms * math.tau + t * 1.1 + rng.uniform(-.2, .2)
            way = Vector((math.cos(a), math.sin(a), .22))
            tip = Vector((0, 0, z)) + way * reach
            if level == 0:
                b.tube([(0, 0, z), tip], [.06, .02], 3, BARK * .7)
            for d in ((.55, 1) if level == 0 else (.8,)):
                p = Vector((0, 0, z)) + way * reach * d
                for _ in range(3 if level == 0 else 2):
                    b.card(p, (1.55 if level == 0 else 2.5) * rng.uniform(.85, 1.15), "pine",
                           leaf * (.5 + .5 * d) * rng.uniform(.85, 1.15), Vector((0, 0, z - .8)), rng)
    return b


def date_palm(level):
    rng = random.Random(3)
    b, leaf, top = Build(), srgb("#7b9150"), Vector((.2, 0, 7.4))
    rings = 12 if level == 0 else 2
    path = [Vector((.2 * (i / rings) ** 2, 0, -.3 + 7.7 * i / rings)) for i in range(rings + 1)]
    b.tube(path, [(.25 if i % 2 else .21) - .03 * i / rings for i in range(rings + 1)], (8, 4, 3)[level],
           [BARK * (.95 if i % 2 else .6) for i in range(rings + 1)])
    if level == 2:
        blob(b, top + Vector((0, 0, .2)), (2.4, 2.4, 1.1), leaf, rng, 2, 6)
        return b
    count = 26 if level == 0 else 12
    for k in range(count):
        a, rise = k * 2.39996, 1.15 - 1.5 * k / count
        out, side = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        parts, long, half = (4 if level == 0 else 2), 2.9 * rng.uniform(.9, 1.1), (.5 if level == 0 else .8)
        p, pitch, pts = top.copy(), rise, []
        for i in range(parts + 1):
            pts.append(p.copy())
            p = p + (out * math.cos(pitch) + Vector((0, 0, math.sin(pitch)))) * long / parts
            pitch -= 1.5 / parts
        shade = leaf * rng.uniform(.75, 1.1) * (.8 + .2 * rise)
        for i in range(parts):
            v0, v1 = i / parts, (i + 1) / parts
            q = [pts[i] - side * half, pts[i] + side * half, pts[i + 1] + side * half, pts[i + 1] - side * half]
            b.face(q, [shade * .7, shade * .7, shade, shade], [uv_of("palm", 0, v0), uv_of("palm", 1, v0), uv_of("palm", 1, v1), uv_of("palm", 0, v1)],
                   [(out * .4 + Vector((0, 0, 1))).normalized()] * 4)
    return b


def shrub(level):
    rng = random.Random(2)
    b, leaf, size = Build(), srgb("#67803f"), (1.0, .95, .75)
    if level == 2:
        blob(b, (0, 0, .5), size, leaf, rng, 2, 5)
        return b
    n, each, card = ((14, 4, .75), (7, 2, 1.2))[level]
    for p in crown_points(rng, n, (0, 0, .6), size, .6):
        for _ in range(each):
            b.card(p, card * rng.uniform(.8, 1.2), "shrub", depth_shade(p, (0, 0, .6), size, leaf, rng), Vector((0, 0, .3)), rng)
    return b


def thicket(level):
    """The scrub that covers the Margalla slopes: several bushes grown into one another, about five metres across."""
    rng = random.Random(21)
    b, leaf = Build(), srgb("#6c8440")
    lobes = [((0, 0, 1.35), (1.75, 1.6, 1.45), "broad", 13), ((1.45, .55, .95), (1.25, 1.15, 1.05), "shrub", 8),
             ((-1.15, -1.0, .9), (1.3, 1.2, 1.0), "shrub", 8), ((-.5, 1.45, .8), (1.15, 1.1, .9), "shrub", 7)]
    if level == 2:
        for (x, y, z), size, _, _ in lobes[:3]:
            dome(b, (x, y, z), size, leaf, rng)
        return b
    for middle, size, cell, n in lobes:
        points = [p for p in crown_points(rng, n if level == 0 else n // 2, middle, size, .7) if p.z > .15]
        for p in points:
            for _ in range(4 if level == 0 else 2):
                q = p + Vector([rng.gauss(0, .2) for _ in range(3)])
                b.card(q, (1.05 if level == 0 else 1.75) * rng.uniform(.8, 1.2), cell, depth_shade(q, middle, size, leaf, rng),
                       Vector(middle) - Vector((0, 0, .5)), rng)
    return b


def dome(b, middle, size, colour, rng, sides=5):
    """The distant version of a bush, open underneath where it meets the ground."""
    m, foot = Vector(middle), middle[2] + .5
    turn = rng.uniform(0, math.tau)
    rings = []
    for wide, up in ((.78, .62), (1, -foot / size[2])):
        ring = []
        for k in range(sides):
            a, r = turn + (k + wide) / sides * math.tau, wide * rng.uniform(.86, 1.12)
            ring.append(m + Vector((r * math.cos(a) * size[0], r * math.sin(a) * size[1], up * size[2])))
        rings.append(ring)
    top = m + Vector((0, 0, size[2]))

    def put(*ps):
        b.face(ps, [colour * (.3 + .5 * max(p.z + .2, 0) / (m.z + size[2])) for p in ps],
               normals=[((p - m).normalized() + Vector((0, 0, .5))).normalized() for p in ps])
    for k in range(sides):
        n = (k + 1) % sides
        put(top, rings[0][k], rings[0][n])
        put(rings[0][k], rings[1][k], rings[0][n])
        put(rings[0][n], rings[1][k], rings[1][n])


# --- parts for buildings and streets. Fronts face -y here, which is +z in the game ----

WHITE, STEEL, DARK = srgb("#e8e6df"), srgb("#a9adac"), srgb("#3a3d3f")
CONCRETE, PLASTER = srgb("#b5b0a4"), srgb("#dcd5c5")


def water_tank():
    """The plastic roof tank seen on nearly every house. White, so the game can tint it."""
    b = Build()
    for x in (-.45, .45):
        b.box(x, 0, 0, .18, 1.1, .5, CONCRETE)
    profile = [(.5, .56), (.56, .6), (.75, .6), (.78, .56), (.98, .56), (1.01, .6), (1.2, .6), (1.23, .56), (1.43, .56), (1.6, .42), (1.68, .2), (1.68, .19), (1.76, .19)]
    b.tube([(0, 0, z) for z, _ in profile], [r for _, r in profile], 14, WHITE, cap=True)
    return b


def cooler():
    """The outdoor half of a split air conditioner, hung on a wall behind it."""
    b = Build()
    b.box(0, -.22, 0, .82, .3, .58, WHITE)
    b.face([(.17 + .23 * math.cos(a), -.372, .29 + .23 * math.sin(a)) for a in (k / 12 * math.tau for k in range(12))], DARK)
    for x in (-.3, .3):
        b.box(x, -.18, -.05, .04, .36, .05, STEEL)
    return b


def dish():
    b = Build()
    b.tube([(0, 0, 0), (0, 0, .9)], [.03, .03], 5, STEEL)
    way = Vector((0, -.8, .6))
    a, c = Vector((1, 0, 0)), way.cross(Vector((1, 0, 0)))
    for r0, r1 in ((0, .4), (.4, .75)):
        for k in range(12):
            q = []
            for r, t in ((r0, k), (r1, k), (r1, k + 1), (r0, k + 1)):
                t = t / 12 * math.tau
                q.append(Vector((0, 0, 1.1)) + (a * math.cos(t) + c * math.sin(t)) * r + way * r * r * .45)
            b.face(q if r0 else q[1:], STEEL)
            b.face(list(reversed(q if r0 else q[1:])), STEEL * .6)
    return b


def solar():
    """Two rows of four panels on a frame, facing -y, which the game turns to the south."""
    b = Build()
    tilt = math.radians(26)
    for row in (0, 1):
        y = row * 2.3 - 1.15
        lift = Vector((0, math.cos(tilt) * 1.9, math.sin(tilt) * 1.9))
        for k in range(4):
            x = (k - 1.5) * 1.06
            o = Vector((x - .5, y - .95, .45))
            q = [o, o + Vector((1, 0, 0)), o + Vector((1, 0, 0)) + lift, o + lift]
            up = Vector((0, -math.sin(tilt), math.cos(tilt)))
            b.face(q, STEEL)
            b.face(list(reversed(q)), STEEL * .5)
            inner = [sum(q, Vector()) / 4 + (p - sum(q, Vector()) / 4) * .94 + up * .02 for p in q]
            b.face(inner, srgb("#1d2b45"))
        for x in (-1.9, 1.9):
            b.box(x, y - .9, 0, .06, .06, .47, STEEL)
            b.box(x, y + .7, 0, .06, .06, 1.2, STEEL)
    return b


def stair_head():
    """The small room where the stairs come out on the roof."""
    b = Build()
    b.box(0, 0, 0, 2.8, 3.4, 2.5, WHITE)
    b.box(0, 0, 2.5, 3.2, 3.8, .14, WHITE)
    b.box(.5, -1.71, .02, .95, .05, 2.05, srgb("#5b4636"))
    b.box(-.7, -1.71, 1.1, .7, .05, .7, DARK)
    return b


def balcony():
    """One bay wide, standing out 1.2 m, with its floor at the origin."""
    b = Build()
    b.box(0, -.6, -.16, 3.0, 1.2, .16, WHITE)
    b.box(0, -1.17, .95, 3.0, .06, .06, DARK)
    b.box(0, -1.17, .06, 3.0, .04, .04, DARK)
    for x in (-1.47, 1.47):
        b.box(x, -.6, .95, .06, 1.2, .06, DARK)
        b.box(x, -1.17, 0, .07, .07, 1.0, DARK)
    for k in range(1, 20):
        b.box(-1.47 + k * .147, -1.17, .08, .022, .022, .88, DARK)
    for x in (-1.47, 1.47):
        for k in range(1, 8):
            b.box(x, -k * .147, 0, .022, .022, .95, DARK)
    return b


def porch():
    """A car porch roof on two pillars."""
    b = Build()
    b.box(0, -2.4, 2.75, 4.6, 4.8, .22, WHITE)
    b.box(0, -4.76, 2.6, 4.6, .1, .5, WHITE)
    for x in (-2.0, 2.0):
        b.box(x, -4.4, 0, .32, .32, 2.75, WHITE)
        b.box(x, -4.4, 0, .42, .42, .3, CONCRETE)
    return b


def gate():
    """Double steel gate between pillars, 4 m across. The leaves are white, to be tinted."""
    b = Build()
    for x in (-1.85, 1.85):
        b.box(x, 0, 0, .42, .42, 2.45, PLASTER)
        b.box(x, 0, 2.45, .54, .54, .1, CONCRETE)
        b.box(x, 0, 2.55, .2, .2, .22, srgb("#f3ead0"))
    for s in (-1, 1):
        x = s * .81
        b.box(x, 0, .08, 1.58, .05, 2.02, WHITE * .75)
        for z in (.1, .95, 1.98):
            b.box(x, 0, z, 1.6, .1, .09, WHITE * .55)
        for k in range(6):
            b.box(x - .68 + k * .272, 0, .12, .035, .085, 1.9, WHITE * .55)
            b.tube([(x - .68 + k * .272, 0, 2.08), (x - .68 + k * .272, 0, 2.28)], [.03, .002], 4, WHITE * .4)
    return b


def wall():
    """One metre of boundary wall, to be stretched along x."""
    b = Build()
    b.box(0, 0, -1, 1, .2, 2.8, PLASTER)
    b.box(0, 0, 1.8, 1, .3, .09, CONCRETE)
    b.box(0, 0, -1, 1, .24, 1.3, PLASTER * .8)
    return b


def lamp():
    """Street light. The arm reaches out over the road, towards -y."""
    b = Build()
    b.box(0, 0, -.3, .4, .4, .5, CONCRETE)
    b.tube([(0, 0, 0), (0, 0, 8), (0, -.4, 8.7), (0, -1.9, 9.0)], [.09, .06, .05, .04], 6, STEEL)
    b.box(0, -2.1, 8.95, .24, .62, .1, STEEL * .8)
    b.box(0, -2.1, 8.93, .18, .5, .02, srgb("#fff3d0"))
    return b


# --- output ----------------------------------------------------------------------

def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    material = bpy.data.materials.new("kit")
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Roughness"].default_value = .9
    picture, tint, mix = nodes.new("ShaderNodeTexImage"), nodes.new("ShaderNodeVertexColor"), nodes.new("ShaderNodeMix")
    picture.image, tint.layer_name = leaf_picture(), "Color"
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs[0].default_value = 1
    links.new(picture.outputs["Color"], mix.inputs[6])
    links.new(tint.outputs["Color"], mix.inputs[7])
    links.new(mix.outputs[2], shader.inputs["Base Color"])
    links.new(picture.outputs["Alpha"], shader.inputs["Alpha"])

    plants = {"shade": shade_tree, "eucalyptus": eucalyptus, "pine": chir_pine, "palm": date_palm, "shrub": shrub, "thicket": thicket}
    parts = {"tank": water_tank, "cooler": cooler, "dish": dish, "solar": solar, "stairhead": stair_head,
             "balcony": balcony, "porch": porch, "gate": gate, "wall": wall, "lamp": lamp}
    # Laid out in rows to look at. The game ignores where they stand.
    for i, (name, make) in enumerate(plants.items()):
        for level in range(3):
            ob = make(level).finish(f"{name}-{level}", material, (i * 10, level * 12, 0))
            print(f"{ob.name:14} {sum(len(p.vertices) - 2 for p in ob.data.polygons):5} triangles")
    for i, (name, make) in enumerate(parts.items()):
        ob = make().finish(name, material, (i * 6 - 6, -12, 0))
        print(f"{name:14} {sum(len(p.vertices) - 2 for p in ob.data.polygons):5} triangles")

    (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/city-kit.glb"), export_format="GLB", export_yup=True,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/city-kit.blend"), compress=True)

    if "--preview" in sys.argv:
        out = sys.argv[sys.argv.index("--preview") + 1]
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = 3.5, (.8, .3, .6)
        world = bpy.data.worlds.new("w")
        world.use_nodes = True
        next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (.5, .62, .75, 1)
        scene.world = world
        camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        scene.collection.objects.link(sun)
        scene.collection.objects.link(camera)
        scene.camera = camera
        scene.render.resolution_x, scene.render.resolution_y = 1400, 700
        for name, at, look, lens in (("plants", (20, -30, 9), (20, 8, 6), 24), ("parts", (21, -30, 6), (21, -12, 2.5), 13)):
            camera.location = at
            camera.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
            camera.data.lens = lens
            scene.render.filepath = f"{out}/kit-{name}.png"
            bpy.ops.render.render(write_still=True)


main()
