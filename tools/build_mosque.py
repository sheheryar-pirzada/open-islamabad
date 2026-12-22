"""Model the Faisal Mosque in Blender: the tent-like hall, four minarets, courtyard, arcades and pools.

    npm run mosque

Writes art/blender/faisal-mosque.blend, to look at or adjust, and public/models/faisal-mosque.glb for
the game. The plan (minarets, courtyard, openings, fountains) follows OpenStreetMap. Heights and
finishes are by eye from photos. No scripture is imitated: the panels
beside the mihrab are left plain.

x is right and y is forward, out of the hall across the courtyard, in metres from the middle of the
hall. The courtyard floor is z = 0. The object "solid" is what people walk on and bump into, never drawn.
"""
import math
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

ROOT = Path(__file__).resolve().parent.parent
DEEP = -14  # how far outside walls go down
HALL = .9  # floor of the hall and the terrace round it
LOWER = -5.2  # floor of the sunken court
PLAZA = -8.2  # foot of the entrance steps
SURFACES = {  # colour, picture, metres to one repeat
    "white": ("#ece9e1", None, 0), "roof": ("#ffffff", "roof", 6), "marble": ("#ffffff", "marble", 9),
    "terrace": ("#ffffff", "terrace", 3), "coffer": ("#ffffff", "coffer", 5.7), "facade": ("#ffffff", "facade", 5.6),
    "plinth": ("#ffffff", "plinth", 4), "slits": ("#ffffff", "slits", 2.8), "inside": ("#ffffff", "inside", 2.8),
    "screen": ("#ffffff", "screen", 3.6), "panel": ("#ffffff", "panel", 0), "skylight": ("#ffffff", "skylight", 0),
    "carpet": ("#ffffff", "carpet", 2.4), "vault": ("#ffffff", "vault", 0),
    "daylight": ("#ffffff", "daylight", 0), "steps": ("#a9a69c", None, 0), "dark": ("#24282a", None, 0),
    "tile": ("#3a78ad", None, 0), "water": ("#4fa9cf", None, 0), "gold": ("#c99a3a", None, 0),
    "bronze": ("#4a4238", None, 0), "hedge": ("#44632f", None, 0), "iron": ("#2b2c2d", None, 0),
    "lamp": ("#fff6df", None, 0),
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
    rng = np.random.default_rng(4)

    def grid(n):
        y, x = np.mgrid[0:n, 0:n] / n
        return x, y

    def slabs(n, count, colour, line, vary, thick=.02, joint=.8):
        x, y = grid(n)
        tone = rng.random((count, count))[(y * count).astype(int), (x * count).astype(int)][..., None]
        a, b = x * count % 1, y * count % 1
        edge = (np.minimum(a, 1 - a) < thick) | (np.minimum(b, 1 - b) < thick)
        out = hexed(colour) * (1 - vary / 2 + vary * tone) * (1 + (rng.random((n, n, 1)) - .5) * .05)
        return np.where(edge[..., None], hexed(line) if line else out * joint, out)

    stain = lambda n, r, s: 1 + (soften(rng.random((n, n)), r) - .5)[..., None] * s
    x, y = grid(256)
    white, dark = hexed("#ece9e1"), hexed("#23282b")
    pick = lambda mask, a, b: np.where(mask[..., None], a, b)

    facade = np.zeros((256, 256, 3)) + white * .97  # one storey: a deep band, then windows between piers
    facade = pick((y > .16) & (y < .62) & (abs(x % .5 - .25) < .19), hexed("#39434a"), facade)
    facade = pick(abs(y - .7) < .012, white * .72, facade)
    plinth = pick((abs(x - .5) < .36), hexed("#cfe0dc"), white)
    plinth = pick((abs(abs(x - .5) - .37) < .015), white * .7, plinth)
    bars = (y * 3 % 1) < .16
    gap = np.minimum(x, 1 - x) < .15
    slits = pick(gap & ~bars, dark, white * .9)
    inside = pick(gap & ~bars, hexed("#f4fbff"), hexed("#d8d3c6"))
    # Rows of little shells, each a scoop of shade in a white block.
    u, v = x * 4 % 1 - .5, y * 4 % 1
    scoop = (np.hypot(u / .4, (v - .62) / .5) < 1) & (v < .62)
    screen = pick(scoop, hexed("#6d7478"), white)
    screen = pick(np.minimum(x, 1 - x) < .035, white * .8, screen)
    # A side of a minaret: a slot of zigzag bars at either edge, and fine ribs between.
    ribs = white * (.86 + .09 * np.sin(x * math.tau * 20))[..., None]
    slot = np.minimum(x, 1 - x) < .13
    zig = abs((y * 3 % 1) - .5) * 2
    panel = pick(slot & (abs(np.minimum(x, 1 - x) / .13 - zig) > .3), dark, ribs)
    panel = pick(~slot & (y < .05), white, panel)
    skylight = pick((y * 4 % 1 < .22) | (np.minimum(x, 1 - x) < .08), white * .93, hexed("#40525c"))
    daylight = pick((y * 4 % 1 < .22) | (np.minimum(x, 1 - x) < .08), white * .8, hexed("#f4fbff"))
    carpet = np.zeros((256, 256, 3)) + hexed("#9c1f2b") * (1 + (rng.random((256, 256, 1)) - .5) * .12)
    carpet = pick((abs(y - .5) < .035) & (x * 16 % 1 < .8), hexed("#d9b98c"), carpet)
    # Between two beams of the ceiling, which are pale and stand proud.
    vault = hexed("#cfc0ab") * (.84 + .3 * np.clip(x, .2, .8))[..., None]
    vault = pick(np.minimum(x, 1 - x) < .1, white, vault)
    made = {
        "vault": vault, "daylight": daylight, "roof": slabs(512, 6, "#edece8", None, .05, .012, .9), "marble": slabs(512, 6, "#c9c6bd", None, .13, .01, .82) * stain(512, 30, .5),
        "terrace": slabs(256, 1, "#a9755c", "#e4dfd4", .0, .06), "coffer": slabs(256, 2, "#98958c", None, .12, .05, .7) * stain(256, 16, .9),
        "facade": facade, "plinth": plinth, "slits": slits, "inside": inside, "screen": screen, "panel": panel,
        "skylight": skylight, "carpet": carpet}
    return {name: image(name, rgb) for name, rgb in made.items()}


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


# --- more shapes ---------------------------------------------------------------------------

def plate(outer, holes, z, stuff, walk=True, show=True):
    """A flat floor with openings in it, facing up."""
    rings = [[Vector((x, y, 0)) for x, y in ring] for ring in (outer, *holes)]
    points = [p for ring in rings for p in ring]
    faces = []
    for a, b, c in tessellate_polygon(rings):
        turn = (points[b] - points[a]).cross(points[c] - points[a]).z
        if abs(turn) > 1e-6:
            faces.append((a, b, c) if turn > 0 else (a, c, b))
    repeat = SURFACES[stuff][2] or 1
    thing([(p.x, p.y, z) for p in points], faces, stuff, walk, [(p.x / repeat, p.y / repeat) for p in points], show)


def skirt(ring, top, bottom, stuff, walk=True):
    """Upright sides round a closed line."""
    n = len(ring)
    verts = [(x, y, z) for z in (bottom, top) for x, y in ring]
    thing(verts, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], stuff, walk)


def rect(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def block(x0, y0, x1, y1, z0, z1, stuff, walk=True, show=True):
    return box((x0 + x1) / 2, (y0 + y1) / 2, z0, x1 - x0, y1 - y0, z1 - z0, stuff, walk=walk, show=show)


def parapet(points, z=0.0, high=1.0, closed=False):
    """A concrete balustrade: a kerb, posts and a heavy rail, solid to walk into."""
    each = z if isinstance(z, list) else [z] * len(points)
    wall(points, each, [h + .3 for h in each], .28, "white", False, closed=closed)
    wall(points, [h + high - .28 for h in each], [h + high for h in each], .34, "white", False, closed=closed)
    n = len(points)
    for i in range(n if closed else n - 1):
        a, b = Vector((*points[i], each[i])), Vector((*points[(i + 1) % n], each[(i + 1) % n]))
        count = max(1, round((b - a).length / 2.4))
        for k in range(count + 1):
            p = a.lerp(b, k / count)
            box(p.x, p.y, p.z, .26, .26, high - .1, "white", math.atan2(b.y - a.y, b.x - a.x))
    first = len(drawn)
    wall(points, [h - .1 for h in each], [h + high for h in each], .3, "white", True, closed=closed)
    del drawn[first:]


def flight(at, way, width, count, rise, run, stuff="steps", deep=.45, rails=(-1, 1)):
    """Steps going down from `at` (the middle of the top edge) towards `way`. Underfoot, a plain ramp."""
    at, way = Vector(at), Vector((*way, 0)).normalized()
    side = Vector((-way.y, way.x, 0))
    turn = math.atan2(way.y, way.x)
    for k in range(count - 1):
        p = at + way * (k + .5) * run
        box(p.x, p.y, at.z - (k + 1) * rise - deep, run + .01, width, deep, stuff, turn)
    end = at + way * (count * run) - Vector((0, 0, count * rise))
    a, b = side * width / 2, -side * width / 2
    thing([at + a, at + b, end + b, end + a], [(0, 1, 2, 3)], "steps", True, show=False)
    for s in rails:
        o = side * s * (width / 2 + .12)
        p, q = at + o, end + o
        wall([p[:2], q[:2]], [p.z - deep - .3, q.z - deep], [p.z + .95, q.z + .95], .24, "white")
    return end


def crescent(at, r, stuff="bronze"):
    """Lying open to the sky, and seen whole from the front."""
    rings, sides, count = [], 8, 25
    for k in range(count):
        t = k / (count - 1) * 2 - 1
        a = -math.pi / 2 + t * math.radians(132)
        thick = r * .2 * math.cos(t * math.pi / 2) ** .8 + .012
        mid = Vector((math.cos(a), 0, math.sin(a)))
        rings.append([Vector(at) + mid * r + (mid * math.cos(b) + Vector((0, .6 * math.sin(b), 0))) * thick
                      for b in (j / sides * math.tau for j in range(sides))])
    faces = [(i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j)
             for i in range(count - 1) for j in range(sides)]
    thing([v for ring in rings for v in ring], faces, stuff, smooth=True)


def ball(at, r, stuff, fine=1):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=fine, radius=r)
    thing([v.co + Vector(at) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces], stuff, smooth=True)
    bm.free()


# --- the hall ----------------------------------------------------------------------------------

TOP, GABLE, REACH, FOOT = 37.0, 29.5, 40.0, 38.5  # peak, height of a gable and how far out, and the corners
WALL = 34.0
across = (TOP - (TOP - GABLE) / REACH * FOOT - 1.2) / FOOT
lie = lambda x, y: TOP - across * abs(x) - (TOP - GABLE) / REACH * y  # the roof above the side facing y
under = lambda u: lie(u, WALL) - 1.3


def quarter(k, u, out, z):
    """From a side of the hall, `out` from the middle: 0 front, 1 left, 2 back, 3 right."""
    x, y = [(u, out), (-out, u), (-u, -out), (out, -u)][k]
    return Vector((x, y, z))


def roof():
    r2 = math.sqrt(.5)
    for k in range(4):
        for s in (-1, 1):
            # Each side of a gable is one great slab, from the peak down to the corner.
            plan = [(.22, 1.2), (.22, REACH), (FOOT - 2 * r2, FOOT + 2 * r2), (1.7 * r2 - .7 * r2, 1.7 * r2 + .7 * r2)]
            up = [quarter(k, s * x, y, lie(x, y)) for x, y in plan]
            low = [quarter(k, s * x, y, lie(x, y) - (1.6 if i in (1, 2) else 1.1)) for i, (x, y) in enumerate(plan)]
            uv = [(p.x / 6, p.y / 6) for p in up]
            thing(up, [(0, 1, 2, 3)], "roof", True, uv)
            thing([*low, *up], [(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)], "white")
            # Underneath, beams fan out from the peak.
            fan, n = [], 9
            for t in range(n + 1):
                fan += [low[0].lerp(low[3], t / n), low[1].lerp(low[2], t / n)]
            for t in range(n):
                thing(fan[t * 2:t * 2 + 4], [(0, 1, 3, 2)], "vault", uv=[(0, 0), (0, 1), (1, 0), (1, 1)])
        # The seam down the middle of the gable, and the glazed one over the corner.
        thing([quarter(k, x, y, lie(0, y) - .5) for x, y in ((-.3, 1), (.3, 1), (.3, REACH - .6), (-.3, REACH - .6))], [(0, 1, 2, 3)], "bronze")
        strip = []
        for j in range(13):
            d = 1.5 + (FOOT - 1.5) * j / 12
            for w in (-1, 1):
                wide = (.8 + 1.4 * j / 12) * w * r2
                strip.append(quarter(k, d - wide, d + wide, lie(d, d) - .75))
        uv = [(w, j * 1.4) for j in range(13) for w in (0, 1)]
        for stuff, a, b in (("skylight", 0, 10), ("tile", 10, 12)):
            thing(strip, [(j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2) for j in range(a, b)], stuff, uv=uv)
        # The same glass from inside, against the sky.
        thing([p - Vector((0, 0, .3)) for p in strip], [(j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2) for j in range(10)], "daylight", uv=uv)
        # The leg it comes down on, running out towards the minaret.
        line = [(29.5, HALL), (29.5, lie(29.5, 29.5) - 1.2), (FOOT - .2, 1.6), (43.6, HALL)]
        verts = [quarter(k, d - w, d + w, z) for w in (-1.35, 1.35) for d, z in line]
        thing(verts, [(0, 1, 2, 3), (7, 6, 5, 4), *[(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]], "white", True)
        # Blades standing round the peak, two to a corner.
        for s in (-1, 1):
            foot = [(1.0, 1.9), (1.0, 3.3), (2.9, 4.1), (3.1, 2.9)]
            tips = [(1.2, 2.3), (1.2, 3.0), (1.8, 3.3), (1.9, 2.9)]
            base = [quarter(k, s * x, y, lie(x, y) - 1) for x, y in foot]
            head = [quarter(k, s * x, y, TOP + z) for (x, y), z in zip(tips, (7.4, 7.0, 5.4, 5.8))]
            thing([*base, *head], [(4, 5, 6, 7), *[(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]], "white")
    # The mast and crescent.
    for z, r in ((TOP, 1.0), (TOP + 3, .75), (TOP + 6, .45)):
        for j in range(6):
            a, b = j / 6 * math.tau, (j + 1) / 6 * math.tau
            c = r * .74
            pipe([(r * math.cos(a), r * math.sin(a), z), (c * math.cos(b), c * math.sin(b), z + 3)], .09, "bronze", 4)
        pipe([(r * math.cos(j / 6 * math.tau), r * math.sin(j / 6 * math.tau), z) for j in range(6)], .1, "bronze", 4, True)
    pipe([(0, 0, TOP - 1), (0, 0, TOP + 9)], .16, "bronze", 6)
    ball((0, 0, TOP + 9.1), .55, "bronze", 2)
    crescent((0, 0, TOP + 12), 2.35)


def sides():
    for k in (1, 2, 3):  # pleated walls with slits between the pleats
        edge = [(-WALL, HALL), (WALL, HALL), (WALL, under(WALL)), (0, under(0)), (-WALL, under(WALL))]
        thing([quarter(k, u, WALL - .15, z) for u, z in edge], [(0, 1, 2, 3, 4)], "slits")
        thing([quarter(k, u, WALL - .7, z) for u, z in edge], [(0, 1, 2, 3, 4)], "inside")
        for j in range(24):
            mid = (j - 11.5) * 2.8
            top = under(mid)
            bend = HALL + min(3.4, (top - HALL) * .5)
            rows = []
            for u, foot, out, head in ((mid - 1.1, 0, 0, top - 1.8), (mid, .12, 1.15, top + .1), (mid + 1.1, 0, 0, top - 1.8)):
                rows.append([quarter(k, u if foot else mid + (u - mid) * .75, WALL + foot, HALL),
                             quarter(k, u, WALL + out, bend), quarter(k, u, WALL + out * .8, max(head, bend + .3))])
            verts = [p for row in rows for p in row]
            thing(verts, [(0, 3, 4, 1), (1, 4, 5, 2), (3, 6, 7, 4), (4, 7, 8, 5)], "white")
    # The front: a pierced screen over open doors.
    sill, half = 7.2, (under(0) - 7.2) / across
    for out in (WALL, WALL - .5):
        thing([(-half, out, sill), (half, out, sill), (0, out, under(0))], [(0, 1, 2)], "screen")
    for u in range(-24, 25, 6):  # mullions
        box(u, WALL + .1, sill, .35, .5, under(u) - sill, "white")
    block(-WALL, WALL - .8, WALL, WALL + .4, sill - 1, sill, "white", False)
    for s in (-1, 1):
        a, b = (WALL, 14) if s > 0 else (-14, -WALL)
        thing([(a, WALL - .2, HALL), (b, WALL - .2, HALL), (b, WALL - .2, sill - 1), (a, WALL - .2, sill - 1)], [(0, 1, 2, 3)], "dark")
    for u in (-33, -27.5, -22, -16.5, -11, -5.5, 0, 5.5, 11, 16.5, 22, 27.5, 33):
        if u:
            box(u, WALL - .1, HALL, .6, .8, sill - 1 - HALL, "white", walk=abs(u) < 14)
    # What people walk into.
    for a in ((-WALL, -WALL, -WALL + .7, WALL), (WALL - .7, -WALL, WALL, WALL), (-WALL, -WALL, WALL, -WALL + .7),
              (-WALL, WALL - .7, -14, WALL), (14, WALL - .7, WALL, WALL)):
        block(*a, HALL, 5, "white", True, False)


def portico():
    """Folded plates of concrete, reaching out over the doors."""
    bays, wide, y0, y1 = 8, 5.5, WALL + .4, 53.0
    x0 = -bays * wide / 2
    flat, low, high = [], [], []
    for j in range(bays * 2 + 1):
        x, valley = x0 + j * wide / 2, j % 2 == 0
        low += [(x, y0, 5.5 if valley else 7.8), (x, 47.5, 5.7 if valley else 7.9), (x, y1, 7.7)]
        high += [(x, y0, 8.1), (x, 47.5, 8.2), (x, y1 + .3, 8.3)]
    for j in range(bays * 2):
        for i in (0, 1):
            flat.append((j * 3 + i, j * 3 + i + 1, j * 3 + i + 4, j * 3 + i + 3))
    thing(low, flat, "white")
    thing(high, flat, "coffer", True)
    n = bays * 2 * 3
    ends = [(i, i + 1) for i in (0, 1)] + [(n + i, n + i + 1) for i in (0, 1)] + [(j * 3 + 2, j * 3 + 5) for j in range(bays * 2)]
    m = len(low)
    thing([*low, *high], [(a, b, m + b, m + a) for a, b in ends], "white")
    for j in range(bays + 1):
        for y in (40.5, 47.5):
            box(x0 + j * wide, y, HALL, .7, .9, 4.9, "white", walk=True)


def interior():
    z = HALL + .06
    thing([(x, y, z) for x, y in rect(-33.2, -33.2, 33.2, 33.2)], [(0, 1, 2, 3)], "carpet")
    # The mihrab stands like an open book against the wall towards the qibla.
    y = -31.6
    for s in (-1, 1):
        a, b = Vector((s * .95, y)), Vector((s * 5.6, y + 2.3))
        verts = [(p.x, p.y - d, h) for d in (0, .4) for p, h in ((a, z), (b, z), (b, 8.6), (a, 7.0))]
        thing(verts, [(0, 1, 2, 3), (7, 6, 5, 4), *[(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]], "white", True)
        pipe([(a.x + s * .25, a.y + .2, 1.6), (b.x - s * .3, b.y - .05, 1.6), (b.x - s * .3, b.y - .05, 7.9), (a.x + s * .25, a.y + .2, 6.5)], .05, "gold", 4, True)
    block(-.95, y - .4, .95, y - .2, z, 6.2, "tile")
    for x in (-.6, -.2, .2, .6):
        block(x - .06, y - .2, x + .06, y - .12, z, 5.6, "gold", False)
    # The great round chandelier.
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=4.6)
    for e in bm.edges:
        pipe([v.co + Vector((0, 0, 17)) for v in e.verts], .045, "gold", 3)
    bm.free()
    ball((0, 0, 17), 1.5, "lamp", 2)
    pipe([(0, 0, 21.5), (0, 0, TOP - 2)], .06, "gold", 4)


# --- minarets --------------------------------------------------------------------------------------

def minaret(cx, cy):
    """A square shaft: broad piers at the corners with ribbed panels set back between them."""
    def rings(stops, stuff):
        verts, faces = [], []
        for z, h in stops:
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                verts.append((cx + a * h, cy + b * h, HALL + z))
        for i in range(len(stops) - 1):
            faces += [(i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j) for j in range(4)]
        thing(verts, faces, stuff)

    def tapered(z0, h0, w0, z1, h1, w1, back, step):
        """Corner piers of width w on a square of half-width h, and a panel on each side."""
        for a in (-1, 1):
            for b in (-1, 1):
                verts = [(cx + a * (h - (w if i in (1, 2) else 0)), cy + b * (h - (w if i in (2, 3) else 0)), HALL + z)
                         for z, h, w in ((z0, h0, w0), (z1, h1, w1)) for i in range(4)]
                thing(verts, [(4, 5, 6, 7), *[(i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i) for i in range(4)]], "white")
        for k in range(4):
            face = [quarter(k, u, h - back, HALL + z) + Vector((cx, cy, 0))
                    for u, h, z in ((-(h0 - w0), h0, z0), (h0 - w0, h0, z0), (h1 - w1, h1, z1), (-(h1 - w1), h1, z1))]
            thing(face, [(0, 1, 2, 3)], "panel", uv=[(0, 0), (1, 0), (1, (z1 - z0) / step), (0, (z1 - z0) / step)])

    rings([(-.1, 4.9), (9.5, 3.25), (9.9, 3.2)], "white")
    thing([(cx + a * 3.2, cy + b * 3.2, HALL + 9.9) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], "white")
    tapered(9.9, 3.15, 1.75, 55, 2.7, 1.45, .35, 4.1)
    rings([(54.4, 2.72), (55.6, 2.72), (55.6, 2.1)], "white")  # the gallery, open below the spire
    rings([(55.6, 1.5), (58.2, 1.5)], "dark")
    for a in (-1, 1):
        for b in (-1, 1):
            box(cx + a * 2.15, cy + b * 2.15, HALL + 55.6, 1.0, 1.0, 2.6, "white")
    rings([(57.6, 2.1), (57.6, 2.72), (58.8, 2.72), (58.8, 1.8)], "white")
    tapered(58.8, 2.65, 1.35, 75, .42, .3, .22, 4.1)
    rings([(75, .44), (77.4, .2), (77.4, 0)], "bronze")
    ball((cx, cy, HALL + 77.6), .32, "bronze")
    crescent((cx, cy, HALL + 78.6), .62)
    solid.append(box(cx, cy, 0, 9.6, 9.6, HALL + 9.9, "white", taper=.66, show=False))
    solid.append(box(cx, cy, HALL + 9.9, 6.2, 6.2, 65, "white", taper=.2, show=False))


# --- the courtyard ------------------------------------------------------------------------------------

RIGHT = [(63, 50), (63, 42), (75, 42), (75, 45.5), (81, 45.5), (81, 86), (75.4, 86), (75.4, 105), (60.6, 105), (60.6, 95), (50.6, 95),
         (50.6, 154.7), (61, 154.7), (61, 144), (75.4, 144), (75.4, 162), (81, 162), (81, 203), (75, 203), (75, 208.5), (69.3, 208.5),
         (69.3, 214), (11.5, 214), (11.5, 208.5)]
LEFT = [(-11.5, 208.5), (-11.5, 214), (-69.3, 214), (-69.3, 208.5), (-75, 208.5), (-75, 203), (-81, 203), (-81, 53.3), (-75, 53.3), (-75, 47)]
COURT = [(-10, 107.2), (-17.9, 115.1), (-17.9, 134.3), (-10, 142.2), (10, 142.2), (17.9, 134.3), (17.9, 115.1), (10, 107.2)]
MIDDLE = 124.7
PLANTERS = [(-52.7, 78.5), (-52.2, 154.4)]
WELLS = [(-52.2, 125.5), (-57.4, 183.6), (-22.8, 183.6), (23.1, 183.6), (57.9, 183.6)]
GRID = 5.7


def courtyard():
    square = lambda x, y, r: rect(x - r, y - r, x + r, y + r)
    outline = [(54, 50), *RIGHT, *LEFT, (-54, 47)]
    plate(outline, [COURT, *[square(x, y, 2.9) for x, y in PLANTERS], *[square(x, y, 5.6) for x, y in WELLS]], 0, "marble")
    skirt(outline, 0, DEEP, "facade")
    skirt([(x * 1.0006, y) for x, y in outline], .02, -1.1, "white", False)
    # Pale strips leading up to the hall and round the pool.
    for x in (-14.6, 14.6):
        for y0, y1 in ((62, 106), (143.4, 172)):
            thing([(a, b, .05) for a, b in rect(x - .6, y0, x + .6, y1)], [(0, 1, 2, 3)], "white")
    for y in (MIDDLE - 9.8, MIDDLE + 9.8):
        for x0, x1 in ((-62, -19), (19, 50)):
            thing([(a, b, .05) for a, b in rect(x0, y - .5, x1, y + .5)], [(0, 1, 2, 3)], "white")
    for x, y in PLANTERS:
        skirt(square(x, y, 2.9), 0, -1, "white")
        parapet_low(x, y, 3.05)
        block(x - 2.8, y - 2.8, x + 2.8, y + 2.8, -.9, .9, "hedge")
    for x, y in WELLS:
        skirt(square(x, y, 5.6), 0, -5, "facade")
        plate(square(x, y, 5.6), [], -5, "marble")
        parapet(square(x, y, 5.75), closed=True)
        block(x - 3, y - 3, x + 3, y + 3, -5, -3.6, "hedge")
    # Balustrades along every edge but the hall and the entrance steps.
    inset = lambda line, d=.25: [(x - math.copysign(d, x), y) for x, y in line]
    parapet(inset([(55.5, 50), *RIGHT[:11], (50.6, 105)]))
    parapet(inset([(50.6, 144), *RIGHT[11:], *LEFT, (-55.5, 47)]))


def parapet_low(x, y, r):
    wall(rect(x - r, y - r, x + r, y + r), 0, .55, .4, "white", closed=True)


def sunken():
    """The fountain court below, reached by four stairs from the corners of the opening."""
    scaled = lambda k: [(x * k, MIDDLE + (y - MIDDLE) * k) for x, y in COURT]
    room = rect(-27, MIDDLE - 27, 27, MIDDLE + 27)
    skirt(COURT, 0, -1.1, "white")
    plate(room, [COURT], -1.1, "white", False)
    plate(room, [], LOWER, "marble")
    skirt(room, -1.1, LOWER, "tile")
    for k in range(8):
        a, b = Vector(scaled(1.06)[k]), Vector(scaled(1.06)[(k + 1) % 8])
        for t in ((0, .5) if (b - a).length > 12 else (0,)):
            p = a.lerp(b, t)
            box(p.x, p.y, LOWER, .7, .7, -1.1 - LOWER, "white", walk=True)
    for x in (-23, 23):
        for y in (-22, -7.5, 7.5, 22):
            box(x, MIDDLE + y, LOWER, .7, .7, -1.1 - LOWER, "white", walk=True)
    slab(scaled(.62)[::-1], LOWER + .45, LOWER, "white")
    slab(scaled(.58)[::-1], LOWER + .5, LOWER + .3, "water", False)
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):  # a low pyramid of white ribs over the jets
        pipe([(a * 4.6, MIDDLE + b * 4.6, LOWER + .5), (0, MIDDLE, LOWER + 2.6)], .16, "white", 4)
    pipe([(a * 4.6, MIDDLE + b * 4.6, LOWER + .6) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))], .18, "white", 4, True)
    half, rise, run = 17, -LOWER / 34, .32
    for a in (-1, 1):
        for b in (-1, 1):
            head = Vector((a * 13.95, MIDDLE + b * 13.55, 0))
            way = Vector((-a, -b, 0)).normalized()
            side = Vector((-way.y, way.x, 0))
            flight(head + side * 1.35, way[:2], 2.4, half, rise, run, "white", .35, (1,))
            z = LOWER / 2
            c = head + way * (half * run + 1.3)
            box(c.x, c.y, z - .35, 2.6, 5.3, .35, "white", math.atan2(way.y, way.x), walk=True)
            corner = lambda s, u: (head + way * (half * run + s) + side * u)[:2]
            parapet([corner(0, 2.6), corner(2.5, 2.6), corner(2.5, -2.6), corner(0, -2.6)], z)
            flight(head + side * -1.35 + way * (half * run) + Vector((0, 0, z)), (-way)[:2], 2.4, half, rise, run, "white", .35, (1, -1))
    # Balustrade round the opening, broken at the stairs.
    for a in (-1, 1):
        for b in (-1, 1):
            m = Vector((a * 14.05, MIDDLE + b * 13.65))
            along = Vector((a, -b)).normalized()
            parapet([(a * 18.1, MIDDLE), (a * 18.1, MIDDLE + b * 9.7), tuple(m + along * 2.75)])
            parapet([tuple(m - along * 2.75), (a * 10, MIDDLE + b * 17.7), (0, MIDDLE + b * 17.7)])


def canopy(x0, y0, x1, y1, floor=0.0, high=4.2):
    """A flat concrete roof, folded underneath, on rows of square pillars."""
    nx, ny = max(1, round((x1 - x0) / GRID)), max(1, round((y1 - y0) / GRID))
    dx, dy = (x1 - x0) / nx, (y1 - y0) / ny
    top = floor + high + 1
    plate(rect(x0, y0, x1, y1), [], top, "coffer")
    skirt(rect(x0, y0, x1, y1), top + .15, top - .75, "white")
    verts, faces = [], []
    for i in range(nx):
        for j in range(ny):
            a, b, n = x0 + i * dx, y0 + j * dy, len(verts)
            verts += [(a, b, top - .75), (a + dx, b, top - .75), (a + dx, b + dy, top - .75), (a, b + dy, top - .75), (a + dx / 2, b + dy / 2, top - .15)]
            faces += [(n + k, n + (k + 1) % 4, n + 4) for k in range(4)]
    thing(verts, faces, "white")
    # Pillars stand in from the edge, one to every other fold.
    xs = [x0 + .9 + (x1 - x0 - 1.8) * i / max(1, round((x1 - x0) / 9)) for i in range(max(1, round((x1 - x0) / 9)) + 1)]
    ys = [y0 + .9 + (y1 - y0 - 1.8) * j / max(1, round((y1 - y0) / 9)) for j in range(max(1, round((y1 - y0) / 9)) + 1)]
    for x in xs:
        for y in ys:
            if any(abs(x - a) < 6.4 and abs(y - b) < 6.4 for a, b in WELLS):
                continue
            box(x, y, floor, .5, .5, high + .3, "white", walk=True)


def arcades():
    canopy(-80, 54.5, -63.2, 191)  # along the side towards the hills
    canopy(-80, 191, 80, 202.5)  # across the far end
    canopy(-68.5, 202.5, -12.3, 213.2)
    canopy(12.3, 202.5, 68.5, 213.2)
    canopy(63.5, 163, 80, 191)
    canopy(62, 145, 74.5, 163)
    canopy(63.8, 46.5, 80, 85)  # towards the city, either side of the entrance
    canopy(62, 85, 74.5, 104)
    for s in (-1, 1):  # beside the portico
        for near, far, y in ((22.4, 41.2, 46.6), (41.2, 55, 51.8)):  # stepping back round the minaret
            canopy(min(s * near, s * far), y, max(s * near, s * far), 57.5, HALL, 3.6)
    canopy(-63.2, 47.6, -55, 57.5, 0, 4.5)
    canopy(55, 50.6, 63.8, 57.5, 0, 4.5)


def pavilion():
    """A space frame on four pairs of pillars, over the head of the courtyard."""
    n, half, y0, z = 9, 13.5, 165, 8.2
    size = half * 2 / n
    verts, faces = [], []
    for i in range(n):
        for j in range(n):
            a, b, m = -half + i * size, y0 - half + j * size, len(verts)
            verts += [(a, b, z + 1.7), (a + size, b, z + 1.7), (a + size, b + size, z + 1.7), (a, b + size, z + 1.7), (a + size / 2, b + size / 2, z)]
            faces += [(m + k, m + 4, m + (k + 1) % 4) for k in range(4)]
    thing(verts, faces, "white")
    for i in range(n):  # the bars that join the points below, and the lattice above
        c = -half + (i + .5) * size
        pipe([(c, y0 - half + size / 2, z), (c, y0 + half - size / 2, z)], .09, "white", 4)
        pipe([(-half + size / 2, y0 + c, z), (half - size / 2, y0 + c, z)], .09, "white", 4)
    plate(rect(-half, y0 - half, half, y0 + half), [], z + 1.75, "coffer")
    skirt(rect(-half, y0 - half, half, y0 + half), z + 1.9, z + 1.4, "white")
    for a in (-1, 1):
        for b in (-1, 1):
            for x, y in ((9.4, 7.2), (6.6, 10)):
                box(a * x, y0 + b * y, 0, 1.0, 1.0, z + 5, "white", walk=True)
    # A white frame, like a doorway, looking over the fountain to the hall.
    line = [(-3.2, 0), (-3.2, 4.4), (0, 7), (3.2, 4.4), (3.2, 0)]
    inner = [(-2.5, 0), (-2.5, 4.1), (0, 6.1), (2.5, 4.1), (2.5, 0)]
    m = len(line)
    verts = [(x, 146 + d, h) for d in (-.4, .4) for ring in (line, inner) for x, h in ring]
    faces = []
    for i in range(m - 1):
        faces += [(i, i + 1, m + i + 1, m + i), (2 * m + i, 3 * m + i, 3 * m + i + 1, 2 * m + i + 1),
                  (i, 2 * m + i, 2 * m + i + 1, i + 1), (m + i, m + i + 1, 3 * m + i + 1, 3 * m + i)]
    thing(verts, faces, "white", True)


def terrace():
    """The floor round the hall, a few steps above the courtyard."""
    whole = rect(-55, -55, 55, 59.1)
    plate(whole, [], HALL, "terrace")
    skirt(whole, HALL, DEEP, "plinth")
    skirt([(x * 1.0008, y * 1.0008) for x, y in whole], HALL + .02, -.4, "white", False)
    count = 6
    rise, run = HALL / count, .36
    for k in range(1, count):
        d = k * run
        slab(rect(-55, 59.1, 55, 59.1 + d)[::1], HALL - k * rise, -.2, "white", False)
    thing([(-55, 59.1, HALL), (55, 59.1, HALL), (55, 59.1 + count * run, 0), (-55, 59.1 + count * run, 0)], [(0, 1, 2, 3)], "steps", True, show=False)
    for s in (-1, 1):
        for y0 in ((51, 59.1),):
            for k in range(1, count):
                a, b = sorted((s * 55, s * (55 + k * run)))
                block(a, y0[0], b, y0[1] + k * run, -.2, HALL - k * rise, "white", False)
            thing([(s * 55, y0[0], HALL), (s * 55, y0[1], HALL), (s * (55 + count * run), y0[1], 0), (s * (55 + count * run), y0[0], 0)], [(0, 1, 2, 3)], "steps", True, show=False)
    parapet([(54.8, 50), (54.8, -54.8), (5, -54.8)], HALL)
    parapet([(-5, -54.8), (-54.8, -54.8), (-54.8, 35)], HALL)
    parapet([(-54.8, 41), (-54.8, 47)], HALL)
    # A narrow pool behind, along the wall towards the qibla.
    block(-26, -41.5, 26, -37.2, HALL, HALL + .4, "white")
    block(-25.6, -41.1, 25.6, -37.6, HALL + .3, HALL + .45, "water", False)
    flight((0, -55, HALL), (0, -1), 9.6, 36, .15, .36, "steps", 1.5)
    # The long pool towards the hills, on a lower terrace.
    z = -2.2
    plate(rect(-86, -38, -55, 44), [rect(-80, -31, -63, 31.5)], z, "marble")
    skirt(rect(-86, -38, -55, 44), z, DEEP, "plinth")
    skirt(rect(-80, -31, -63, 31.5), z + .3, z - .3, "white")
    plate(rect(-80, -31, -63, 31.5), [], z - .1, "water")
    wall(rect(-80.3, -31.3, -62.7, 31.8), z, z + .35, .5, "white", closed=True)
    parapet([(-55.2, -37.8), (-85.8, -37.8), (-85.8, 43.8), (-55.2, 43.8)], z)
    flight((-55, 38, HALL), (-1, 0), 5.6, 20, .155, .34, "steps", 2.4)


def entrance():
    """Broad steps up from the gardens on the city side, with a round fountain at their foot."""
    count = 55
    rise, run = -PLAZA / count, .38
    flight((50.6, 124.5, 0), (1, 0), 39, count, rise, run, "steps", 1.2)
    whole = rect(50, 95, 112, 155)
    plate(whole, [], PLAZA, "marble")
    skirt(whole, PLAZA, DEEP, "plinth")
    edge = 111.75
    parapet([(75.8, 95.3), (edge, 95.3), (edge, 105)], PLAZA)
    parapet([(edge, 144), (edge, 154.7), (75.8, 154.7)], PLAZA)
    flight((112, 124.5, PLAZA), (1, 0), 39, 18, .15, .38, "steps", 1.5)
    at = (96, 124.5)
    drum(at, 9.2, PLAZA + .6, PLAZA, "white", 32)
    drum(at, 8.7, PLAZA + .65, PLAZA + .4, "water", 32, False)
    drum(at, 1.6, PLAZA + 1.2, PLAZA, "white", 16)
    # The porch over the drive at the far end.
    block(-6, 208.4, 6, 229, -4.6, -3.8, "white")
    for x in (-5, 5):
        for y in (215, 228):
            box(x, y, DEEP, .8, .8, -4.6 - DEEP, "white", walk=True)


def lights():
    """Tall posts with clusters of globes."""
    spots = [(s * 40, y) for s in (-1, 1) for y in (72, 98, 150, 172)] + [(-62, 100), (-62, 140), (47, 66)]
    for x, y in spots:
        pipe([(x, y, 0), (x, y, 7.6)], .09, "iron", 6)
        for h, r, count in ((5.6, .65, 6), (6.5, .65, 6), (7.4, .45, 4)):
            for j in range(count):
                a = j / count * math.tau
                p = (x + r * math.cos(a), y + r * math.sin(a), h)
                ball(p, .22, "lamp")
        box(x, y, 0, .4, .4, .5, "white", walk=True)


# --- output ------------------------------------------------------------------------------------------------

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
    drawn.clear()
    solid.clear()
    # Run inside an open Blender, this keeps the add-ons and settings of whoever is using it.
    if bpy.app.background:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    else:
        bpy.ops.wm.read_homefile(use_empty=True, load_ui=False)
    made = pictures()
    for name, (colour, picture, _) in SURFACES.items():
        material = bpy.data.materials.new(name)
        material.use_nodes = True
        shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        shader.inputs["Roughness"].default_value = .1 if name == "water" else .7
        c = hexed(colour)
        shader.inputs["Base Color"].default_value = (*np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4), 1)
        if picture:
            node = material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = made[picture]
            material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
    roof()
    sides()
    portico()
    interior()
    for x in (-46.5, 46.5):
        for y in (-46.5, 46.5):
            minaret(x, y)
    terrace()
    courtyard()
    sunken()
    arcades()
    pavilion()
    entrance()
    lights()
    _, walk = join("faisal-mosque", drawn), join("solid", solid)
    for ob in set(drawn) | set(solid):
        bpy.data.objects.remove(ob)
    if bpy.app.background:  # the game's copy, which "npm run mosque" then shrinks
        (ROOT / "public/models").mkdir(parents=True, exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=str(ROOT / "public/models/faisal-mosque.glb"), export_format="GLB", export_yup=True,
                                  export_animations=False, export_image_format="JPEG", export_image_quality=82)
    walk.hide_render = True
    walk.hide_set(True)
    paths = bpy.context.preferences.filepaths
    backups, paths.save_version = paths.save_version, 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/faisal-mosque.blend"), compress=True)
    paths.save_version = backups


main()
