"""Model the cars seen most in Islamabad in Blender: a low saloon, a taller one and a small hatchback.

    npm run cars

Writes art/blender/cars.blend, to look at or adjust, and public/models/cars.glb for the game.
Modelled by eye from openly licensed photos, to published sizes, without any maker's name, badge or
real number.

Names in the .glb: <saloon|family|hatch>-body, -glass, -driver (with the steering wheel), -far (all
of it, simply, for a distance) and -wheel, whose outer face points to +x. There is also saloon-helm,
the steering wheel alone, for the player's own car. Cars face +y here, which is -z in the game, and stand on the
ground. Paint is left white, with the second texture coordinate 1, for the game to colour. (It is 0 in the .glb, which
counts from the other end.)
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from build_taxi import PALETTE, bake, box, lathe, material, pipe, prism, rounded, srgb, thing, writing  # noqa: E402

PALETTE.update({"alloy": ("#c4c7ca", .9), "gloss": ("#0d0e10", .95), "clear": ("#dfe5e8", 1), "deep": ("#7d1015", .9)})
WHITE = {"paint": "#ffffff"}

# Sizes in metres, also in src/traffic.ts. `top` is the line along the middle from nose to tail.
# `nose` and `tail` say how far each end is set back at a height.
CARS = {
    "saloon": dict(
        long=4.63, wide=1.8, front=1.385, rear=-1.315, track=.775, radius=.32, crease=.72, belt=(.93, .99), floor=.17,
        top=[(2.32, .73), (2.15, .775), (1.9, .83), (1.5, .895), (1.03, .955), (.6, 1.185), (.2, 1.365), (-.05, 1.42), (-.3, 1.433),
             (-.65, 1.41), (-.95, 1.35), (-1.35, 1.19), (-1.72, 1.055), (-1.85, 1.045), (-2.15, 1.06), (-2.32, 1.05)],
        nose=[(.2, .05), (.4, 0), (.55, .02), (.75, .1)], tail=[(.2, .08), (.45, 0), (.75, .04), (1.05, 0)],
        windows=[(-.14, .8), (-.95, -.22), (-1.33, -1.02)], kick=0, cabin=(-1.66, .98),
        screen=(.985, 1.325, .73, .585), back=(1.075, 1.325, .6, .52), doors=(.98, -.18, -1.0), plate="ISB 1973"),
    "family": dict(
        long=4.44, wide=1.694, front=1.35, rear=-1.25, track=.735, radius=.3, crease=.78, belt=(.96, 1.05), floor=.18,
        top=[(2.22, .78), (2.05, .835), (1.8, .895), (1.4, .97), (1.08, 1.025), (.7, 1.22), (.33, 1.4), (.05, 1.47), (-.25, 1.495),
             (-.65, 1.48), (-.95, 1.425), (-1.3, 1.27), (-1.62, 1.125), (-1.74, 1.11), (-2.05, 1.115), (-2.22, 1.1)],
        nose=[(.2, .05), (.42, 0), (.6, .02), (.82, .12)], tail=[(.2, .07), (.48, 0), (.8, .05), (1.1, .02)],
        windows=[(-.1, .86), (-.9, -.18), (-1.24, -.97)], kick=0, cabin=(-1.58, 1.03),
        screen=(1.055, 1.375, .69, .56), back=(1.14, 1.39, .57, .5), doors=(1.0, -.14, -.95), plate="ISB 1966"),
    "hatch": dict(
        long=3.395, wide=1.475, front=1.15, rear=-1.31, track=.645, radius=.27, crease=.7, belt=(.9, .96), floor=.18,
        top=[(1.7, .83), (1.55, .875), (1.25, .925), (.86, .975), (.6, 1.16), (.28, 1.385), (.05, 1.455), (-.3, 1.49), (-.9, 1.475),
             (-1.4, 1.445), (-1.7, 1.41)],
        nose=[(.2, .04), (.42, 0), (.6, .02), (.88, .07)], tail=[(.2, .05), (.45, 0), (.68, .03), (.9, .07), (1.4, .26)],
        windows=[(-.12, .68), (-.92, -.2)], kick=.55, cabin=(-1.56, .82),
        screen=(1.0, 1.355, .6, .515), back=(.98, 1.34, .55, .475), doors=(.82, -.16, -.97), plate="ISB 786"),
}
# How each looks in the .blend, and in previews.
SHOWN = {"saloon": "#e9eaea", "family": "#8f1520", "hatch": "#2f6f9f"}


def curve(points):
    """A smooth line through (at, value) points that never overshoots them."""
    points = sorted(points)
    x, v = np.array([p[0] for p in points], float), np.array([p[1] for p in points], float)
    h, slope = np.diff(x), np.diff(v) / np.diff(x)
    m = np.zeros(len(x))
    m[0], m[-1] = slope[0], slope[-1]
    for i in range(1, len(x) - 1):
        a, b = slope[i - 1], slope[i]
        if a * b > 0:
            p, q = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (p + q) / (p / a + q / b)

    def at(t):
        t = min(max(t, x[0]), x[-1])
        i = min(int(np.searchsorted(x, t, "right")) - 1, len(h) - 1)
        s = (t - x[i]) / h[i]
        return float((1 + 2 * s) * (1 - s) ** 2 * v[i] + s * (1 - s) ** 2 * h[i] * m[i]
                     + s * s * (3 - 2 * s) * v[i + 1] + s * s * (s - 1) * h[i] * m[i + 1])
    return at


def step(a, b, t):
    t = min(max((t - a) / (b - a), 0), 1)
    return t * t * (3 - 2 * t)


def corners(points, radius, n=4):
    """A flat outline with its corners rounded off."""
    out = []
    for i, p in enumerate(points):
        p, a, b = Vector(p), Vector(points[i - 1]), Vector(points[(i + 1) % len(points)])
        u, v = a - p, b - p
        r = min(radius, u.length * .45, v.length * .45)
        u, v = p + u.normalized() * r, p + v.normalized() * r
        out += [tuple(u * (1 - t) ** 2 + p * 2 * t * (1 - t) + v * t * t) for t in (k / n for k in range(n + 1))]
    return out


class Car:
    ROUND, CROWN = .07, .035  # the edges of the roof, and how much it is domed

    def __init__(self, name):
        self.name = name
        self.__dict__.update(CARS[name])
        self.end = self.long / 2
        self.line, self.set_nose, self.set_tail = curve(self.top), curve(self.nose), curve(self.tail)
        self.solid = self.loft()
        self.skin = self.tree(self.solid)

    # --- the body, as rings from tail to nose ---

    def waist(self, y):
        """Height of the bottom of the windows."""
        return self.belt[1] + (self.belt[0] - self.belt[1]) * step(-1.4, 1.1, y)

    def half(self, y, z):
        """Half the width: widest at the crease, tucked in at the sills, leaning in at the windows."""
        belt, crease = self.waist(y), self.crease
        w = self.wide / 2 - .045 * (abs(y) / self.end) ** 3
        if z < crease:
            w -= .075 * ((crease - z) / crease) ** 1.6 + .012 * step(0, .16, crease - z) * step(self.end, .8, abs(y))
        else:
            w -= .02 * (z - crease) / (belt - crease)
        w -= .03 * step(belt - .02, belt + .06, z) + .3 * max(z - belt, 0)
        for axle in (self.front, self.rear):  # wings
            far = math.hypot(y - axle, z - self.radius) / (self.radius + .24)
            w += .02 * max(1 - far * far, 0)
        return w

    def ring(self, y, inset, floor, fine):
        """One slice: from the middle underneath, up the right, to the middle of the roof."""
        def ease(d, reach, depth):  # rounds off an end
            return depth * (1 - math.sqrt(max(1 - (1 - min(d / reach, 1)) ** 2, 0)))
        d = self.end - abs(y)
        square = self.name == "hatch"
        roof = self.line(y) - inset - ease(d, .1, .09 if y > 0 else .07)
        low = max(self.floor + ease(d, .2, .1), floor(y) if floor else 0)
        side = inset + ease(d, .22 if square and y < 0 else .3 if square else .42, .07 if square and y < 0 else .15 if square else .23)
        r, crown = self.ROUND, self.CROWN
        shoulder = roof - crown - r
        belt = min(self.waist(y), shoulder - .02)
        crease = min(self.crease, belt - .02)
        crease = max(crease, low + .02)
        belt = max(belt, crease + .01)
        shoulder = max(shoulder, belt + .01)
        n = (5, 2, 4, 4, 4) if fine else (2, 1, 1, 1, 1)
        heights = [low + (crease - low) * k / n[0] for k in range(n[0] + 1)]
        heights += [crease + (belt - crease) * k / n[1] for k in range(1, n[1] + 1)]
        heights += [belt + (shoulder - belt) * k / n[2] for k in range(1, n[2] + 1)]
        edge = [Vector((self.half(y, z) - side, z)) for z in heights]
        edge[0].x -= .03
        base = edge[-1].x - r
        edge += [Vector((base + r * math.cos(a), shoulder + r * math.sin(a))) for a in (math.pi / 2 * k / n[3] for k in range(1, n[3] + 1))]
        edge += [Vector((base * (1 - t), shoulder + r + crown * (1 - (1 - t) ** 2))) for t in (k / n[4] for k in range(1, n[4] + 1))]
        under = [Vector((edge[0].x * t, low)) for t in ((0, .5) if fine else (0,))]
        right = [*under, *edge]
        return right + [Vector((-p.x, p.y)) for p in right[-2:0:-1]]

    def place(self, x, y, z):
        """Bows the ends, and sets them back by height."""
        d = self.end - abs(y)
        weight = (1 - min(d / .55, 1)) ** 1.5
        back = (self.set_nose if y > 0 else self.set_tail)(z) + (.13 if y > 0 else .08) * (x / (self.wide / 2)) ** 2
        return Vector((x, y - math.copysign(back * weight, y), z))

    def loft(self, inset=0.0, reach=None, floor=None, fine=True):
        y0, y1 = reach or (-self.end, self.end)
        if fine:
            at = set(np.linspace(y0, y1, int((y1 - y0) / (.13 if inset else .09))).round(4))
            if not reach:
                for k in range(1, 8):  # closer together where the ends curve
                    d = .42 * (1 - math.cos(k / 8 * math.pi / 2))
                    at |= {round(y0 + d, 4), round(y1 - d, 4)}
            at = sorted(at)
            at = [y for i, y in enumerate(at) if i == 0 or i == len(at) - 1 or (y - at[i - 1] > .004 and at[-1] - y > .003)]
        else:
            knots = [p[0] for p in self.top if abs(p[0]) < self.end - .15][::2]
            at = sorted({y0, y0 + .08, y1 - .08, y1, *knots})
        rings = [[(p.x, y, p.y) for p in self.ring(y, inset, floor, fine)] for y in at]
        caps = (.75, .5, .25) if fine else ()
        def shrunk(ring, s):
            mid = (min(p[2] for p in ring) + max(p[2] for p in ring)) / 2
            return [(x * s, y, mid + (z - mid) * s) for x, y, z in ring]
        rings = [shrunk(rings[0], s) for s in reversed(caps)] + rings + [shrunk(rings[-1], s) for s in caps]
        n = len(rings[0])
        verts = [self.place(*p) for ring in rings for p in ring]
        faces = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(rings) - 1) for k in range(n)]
        faces += [tuple(range(n)), tuple(range(len(verts) - n, len(verts)))]
        return thing(verts, faces, "paint")

    @staticmethod
    def tree(ob):
        return BVHTree.FromPolygons([v.co[:] for v in ob.data.vertices], [p.vertices[:] for p in ob.data.polygons])

    # --- things that lie on the body ---

    def cast(self, view, a, b, skin=None):
        """Where a point seen from one side lands on the body, and which way the body faces there."""
        if view in ("nose", "tail"):  # by degrees round the corner, from a point inside
            s = 1 if view == "nose" else -1
            t = math.radians(a)
            start, way = Vector((0, s * (self.end - .9), b)), Vector((math.sin(t), s * math.cos(t), 0))
        else:
            start, way = {"front": (Vector((a, 5, b)), Vector((0, -1, 0))), "rear": (Vector((a, -5, b)), Vector((0, 1, 0))),
                          "side": (Vector((5, a, b)), Vector((-1, 0, 0))), "top": (Vector((a, b, 5)), Vector((0, 0, -1)))}[view]
        hit, normal, _, _ = (skin or self.skin).ray_cast(start, way)
        if hit is None:
            raise ValueError(f"{self.name}: nothing at {view} {a:.2f} {b:.2f}")
        inside = view in ("nose", "tail")
        return hit, normal if (normal.dot(way) > 0) == inside else -normal

    def patch(self, view, outline, stuff, lift=.003, both=False, skin=None, fine=True):
        """A piece of the surface, by its outline as seen from one side."""
        bm = bmesh.new()
        bm.faces.new([bm.verts.new((a, b, 0)) for a, b in outline])
        spans = [(min(p[i] for p in outline), max(p[i] for p in outline)) for i in (0, 1)]
        for axis, (low, high) in enumerate(spans):
            ends = view in ("nose", "tail")
            gap = (2.5 if fine else 11) if ends and axis == 0 else (.035 if ends else .09) if fine else .2
            for k in range(1, math.ceil((high - low) / gap)):
                spot, way = [0, 0, 0], [0, 0, 0]
                spot[axis], way[axis] = low + k * gap, 1
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=spot, plane_no=way)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.verts.index_update()
        landed = [self.cast(view, v.co.x, v.co.y, skin) for v in bm.verts]
        verts = [hit + normal * (lift + (.002 if fine and lift > 0 else 0)) for hit, normal in landed]
        faces = []
        for f in bm.faces:
            a, b, c = (v.index for v in f.verts)
            out = (verts[b] - verts[a]).cross(verts[c] - verts[a])
            faces.append((a, b, c) if out.dot(landed[a][1]) > 0 else (a, c, b))
        bm.free()
        made = []
        for s in (1, -1) if both else (1,):
            mesh = bpy.data.meshes.new(stuff)
            mesh.from_pydata([(v.x * s, v.y, v.z) for v in verts], [], [f[::s] for f in faces])
            mesh.materials.append(material(stuff))
            ob = bpy.data.objects.new(stuff, mesh)
            bpy.context.scene.collection.objects.link(ob)
            made.append(ob)
        return made

    def seam(self, view, path, stuff="ink", radius=.0035, both=False, lift=0.0, closed=False):
        """A line drawn on the surface."""
        path = [Vector(p) for p in path]
        gap = 6 if view in ("nose", "tail") else .1
        points = []
        for p, q in zip(path, [*path[1:], path[0]] if closed else path[1:]):
            n = max(1, math.ceil((q - p).length / gap))
            points += [p + (q - p) * k / n for k in range(n)]
        if not closed:
            points.append(path[-1])
        spots = [hit + normal * lift for hit, normal in (self.cast(view, *p) for p in points)]
        return [pipe([(p.x * s, p.y, p.z) for p in spots], radius, stuff, 4 if radius < .006 else 6, closed) for s in ((1, -1) if both else (1,))]

    def on_side(self, y, z, size, stuff, out=0.0, round_by=.008):
        x = self.cast("side", y, z)[0].x + out
        return [box((s * x, y, z), size, stuff, round_by) for s in (-1, 1)]

    # --- windows ---

    def window(self, y0, y1, grow=0.0):
        """Follows the roof above and the waist below."""
        def low(y):
            return self.waist(y) + .025 + self.kick * max(-.7 - y, 0)
        def high(y):
            return self.line(y) - self.ROUND - self.CROWN - .03
        ys = [y for y in np.linspace(y0, y1, 12) if high(y) - low(y) > .012]
        outline = [(y, low(y)) for y in ys] + [(y, high(y)) for y in reversed(ys)]
        if grow:
            cy, cz = (sum(c) / len(outline) for c in zip(*outline))
            outline = [(y + math.copysign(min(grow, abs(y - cy)), y - cy), z + math.copysign(min(grow, abs(z - cz)), z - cz)) for y, z in outline]
        return outline

    @staticmethod
    def pane(sizes, grow=0.0):
        low, high, wide, narrow = sizes
        return corners([(-wide - grow, low - grow), (wide + grow, low - grow), (narrow + grow, high + grow), (-narrow - grow, high + grow)], .05)

    def shell(self):
        def floor(y):  # clear of the wheels
            return self.radius * 2 + .1 if min(abs(y - self.front), abs(y - self.rear)) < self.radius + .14 else self.floor + .16
        cutters = [self.loft(.045, self.cabin, floor)]
        cutters += [prism([(-2, y, z) for y, z in w], [(2, y, z) for y, z in w], "inside") for w in (self.window(*w) for w in self.windows)]
        for pane, y in ((self.screen, 3), (self.back, -3)):
            cutters.append(prism([(x, y, z) for x, z in self.pane(pane)], [(x, -.1 * y / 3 - .3, z) for x, z in self.pane(pane)], "inside"))
        for y in (self.front, self.rear):
            for s in (-1, 1):
                cutters.append(lathe([(self.radius + .045, s * (self.track - .17)), (self.radius + .045, s * 1.2)], "inside", 36, (0, y, self.radius + .015)))
        body = self.solid.copy()
        body.data = self.solid.data.copy()
        bpy.context.scene.collection.objects.link(body)
        body.data.materials.append(material("inside"))
        for cutter in cutters:
            cutter.data.materials.clear()  # both slots, so that what is cut shows the second
            for name in ("paint", "inside"):
                cutter.data.materials.append(material(name))
            for face in cutter.data.polygons:
                face.material_index = 1
            m = body.modifiers.new("cut", "BOOLEAN")
            m.operation, m.object, m.solver = "DIFFERENCE", cutter, "MANIFOLD"
        done = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        for ob in (body, *cutters):
            bpy.data.objects.remove(ob)
        # A cut that goes wrong can lose the whole body, or cut nothing, without a word.
        whole = sum(p.area for p in self.solid.data.polygons)
        left, cut = (sum(p.area for p in done.polygons if p.material_index == i) for i in (0, 1))
        print(f"{self.name}: {left / whole:.0%} of the skin left, {cut:.1f} m2 cut")
        if not .6 < left / whole < .9 or cut < 5:
            raise RuntimeError(f"{self.name}: the cutting failed")
        ob = bpy.data.objects.new("shell", done)
        bpy.context.scene.collection.objects.link(ob)
        return ob

    def glass(self):
        out = []
        for w in self.windows:
            out += self.patch("side", self.window(*w, .012), "glass", -.016, True)
        return out + self.patch("front", self.pane(self.screen, .012), "glass", -.012) + self.patch("rear", self.pane(self.back, .012), "glass", -.012)

    # --- fittings ---

    def common(self):
        out = [self.shell()]
        front, middle, back = self.doors
        sill, arch = self.floor + .1, self.radius + .075
        for w in self.windows:
            out += self.seam("side", self.window(*w), "trim", .007, True, closed=True)
        for (a, _), (_, b) in zip(self.windows, self.windows[1:]):  # black pillars between the windows
            out += self.patch("side", [(b, self.waist(b) + .025), (a, self.waist(a) + .025), (a, self.window(a, a + .1)[-1][1]), (b, self.window(b - .1, b)[12][1])],
                              "gloss", .002, True)
        out += self.seam("front", self.pane(self.screen), "trim", .009, closed=True) + self.seam("rear", self.pane(self.back), "trim", .009, closed=True)
        # Doors.
        hip = self.waist(back) + .02
        turn = [(self.rear + arch * math.cos(a), self.radius + arch * math.sin(a)) for a in (math.radians(d) for d in (22, 40, 58))]
        turn = [p for p in turn if p[0] > back] or turn[:1]
        out += self.seam("side", [(front - .05, self.waist(front) - .03), (front, .72), (front - .03, sill), (middle, sill), (middle, self.waist(middle))], both=True)
        out += self.seam("side", [(middle, sill), (turn[0][0] + .02, sill), *turn, (back, hip - .1), (back + .02, hip)], both=True)
        out += self.seam("side", [(self.front - arch - .02, self.floor + .045), (self.rear + arch + .02, self.floor + .045)], "trim", .022, True)
        handle = "trim" if self.name == "hatch" else "paint"
        for y in (middle + .13, back + .16):
            z = self.crease + .085
            out += self.patch("side", corners([(y - .08, z - .022), (y + .08, z - .022), (y + .08, z + .022), (y - .08, z + .022)], .02), "ink", .001, True)
            out += self.on_side(y, z + .003, (.022, .17, .026), handle, .013)
        for y in (self.front, self.rear):
            r = self.radius + .05
            out += self.seam("side", [(y + r * math.cos(a), self.radius + .015 + r * math.sin(a)) for a in (math.radians(d) for d in range(4, 180, 11))],
                             "paint", .011, True)
        # Fuel flap, mirrors, indicators, bonnet, boot.
        y, z = self.rear - .02, self.crease + .13
        out += [self.seam("side", corners([(y - .075, z - .07), (y + .075, z - .07), (y + .075, z + .07), (y - .075, z + .07)], .02), closed=True)[0]]
        y, z = self.windows[0][1] - .06, self.waist(.7) + .075
        x = self.cast("side", y, z - .06)[0].x
        for s in (-1, 1):
            out.append(box((s * (x + .1), y + .01, z), (.19, .1, .115), "trim" if self.name == "hatch" else "paint", .035))
            out.append(box((s * (x + .1), y - .041, z), (.155, .006, .085), "chrome", .002))
            out.append(pipe([(s * (x - .03), y, z - .055), (s * (x + .06), y, z - .04)], .017, "trim", 6))
            if self.name != "hatch":
                out.append(box((s * (x + .15), y + .058, z), (.075, .012, .014), "amber", .003))
        if self.name == "hatch":
            out += self.on_side(self.front - .42, self.crease + .02, (.012, .05, .03), "amber", .002, .006)
        nose = self.end
        w = self.half(1, .8)
        cowl = self.cabin[1] + .03
        out += self.seam("top", [(w * .86, cowl), (w * .84, nose - .5), (w * .74, nose - .26), (w * .45, nose - .17), (0, nose - .145)], both=True)
        out += self.patch("top", [(-w * .72, cowl + .015), (w * .72, cowl + .015), (w * .66, cowl + .075), (-w * .66, cowl + .075)], "trim", .003)
        for s in (0, 1):  # wipers
            foot = -.1 - s * .5
            out += self.seam("front", [(foot, self.screen[0] - .005), (foot + .25, self.screen[0] + .02), (foot + .56, self.screen[0] + .035 + .02 * s)], "ink", .008, lift=.012)
        out += [pipe([(.0, self.cabin[0] + .75, self.line(self.cabin[0] + .75) - .01), (0, self.cabin[0] + .58, self.line(self.cabin[0] + .75) + .06)], .006, "ink", 5)] if self.name == "hatch" else []
        return out + self.inside()

    def plates(self, front, rear):
        out = []
        for s, z in ((1, front), (-1, rear)):
            y = self.cast("front" if s > 0 else "rear", 0, z)[0].y + s * .012
            out += [box((0, y, z), (.44, .014, .115), "white", .004), writing(self.plate, .088, (0, y + s * .0085, z), (-s, 0, 0), (0, 0, 1), "ink")]
        return out

    def inside(self):
        out = []
        add = out.append
        x, low, seat = self.wide * .215, self.floor + .17, .22 if self.name != "hatch" else .13
        lean = Matrix.Rotation(math.radians(16), 4, "X")
        for s in (-x, x):
            add(box((s, seat, low + .12), (.47, .48, .17), "seat", .04))
            add(box((s, seat - .29, low + .42), (.45, .13, .56), "seat", .045, lean))
            add(box((s, seat - .4, low + .77), (.24, .08, .15), "seat", .03, lean))
        wide = self.wide - .34
        add(box((0, self.rear + .42, low + .16), (wide, .44, .17), "seat", .04))
        add(box((0, self.rear + .15, low + .45), (wide - .06, .13, .5), "seat", .04, lean))
        dash = self.cabin[1] - .24
        add(box((0, dash, self.waist(.8) - .1), (wide, .4, .17), "dash", .04))
        add(box((x, dash - .13, self.waist(.8) - .01), (.36, .16, .05), "dash", .02))
        return out

    def helm(self):
        """The steering wheel. The saloon's is placed in src/models.ts too."""
        out = []
        add = out.append
        hub = self.hub()
        wheel = Matrix.Translation(hub) @ Matrix.Rotation(math.radians(64), 4, "X")
        add(pipe([wheel @ Vector((.18 * math.cos(a), .18 * math.sin(a), 0)) for a in (k / 18 * math.tau for k in range(18))], .013, "ink", 5, True))
        add(pipe([wheel @ Vector((-.17, 0, 0)), wheel @ Vector((.17, 0, 0))], .015, "ink", 5))
        add(pipe([hub, wheel @ Vector((0, 0, -.2))], .02, "ink", 5))
        return out

    def hub(self):
        return Vector((self.wide * .215, (.22 if self.name != "hatch" else .13) + .32, self.floor + .67))

    def driver(self):
        """On the right."""
        out = []
        add = out.append
        x, low, seat = self.wide * .215, self.floor + .17, .22 if self.name != "hatch" else .13
        lean = Matrix.Rotation(math.radians(16), 4, "X")
        tall = self.line(-.3) - 1.4  # moves heads up with the roof
        hub, y = self.hub(), seat - .14
        add(box((x, y, low + .42), (.38, .22, .48), "cloth", .08, lean))
        neck = low + .68 + tall * .3
        add(lathe([(.05, -.05), (.05, .06)], "skin", 8, (x, y - .05, neck), "Z"))
        add(lathe([(.02, -.12), (.07, -.09), (.088, -.02), (.09, .04), (.07, .1), (.02, .125)], "skin", 14, (x, y - .035, neck + .12), "Z"))
        add(lathe([(.098, .045), (.097, .075), (.078, .118), (.02, .14)], "hair", 14, (x, y - .046, neck + .12), "Z"))
        for s in (-1, 1):
            add(pipe([(x + s * .2, y, low + .6), (x + s * .23, y + .18, low + .42), hub + Vector((s * .15, -.03, .04))], .045, "cloth", 7))
        return out

    def saloon(self):
        out = self.plates(.4, .8)
        # A bright bar over a black grille, running out into narrow lamps.
        out += self.patch("nose", corners([(-34, .56), (34, .56), (36, .69), (-36, .69)], .02), "gloss", .004)
        out += self.patch("nose", [(-34, .635), (0, .615), (34, .635), (35, .685), (0, .672), (-35, .685)], "chrome", .016)
        out += self.seam("nose", [(-32, .585), (0, .577), (32, .585)], "steel", .004, lift=.008)
        lamp = [(33, .57), (46, .575), (62, .655), (73, .755), (64, .75), (48, .715), (35, .69)]
        out += self.patch("nose", lamp, "gloss", .005, True)
        out += self.patch("nose", [(37, .6), (46, .595), (58, .66), (62, .705), (48, .69), (38, .67)], "clear", .009, True)
        out += self.patch("nose", [(40, .615), (44, .612), (44, .668), (40, .66)], "gloss", .012, True)
        out += self.seam("nose", [(36, .578), (47, .584), (62, .665), (71, .745)], "lamp", .006, True, .008)
        out += self.patch("nose", corners([(-27, .24), (27, .24), (24, .36), (-24, .36)], .02), "trim", .004)
        out += self.patch("nose", [(35, .29), (52, .29), (56, .4), (50, .41)], "trim", .004, True)
        out += self.patch("nose", corners([(45, .315), (49, .315), (49, .365), (45, .365)], 1.6), "lamp", .01, True)
        # Tail: lamps shaped like a C, a black lower edge, and a lip on the boot.
        out += self.patch("tail", [(33, .95), (56, .93), (72, .915), (74, .87), (60, .72), (52, .70), (48, .73), (56, .85), (52, .885), (34, .9)], "deep", .005, True)
        out += self.patch("tail", [(37, .94), (56, .92), (69, .905), (69, .89), (54, .9), (37, .915)], "red", .009, True)
        out += self.patch("tail", [(60, .87), (66, .865), (57, .735), (53, .725)], "red", .009, True)
        out += self.patch("tail", [(50, .78), (55, .855), (47, .87), (42, .86), (44, .8)], "white", .004, True)
        out += self.patch("tail", corners([(-38, .22), (38, .22), (36, .32), (-36, .32)], .02), "trim", .004)
        out += self.patch("tail", [(42, .34), (60, .37), (58, .43), (45, .42)], "trim", .004, True)
        out += self.seam("tail", [(-31, .9), (-29, .62), (29, .62), (31, .9)])
        lip = [Vector((x, -2.17 + .1 * (x / .75) ** 2, 1.065 - .03 * (x / .75) ** 2)) for x in np.linspace(-.72, .72, 13)]
        out.append(rounded(prism([p + Vector((0, .1, -.015)) for p in lip] + [p + Vector((0, -.05, .025)) for p in reversed(lip)],
                                 [p + Vector((0, .1, -.05)) for p in lip] + [p + Vector((0, -.05, .008)) for p in reversed(lip)], "paint"), .004))
        return out

    def family(self):
        out = self.plates(.43, .83)
        out += self.patch("nose", corners([(-29, .56), (29, .56), (33, .72), (-33, .72)], .02), "gloss", .004)
        out += self.patch("nose", [(-33, .665), (-16, .63), (16, .63), (33, .665), (34, .745), (18, .72), (-18, .72), (-34, .745)], "chrome", .018)
        for z in (.58, .605):
            out += self.seam("nose", [(-27, z), (27, z)], "steel", .004, lift=.008)
        out += self.patch("nose", [(33, .60), (50, .615), (66, .70), (74, .79), (60, .785), (46, .765), (34, .745)], "gloss", .005, True)
        out += self.patch("nose", [(36, .625), (50, .64), (63, .705), (69, .765), (58, .765), (46, .745), (37, .725)], "clear", .009, True)
        out += self.patch("nose", corners([(43, .65), (50, .655), (50, .725), (43, .72)], 2), "chrome", .013, True)
        out += self.patch("nose", [(61, .72), (67, .765), (62, .762), (57, .745)], "amber", .013, True)
        out += self.patch("nose", corners([(-24, .25), (24, .25), (22, .34), (-22, .34)], .02), "trim", .004)
        out += self.patch("nose", [(33, .33), (54, .36), (58, .45), (34, .42)], "trim", .004, True)
        out += self.patch("nose", corners([(45, .365), (50, .365), (50, .42), (45, .42)], 1.8), "lamp", .01, True)
        # Tail: three-cornered lamps wrapping round the wings.
        out += self.patch("tail", [(36, .84), (58, .80), (74, .90), (76, .965), (58, .975), (38, .95)], "deep", .005, True)
        out += self.seam("tail", [(36, .84), (58, .80), (74, .90), (76, .965), (58, .975), (38, .95)], "gloss", .005, True, .004, True)
        out += self.patch("tail", [(47, .885), (60, .87), (72, .915), (73, .95), (58, .96), (48, .945)], "red", .009, True)
        out += self.patch("tail", [(38, .855), (57, .818), (64, .855), (46, .872), (38, .875)], "white", .009, True)
        out += self.seam("tail", [(-20, .915), (20, .915)], "chrome", .013, lift=.008)
        out += self.seam("tail", [(-33, .95), (-31, .64), (31, .64), (33, .95)])
        out += self.patch("tail", corners([(-32, .24), (32, .24), (30, .33), (-30, .33)], .02), "trim", .004)
        out += self.patch("tail", [(50, .42), (58, .42), (58, .47), (50, .47)], "red", .006, True)
        out += self.seam("side", [(self.front - .45, .38), (self.rear + .5, .42)], "chrome", .008, True, .002)
        return out

    def hatch(self):
        out = self.plates(.43, .47)
        # Large squarish lamps, slots in a painted face, and slats low down.
        lamp = [(30, .6), (49, .6), (57, .655), (58, .765), (50, .8), (31, .77)]
        out += self.patch("nose", corners(lamp, 2), "gloss", .005, True)
        def about(s):
            return [(44 + (a - 44) * s, .695 + (z - .695) * s) for a, z in lamp]
        out += self.seam("nose", about(.97), "chrome", .006, True, .006, True)
        out += self.patch("nose", about(.84), "clear", .009, True)
        out += self.patch("nose", [(40 + 5.2 * math.cos(a), .695 + .062 * math.sin(a)) for a in (k / 16 * math.tau for k in range(16))], "chrome", .013, True)
        out += self.patch("nose", [(40 + 3 * math.cos(a), .695 + .036 * math.sin(a)) for a in (k / 12 * math.tau for k in range(12))], "lamp", .017, True)
        out += self.patch("nose", [(51, .64), (55, .67), (55.5, .74), (51, .76)], "amber", .013, True)
        for k in range(4):
            a = 9 + k * 2.6
            out += self.patch("nose", [(a, .655), (a + 1.4, .655), (a + 1.4, .73), (a, .73)], "ink", .003)
        out += self.patch("nose", corners([(-38, .345), (38, .345), (40, .5), (-40, .5)], .02), "trim", .003)
        for z in (.385, .425, .465):
            out += self.seam("nose", [(-37, z), (37, z)], "paint", .011, lift=.004)
        # Tail: a big window, a painted hatch, and lamps down in the bumper.
        out += self.seam("tail", [(-41, .9), (-40, .575), (40, .575), (41, .9)])
        out += self.patch("tail", corners([(21, .435), (40, .435), (40, .52), (21, .52)], .02), "gloss", .004, True)
        out += self.patch("tail", [(28, .447), (39, .447), (39, .508), (28, .508)], "red", .008, True)
        out += self.patch("tail", [(22, .447), (27.3, .447), (27.3, .508), (22, .508)], "white", .008, True)
        y = self.cast("rear", 0, .72)[0].y
        out.append(box((0, y - .008, .72), (.2, .03, .045), "paint", .01))
        out += self.seam("rear", [(.02, 1.0), (-.12, 1.03), (-.34, 1.035)], "ink", .009, lift=.015)
        return out

    # --- for a distance, and the wheels ---

    def far(self):
        body = self.loft(fine=False)
        skin = self.tree(body)
        def on(view, outline, stuff, both=False, lift=.022):
            return self.patch(view, outline, stuff, lift, both, skin, False)
        out = [body]
        for y0, y1 in self.windows:
            w = self.window(y0, y1)
            half = len(w) // 2
            out += on("side", [w[0], w[half - 1], w[half], w[(half + len(w) - 1) // 2], w[-1]], "window", True)
        for view, (low, high, wide, narrow) in (("front", self.screen), ("rear", self.back)):
            out += on(view, [(-wide, low), (wide, low), (narrow, high), (-narrow, high)], "window")
        tall = self.name != "saloon"
        lamps = {"saloon": ((.6, .7), (.76, .93)), "family": ((.63, .75), (.83, .96)), "hatch": ((.62, .77), (.44, .52))}[self.name]
        a, b = (30, 52) if self.name == "hatch" else (36, 62)
        out += on("nose", [(a, lamps[0][0]), (b, lamps[0][0] + .03 * tall), (b, lamps[0][1]), (a, lamps[0][1])], "lamp", True, .045)
        out += on("tail", [(a, lamps[1][0]), (b, lamps[1][0]), (b, lamps[1][1]), (a, lamps[1][1])], "red", True, .035)
        out += on("nose", [(-26, .36), (26, .36), (30, .5 if self.name == "hatch" else .68), (-30, .5 if self.name == "hatch" else .68)], "trim")
        if self.name != "hatch":
            out += on("nose", [(-30, .64), (30, .64), (30, .7), (-30, .7)], "chrome", lift=.032)
        for y in (self.front, self.rear):
            for s in (-1, 1):
                x = self.half(y, self.radius + .2)
                out.append(lathe([(self.radius + .05, .55 * s), (self.radius + .05, (x + .004) * s)], "ink", 12, (0, y, self.radius + .01)))
                out.append(lathe([(self.radius, .55 * s), (self.radius, (x + .012) * s)], "tyre", 12, (0, y, self.radius)))
                out.append(lathe([(self.radius * .62, .6 * s), (self.radius * .62, (x + .018) * s)], "alloy", 8, (0, y, self.radius)))
        return out

    def wheel(self):
        r, w = self.radius, .1 if self.name == "saloon" else .09 if self.name == "family" else .078
        rim = r * (.69 if self.name == "saloon" else .67 if self.name == "family" else .66)
        out = [lathe([(rim, -w + .01), (rim + .03, -w), (r - .012, -w + .012), (r, -w + .04), (r, w - .04), (r - .012, w - .012), (rim + .03, w), (rim, w - .01), (rim, -w + .01)],
                     "tyre", 36, ring=True),
               lathe([(rim + .004, w - .012), (rim + .002, w - .002), (rim - .012, w - .004), (rim - .016, .0), (rim - .016, -w + .02)], "alloy", 36, ring=True)]
        def blade(a, inner, outer, narrow, wide, deep, stuff):
            """A spoke, from the hub out to the rim."""
            def at(d, half, x):
                return Vector((x, d * math.cos(a) - half * math.sin(a), d * math.sin(a) + half * math.cos(a)))
            face = [at(inner, -narrow, deep + .012), at(outer, -wide, deep), at(outer, wide, deep), at(inner, narrow, deep + .012)]
            return rounded(prism(face, [p - Vector((.03, 0, 0)) for p in face], stuff), .004, 1)
        if self.name == "hatch":  # a silver cover with openings
            out.append(lathe([(rim - .004, w - .016), (rim - .02, w - .004), (rim * .55, w - .002), (.03, w + .002), (.004, w + .003)], "alloy", 36))
            for k in range(5):
                a = k / 5 * math.tau + math.pi / 2
                hole = corners([(rim * .42, -.018), (rim * .82, -.036), (rim * .82, .036), (rim * .42, .018)], .012)
                spots = [Vector((w + .0005, d * math.cos(a) - h * math.sin(a), d * math.sin(a) + h * math.cos(a))) for d, h in hole]
                out.append(prism(spots, [p - Vector((.02, 0, 0)) for p in spots], "ink"))
            return out
        out.append(lathe([(rim - .014, .0), (.06, .012), (.01, .012)], "ink", 28))
        out.append(lathe([(.062, .01), (.06, w - .02), (.045, w - .012), (.004, w - .01)], "alloy", 20))
        spokes = 5 if self.name == "saloon" else 7
        for k in range(spokes):
            a = k / spokes * math.tau + math.pi / 2
            if self.name == "saloon":  # pairs, dark between
                out.append(blade(a, .03, rim - .01, .02, .04, w - .034, "gloss"))
                out += [blade(a + s * .13, .045, rim - .008, .011, .014, w - .02, "alloy") for s in (-1, 1)]
            else:
                out.append(blade(a, .04, rim - .008, .015, .023, w - .02, "alloy"))
            out.append(box((w - .008, .034 * math.cos(a + .6), .034 * math.sin(a + .6)), (.01, .011, .011), "steel"))
        return out


# --- output ----------------------------------------------------------------------------

def look(name, alpha):
    """Shows the paint in the object's own colour."""
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    tint, own, uv, split, mix = (nodes.new(f"ShaderNode{n}") for n in ("VertexColor", "ObjectInfo", "UVMap", "SeparateXYZ", "MixRGB"))
    tint.layer_name, uv.uv_map = "Color", "UVMap"
    links.new(uv.outputs[0], split.inputs[0])
    links.new(split.outputs[1], mix.inputs[0])
    links.new(tint.outputs["Color"], mix.inputs[1])
    links.new(own.outputs["Color"], mix.inputs[2])
    links.new(mix.outputs[0], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = .25
    shader.inputs["Alpha"].default_value = alpha
    return made


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    solid, clear = look("car", 1), look("car-glass", .45)
    done = {}
    for name in CARS:
        car = Car(name)
        parts = {"body": car.common() + getattr(car, name)(), "glass": car.glass(), "driver": car.driver() + car.helm(), "far": car.far(), "wheel": car.wheel()}
        if name == "saloon":
            parts["helm"] = car.helm()
        for part, things in parts.items():
            done[f"{name}-{part}"] = bake(f"{name}-{part}", things, WHITE, clear if part == "glass" else solid)
        for ob in {car.solid, *(ob for things in parts.values() for ob in things)}:
            bpy.data.objects.remove(ob)

    (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/cars.glb"), export_format="GLB", export_yup=True,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False)
    # Set out side by side to look at, on their wheels.
    for i, (name, size) in enumerate(CARS.items()):
        for part, shift in (("body", 0), ("glass", 0), ("driver", 0), ("far", 7)):
            done[f"{name}-{part}"].location = (i * 2.6, shift, 0)
            done[f"{name}-{part}"].color = [*srgb(SHOWN[name]), 1]
        wheel = done[f"{name}-wheel"]
        for y in (size["front"], size["rear"]):
            for s in (-1, 1):
                copy = bpy.data.objects.new("wheel", wheel.data)
                copy.location, copy.rotation_euler = (i * 2.6 + s * size["track"], y, size["radius"]), (0, 0, 0 if s > 0 else math.pi)
                scene.collection.objects.link(copy)
        wheel.location = (-2, i, size["radius"])
    done["saloon-helm"].location = (-3, 0, 0)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/cars.blend"), compress=True)

    if "--preview" in sys.argv:
        out = sys.argv[sys.argv.index("--preview") + 1]
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = 2, (.8, .3, .6)
        world = bpy.data.worlds.new("w")
        world.use_nodes = True
        next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (.5, .62, .75, 1)
        scene.world = world
        camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        floor = thing([(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [(0, 1, 2, 3)], "inside")
        for ob in (sun, camera):
            scene.collection.objects.link(ob)
        scene.camera = camera
        scene.view_settings.view_transform = "Standard"
        scene.render.resolution_x, scene.render.resolution_y = 900, 560
        camera.data.lens = 50
        for i, name in enumerate(CARS):
            for ob in scene.objects:
                if ob.type == "MESH" and ob is not floor:
                    ob.hide_render = abs(ob.location.x - i * 2.6) > 1.2
            for view, at in (("front", (3.4, 5.4, 1.7)), ("rear", (3.4, -5.4, 1.9)), ("side", (7, 0, 1.0)), ("far", (3.4, 12.4, 1.7)), ("nose", (1.5, 5, 1.0)), ("tail", (1.5, -5, 1.1))):
                camera.location = Vector((i * 2.6, 0, 0)) + Vector(at)
                camera.data.lens = 75 if view in ("nose", "tail") else 50
                aim = Vector((i * 2.6, 7 if view == "far" else 0, .65))
                camera.rotation_euler = (aim - camera.location).to_track_quat("-Z", "Y").to_euler()
                scene.render.filepath = f"{out}/car-{name}-{view}.png"
                bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
