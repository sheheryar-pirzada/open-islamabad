"""Model Islamabad's taxis in Blender: one all yellow, one black with a yellow roof.

    npm run taxi

Writes art/blender/taxi.blend, to look at or adjust, and public/models/taxi.glb for the game.
Modelled by eye from photos, without any maker's name or real number.

Names in the .glb: <yellow|black>-body, -glass, -driver (with the steering wheel) and -far (all of it,
simply, for a distance), taxi-helm, which is the steering wheel alone, and wheel, whose outer face
points to +x. The car faces +y here, which is -z in the game, and stands
on the ground. Colours are on the vertices. The first texture coordinate is how shiny a part is, and the second is 1 on paint.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
FRONT, REAR, TRACK, RADIUS = 1.02, -1.14, .6, .262  # axles, half the track, and wheels, as in src/traffic.ts
BELT, HALF = .86, .7
YELLOW, BLACK = "#e8b410", "#15161a"
PALETTE = {  # colour, shine
    "inside": ("#26272a", .05), "rubber": ("#1b1c1e", .1), "trim": ("#232427", .3), "chrome": ("#c9ccce", 1),
    "seat": ("#6d675d", .05), "dash": ("#55565b", .1), "lamp": ("#f3f1e4", 1), "amber": ("#e07a18", .8),
    "red": ("#a8161a", .8), "white": ("#eeece4", .5), "tyre": ("#1c1c1d", .08), "cream": ("#d9cda6", .5),
    "steel": ("#b9bcbe", .8), "sign": ("#f4cf3a", .5), "ink": ("#141414", .2), "gold": ("#e2b52a", .5),
    "stripe": ("#b3221f", .6), "skin": ("#9a6a4c", .1), "cloth": ("#d8d2c2", .05), "hair": ("#17130f", .1),
    "lining": ("#b3ab99", .05), "glass": ("#1d282b", 1), "window": ("#1a2024", 1),
}
SCHEMES = {"yellow": {"paint": YELLOW, "roof": YELLOW}, "black": {"paint": BLACK, "roof": YELLOW}}
OUTLINE = [(1.5, .2), (1.6, .34), (1.6, .64), (1.5, .7), (.74, BELT), (.2, 1.35), (-.45, 1.4), (-1.18, 1.37),
           (-1.56, .9), (-1.62, .8), (-1.62, .34), (-1.5, .2)]


def half_width(y, z):
    """Upright sides, leaning in above the belt line, and drawn in towards the ends."""
    lean = max(z - BELT, 0) * .27
    end = max(abs(y) - 1.2, 0) / .42
    return (HALF - lean) * (1 - .06 * end * end)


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


# --- the car -------------------------------------------------------------------------

SIDE_WINDOWS = [
    [(.5, .9), (.14, 1.29), (-.24, 1.32), (-.24, .9)],
    [(-.31, .9), (-.31, 1.32), (-.84, 1.31), (-.94, .9)],
    [(-1.01, .92), (-.92, 1.3), (-1.12, 1.29), (-1.35, .97), (-1.34, .92)],
]
WINDSCREEN = [(.7, .9), (.24, 1.315)]  # bottom and top, along the middle
HATCH = [(-1.525, .95), (-1.22, 1.325)]


def slab(ends, inset, reach):
    """The four corners of a windscreen on both sides of its glass, `reach` apart."""
    (y0, z0), (y1, z1) = ends
    out = Vector((0, z1 - z0, y0 - y1)).normalized()
    if out.z < 0:
        out = -out
    a, b = half_width(y0, z0) - inset, half_width(y1, z1) - inset
    ring = [Vector((-a, y0, z0)), Vector((a, y0, z0)), Vector((b, y1, z1)), Vector((-b, y1, z1))]
    return [p + out * reach for p in ring], [p - out * reach for p in ring]


def shell():
    def ring(points, side, thin=0.0):
        return [(side * (half_width(y, z) - thin), y, z) for y, z in points]
    body = prism(ring(OUTLINE, -1), ring(OUTLINE, 1), "paint")
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for y in (1.45, 1.3, 1.2, -1.2, -1.35, -1.5):  # so the ends can curve in
        bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(0, y, 0), plane_no=(0, 1, 0))
    bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(0, 0, BELT), plane_no=(0, 0, 1))
    for v in bm.verts:
        v.co.x = math.copysign(half_width(v.co.y, v.co.z), v.co.x)
    bm.to_mesh(body.data)
    bm.free()
    body.data.materials.append(material("inside"))
    rounded(body, .035, 3, 28)

    cabin = [(.62, .36), (.62, BELT), (.17, 1.31), (-.45, 1.355), (-1.15, 1.33), (-1.5, .9), (-1.5, .5), (-.9, .5), (-.8, .36)]
    cutters = [prism(ring(cabin, -1, .05), ring(cabin, 1, .05), "inside")]
    for window in SIDE_WINDOWS:
        cutters.append(prism([(-1, y, z) for y, z in window], [(1, y, z) for y, z in window], "inside"))
    cutters += [prism(*slab(WINDSCREEN, .07, .12), "inside"), prism(*slab(HATCH, .08, .12), "inside")]
    for y in (FRONT, REAR):
        for side in (-1, 1):
            cutters.append(lathe([(.315, side * .46), (.315, side * .9)], "inside", 28, (0, y, RADIUS + .01)))
    for cutter in cutters:
        cutter.data.materials.clear()  # both slots, so that what is cut shows the second
        for name in ("paint", "inside"):
            cutter.data.materials.append(material(name))
        for face in cutter.data.polygons:
            face.material_index = 1
        m = body.modifiers.new("cut", "BOOLEAN")
        m.operation, m.object, m.solver = "DIFFERENCE", cutter, "EXACT"
    depsgraph = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(body.evaluated_get(depsgraph))
    for ob in (body, *cutters):
        bpy.data.objects.remove(ob)
    done.materials.append(material("roof"))
    for face in done.polygons:
        if face.material_index == 0 and face.center.z > 1.33 and face.normal.z > .3:
            face.material_index = 2
    # The inside of the cabin is pale, for whoever rides in it. The wheel arches stay dark.
    done.materials.append(material("lining"))
    for face in done.polygons:
        x, y, z = face.center
        if face.material_index == 1 and y < .65 and not (y < -.8 and z < .6):
            face.material_index = 3
    ob = bpy.data.objects.new("shell", done)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def common():
    out = [shell()]
    add = out.append
    # Bumpers, grille and lights.
    add(box((0, 1.6, .36), (1.38, .17, .17), "trim", .035))
    add(box((0, -1.62, .37), (1.38, .17, .18), "trim", .035))
    add(box((0, 1.6, .565), (.74, .03, .13), "trim", .008))
    for k in range(4):
        add(box((0, 1.618, .52 + k * .03), (.7, .012, .007), "steel"))
    add(pipe([(-.68, 1.13, .16), (-.6, 1.45, .17), (.6, 1.45, .17), (.68, 1.13, .16)], .02, "trim"))
    for s in (-1, 1):
        add(box((s * .49, 1.6, .565), (.235, .035, .14), "chrome", .012))
        add(box((s * .49, 1.614, .565), (.205, .03, .112), "lamp", .012))
        add(box((s * .47, 1.688, .37), (.17, .012, .05), "amber", .004))
        for x, stuff, w in ((.5, "white", .035), (.545, "amber", .05), (.61, "red", .075)):
            add(box((s * x, -1.622, .66), (w, .035, .2), stuff, .006))
        # Doors: gaps, handles, moulding, sills, arches and mirrors.
        side = s * (HALF + .001)
        for y in (.6, -.275, -.96):
            add(box((side, y, .57), (.004, .009, .57 if y > -.9 else .3), "ink") if y > -.9
                else box((side, y + .03, .75), (.004, .009, .2), "ink"))
        add(box((side, .16, .285), (.004, .88, .009), "ink"))
        add(box((side, -.5, .285), (.004, .45, .009), "ink"))
        add(box((side, -.08, .47), (.022, 1.5, .045), "trim", .008))
        add(box((s * .69, -.06, .205), (.04, 1.45, .06), "trim", .01))
        for y in (-.17, -.85):
            add(box((s * .708, y, .755), (.02, .13, .035), "trim", .008))
        for y in (FRONT, REAR):
            arch = [(s * half_width(y + .32 * math.cos(a), .5), y + .32 * math.cos(a), RADIUS + .01 + .32 * math.sin(a))
                    for a in (math.pi * (k / 14) for k in range(15))]
            add(pipe(arch, .014, "trim", 5))
        add(pipe([(s * .67, .47, .9), (s * .76, .47, .93)], .012, "trim"))
        add(box((s * .8, .47, .96), (.15, .07, .1), "trim", .022))
        add(box((s * .8, .433, .96), (.125, .006, .078), "chrome"))
        add(box((s * .64, -1.42, .2), (.13, .012, .2), "rubber"))  # mudflaps
        add(box((s * .64, -1.428, .15), (.07, .006, .03), "red"))
        # Rain gutter, wiper and washer.
        gutter = [(.68, BELT + .03), (.2, 1.355), (-.45, 1.4), (-1.17, 1.37)]
        add(pipe([(s * (half_width(y, z) - .012), y, z) for y, z in gutter], .009, "trim", 5))
        foot = Vector((s * .22 + .12, .735, .885))
        add(pipe([foot, foot + Vector((-.2, -.13, .135)), foot + Vector((-.42, -.17, .165))], .007, "ink", 4))
        add(box((s * .3, .92, .835), (.035, .02, .014), "ink"))
    # Bonnet and hatch gaps, cowl grille, exhaust.
    for x in (-.61, .61):
        add(pipe([(x, .8, BELT - .006), (x * .985, 1.44, .716)], .003, "ink", 4))
    for k in range(5):
        add(box((.2, .79 + k * .016, .855 - k * .003), (.5, .007, .008), "ink"))
    add(box((0, -1.622, .5), (1.2, .006, .008), "ink"))
    add(pipe([(-.42, -1.3, .19), (-.42, -1.68, .19)], .02, "steel", 8))
    add(box((0, -1.612, .82), (.2, .03, .025), "trim", .006))
    # Inside: seats and the dashboard. The wheel and the driver are parts of their own.
    lean = Matrix.Rotation(math.radians(14), 4, "X")
    for x in (-.31, .31):
        add(box((x, -.06, .5), (.44, .46, .16), "seat", .04))
        add(box((x, -.33, .78), (.43, .12, .5), "seat", .045, lean))
        add(box((x, -.41, 1.11), (.23, .08, .14), "seat", .03, lean))
    add(box((0, -.86, .55), (1.18, .42, .16), "seat", .04))
    add(box((0, -1.12, .77), (1.18, .12, .42), "seat", .04, lean))
    add(box((0, .53, .8), (1.2, .22, .16), "dash", .03))
    add(box((.31, .45, .885), (.36, .16, .06), "dash", .02))
    add(box((0, .3, 1.24), (.2, .02, .055), "ink", .008))  # mirror
    return out


def helm():
    """The steering wheel, on the right. It is placed in src/models.ts too."""
    out = []
    add = out.append
    wheel = Matrix.Translation((.31, .27, .88)) @ Matrix.Rotation(math.radians(62), 4, "X")
    add(pipe([wheel @ Vector((.17 * math.cos(a), .17 * math.sin(a), 0)) for a in (k / 18 * math.tau for k in range(18))], .012, "ink", 5, True))
    add(pipe([wheel @ Vector((-.16, 0, 0)), wheel @ Vector((.16, 0, 0))], .012, "ink", 5))
    add(pipe([wheel @ Vector((0, 0, 0)), wheel @ Vector((0, 0, -.22))], .018, "ink", 5))
    return out


def driver():
    out = []
    add = out.append
    lean = Matrix.Rotation(math.radians(14), 4, "X")
    add(box((.31, -.2, .8), (.38, .22, .48), "cloth", .08, lean))
    add(lathe([(.05, -.06), (.05, .06)], "skin", 8, (.31, -.23, 1.06), "Z"))
    head = [(.02, -.12), (.07, -.09), (.088, -.02), (.09, .04), (.07, .1), (.02, .125)]
    add(lathe(head, "skin", 14, (.31, -.215, 1.175), "Z"))
    add(lathe([(.094, .03), (.092, .07), (.072, .115), (.02, .137)], "hair", 14, (.31, -.226, 1.175), "Z"))
    for s in (-1, 1):
        add(pipe([(.31 + s * .2, -.2, .98), (.31 + s * .23, -.02, .8), (.31 + s * .14, .24, .93)], .045, "cloth", 7))
        add(box((.31 + s * .14, .27, .945), (.06, .07, .06), "skin", .02))
    return out


def sign(y):
    """The lit box on the roof."""
    z = 1.4
    low = [(-.2, y - .085, z), (.2, y - .085, z), (.2, y + .085, z), (-.2, y + .085, z)]
    top = [(-.175, y - .045, z + .135), (.175, y - .045, z + .135), (.175, y + .045, z + .135), (-.175, y + .045, z + .135)]
    out = [rounded(prism(low, top, "sign"), .012), box((0, y, z - .008), (.44, .2, .025), "trim", .006)]
    for s in (-1, 1):
        out.append(writing("TAXI", .125, (0, y + s * .0672, z + .07), (-s, 0, 0), (0, -s * .04, .135), "ink"))
    return out


def plate(text, y, z, face, ink, wide=.46):
    s = math.copysign(1, y)
    return [box((0, y, z), (wide, .012, .115), face, .004),
            writing(text, .092, (0, y + s * .0068, z), (-s, 0, 0), (0, 0, 1), ink)]


def yellow_extras():
    out = [*sign(-.05), *plate("ISB 2026", 1.69, .36, "ink", "gold"), *plate("ISB 2026", -1.628, .69, "ink", "gold")]
    (y0, z0), (y1, z1) = HATCH
    for k in range(9):  # slats over the back window
        t = (k + .6) / 9.4
        y, z = y0 + (y1 - y0) * t - .03, z0 + (z1 - z0) * t + .024
        out.append(box((0, y, z), (2 * half_width(y, z) - .2, .046, .005), "white", 0, Matrix.Rotation(math.radians(32), 4, "X")))
    for s in (-1, 1):
        out.append(pipe([(s * .28, y0 - .035, z0 + .03), (s * .2, y1 - .035, z1 + .03)], .007, "white", 4))
        for k in range(5):  # and vents over the rear corners
            z = 1.0 + k * .055
            out.append(box((s * (half_width(-1.1, z) + .004), -1.12 + k * .012, z), (.008, .15 - k * .012, .018), "white"))
    # Spoiler above the hatch, with a brake light.
    out.append(rounded(prism([(-.53, -1.13, 1.385), (-.53, -1.3, 1.405), (-.53, -1.31, 1.425), (-.53, -1.13, 1.41)],
                             [(.53, -1.13, 1.385), (.53, -1.3, 1.405), (.53, -1.31, 1.425), (.53, -1.13, 1.41)], "trim"), .006))
    out.append(box((0, -1.308, 1.414), (.26, .012, .012), "red"))
    return out


def black_extras():
    out = [*sign(.02), *plate("ISB 1947", 1.69, .36, "white", "ink"), *plate("ISB 1947", -1.628, .69, "white", "ink")]
    # Roof rack.
    corners = [(-.44, -.25), (.44, -.25), (.44, -1.08), (-.44, -1.08)]
    for z in (1.47, 1.53):
        path = [Vector((x, y, z)) for x, y in corners]
        out += [pipe([path[i], path[(i + 1) % 4]], .009, "steel", 6) for i in range(4)]
    out += [pipe([(-.44, y, 1.47), (.44, y, 1.47)], .008, "steel", 5) for y in (-.42, -.59, -.76, -.93)]
    out += [pipe([(x, y, 1.37), (x, y, 1.53)], .01, "steel", 5) for x in (-.44, .44) for y in (-.25, -.66, -1.08)]
    for s in (-1, 1):
        out.append(box((s * .36, 1.63, .27), (.035, .06, .1), "trim"))
        out.append(lathe([(.03, -.05), (.066, -.02), (.07, .012)], "chrome", 18, (s * .36, 1.68, .235), "Y"))
        out.append(lathe([(.058, .013), (.03, .022)], "lamp", 18, (s * .36, 1.68, .235), "Y"))
        out.append(box((s * .7125, -.08, .475), (.003, 1.5, .009), "stripe"))
        # A made-up emblem on the front door: a ring, a little cab, and hills.
        x = s * (HALF + .002)
        ring = lambda r, a: (x, .17 + r * math.cos(a), .625 + r * math.sin(a))
        out.append(pipe([ring(.095, k / 24 * math.tau) for k in range(24)], .0045, "gold", 4, True))
        out.append(pipe([(x, .1, .6), (x, .13, .635), (x, .16, .61), (x, .2, .66), (x, .24, .6)], .0045, "gold", 4))
        out.append(box((x, .17, .575), (.004, .09, .018), "gold"))
        out.append(writing("TAXI", .06, (x + s * .0015, -.62, .66), (0, s, 0), (0, 0, 1), "gold"))
    out.append(box((0, -1.19, 1.4), (.5, .012, .012), "red"))
    return out


def glass():
    out = []
    for window in SIDE_WINDOWS:
        cy, cz = (sum(c) / len(window) for c in zip(*window))
        for s in (-1, 1):
            grown = [(cy + (y - cy) * 1.03, cz + (z - cz) * 1.03) for y, z in window]
            out.append(thing([(s * (half_width(y, z) - .022), y, z) for y, z in grown], [tuple(range(len(window)))], "glass"))
    for ends in (WINDSCREEN, HATCH):
        out.append(thing(slab(ends, .062, -.012)[0], [(0, 1, 2, 3)], "glass"))
    return out


def far_car():
    """The whole car in a couple of hundred triangles."""
    def solid(points, stuff, grow=0.0):
        return prism([(-half_width(y, z) - grow, y, z) for y, z in points], [(half_width(y, z) + grow, y, z) for y, z in points], stuff)
    out = [solid([(1.6, .28), (1.6, .66), (.74, BELT), (-1.56, BELT + .03), (-1.62, .8), (-1.62, .28)], "paint"),
           solid([(.74, BELT), (.2, 1.33), (-1.18, 1.33), (-1.56, BELT + .03)], "window", -.012),
           solid([(.25, 1.32), (.2, 1.36), (-.45, 1.4), (-1.18, 1.37), (-1.23, 1.32)], "roof", .004),
           box((0, 0, .25), (1.3, 2.6, .12), "rubber"), box((0, 1.62, .36), (1.36, .1, .17), "trim"),
           box((0, -1.64, .37), (1.36, .1, .17), "trim"), box((0, 0, 1.46), (.38, .12, .13), "sign"),
           box((0, -1.63, .69), (.46, .02, .11), "white")]
    for s in (-1, 1):
        out += [box((s * .49, 1.605, .565), (.22, .02, .13), "lamp"), box((s * .57, -1.625, .66), (.16, .02, .2), "red")]
        for y in (-.28, -.95):  # pillars
            out.append(prism([(s * (half_width(y, BELT) - .02), y + d, BELT) for d in (-.03, .03)] + [(s * (half_width(y, BELT) + .004), y + d, BELT) for d in (.03, -.03)],
                             [(s * (half_width(y, 1.33) - .02), y + d, 1.33) for d in (-.03, .03)] + [(s * (half_width(y, 1.33) + .004), y + d, 1.33) for d in (.03, -.03)], "paint"))
        for y in (FRONT, REAR):
            out.append(lathe([(RADIUS, .5 * s), (RADIUS, .702 * s)], "tyre", 10, (0, y, RADIUS)))
            out.append(lathe([(.16, .6 * s), (.16, .706 * s)], "steel", 8, (0, y, RADIUS)))
    return out


def wheel():
    out = [lathe([(.17, -.075), (.235, -.082), (RADIUS - .004, -.06), (RADIUS, 0), (RADIUS - .004, .06), (.235, .082), (.17, .075), (.17, -.075)], "tyre", 28, ring=True),
           lathe([(.205, .078), (.2, .0835), (.183, .0835), (.178, .076), (.205, .078)], "white", 28, ring=True),
           lathe([(.175, .05), (.176, .078), (.163, .08), (.15, .045), (.12, .035), (.08, .055), (.05, .062), (.04, .076), (.012, .08)], "cream", 28)]
    for k in range(8):  # slots
        a = k / 8 * math.tau
        out.append(box((.042, .134 * math.cos(a), .134 * math.sin(a)), (.012, .03, .034), "ink", 0, Matrix.Rotation(a, 4, "X")))
    for k in range(4):  # nuts
        a = (k + .5) / 4 * math.tau
        out.append(box((.063, .062 * math.cos(a), .062 * math.sin(a)), (.014, .014, .014), "steel"))
    return out


# --- output ----------------------------------------------------------------------------

def srgb(text):
    c = [int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [v / 12.92 if v < .04045 else ((v + .055) / 1.055) ** 2.4 for v in c]


def bake(name, things, paint, look):
    """One object from many, with the colours of the materials moved on to the vertices.

    Something marked `own` already has the normals it needs. A third number in the palette is how solid glass is.
    """
    points, normals, colours, shine = [], [], [], []
    for ob in things:
        if ob.get("own"):
            continue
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
            tone, gloss, *solid = (paint[stuff], .9) if stuff in paint else PALETTE[stuff]
            for loop in tri.loops:
                points.append(mesh.vertices[mesh.loops[loop].vertex_index].co[:])
                normals.append(mesh.corner_normals[loop].vector[:])
                colours.append([*srgb(tone), *(solid or [1])])
                shine.append((gloss, stuff in paint))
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
    solid, clear = look("taxi", 1), look("taxi-glass", .45)
    base, panes, simple, tyre = common(), glass(), far_car(), wheel()
    man, turn = driver(), helm()
    extras = {"yellow": yellow_extras(), "black": black_extras()}
    done = {}
    for name, paint in SCHEMES.items():
        done[f"{name}-body"] = bake(f"{name}-body", [*base, *extras[name]], paint, solid)
        done[f"{name}-glass"] = bake(f"{name}-glass", panes, paint, clear)
        done[f"{name}-driver"] = bake(f"{name}-driver", [*man, *turn], paint, solid)
        done[f"{name}-far"] = bake(f"{name}-far", simple, paint, solid)
    done["wheel"] = bake("wheel", tyre, {}, solid)
    done["taxi-helm"] = bake("taxi-helm", turn, {}, solid)
    for ob in {*base, *man, *turn, *panes, *simple, *tyre, *extras["yellow"], *extras["black"]}:
        bpy.data.objects.remove(ob)

    (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/taxi.glb"), export_format="GLB", export_yup=True,
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animations=False)
    # Set out side by side to look at, on their wheels.
    for i, name in enumerate(SCHEMES):
        for part, shift in (("body", 0), ("glass", 0), ("driver", 0), ("far", 5)):
            done[f"{name}-{part}"].location = (i * 2.4, shift, 0)
        for y in (FRONT, REAR):
            for s in (-1, 1):
                copy = bpy.data.objects.new("wheel", done["wheel"].data)
                copy.location, copy.rotation_euler = (i * 2.4 + s * TRACK, y, RADIUS), (0, 0, 0 if s > 0 else math.pi)
                scene.collection.objects.link(copy)
    done["wheel"].location = (-2, 0, RADIUS)
    done["taxi-helm"].location = (-3, 0, 0)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/taxi.blend"), compress=True)

    if "--preview" in sys.argv:
        out = sys.argv[sys.argv.index("--preview") + 1]
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = 3.5, (.8, .3, .6)
        world = bpy.data.worlds.new("w")
        world.use_nodes = True
        next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[0].default_value = (.5, .62, .75, 1)
        scene.world = world
        camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
        floor = thing([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [(0, 1, 2, 3)], "inside")
        for ob in (sun, camera):
            scene.collection.objects.link(ob)
        scene.camera = camera
        scene.render.resolution_x, scene.render.resolution_y = 1300, 640
        for name, at in (("front", (4.2, 5.2, 2.1)), ("rear", (-1.6, -5.4, 2.1))):
            for part in ("yellow-far", "black-far"):
                done[part].hide_render = True
            camera.location = at
            camera.rotation_euler = (Vector((1.2, 0, .65)) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
            camera.data.lens = 44
            scene.render.filepath = f"{out}/taxi-{name}.png"
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":  # tools/build_cars.py borrows the shapes
    main()
