"""Model an F-16 of the Pakistan Air Force in Blender, as flown at an air show: no weapons, and smoke pods on the wing tips.

    npm run jet

Writes art/blender/jet.blend, to look at or adjust, and public/models/jet.glb and jet.webp for the game.
The outline was measured from the public domain three-view drawing on Wikimedia Commons, and the rest is by eye
from photos there, with a made-up number. The body is in jet_form.py, and the paint in jet_paint.py.

Names in the .glb: body, glass (the canopy), visor (the glass the pilot reads through), pilot, and the
parts that move, each drawn where it is at rest: flap-l, flap-r, tail-l, tail-r, rudder, and the speed
brakes brake-lu, brake-ld, brake-ru and brake-rd. Their hinges are in src/jet-model.ts, and are printed
by this script. The jet faces +y here, which is -z in the game, and the origin is near its middle, level
with the wings.

The first texture coordinates are how shiny a place is, and whether it is lit at night (1 here, and 0 in the
game, as glTF turns textures over). The second are for jet.webp. What has a plain colour has it on its
vertices, and is on a white spot of the texture.
"""
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import jet_form as form
import jet_paint as paint

ROOT = Path(__file__).resolve().parent.parent
MIDDLE = 8.4  # metres from the tip of the nose to the origin
# Lengths along the jet are given as metres back from the tip of the nose.
PALETTE = {  # colour, shine
    "trim": ("#7f888e", .4), "dark": ("#34393d", .3), "duct": ("#c3c6c2", .15), "black": ("#101112", .15), "metal": ("#77736c", .75),
    "hot": ("#4a423b", .35), "soot": ("#2b2725", .3), "tub": ("#5a6264", .1), "panel": ("#33383a", .12), "knob": ("#222526", .4),
    "seat": ("#434940", .1), "cushion": ("#5c644f", .02), "suit": ("#5b6448", .04), "gear": ("#454d3a", .05), "helmet": ("#cfd2d0", .7), "shade": ("#15181c", 1), "mask": ("#23282a", .2),
    "yellow": ("#d9a520", .4), "green": ("#0b6434", .5), "red": ("#c02a20", .8), "strap": ("#7d7a63", .05), "glove": ("#39402f", .05),
    "glass": ("#3d3a2a", 1), "clear": ("#9fc4b2", 1), "pod": ("#e2e4e0", .5), "lamp": ("#e8ecec", 1), "brass": ("#8f7a45", .7),
}
PAINTED = {"skin": .42, "wing": .42, "fin": .42, "engine": .62}  # these are on the texture
SIZE, STRIP = 2048, 512  # of the texture across, and what is kept below for the cockpit


# --- shapes ------------------------------------------------------------------------

def material(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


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


def sheet(rows, stuff):
    """Joins rows of points into a surface that is open all round."""
    n = len(rows[0])
    return thing([p for row in rows for p in row],
                 [(i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k) for i in range(len(rows) - 1) for k in range(n - 1)], stuff)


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


def limb(points, stuff, sides=12, ends=(True, True)):
    """A round bar through (place, radius) points."""
    rings = []
    for i, (p, r) in enumerate(points):
        a, b = points[max(i - 1, 0)][0], points[min(i + 1, len(points) - 1)][0]
        way = (b - a).normalized()
        side = way.cross(Vector((.1, .2, .97)) if abs(way.z) < .95 else Vector((1, 0, 0))).normalized()
        up = side.cross(way)
        rings.append([p + (side * math.cos(t) + up * math.sin(t)) * r for t in (k / sides * math.tau for k in range(sides))])
    return tube(rings, stuff, ends)


def ball(middle, size, stuff, start=0.0, end=math.pi, sides=22, turn=None):
    m = Matrix.Translation(middle) @ (turn or Matrix())
    return tube([[m @ Vector((size[0] * math.sin(b) * math.cos(a), size[1] * math.sin(b) * math.sin(a), size[2] * math.cos(b))) for a in (k / sides * math.tau for k in range(sides))]
                 for b in np.linspace(start + .03, end - .03, 12)], stuff)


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


def smooth(rows, step):
    """Fills in rows of numbers, sorted by their first, along a curve through them all."""
    rows = np.array(rows, float)
    lines = [form.curve([(r[0], r[i]) for r in rows]) for i in range(1, rows.shape[1])]
    n = max(2, round((rows[-1, 0] - rows[0, 0]) / step))
    return [(b, *(float(line(b)) for line in lines)) for b in np.linspace(rows[0, 0], rows[-1, 0], n + 1)]


def surface(x, back, low=0.0, high=1.6):
    """The height of the top of the body at a place."""
    for _ in range(30):
        mid = (low + high) / 2
        low, high = (mid, high) if form.depth(x, back, mid) < 0 else (low, mid)
    return low


# --- the body ------------------------------------------------------------------------

def hull():
    """The body, with the cockpit and the intake cut out of it."""
    mesh = form.mesh(19000)
    mesh.transform(Matrix(((1, 0, 0, 0), (0, -1, 0, MIDDLE), (0, 0, 1, 0), (0, 0, 0, 1))))
    mesh.flip_normals()
    ob = bpy.data.objects.new("hull", mesh)
    bpy.context.scene.collection.objects.link(ob)
    slots = ("skin", "tub", "duct")
    for name in slots:
        mesh.materials.append(material(name))
    rows = []
    for back in np.linspace(2.98, 5.32, 20):
        w = min(canopy_at(back)[0] - .014, .415)
        rows.append([at(x, back, z) for x, z in ((-w, 1.4), (-w, .5), (-w, -.02), (w, -.02), (w, .5), (w, 1.4))])
    rings = []
    for back, inset in ((3.9, .045), (4.3, .05), (4.6, .06), (5.0, .075), (5.5, .1), (6.1, .14), (6.8, .2), (7.4, .26)):
        rings.append([at(x, back, z) for x, _, z in form.intake.ring(max(back, form.LIP), inset, 56)])
    for rows, slot in ((rows, 1), (rings, 2)):
        cut = tube(rows, slots[slot])
        cut.data.materials.clear()
        for name in slots:
            cut.data.materials.append(material(name))
        cut.data.polygons.foreach_set("material_index", [slot] * len(cut.data.polygons))
        m = ob.modifiers.new("cut", "BOOLEAN")
        m.operation, m.object, m.solver = "DIFFERENCE", cut, "MANIFOLD"
        done = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        ob.modifiers.clear()
        ob.data = done
        bpy.data.objects.remove(cut)
    if len({p.material_index for p in ob.data.polygons}) != 3:
        raise SystemExit("The cockpit or the intake was not cut out")
    ob["form"] = True  # its curves give its normals
    return ob


def lip():
    """The round edge of the intake."""
    rings = []
    for along, inset in ((.12, -.0015), (.06, -.0015), (.03, 0), (.012, .005), (.002, .013), (0, .022), (.004, .032), (.016, .042), (.045, .05), (.16, .056), (.5, .064)):
        rings.append([at(*p) for p in form.intake.ring(form.LIP + along, inset, 72, lambda z: form.mouth(z) - form.LIP)])
    return [tube(rings[:9], "skin", (False, False)), tube(rings[8:], "duct", (False, False))]


def blisters():
    """The shapes that stand out from the body: the gun's fairing, the foot of the fin, and scoops."""
    def lump(x, back, z, long, wide, tall, nose=.35, sides=16):
        rings = []
        for t in (0, .03, .1, .2, nose, .55, .75, .9, 1):
            r = math.sin(min(t / nose, 1) * math.pi / 2) ** .6 if t < nose else math.cos((t - nose) / (1 - nose) * math.pi / 2) ** .8
            r = max(r, .02)
            rings.append([at(x + math.cos(a) * wide * r, back + t * long, z + math.sin(a) * tall * r) for a in (k / sides * math.tau for k in range(sides))])
        return tube(rings, "skin")
    out = [lump(-.62, 4.72, .13, 1.15, .115, .1)]
    foot = [(9.2, .02, .68, .5), (9.9, .06, .83, .5), (10.7, .1, 1.0, .5), (11.4, .125, 1.13, .5), (12.0, .135, 1.19, .5), (13.0, .135, 1.19, .52), (13.7, .125, 1.185, .56), (13.95, .11, 1.17, .62)]
    out.append(tube([[at(x, back, z) for x, z in oval(half, top, low, low + .1, 2.6, 6, 24)] for back, half, top, low in smooth(foot, .22)], "skin"))
    # The housing behind it, with the lamp and warning receivers.
    out.append(tube([[at(x, back, z) for x, z in oval(half, top, low, (top + low) / 2, 3.5, 3.5, 20)] for back, half, top, low in ((13.955, .1, 1.16, .68), (14.06, .098, 1.155, .72), (14.12, .07, 1.12, .78))], "dark"))
    for s in (-1, 1):
        out.append(lump(s * .135, 12.2, .98, .95, .035, .045))
        out.append(lump(s * .3, 6.95, .68, .5, .05, .035))
    return out


def nozzle():
    """The engine: a band, 15 petals that lie over the seals between them, and what can be seen inside."""
    out = [lathe([(.6, 13.3), (.632, 13.41), (.63, 13.5), (.618, 13.62), (.6, 13.63)], "engine", 60), lathe([(.6, 13.63), (.592, 13.665)], "soot", 60)]
    line = [(.603, 13.66), (.594, 13.8), (.566, 14.02), (.52, 14.28), (.466, 14.52), (.438, 14.63)]
    out.append(lathe([(r - .016, b) for r, b in line], "soot", 60))
    n = 15
    for k in range(n):
        middle, wide = (k + .5) / n * math.tau, math.tau / n
        rows = []
        for i, (r, b) in enumerate(line):
            share = .465 if i < 3 else .45 - .02 * (i - 3)
            row = []
            for j, t in enumerate(np.linspace(-1, 1, 7)):
                a = middle + t * share * wide
                notch = .035 * abs(t) ** 6 if i == len(line) - 1 else 0
                drop = .012 if j in (0, 6) else 0  # the edges turn in
                row.append(at((r - drop) * math.cos(a), b - notch, (r - drop) * math.sin(a)))
            rows.append(row)
        rows.append([p + Vector((0, .004, 0)) - Vector((p.x, 0, p.z)).normalized() * .022 for p in rows[-1]])
        out.append(sheet(rows, "engine"))
        # The rod that moves it.
        a = middle + wide / 2
        out.append(limb([(at(math.cos(a) * r, b, math.sin(a) * r), .007) for r, b in ((.6, 13.67), (.589, 13.8), (.562, 14.0))], "metal", 6))
    # Inside, the petals overlap like tiles.
    for (r0, b0), (r1, b1), stuff in (((.428, 14.62), (.51, 14.15), "hot"), ((.51, 14.15), (.565, 13.72), "soot"), ((.565, 13.72), (.5, 13.0), "soot")):
        rings = []
        for r, b in ((r0, b0), ((r0 + r1) / 2, (b0 + b1) / 2), (r1, b1)):
            ring = []
            for k in range(n * 2):
                for t, up in ((.0, 0), (.02, .013), (.98, .013)):
                    a = (k + t) / (n * 2) * math.tau
                    ring.append(at(math.cos(a) * (r - (up if k % 2 else 0)), b, math.sin(a) * (r - (up if k % 2 else 0))))
            rings.append(ring)
        out.append(tube(rings, stuff, (False, False)))
    # What holds the flame, and the turbine behind it.
    for r in (.16, .3, .42):
        out.append(tube([[at(math.cos(a) * (r + u), 12.95 + v, math.sin(a) * (r + u)) for a in (k / 30 * math.tau for k in range(30))] for u, v in ((-.016, .04), (0, -.03), (.016, .04), (-.016, .04))], "metal", (False, False)))
    for k in range(12):
        a = k / 12 * math.tau
        out.append(limb([(at(math.cos(a) * r, 12.93, math.sin(a) * r), .008) for r in (.08, .5)], "metal", 6))
    out.append(lathe([(.5, 13.0), (.5, 12.7), (.17, 12.68), (.12, 12.85), (.01, 12.95)], "black", 30, ends=(False, True)))
    return out


# --- wings and tails --------------------------------------------------------------------

class Plane:
    """A wing or a fin: straight edges between a root and a tip, and thin."""

    def __init__(self, root, tip, thick, place, stuff):
        """`root` and `tip` are each (out, front, back), and `place` turns (out, metres back, up) into a point."""
        self.root, self.tip, self.thick, self.place, self.stuff = root, tip, thick, place, stuff

    def ends(self, out):
        t = (out - self.root[0]) / (self.tip[0] - self.root[0])
        return [self.root[i] + (self.tip[i] - self.root[i]) * t for i in (1, 2)]

    def height(self, share, chord):
        # Round in front, thickest before the middle, and sharp behind.
        return self.thick * chord * (1.4845 * math.sqrt(share) - .63 * share - 1.758 * share ** 2 + 1.4215 * share ** 3 - .5075 * share ** 4)

    def panel(self, inner, outer, start=None, end=None, steps=9, spans=6, blunt=False, clip=0.0):
        """From one line across to another, each given as (out, back) twice, or else from edge to edge.
        `blunt` rounds the front, for a part that turns, and `clip` cuts the corner off the back of the tip."""
        line = lambda two, out: two[0][1] + (two[1][1] - two[0][1]) * (out - two[0][0]) / (two[1][0] - two[0][0])
        rings = []
        for out in np.linspace(inner, outer, spans):
            front, back = self.ends(out)
            a = line(start, out) if start else front
            b = line(end, out) if end else back
            if clip:
                b -= max(0, out - (outer - clip)) ** 2 / clip * .9
            top, bottom = [], []
            for k in range(steps + 1):
                spot = a + (b - a) * (k / steps) ** (1.7 if not start else 1)
                h = max(self.height(min(max((spot - front) / (back - front), 0), 1), back - front), .004)
                if blunt and k == 0:
                    h *= .45
                top.append(self.place(out, spot, h))
                bottom.append(self.place(out, spot, -h))
            rings.append([*top, *reversed(bottom)])
        return tube(rings, self.stuff)

    def back(self, out):
        return self.ends(out)[1]


def flat(side):
    return lambda out, back, up: at(side * out, back, up)


def drooped(side, root, angle):
    a = math.radians(angle)
    return lambda out, back, up: at(side * (root + (out - root) * math.cos(a) + up * math.sin(a)), back, -(out - root) * math.sin(a) + up * math.cos(a))


def upright(z0):
    return lambda out, back, up: at(up, back, z0 + out)


WING = ((0, 5.82, 11.0), (4.5, 9.78, 11.0), .043)
FLAP, FLAP_LINE = (1.135, 3.56), ((1.1, 10.2), (4.5, 10.62))
TAIL, TAIL_HINGE = ((1.1, 12.1, 14.66), (2.84, 13.64, 14.66), .04), 13.6
FIN, FIN_FOOT = ((0, 10.87, 13.8), (2.74, 13.89, 15.04), .045), .6
RUDDER, RUDDER_LINE = (.6, 2.45), ((.055, 12.93), (2.55, 14.6))
RAIL, POD = 4.57, 4.76


def moved(two, by):
    return tuple((out, back + by) for out, back in two)


def wick(place, way):
    """Lets static off into the air."""
    return limb([(place, .005), (place + way * .12, .002)], "black", 4)


def surfaces():
    """What stays still, and what moves, by name."""
    fixed, moving, hinges = [], {}, {}
    line = lambda two, out: two[0][1] + (two[1][1] - two[0][1]) * (out - two[0][0]) / (two[1][0] - two[0][0])
    aft = Vector((0, -1, 0))
    for side, name in ((-1, "l"), (1, "r")):
        wing = Plane(*WING, flat(side), "wing")
        ahead, behind = moved(FLAP_LINE, -.002), moved(FLAP_LINE, .003)
        fixed += [wing.panel(1.0, 4.5, None, ahead, 14), wing.panel(FLAP[1] + .012, 4.5, ahead, None, 4, 3)]
        moving[f"flap-{name}"] = [wing.panel(*FLAP, behind, None, 6, 5, True), wick(at(side * 2.7, 10.98, 0), aft), wick(at(side * 3.4, 10.98, 0), aft)]
        hinges[f"flap-{name}"] = [at(side * out, line(FLAP_LINE, out), 0) for out in FLAP][::side]
        fixed += [wick(at(side * out, 10.98, 0), aft) for out in (3.8, 4.15, 4.42)]
        # The rail, and the smoke pod on it.
        fixed.append(tube([[at(side * (RAIL + x), back, z) for x, z in oval(half, tall, -tall, 0, 4, 4, 12)]
                           for back, half, tall in ((8.6, .012, .02), (8.72, .035, .04), (9.2, .045, .05), (9.4, .06, .062), (11.2, .06, .062), (11.27, .05, .05))], "skin"))
        fixed.append(box(at(side * (RAIL + .09), 10.4, 0), (.1, 1.1, .05), "dark"))
        fixed += [lathe([(.004, 8.92), (.03, 8.96), (.052, 9.06), (.064, 9.22), (.064, 9.55)], "dark", 20, side * POD, 0, (True, False)),
                  lathe([(.064, 9.55), (.064, 11.86), (.05, 11.95)], "pod", 20, side * POD, 0), lathe([(.05, 11.95), (.03, 11.95), (.03, 11.8), (.002, 11.79)], "soot", 20, side * POD, 0)]
        for ring in (9.55, 9.86, 10.3, 11.3):
            fixed.append(lathe([(.0645, ring), (.0665, ring + .008), (.0665, ring + (.07 if ring == 9.86 else .02)), (.0645, ring + (.078 if ring == 9.86 else .028))], "green" if ring == 9.86 else "metal", 20, side * POD, 0))
        for a in (45, 135, 225, 315):
            turn = Matrix.Rotation(math.radians(a), 4, "Y")
            for back, long, wide in ((11.42, .42, .17), (9.32, .2, .13)):
                flap = [(0, 0), (wide, long * .55), (wide, long), (0, long)]
                fixed.append(tube([[at(side * POD, back + d, 0) + turn @ Vector((.055 + out, 0, up)) for out, d in flap] for up in (-.004, .004)], "trim"))
        tail = Plane(*TAIL, drooped(side, 1.1, 10), "wing")
        moving[f"tail-{name}"] = [tail.panel(1.125, 2.84, None, None, 12, 9, clip=.28), wick(tail.place(2.3, 14.64, 0), aft), wick(tail.place(1.9, 14.64, 0), aft)]
        hinges[f"tail-{name}"] = [at(side * 1.1, TAIL_HINGE, 0), at(side * 2.1, TAIL_HINGE, -math.sin(math.radians(10)))][::side]
        # Speed brakes: the end of the shelf on each side, which splits.
        for up, half in (("u", 1), ("d", -1)):
            rows = []
            for back, thick, thin in ((13.46, .15, .055), (13.8, .125, .045), (14.2, .08, .03), (14.5, .035, .014)):
                rows.append([at(side * x, back, z * half) for x, z in ((.66, .004), (1.08, .004), (1.085, thin * .6), (1.06, thin), (.95, thin + (thick - thin) * .3), (.8, thin + (thick - thin) * .72), (.66, thick))])
            moving[f"brake-{name}{up}"] = [tube(rows, "skin")]
            hinges[f"brake-{name}{up}"] = [at(side * .7, 13.46, half * .06), at(side * 1.08, 13.46, half * .06)][::side]
        # Fins under the tail.
        lean = math.radians(15)

        def under(out, back, up, side=side):
            return at(side * (.55 + out * math.sin(lean) + up * math.cos(lean)), back, -.52 - out * math.cos(lean) + up * math.sin(lean))
        fixed.append(Plane((0, 10.3, 12.06), (.88, 10.92, 12.06), .04, under, "fin").panel(0, .88, None, None, 8, 5))
    fin = Plane(*FIN, upright(FIN_FOOT), "fin")
    ahead, behind = moved(RUDDER_LINE, -.002), moved(RUDDER_LINE, .003)
    fixed += [fin.panel(0, 2.74, None, ahead, 14, 7), fin.panel(RUDDER[1] + .005, 2.74, ahead, None, 4, 3), fin.panel(0, RUDDER[0] - .005, ahead, None, 4, 3)]
    moving["rudder"] = [fin.panel(*RUDDER, behind, None, 6, 5, True)] + [wick(at(0, fin.back(out) - .02, FIN_FOOT + out), aft) for out in (1.2, 1.9)]
    hinges["rudder"] = [at(0, line(RUDDER_LINE, out), FIN_FOOT + out) for out in RUDDER]
    fixed += [wick(at(0, fin.back(2.6) - .02, FIN_FOOT + 2.6), aft)]
    # What is on the tip of the fin.
    fixed.append(tube([[at(x, back, z) for x, z in oval(half, 3.34 + tall, 3.34 - tall, 3.34, 3, 3, 12)] for back, half, tall in ((13.95, .008, .01), (14.1, .03, .022), (14.98, .036, .03), (15.08, .02, .02))], "fin"))
    fixed.append(ball(at(0, 14.5, 3.385), (.03, .06, .035), "lamp", sides=12))
    return fixed, moving, hinges


# --- the cockpit --------------------------------------------------------------------------

CANOPY = [(2.56, .15, .52), (2.7, .235, .6), (2.95, .32, .76), (3.3, .39, .94), (3.7, .43, 1.08), (4.15, .445, 1.17), (4.6, .445, 1.205), (5.1, .425, 1.18), (5.5, .39, 1.11), (5.85, .34, 1.02), (6.15, .26, .925)]
_half, _top = form.curve([(b, w) for b, w, _ in CANOPY]), form.curve([(b, t) for b, _, t in CANOPY])
FRAME = 4.72  # where the hoop behind the pilot stands on the rail


def canopy_at(back):
    """Half its width, its top, and where it stands on the body."""
    half = float(_half(back))
    if back not in canopy_at.known:
        canopy_at.known[back] = surface(half + .012, back) - .004
    return half, float(_top(back)), canopy_at.known[back]


canopy_at.known = {}


def bubble(start, end, stuff, grow=0.0, sides=30, step=.1):
    """The glass, whose rings lean back at the top near the hoop."""
    rows = []
    for b in np.linspace(start, end, max(2, round((end - start) / step) + 1)):
        lean = .34 * math.exp(-((b - FRAME) / .62) ** 2) * min(1, (b - 2.56) / .5)
        row = []
        for k in range(sides + 1):
            a = k / sides * math.pi
            up = math.sin(a) ** .85
            half, top, low = canopy_at(round(b + lean * up, 3))
            row.append(at((half + grow) * math.copysign(abs(math.cos(a)) ** .8, math.cos(a)), b + lean * up, low + (top + grow - low) * up))
        rows.append(row)
    return sheet(rows, stuff)


def canopy():
    glass = [bubble(2.56, FRAME - .05, "glass"), bubble(FRAME + .05, 6.15, "glass")]
    frame = [bubble(FRAME - .062, FRAME + .062, "trim", .009, 30, .03), bubble(FRAME - .062, FRAME + .062, "black", -.012, 30, .03)]
    # The rail along the bottom, painted outside and black within.
    rows = [(back, *canopy_at(round(float(back), 3))) for back in np.linspace(2.62, 6.1, 30)]
    for side in (-1, 1):
        for stuff, shape in (("trim", ((-.004, -.05), (.022, -.05), (.016, .032), (-.004, .034))), ("black", ((-.036, -.05), (-.004, -.05), (-.004, .034), (-.028, .026)))):
            frame.append(tube([[at(side * (half + x), back, low + z) for x, z in shape] for back, half, _, low in rows], stuff))
    # The bow in front of the glass.
    frame.append(bubble(2.565, 2.62, "trim", .008, 30, .03))
    return glass, frame


# Where the drawings of the instruments go: a corner, and which way their two directions run.
BOARDS = {
    "main": (at(0, 3.745, 0), Vector((1, 0, 0)), Vector((0, 0, 1))),
    "middle": (at(0, 3.985, .2), Vector((1, 0, 0)), Vector((0, .42, .9)).normalized()),
    "keys": (at(0, 3.812, .605), Vector((1, 0, 0)), Vector((0, .2, .98)).normalized()),
    "left": (at(-.405, 3.86, .355), Vector((0, -1, 0)), Vector((1, 0, 0))),
    "right": (at(.405, 3.86, .355), Vector((0, -1, 0)), Vector((-1, 0, 0))),
}


def board(name, a0, a1, b0, b1, lift=0.0):
    corner, right, up = BOARDS[name]
    out = right.cross(up).normalized()
    if name == "left":
        out = -out
    return thing([corner + right * a + up * b + out * lift for a, b in ((a0, b0), (a1, b0), (a1, b1), (a0, b1))], [(0, 1, 2, 3)], f"board-{name}")


def cockpit():
    out = []
    # The hood over the instruments.
    hood = [[at(x, back, z) for x, z in oval(half, top, .46, .47, 2.8, 8, 28)] for back, half, top in smooth([(3.0, .27, .56), (3.2, .325, .67), (3.45, .37, .735), (3.65, .39, .757), (3.76, .39, .757)], .1)]
    out.append(tube(hood, "panel"))
    out.append(limb([(at(math.cos(a) * .385, 3.765, .5 + math.sin(a) ** .7 * .255), .011) for a in np.linspace(.03, math.pi - .03, 24)], "knob", 8))
    arch = [(math.cos(a) * .383, .5 + math.sin(a) ** .7 * .252) for a in np.linspace(0, math.pi, 25)] + [(-.383, .02), (.383, .02)]
    out.append(tube([[at(x, back, z) for x, z in arch] for back in (3.7, 3.744)], "panel"))
    out.append(thing([at(max(min(x, .378), -.378), 3.7455, min(max(z, .302), .738)) for x, z in arch], [tuple(range(len(arch)))], "board-main"))
    # Each screen stands out a little.
    for side in (-1, 1):
        out.append(box(at(side * .215, 3.75, .565), (.206, .02, .206), "knob", .004))
        out.append(thing([at(side * .215 + a * .1, 3.7605, .565 + b * .1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], "board-main"))
    # The board between the knees, and the keys above it.
    corner, right, up = BOARDS["middle"]
    away = right.cross(up).normalized()
    out.append(board("middle", -.105, .105, .005, .435))
    out.append(tube([[corner + right * x + up * b - away * d for x, d in ((-.112, .002), (.112, .002), (.112, .2), (-.112, .2))] for b in (-.01, .45)], "panel"))
    corner, right, up = BOARDS["keys"]
    away = right.cross(up).normalized()
    out.append(board("keys", -.075, .075, .004, .126))
    out.append(tube([[corner + right * x + up * b - away * d for x, d in ((-.081, .002), (.081, .002), (.081, .12), (-.081, .12))] for b in (-.004, .134)], "knob"))
    for i in range(3):
        for j in range(3):  # the keys themselves
            spot = corner + right * (-.028 + j * .028) + up * (.083 - i * .026)
            out.append(tube([[spot + right * x * w + up * z * h + away * d for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for d, w, h in ((-.002, .0115, .0105), (.006, .0105, .0095))], "board-keys", (False, True)))
    # Shelves on both sides, and the walls above them.
    for side, name in ((-1, "left"), (1, "right")):
        out.append(board(name, 0, 1.34, 0, .17))
        out.append(box(at(side * .32, 4.53, .175), (.17, 1.34, .355), "panel"))
        out.append(box(at(side * .4, 4.1, .43), (.02, .7, .06), "panel", .006))
        for k in range(4):
            out.append(ball(at(side * (.27 + .03 * (k % 2)), 4.75 + k * .1, .366), (.01, .01, .012), "strap", sides=8))
    # The stick at the pilot's right hand, and the throttle at the left.
    stick = [(at(.315, 4.24, .35), .022), (at(.315, 4.24, .39), .016), (at(.312, 4.235, .44), .017), (at(.31, 4.215, .49), .021), (at(.305, 4.2, .525), .024), (at(.3, 4.195, .545), .016)]
    out += [limb(stick, "knob", 14), ball(at(.296, 4.205, .55), (.007, .007, .008), "red", sides=8), ball(at(.312, 4.213, .545), (.008, .008, .008), "strap", sides=8), box(at(.305, 4.185, .505), (.012, .02, .035), "knob", .004)]
    out += [box(at(-.315, 4.2, .4), (.035, .06, .1), "knob", .01), box(at(-.31, 4.19, .47), (.055, .11, .055), "knob", .02), box(at(-.28, 4.17, .475), (.01, .03, .014), "strap", .003)]
    # Rudder pedals.
    for side in (-1, 1):
        out.append(box(at(side * .15, 3.62, .12), (.1, .02, .14), "metal", .004, Matrix.Rotation(-.4, 4, "X")))
    out += seat()
    # The deck behind, under the glass.
    rows = []
    for back in np.linspace(5.34, 6.0, 8):
        w = canopy_at(round(float(back), 3))[0] - .03
        rows.append([at(x, back, surface(abs(x), float(back)) + .006) for x in np.linspace(-w, w, 13)])
    out.append(sheet(rows, "panel"))
    out += [box(at(0, 5.5, .79), (.3, .24, .07), "tub", .012), box(at(.1, 5.72, .82), (.1, .16, .05), "dark", .01), box(at(-.1, 5.74, .82), (.12, .12, .04), "dark", .01)]
    return out


def seat():
    """The ejection seat, leaning well back."""
    lean = Matrix.Rotation(math.radians(30), 4, "X")
    place = lambda x, y, z: at(0, 4.86, .12) + lean @ Vector((x, y, z))
    out = [box(place(0, -.07, .42), (.36, .07, .9), "seat", .015, lean), box(place(0, -.02, .42), (.31, .05, .6), "cushion", .02, lean)]
    for side in (-1, 1):
        out += [box(place(side * .19, -.05, .38), (.03, .13, .95), "seat", .008, lean), box(place(side * .165, -.02, .93), (.045, .13, .2), "seat", .012, lean),
                box(at(side * .2, 4.62, .2), (.03, .5, .16), "seat", .012), limb([(place(side * .15, -.02, 1.04), .014), (place(side * .15, .07, 1.09), .012)], "metal", 8)]
        out.append(box(place(side * .07, .02, .75), (.04, .012, .26), "strap", 0, lean))
    out += [box(place(0, -.04, .93), (.26, .09, .2), "gear", .03, lean), box(place(0, .015, .93), (.2, .03, .15), "cushion", .012, lean), box(place(0, -.08, 1.07), (.3, .12, .07), "seat", .015, lean),
            box(at(0, 4.63, .15), (.37, .5, .1), "seat", .015), box(at(0, 4.62, .215), (.32, .44, .05), "cushion", .02)]
    # The loop that fires it.
    loop = [(at(.045 * math.cos(a), 4.375 - .01 * math.sin(a), .245 + .05 * math.sin(a)), .008) for a in np.linspace(0, math.pi, 12)]
    out.append(limb(loop, "yellow", 8))
    return out


def visor():
    """The glass that the pilot reads through, on its stand."""
    glass = [thing([at(-.1, 3.6, .8), at(.1, 3.6, .8), at(.092, 3.76, 1.045), at(-.092, 3.76, 1.045)], [(0, 1, 2, 3)], "clear")]
    frame = [box(at(0, 3.6, .78), (.17, .26, .07), "knob", .012)]
    for side in (-1, 1):
        plate = [(3.5, .745), (3.72, .745), (3.74, .86), (3.782, 1.05), (3.768, 1.05), (3.66, .9), (3.56, .82)]
        frame.append(tube([[at(side * (x - (z - .75) * .03), back, z) for back, z in plate] for x in (.106, .113)], "knob"))
    # The lens that shines up at it.
    frame.append(tube([[at(.055 * math.cos(a) * r, 3.64 + .055 * math.sin(a) * r, .8165 + z) for a in (k / 20 * math.tau for k in range(20))] for r, z in ((1.15, 0), (1.1, .006), (1, .006), (.98, .002))], "shade", (False, True)))
    return glass, frame


def pilot():
    head = at(0, 4.57, .965)
    out = [limb([(at(0, 4.68, .24), .15), (at(0, 4.7, .36), .165), (at(0, 4.73, .52), .178), (at(0, 4.755, .66), .165), (at(0, 4.75, .74), .125), (at(0, 4.7, .8), .07), (at(0, 4.65, .86), .055)], "suit", 20)]
    # The harness and life vest over it.
    for side in (-1, 1):
        out.append(limb([(at(side * .1, 4.8, .75), .032), (at(side * .105, 4.68, .755), .035), (at(side * .1, 4.6, .68), .04), (at(side * .095, 4.555, .56), .042), (at(side * .08, 4.54, .44), .035)], "gear", 10))
        out.append(box(at(side * .1, 4.51, .57), (.035, .012, .2), "strap", .004, Matrix.Rotation(.16, 4, "X")))
        out.append(box(at(side * .1, 4.505, .6), (.045, .016, .03), "metal", .004, Matrix.Rotation(.16, 4, "X")))
    out.append(box(at(0, 4.52, .42), (.2, .03, .04), "strap", .008))
    # The head: a helmet with a dark visor down, and a mask.
    out += [ball(head + Vector((0, -.012, .012)), (.122, .145, .138), "helmet", sides=28),
            ball(head + Vector((0, .012, .012)), (.118, .137, .102), "shade", .82, 1.98, 28), ball(head + Vector((0, .004, .04)), (.124, .142, .115), "helmet", .62, 1.05, 28)]
    for side in (-1, 1):
        out.append(ball(head + Vector((side * .108, -.02, -.02)), (.028, .05, .055), "helmet", sides=14))
        out.append(limb([(head + Vector((side * .1, .05, -.05)), .008), (head + Vector((side * .05, .13, -.065)), .009)], "strap", 6))
    out += [ball(head + Vector((0, .118, -.072)), (.052, .055, .055), "mask", sides=16), limb([(head + Vector((0, .15, -.085)), .024), (head + Vector((0, .178, -.1)), .022)], "knob", 12)]
    out.append(limb([(head + Vector((0, .165, -.105)), .017), (head + Vector((.01, .16, -.19)), .017), (at(.05, 4.45, .68), .017), (at(.1, 4.5, .55), .017), (at(.15, 4.6, .42), .017)], "mask", 10))
    for side in (-1, 1):
        hand = at(.31, 4.225, .49) if side > 0 else at(-.31, 4.2, .49)
        out.append(limb([(at(side * .15, 4.75, .71), .066), (at(side * .215, 4.72, .63), .066), (at(side * .265, 4.62, .5), .054), (at(side * .285, 4.52, .455), .05), (at(side * .3, 4.38, .47), .042), (hand + Vector((0, -.05, 0)), .034)], "suit", 14))
        out += [limb([(hand + Vector((0, -.075, 0)), .037), (hand + Vector((0, -.03, .002)), .036), (hand + Vector((0, .015, 0)), .038), (hand + Vector((0, .035, -.01)), .025)], "glove", 12)]
        out.append(limb([(at(side * .09, 4.62, .29), .085), (at(side * .12, 4.42, .33), .083), (at(side * .14, 4.2, .37), .07), (at(side * .14, 4.1, .35), .063), (at(side * .14, 3.95, .22), .054), (at(side * .145, 3.8, .08), .046)], "suit", 14))
        out.append(box(at(side * .13, 4.3, .435), (.09, .13, .012), "gear", .004, Matrix.Rotation(-.12, 4, "X")))
        out.append(limb([(at(side * .145, 3.8, .1), .048), (at(side * .148, 3.74, .05), .046), (at(side * .15, 3.66, .06), .036)], "knob", 10))
    return out


def fittings():
    z = -.19
    out = [tube([[at(math.cos(a) * r, back, z + math.sin(a) * r) for a in (k / 12 * math.tau for k in range(12))] for r, back in ((.004, -.75), (.011, -.73), (.013, -.45), (.021, -.4), (.024, -.05), (.05, .06))], "metal")]
    for side in (-1, 1):
        # Probes for the angle of the wind, and pitot.
        for back, height in ((1.5, -.1), (2.32, -.12)):
            x = float(form.hull.half(back)) * .985
            out.append(limb([(at(side * (x - .02), back, height), .02), (at(side * (x + .045), back + .015, height), .012), (at(side * (x + .1), back + .03, height), .004)], "metal", 8))
        out.append(box(at(side * .762, 5.16, -.6), (.03, .12, .045), "red" if side < 0 else "green", .01))
        out.append(box(at(side * RAIL, 9.62, .068), (.04, .14, .03), "red" if side < 0 else "green", .01))
        # Vents beside the spine.
        out.append(box(at(side * .52, 7.3, surface(.52, 7.3) + .002), (.09, .22, .02), "dark", .004))
    # The blades in front of the canopy that ask other aircraft who they are.
    for k in range(4):
        x = (k - 1.5) * .095
        top = surface(abs(x), 2.3)
        out.append(tube([[at(x + s, back, h) for back, h in ((2.22, top - .02), (2.27, top + .05), (2.36, top + .058), (2.4, top - .02))] for s in (-.006, .006)], "trim"))
    # Aerials above and below.
    top = surface(0, 8.62)
    out.append(tube([[at(s, back, h) for back, h in ((8.6, top - .03), (8.72, top + .25), (8.83, top + .25), (8.88, top - .03))] for s in (-.01, .01)], "trim"))
    out.append(tube([[at(s, back, h) for back, h in ((6.1, -.94), (6.2, -1.12), (6.32, -1.12), (6.4, -.94))] for s in (-.01, .01)], "trim"))
    out += [ball(at(0, 7.35, surface(0, 7.35)), (.05, .1, .035), "lamp", sides=14), ball(at(0, 9.4, -.9), (.05, .1, .03), "red", sides=14)]
    return out


# --- output ----------------------------------------------------------------------------

def linear(tone):
    c = np.asarray(tone, float)
    return np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


class Part:
    """The triangles of one object, corner by corner."""

    def __init__(self, things):
        points, normals, stuff, pieces = [], [], [], []
        for ob in things:
            for p in ob.data.polygons:
                p.use_smooth = True
            ob.data.set_sharp_from_angle(angle=math.radians(38))
            if not ob.get("form"):
                even = ob.modifiers.new("even", "WEIGHTED_NORMAL")
                even.keep_sharp = True
        graph = bpy.context.evaluated_depsgraph_get()
        for i, ob in enumerate(things):
            mesh = ob.evaluated_get(graph).to_mesh()
            mesh.calc_loop_triangles()
            n = len(mesh.loop_triangles)
            loops, area, slot = np.empty(n * 3, int), np.empty(n), np.empty(n, int)
            mesh.loop_triangles.foreach_get("loops", loops)
            mesh.loop_triangles.foreach_get("area", area)
            mesh.loop_triangles.foreach_get("material_index", slot)
            co, no, of = np.empty(len(mesh.vertices) * 3), np.empty(len(mesh.loops) * 3), np.empty(len(mesh.loops), int)
            mesh.vertices.foreach_get("co", co)
            mesh.corner_normals.foreach_get("vector", no)
            mesh.loops.foreach_get("vertex_index", of)
            loops = loops.reshape(-1, 3)[area > 1e-9]
            p, q = co.reshape(-1, 3)[of[loops]], no.reshape(-1, 3)[loops]
            if ob.get("form"):
                q = self.exact(p, q)
            names = np.array([m.name for m in mesh.materials])[slot[area > 1e-9]]
            if not ob.get("form") and names[0] in ("skin", "wing", "fin"):  # leaves out what is hidden in the body
                spots = np.concatenate([p, p.mean(1, keepdims=True)], 1).reshape(-1, 3) * (1, -1, 1) + (0, MIDDLE, 0)
                seen = ((form.depth(*spots.T) > -.03) | (spots[:, 1] > form.END)).reshape(-1, 4).any(1)
                p, q, names = p[seen], q[seen], names[seen]
            points.append(p)
            normals.append(q)
            stuff += names.tolist()
            pieces += [i] * len(p)
        self.points, self.normals = np.concatenate(points), np.concatenate(normals)
        self.stuff, self.pieces = np.array(stuff), np.array(pieces)
        self.uv = np.zeros((len(self.stuff), 3, 2))

    @staticmethod
    def exact(points, normals):
        """The body's own normals, wherever a corner is on its surface and the triangle lies along it."""
        p = points.reshape(-1, 3) * (1, -1, 1) + (0, MIDDLE, 0)
        n = form.normal(p) * (1, -1, 1)
        face = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
        face = np.repeat(face / np.maximum(np.linalg.norm(face, axis=1, keepdims=True), 1e-12), 3, 0)
        good = (np.abs(form.depth(*p.T)) < .012) & ((n * face).sum(1) > .8)
        return np.where(good[:, None], n, normals.reshape(-1, 3)).reshape(points.shape)


def groups(n, pairs):
    """Numbers things from 0 by which of them are joined, directly or through others."""
    tag = np.arange(n)
    while len(pairs):
        low = np.minimum(tag[pairs[:, 0]], tag[pairs[:, 1]])
        new = tag.copy()
        np.minimum.at(new, tag[pairs[:, 0]], low)
        np.minimum.at(new, tag[pairs[:, 1]], low)
        while True:
            jump = new[new]
            if (jump == new).all():
                break
            new = jump
        new = new[tag]
        if (new == tag).all():
            break
        tag = new
    return np.unique(tag, return_inverse=True)[1]


def pack(flat_, chart, area, scale, cell=4):
    """Fits the pieces on to the texture at so many pixels to a metre, the largest and longest first, each as low as it goes.
    Returns nothing if they do not all fit. Works on a grid of cells."""
    n = SIZE // cell
    size = (n + n // 2,) * 2
    full = np.ones(size, np.float32)
    full[1:n - 1, 1:n - 1] = 0
    order = np.argsort(chart, kind="stable")
    ends = np.searchsorted(chart[order], np.arange(chart.max() + 2))
    out = np.empty_like(flat_)
    long = np.array([np.ptp(flat_[order[a:b]].reshape(-1, 2), axis=0).max() for a, b in zip(ends, ends[1:])])
    for k in np.argsort(-area - .1 * long ** 2):
        on = order[ends[k]:ends[k + 1]]
        p = flat_[on] * scale
        # Points all over each triangle, less than a cell apart.
        spots = []
        steps = np.ceil(np.maximum(np.linalg.norm(p[:, 1] - p[:, 0], axis=1), np.linalg.norm(p[:, 2] - p[:, 0], axis=1)) / (cell * .7)).astype(int) + 1
        for m in np.unique(steps):
            u, v = np.meshgrid(np.linspace(0, 1, m + 1), np.linspace(0, 1, m + 1))
            u, v = u[u + v <= 1.0001], v[u + v <= 1.0001]
            q = p[steps == m]
            spots.append((q[:, :1] + (q[:, 1:2] - q[:, :1]) * u[None, :, None] + (q[:, 2:] - q[:, :1]) * v[None, :, None]).reshape(-1, 2))
        spots = np.concatenate(spots)
        taken, best = np.fft.rfft2(full), None
        for turn in range(8 if area[k] > .25 else 4 if area[k] > .03 else 2):
            a = turn * (math.pi / 8 if area[k] > .25 else math.pi / 4 if area[k] > .03 else math.pi / 2)
            m = np.array(((math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))))
            q = spots @ m
            low = q.min(0)
            ij = ((q - low) / cell).astype(int) + 1
            w, h = ij.max(0) + 2
            if max(w, h) > n - 2:
                continue
            mask = np.zeros(size, np.float32)
            mask[ij[:, 1], ij[:, 0]] = 1
            for axis in (0, 1):  # and a cell to spare all round
                mask = np.maximum(mask, np.maximum(np.roll(mask, 1, axis), np.roll(mask, -1, axis)))
            hits = np.fft.irfft2(taken * np.conj(np.fft.rfft2(mask)), size)[:n - h + 1, :n - w + 1]
            y, x = np.nonzero(hits < .5)
            if len(y):
                at_ = np.argmin((y + h) * 1000 + x)
                rank = (y[at_] + h) * 1000 + x[at_] + w
                if best is None or rank < best[0]:
                    best = rank, y[at_], x[at_], mask, m, low
        if best is None:
            return None
        _, y, x, mask, m, low = best
        full = np.maximum(full, np.roll(mask, (y, x), (0, 1)))
        out[on] = p @ m - low + ((x + 1) * cell, (y + 1) * cell)
    return out, scale


def unfold(parts):
    """Gives everything that is painted its own place on the texture.

    Each stretch of surface is seen flat, from whichever of a few directions it faces most.
    """
    corners = [(part, np.isin(part.stuff, list(PAINTED))) for part in parts]
    points = np.concatenate([part.points[on] for part, on in corners])
    piece = np.concatenate([part.pieces[on] + 1000 * i for i, (part, on) in enumerate(corners)])
    engine = np.concatenate([part.stuff[on] == "engine" for part, on in corners])
    n = len(points)
    # Corners that meet are made one, within each piece.
    keys = np.column_stack([np.repeat(piece, 3), np.round(points.reshape(-1, 3) * 2e4).astype(int)])
    _, first, index = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    index = index.reshape(-1, 3)
    sides = np.sort(np.concatenate([index[:, [0, 1]], index[:, [1, 2]], index[:, [2, 0]]]), 1)
    order = np.lexsort(sides.T)
    same = (sides[order][1:] == sides[order][:-1]).all(1)
    beside = np.column_stack([order[1:][same] % n, order[:-1][same] % n])

    cross = np.cross(points[:, 1] - points[:, 0], points[:, 2] - points[:, 0])
    size = np.linalg.norm(cross, axis=1)
    face, middle = cross / size[:, None], points.mean(1)
    # The ways to look: from both sides, above, below, the ends, and all round the engine.
    ways = [(-1, 0, 0), (1, 0, 0), (0, 0, 1), (0, 0, -1), (0, 1, 0), (0, -1, 0)]
    ways += [(math.cos(a), 0, math.sin(a)) for a in ((k + .5) / 15 * math.tau for k in range(15))]
    ways = np.array(ways, float)
    fit = face @ ways.T
    fit[:, 4:6] -= .25  # only for what faces squarely ahead or behind
    fit[~engine, 6:] = -9
    fit[engine, :4] = -9
    seen = fit.argmax(1)
    if engine.any():  # by petal, not by which way each bit of one faces
        turn = np.floor(np.arctan2(middle[:, 2], middle[:, 0]) / math.tau * 15).astype(int) % 15
        seen = np.where(engine & (seen > 5) & (fit[np.arange(n), 6 + turn] > .1), 6 + turn, seen)
    # The body is cut across in places, as shorter pieces fit together better.
    cut = np.where(piece == 0, np.digitize(MIDDLE - middle[:, 1], (1.92, 5.8, 9.6)), 0)
    for _ in range(8):  # small bits join whatever is next to them
        joined = beside[(seen[beside[:, 0]] == seen[beside[:, 1]]) & (cut[beside[:, 0]] == cut[beside[:, 1]])]
        chart = groups(n, joined)
        area = np.bincount(chart, size / 2)
        a, b = np.concatenate([beside, beside[:, ::-1]]).T
        ok = (area[chart[a]] < .06) & (area[chart[b]] > area[chart[a]]) & (fit[a, seen[b]] > .12)
        if not ok.any():
            break
        seen[a[ok]] = seen[b[ok]]
    joined = beside[(seen[beside[:, 0]] == seen[beside[:, 1]]) & (cut[beside[:, 0]] == cut[beside[:, 1]])]
    chart = groups(n, joined)
    area = np.bincount(chart, size / 2)
    way = ways[seen]
    along = np.where((np.abs(way[:, 1]) > .5)[:, None], (1., 0, 0), (0, 1., 0))
    up = np.cross(way, along)
    flat_ = np.stack([(points * along[:, None]).sum(2), (points * up[:, None]).sum(2)], 2)
    with ThreadPoolExecutor(4) as pool:  # the largest scale that fits
        tries = [got for got in pool.map(lambda scale: pack(flat_, chart, area, scale), (142, 138, 134, 130)) if got is not None]
    if not tries:
        raise SystemExit("The paint does not fit on the texture")
    uv, scale = tries[0]
    a, b = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    print(f"Texture: {chart.max() + 1} pieces, {np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]).sum() / 2 / SIZE ** 2:.0%} used, {scale} pixels to a metre")
    done = 0
    for part, on in corners:
        count = on.sum()
        part.uv[on] = (uv[done:done + count] + (0, STRIP)) / (SIZE, SIZE + STRIP)
        done += count


def lay_out(parts):
    """For each pixel, where on the jet it is, which way it faces and what it is. With half a pixel to spare."""
    tall = SIZE + STRIP
    spot, face, what = np.zeros((tall, SIZE, 3), np.float32), np.zeros((tall, SIZE, 3), np.float32), np.zeros((tall, SIZE), np.int8)
    certain, twice = np.zeros((tall, SIZE), bool), 0
    names = list(PAINTED)
    for part in parts:
        for i in np.flatnonzero(np.isin(part.stuff, names)):
            p = part.uv[i] * (SIZE, tall) - .5
            x0, y0 = np.floor(p.min(0)).astype(int)
            x1, y1 = np.ceil(p.max(0)).astype(int) + 1
            a, b = p[1] - p[0], p[2] - p[0]
            size = a[0] * b[1] - a[1] * b[0]
            if abs(size) < 1e-9:
                continue
            y, x = np.mgrid[y0:y1, x0:x1]
            u = ((x - p[0, 0]) * b[1] - (y - p[0, 1]) * b[0]) / size
            v = (a[0] * (y - p[0, 1]) - a[1] * (x - p[0, 0])) / size
            spare = .75 * max(np.hypot(*a), np.hypot(*b), np.hypot(*(b - a))) / abs(size)
            # Well inside comes before just outside.
            near = (u > -spare) & (v > -spare) & (u + v < 1 + spare)
            sure = (u >= 0) & (v >= 0) & (u + v <= 1)
            old = what[y0:y1, x0:x1]
            take = sure | (near & (old == 0))
            u, v = np.clip(u, 0, 1)[take][:, None], np.clip(v, 0, 1)[take][:, None]
            w = 1 - u - v
            here = w * part.points[i, 0] + u * part.points[i, 1] + v * part.points[i, 2]
            clash = (certain[y0:y1, x0:x1] & sure)[take]
            twice += (np.linalg.norm(spot[y0:y1, x0:x1][take] - here, axis=1) > .05)[clash].sum()
            certain[y0:y1, x0:x1] |= sure
            spot[y0:y1, x0:x1][take] = here
            face[y0:y1, x0:x1][take] = w * part.normals[i, 0] + u * part.normals[i, 1] + v * part.normals[i, 2]
            old[take] = names.index(part.stuff[i]) + 1
    print(f"{twice} pixels of {certain.sum()} are used twice")
    return spot, face / np.maximum(np.linalg.norm(face, axis=2, keepdims=True), 1e-9), what


class Shade:
    """How much of the sky is hidden from a place by the rest of the jet."""

    def __init__(self, parts, rays=40, far=1.3):
        points = np.concatenate([part.points for part in parts]).reshape(-1, 3)
        self.tree = BVHTree.FromPolygons(points.tolist(), np.arange(len(points)).reshape(-1, 3).tolist(), all_triangles=True)
        k = np.arange(rays) + .5
        r, a = np.sqrt(k / rays), k * 2.399963
        self.rays, self.far = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1), far

    def at(self, points, normals):
        side = np.cross(normals, np.where(np.abs(normals[:, :1]) < .7, [[1, 0, 0]], [[0, 1, 0]]))
        side /= np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
        up = np.cross(normals, side)
        hidden = np.zeros(len(points))
        starts = points + normals * .022  # clear of what is laid on the skin
        cast, far = self.tree.ray_cast, self.far
        for ray in self.rays:
            ways = side * ray[0] + up * ray[1] + normals * ray[2]
            for i, (p, w) in enumerate(zip(starts.tolist(), ways.tolist())):
                d = cast(p, w, far)[3]
                if d is not None:
                    hidden[i] += 1 - d / far
        return hidden / len(self.rays)


def draw(parts, shade, path):
    """Makes the texture."""
    tall = SIZE + STRIP
    spot, face, what = lay_out(parts)
    painter = paint.Painter()
    picture = np.full((tall, SIZE, 3), .5, np.float32)
    ys, xs = np.nonzero(what)

    def fill(some):
        y, x = ys[some], xs[some]
        p, n, w = spot[y, x], face[y, x], what[y, x]
        back = MIDDLE - p[:, 1]
        out = np.zeros((len(y), 3), np.float32)
        engine = w == 4
        if (~engine).any():
            k = ~engine
            out[k] = painter.skin(p[k, 0], back[k], p[k, 2], n[k], w[k] == 2, w[k] == 3)
        if engine.any():
            out[engine] = painter.metal(p[engine, 0], back[engine], p[engine, 2])
        picture[y, x] = out
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(fill, np.array_split(np.arange(len(ys)), 24)))
    # Shade, worked out for one pixel in 8 each way.
    coarse = 8
    small = what[coarse // 2::coarse, coarse // 2::coarse] > 0
    y, x = np.nonzero(small)
    y8, x8 = y * coarse + coarse // 2, x * coarse + coarse // 2
    light = np.zeros((*small.shape, 1), np.float32)
    light[y, x, 0] = 1 - shade.at(spot[y8, x8].astype(float), face[y8, x8].astype(float))
    light = paint.spread(light, small.copy(), 3)
    yy, xx = (ys - coarse / 2) / coarse, (xs - coarse / 2) / coarse
    yy, xx = np.clip(yy, 0, small.shape[0] - 1.001), np.clip(xx, 0, small.shape[1] - 1.001)
    i, j = yy.astype(int), xx.astype(int)
    a, b = yy - i, xx - j
    g = light[..., 0]
    g = (g[i, j] * (1 - b) + g[i, j + 1] * b) * (1 - a) + (g[i + 1, j] * (1 - b) + g[i + 1, j + 1] * b) * a
    picture[ys, xs] *= (1 - .55 * np.clip(1 - g, 0, 1) ** 1.1)[:, None]
    picture = paint.spread(picture, what > 0, 6)
    # The instruments, and white for whatever has a plain colour.
    picture[:STRIP] = 1
    for name, (x, y) in PLACES.items():
        drawn = sheets()[name]
        h, w = drawn.shape
        picture[y:y + h, x:x + w] = drawn.ink[..., :3] + (1 - drawn.ink[..., 3:]) * .1
        picture[y - 2:y, x:x + w], picture[y + h:y + h + 2, x:x + w] = picture[y, x:x + w], picture[y + h - 1, x:x + w]
    paint.save(picture, path)
    print(f"{path.name} {SIZE} x {tall}, {path.stat().st_size / 1024:.0f} KB")


PLACES = {"main": (4, 3), "middle": (884, 3), "keys": (1144, 3), "left": (1144, 160), "right": (1144, 260)}  # in the strip, in pixels
WHITE = (1500 / SIZE, 430 / (SIZE + STRIP))
_sheets = {}


def sheets():
    if not _sheets:
        _sheets.update(main=paint.main_board(), middle=paint.middle_board(), keys=paint.keys_board(), left=paint.side_board(False), right=paint.side_board(True))
    return _sheets


def pin(part):
    """Places on the texture for the instruments, and for what has a plain colour."""
    for name in np.unique(part.stuff):
        on = part.stuff == name
        if name.startswith("board-"):
            name = name[6:]
            corner, right, up = (np.array(v) for v in BOARDS[name])
            p = part.points[on] - corner
            drawn = sheets()[name]
            spot = np.stack([(p @ right - drawn.left) * drawn.fine, (p @ up - drawn.low) * drawn.fine], -1)
            spot = np.clip(spot, .5, np.array(drawn.shape[::-1]) - .5) + PLACES[name]
            part.uv[on] = spot / (SIZE, SIZE + STRIP)
        elif name not in PAINTED:
            part.uv[on] = WHITE


def bake(name, part, shade, look):
    """One object, with the colours of the materials moved on to the vertices."""
    n = len(part.stuff)
    colours, shine = np.ones((n, 3, 4), np.float32), np.zeros((n, 3, 2), np.float32)
    plain = np.zeros(n, bool)
    for stuff in np.unique(part.stuff):
        on = part.stuff == stuff
        if stuff in PAINTED:
            shine[on, :, 0] = PAINTED[stuff]
        elif stuff.startswith("board-"):
            shine[on] = (.12, 1)
        else:
            tone, gloss = PALETTE[stuff]
            colours[on, :, :3] = linear(paint.rgb(tone))
            shine[on, :, 0] = gloss
            plain |= on
    if shade and plain.any():
        p, q = part.points[plain].reshape(-1, 3), part.normals[plain].reshape(-1, 3)
        _, first, index = np.unique(np.round(np.column_stack([p, q]), 3), axis=0, return_index=True, return_inverse=True)
        light = (1 - .62 * shade.at(p[first], q[first]))[index.ravel()]
        # It gets dark down the intake and the engine.
        back = MIDDLE - p[:, 1]
        deep = np.repeat(part.stuff[plain] == "duct", 3)
        light = np.where(np.repeat(part.stuff[plain] == "hot", 3), .35 + .65 * light, light)
        light = np.where(deep, 1 - .97 * form.step(4.4, 6.6, back), light)
        colours[plain, :, :3] *= light.reshape(-1, 3, 1)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(part.points.reshape(-1, 3), [], np.arange(n * 3).reshape(-1, 3).tolist())
    mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", shine.ravel())
    mesh.uv_layers.new(name="Paint").data.foreach_set("uv", part.uv.astype(np.float32).ravel())
    layer = mesh.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    layer.data.foreach_set("color", colours.ravel())
    mesh.color_attributes.active_color = layer
    mesh.color_attributes.render_color_index = 0
    mesh.materials.append(look)
    mesh.shade_smooth()
    mesh.normals_split_custom_set_from_vertices(part.normals.reshape(-1, 3).tolist())
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    print(f"{name:10} {n:6} triangles")
    return ob


def look(name, alpha, picture=None):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    tint = nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "Color"
    links.new(tint.outputs["Color"], shader.inputs["Base Color"])
    if picture:
        where, texture, times = nodes.new("ShaderNodeUVMap"), nodes.new("ShaderNodeTexImage"), nodes.new("ShaderNodeVectorMath")
        where.uv_map, times.operation = "Paint", "MULTIPLY"
        texture.image = bpy.data.images.load(str(picture))
        links.new(where.outputs["UV"], texture.inputs["Vector"])
        links.new(tint.outputs["Color"], times.inputs[0])
        links.new(texture.outputs["Color"], times.inputs[1])
        links.new(times.outputs["Vector"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = .38
    shader.inputs["Alpha"].default_value = alpha
    return made


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    picture = ROOT / "public/models/jet.webp"
    fixed, moving, hinges = surfaces()
    glass, frame = canopy()
    pane, mount = visor()
    parts = {"body": Part([hull(), *lip(), *blisters(), *fixed, *nozzle(), *frame, *cockpit(), *mount, *fittings()]), "pilot": Part(pilot())}
    clear = {"glass": Part(glass), "visor": Part(pane)}
    for name, things in moving.items():
        parts[name] = Part(things)
    unfold(parts.values())
    for part in [*parts.values(), *clear.values()]:
        pin(part)
    shade = Shade(parts.values())
    draw(list(parts.values()), shade, picture)
    old = list(scene.collection.objects)
    solid, see = look("jet", 1, picture), look("jet-glass", .35)
    done = {name: bake(name, part, shade, solid) for name, part in parts.items()}
    done |= {name: bake(name, part, None, see) for name, part in clear.items()}
    for ob in old:
        bpy.data.objects.remove(ob)
    for name, ob in done.items():  # some were taken by the pieces, until now
        ob.name = name
    print("Hinges, in the game's directions:")
    for name, ends in hinges.items():
        print(f"  '{name}': [{', '.join(f'at({p.x:.3f}, {p.z:.3f}, {-p.y:.3f})' for p in ends)}],")

    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/jet.glb"), export_format="GLB", export_yup=True, export_materials="NONE",
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/jet.blend"), compress=True)
    bpy.ops.file.make_paths_relative()
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/jet.blend"), compress=True)


main()
