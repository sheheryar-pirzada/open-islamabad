"""Model the Pakistan Monument in Blender: petals, star, terrace, steps and the ring of arches.

    npm run monument

Writes art/blender/monument.blend, to look at or adjust, and public/models/monument.glb for the game.
The plan (petal feet, ring, terrace, steps and pillars) follows OpenStreetMap. Heights and finishes
are by eye from photos, and the murals only suggest the real ones.

x is right and y is forward, down the main steps, in metres from the middle of the petals. The
terrace floor is z = 0. The object "solid" is what people walk on and bump into, never drawn.
"""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
DEEP = -7  # how far walls go down on the level side; the back goes to CLIFF
CLIFF = -21
RING, RING_AT, RING_FLOOR = 15, Vector((.9, -58, 0)), -2.4
SURFACES = {  # colour, picture, metres to one repeat
    "granite": ("#ffffff", "granite", 2.4), "cladding": ("#ffffff", "cladding", 3), "floor": ("#ffffff", "floor", 6),
    "mural": ("#ffffff", "mural", 0), "steel": ("#b4b8ba", None, 0), "white": ("#e9e5da", None, 0),
    "iron": ("#1d1e20", None, 0), "star": ("#101114", None, 0), "gold": ("#d9ab35", None, 0),
    "water": ("#6fa3b4", None, 0), "marble": ("#cfcac0", None, 0), "slot": ("#2a1d19", None, 0),
    "hedge": ("#3c5a2c", None, 0), "leaf": ("#55753a", None, 0), "soil": ("#5a4a38", None, 0),
    "arch": ("#a8474b", None, 0), "sandstone": ("#cfb48c", None, 0), "lamp": ("#fff4d6", None, 0),
}
drawn, solid = [], []


# --- pictures ------------------------------------------------------------------------

def image(name, rgb):
    h, w, _ = rgb.shape
    made = bpy.data.images.new(name, w, h)
    made.pixels.foreach_set(np.dstack([np.clip(rgb, 0, 1), np.ones((h, w))]).astype(np.float32).ravel())
    made.file_format = "JPEG"
    made.pack()
    return made


def hexed(text):
    return np.array([int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def soften(a, r):
    for axis in (0, 1):
        k = np.exp(-np.linspace(-2, 2, 2 * r + 1) ** 2)
        k /= k.sum()
        pad = [(r, r) if i == axis else (0, 0) for i in (0, 1)]
        a = np.apply_along_axis(lambda m: np.convolve(m, k, "valid"), axis, np.pad(a, pad, "edge"))
    return a


def pictures():
    rng = np.random.default_rng(3)
    grain = lambda n, s: 1 + (rng.random((n, n, 1)) - .5) * s

    n = 512  # thin courses of red granite
    rows, cols = 16, 6
    y, x = np.mgrid[0:n, 0:n] / n
    row = np.floor(y * rows)
    u = x * cols + (row % 2) * .5
    tone = rng.random((rows, cols + 1))[row.astype(int), np.floor(u).astype(int) % cols]
    joint = (np.minimum(y * rows % 1, 1 - y * rows % 1) < .07) | (np.minimum(u % 1, 1 - u % 1) < .012)
    granite = hexed("#b57360") * (.86 + .24 * tone[..., None]) * grain(n, .16) * np.where(joint, .74, 1)[..., None]

    cell = 8  # pale stone on the backs of the petals
    tone = rng.random((cell, cell))[(y * cell).astype(int), (x * cell).astype(int)]
    joint = (np.minimum(y * cell % 1, 1 - y * cell % 1) < .025) | (np.minimum(x * cell % 1, 1 - x * cell % 1) < .025)
    cladding = hexed("#ddd3bd") * (.9 + .14 * tone[..., None]) * grain(n, .07) * np.where(joint, .82, 1)[..., None]

    n = 1024  # big rosy slabs, some redder
    y, x = np.mgrid[0:n, 0:n] / n
    tone = rng.random((6, 6))[(y * 6).astype(int), (x * 6).astype(int)][..., None]
    joint = (np.minimum(y * 6 % 1, 1 - y * 6 % 1) < .012) | (np.minimum(x * 6 % 1, 1 - x * 6 % 1) < .012)
    floor = (hexed("#c2a294") * (1 - .3 * (tone > .86)) + (tone > .86) * .3 * hexed("#a5604f")) * (.93 + .12 * tone)
    floor = floor * grain(n, .13) * np.where(joint, .72, 1)[..., None]
    return {"granite": image("granite", granite), "cladding": image("cladding", cladding),
            "floor": image("floor", floor), "mural": image("mural", murals(rng))}


def murals(rng):
    """Five strips side by side: a carved scene for each large petal, and a plain one for the small.
    Across a strip goes from edge to edge of a petal, and up it from the foot to the tip."""
    w, h = 816, 2048  # twice the size it ends up, to smooth the edges
    out = np.zeros((h, w * 5 + 16, 3)) + hexed("#dccfae")
    v, u = np.mgrid[0:h, 0:w].astype(float)
    u, v = (u + .5) / w * 2 - 1, (v + .5) / h  # -1..1, 0..1
    X, Y = u * 7, v * 24  # roughly metres
    box = lambda x0, x1, y0, y1: (X > x0) & (X < x1) & (Y > y0) & (Y < y1)
    dome = lambda x, y, r: (Y > y) & (((X - x) / r) ** 2 + ((Y - y) / (r * 1.25)) ** 2 < 1)
    arch = lambda x, y, r, tall: (abs(X - x) < r) & (Y > y) & (Y < y + tall + np.sqrt(np.clip(r * r - (X - x) ** 2, 0, None)) * 1.3)

    def tower(x, y, r, tall):
        lean = np.clip(1 - (Y - y) / tall * .45, .3, 1)
        return ((abs(X - x) < r * lean) & (Y > y) & (Y < y + tall)) | box(x - r * 1.4, x + r * 1.4, y + tall * .62, y + tall * .67) | dome(x, y + tall, r * .8)

    def ridge(y, high, seed):
        a = np.random.default_rng(seed).random(6) * 6
        line = y + high * sum(np.sin(X * f + a[k]) / (k + 1.6) for k, f in enumerate((.5, 1.1, 2.3, 4.1, 7.7, 13)))
        return Y < line

    def people(y, count, seed, tall=1.0):
        r = np.random.default_rng(seed)
        mask = np.zeros_like(X, bool)
        for _ in range(count):
            x, b, s = r.uniform(-4.2, 4.2), y + r.uniform(0, .7), tall * r.uniform(.8, 1.15)
            mask |= (((X - x) / (.24 * s)) ** 2 + ((Y - b - .55 * s) / (.62 * s)) ** 2 < 1) | (np.hypot(X - x, Y - b - 1.35 * s) < .17 * s)
        return mask

    def scene(k):
        z = np.zeros_like(X)
        def lay(mask, height):
            z[mask] = height
        if k == 0:  # domes and minarets over a gateway
            lay(ridge(6.6, .5, 1), .25)
            lay(box(-3.3, 3.3, 3, 5.6), .6)
            for x, r in ((0, 1.25), (-2.1, .9), (2.1, .9)):
                lay(dome(x, 5.6, r), .9)
            for x in (-3.9, 3.9):
                lay(tower(x, 2.6, .42, 5.6), .95)
            for x in (-2.4, -1.2, 1.2, 2.4):
                lay(arch(x, 3, .42, .9), .2)
            lay(arch(0, 3, .75, 1.4), .15)
            lay(people(.9, 16, 2), 1)
        elif k == 1:  # a fort in the pass
            lay(ridge(8.0, 1.1, 5), .3)
            lay(ridge(6.0, .9, 6), .5)
            lay(box(-2.6, 2.6, 2.8, 5), .75)
            for x in (-2.9, 2.9):
                lay(tower(x, 2.4, .8, 3.4), .95)
            lay(box(-2.6, 2.6, 5, 5.35) & (np.sin(X * 9) > 0), .75)
            lay(arch(0, 2.8, .8, .9), .15)
            lay(abs(X - 1.6 * np.sin(Y * 1.6)) < .35 + (3 - Y) * .12 * (Y < 3), .1)
            lay(people(.8, 11, 7, 1.15), 1)
        elif k == 2:  # the minaret in its garden, with a crowd
            lay(ridge(5.2, .5, 9), .25)
            lay(box(-2.2, 2.2, 2.6, 3.3), .5)
            lay(box(-1.5, 1.5, 3.3, 3.9), .65)
            lay(tower(0, 3.9, .8, 5.2), .95)
            for x in (-3.6, -2.7, 2.7, 3.6):
                lay(((X - x) / .45) ** 2 + ((Y - 4.6) / 1.4) ** 2 < 1, .6)
            lay(people(.8, 24, 11), 1)
        else:  # a square tomb under one dome, and boats on the shore
            lay(ridge(6.2, .4, 13), .25)
            lay(box(-2.2, 1.6, 3.4, 6.2), .7)
            lay(dome(-.3, 6.2, 1.55), .95)
            lay(arch(-.3, 3.4, .75, 1.3), .15)
            for x, y in ((3, 2.7), (-3.4, 2.3), (.9, 1.7)):
                lay((abs(X - x) < 1.1 - (y + .5 - Y) * .6) & (Y > y) & (Y < y + .5), 1)
                lay((X > x) & (X - x < (y + 2.6 - Y) * .45) & (Y > y + .55) & (Y < y + 2.6), .85)
            lay(people(.6, 8, 17, 1.1), 1)
        return z

    red, cream = hexed("#a8434a"), hexed("#e6dcc2")
    for k in range(5):
        lattice_row = np.floor(Y * 2.2)
        a = (X * 2 + (lattice_row % 2) * .5) % 1 - .5
        b = (Y * 2.2) % 1
        scales = np.clip(1.4 - 3 * abs(np.hypot(a, b * .9) - .48), 0, 1)
        z = .1 * scales
        if k < 4:
            carved = scene(k)
            fade = np.clip((9.6 - Y) / 1.4, 0, 1) * np.clip(Y / .4, 0, 1)
            rough = soften(rng.random((h, w)), 6) - .5
            z = z * (1 - np.clip(carved * 2 * fade, 0, 1)) + (carved + rough * .9 * (carved > 0)) * fade * .55
        z = soften(z, 4)
        gy, gx = (2 * g for g in np.gradient(z))
        light = 1 + np.clip((gx * 5 - gy * 7), -.42, .3) - .1 * (z > .08) * (1 - z)
        strip = cream[None, None] * light[..., None]
        # Borders of twining stems between red lines. They follow the edges, and cross near the tip.
        inner = np.where(v < .3, .62, .62 * (1 - ((v - .3) / .5) ** 2))
        wide = .25
        across = (abs(u) - inner) / wide  # 0 to 1 over the border
        band = (across > 0) & (across < 1)
        strip[band | (abs(u) > inner)] = cream * .97
        stem = abs(across - .5 - .24 * np.sin(v * 95)) < .055
        bud = np.hypot((across - .5 + .2 * np.sin(v * 95)) * 1.0, ((v * 95 / math.pi + .5) % 1 - .5) * .62) < .15
        strip[band & (stem | bud)] = red * 1.12
        for edge, thick in ((0, .11), (1, .11)):
            strip[abs(across - edge) < thick] = red
        strip[(abs(u) > .955)] = red * .9
        medal = abs(u) * 7 + abs(v - .765) * 60 < 1.5
        strip[medal] = hexed("#4a3a30")
        strip[medal & (abs(u) * 7 + abs(v - .765) * 60 < .8)] = hexed("#b98d3a")
        out[:, k * w:(k + 1) * w] = strip
    return (out[::2, ::2] + out[1::2, ::2] + out[::2, 1::2] + out[1::2, 1::2]) / 4


# --- shapes ------------------------------------------------------------------------------

def thing(verts, faces, stuff, walk=False, uv=None, show=True, smooth=False):
    mesh = bpy.data.meshes.new(stuff)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    if uv is None:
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


def slab(ring, top, bottom, stuff, walk=True, sides=None, show=True):
    """A flat shape with upright sides, which may be of something else. `ring` goes round once."""
    n = len(ring)
    low = [bottom] * n if isinstance(bottom, (int, float)) else bottom
    up = [Vector((x, y, top)) for x, y in ring]
    down = [Vector((x, y, z)) for (x, y), z in zip(ring, low)]
    thing(up, [tuple(range(n))], stuff, walk, show=show)
    thing([*down, *up], [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], sides or stuff, walk, show=show)


def box(x, y, z, w, d, h, stuff, turn=0.0, walk=False, taper=1.0, show=True):
    """Standing on z."""
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z")
    p = [m @ Vector((a * w / 2 * k, b * d / 2 * k, c * h)) for c, k in ((0, 1), (1, taper)) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return thing(p, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)], stuff, walk, show=show)


def wall(points, base, height, thick, stuff="granite", walk=True, cap=None, closed=False):
    """A wall along a line of points. `base` and `height` may be one for each point."""
    pts = [Vector((p[0], p[1], 0)) for p in points]
    n = len(pts)
    each = lambda v: v if isinstance(v, (list, tuple)) else [v] * n
    base, height = each(base), each(height)
    lines = []
    for i, p in enumerate(pts):
        a = pts[i - 1] if i or closed else p
        b = pts[(i + 1) % n] if i < n - 1 or closed else p
        one, two = (p - a), (b - p)
        one = one.normalized() if one.length > 1e-6 else two.normalized()
        two = two.normalized() if two.length > 1e-6 else one
        out = Vector((-(one + two).y, (one + two).x, 0)).normalized()
        k = thick / 2 / max(out.dot(Vector((-one.y, one.x, 0))), .4)
        lines.append((p + out * k, p - out * k))
    verts = []
    for (l, r), b, h in zip(lines, base, height):
        verts += [(l.x, l.y, b), (r.x, r.y, b), (r.x, r.y, h), (l.x, l.y, h)]
    faces = []
    for i in range(n if closed else n - 1):
        a, b = i * 4, (i + 1) % n * 4
        faces += [(a + k, a + (k + 1) % 4, b + (k + 1) % 4, b + k) for k in range(4)]
    if not closed:
        faces += [(0, 1, 2, 3), tuple((n - 1) * 4 + k for k in (3, 2, 1, 0))]
    thing(verts, faces, stuff, walk)
    if cap:
        wall(points, [h for h in height], [h + .12 for h in height], thick + .16, cap, False, None, closed)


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


def round_ring(r, count, at=(0, 0), start=0.0, end=math.tau):
    whole = abs(end - start) > 6.28
    return [(at[0] + r * math.sin(start + (end - start) * k / (count if whole else count - 1)),
             at[1] - r * math.cos(start + (end - start) * k / (count if whole else count - 1))) for k in range(count)]


def drum(at, r, top, bottom, stuff, count=32, walk=True, sides=None):
    slab(round_ring(r, count, at)[::-1], top, bottom, stuff, walk, sides)


def railing(points, z, closed=False, high=1.0):
    """Black iron, and too tall to step over."""
    pts = [Vector((x, y, z)) for x, y in points]
    for h, r in ((high, .035), (high * .12, .02)):
        pipe([p + Vector((0, 0, h)) for p in pts], r, "iron", 5, closed)
    pairs = list(zip(pts, [*pts[1:], pts[0]] if closed else pts[1:]))
    for a, b in pairs:
        count = max(1, round((b - a).length / .38))
        for k in range(count):
            p = a.lerp(b, k / count)
            box(p.x, p.y, z, .022, .022, high, "iron")
        middle = (a + b) / 2
        turn = math.atan2(b.y - a.y, b.x - a.x)
        solid.append(box(middle.x, middle.y, z, (b - a).length, .08, high, "iron", turn, show=False))


# --- the petals -----------------------------------------------------------------------------

def petal(foot, tip, half, high, thick, strip, light=True):
    """A leaf that rises upright from its foot and arches over to a point near the middle."""
    foot, tip = Vector((*foot, 0)), Vector((*tip, 0))
    way = tip - foot
    reach = way.length
    way.normalize()
    side = Vector((-way.y, way.x, 0))
    most = math.radians(81)

    def place(s, u, depth):
        """s goes up the petal, u across it, and depth from the outer face in."""
        a = s * most
        done = (1 - math.cos(a)) / (1 - math.cos(most))
        inward = Vector((*(way * (high * math.cos(a)))[:2], -reach * math.sin(a))).normalized()
        narrow = (1 - done) ** .72
        width = half * narrow * (1 - .05 * depth)
        rise = high * math.sin(a) / math.sin(most)
        t = (thick * (1 - done) + .45 * done) * depth
        bow = 1.5 * (half / 8) * narrow * u * u  # hollow on the inside
        return foot + way * (reach * done) + Vector((0, 0, rise)) + side * (u * width) + inward * (t + bow)

    stops = [0, .04, .09, .15, .21, .27, .33, .39, .45, .51, .57, .63, .69, .74, .79, .83, .86, .93, .965, 1]
    acrosses = [-1, -.84, -.66, -.45, -.22, 0, .22, .45, .66, .84, 1]
    n = len(acrosses)
    hole = lambda i, j: light and stops[i] >= .855 and stops[i + 1] <= .935 and 2 <= j < n - 3
    for depth, stuff in ((0, "cladding"), (1, "mural")):
        verts = [place(s, u, depth) for s in stops for u in acrosses]
        if stuff == "mural":
            uv = [((strip + .004 + (u + 1) / 2 * .992) * 408 / 2048, s) for s in stops for u in acrosses]
        else:
            uv = [(u * half * (1 - s * .8) / 3, s * high * 1.35 / 3) for s in stops for u in acrosses]
        faces = [(i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j) for i in range(len(stops) - 1) for j in range(n - 1) if not hole(i, j)]
        if depth:
            faces = [f[::-1] for f in faces]
        thing(verts, faces, stuff, uv=uv, smooth=True)
    # The thick edge, in courses of granite, standing a little proud on the inside.
    for u in (-1, 1):
        lines = [[place(s, u * k, d) for s in stops] for k, d in ((1.012, -.02), (1.012, 1.03), (.93, 1.03), (.93, .97))]
        count = len(stops)
        verts = [p for line in lines for p in line]
        run = [0]
        for a, b in zip(lines[0], lines[0][1:]):
            run.append(run[-1] + (b - a).length)
        uv = [(run[i] / 2.4, k / 2.4) for k in (0, thick, thick + half * .08, thick + half * .08 + .1) for i in range(count)]
        faces = [(r * count + i, r * count + i + 1, (r + 1) * count + i + 1, (r + 1) * count + i) for r in range(3) for i in range(count - 1)]
        # Courses lie flat, so they run across the edge rather than along it.
        thing(verts, faces if u > 0 else [f[::-1] for f in faces], "granite", uv=[(b, a) for a, b in uv])
    if light:
        i, k = stops.index(.86), stops.index(.93)
        corner = lambda s, u: (place(s, u, 0), place(s, u, 1))
        a, b, c, d = (corner(stops[i], -.66), corner(stops[i], .45), corner(stops[k], .45), corner(stops[k], -.66))
        for p, q in ((a, b), (b, c), (c, d), (d, a)):
            thing([p[0], p[1], q[1], q[0]], [(0, 1, 2, 3)], "granite")
        for p, q in ((a, c), (b, d)):
            pipe([(p[0] + p[1]) / 2, (q[0] + q[1]) / 2], .13, "white", 4)
    # A plain version to walk into.
    few, verts = [0, .15, .33, .51, .69, .86, 1], []
    for s in few:
        verts += [place(s, -1, 0), place(s, 0, 0), place(s, 1, 0), place(s, 1, 1), place(s, 0, 1), place(s, -1, 1)]
    faces = [(i * 6 + j, i * 6 + (j + 1) % 6, i * 6 + 6 + (j + 1) % 6, i * 6 + 6 + j) for i in range(len(few) - 1) for j in range(6)]
    solid.append(thing(verts, faces, "granite", show=False))
    box((foot + way * thick / 2).x, (foot + way * thick / 2).y, 0, 2 * half + .3, thick + .5, .35, "granite", math.atan2(side.y, side.x))


def petals():
    for s, front, back in ((1, 0, 1), (-1, 2, 3)):
        petal((s * 23.6, 1.4), (s * 2.1, 1.6), 7.6, 17.6, 2.7, front)
        petal((s * 13.6, -15.2), (s * 1.4, -1.9), 7.5, 16.2, 2.1, back)
        petal((s * 21.2, -9.2), (s * 15.2, -6.4), 1.9, 8.6, .8, 4, False)
    petal((0, -20.6), (0, -14.2), 2.2, 9.2, .8, 4, False)


# --- under the petals ---------------------------------------------------------------------------

def middle():
    # The curved metal wall behind, leaning back.
    arc = lambda r, z, a=100, count=41: [Vector((x, y, z)) for x, y in round_ring(r, count, (0, 0), math.radians(-a), math.radians(a))]
    low, high = arc(14.6, 0, 88), arc(15.9, 2.3, 88)
    n = len(low)
    thing([*low, *high], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], "steel", True)
    back = arc(16.1, 2.3, 88)
    foot = arc(16.1, 0, 88)
    thing([*high, *back, *foot], [(k * n + i, k * n + i + 1, (k + 1) * n + i + 1, (k + 1) * n + i) for k in (0, 1) for i in range(n - 1)], "steel")
    # Raised crescents either side, railed at the front.
    for s in (-1, 1):
        for r0, r1, top in ((10.4, 14.4, .3), (12.4, 14.4, .6)):
            span = (math.radians(s * 48), math.radians(s * 118))
            outer, inner = round_ring(r1, 16, (0, 0), *span), round_ring(r0, 16, (0, 0), *span)
            ring = outer + inner[::-1]
            slab(ring if s < 0 else ring[::-1], top, 0, "floor", True, "granite")
        edge = round_ring(10.6, 14, (0, 0), math.radians(s * 48), math.radians(s * 118))
        end = round_ring(14.2, 2, (0, 0), math.radians(s * 118), math.radians(s * 118.1))[0]
        railing([*edge, end], .3)
    # The star in its pool.
    drum((0, 0), 5.0, .28, 0, "granite", 40)
    drum((0, 0), 4.7, .3, .1, "water", 40, False)
    drum((0, 0), 2.95, .36, .1, "granite", 32, False)
    drum((0, 0), 2.7, .4, .1, "marble", 32, False)
    railing(round_ring(5.15, 28), 0, True, .95)
    points = [Vector((r * math.sin(k * math.pi / 5), r * math.cos(k * math.pi / 5), .4)) for k in range(10) for r in ((2.45, 1.12)[k % 2],)]
    thing([*points, Vector((0, 0, 7.4))], [(k, (k + 1) % 10, 10) for k in range(10)], "star", True)
    rng = random.Random(5)
    for k in range(10):  # gold stars on its faces
        a, b, top = points[k], points[(k + 1) % 10], Vector((0, 0, 7.4))
        n = (b - a).cross(top - a).normalized()
        if n.z < 0:
            n = -n
        for t in (.16, .36, .56):
            at = (a.lerp(b, rng.uniform(.4, .6))).lerp(top, t + rng.uniform(-.05, .05)) + n * .012
            right = (b - a).normalized()
            up = n.cross(right)
            size = .15 * (1.1 - t)
            star = [at + (right * math.sin(j * math.pi / 5) + up * math.cos(j * math.pi / 5)) * size * (1 if j % 2 == 0 else .42) for j in range(10)]
            thing([*star, at + n * .01], [(j, (j + 1) % 10, 10) for j in range(10)], "gold")
    # A tilted black slab in front, with the country's outline left to the real one.
    p = [Vector((x, y, z)) for x, y, z in ((-2.6, 16.2, .5), (2.6, 16.2, .5), (3.1, 19.2, .22), (-3.1, 19.2, .22))]
    q = [Vector((v.x, v.y, 0)) for v in p]
    thing([*q, *p], [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], "star", True)


# --- the terrace ----------------------------------------------------------------------------------

PLAZA = [(0, -33), (24.8, -16), (26.6, 11.5), (17, 25), (17, 50)]  # right-hand side, from the back
GATE = 3.4  # half the opening to the ring


def bushes(x0, y0, x1, y1, z, rng, size=.55):
    length = math.hypot(x1 - x0, y1 - y0)
    for k in range(int(length / (size * 1.25))):
        t = (k + .5) / int(length / (size * 1.25))
        r = size * rng.uniform(.8, 1.2)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
        verts = [v.co * rng.uniform(.85, 1.15) + Vector((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z + r * .5)) for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        thing(verts, faces, rng.choice(("hedge", "leaf")))


def planter(x, y, w, d, rng, z=0.0, high=.75):
    box(x, y, z - .5, w, d, high + .5, "granite", walk=True)
    box(x, y, z + high, w - .4, d - .4, .02, "soil")
    if w > d:
        bushes(x - w / 2 + .5, y, x + w / 2 - .5, y, z + high, rng)
    else:
        bushes(x, y - d / 2 + .5, x, y + d / 2 - .5, z + high, rng)


def terrace(rng):
    whole = [*PLAZA, *[(-x, y) for x, y in reversed(PLAZA[1:])]]
    fall = lambda y: CLIFF if y < -10 else -12 if y < 20 else DEEP
    slab(whole, 0, [fall(y) for _, y in whole], "floor", True, "granite")
    for s in (-1, 1):
        # Parapets, broken at the back for the way down to the ring.
        first = Vector(PLAZA[0]).lerp(Vector(PLAZA[1]), GATE / 24.8)
        line = [(s * x, y) for x, y in ((first.x, first.y), *PLAZA[1:])]
        inset = [(x - s * .25 if abs(x) > GATE + .5 else x, y + (.3 if i == 0 else 0)) for i, (x, y) in enumerate(line)]
        wall(inset, 0, 1.0, .45, cap="granite")
        # Tall slots in the high side walls.
        a, b = Vector((s * 24.8, -16)), Vector((s * 26.6, 11.5))
        for k in range(13):
            p = a.lerp(b, (k + 1) / 14)
            box(p.x + s * .02, p.y, -5.2, .1, .8, 4.2, "slot", math.atan2(b.y - a.y, b.x - a.x) - math.pi / 2)
        box(s * 26.2, 12.6, fall(12), 3.4, 3.4, 8.2 - fall(12), "granite", walk=True, taper=.94)
        box(s * 26.2, 12.6, 8.2, 3.4, 3.4, .25, "granite")
        for k in range(2 if s < 0 else 3):  # flagpoles
            x, y = s * (22.6 - k * 2.1), 16.2 + k * 2.4
            pipe([(x, y, 0), (x, y, 13)], .07, "white", 6)
            box(x, y, 0, .5, .5, .25, "granite")
        planter(s * 14.4, 29, 1.7, 7, rng)
        planter(s * 14.4, 43, 1.7, 7, rng)
        planter(s * 8.4, 46.4, 5.2, 1.7, rng)
        for y in (24, 37):  # lamp posts
            pipe([(s * 11.6, y, 0), (s * 11.6, y, 5.6)], .06, "iron", 6)
            box(s * 11.6, y, 5.6, .34, .34, .3, "lamp")
    # Fountain on the way in.
    for r, top, stuff in ((3.4, .55, "granite"), (3.0, .57, "water"), (1.3, .95, "marble"), (1.05, .97, "water")):
        drum((0, 33.5), r, top, 0, stuff, 8, r > 3.2 or r == 1.3)
    # Small square lights let into the floor.
    for r, count in ((12.6, 0), (22, 9), (29, 7)):
        for x, y in round_ring(r, max(count, 1), (0, 0), math.radians(145), math.radians(215)) if count else []:
            box(x, y, -.1, .5, .5, .108, "white")


FLIGHTS, STEPS, RISE, RUN = 6, 4, .15, .38


def stairs(rng):
    """Broad flights down to the museum side, wider towards the bottom, with a cascade in the middle."""
    y, z = 50.0, 0.0
    half = lambda y: 12.6 + (y - 50) * .14
    level = [(y, z)]  # outline from the side
    landing = (46 - FLIGHTS * STEPS * RUN) / FLIGHTS
    ramp = [(y, z)]
    for flight in range(FLIGHTS + 1):
        for _ in range(STEPS if flight < FLIGHTS else 12):  # the last runs on into the ground
            z -= RISE
            level += [(y, z)]
            y += RUN
            level += [(y, z)]
        ramp += [(y, z)]
        if flight < FLIGHTS:
            y += landing
            level += [(y, z)]
            ramp += [(y, z)]
    for line, show in ((level, True), (ramp, False)):
        verts = [v for a, b in line for v in ((-half(a), a, b), (half(a), a, b))]
        for i in range(len(line) - 1):
            tread = abs(line[i][1] - line[i + 1][1]) < 1e-6
            part = [verts[i * 2], verts[i * 2 + 1], verts[i * 2 + 3], verts[i * 2 + 2]]
            thing(part, [(0, 1, 2, 3)], "floor" if tread or not show else "granite", not show, show=show)
    end = y
    under = lambda y: next(b0 + (b1 - b0) * (y - a0) / max(a1 - a0, 1e-6) for (a0, b0), (a1, b1) in zip(ramp, ramp[1:]) if a0 <= y <= a1 + 1e-6)
    stops = [50 + (end - 50) * k / 14 for k in range(15)]
    for s in (-1, 1):
        wall([(s * (half(y) + .3), y) for y in stops], -11, [under(y) + .95 for y in stops], .7)
        wall([(s * 12.6, 50), (s * 17, 50)], -11, 1, .6)
        for k in range(FLIGHTS):  # handrails
            y0 = 50 + k * (STEPS * RUN + landing)
            for x in (6.2, 10.2):
                a, b = Vector((s * x, y0 - .1, under(y0))), Vector((s * x, y0 + STEPS * RUN + .1, under(y0 + STEPS * RUN)))
                pipe([a, a + Vector((0, 0, .95)), b + Vector((0, 0, .95)), b], .03, "steel", 5)
    # Cascade.
    for y0, y1 in ((52, 63), (66, 79)):
        stops = [y0 + (y1 - y0) * k / 8 for k in range(9)]
        for s in (-1, 1):
            wall([(s * 2.7, y) for y in stops], [under(y) - 1 for y in stops], [under(y) + .7 for y in stops], .5)
        wall([(-2.7, y0), (2.7, y0)], under(y0) - 1, under(y0) + .7, .5)
        wall([(-2.7, y1), (2.7, y1)], under(y1) - 1, under(y1) + .7, .5)
        for k in range(8):
            a, b = stops[k], stops[k + 1]
            box(0, (a + b) / 2, under(b) - .6, 5, b - a, .6 + (under(a) - under(b)) + .32, "water" if k % 2 else "marble", walk=True)
    for y0 in (57, 72):
        for s in (-1, 1):
            planter(s * 4.4, y0, 1.5, 5, rng, under(y0 + 2), .7)


# --- the ring of arches behind ------------------------------------------------------------------------

def arcade():
    c, gap = (RING_AT.x, RING_AT.y), math.radians(27)
    drum(c, RING + 1.1, RING_FLOOR, CLIFF, "floor", 48, True, "granite")
    # Steps down from the terrace, then a level way across.
    y, z, run = -30.9, 0.0, .34
    count = 16
    rise = -RING_FLOOR / count
    side = GATE - .15
    top = y - count * run
    slab([(-GATE - 2, -28), (-GATE - 2, -46), (GATE + 2, -46), (GATE + 2, -28)][::-1], RING_FLOOR, CLIFF, "floor", True, "granite")
    # The terrace floor stops at its corner, so the head of the steps is built out beyond it.
    slab([(-side, -30.5), (-side, -33.2), (side, -33.2), (side, -30.5)][::-1], .004, RING_FLOOR, "floor", True, "granite")
    y = -33.2
    for k in range(count):
        box(0, y - (k + .5) * run, RING_FLOOR, side * 2, run, (count - 1 - k) * rise + .001, "floor")
    ramp = [(-side, y, 0), (side, y, 0), (side, y - count * run, RING_FLOOR), (-side, y - count * run, RING_FLOOR)]
    thing(ramp, [(0, 1, 2, 3)], "floor", True, show=False)
    for s in (-1, 1):
        wall([(s * (side + .2), -30.3), (s * (side + .2), y), (s * (side + .2), y - count * run)], RING_FLOOR, [1, .9, RING_FLOOR + .9], .4)
        post = (c[0] + s * RING * math.sin(gap), c[1] + RING * math.cos(gap))
        wall([(s * (GATE + 1.8), -29), (s * (GATE + 1.8), -43.2), post], RING_FLOOR, RING_FLOOR + .9, .4)
    # Arches all round, but for the way in.
    arches = 21
    span = (math.tau - gap * 2) / arches
    at = lambda a, r, z: Vector((c[0] + r * math.sin(a), c[1] + r * math.cos(a), z))  # 0 faces the terrace
    for k in range(arches + 1):
        a = gap + k * span
        p = at(a, RING, 0)
        box(p.x, p.y, RING_FLOOR, .75, .75, 3.0, "sandstone", -a, walk=True)
        box(p.x, p.y, RING_FLOOR + 3.0, .95, .95, .2, "arch", -a)
        if k == arches:
            break
        # A square-edged band, bent over in a half circle.
        half = span / 2
        inner, outer = RING * half - .3, RING * half + .22
        verts, m = [], 14
        for j in range(m + 1):
            t = math.pi * j / m
            for r, out in ((inner, -.33), (outer, -.33), (outer, .33), (inner, .33)):
                verts.append(at(a + half - math.cos(t) * r / RING, RING + out, RING_FLOOR + 3.2 + math.sin(t) * r))
        faces = [(j * 4 + i, j * 4 + (i + 1) % 4, j * 4 + 4 + (i + 1) % 4, j * 4 + 4 + i) for j in range(m) for i in range(4)]
        thing(verts, faces, "arch")
        q = at(a + half, RING, 0)
        box(q.x, q.y, RING_FLOOR, RING * span - .7, .35, .95, "sandstone", -(a + half), walk=True)


def pillars():
    """Four round ones in the garden to the side."""
    for x, y in ((-38.6, 59.9), (-38.3, 50), (-48.1, 49.9), (-48.9, 59.8)):
        drum((x, y), 1.15, 3.4, DEEP, "granite", 20)
        drum((x, y), 1.3, 3.75, 3.4, "granite", 20, False)


# --- output ----------------------------------------------------------------------------------------------

def join(name, things):
    depsgraph = bpy.context.evaluated_depsgraph_get()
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
        shader.inputs["Roughness"].default_value = .8
        c = hexed(colour)
        shader.inputs["Base Color"].default_value = (*np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4), 1)
        if picture:
            node = material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = made[picture]
            material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
    rng = random.Random(2)
    petals()
    middle()
    terrace(rng)
    stairs(rng)
    arcade()
    pillars()
    look, walk = join("monument", drawn), join("solid", solid)
    for ob in set(drawn) | set(solid):
        bpy.data.objects.remove(ob)
    (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/monument.glb"), export_format="GLB", export_yup=True,
                              export_animations=False, export_image_format="JPEG", export_image_quality=82)
    walk.hide_render = True
    walk.hide_set(True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/monument.blend"), compress=True)

    if "--preview" in sys.argv:
        out = sys.argv[sys.argv.index("--preview") + 1]
        sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
        sun.data.energy, sun.rotation_euler = 3.5, (-.8, -.5, .3)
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
        for name, at, to, lens in (("front", (0, 33, 1.7), (0, 0, 6.5), 21), ("air", (-55, 62, 38), (3, 4, 0), 30),
                                   ("top", (0, 26, 62), (0, -20, 0), 30), ("mural", (2, 7, 1.7), (22, 0, 8), 20)):
            camera.location = at
            camera.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
            camera.data.lens, camera.data.clip_end = lens, 500
            scene.render.filepath = f"{out}/mon-{name}.png"
            bpy.ops.render.render(write_still=True)


main()
