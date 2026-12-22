"""Model Metrobus stations in Blender, each with its own roof over shared parts.

    npm run metro

Writes art/blender/metro-NAME.blend, to look at or adjust, and public/models/metro-NAME.glb for the game.
Platforms follow OpenStreetMap. The rest is by eye, with heights judged from the bus in this photo of PIMS:
https://commons.wikimedia.org/wiki/File:Islamabad_Metro_Bus.JPG (the near half is out of the picture, so
it is taken to mirror the far half) and from the inside of another station:
https://commons.wikimedia.org/wiki/File:Islamabad_Metro_Station_interior.jpg

x is right and y is forward for someone looking out of the front, in metres from the middle of the mapped
platform. The street is z = 0. The object "solid" is what people walk on and bump into, never drawn.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
FLOOR, HALF = .45, 3.5  # the platform: height, and half its width
WALL, EAVE = 3.4, 4.6  # from the middle to the glass, and to the edge of the roof
HEAD = 2.95  # top of the doors, above the street
SURFACES = {  # colour, picture, metres to one repeat
    "roof": ("#ffffff", "roof", 6), "granite": ("#ffffff", "granite", 4.8), "louvre": ("#ffffff", "louvre", 1.2),
    "clear": ("#ffffff", "clear", 1.55), "red": ("#7a2f2e", None, 0), "white": ("#e8e6df", None, 0),
    "steel": ("#9aa0a2", None, 0), "concrete": ("#a7a298", None, 0), "yellow": ("#d8a92a", None, 0),
    "dark": ("#1b2023", None, 0), "panel": ("#c3c6c4", None, 0), "post": ("#b3261f", None, 0),
    "lamp": ("#fff4d6", None, 0), "soil": ("#5a4a38", None, 0), "leaf": ("#3f6330", None, 0),
}
drawn, solid = [], []


def pims(t):
    """Two humps with a dip between. `t` is metres from the middle of the roof."""
    t = abs(t)
    if t < 31:
        return 5.2 + 5.3 * (1 - math.cos(math.pi * t / 31)) / 2
    return 3.3 + 7.2 * max(1 - ((t - 31) / 30) ** 2, 0) ** .62


STATIONS = {  # x of each end of the platform, fall of the street, height of the roof, middles of the white frames, name
    "pims": {"ends": (-64, 61), "fall": -.0143, "roof": pims, "frames": [(k - 2.5) * 4.7 for k in range(6)], "name": "PIMS STATION"},
}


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


def pictures():
    rng = np.random.default_rng(5)
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    grain = lambda s: 1 + (rng.random((n, n, 1)) - .5) * s
    tone = lambda up, across: rng.random((up, across))[(y * up).astype(int), (x * across).astype(int)][..., None]
    seam = lambda up, across, w: ((np.minimum(y * up % 1, 1 - y * up % 1) < w * up) | (np.minimum(x * across % 1, 1 - x * across % 1) < w * across))[..., None]
    roof = hexed("#8c4b46") * (.88 + .2 * tone(5, 5)) * grain(.08) * np.where(seam(5, 5, .004), .66, 1)
    granite = hexed("#8d7d78") * (.92 + .13 * tone(8, 8)) * grain(.22) * np.where(seam(8, 8, .0025), .74, 1)
    blade = y * 8 % 1
    louvre = np.tile(hexed("#8b9091"), (n, n, 1)) * (.45 + .6 * blade[..., None]) * np.where(np.minimum(x, 1 - x) < .02, .6, 1)[..., None]
    clear = np.tile(hexed("#9fbdb8"), (n, n, 1)) * np.where(seam(1, 1, .008), .35, 1)
    return {k: image(k, v) for k, v in {"roof": roof, "granite": granite, "louvre": louvre, "clear": clear}.items()}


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


def ribbon(low, high, stuff, smooth=True, rise=0.0):
    """A band between two lines of points, its picture laid by the metre along and up."""
    n, repeat, run = len(low), SURFACES[stuff][2] or 1, [0]
    for a, b in zip(low, low[1:]):
        run.append(run[-1] + (b - a).length)
    uv = [(r / repeat, rise / repeat) for r in run] + [(r / repeat, (rise + (h - l).length) / repeat) for r, l, h in zip(run, low, high)]
    return thing([*low, *high], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], stuff, uv=uv, smooth=smooth)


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


def lettering(text, size, place, stuff):
    """`place(along, up)` says where each point goes, from the middle of the foot of the line."""
    curve = bpy.data.curves.new("text", "FONT")
    curve.body, curve.size, curve.align_x, curve.resolution_u = text, size, "CENTER", 2
    ob = bpy.data.objects.new("text", curve)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    faces = [tuple(p.vertices) for p in mesh.polygons]
    verts = [place(v.co.x, v.co.y) for v in mesh.vertices]
    bpy.data.objects.remove(ob)
    thing(verts, faces, stuff, uv=[(0, 0)] * len(verts))


def prism(n):
    """Faces between two matching outlines of n points, going up one side and back down the other."""
    m = n // 2
    quads = [(i, i + 1, n - 2 - i, n - 1 - i) for i in range(m - 1)]
    return [*[q[::-1] for q in quads], *[tuple(n + i for i in q) for q in quads], *[(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]]


# --- a station ------------------------------------------------------------------------------

def beam(a, b, w, stuff="white"):
    """A square bar between two points."""
    a, b = Vector(a), Vector(b)
    way = (b - a).normalized()
    side = way.cross(Vector((0, 0, 1)) if abs(way.z) < .9 else Vector((1, 0, 0))).normalized() * w / 2
    up = side.cross(way).normalized() * w / 2
    p = [e + side * i + up * j for e in (a, b) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    thing(p, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)], stuff)


def station(ends, roof, frames, name, **_):
    left, right = ends
    middle, reach = (left + right) / 2, (right - left) / 2 - 1.5
    height = lambda x: roof(min(max(x - middle, -reach), reach))
    # Closer together where the roof turns down at the ends.
    xs = [middle + reach * math.sin(k / 64 * math.pi / 2) for k in range(-64, 65)]
    line = lambda y, dz, low=-9: [Vector((x, y, max(height(x) + dz, low))) for x in xs]

    # Platform, with ramps at the ends and a yellow line to stand behind.
    slab([(left, -HALF), (right, -HALF), (right, HALF), (left, HALF)], FLOOR, -1.2, "granite", True, "concrete")
    for s, x in ((-1, left), (1, right)):
        a, b = x + s * 5.5, 1.6
        thing([(x, -b, FLOOR), (x, b, FLOOR), (a, b, -.08), (a, -b, -.08)], [(0, 1, 2, 3)], "granite", True)
        for y in (-b, b):
            thing([(x, y, FLOOR), (a, y, -.08), (x, y, -.6)], [(0, 1, 2)], "concrete")
            pipe([(x + s * .1, y, FLOOR), (x + s * .1, y, FLOOR + .95), (a, y, .9), (a, y, -.1)], .03, "steel", 5)
    for s in (-1, 1):
        box(middle, s * (WALL - .62), FLOOR, reach * 2 - 3, .12, .008, "yellow")
        box(middle, s * (HALF - .06), FLOOR - .16, right - left, .16, .165, "yellow")

    # The foot of the louvres, which run out where the roof comes down.
    hung = lambda y, dz: [Vector((x, y, height(x) - .4 - 1.1 * min(max((height(x) - roof(reach)) / 1.5, 0), 1) + dz)) for x in xs]

    # The roof: red sheets, a deep edge, and grey louvres hung below it.
    ribbon(line(-EAVE, 0), line(EAVE, 0), "roof")
    ribbon(line(-EAVE, -.42), line(EAVE, -.42), "panel")
    for s in (-1, 1):
        ribbon(line(s * EAVE, -.42), line(s * EAVE, 0), "red")
        ribbon(hung(s * (WALL + .12), 0), line(s * (WALL + .12), -.4), "louvre")
        ribbon(hung(s * (WALL + .15), -.12), hung(s * (WALL + .15), .02), "white")
        ribbon(line(s * WALL, -99, FLOOR), hung(s * WALL, 0), "clear")
    for x in (xs[0], xs[-1]):
        z = height(x)
        thing([(x, -EAVE, z - .42), (x, EAVE, z - .42), (x, EAVE, z), (x, -EAVE, z)], [(0, 1, 2, 3)], "red")
    count = 2 * (len(xs) // 2 + 1)
    few = xs[::2]
    thing([Vector((x, s * EAVE, z)) for s in (-1, 1) for x, z in [*[(x, height(x)) for x in few], *[(x, height(x) - .42) for x in reversed(few)]]],
          prism(count), "roof", True, show=False)

    # White steel, and a pair of sliding doors in every other bay.
    bays = round(2 * (reach - .4) / 4.7)
    posts = [middle - reach + .4 + 2 * (reach - .4) * k / bays for k in range(bays + 1)]
    for k, x in enumerate(posts):
        top = height(x) - .42
        for s in (-1, 1):
            box(x, s * (WALL - .16), FLOOR, .22, .22, top - FLOOR, "white", walk=True)
        if top > HEAD + .5:
            beam((x, -WALL, top - .12), (x, WALL, top - .12), .2)
            low = max(top - 1.5, HEAD + .1)
            beam((x, -WALL, low), (x, WALL, low), .18)
            for s in (-1, 1):
                beam((x, s * (WALL - .2), low), (x, 0, top - .15), .1)
    for k, (a, b) in enumerate(zip(posts, posts[1:])):
        m, wide = (a + b) / 2, b - a
        tops = [height(x) - .5 for x in (a, b)]
        for s in (-1, 1):
            y = s * (WALL - .05)
            solid.append(box(m, y, FLOOR, wide, .2, max(tops) - FLOOR, "panel", show=False))
            for z in (HEAD, 5.1, 7.3):
                if z < min(tops) - .9:
                    beam((a, y, z), (b, y, z), .13)
            if k % 2 == 0 and min(tops) > 4.8:  # bracing over the doors
                beam((a, s * (WALL - .16), HEAD), (b, s * (WALL - .16), min(tops[1] - .3, HEAD + 3)), .11)
                beam((b, s * (WALL - .16), HEAD), (a, s * (WALL - .16), min(tops[0] - .3, HEAD + 3)), .11)
            if min(tops) < HEAD:
                continue
            if k % 2:
                for x in (m - 1.25, m, m + 1.25):
                    box(x, s * (WALL + .04), FLOOR, .07, .12, HEAD - FLOOR, "steel")
                box(m, s * (WALL + .04), HEAD - .22, 2.6, .2, .24, "steel")
                for x in (m - .12, m + .12):
                    box(x, s * (WALL - .06), FLOOR + .8, .04, .05, .7, "white")
            else:  # a rail to lean on
                for z in (.55, 1.0):
                    pipe([(a + .5, s * (WALL - .45), FLOOR + z), (b - .5, s * (WALL - .45), FLOOR + z)], .025, "steel", 5)
                for x in (a + .5, b - .5):
                    box(x, s * (WALL - .45), FLOOR, .05, .05, 1.0, "steel")
        z = max(max(tops) - 1.5, HEAD + .2)
        if k % 3 == 1 and min(tops) > HEAD + .6:
            box(m, 0, z - .1, .16, 2.4, .08, "lamp")

    # Ends of glass, with a way in under the name.
    for s, x in ((-1, middle - reach + .15), (1, middle + reach - .15)):
        top = height(x) - .42
        for side in (-1, 1):
            y = side * (1.3 + WALL) / 2
            thing([(x, side * 1.3, FLOOR), (x, side * WALL, FLOOR), (x, side * WALL, top), (x, side * 1.3, top)], [(0, 1, 2, 3)], "clear",
                  uv=[(0, 0), (1.35, 0), (1.35, 1.6), (0, 1.6)])
            solid.append(box(x, y, FLOOR, .2, WALL - 1.3, top - FLOOR, "panel", show=False))
            box(x, side * 1.3, FLOOR, .16, .16, top - FLOOR, "white")
        box(x + s * .55, 0, top - .25, .14, 5.4, .72, "dark")
        lettering(name, .5, lambda a, b: Vector((x + s * .64, s * a, top - .07 + b)), "yellow")

    # Inside: a covered stair to the underpass, seats, plants and signs hung from the steel.
    stair = middle + reach * .77
    box(stair, 0, FLOOR, 7, 1.9, 2.35, "panel", walk=True)
    box(stair, 0, FLOOR + 2.35, 7.3, 2.1, .1, "red")
    box(stair - 3.52, 0, FLOOR + .05, .06, 1.5, 2.0, "dark")
    lettering("UNDERPASS", .22, lambda a, b: Vector((stair - 3.56, -a, FLOOR + 2.1 + b)), "yellow")
    for k, x in enumerate(posts[3:-6:3]):
        for y in (-.32, .32):
            box(x, y, FLOOR + .42, 2.6, .5, .05, "steel", walk=True)
            box(x, y * .25, FLOOR + .5, 2.6, .05, .5, "steel")
        for a in (-1.1, 1.1):
            box(x + a, 0, FLOOR, .08, .8, .42, "steel")
        for a in (-1.9, 1.9):
            drum(x + a, 0, .24, FLOOR, FLOOR + .5, "white")
            drum(x + a, 0, .2, FLOOR + .5, FLOOR + .51, "soil")
            for j in range(9):
                t = j * 2.4
                tip = Vector((x + a + .34 * math.cos(t), .34 * math.sin(t), FLOOR + 1.0 + .06 * j))
                foot = Vector((x + a, 0, FLOOR + .5))
                bend = Vector((-math.sin(t), math.cos(t), 0)) * .09
                thing([foot, foot.lerp(tip, .6) + bend, tip, foot.lerp(tip, .6) - bend], [(0, 1, 2, 3)], "leaf")
        sign = x + 2.35
        if height(sign) > 4.4:
            top = height(sign) - .6
            box(sign, 0, 2.95, .1, 3.4, .5, "dark")
            for y in (-1.3, 1.3):
                beam((sign, y, 3.4), (sign, y, top), .04, "steel")
            for s in (-1, 1):
                lettering("SADDAR  |  SECRETARIAT", .21, lambda a, b: Vector((sign + s * .06, s * a, 3.12 + b)), "yellow")

    # The row of white frames that stands over the dip, tied corner to corner.
    top, y = 9.8, EAVE - .5
    for x in frames:
        x += middle
        for s in (-1, 1):
            z = height(x) - .1
            box(x, s * y, z, .36, .36, top - z, "white")
        beam((x, -y - .18, top - .16), (x, y + .18, top - .16), .32)
    for k, (a, b) in enumerate(zip(frames, frames[1:])):
        s = 1 if k % 2 else -1
        beam((middle + a, s * y, top - .16), (middle + b, -s * y, top - .16), .24)

    # Red posts between the bus lanes and the avenue.
    for s in (-1, 1):
        for k in range(round((right - left + 24) / 2.2) + 1):
            x = left - 12 + k * 2.2
            box(x, s * 8.15, -.3, .13, .13, 1.15, "post")
            box(x, s * 8.15, .72, .135, .135, .09, "yellow")


def drum(x, y, r, z0, z1, stuff, count=12):
    slab([(x + r * math.cos(k / count * math.tau), y + r * math.sin(k / count * math.tau)) for k in range(count)], z1, z0, stuff)


# --- output ----------------------------------------------------------------------------------------------

def join(name, things, fall):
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
    for v in bm.verts:  # the street slopes, and the platform with it; posts stay upright
        v.co.z += fall * v.co.x
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for stuff in slots:
        mesh.materials.append(bpy.data.materials[stuff])
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    print(f"{name:10} {sum(len(p.vertices) - 2 for p in mesh.polygons):6} triangles, {len(slots)} materials")
    return ob


def build(key):
    drawn.clear()
    solid.clear()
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
        if name == "clear":
            shader.inputs["Alpha"].default_value = .3
        if picture:
            node = material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = made[picture]
            material.node_tree.links.new(node.outputs["Color"], shader.inputs["Base Color"])
    plan = STATIONS[key]
    station(**plan)
    _, walk = join(f"metro-{key}", drawn, plan["fall"]), join("solid", solid, plan["fall"])
    for ob in set(drawn) | set(solid):
        bpy.data.objects.remove(ob)
    bpy.ops.export_scene.gltf(filepath=str(ROOT / f"public/models/metro-{key}.glb"), export_format="GLB", export_yup=True,
                              export_animations=False, export_image_format="JPEG", export_image_quality=82)
    walk.hide_render = True
    walk.hide_set(True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / f"art/blender/metro-{key}.blend"), compress=True)


for key in STATIONS:
    build(key)
