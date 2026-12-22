"""Model the Red Line's articulated bus in Blender, in two parts that bend in the middle.

    npm run bus

Writes art/blender/metro-bus.blend, to look at or adjust, and public/models/metro-bus.glb for the game.
Modelled by eye from photos, 18 m long and 2.55 m wide, without the operator's or
maker's name or a real number. Doors are on both sides, as platforms can be on either.

The bus faces +y here, which is -z in the game, and stands on the ground. Names in the .glb:
  front-body, front-glass, front-far         origin on the ground below the middle axle
  trailer-body, trailer-glass, trailer-far   origin on the ground below the joint
  fold                                       one pleat of the bellows, its middle at the origin
  wheel                                      outer face towards +x
  sign-0, sign-1                             where it is going: the Secretariat, or Saddar. As front-body
Colours are on the vertices, and the first texture coordinate is how shiny a part is.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
# Metres behind the nose. The axles and the joint are also in src/buses.ts.
AXLE_1, AXLE_2, JOINT, AXLE_3, LENGTH = 2.9, 9.4, 11.6, 15.1, 18
FRONT_END, TRAILER_START = 10.9, 12.3
HALF, SILL, ROOF, FLOOR = 1.275, .34, 3.0, .85
TRACK, RADIUS, ARCH = 1.08, .48, .6
BAND = (1.32, 2.6)  # the black strip that the windows are in
GLASS = (1.38, 2.52)
DOOR = (.8, 2.52)
DOORS = [(4.4, 5.9), (7.2, 8.7), (13.1, 14.5)]
WINDOWS = [(2.45, 4.15), (6.1, 7.0), (8.9, 9.7), (9.78, 10.65), (12.5, 12.95), (14.7, 15.65), (15.73, 16.7), (16.78, 17.7)]
DRIVER, ENTRY = (.75, 2.2), (.72, 1.8)  # his window on the right, and the door across from it
PALETTE = {  # colour, shine
    "paint": ("#c4161c", .9), "inside": ("#8b8c88", .05), "black": ("#141517", .95), "white": ("#eceae4", .7),
    "rubber": ("#1b1c1e", .1), "trim": ("#232427", .3), "chrome": ("#c9ccce", 1), "steel": ("#b9bcbe", .8),
    "seat": ("#40566b", .1), "dash": ("#2b2c30", .1), "lamp": ("#f3f1e4", 1), "amber": ("#e07a18", .8), "red": ("#a8161a", .8),
    "tyre": ("#1c1c1d", .08), "ink": ("#0e0f10", .3), "pole": ("#e3b21c", .5), "floor": ("#6a6c6c", .1), "lining": ("#bfc0bb", .1),
    "skin": ("#9a6a4c", .1), "cloth": ("#c9d3dc", .05), "hair": ("#17130f", .1), "bellows": ("#85847f", .1), "crease": ("#4a4a48", .05),
    "vent": ("#5b1013", .2), "blue": ("#3f5f86", .05), "olive": ("#6d6f4a", .05), "rose": ("#a4566a", .05), "sand": ("#cbb48c", .05), "led": ("#ff5a1f", 0), "plate": ("#d9c21e", .4), "green": ("#2f7a45", .5),
    "glass": ("#1d282b", 1), "window": ("#1a2024", 1),
}


# --- shapes, as in build_taxi.py ----------------------------------------------------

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


def prism(near, far, stuff):
    """Joins two matching rings of points."""
    n = len(near)
    sides = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return thing([*near, *far], [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1)), *sides], stuff)


def rounded(ob, width, segments=2, angle=35):
    m = ob.modifiers.new("round", "BEVEL")
    m.width, m.segments, m.limit_method, m.angle_limit = width, segments, "ANGLE", math.radians(angle)
    return ob


def box(at, size, stuff, round_by=0.0, turn=None):
    x, y, z = (s / 2 for s in size)
    m = Matrix.Translation(at) @ (turn or Matrix())
    p = [m @ Vector((a * x, b * y, c * z)) for a in (-1, 1) for b, c in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    ob = prism(p[:4], p[4:], stuff)
    return rounded(ob, round_by) if round_by else ob


def pipe(path, radius, stuff, sides=6, closed=False):
    path = [Vector(p) for p in path]
    rings, n = [], len(path)
    for i, p in enumerate(path):
        before, after = (path[i - 1], path[(i + 1) % n]) if closed else (path[max(i - 1, 0)], path[min(i + 1, n - 1)])
        way = (after - before).normalized()
        side = way.cross(Vector((.13, .21, .97))).normalized()
        up = side.cross(way)
        rings.append([p + (side * math.cos(a) + up * math.sin(a)) * radius for a in (k / sides * math.tau for k in range(sides))])
    verts = [v for ring in rings for v in ring]
    faces = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) % n * sides + (k + 1) % sides, (i + 1) % n * sides + k)
             for i in range(n if closed else n - 1) for k in range(sides)]
    if not closed:
        faces += [tuple(range(sides)), tuple(range((n - 1) * sides, n * sides))]
    return thing(verts, faces, stuff)


def lathe(profile, stuff, sides=24, at=(0, 0, 0), axis="X", ring=False):
    """Spins (radius, along) points round an axis. A `ring` is left open in the middle."""
    turn = {"X": Matrix(), "Y": Matrix.Rotation(math.pi / 2, 4, "Z"), "Z": Matrix.Rotation(-math.pi / 2, 4, "Y")}[axis]
    verts = [Vector(at) + turn @ Vector((a, r * math.cos(t), r * math.sin(t)))
             for r, a in profile for t in (k / sides * math.tau for k in range(sides))]
    n = len(profile)
    faces = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
             for i in range(n - 1) for k in range(sides)]
    ends = [] if ring else [tuple(range(sides)), tuple(range((n - 1) * sides, n * sides))]
    return thing(verts, faces + ends, stuff)


def writing(text, size, at, right, up, stuff):
    curve = bpy.data.curves.new(text, "FONT")
    curve.body, curve.size, curve.align_x, curve.align_y, curve.resolution_u = text, size, "CENTER", "CENTER", 2
    curve.offset = size * .018  # bolder
    ob = bpy.data.objects.new(text, curve)
    right, up = Vector(right).normalized(), Vector(up).normalized()
    ob.matrix_world = Matrix.Translation(at) @ Matrix((right, up, right.cross(up))).transposed().to_4x4()
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mesh.transform(ob.matrix_world)
    mesh.materials.clear()
    mesh.materials.append(material(stuff))
    bpy.data.objects.remove(ob)
    flat = bpy.data.objects.new(text, mesh)
    bpy.context.scene.collection.objects.link(flat)
    return flat


# --- the bus -------------------------------------------------------------------------

def nose(x, z):
    """How far the front is set back from its foremost point: round in plan, and leaning back higher up."""
    u = min(abs(x) / HALF, 1)
    return .09 * u * u + .2 * u ** 7 + max(z - 1.15, 0) * .085


def tail(x, z):
    u = min(abs(x) / HALF, 1)
    return .03 * u * u + .1 * u ** 7 + max(z - 1.6, 0) * .03


def patch(x0, x1, z0, z1, stuff, proud=.006, end="front", top=None):
    """A piece of the front or back, following its curve. `top` gives other left and right limits for the top."""
    across, up = max(2, math.ceil(abs(x1 - x0) / .06)), 2
    t0, t1 = top or (x0, x1)
    verts = []
    for j in range(up + 1):
        for i in range(across + 1):
            a, b = i / across, j / up
            x, z = (x0 + (x1 - x0) * a) * (1 - b) + (t0 + (t1 - t0) * a) * b, z0 + (z1 - z0) * b
            y = AXLE_2 - nose(x, z) + proud if end == "front" else JOINT - LENGTH + tail(x, z) - proud
            verts.append((x, y, z))
    w = across + 1
    faces = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(up) for i in range(across)]
    ob = thing(verts, faces, stuff)
    want = 1 if end == "front" else -1
    if ob.data.polygons[0].normal.y * want < 0:
        ob.data.flip_normals()
    return ob


def section(grow=0.0, steps=5):
    """The outline from behind, round at the edges of the roof."""
    r, h = .26, HALF + grow
    arc = [(h - r + r * math.cos(a), ROOF + grow - r + r * math.sin(a)) for a in (math.pi / 2 * k / steps for k in range(steps + 1))]
    right = [(h - .03, SILL), (h, SILL + .06), *arc]
    return right + [(-x, z) for x, z in reversed(right)]


def cut_planes(bm, axis, places):
    for p in places:
        co, no = [0, 0, 0], [0, 0, 0]
        co[axis], no[axis] = p, 1
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=co, plane_no=no)


def shell(origin, d0, d1, openings, axles):
    """Painted walls and roof from d0 to d1 metres behind the nose, hollow, with openings for windows and doors."""
    ya, yb = origin - d0, origin - d1
    ring = section()
    body = prism([(x, ya, z) for x, z in ring], [(x, yb, z) for x, z in ring], "paint")
    slots = ["paint", "inside", "black", "white"]
    bm = bmesh.new()
    bm.from_mesh(body.data)
    cut_planes(bm, 2, (1.2, 1.28, *BAND, 2.75))
    if d0 == 0:
        cut_planes(bm, 0, [HALF * k for k in (-.985, -.965, -.93, -.89, -.83, -.75, -.6, -.3, 0, .3, .6, .75, .83, .89, .93, .965, .985)])
        cut_planes(bm, 1, (ya - .3, ya - .62))
    if d1 == LENGTH:
        cut_planes(bm, 0, [HALF * k for k in (-.96, -.85, -.6, 0, .6, .85, .96)])
        cut_planes(bm, 1, (yb + .3,))
    bm.faces.ensure_lookup_table()
    for face in bm.faces:
        c = face.calc_center_median()
        if abs(c.x) > HALF - .02 and abs(face.normal.x) > .9:
            if BAND[0] < c.z < BAND[1]:
                face.material_index = 2
            elif 1.2 < c.z < 1.28 and not (d0 == 0 and c.y > ya - .62):
                face.material_index = 3
    for v in bm.verts:
        if d0 == 0 and v.co.y > ya - .62:
            v.co.y -= nose(v.co.x, v.co.z) * (1 if v.co.y > ya - .01 else .45 if v.co.y > ya - .31 else 0)
        if d1 == LENGTH and v.co.y < yb + .01:
            v.co.y += tail(v.co.x, v.co.z)
    bm.to_mesh(body.data)
    bm.free()

    front, back = ya - (.42 if d0 == 0 else -1), yb + (.16 if d1 == LENGTH else -1)
    cutters = [box((0, (front + back) / 2, (FLOOR + 2.86) / 2), (2 * HALF - .12, front - back, 2.86 - FLOOR), "inside")]
    for side, a, b, z0, z1 in openings:
        cutters.append(box((side * HALF, origin - (a + b) / 2, (z0 + z1) / 2), (.4, b - a, z1 - z0), "inside"))
    if d0 == 0:
        cutters.append(box((0, ya - .3, 1.83), (2 * HALF - .3, 1.4, 1.24), "inside"))
    if d1 == LENGTH:
        cutters.append(box((0, yb, 1.95), (1.9, 1, .9), "inside"))
    for d in axles:
        for s in (-1, 1):
            cutters.append(lathe([(ARCH, s * .72), (ARCH, s * 1.5)], "inside", 28, (0, origin - d, RADIUS)))
    for ob in (body, *cutters):
        kept = [face.material_index for face in ob.data.polygons]
        ob.data.materials.clear()  # which forgets them
        for name in slots:
            ob.data.materials.append(material(name))
        ob.data.polygons.foreach_set("material_index", kept)
    for cutter in cutters:
        for face in cutter.data.polygons:
            face.material_index = 1
        m = body.modifiers.new("cut", "BOOLEAN")
        m.operation, m.object, m.solver = "DIFFERENCE", cutter, "EXACT"
    done = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    for ob in (body, *cutters):
        bpy.data.objects.remove(ob)
    ob = bpy.data.objects.new("shell", done)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def pod(y0, y1, fans):
    """Air conditioning on the roof, with a row of louvres and round fans."""
    low, high = 2.94, 3.27
    a = [(-.82, y0, low), (.82, y0, low), (.82, y1, low), (-.82, y1, low)]
    b = [(-.7, y0 - .35, high), (.7, y0 - .35, high), (.7, y1 + .25, high), (-.7, y1 + .25, high)]
    out = [rounded(prism(a, b, "paint"), .05, 2)]
    for k in range(9):
        out.append(box((-.6 + k * .15, y0 - .62, high + .003), (.05, .42, .012), "vent"))
    for k in range(fans):
        y = y0 - 1.35 - k * (y0 - y1 - 2) / max(fans - 1, 1)
        for x in (-.33, .33):
            out.append(lathe([(.25, 0), (.25, .02), (.2, .025)], "vent", 16, (x, y, high - .004), "Z"))
            out.append(lathe([(.19, .024), (.05, .03)], "ink", 12, (x, y, high - .004), "Z"))
    return out


def seat(x, y, face=1):
    lean = Matrix.Rotation(math.radians(10 * face), 4, "X")
    return [box((x, y, FLOOR + .42), (.42, .42, .07), "seat", .02), box((x, y - face * .22, FLOOR + .72), (.42, .06, .6), "seat", .02, lean),
            box((x, y, FLOOR + .2), (.06, .3, .4), "steel")]


def fittings(origin, doors, windows, sides=(-1, 1)):
    """What both parts share: door leaves, window bars, poles and seats."""
    out = []
    for a, b in doors:
        y0, y1 = origin - a, origin - b
        mid = (y0 + y1) / 2
        for s in sides:
            x = s * (HALF - .035)
            for y in (y0 - .035, mid + .035, mid - .035, y1 + .035):
                out.append(box((x, y, sum(DOOR) / 2), (.04, .06, DOOR[1] - DOOR[0]), "ink"))
            for z in (DOOR[0] + .05, DOOR[1] - .04):
                out.append(box((x, mid, z), (.04, y0 - y1, .1 if z < 1.5 else .08), "ink"))
            for e, w in ((y0 - .1, -1), (y1 + .1, 1)):  # yellow rails across each leaf
                out.append(pipe([(s * (HALF - .1), e, 1.75), (s * (HALF - .1), e + w * .5, 1.15)], .018, "pole", 5))
            for y in (y0 + .08, y1 - .08):
                out.append(pipe([(s * .92, y, FLOOR), (s * .92, y, 2.86)], .02, "pole", 6))
    for a, b in windows:
        for s in sides:
            out.append(box((s * (HALF - .03), origin - (a + b) / 2, 2.14), (.03, b - a, .035), "ink"))
    return out


def rails(y0, y1):
    return [pipe([(s * .55, y0, 2.62), (s * .55, y1, 2.62)], .018, "pole", 5) for s in (-1, 1)]


def person(x, y, z, cloth="cloth", drives=True):
    """Someone sitting: the driver with his hands on the wheel, or a passenger with theirs on their knees."""
    out = [box((x, y, z + .28), (.42, .24, .56), cloth, .08), lathe([(.05, -.05), (.05, .06)], "skin", 8, (x, y, z + .6), "Z"),
           lathe([(.02, -.12), (.07, -.09), (.09, 0), (.07, .1), (.02, .125)], "skin", 12, (x, y, z + .74), "Z"),
           lathe([(.096, .02), (.092, .07), (.07, .115), (.02, .137)], "hair", 12, (x, y - .01, z + .74), "Z")]
    for s in (-1, 1):
        hand, out_, legs = ((.17, .5, .32), .27, "dash") if drives else ((.1, .36, .12), .25, cloth)
        out.append(pipe([(x + s * .22, y, z + .46), (x + s * out_, y + .12, z + .24), (x + s * hand[0], y + hand[1], z + hand[2])], .05, cloth, 6))
        out.append(box((x + s * hand[0], y + hand[1] + .02, z + hand[2] + .01), (.07, .08, .07), "skin", .02))
        out.append(pipe([(x + s * .1, y, z), (x + s * .12, y + .45, z + .02), (x + s * .12, y + .5, z - .4)], .075, legs, 6))
    return out


def lamp_cluster(s):
    """Slanting headlights at the corners."""
    out = [patch(s * .78, s * 1.2, .62, 1.0, "ink", .008, top=(s * .98, s * 1.245))]
    for x, z, r in ((1.0, .74, .075), (1.09, .9, .065)):
        y = AXLE_2 - nose(x, z)
        out.append(lathe([(r + .015, -.03), (r + .015, .008), (r, .011)], "chrome", 14, (s * x, y, z), "Y"))
        out.append(lathe([(r, .009), (.02, .018)], "lamp", 14, (s * x, y, z), "Y"))
    return out


def front_part():
    wide = lambda side, spans, z: [(side, a, b, *z) for a, b in spans]
    near = [w for w in WINDOWS if w[1] < FRONT_END]
    openings = [o for s in (-1, 1) for o in (*wide(s, near, GLASS), *wide(s, DOORS[:2], DOOR))]
    openings += [(1, *DRIVER, *GLASS), (-1, *ENTRY, *DOOR)]
    out = [shell(AXLE_2, 0, FRONT_END, openings, (AXLE_1, AXLE_2)), *fittings(AXLE_2, DOORS[:2], near), *fittings(AXLE_2, [ENTRY], [], (-1,))]
    add = out.append
    out += pod(AXLE_2 - 2.9, AXLE_2 - 8, 3)
    add(box((0, AXLE_2 - 1.5, 3.02), (.6, .6, .1), "paint", .04))
    # The face: black round the windscreen, a grille with a bright edge, lights and plate.
    for s in (-1, 1):
        add(patch(s * 1.12, s * 1.26, 1.2, 2.86, "black", .01))
        out += lamp_cluster(s)
        add(patch(s * .72, s * 1.08, .44, .52, "ink", .006))
        add(patch(s * .74, s * .84, .455, .505, "amber", .012))
    add(patch(-1.26, 1.26, 2.42, 2.86, "black", .01))
    add(patch(-.8, .8, .84, 1.24, "black", .01, top=(-1.26, 1.26)))
    add(patch(-.62, .62, .82, 1.0, "chrome", .016))
    add(patch(-.59, .59, .845, .975, "ink", .022))
    add(patch(-.62, .62, .36, .5, "trim", .006))
    add(patch(-.17, .17, .53, .64, "plate", .014))
    for z in (.41, .45):
        add(patch(-.6, .6, z, z + .014, "ink", .01))
    for s in (-1, 1):  # wipers
        y = AXLE_2 + .02
        add(pipe([(s * .1, y - nose(.1, 1.24), 1.24), (s * .62, y - nose(.62, 1.42), 1.42), (s * .98, y - nose(.98, 1.44) + .01, 1.44)], .012, "ink", 4))
        # Mirrors hang forward on red arms.
        y = AXLE_2 - .32
        add(pipe([(s * 1.2, y, 2.62), (s * 1.42, y + .3, 2.66), (s * 1.52, y + .4, 2.5), (s * 1.52, y + .4, 2.32)], .035, "paint", 6))
        add(box((s * 1.52, y + .4, 2.08), (.2, .12, .46), "ink", .04))
        add(box((s * 1.52, y + .336, 2.08), (.16, .008, .4), "chrome"))
        # Emblem between the doors, and a marker light by each wheel.
        add(lathe([(.17, 0), (.17, .006)], "white", 20, (s * HALF, AXLE_2 - 6.55, .98)) if s > 0 else
            lathe([(.17, 0), (.17, -.006)], "white", 20, (s * HALF, AXLE_2 - 6.55, .98)))
        add(lathe([(.12, s * .004), (.12, s * .01)], "green", 20, (s * HALF, AXLE_2 - 6.55, .98)))
        add(box((s * (HALF + .003), AXLE_2 - 6.55, .96), (.02, .17, .03), "white"))
        for d in (1.95, 4.15, 6.0, 8.55):
            add(box((s * (HALF + .003), AXLE_2 - d, .6), (.012, .1, .035), "amber"))
        for d in (AXLE_1, AXLE_2):
            arch = [(s * (HALF + .002), AXLE_2 - d + (ARCH + .01) * math.cos(a), RADIUS + (ARCH + .01) * math.sin(a))
                    for a in (math.pi * (-.07 + 1.14 * k / 16) for k in range(17))]
            add(pipe([p for p in arch if p[2] > SILL], .018, "trim", 5))
        for y in (4.3, 6.0, 7.1, 8.8):  # flaps along the skirt
            add(box((s * (HALF + .001), AXLE_2 - y, .57), (.004, .01, .42), "vent"))
    # Inside.
    add(box((0, AXLE_2 - 5.8, FLOOR + .006), (2.38, 10, .012), "floor"))
    add(box((0, AXLE_2 - 5.8, 2.85), (2.3, 10, .012), "lining"))
    out += rails(AXLE_2 - 2.6, AXLE_2 - 10.7)
    add(box((0, AXLE_2 - .62, 1.08), (2.2, .4, .45), "dash", .06))
    add(box((.6, AXLE_2 - .9, 1.36), (.7, .25, .14), "dash", .04))
    wheel = Matrix.Translation((.6, AXLE_2 - 1.12, 1.5)) @ Matrix.Rotation(math.radians(35), 4, "X")
    add(pipe([wheel @ Vector((.24 * math.cos(a), .24 * math.sin(a), 0)) for a in (k / 18 * math.tau for k in range(18))], .016, "ink", 5, True))
    add(pipe([wheel @ Vector((-.23, 0, 0)), wheel @ Vector((.23, 0, 0))], .014, "ink", 5))
    add(box((.6, AXLE_2 - 1.75, 1.16), (.5, .48, .14), "dash", .04))
    add(box((.6, AXLE_2 - 2.02, 1.55), (.48, .12, .8), "dash", .04))
    out += person(.6, AXLE_2 - 1.8, 1.22)
    add(box((.62, AXLE_2 - 2.3, 1.45), (1.1, .04, 1.2), "trim"))  # the partition behind him
    for d in (2.95, 3.75, 6.75, 9.15, 9.95):
        for x in (-1.0, -.56, .56, 1.0):
            out += seat(x, AXLE_2 - d)
    for x, d, cloth in ((1.0, 3.75, "cloth"), (.56, 2.95, "sand"), (-1.0, 6.75, "blue"), (.56, 6.75, "rose"), (-.56, 9.15, "olive"), (1.0, 9.95, "cloth")):
        out += person(x, AXLE_2 - d, FLOOR + .5, cloth, False)
    return out


def trailer_part():
    far = [w for w in WINDOWS if w[0] > TRAILER_START]
    openings = [o for s in (-1, 1) for o in (*[(s, a, b, *GLASS) for a, b in far], (s, *DOORS[2], *DOOR))]
    out = [shell(JOINT, TRAILER_START, LENGTH, openings, (AXLE_3,)), *fittings(JOINT, DOORS[2:], far)]
    add = out.append
    out += pod(JOINT - 12.7, JOINT - 16.7, 2)
    end = lambda *a, **k: add(patch(*a, end="back", **k))
    end(-1.12, 1.12, 1.42, 1.5, "black")
    end(-1.12, 1.12, 2.4, 2.8, "black")
    end(-.9, .9, .62, 1.12, "trim")
    for k in range(7):
        end(-.86, .86, .66 + k * .063, .69 + k * .063, "ink", proud=.012)
    end(-.2, .2, .46, .57, "plate", proud=.01)
    for s in (-1, 1):
        end(s * .95, s * 1.14, 1.42, 2.8, "black", proud=.003)
        for z, stuff in ((.7, "red"), (.9, "red"), (1.08, "amber"), (1.22, "white")):
            end(s * 1.02, s * 1.19, z, z + .14, stuff, proud=.014)
        for k in range(8):  # the engine breathes through the sides
            add(box((s * (HALF + .002), JOINT - 17.3, .55 + k * .065), (.008, .85, .03), "vent"))
        for d in (13.0, 14.6, 17.8):
            add(box((s * (HALF + .003), JOINT - d, .5), (.012, .1, .035), "amber"))
        add(box((s * (HALF + .003), JOINT - 12.72, .98), (.012, .3, .3), "white", .003))
        add(box((s * (HALF + .008), JOINT - 12.72, 1.0), (.012, .2, .12), "green", .003))
        arch = [(s * (HALF + .002), JOINT - AXLE_3 + (ARCH + .01) * math.cos(a), RADIUS + (ARCH + .01) * math.sin(a))
                for a in (math.pi * (-.07 + 1.14 * k / 16) for k in range(17))]
        add(pipe([p for p in arch if p[2] > SILL], .018, "trim", 5))
    add(box((0, JOINT - 15.05, FLOOR + .006), (2.38, 5.4, .012), "floor"))
    add(box((0, JOINT - 15.05, 2.85), (2.3, 5.4, .012), "lining"))
    out += rails(JOINT - 12.4, JOINT - 17.5)
    for d in (15.0, 15.8, 16.6, 17.4):
        for x in (-1.0, -.56, .56, 1.0):
            out += seat(x, JOINT - d)
    for x, d, cloth in ((-1.0, 15.0, "sand"), (.56, 15.0, "olive"), (-.56, 15.8, "cloth"), (-1.0, 17.4, "blue")):  # the window at 16.6 on the right is left free
        out += person(x, JOINT - d, FLOOR + .5, cloth, False)
    return out


def panes(origin, d0, d1):
    """Clear glass, just inside the openings."""
    out = []
    def pane(side, a, b, z0, z1):
        x = side * (HALF - .025)
        ob = thing([(x, origin - a, z0), (x, origin - b, z0), (x, origin - b, z1), (x, origin - a, z1)], [(0, 1, 2, 3)], "glass")
        if ob.data.polygons[0].normal.x * side < 0:
            ob.data.flip_normals()
        out.append(ob)
    for s in (-1, 1):
        for a, b in WINDOWS:
            if d0 <= a and b <= d1:
                pane(s, a, b, *GLASS)
        for a, b in DOORS:
            if d0 <= a and b <= d1:
                pane(s, a, b, *DOOR)
    if d0 == 0:
        pane(1, *DRIVER, *GLASS)
        pane(-1, *ENTRY, *DOOR)
        out.append(patch(-1.13, 1.13, 1.2, 2.45, "glass", -.012))
    else:
        out.append(patch(-.96, .96, 1.49, 2.41, "glass", -.012, "back"))
    return out


def fold():
    """A pleat: grey cloth with a dark crease at each edge."""
    deep = .13
    outline = lambda grow: [(x * (1 + grow / HALF), max(z, .5) + (grow if z > 2 else 0)) for x, z in section(-.06, 3)]
    rings = [(-deep, -.09, "crease"), (-.035, .035, "bellows"), (.035, .035, "bellows"), (deep, -.09, "crease")]
    out = []
    for (y0, g0, _), (y1, g1, _), stuff in ((rings[0], rings[1], "bellows"), (rings[1], rings[2], "bellows"), (rings[2], rings[3], "crease")):
        a, b = outline(g0), outline(g1)
        n = len(a)
        out.append(thing([(x, y0, z) for x, z in a] + [(x, y1, z) for x, z in b],
                         [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], stuff))
    return out


def wheel():
    r = RADIUS
    out = [lathe([(.29, -.15), (.44, -.15), (r - .006, -.12), (r, 0), (r - .006, .12), (.44, .15), (.29, .14), (.29, -.15)], "tyre", 28, ring=True),
           lathe([(.29, .12), (.285, .15), (.265, .15), (.25, .06), (.17, .03), (.15, .09), (.11, .12), (.02, .125)], "steel", 28)]
    for k in range(10):
        a = k / 10 * math.tau
        out.append(box((.075, .21 * math.cos(a), .21 * math.sin(a)), (.02, .055, .055), "ink", 0, Matrix.Rotation(a, 4, "X")))
        out.append(box((.1, .13 * math.cos(a + .3), .13 * math.sin(a + .3)), (.03, .02, .02), "chrome"))
    return out


def far_part(origin, d0, d1, axles):
    """The same in a few hundred triangles."""
    ya, yb = origin - d0, origin - d1
    ring = section(0, 1)
    out = [prism([(x, ya - (.05 if d0 == 0 else 0), z) for x, z in ring], [(x, yb, z) for x, z in ring], "paint")]
    front, back = ya - (.6 if d0 == 0 else .1), yb + .15
    for s in (-1, 1):
        x = s * (HALF + .004)
        out.append(box((x, (front + back) / 2, sum(BAND) / 2), (.012, front - back, BAND[1] - BAND[0]), "window"))
        out.append(box((x, (front + back) / 2, 1.24), (.014, front - back, .08), "white"))
        for a, b in DOORS:
            if d0 < a and b < d1:
                out.append(box((x, origin - (a + b) / 2, sum(DOOR) / 2), (.018, b - a, DOOR[1] - DOOR[0]), "window"))
        for d in axles:
            out.append(lathe([(ARCH - .04, s * 1.1), (ARCH - .04, s * (HALF + .008))], "rubber", 12, (0, origin - d, RADIUS)))
            out.append(lathe([(.27, s * 1.1), (.27, s * (HALF + .014))], "steel", 8, (0, origin - d, RADIUS)))
    pods = (2.9, 8) if d0 == 0 else (12.7, 16.7)
    out.append(box((0, origin - sum(pods) / 2, 3.1), (1.5, pods[1] - pods[0], .32), "paint"))
    if d0 == 0:
        out += [box((0, ya - .02, 2.0), (2.3, .08, 1.65), "window"), box((0, ya - .02, .92), (1.24, .09, .16), "chrome")]
        out += [box((s * 1.05, ya - .02, .82), (.26, .09, .3), "lamp") for s in (-1, 1)]
    else:
        out += [box((0, yb, 1.95), (2.0, .04, 1.0), "window"), box((0, yb, .87), (1.8, .04, .5), "trim")]
        out += [box((s * 1.1, yb, .95), (.17, .05, .5), "red") for s in (-1, 1)]
    return out


def sign(text):
    """Orange lights above the windscreen."""
    ob = writing(text, .24, (0, 0, 0), (-1, 0, 0), (0, 0, 1), "led")
    for v in ob.data.vertices:
        z = v.co.z + 2.655
        v.co = (v.co.x, AXLE_2 - nose(v.co.x, z) + .018, z)
    return [ob]


# --- output ----------------------------------------------------------------------------

def srgb(text):
    c = [int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v < .04045 else ((v + .055) / 1.055) ** 2.4 for v in c]


def bake(name, things, look):
    """One object from many, with the colours of the materials moved on to the vertices."""
    points, normals, colours, shine = [], [], [], []
    for ob in things:
        for p in ob.data.polygons:
            p.use_smooth = True
        ob.data.set_sharp_from_angle(angle=math.radians(32))
        even = ob.modifiers.new("even", "WEIGHTED_NORMAL")
        even.keep_sharp = True
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for ob in things:
        mesh = ob.evaluated_get(depsgraph).to_mesh()
        mesh.calc_loop_triangles()
        for tri in mesh.loop_triangles:
            if tri.area < 1e-9:
                continue
            stuff = mesh.materials[tri.material_index].name
            tone, gloss = PALETTE[stuff]
            for loop in tri.loops:
                points.append(mesh.vertices[mesh.loops[loop].vertex_index].co[:])
                normals.append(mesh.corner_normals[loop].vector[:])
                colours.append([*srgb(tone), 1])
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
    print(f"{name:14} {count // 3:6} triangles")
    return ob


def look(name, alpha):
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    tint = nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "Color"
    links.new(tint.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = .3
    shader.inputs["Alpha"].default_value = alpha
    return made


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    solid, clear = look("bus", 1), look("bus-glass", .4)
    parts = {
        "front-body": front_part, "front-glass": lambda: panes(AXLE_2, 0, FRONT_END),
        "front-far": lambda: far_part(AXLE_2, 0, FRONT_END + .75, (AXLE_1, AXLE_2)),
        "trailer-body": trailer_part, "trailer-glass": lambda: panes(JOINT, TRAILER_START, LENGTH),
        "trailer-far": lambda: far_part(JOINT, JOINT, LENGTH, (AXLE_3,)),
        "fold": fold, "wheel": wheel, "sign-0": lambda: sign("SECRETARIAT"), "sign-1": lambda: sign("SADDAR"),
    }
    done = {}
    for name, make in parts.items():
        things = make()
        done[name] = bake(name, things, clear if name.endswith("glass") else solid)
        for ob in things:
            bpy.data.objects.remove(ob)
    (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/metro-bus.glb"), export_format="GLB", export_yup=True,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False)

    # Put together to look at, with the simple one beside it.
    def place(name, at, turn=0.0):
        copy = bpy.data.objects.new(name, done[name].data)
        copy.location, copy.rotation_euler = at, (0, 0, turn)
        scene.collection.objects.link(copy)
        return copy
    joint = AXLE_2 - JOINT
    for name in ("trailer-body", "trailer-glass"):
        done[name].location = (0, joint, 0)
    done["sign-1"].location = (6, 0, 0)
    done["front-far"].location, done["trailer-far"].location = (6, 0, 0), (6, joint, 0)
    n = 7
    for k in range(n):
        place("fold", (0, AXLE_2 - FRONT_END + .02 - (k + .5) * (TRAILER_START - FRONT_END + .04) / n, 0))
    for d in (AXLE_1, AXLE_2, AXLE_3):
        for s in (-1, 1):
            place("wheel", (s * TRACK, AXLE_2 - d, RADIUS), 0 if s > 0 else math.pi)
    done["wheel"].location, done["fold"].location = (-3, 0, RADIUS), (-5, 0, 0)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/metro-bus.blend"), compress=True)

    if "--preview" in sys.argv:
        out = sys.argv[sys.argv.index("--preview") + 1]
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = 3.5, (.8, .3, .6)
        world = bpy.data.worlds.new("w")
        world.use_nodes = True
        next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (.5, .62, .75, 1)
        scene.world = world
        camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        thing([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [(0, 1, 2, 3)], "floor")
        for ob in (sun, camera):
            scene.collection.objects.link(ob)
        scene.camera = camera
        scene.render.resolution_x, scene.render.resolution_y = 1400, 700
        for name, at, to, lens in (("side", (17, 2, 4.5), (0, .3, 1.4), 34), ("front", (-5.5, 18, 3), (0, 6, 1.5), 42),
                                   ("rear", (-7, -17, 3.2), (0, -4, 1.5), 38), ("near", (3.2, 13.6, 1.9), (0, 8, 1.6), 30),
                                   ("far", (20, 16, 6), (4, 0, 1.4), 34)):
            hide = name != "far"
            for part in ("front-far", "trailer-far", "sign-1"):
                done[part].hide_render = hide
            camera.location = at
            camera.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
            camera.data.lens = lens
            scene.render.filepath = f"{out}/bus-{name}.png"
            bpy.ops.render.render(write_still=True)


main()
