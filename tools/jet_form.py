"""The body of the F-16 in build_jet.py, as one surface worked out from a few curves.

The body is wherever `depth` is below 0. On the real one the wings grow out of the body without an edge
anywhere, so the fuselage, the shelf that carries the wings, the spine and the intake are each a shape of
their own here, and are then run together. The curves were measured from the public domain three-view
drawing on Wikimedia Commons.

Lengths are in metres: x to the right, back from the tip of the nose, and z up from the middle of the wings.
"""
import bmesh
import bpy
import numpy as np

from car_form import both, curve, either, step

END = 13.425  # where the engine sticks out

# back, half the width, top, bottom, height where it is widest, and how square above and below. 2 is an ellipse
HULL = [
    (-.02, .01, -.18, -.20, -.19, 2, 2), (.04, .05, -.13, -.245, -.188, 2, 2), (.21, .14, -.045, -.28, -.18, 2, 2), (.45, .225, .05, -.31, -.16, 2, 2), (.8, .325, .155, -.345, -.13, 2, 2),
    (1.27, .425, .275, -.38, -.09, 2, 2), (1.92, .53, .405, -.405, -.03, 2, 2.05), (2.56, .59, .52, -.4, 0, 2.2, 2.2), (3.1, .605, .54, -.39, 0, 2.7, 2.3), (4.0, .615, .55, -.37, 0, 3.0, 2.3),
    (4.7, .63, .63, -.37, 0, 2.7, 2.3), (5.4, .65, .75, -.4, 0, 2.2, 2.4), (6.11, .68, .885, -.5, 0, 1.9, 2.4), (6.7, .71, .8, -.56, 0, 1.9, 2.4), (7.4, .74, .725, -.6, 0, 2, 2.4),
    (8.5, .78, .695, -.66, 0, 2.1, 2.3), (10.0, .79, .68, -.7, 0, 2.1, 2.2), (11.5, .77, .655, -.71, 0, 2, 2.1), (12.6, .7, .635, -.68, 0, 2, 2), (13.42, .63, .62, -.64, 0, 2, 2), (13.6, .62, .61, -.63, 0, 2, 2),
]
INTAKE = [
    (4.1, .74, -.43, -.965, -.67, 3.4, 2.2), (4.6, .755, -.43, -.975, -.67, 3.4, 2.2), (5.6, .775, -.41, -.965, -.65, 3.2, 2.3), (6.6, .79, -.36, -.94, -.6, 2.8, 2.4), (8.0, .8, -.3, -.92, -.55, 2.5, 2.5),
    (10.0, .77, -.25, -.89, -.5, 2.4, 2.5), (11.5, .7, -.2, -.82, -.42, 2.3, 2.3), (12.8, .6, -.15, -.72, -.35, 2.2, 2.1), (13.6, .55, -.1, -.63, -.3, 2, 2),
]
# The shelf: how far out it goes, half its thickness at the edge, how fast it gains more, and its height.
EDGE = [(2.6, .4), (2.8, .52), (2.95, .615), (3.1, .675), (3.3, .715), (3.62, .755), (4.45, .86), (5.15, .99), (5.84, 1.17), (6.45, 1.34), (6.85, 1.42), (7.07, 1.44), (10.11, 1.44), (10.14, 1.12), (12.1, 1.115), (13.7, 1.09)]
THICK = [(2.8, .56), (2.94, .64), (3.15, .7), (3.62, .755), (4.45, .86), (5.15, .99), (5.84, 1.17), (6.45, 1.34), (6.85, 1.42), (7.07, 1.44), (8.4, 1.44), (10.8, 1.12), (13.7, 1.09)]  # where it starts to gain
RIM = [(2.6, .04), (3.1, .034), (3.7, .018), (5.0, .015), (6.6, .03), (7.6, .085), (9.6, .08), (10.4, .06), (12.4, .055), (13.6, .05)]
RISE = [(2.8, .1), (4.5, .17), (7.0, .28), (10.0, .3), (12.0, .28), (13.6, .22)]
SHELF_Z = [(2.9, -.09), (4.5, -.05), (6.5, 0)]
ABOVE = [(2.6, .15), (3.1, .16), (4.0, .2), (6.0, .42), (9.0, .42), (11.5, .3), (13.6, .16)]  # how widely it runs into the body above
BELOW = [(2.6, .13), (3.1, .13), (6.0, .14), (9.0, .2), (13.6, .12)]
MELD = [(4.0, .025), (5.9, .03), (6.8, .14), (13.6, .22)]  # and the intake into the belly

GRID = [(3.1, .675), *EDGE[4:]]  # how far out the grid is stretched

LIP, SLANT = 4.2, .42  # where the intake starts, and how much further back its bottom is


class Loft:
    """A shape with a section like a rounded box, given as rows of numbers along it."""

    def __init__(self, rows):
        self.half, self.top, self.bottom, self.middle, self.up, self.down = (curve([(r[0], r[i]) for r in rows]) for i in range(1, 7))

    def depth(self, x, back, z, inset=0.0):
        mid = self.middle(back)
        w, h = x, z - mid
        tall = np.where(h >= 0, self.top(back) - mid, mid - self.bottom(back)) - inset
        tall = np.maximum(tall, 1e-3)
        n = np.where(h >= 0, self.up(back), self.down(back))
        far = np.hypot(w, h) + 1e-9
        ring = ((np.abs(w) / np.maximum(self.half(back) - inset, 1e-3)) ** n + (np.abs(h) / tall) ** n) ** (1 / n)
        return far - far / np.maximum(ring, 1e-6)

    def ring(self, back, inset=0.0, sides=48, slant=None):
        """Points round one place, as (x, back, z). `slant` says how much further back it is at each height."""
        a = np.arange(sides) / sides * 2 * np.pi
        way = np.stack([np.cos(a), np.sin(a)], 1)
        mid = float(self.middle(back))
        low, high = np.zeros(sides), np.full(sides, 2.0)
        for _ in range(30):
            r = (low + high) / 2
            b = back + (slant(mid + way[:, 1] * r) if slant else np.zeros(sides))
            inside = self.depth(way[:, 0] * r, b, mid + way[:, 1] * r, inset) < 0
            low, high = np.where(inside, r, low), np.where(inside, high, r)
        return np.stack([way[:, 0] * low, b, mid + way[:, 1] * low], 1)


hull, intake = Loft(HULL), Loft(INTAKE)
edge, reach, start, rim, rise, shelf_z, above, below, meld = (curve(c) for c in (EDGE, GRID, THICK, RIM, RISE, SHELF_Z, ABOVE, BELOW, MELD))


def mouth(z):
    """Where the intake starts, at a height."""
    return LIP + SLANT * step(-.38, -1.02, z)


def depth(x, back, z):
    """Below 0 inside, and roughly how far away the surface is. The end is not cut off yet."""
    x, back, z = np.broadcast_arrays(x, back, z)
    wide = np.abs(x)
    body = np.maximum(hull.depth(wide, back, z), .01 - back)
    # The shelf, thicker further in.
    into, h = edge(back) - wide, z - shelf_z(back)
    thick = rim(back) + rise(back) * np.clip(start(back) - wide, 0, 1) ** 1.25
    thick = thick * np.sqrt(np.clip(into / .035, 0, 1) * (2 - np.clip(into / .035, 0, 1)))  # with a round edge
    shelf = np.maximum.reduce([(np.abs(h) - thick) * .93, -into * .9, 2.7 - back])
    body = either(body, shelf, np.where(h > 0, above(back), below(back)))
    # The intake, with its mouth cut at a slant, and what holds it clear of the belly.
    air = both(intake.depth(wide, back, z), (mouth(z) + .06 - back) * .8, .016)  # build_jet.py puts a round lip on it
    body = either(body, air, meld(back))
    post = np.maximum.reduce([wide - .1 - .3 * np.clip((back - 4.75) / 1.3, 0, 1), 4.75 - back, back - 7, np.abs(z + .42) - .12])
    return either(body, post, .02)


def slope(points, e=.0012):
    p = np.asarray(points, float)
    return np.stack([depth(*(p + d).T) - depth(*(p - d).T) for d in np.eye(3) * e], -1) / (2 * e)


def settle(p, times=5, most=.02):
    """Moves points that are near the surface on to it."""
    for _ in range(times):
        g = slope(p)
        move = g * (depth(*p.T) / np.maximum((g * g).sum(1), .05))[:, None]
        far = np.linalg.norm(move, axis=1, keepdims=True)
        p = p - move * np.minimum(1, most / np.maximum(far, 1e-9))
    return p


def mesh(faces, across=72, db=.03, dz=.02):
    """The right half on a grid of small boxes, thinned to about half of `faces`, then mirrored.

    The grid is bent, so that the edge of the shelf runs along the middle of a row of boxes, and so do the
    middle of the jet and its end.
    """
    xs, bs, zs = np.arange(-.5, across * 1.2) / across, np.arange(-3, round((END + .5 * db) / db) + 1) * db, np.arange(-54, 50) * dz
    field = np.stack([np.maximum(depth(xs[:, None] * reach(b), np.full((1, 1), b), zs[None] + shelf_z(b)), b - END) for b in bs], 1).astype(np.float32)
    inside = field < 0
    # A point in each box that the surface goes through, at the mean of where it crosses the box's sides.
    n = tuple(s - 1 for s in field.shape)
    total, count = np.zeros((*n, 3), np.float32), np.zeros(n, np.float32)
    grid = np.meshgrid(xs, bs, zs, indexing="ij")
    for axis in range(3):
        a = tuple(slice(None, -1) if k == axis else slice(None) for k in range(3))
        b = tuple(slice(1, None) if k == axis else slice(None) for k in range(3))
        cross = inside[a] != inside[b]
        with np.errstate(divide="ignore", invalid="ignore"):
            t = np.where(cross, field[a] / (field[a] - field[b]), 0)
        spot = np.stack([g[a] + (g[b] - g[a]) * t for g in grid], -1) * cross[..., None]
        for i in (0, 1):
            for j in (0, 1):
                others = [k for k in range(3) if k != axis]
                pick = [slice(None)] * 3
                pick[others[0]], pick[others[1]] = slice(i, i + n[others[0]]), slice(j, j + n[others[1]])
                total += spot[tuple(pick)]
                count += cross[tuple(pick)]
    used = count > 0
    number = np.full(n, -1)
    number[used] = np.arange(used.sum())
    p = (total[used] / count[used][:, None]).astype(float)
    middle = np.argwhere(used)[:, 0] == 0
    last = np.argwhere(used)[:, 1] == n[1] - 1
    p[:, 0] *= reach(p[:, 1])
    p[:, 2] += shelf_z(p[:, 1])
    # A face across each side of a box that the surface goes through.
    quads = []
    for axis in range(3):
        a = tuple(slice(None, -1) if k == axis else slice(None) for k in range(3))
        b = tuple(slice(1, None) if k == axis else slice(None) for k in range(3))
        i = np.argwhere(inside[a] != inside[b])
        u, v = (k for k in range(3) if k != axis)
        i = i[(i[:, u] > 0) & (i[:, v] > 0) & (i[:, u] < n[u]) & (i[:, v] < n[v])]
        corners = []
        for du, dv in ((1, 1), (0, 1), (0, 0), (1, 0)):
            c = i.copy()
            c[:, u] -= du
            c[:, v] -= dv
            corners.append(number[tuple(c.T)])
        quads.append(np.stack(corners, 1))
    quads = np.concatenate(quads)
    quads = quads[(quads >= 0).all(1) & ~middle[quads].all(1)]
    p[last, 1] = END
    skin = ~last | (depth(*p.T) > -.03)
    p[skin] = settle(p[skin])
    p[middle, 0] = 0
    p[last, 1] = END
    made = bpy.data.meshes.new("form")
    made.from_pydata(p, [], quads.tolist())
    ob = bpy.data.objects.new("form", made)
    bpy.context.scene.collection.objects.link(ob)
    thin = ob.modifiers.new("thin", "DECIMATE")
    thin.ratio = min(1, faces / 2 / (2 * len(quads)))
    half = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bm = bmesh.new()
    bm.from_mesh(half)
    for v in {v for e in bm.edges if e.is_boundary for v in e.verts}:
        v.co.x = 0
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.mirror(bm, geom=[*bm.verts, *bm.edges, *bm.faces], axis="X", merge_dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    loose = [tuple(round(c, 2) for c in e.verts[0].co) for e in bm.edges if not e.is_manifold]
    bm.to_mesh(half)
    bm.free()
    bpy.data.objects.remove(ob)
    if loose:
        raise RuntimeError(f"Loose edges in the body, at {loose[:5]}")
    return half


def normal(points):
    g = slope(points)
    return g / np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]
