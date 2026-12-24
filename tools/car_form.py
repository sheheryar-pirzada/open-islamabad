"""The bodies of the cars in build_cars.py, as surfaces worked out from a few curves.

A body is wherever `depth` is below 0. It is a lower part, with creased sides, and a cabin standing on it,
cut off by a nose and a tail. Lengths are in metres: x to the right, y ahead, z up from the road. Wherever
a number may change along the car it can be a list of (y, number) instead.

What each car gives:
  plan      half the width at its widest
  section   the lower part's side from the bottom up: (height, how far in from `plan`, bulge above it).
            Each is a crease, and `soft` is how blunt
  edge      height of the shoulder, where the side turns over into the bonnet, windows or boot
  deck      height of the bonnet and boot along the middle, and `fall` how suddenly they drop to the edge
  power     the raised middle of the bonnet: half its width, and height
  roof      the windscreen, roof and rear window along the middle, and `crown` how much lower at the sides
  sweep     how far those curve back towards the sides
  base      half the width of the cabin at the shoulder, with `lean` inwards and `belly` outwards above it
  nose tail where the ends are at each height; `bow`: how much they curve back at the corners; `square`:
            how much less the rear bumper does
  dents     hollows in the ends: (1 front or -1 rear, x from, to, z from, to, slant, softness, depth)
  flare     the raised rings round the wheels: radius, width of the step, height
  under     height of the underside
  shoulder, rail, blend, corner   how rounded the edges are
  room      the space inside: rear, front, and the height above which it reaches the glass
"""
import math

import bmesh
import bpy
import numpy as np


def curve(points):
    """A smooth line through (at, value) points that never overshoots them. Works on whole arrays."""
    if not isinstance(points, (list, tuple)):
        return lambda t: np.full_like(np.asarray(t, float), points)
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
    fine = np.linspace(x[0], x[-1], 2000)
    i = np.clip(np.searchsorted(x, fine, "right") - 1, 0, len(h) - 1)
    s = (fine - x[i]) / h[i]
    line = ((1 + 2 * s) * (1 - s) ** 2 * v[i] + s * (1 - s) ** 2 * h[i] * m[i]
            + s * s * (3 - 2 * s) * v[i + 1] + s * s * (s - 1) * h[i] * m[i + 1])
    return lambda t: np.interp(t, fine, line)


def step(a, b, t):
    t = np.clip((t - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def both(a, b, k):
    """Inside both, with the edge between them rounded off by about k."""
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.maximum(a, b) + h * h * k / 4


def either(a, b, k):
    return -both(-a, -b, k)


class Form:
    def __init__(self, spec):
        self.__dict__.update(spec)
        c = curve
        self.plan_at, self.edge_at, self.deck_at, self.roof_at = c(self.plan), c(self.edge), c(self.deck), c(self.roof)
        self.base_at, self.sweep_at, self.blend_at = c(self.base), c(self.sweep), c(self.blend)
        self.nose_at, self.tail_at, self.under_at = c(self.nose), c(self.tail), c(self.under)
        self.knots = [(c(z), c(out), bulge) for z, out, bulge in self.section]

    # --- the pieces ---

    def side(self, y, z):
        """Half the width of the lower part, through its creases."""
        heights, outs = [k[0](y) for k in self.knots], [k[1](y) for k in self.knots]
        total = 0
        for shift in (-self.soft, 0, self.soft):  # takes the sharpest edge off a crease
            at = z + shift
            w = outs[0] + np.minimum(at - heights[0], 0) * .6
            for i in range(len(heights) - 1):
                t = np.clip((at - heights[i]) / (heights[i + 1] - heights[i]), 0, 1)
                w = np.where(at > heights[i], outs[i] + (outs[i + 1] - outs[i]) * t + self.knots[i][2] * 4 * t * (1 - t), w)
            total = total + w - np.maximum(at - heights[-1], 0) * 1.4
        w = self.plan_at(y) + total / 3
        for axle in (self.front, self.rear):  # the wings stand out round the wheels
            r = np.hypot(y - axle, z - self.radius)
            reach, over, out = self.flare
            w = w + out * step(reach, reach - over, r)
        return w

    def cabin(self, y, z):
        """And of the cabin, which leans in towards the roof."""
        up = z - self.edge_at(y)
        return self.base_at(y) - self.lean * np.maximum(up, -.03) + self.belly * np.clip(up / .4, 0, 1) * np.clip(1 - up / .4, 0, 1) * 4

    def top(self, x, y):
        """The roof with its windscreens, which curve back towards the sides."""
        at = y + self.sweep_at(y) * x * x
        return self.roof_at(at) - self.crown * np.abs(x / .6) ** 2.4

    def lid(self, x, y):
        """The bonnet, and the boot."""
        middle, edge = self.deck_at(y), self.edge_at(y)
        t = np.clip(np.abs(x) / (self.plan_at(y) - .06), 0, 1.15)
        z = middle + (edge - middle) * t ** self.fall
        if self.power:  # the bonnet's raised middle
            wide, out = self.power
            z = z + out * step(1.0, 1.25, y) * step(.03, -.03, np.abs(x) - curve(wide)(y))
        return z

    def ends(self, x, y, z):
        a = np.abs(x) / .9
        nose = self.nose_at(z) - self.bow[0] * a ** self.bow[1]
        tail = self.tail_at(z) + self.bow[2] * a ** self.bow[3] * (1 - self.square * step(.8, .6, z))
        for end, x0, x1, z0, z1, slant, soft, deep in self.dents:
            w = x0, x1 + slant * (z - z0)
            into = step(w[0] - soft, w[0] + soft, np.abs(x)) if x0 > 0 else 1
            into = into * step(w[1] + soft, w[1] - soft, np.abs(x)) * step(z0 - soft, z0 + soft, z) * step(z1 + soft, z1 - soft, z)
            if end > 0:
                nose = nose - deep * into
            else:
                tail = tail + deep * into
        return y - nose, tail - y

    def depth(self, x, y, z):
        """Below 0 inside, and roughly how far away the surface is."""
        wide = np.abs(x)
        lower = both(wide - self.side(y, z), z - self.lid(x, y), self.shoulder)
        upper = both(wide - self.cabin(y, z), (z - self.top(x, y)) * .85, self.rail)
        body = either(lower, upper, self.blend_at(y))
        nose, tail = self.ends(x, y, z)
        body = both(body, nose, self.corner[0])
        body = both(body, tail, self.corner[1])
        return both(body, self.under_at(y) - z, .03)

    def hollow(self, x, y, z):
        """The space inside, clear of the wheels."""
        y0, y1, shelf = self.room
        near = np.minimum(np.abs(y - self.front), np.abs(y - self.rear))
        low = self.floor + .15 + step(self.radius + .2, self.radius + .1, near) * (self.radius * 2 - self.floor - .02)
        up = step(shelf - .06, shelf, z)
        skin = self.depth(x, y, z) + .045
        return np.maximum.reduce([skin, y - (y1 - .17 + .17 * up), (y0 + .3 - .3 * up) - y, low - z])

    def normal(self, points, e=.0015):
        p = np.asarray(points, float)
        g = np.stack([self.depth(*(p + d).T) - self.depth(*(p - d).T) for d in np.eye(3) * e], -1)
        return g / np.maximum(np.linalg.norm(g, axis=1), 1e-9)[:, None]

    # --- the mesh ---

    def mesh(self, field, spine, height, gap, faces):
        """Feels outwards for the surface from a line along the middle, then thins the mesh to about `faces`."""
        back, ahead = spine
        cap = max(8, int(1.7 / gap))
        turn = np.linspace(0, np.pi / 2, cap)
        rows = [(back, -math.cos(a), math.sin(a)) for a in turn[:-1]]
        rows += [(y, 0, 1) for y in np.linspace(back, ahead, int((ahead - back) / gap))]
        rows += [(ahead, math.sin(a), math.cos(a)) for a in turn[1:]]
        y0, along, out = np.array(rows).T
        round_ = np.linspace(-np.pi / 2, np.pi / 2, int(2.7 / gap))
        start = np.stack(np.broadcast_arrays(0., y0[:, None], height * np.ones(len(round_))), -1).reshape(-1, 3)
        way = np.stack(np.broadcast_arrays(out[:, None] * np.cos(round_), along[:, None], out[:, None] * np.sin(round_)), -1).reshape(-1, 3)
        low, high = np.zeros(len(way)), np.full(len(way), 1.9)
        for _ in range(17):
            mid = (low + high) / 2
            inside = field(*(start + way * mid[:, None]).T) < 0
            low, high = np.where(inside, mid, low), np.where(inside, high, mid)
        p = start + way * low[:, None]
        n, m = len(rows), len(round_)
        p[:, 0] = np.where(np.tile(np.arange(m), n) % (m - 1) == 0, 0, p[:, 0])
        i, k = np.meshgrid(np.arange(n - 1), np.arange(m - 1), indexing="ij")
        a = (i * m + k).ravel()
        mesh = bpy.data.meshes.new("form")
        mesh.from_pydata(p, [], np.stack([a, a + m, a + m + 1, a + 1], -1).tolist())
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.dissolve_degenerate(bm, dist=1e-6, edges=bm.edges)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        ob = bpy.data.objects.new("form", mesh)
        bpy.context.scene.collection.objects.link(ob)
        thin = ob.modifiers.new("thin", "DECIMATE")
        thin.ratio = min(1, faces / 2 / len(mesh.polygons))
        half = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bm = bmesh.new()
        bm.from_mesh(half)
        for v in {v for e in bm.edges if e.is_boundary for v in e.verts}:
            v.co.x = 0
        bmesh.ops.mirror(bm, geom=[*bm.verts, *bm.edges, *bm.faces], axis="X", merge_dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(half)
        loose = sum(not e.is_manifold for e in bm.edges)
        bm.free()
        ob.modifiers.clear()
        ob.data = half
        if loose:
            raise RuntimeError(f"{loose} loose edges in a body")
        return ob

    def solid(self, faces, gap=.0055):
        return self.mesh(self.depth, self.spine, .6, gap, faces)
