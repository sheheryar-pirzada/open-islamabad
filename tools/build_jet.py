"""Model an F-16 of the Pakistan Air Force in Blender, as flown at an air show: no weapons, and smoke pods on the wing tips.

    npm run jet

Writes art/blender/jet.blend, to look at or adjust, and public/models/jet.glb for the game.
Modelled by eye from photos and the published sizes, with a made-up number.

Names in the .glb: body, glass (the canopy), visor (the glass the pilot reads through), pilot, and the
parts that move, each drawn where it is at rest: flap-l, flap-r, tail-l, tail-r, rudder, and the speed
brakes brake-lu, brake-ld, brake-ru and brake-rd. Their hinges are in src/jet-model.ts, and are printed
by this script. The jet faces +y here, which is -z in the game, and the origin is near its middle, level
with the wings. Colours are on the vertices. The first texture coordinate is how shiny a part is.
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
MIDDLE = 8.4  # metres from the tip of the nose to the origin
# Lengths along the jet are given as metres back from the tip of the nose.
PALETTE = {  # colour, shine
    "skin": ("#8f989e", .42), "radome": ("#6f777d", .35), "dark": ("#3c4145", .3), "seam": ("#5d656a", .2),
    "duct": ("#7d8383", .1), "black": ("#121314", .15), "metal": ("#5b5753", .75), "petal": ("#3f3c3a", .6),
    "hot": ("#1b1816", .3), "tub": ("#4a5154", .1), "panel": ("#2b2f31", .12), "screen": ("#1f5a3c", .7),
    "seat": ("#3b3f38", .1), "suit": ("#566048", .05), "helmet": ("#d9dcda", .7), "mask": ("#2a2d2c", .2),
    "gold": ("#8a6a1c", 1), "green": ("#0b6434", .5), "white": ("#eef0ec", .5), "red": ("#c02a20", .8),
    "strap": ("#8b8672", .05), "glass": ("#3d3a2a", 1), "clear": ("#9fc4b2", 1), "pod": ("#e6e8e4", .5),
}
UPPER, LOWER = "#737c83", "#aab2b6"  # the paint above, and below


# --- shapes ------------------------------------------------------------------------

def thing(verts, faces, stuff):
    mesh = bpy.data.meshes.new(stuff)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.materials.append(material(stuff))
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    ob = bpy.data.objects.new(stuff, mesh)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def at(x, back, z):
    return Vector((x, MIDDLE - back, z))


def tube(rings, stuff, ends=(True, True)):
    """Joins rings of as many points each."""
    n = len(rings[0])
    faces = [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for i in range(len(rings) - 1) for k in range(n)]
    if ends[0]:
        faces.append(tuple(range(n)))
    if ends[1]:
        faces.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
    return thing([p for ring in rings for p in ring], faces, stuff)


def box(middle, size, stuff, round_by=0.0, turn=None):
    x, y, z = (s / 2 for s in size)
    m = Matrix.Translation(middle) @ (turn or Matrix())
    p = [m @ Vector((a * x, b * y, c * z)) for a in (-1, 1) for b, c in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    ob = tube([p[:4], p[4:]], stuff)
    if round_by:
        bevel = ob.modifiers.new("round", "BEVEL")
        bevel.width, bevel.segments = round_by, 2
    return ob


def lathe(profile, stuff, sides=30, x=0.0, z=0.0, ends=(False, False)):
    """Spins (radius, metres back) points round a line along the jet."""
    return tube([[at(x + r * math.cos(a), back, z + r * math.sin(a)) for a in (k / sides * math.tau for k in range(sides))]
                 for r, back in profile], stuff, ends)


def smooth(rows, step):
    """Fills in rows of numbers, sorted by their first, along a curve through them all."""
    rows = np.array(rows, float)
    s = rows[:, 0]
    slope = np.gradient(rows, s, axis=0)
    out = []
    for i in range(len(rows) - 1):
        gap = s[i + 1] - s[i]
        n = max(1, round(gap / step))
        for t in np.arange(n) / n:
            a, b = (1 + 2 * t) * (1 - t) ** 2, t * (1 - t) ** 2
            c, d = t * t * (3 - 2 * t), t * t * (t - 1)
            row = a * rows[i] + b * gap * slope[i] + c * rows[i + 1] + d * gap * slope[i + 1]
            row[0] = s[i] + t * gap
            out.append(row)
    return [*out, rows[-1]]


def oval(half, top, bottom, middle, square_top, square_bottom, sides=40):
    """A ring that is as square as asked: 1 is a diamond, 2 an ellipse, and more is nearer a box."""
    ring = []
    for k in range(sides):
        a = k / sides * math.tau
        c, s = math.cos(a), math.sin(a)
        n = square_top if s >= 0 else square_bottom
        reach = (top - middle) if s >= 0 else (middle - bottom)
        ring.append((math.copysign(abs(c) ** (2 / n), c) * half, middle + math.copysign(abs(s) ** (2 / n), s) * reach))
    return ring


# --- the body ------------------------------------------------------------------------

# back, half the width, top, bottom, height where it is widest, and how square above and below
HULL = [
    (0.00, .015, -.065, -.095, -.08, 2, 2), (.12, .06, -.01, -.15, -.08, 2, 2), (.4, .15, .08, -.235, -.075, 2, 2), (.9, .265, .22, -.345, -.07, 2, 2),
    (1.6, .385, .375, -.45, -.05, 2, 2.1), (2.4, .475, .51, -.52, -.03, 2, 2.2), (3.0, .52, .59, -.55, -.01, 2.1, 2.3), (4.0, .57, .66, -.57, 0, 2.2, 2.4),
    (5.0, .62, .73, -.58, 0, 2.1, 2.4), (5.8, .69, .86, -.6, 0, 1.8, 2.4), (6.5, .77, 1.0, -.66, 0, 1.6, 2.4), (7.5, .88, .97, -.78, 0, 1.55, 2.4),
    (9.0, .96, .86, -.88, 0, 1.6, 2.4), (10.5, .95, .77, -.85, 0, 1.7, 2.3), (12.0, .82, .68, -.73, 0, 1.9, 2.1), (13.0, .67, .62, -.63, 0, 2, 2), (13.45, .6, .6, -.6, 0, 2, 2),
]
# The intake below, as far as where it has sunk into the belly.
INTAKE = [
    (4.6, .62, -.67, -1.24, -.93, 3, 2.3), (5.2, .68, -.62, -1.3, -.93, 3, 2.3), (6.5, .76, -.45, -1.27, -.85, 3, 2.3),
    (8.0, .82, -.25, -1.16, -.72, 3, 2.3), (9.5, .82, -.1, -1.0, -.6, 3, 2.3), (11.0, .7, -.1, -.82, -.5, 3, 2.3), (12.2, .5, -.1, -.66, -.4, 3, 2.3),
]
# The thin edge from beside the cockpit, which the wings grow out of, and the shelf behind them.
EDGE = [
    (3.5, .40, .03, -.03, 0, 1.3, 1.3), (4.2, .66, .07, -.07, 0, 1.3, 1.3), (5.2, .86, .13, -.13, 0, 1.3, 1.3), (6.1, 1.04, .2, -.2, 0, 1.4, 1.4), (6.9, 1.2, .27, -.28, 0, 1.5, 1.5),
    (8.0, 1.3, .32, -.34, 0, 1.6, 1.6), (10.0, 1.32, .32, -.34, 0, 1.7, 1.7), (11.5, 1.3, .28, -.3, 0, 2.2, 2.2), (12.4, 1.27, .22, -.24, 0, 3, 3), (13.3, 1.24, .17, -.19, 0, 4, 4),
]


def loft(rows, stuff, step=.22, sides=40, slant=0.0, ends=(True, True), grow=0.0):
    rings = []
    for back, half, top, bottom, middle, above, below in smooth(rows, step):
        lean = slant * max(0, 1 - (back - rows[0][0]) / .9)
        rings.append([at(x * (1 + grow), back + lean * (top - z), z) for x, z in oval(half, top, bottom, middle, above, below, sides)])
    return tube(rings, stuff, ends)


def hull():
    body = loft(HULL, "skin", .2, 48)
    # The nose cone is another colour, and the cockpit is cut out.
    body.data.materials.append(material("radome"))
    body.data.materials.append(material("tub"))
    for face in body.data.polygons:
        if MIDDLE - face.center.y < 1.62:
            face.material_index = 1
    cut = box(at(0, 4.32, .62), (.76, 2.5, 1.3), "tub")
    for name in ("radome", "tub"):
        cut.data.materials.append(material(name))
    for face in cut.data.polygons:
        face.material_index = 2
    cut.data.materials[0] = material("skin")
    m = body.modifiers.new("cut", "BOOLEAN")
    m.operation, m.object, m.solver = "DIFFERENCE", cut, "EXACT"
    done = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    for ob in (body, cut):
        bpy.data.objects.remove(ob)
    ob = bpy.data.objects.new("hull", done)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def intake():
    slant = .3
    out = [loft(INTAKE, "skin", .25, 40, slant, (False, True))]
    # The mouth: a thin lip, then a pale duct running back into the dark.
    first = INTAKE[0]
    rings = []
    for deep, thin, along in ((0, 0, 0), (.0, .035, -.02), (.3, .06, 0), (.8, .09, 0), (2.4, .2, 0)):
        _, half, top, bottom, middle, above, below = smooth(INTAKE, .1)[min(round(deep / .1), 25)]
        rings.append([at(x, first[0] + deep + along + slant * max(0, 1 - deep / .9) * (top - z), z)
                      for x, z in oval(half - thin, top - thin, bottom + thin, middle, above, below, 40)])
    out.append(tube(rings[:3], "skin", (False, False)))
    out.append(tube(rings[2:4], "duct", (False, False)))
    out.append(tube(rings[3:], "black", (False, True)))
    # What holds it clear of the belly.
    out.append(box(at(0, 5.4, -.6), (.42, 1.5, .2), "dark"))
    return out


def nozzle():
    out = [lathe([(.6, 13.42), (.615, 13.6), (.6, 13.75)], "metal", 45), lathe([(.6, 13.75), (.565, 14.1), (.5, 14.6), (.485, 14.62), (.47, 14.6)], "petal", 45),
           lathe([(.47, 14.6), (.5, 14.2), (.46, 13.6), (.44, 13.0)], "hot", 45), lathe([(.44, 13.0), (.14, 12.9), (.1, 13.1), (.01, 13.3)], "hot", 45, ends=(False, True))]
    for k in range(15):
        a = (k + .5) / 15 * math.tau
        side = Vector((-math.sin(a), 0, math.cos(a))) * .012
        path = [at(math.cos(a) * r, back, math.sin(a) * r) for r, back in ((.606, 13.76), (.571, 14.1), (.506, 14.59))]
        out.append(thing([p + side * s for p in path for s in (-1, 1)], [(0, 1, 3, 2), (2, 3, 5, 4)], "black"))
    return out


# --- wings and tails --------------------------------------------------------------------

class Plane:
    """A wing or a fin: straight edges between a root and a tip, and thin."""

    def __init__(self, root, tip, thick, place):
        """`root` and `tip` are each (out, front, back), and `place` turns (out, metres back, up) into a point."""
        self.root, self.tip, self.thick, self.place = root, tip, thick, place

    def spot(self, out, share):
        t = (out - self.root[0]) / (self.tip[0] - self.root[0])
        front, back = (self.root[i] + (self.tip[i] - self.root[i]) * t for i in (1, 2))
        return front + (back - front) * share, back - front

    def height(self, share, chord):
        # Round in front, thickest before the middle, and sharp behind.
        return self.thick * chord * (1.4845 * math.sqrt(share) - .63 * share - 1.758 * share ** 2 + 1.4215 * share ** 3 - .5075 * share ** 4) * .5 / .5

    def panel(self, inner, outer, start, end, stuff, steps=9):
        rings = []
        shares = [start + (end - start) * (k / steps) ** (1.6 if start == 0 else 1) for k in range(steps + 1)]
        for out in np.linspace(inner, outer, 5):
            top, bottom = [], []
            for share in shares:
                back, chord = self.spot(out, share)
                h = max(self.height(share, chord), .004)
                top.append(self.place(out, back, h))
                bottom.append(self.place(out, back, -h))
            rings.append([*top, *reversed(bottom)])
        return tube(rings, stuff)


def flat(side):
    return lambda out, back, up: at(side * out, back, up)


def drooped(side, root, angle):
    a = math.radians(angle)
    return lambda out, back, up: at(side * (root + (out - root) * math.cos(a) + up * math.sin(a)), back, -(out - root) * math.sin(a) + up * math.cos(a))


def upright(z0):
    return lambda out, back, up: at(up, back, z0 + out)


WING = ((0, 6.55, 11.5), (4.7, 10.5, 11.5), .043)
FLAP = (1.36, 3.5, .78)
TAIL = ((1.2, 12.1, 14.55), (2.79, 13.45, 14.62), .04)
FIN = ((0, 10.1, 14.0), (2.62, 12.88, 14.3), .045)
FIN_FOOT = .6
RUDDER = (.5, 2.0, .74)


def surfaces():
    """What stays still, and what moves, by name."""
    fixed, moving, hinges = [], {}, {}
    for side, name in ((-1, "l"), (1, "r")):
        wing = Plane(*WING, flat(side))
        fixed += [wing.panel(.9, 4.7, 0, FLAP[2] - .004, "skin", 12), wing.panel(FLAP[1] + .015, 4.7, FLAP[2] - .004, 1, "skin", 4),
                  wing.panel(.9, FLAP[0] - .015, FLAP[2] - .004, 1, "skin", 4)]
        moving[f"flap-{name}"] = [wing.panel(FLAP[0], FLAP[1], FLAP[2] + .004, 1, "skin", 4)]
        hinges[f"flap-{name}"] = [at(side * out, wing.spot(out, FLAP[2])[0], 0) for out in FLAP[:2]]
        # The rail, and the smoke pod on it.
        fixed.append(box(at(side * 4.74, 10.85, 0), (.09, 2.5, .11), "skin", .02))
        fixed.append(lathe([(.012, 9.02), (.045, 9.1), (.064, 9.3), (.064, 11.95), (.045, 12.0)], "pod", 14, side * 4.88, 0, (True, True)))
        for a in (45, 135, 225, 315):
            turn = Matrix.Rotation(math.radians(a), 4, "Y")
            for back, long in ((11.72, .36), (9.62, .16)):
                fixed.append(box(at(side * 4.88, back, 0) + turn @ Vector((.12, 0, 0)), (.13, long, .008), "dark", 0, turn))
        fixed.append(lathe([(.0645, 9.75), (.0665, 9.76), (.0665, 9.86), (.0645, 9.87)], "green", 14, side * 4.88, 0))
        tail = Plane(*TAIL, drooped(side, 1.2, 10))
        moving[f"tail-{name}"] = [tail.panel(1.285, 2.79, 0, 1, "skin", 10)]
        hinges[f"tail-{name}"] = [at(side * 1.2, 13.55, 0), at(side * 2.2, 13.55, -math.sin(math.radians(10)))]
        # Speed brakes: the end of the shelf on each side, which splits.
        for up, half in (("u", 1), ("d", -1)):
            shelf = [[at(side * x, back, z * half) for x, z in ((inner, .004), (1.235, .004), (1.235, thick), (inner, thick))]
                     for back, thick, inner in ((13.31, .165, .64), (13.8, .13, .66), (14.42, .05, .7))]
            moving[f"brake-{name}{up}"] = [tube(shelf, "skin")]
            hinges[f"brake-{name}{up}"] = [at(side * .7, 13.32, half * .1), at(side * 1.2, 13.32, half * .1)]
        # Fins under the tail.
        lean = math.radians(16)

        def under(out, back, up, side=side):
            return at(side * (.62 + out * math.sin(lean) + up * math.cos(lean)), back, -.42 - out * math.cos(lean) + up * math.sin(lean))
        fixed.append(Plane((0, 11.0, 12.75), (.82, 11.6, 12.6), .04, under).panel(0, .82, 0, 1, "skin", 6))
    fin = Plane(*FIN, upright(FIN_FOOT))
    fixed += [fin.panel(0, 2.62, 0, RUDDER[2] - .004, "skin", 10), fin.panel(RUDDER[1] + .012, 2.62, RUDDER[2] - .004, 1, "skin", 4),
              fin.panel(0, RUDDER[0] - .012, RUDDER[2] - .004, 1, "skin", 4)]
    moving["rudder"] = [fin.panel(RUDDER[0], RUDDER[1], RUDDER[2] + .004, 1, "skin", 4)]
    hinges["rudder"] = [at(0, fin.spot(out, RUDDER[2])[0], FIN_FOOT + out) for out in RUDDER[:2]]
    # The foot of the fin, which holds the parachute housing behind.
    foot = [(9.2, .1, .86, .5), (10.2, .15, .96, .5), (11.5, .17, .94, .5), (13.0, .17, .9, .5), (13.9, .15, .84, .5), (14.25, .09, .78, .56)]
    fixed.append(tube([[at(x, back, z) for x, z in oval(half, top, low, low + .1, 2.4, 3, 16)] for back, half, top, low in smooth(foot, .3)], "skin"))
    # A cap in the green of the flag.
    cap = Plane(*FIN, upright(FIN_FOOT))
    cap.thick *= 1.12
    fixed += [cap.panel(2.3, 2.635, 0, 1, "green", 8), cap.panel(2.22, 2.3, 0, 1, "white", 8)]
    return fixed, moving, hinges


# --- the cockpit --------------------------------------------------------------------------

CANOPY = [(2.72, .2, .575), (2.95, .31, .69), (3.3, .4, .87), (3.8, .455, 1.06), (4.4, .475, 1.19), (5.0, .47, 1.22), (5.6, .43, 1.17), (6.1, .36, 1.08), (6.5, .26, 1.0)]


def sill(back):
    return float(np.interp(back, [2.72, 3.4, 5.6, 6.5], [.52, .5, .56, .74]))


def bubble(start, end, stuff, grow=0.0, sides=22, step=.12):
    rings = []
    for back, half, top in smooth(CANOPY, step):
        if back < start - 1e-6 or back > end + 1e-6:
            continue
        low = sill(back)
        rings.append([at((half + grow) * math.copysign(abs(math.cos(a)) ** .8, math.cos(a)), back, low + (top + grow - low) * math.sin(a) ** .85) for a in (k / sides * math.pi for k in range(sides + 1))])
    n = len(rings[0])
    return thing([p for ring in rings for p in ring],
                 [(i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k) for i in range(len(rings) - 1) for k in range(n - 1)], stuff)


def canopy():
    glass = [bubble(2.72, 5.62, "glass"), bubble(5.72, 6.5, "glass")]
    frame = [bubble(5.6, 5.76, "dark", .008, 22, .04)]
    # Along the bottom on both sides.
    for side in (-1, 1):
        rows = [(back, half) for back, half, _ in smooth(CANOPY, .15)]
        ring = [[at(side * (half + x), back, sill(back) + z) for x, z in ((-.035, -.05), (.02, -.05), (.016, .022), (-.02, .022))] for back, half in rows]
        frame.append(tube(ring, "dark"))
    return glass, frame


def cockpit():
    out = []
    # The hood over the instruments, and the panel under it, with two screens.
    hood = [[at(x, back, z) for x, z in oval(half, top, .48, .49, 2.6, 6, 20)] for back, half, top in ((3.12, .3, .6), (3.4, .35, .72), (3.72, .35, .775), (3.8, .34, .77))]
    out.append(tube(hood, "panel"))
    out.append(box(at(0, 3.8, .3), (.7, .04, .55), "panel"))
    for side in (-1, 1):
        out.append(box(at(side * .21, 3.825, .56), (.15, .012, .15), "screen"))
        out.append(box(at(side * .3, 4.5, .28), (.16, 1.5, .2), "panel", .01))
        for k in range(5):
            out.append(box(at(side * .3, 4.0 + k * .2, .385), (.1, .12, .012), "tub"))
    out.append(box(at(0, 3.825, .47), (.14, .012, .22), "black"))
    out.append(box(at(.29, 4.3, .46), (.035, .035, .16), "black", .01))  # the stick, at the pilot's right hand
    out.append(box(at(-.29, 4.25, .43), (.06, .12, .09), "black", .02))  # and the throttle
    # The seat, leaning well back.
    lean = Matrix.Rotation(math.radians(28), 4, "X")
    out.append(box(at(0, 5.02, .48), (.4, .13, 1.0), "seat", .02, lean))
    out.append(box(at(0, 5.28, .93), (.3, .14, .22), "dark", .02, lean))
    out.append(box(at(0, 4.6, .1), (.4, .6, .14), "seat", .02))
    # The hatches and such on the deck behind.
    out.append(box(at(0, 5.72, .86), (.36, .5, .08), "panel", .02))
    return out


def visor():
    glass = [thing([at(-.105, 3.72, .8), at(.105, 3.72, .8), at(.095, 3.86, 1.035), at(-.095, 3.86, 1.035)], [(0, 1, 2, 3)], "clear")]
    frame = []
    for side in (-1, 1):
        frame.append(tube([[at(side * x, back + d, z) for x, d in ((.104 - s, 0), (.112 - s, 0), (.112 - s, .012), (.104 - s, .012))] for back, z, s in ((3.7, .76, 0), (3.86, 1.035, .009))], "black"))
    frame.append(box(at(0, 3.66, .785), (.2, .16, .05), "black", .012))
    return glass, frame


def pilot():
    def limb(points, stuff, sides=10):
        rings = []
        for i, (p, r) in enumerate(points):
            a, b = points[max(i - 1, 0)][0], points[min(i + 1, len(points) - 1)][0]
            way = (b - a).normalized()
            side = way.cross(Vector((.1, .2, .97))).normalized()
            up = side.cross(way)
            rings.append([p + (side * math.cos(t) + up * math.sin(t)) * r for t in (k / sides * math.tau for k in range(sides))])
        return tube(rings, stuff)

    def ball(middle, size, stuff, start=0.0, end=math.pi, sides=18):
        return tube([[middle + Vector((size[0] * math.sin(b) * math.cos(a), size[1] * math.sin(b) * math.sin(a), size[2] * math.cos(b))) for a in (k / sides * math.tau for k in range(sides))]
                     for b in np.linspace(start + .03, end - .03, 10)], stuff)
    out = [limb([(at(0, 4.72, .2), .16), (at(0, 4.77, .42), .175), (at(0, 4.83, .62), .185), (at(0, 4.84, .74), .12), (at(0, 4.82, .82), .06)], "suit", 14)]
    head = at(0, 4.76, .965)
    out += [ball(head, (.125, .145, .14), "helmet"), ball(head + Vector((0, .022, .012)), (.118, .135, .105), "panel", .75, 2.05),
            box(head + Vector((0, .13, -.075)), (.09, .1, .1), "mask", .025)]
    out.append(limb([(head + Vector((0, .17, -.1)), .02), (at(.05, 4.5, .72), .02), (at(.13, 4.62, .5), .02)], "mask", 8))
    for side in (-1, 1):
        out.append(limb([(at(side * .17, 4.83, .7), .07), (at(side * .27, 4.68, .5), .055), (at(side * .29, 4.42, .47), .045), (at(side * .29, 4.3, .5), .05)], "suit"))
        out.append(ball(at(side * .29, 4.28, .5), (.045, .06, .045), "strap"))
        out.append(limb([(at(side * .1, 4.7, .24), .085), (at(side * .13, 4.3, .36), .075), (at(side * .12, 3.95, .16), .055)], "suit"))
        out.append(box(at(side * .085, 4.655, .56), (.04, .012, .32), "strap", 0, Matrix.Rotation(math.radians(14), 4, "X")))
    return out


# --- markings ---------------------------------------------------------------------------------

class Skin:
    """Lays markings on what has been built."""

    def __init__(self, things):
        verts, faces = [], []
        graph = bpy.context.evaluated_depsgraph_get()
        for ob in things:
            mesh = ob.evaluated_get(graph).to_mesh()
            start = len(verts)
            verts += [v.co.copy() for v in mesh.vertices]
            faces += [[start + i for i in p.vertices] for p in mesh.polygons]
        self.tree = BVHTree.FromPolygons(verts, faces)

    def lay(self, points, faces, stuff, way, lift=.006):
        """Drops points along `way` until they touch. Faces with any that miss are left out."""
        way = Vector(way).normalized()
        spots = []
        for p in points:
            hit = self.tree.ray_cast(Vector(p) - way * 3, way, 6)[0]
            spots.append(hit - way * lift if hit else None)
        good = [f for f in faces if all(spots[i] is not None for i in f)]
        if not good:
            raise SystemExit(f"A {stuff} marking missed the jet")
        ob = thing([s if s is not None else Vector() for s in spots], good, stuff)
        # Facing out, whichever way round they were given.
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.normal_update()
        for f in bm.faces:
            if f.normal.dot(way) > 0:
                f.normal_flip()
        bm.to_mesh(ob.data)
        bm.free()
        return ob

    def disc(self, middle, right, up, inner, outer, stuff, way, lift=.006, sides=32):
        right, up = Vector(right).normalized(), Vector(up).normalized()
        radii = np.linspace(inner, outer, 4)
        points = [Vector(middle) + (right * math.cos(a) + up * math.sin(a)) * r for r in radii for a in (k / sides * math.tau for k in range(sides))]
        return self.lay(points, [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k) for i in range(3) for k in range(sides)], stuff, way, lift)

    def sheet(self, corner, across, up, stuff, way, lift=.006, n=10):
        corner, across, up = Vector(corner), Vector(across), Vector(up)
        points = [corner + across * (i / n) + up * (j / n) for j in range(n + 1) for i in range(n + 1)]
        return self.lay(points, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)], stuff, way, lift)

    def line(self, path, width, stuff, way, lift=.004, step=.12):
        """A thin strip through some points."""
        path = [Vector(p) for p in path]
        spots = [path[0]]
        for a, b in zip(path, path[1:]):
            n = max(1, round((b - a).length / step))
            spots += [a + (b - a) * ((k + 1) / n) for k in range(n)]
        way = Vector(way).normalized()
        points = []
        for i, p in enumerate(spots):
            along = (spots[min(i + 1, len(spots) - 1)] - spots[max(i - 1, 0)]).normalized()
            side = along.cross(way).normalized() * width / 2
            points += [p - side, p + side]
        return self.lay(points, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(len(spots) - 1)], stuff, way, lift)

    def writing(self, text, size, middle, right, up, stuff, way):
        curve = bpy.data.curves.new(text, "FONT")
        curve.body, curve.size, curve.align_x, curve.align_y, curve.resolution_u = text, size, "CENTER", "CENTER", 2
        curve.offset = size * .015
        ob = bpy.data.objects.new(text, curve)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(ob)
        right, up = Vector(right).normalized(), Vector(up).normalized()
        points = [Vector(middle) + right * v.co.x + up * v.co.y for v in mesh.vertices]
        return self.lay(points, [tuple(p.vertices) for p in mesh.polygons], stuff, way, .007)

    def flag(self, corner, across, up, way):
        """Pakistan's flag, with the white at the start of `across`, as (corner, across, up)."""
        corner, across, up = Vector(corner), Vector(across), Vector(up)
        tall = up.length
        out = [self.sheet(corner, across / 4, up, "white", way, .006, 6), self.sheet(corner + across / 4, across * .75, up, "green", way, .006, 6)]
        right, high = across.normalized(), up.normalized()
        middle = corner + across * .625 + up * .5
        point = lambda x, y: middle + (right * x + high * y) * tall
        # The moon: between an outer circle and one shifted towards the top corner.
        shift = Vector((.075 * math.cos(.72), .075 * math.sin(.72)))
        n = 24
        ring = []
        for k in range(n + 1):
            a = .72 + .62 + (math.tau - 1.24) * k / n
            outer = Vector((math.cos(a), math.sin(a))) * .3
            # Straight in from there to the inner circle.
            way2 = outer.normalized()
            b = way2.dot(shift)
            inner = way2 * min(.3, b + math.sqrt(max(b * b - shift.dot(shift) + .275 ** 2, 0)))
            ring += [point(*outer), point(*inner)]
        out.append(self.lay(ring, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(n)], "white", way, .01))
        star = Vector((math.cos(.72), math.sin(.72))) * .17
        spikes = [star + Vector((math.cos(a), math.sin(a))) * (.1 if k % 2 == 0 else .04) for k in range(10) for a in (.72 + k * math.pi / 5,)]
        out.append(self.lay([point(*star), *(point(*p) for p in spikes)], [(0, 1 + k, 1 + (k + 1) % 10) for k in range(10)], "white", way, .01))
        return out


def seam(rows, back, stuff="seam", width=.022, sides=48):
    """A joint that runs right round a loft."""
    table = smooth(rows, .02)
    rings = []
    for b in (back, back + width):
        row = min(table, key=lambda r: abs(r[0] - b))
        rings.append([at(x * 1.004, b, z * 1.004 + .0) for x, z in oval(row[1] + .003, row[2] + .003, row[3] - .003, *row[4:], sides)])
    return tube(rings, stuff, (False, False))


def markings(skin, fin):
    out = [seam(HULL, 1.61), seam(HULL, 2.5, width=.014)]
    down, over = (0, 0, -1), (0, 0, 1)
    # Roundels: left above and right below, and both sides of the intake.
    for side, way in ((-1, down), (1, over)):
        middle = at(side * 3.1, 10.05, 0)
        out += [skin.disc(middle, (1, 0, 0), (0, 1, 0), .2, .4, "green", way), skin.disc(middle, (1, 0, 0), (0, 1, 0), .0005, .2, "white", way)]
    for side in (-1, 1):
        way = (-side, 0, 0)
        middle = at(side * .5, 7.0, -.78)
        out += [skin.disc(middle, (0, 1, 0), (0, 0, 1), .11, .22, "green", way), skin.disc(middle, (0, 1, 0), (0, 0, 1), .0005, .11, "white", way)]
        out.append(skin.writing("PAKISTAN AIR FORCE", .15, at(side * .5, 3.45, .16), (0, side, 0), (0, 0, 1), "dark", way))
        # The flag flies from the front of the fin on both sides.
        out += fin.flag(at(side * .2, 12.05, 1.62), (0, -1.0, 0), (0, 0, .667), way)
        out.append(fin.writing("947", .3, at(side * .2, 12.35, 1.28), (0, side, 0), (0, 0, 1), "dark", way))
        # Joints and hatches on the wings.
        for w in (down, over):
            for a, b in (((1.45, 8.1), (4.66, 10.75)), ((1.45, 10.35), (4.66, 11.2)), ((2.35, 8.75), (2.35, 10.55)), ((3.6, 9.8), (3.6, 10.9))):
                out.append(skin.line([at(side * a[0], a[1], 0), at(side * b[0], b[1], 0)], .012, "seam", w))
        out.append(skin.line([at(side * .5, 7.8, .45), at(side * .5, 9.8, .45), at(side * .5, 9.8, .6)], .012, "seam", way))
        out.append(fin.line([at(side * .2, 12.0, 1.1), at(side * .2, 13.55, 2.75)], .012, "seam", way))
    # The black in front of the pilot, against glare, and where the tanker's boom goes in.
    out.append(skin.sheet(at(-.16, 2.68, 1), (.32, 0, 0), (0, .8, 0), "dark", down, .005))
    out.append(skin.sheet(at(-.1, 7.6, 1.5), (.2, 0, 0), (0, .34, 0), "seam", down, .005, 4))
    return out


def fittings():
    out = [tube([[at(math.cos(a) * r, back, -.08 + math.sin(a) * r) for a in (k / 8 * math.tau for k in range(8))] for r, back in ((.004, -.62), (.012, -.6), (.016, -.2), (.03, .06))], "metal")]
    for side in (-1, 1):
        out.append(box(at(side * .64, 5.0, -.95), (.04, .1, .06), "red" if side < 0 else "green", .01))
        out.append(box(at(side * 4.77, 9.62, .0), (.05, .12, .05), "red" if side < 0 else "green", .01))
    out.append(box(at(0, 7.0, 1.02), (.02, .26, .2), "dark"))  # aerials
    out.append(box(at(0, 6.4, -1.36), (.02, .24, .18), "dark"))
    return out


# --- output ----------------------------------------------------------------------------

def srgb(text):
    c = [int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v < .04045 else ((v + .055) / 1.055) ** 2.4 for v in c]


TINTS = {name: (srgb(tone), gloss) for name, (tone, gloss) in PALETTE.items()}
ABOVE, BELOW = np.array(srgb(UPPER)), np.array(srgb(LOWER))


def paint(stuff, p, n):
    """Darker above, with a soft edge to it, and a little uneven, as paint is after some years."""
    tone, gloss = TINTS[stuff]
    if stuff != "skin":
        return tone, gloss
    wave = .16 * math.sin(p.y * 1.3 + p.x * .6) + .1 * math.sin(p.y * 2.9 - 1)
    share = min(max((n.z + wave + .12) / .45, 0), 1)
    share = share * share * (3 - 2 * share)
    worn = 1 + .035 * math.sin(p.x * 3.1 + 1.2) * math.sin(p.y * 2.3) + .025 * math.sin(p.y * 7.7 + p.x * 5.3)
    return list((BELOW + (ABOVE - BELOW) * share) * worn), gloss


def bake(name, things, look):
    """One object from many, with the colours of the materials moved on to the vertices."""
    points, normals, colours, shine = [], [], [], []
    for ob in things:
        for p in ob.data.polygons:
            p.use_smooth = True
        ob.data.set_sharp_from_angle(angle=math.radians(38))
        even = ob.modifiers.new("even", "WEIGHTED_NORMAL")
        even.keep_sharp = True
    graph = bpy.context.evaluated_depsgraph_get()
    for ob in things:
        mesh = ob.evaluated_get(graph).to_mesh()
        mesh.calc_loop_triangles()
        for tri in mesh.loop_triangles:
            if tri.area < 1e-9:
                continue
            stuff = mesh.materials[tri.material_index].name
            for loop in tri.loops:
                p, n = mesh.vertices[mesh.loops[loop].vertex_index].co, mesh.corner_normals[loop].vector
                tone, gloss = paint(stuff, p, n)
                points.append(p[:])
                normals.append(n[:])
                colours.append([*tone, 1])
                shine.append((gloss, 0))
    count = len(points)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], [(i, i + 1, i + 2) for i in range(0, count, 3)])
    mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(shine, np.float32).ravel())
    layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    layer.data.foreach_set("color", np.array(colours, np.float32).ravel())
    mesh.color_attributes.active_color = layer
    mesh.color_attributes.render_color_index = 0
    mesh.materials.append(look)
    mesh.shade_smooth()
    mesh.normals_split_custom_set_from_vertices(normals)
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    print(f"{name:10} {count // 3:6} triangles")
    return ob


def look(name, alpha):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    tint = nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "Color"
    links.new(tint.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = .38
    shader.inputs["Alpha"].default_value = alpha
    return made


def preview(out):
    scene = bpy.context.scene
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.rotation_euler = 3.5, (.7, .35, .6)
    world = bpy.data.worlds.new("w")
    world.use_nodes = True
    next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (.5, .62, .75, 1)
    scene.world = world
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    for ob in (sun, camera):
        scene.collection.objects.link(ob)
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = 1400, 760
    for name, place, target, lens in (
            ("front", (-9, 13, 3.4), (0, .3, .2), 45), ("rear", (8.5, -15, 4.6), (0, -.4, .4), 45), ("side", (22, .6, .6), (0, .6, .6), 48),
            ("top", (.01, 0, 24), (0, 0, 0), 46), ("below", (-8, 9, -9), (0, 0, 0), 42), ("cockpit", (-2.6, 7.2, 2.3), (0, 4.0, .7), 50)):
        camera.location = place
        camera.rotation_euler = (Vector(target) - Vector(place)).to_track_quat("-Z", "Y").to_euler()
        camera.data.lens = lens
        scene.render.filepath = f"{out}/{name}.png"
        bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    solid, clear = look("jet", 1), look("jet-glass", .35)
    fixed, moving, hinges = surfaces()
    shell = [hull(), *intake(), loft(EDGE, "skin", .25, 32)]
    glass, frame = canopy()
    pane, mount = visor()
    marks = markings(Skin([*shell, *fixed]), Skin([ob for ob in fixed + moving["rudder"]]))
    done = {"body": bake("body", [*shell, *fixed, *nozzle(), *frame, *cockpit(), *mount, *marks, *fittings()], solid),
            "glass": bake("glass", glass, clear), "visor": bake("visor", pane, clear), "pilot": bake("pilot", pilot(), solid)}
    for name, parts in moving.items():
        done[name] = bake(name, parts, solid)
    for ob in [ob for ob in scene.collection.objects if ob not in done.values()]:
        bpy.data.objects.remove(ob)
    for name, ob in done.items():  # some were taken by the pieces, until now
        ob.name = name
    print("Hinges, in the game's directions:")
    for name, ends in hinges.items():
        print(f"  '{name}': [{', '.join(f'at({p.x:.3f}, {p.z:.3f}, {-p.y:.3f})' for p in ends)}],")

    (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/jet.glb"), export_format="GLB", export_yup=True,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/jet.blend"), compress=True)
    if "--preview" in sys.argv:
        preview(sys.argv[sys.argv.index("--preview") + 1])


main()
