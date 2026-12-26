"""Shapes for people, as arrays: cutting them along a line, wrapping them on a body, and turning them into Blender objects."""
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

smooth = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))


class Mesh:
    """Triangles. Each point has a place on a texture, a normal, a colour, and a share of each bone."""

    def __init__(self, p, t, bones, uv=None, w=None, c=None, n=None):
        self.p, self.t = np.asarray(p, float), np.asarray(t, int).reshape(-1, 3)
        k = len(self.p)
        self.uv = np.zeros((k, 2)) if uv is None else np.asarray(uv, float)
        self.w = np.zeros((k, bones)) if w is None else w
        self.c = np.ones((k, 3)) if c is None else c
        self.n = self.normals() if n is None else n
        self.notes = {}  # for the game
        self.far = {}  # other shapes, to move towards: where every point is in each

    def normals(self):
        """Smooth, and across the seams of a texture too."""
        if not len(self.p):
            return np.zeros((0, 3))
        key = np.unique(np.round(self.p, 5), axis=0, return_inverse=True)[1].ravel()
        a, b, c = (self.p[self.t[:, i]] for i in range(3))
        face = np.cross(b - a, c - a)
        out = np.zeros((key.max() + 1, 3))
        for i in range(3):
            np.add.at(out, key[self.t[:, i]], face)
        out = out[key]
        return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)

    def fresh(self):
        self.n = self.normals()
        return self

    def rows(self):
        return np.concatenate([self.p, self.uv, self.w, self.c, self.n], 1)

    def like(self, rows, t):
        b = self.w.shape[1]
        used, back = np.unique(t, return_inverse=True)
        r = rows[used]
        return Mesh(r[:, :3], back.reshape(-1, 3), b, r[:, 3:5], r[:, 5:5 + b], r[:, 5 + b:8 + b],
                    r[:, 8 + b:] / np.maximum(np.linalg.norm(r[:, 8 + b:], axis=1, keepdims=True), 1e-12))

    def clip(self, field):
        """Keep the part where the field, a number at each point, is above 0, with a clean edge."""
        f = np.where(np.abs(field) < 1e-9, 1e-9, field)
        rows, extra, made, tris = self.rows(), [], {}, []

        def cross(a, b):
            key = (min(a, b), max(a, b))
            if key not in made:
                a, b = key
                s = f[a] / (f[a] - f[b])
                made[key] = len(rows) + len(extra)
                extra.append(rows[a] * (1 - s) + rows[b] * s)
            return made[key]
        inside = f[self.t] > 0
        count = inside.sum(1)
        tris.extend(self.t[count == 3].tolist())
        for tri, on, k in zip(self.t[(count > 0) & (count < 3)], inside[(count > 0) & (count < 3)], count[(count > 0) & (count < 3)]):
            i = int(np.argmax(on) if k == 1 else np.argmin(on))
            a, b, c = tri[i], tri[(i + 1) % 3], tri[(i + 2) % 3]
            if k == 1:
                tris.append([a, cross(a, b), cross(a, c)])
            else:
                x, y = cross(a, b), cross(a, c)
                tris += [[x, b, c], [x, c, y]]
        return self.like(np.concatenate([rows, np.array(extra)]) if extra else rows, np.array(tris, int).reshape(-1, 3))

    def __add__(self, other):
        return Mesh(*(np.concatenate(it) for it in ((self.p, other.p), (self.t, other.t + len(self.p)))), self.w.shape[1],
                    *(np.concatenate(it) for it in ((self.uv, other.uv), (self.w, other.w), (self.c, other.c), (self.n, other.n))))

    def tree(self):
        return BVHTree.FromPolygons([Vector(v) for v in self.p], self.t.tolist())

    def shade(self, much):
        self.c = self.c * np.asarray(much, float).reshape(-1, 1)
        return self

    def edges(self):
        """The open edges, going round with the faces on the left, by place rather than by point."""
        key = np.unique(np.round(self.p, 5), axis=0, return_inverse=True)[1].ravel()
        seen = {}
        for tri in self.t:
            for a, b in ((tri[0], tri[1]), (tri[1], tri[2]), (tri[2], tri[0])):
                seen.setdefault((min(key[a], key[b]), max(key[a], key[b])), []).append((a, b))
        return [v[0] for v in seen.values() if len(v) == 1]

    def rim(self, deep, where=None):
        """Turn the open edges in, so that cloth has a thickness."""
        edges = [e for e in self.edges() if where is None or (where[e[0]] and where[e[1]])]
        if not edges:
            return self
        rows, extra, tris = self.rows(), [], []
        k = self.w.shape[1]
        for a, b in edges:
            base = len(rows) + len(extra)
            side = np.cross(self.p[b] - self.p[a], self.n[a])
            side /= max(np.linalg.norm(side), 1e-12)
            for v, drop in ((a, 0), (b, 0), (a, deep), (b, deep)):
                row = rows[v].copy()
                row[:3] -= self.n[v] * drop
                row[8 + k:] = side
                extra.append(row)
            tris += [[base, base + 2, base + 1], [base + 1, base + 2, base + 3]]
        rows = np.concatenate([rows, np.array(extra)])
        return self.like(rows, np.concatenate([self.t, np.array(tris)]))

    def follow(self, body, bvh=None):
        """Take on the bones of the nearest part of something else."""
        bvh = bvh or body.tree()
        for i, p in enumerate(self.p):
            at, _, face, _ = bvh.find_nearest(Vector(p))
            tri = body.t[face]
            self.w[i] = np.clip(weigh(np.array(at), *body.p[tri]), 0, 1) @ body.w[tri]
        self.w /= np.maximum(self.w.sum(1, keepdims=True), 1e-9)
        return self

    def clear(self, bvh, gap, reach=.12):
        """Push anything inside, or too near, something else out of it."""
        for i, p in enumerate(self.p):
            at, normal, _, far = bvh.find_nearest(Vector(p), reach)
            if at is None:
                continue
            side = (Vector(p) - at).dot(normal)
            if side < gap:
                self.p[i] = np.array(at + normal * gap) if side < 0 or far < gap else p
        return self


def weigh(p, a, b, c):
    u, v, w = b - a, c - a, p - a
    uu, uv, vv, wu, wv = u @ u, u @ v, v @ v, w @ u, w @ v
    d = uu * vv - uv * uv
    if abs(d) < 1e-18:
        return np.array([1., 0, 0])
    s, t = (vv * wu - uv * wv) / d, (uu * wv - uv * wu) / d
    return np.array([1 - s - t, s, t])


def fitted(points, uv, faces, corners, weights, levels):
    """Something made of quads, made finer, and with a point for each place on its texture."""
    me = bpy.data.meshes.new("fit")
    me.from_pydata([tuple(p) for p in points], [], faces)
    me.uv_layers.new(name="uv").data.foreach_set("uv", uv[np.concatenate(corners)].ravel())
    if levels:
        ob = bpy.data.objects.new("fit", me)
        bpy.context.scene.collection.objects.link(ob)
        m = ob.modifiers.new("s", "SUBSURF")
        m.levels = levels
        fine = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(ob)
    else:
        fine = me
    fine.calc_loop_triangles()
    n = len(fine.vertices)
    p, loops, uvs = np.empty(n * 3), np.empty(len(fine.loops), int), np.empty(len(fine.loops) * 2)
    fine.vertices.foreach_get("co", p)
    fine.loops.foreach_get("vertex_index", loops)
    fine.uv_layers[0].data.foreach_get("uv", uvs)
    tri = np.empty(len(fine.loop_triangles) * 3, int)
    fine.loop_triangles.foreach_get("loops", tri)
    p, uvs = p.reshape(-1, 3), uvs.reshape(-1, 2)
    key, first, back = np.unique(np.column_stack([loops, np.round(uvs * 8192)]), axis=0, return_index=True, return_inverse=True)
    out = Mesh(p[loops[first]], back.ravel()[tri].reshape(-1, 3), weights.shape[1], uvs[first])
    if levels:
        coarse = Mesh(points, [(f[0], f[i], f[i + 1]) for f in faces for i in range(1, len(f) - 1)], weights.shape[1], w=weights)
        out.follow(coarse)
    else:
        out.w = weights[loops[first]]
    return out


def grid(points, bones, closed=False, uv=(1, 1)):
    """Rows of points, joined up. `closed` joins the last of each row to the first."""
    points = np.asarray(points, float)
    rows, across = points.shape[:2]
    if closed:
        points = np.concatenate([points, points[:, :1]], 1)
        across += 1
    i, k = np.meshgrid(np.arange(rows - 1), np.arange(across - 1), indexing="ij")
    a = (i * across + k).ravel()
    t = np.concatenate([np.stack([a, a + across, a + 1], 1), np.stack([a + 1, a + across, a + across + 1], 1)])
    v, u = np.meshgrid(np.linspace(0, uv[1], rows), np.linspace(0, uv[0], across), indexing="ij")
    return Mesh(points.reshape(-1, 3), t, bones, np.stack([u.ravel(), v.ravel()], 1))


def spline(keys, count):
    """A smooth path through points."""
    k = np.asarray(keys, float)
    k = np.concatenate([[2 * k[0] - k[1]], k, [2 * k[-1] - k[-2]]])
    out = []
    for x in np.linspace(0, len(k) - 3 - 1e-9, count):
        i = int(x)
        s, (a, b, c, d) = x - i, k[i:i + 4]
        out.append(b + .5 * s * (c - a + s * (2 * a - 5 * b + 4 * c - d + s * (3 * (b - c) + d - a))))
    return np.array(out)


def tube(path, radius, bones, sides=8, closed=False, flat=1.0):
    """A cord. `radius` may be one for each point."""
    path = np.asarray(path, float)
    radius = np.broadcast_to(radius, len(path))
    along = np.roll(path, -1, 0) - np.roll(path, 1, 0) if closed else np.gradient(path, axis=0)
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    side = np.cross(along[0], [0, 0, 1] if abs(along[0][2]) < .9 else [0, 1, 0])
    rows = []
    for p, a, r in zip(path, along, radius):
        side = side - a * (side @ a)
        side /= np.linalg.norm(side)
        up = np.cross(a, side)
        rows.append([p + r * (math.cos(q) * side + flat * math.sin(q) * up) for q in np.arange(sides) / sides * 2 * math.pi])
    if closed:
        rows.append(rows[0])
    m = grid(rows, bones, closed=True)
    # Face outwards, whichever way the path runs.
    middle = np.repeat(np.concatenate([path, path[:1]]) if closed else path, sides + 1, 0)
    if ((m.p - middle) * m.n).sum() < 0:
        m.t = m.t[:, ::-1]
        m.fresh()
    return m


def ball(at, size, bones, sides=10):
    v, a = np.meshgrid(np.linspace(0, math.pi, sides // 2 + 1), np.linspace(0, 2 * math.pi, sides + 1), indexing="ij")
    p = np.stack([np.sin(v) * np.cos(a), np.sin(v) * np.sin(a), np.cos(v)], -1) * size + np.asarray(at)
    m = grid(p, bones)
    if ((m.p - np.asarray(at)) * m.n).sum() < 0:
        m.t = m.t[:, ::-1]
        m.fresh()
    return m


def outward(m, centre=None):
    """Turn the faces to look away from the middle."""
    middle = m.p.mean(0) if centre is None else np.asarray(centre)
    if ((m.p - middle) * m.n).sum() < 0:
        m.t = m.t[:, ::-1]
        m.fresh()
    return m


def to_blender(name, m, bones, rig):
    """An object that moves with the rig. At most four bones hold any point."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in m.p], [], m.t.tolist())
    me.uv_layers.new(name="uv").data.foreach_set("uv", m.uv[m.t.ravel()].ravel())
    colour = me.color_attributes.new("colour", "FLOAT_COLOR", "POINT")
    colour.data.foreach_set("color", np.column_stack([np.clip(m.c, 0, 1), np.ones(len(m.p))]).ravel())
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.normals_split_custom_set_from_vertices([tuple(n) for n in m.n])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    w = m.w.copy()
    order = np.argsort(-w, 1)[:, 4:]
    np.put_along_axis(w, order, 0, 1)
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    for k, bone in enumerate(bones):
        on = np.flatnonzero(w[:, k] > .004)
        if len(on):
            group = ob.vertex_groups.new(name=bone)
            for i in on.tolist():
                group.add([i], float(w[i, k]), "REPLACE")
    if m.far:
        ob.shape_key_add(name="Basis")
        for key, p in m.far.items():
            ob.shape_key_add(name=key).data.foreach_set("co", p.ravel())
    for key, value in m.notes.items():
        ob[key] = value
    ob.parent = rig
    ob.modifiers.new("rig", "ARMATURE").object = rig
    return ob
