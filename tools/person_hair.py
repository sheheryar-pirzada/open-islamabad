"""Hair, beards and moustaches for tools/build_person.py, grown strand by strand from the skin.

Each style is some hundreds of narrow cards, each with a lock of hair painted on it, that start on the
scalp or the face and are led along it: combed one way, lifted, curled, or let fall. All of them share
one picture, `strands`, which is only light and dark. Under them is a plain solid shape, the "cap",
which keeps the skin from showing between the locks and is all that people in the distance have.

On a card the red and green of its colours say which way the hair runs, as folded flat from a ball, and
the blue how much light gets to it. Styles that may be long or short carry both, as a shape to move towards.

Places are in metres from the middle of the head at the height of the eyes: x to its right, y ahead, z up.
"""
import math

import numpy as np
from mathutils import Vector

from person_mesh import Mesh, grid, smooth, spline, tube

# Where each kind of lock is in the picture: across from, across to, root and tip.
THICK = [(i * .125 + .004, (i + 1) * .125 - .004, 0, 1) for i in range(5)]
THIN = [(.625 + i * .0625 + .003, .6875 + i * .0625 - .003, 0, 1) for i in range(2)]
BRISTLE = [(.75 + i * .0625 + .003, .8125 + i * .0625 - .003, j * .25 + .004, (j + 1) * .25 - .004) for i in range(3) for j in range(4)]
SOLID = (.94, .995, .02, .98)

unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
flat = lambda v, n: v - n * (v * n).sum(-1, keepdims=True)
col = lambda v, k: np.broadcast_to(np.asarray(v, float), (k,))[:, None]


class Head:
    """What hair grows on, and what it lies on."""

    def __init__(self, person):
        s = person.skin
        self.bones, self.count = person.bones, person.count
        self.woman = person.woman
        self.c = person.head_middle
        self.eye = person.eye[1] - self.c[1]  # how far the eyes are ahead of the middle
        self.p, self.n = s.p - self.c, s.n
        self.skin = s
        on = person.col("head")[s.t].min(1) > .3
        self.faces = s.t[on]
        # Not the inside of the mouth or the nose, where anything ahead of the skin is more skin.
        at, way = self.p[self.faces].mean(1) + self.c, unit(self.n[self.faces].mean(1))
        mouth = (np.abs(at[:, 0]) < .036) & (at[:, 2] < self.c[2] - .042) & (at[:, 2] > self.c[2] - .102)
        shut = [m and person.under.ray_cast(Vector(q + d * .0015), Vector(d), .05)[0] is not None for m, q, d in zip(mouth, at, way)]
        # Nor the throat, which goes on up and back from it, inside the head.
        p = self.p[self.faces]
        deep = (np.hypot(p[..., 0], p[..., 1] + .02) < .04) & (p[..., 2] > -.075) & (p[..., 2] < .05)
        wide = np.linalg.norm(p - np.roll(p, 1, 1), axis=2) > .05
        self.faces = self.faces[~(np.array(shut) | deep.any(1) | wide.any(1))]
        # Hair goes past the ears, not round them.
        smooth_ = s.clip(np.where(person.col("head") > .3, .078 - np.abs(s.p[:, 0]), 1))
        self.bare, self.worn = smooth_.tree(), (smooth_ + person.long).tree()
        self.neck = person.body.joint("joint-neck")[2] - self.c[2]

    # --- where it grows ---------------------------------------------------------------

    def scalp(self, p):
        """How far inside the hairline a place is, in metres, more or less."""
        a = np.degrees(np.arctan2(np.abs(p[:, 0]), p[:, 1]))
        if self.woman:
            keys = ([0, 15, 30, 42, 52, 60, 67, 74, 80, 88, 106, 112, 120, 132, 150, 180], [.066, .066, .064, .058, .046, .03, .012, -.004, -.004, .03, .03, .0, -.024, -.045, -.056, -.058])
        else:
            keys = ([0, 15, 28, 38, 48, 57, 64, 69, 73, 81, 85, 92, 106, 112, 120, 132, 150, 180], [.069, .070, .075, .076, .063, .046, .028, .004, -.022, -.026, -.004, .022, .024, .0, -.026, -.05, -.064, -.066])
        line = np.interp(a, *keys)
        slope = (np.interp(a + 1, *keys) - np.interp(a - 1, *keys)) / 2 / (math.radians(1) * .085)
        return (p[:, 2] - line) / np.sqrt(1 + slope**2)

    def beard(self, p, style="full"):
        """The same for a beard. Its line runs from the ear, down the cheek, to the corner of the mouth."""
        x, back, z = np.abs(p[:, 0]), self.eye - p[:, 1], p[:, 2]
        cheek = [-.047, -.049, -.056, -.052, -.036, -.004, .0]
        if style == "boxed":
            cheek = [-.052, -.056, -.066, -.066, -.052, -.016, -.006]
        top = np.interp(back, [-.04, -.012, .005, .03, .05, .066, .08], cheek)
        mouth = (np.hypot(x / .0285, (z + .0705) / .0125) - 1) * .012
        under = z + (.138 if style != "boxed" else .124) + .25 * np.clip(back - .02, 0, 1)  # not down the neck
        nose = np.where((x < .014) & (z > -.07), -.0515 - z, 1)
        out = np.minimum.reduce([top - z, np.where(back < .03, mouth, 1), under, np.where(z > -.054, .063, .079) - back, nose])
        if style == "stubble":
            return out
        lip = self.lip(p)
        if style == "goatee":
            chin = .029 + .004 * smooth(-z, .07, .1) - x
            return np.minimum.reduce([out, chin, -.066 - z])
        return np.minimum(out, np.where(lip > -.002, -lip, 1))

    def lip(self, p):
        """And for a moustache: between the nose and the mouth, and a little past its corners."""
        x, back, z = np.abs(p[:, 0]), self.eye - p[:, 1], p[:, 2]
        top = np.interp(x, [0, .012, .02, .034], [-.0525, -.0515, -.053, -.063]) - z
        low = z - np.interp(x, [0, .004, .012, .024, .034], [-.0612, -.0604, -.0612, -.0665, -.074])
        return np.minimum.reduce([top, low, .034 - x, .012 - back])

    def handle(self, p):
        """The two strips down beside the mouth of a horseshoe."""
        x, back, z = np.abs(p[:, 0]), self.eye - p[:, 1], p[:, 2]
        side = .0055 - np.abs(x - np.interp(-z, [.06, .08, .11], [.0325, .035, .032]))
        return np.minimum.reduce([side, z + .112, -.062 - z, .03 - back])

    def tache(self, p, style="chevron"):
        lip = self.lip(p)
        if style == "thin":
            x, z = np.abs(p[:, 0]), p[:, 2]
            low = np.interp(x, [0, .004, .012, .024, .034], [-.0612, -.0604, -.0612, -.0665, -.074])
            return np.minimum.reduce([lip, low + .0034 - z, x - .0016])
        if style == "horseshoe":
            return np.maximum(lip, self.handle(p))
        return lip

    # --- growing ----------------------------------------------------------------------

    def roots(self, rng, field, count, edge=.004):
        """Places on the skin where a field is above 0, evenly spread, thinning out at its edge, and which way the skin faces."""
        f = field(self.p)
        tri = self.faces[(f[self.faces] > -.004).any(1)]
        a, b, c = (self.p[tri[:, i]] for i in range(3))
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        many = count * 5
        pick = rng.choice(len(tri), many, p=area / area.sum())
        r = np.sort(rng.random((many, 2)), 1)
        w = np.stack([r[:, 0], r[:, 1] - r[:, 0], 1 - r[:, 1]], 1)[..., None]
        p, n = (self.p[tri[pick]] * w).sum(1), unit((self.n[tri[pick]] * w).sum(1))
        deep = field(p)
        good = deep > rng.random(many) * edge
        p, n, deep = p[good], n[good], deep[good]
        # Throw out whatever is too near another, so that there are no gaps or tufts.
        gap = math.sqrt(area[(f[tri] > 0).all(1)].sum() / count) * .72
        cell, kept = {}, []
        for i, q in enumerate(p):
            at = tuple((q // gap).astype(int))
            near = (cell.get((at[0] + x, at[1] + y, at[2] + z)) for x in (-1, 0, 1) for y in (-1, 0, 1) for z in (-1, 0, 1))
            if all(((p[j] - q) ** 2).sum() > gap * gap for js in near if js for j in js):
                cell.setdefault(at, []).append(i)
                kept.append(i)
                if len(kept) == count:
                    break
        return p[kept], n[kept], deep[kept]

    def near(self, p, worn=False):
        """The nearest skin, or cloth, to each of some places: where it is, which way it faces, and how far out they are."""
        tree = self.worn if worn else self.bare
        at, n, out = np.empty_like(p), np.empty_like(p), np.empty(len(p))
        for i, q in enumerate(p + self.c):
            a, b, _, _ = tree.find_nearest(Vector(q))
            at[i], n[i] = a, b
            out[i] = (q - at[i]) @ n[i]
        return at - self.c, n, out

    def grow(self, p, n, long, way, steps=8, stiff=.35, low=.001, high=None, start=None, worn=False):
        """Lead hairs from their roots. `way` gives where they would go from each place, a share `t` of the way along;
        `low` and `high` are how near the skin and how far off it they may be, there or everywhere."""
        k = len(p)
        path, face = [p + n * .0005], [n]
        d = unit(n if start is None else np.broadcast_to(start, p.shape))
        q = path[0]
        for i in range(1, steps):
            t = i / (steps - 1)
            d = unit(d * stiff + unit(way(q, face[-1], t)) * (1 - stiff))
            q = q + d * col(long, k) / (steps - 1)
            at, m, out = self.near(q, worn)
            lo = np.broadcast_to(low(t, q) if callable(low) else low, (k,)) * min(1, t * 2.5)
            lift = np.where(out < lo, lo - out, 0)
            if high is not None:
                hi = np.maximum(np.broadcast_to(high(t, q) if callable(high) else high, (k,)), lo)
                lift = np.where(out > hi, hi - out, lift)
            q = q + m * lift[:, None]
            d = unit(q - path[-1])
            path.append(q)
            # Clear of the head, hair faces away from the middle, whatever is nearest.
            round_ = unit((q - [0, -.02, 0]) * [1, 1, .1])
            free = (smooth(-q[:, 2], .0, .05) * smooth(out, .004, .02))[:, None]
            face.append(unit(face[-1] * .4 + (m * (1 - free) + round_ * free) * .6))
        return np.stack(path, 1), np.stack(face, 1)

    # --- cards ------------------------------------------------------------------------

    def cards(self, rng, path, face, wide, tiles, light=1.0, tilt=18, taper=.35, root=.55, across=2, bow=.0):
        """A strip along each path, `wide` in the middle, with one of the pictures on it."""
        k, s = path.shape[:2]
        along = unit(np.gradient(path, axis=1))
        side = unit(np.cross(along, face))
        turn = np.radians(rng.normal(0, tilt, k))[:, None, None]
        side = side * np.cos(turn) + np.cross(along, side) * np.sin(turn)
        out = unit(np.cross(side, along))
        t = np.linspace(0, 1, s)
        shape = np.interp(t, [0, .18, .6, 1], [.7, 1, .95, taper])
        u = np.linspace(-1, 1, across)
        p = path[:, :, None] + side[:, :, None] * (u[:, None] * .5) * (col(wide, k) * shape)[:, :, None, None]
        p = p - out[:, :, None] * ((u**2)[:, None] * bow * col(wide, k)[:, :, None, None])
        tile = np.array(tiles)[rng.integers(len(tiles), size=k)]
        flip = rng.random(k) < .5
        a, b = np.where(flip, tile[:, 1], tile[:, 0]), np.where(flip, tile[:, 0], tile[:, 1])
        uv = np.empty((k, s, across, 2))
        uv[..., 0] = a[:, None, None] + (b - a)[:, None, None] * (u + 1) / 2
        uv[..., 1] = (tile[:, 2, None] + (tile[:, 3] - tile[:, 2])[:, None] * t)[:, :, None]
        shade = col(light, k) * (root + (1 - root) * smooth(t, 0, .4))
        c = np.empty((k, s, across, 3))
        c[..., :2] = fold(along)[:, :, None]
        c[..., 2] = shade[:, :, None]
        normal = np.repeat(unit(face * .8 + out * .2 * np.sign((face * out).sum(-1, keepdims=True)))[:, :, None], across, 2)
        i, j = np.meshgrid(np.arange(s - 1), np.arange(across - 1), indexing="ij")
        q = (i * across + j).ravel()
        t = np.concatenate([np.stack([q, q + across, q + 1], 1), np.stack([q + 1, q + across, q + across + 1], 1)])
        t = (t[None] + (np.arange(k) * s * across)[:, None, None]).reshape(-1, 3)
        return Mesh(p.reshape(-1, 3) + self.c, t, self.count, uv.reshape(-1, 2), None, c.reshape(-1, 3), normal.reshape(-1, 3))

    def weigh(self, m, share=.9):
        """On the head, and below the nape more and more on the back."""
        low = smooth(-(m.p[:, 2] - self.c[2]), .085, .23)[:, None] * share
        m.w = np.zeros((len(m.p), self.count))
        m.w[:, self.bones.index("head")] = 1 - low[:, 0]
        m.w[:, self.bones.index("spine_03")] = low[:, 0]
        return m


def fold(d):
    """A direction as two numbers from 0 to 1, in the game's axes. src/hair.ts unfolds it."""
    x, y, z = d[..., 0], d[..., 2], -d[..., 1]
    total = np.maximum(np.abs(x) + np.abs(y) + np.abs(z), 1e-9)
    u, v = x / total, y / total
    behind = z < 0
    sign = lambda w: np.where(w >= 0, 1, -1)
    return np.stack([np.where(behind, (1 - np.abs(v)) * sign(u), u), np.where(behind, (1 - np.abs(u)) * sign(v), v)], -1) * .5 + .5


# --- what lies under the locks ---------------------------------------------------------

def cap(head, paths, share=.42, edge=.005, most=.03, tucked=False):
    """A plain shape filling out the hair in `paths`, from the hairline up and, if it is long, down the back."""
    s = head.skin
    field = head.scalp(head.p) - edge
    field[head.p[:, 2] < -.12] = -1
    base = Mesh(s.p.copy(), head.faces, head.count, s.uv, None, None, s.n.copy()).clip(field)
    q, n = base.p - head.c, base.n
    points = paths.reshape(-1, 3)
    high = np.zeros(len(q))
    for i in range(len(q)):
        d = points - q[i]
        up = d @ n[i]
        near = ((d * d).sum(1) - up * up < .011**2) & (up > 0) & (up < .075)
        high[i] = min(np.percentile(up[near], 70), most) if near.sum() > 3 else 0
    # Even it out over the head, by place, as the texture has seams.
    for _ in range(4):
        high = np.array([high[((q - a) ** 2).sum(1) < .012**2].mean() for a in q])
    if tucked:  # in at the nape, under what hangs over it
        high = high * smooth(q[:, 2], -.06, .0)
    inside = head.scalp(q) - edge
    base.p = base.p + n * (np.minimum(np.maximum(high * share, .0015), inside * 1.3) - .0012 * (1 - smooth(inside, 0, .004)))[:, None]
    base.fresh()
    return base


def curtain(head, paths, shapes, low=-.02, rows=14):
    """The part of long hair that hangs clear of the head, as one sheet with a front and a back, and where its points are in
    each of `shapes`: the locks at some length, how far within them it is, and the cap that it comes out from under."""
    if (paths.reshape(-1, 3)[:, 2] < low + .03).sum() < 200:
        return None
    middle = np.array([0, -.03])
    angles = np.linspace(-2.1, 2.1, 25)

    def sheet(paths, inset, top):
        points = paths.reshape(-1, 3)
        points = points[points[:, 2] < low + .03]
        zs = np.linspace(low + .015, min(np.percentile(points[:, 2], 18), low - .01), rows)
        a = np.arctan2(points[:, 0], -(points[:, 1] - middle[1]))  # from the back
        r = np.hypot(points[:, 0], points[:, 1] - middle[1])
        outer, there = np.full((rows, 25), np.nan), np.zeros((rows, 25))
        for i, z in enumerate(zs):
            row = np.abs(points[:, 2] - z) < .02
            for j, b in enumerate(angles):
                near = row & (np.abs(a - b) < .14)
                there[i, j] = near.sum()
                if near.sum() > 4:
                    outer[i, j] = np.percentile(r[near], 45)
        ok = ~np.isnan(outer)
        full = np.flatnonzero(ok.any(1))
        for i in range(rows):  # fill the gaps from beside them, or from the nearest row
            j = full[np.argmin(np.abs(full - i))]
            outer[i] = np.interp(angles, angles[ok[j]], outer[j][ok[j]])
        for _ in range(3):
            outer[1:-1] = outer[1:-1] * .5 + (outer[:-2] + outer[2:]) * .25
            outer[:, 1:-1] = outer[:, 1:-1] * .5 + (outer[:, :-2] + outer[:, 2:]) * .25
            there[:, 1:-1] = there[:, 1:-1] * .5 + (there[:, :-2] + there[:, 2:]) * .25
        # It thins towards the ends.
        r = outer - inset - (.005 * smooth(np.linspace(0, 1, rows), .6, 1))[:, None]
        tree = top.tree()
        edge = []
        for b, own in zip(angles, r[0]):
            hit = tree.ray_cast(Vector(np.array([0, middle[1], zs[0]]) + head.c), Vector((math.sin(b), -math.cos(b), 0)), .3)[3]
            edge.append(min(hit - .0015, own) if hit else own - .012)
        free = smooth(zs[0] - zs, 0, .07)[:, None]
        r = np.minimum(r, np.array(edge) * (1 - free) + r * free)
        return np.stack([np.sin(angles) * r, middle[1] - np.cos(angles) * r, np.repeat(zs[:, None], 25, 1)], -1) + head.c, there
    done, there = zip(*(sheet(*it) for it in shapes))
    # Only where there are locks to hide it, at any length.
    there = np.min([it / np.median(it[it > 0]) for it in there], 0)
    m = grid(done[0], head.count)
    if (m.n * [1, 1, 0] * (m.p - head.c - [0, middle[1], 0])).sum() < 0:
        m.t = m.t[:, ::-1]
        m.fresh()
    # The other shapes are cut along the same line, in place of the bones, which come later.
    for i, it in enumerate(done[1:]):
        m.w[:, i * 3:i * 3 + 3] = it.reshape(-1, 3)
    m = m.clip((there - np.linspace(.4, .95, rows)[:, None]).ravel())
    return m, [m.p] + [m.w[:, i * 3:i * 3 + 3].copy() for i in range(len(done) - 1)]


def solid(m, light=.55):
    """Colour a plain shape as the shade between locks, with hair running down it."""
    a, b, r, t = SOLID
    z = m.p[:, 2]
    m.uv = np.stack([a + (b - a) * (.5 + .5 * np.sin(m.p[:, 0] * 40)), r + (t - r) * (z - z.min()) / max(np.ptp(z), 1e-6)], 1)
    m.c = np.column_stack([fold(unit(flat(np.tile([0, -.4, -1.], (len(m.p), 1)), m.n))), np.full(len(m.p), light)])
    return m


# --- styles ----------------------------------------------------------------------------

WHORL = np.array([.008, -.082, .098])  # where hair turns, at the crown
out_of = lambda p, at, n: unit(flat(p - at, n))
toward = lambda v, p, n: unit(flat(np.broadcast_to(np.asarray(v, float), p.shape), n))
topmost = lambda p: smooth(p[:, 2] + .25 * p[:, 1] * (p[:, 1] < 0), .05, .083)  # 1 on top of the head, 0 at the sides


def mixed(a, b, t):
    return unit(a * (1 - np.reshape(t, (-1, 1))) + b * np.reshape(t, (-1, 1)))


def jitter(rng, k, much):
    return rng.normal(0, much, (k, 3))


def tousle(rng, p, size=.026):
    """Which way each hair strays, much as its neighbours do, so that they fall in locks."""
    waves = rng.normal(0, 1, (7, 3)) * 2 * math.pi / size / 1.7
    turn, way = rng.random(7) * 6.3, rng.normal(0, 1, (7, 3))
    return (np.sin(p @ waves.T + turn)[..., None] * way).sum(1) / 2.6 * .85 + jitter(rng, len(p), .4)


def styles(head, name, size, seed=11):
    """The locks of one style, as (paths, faces, widths, pictures, light), a layer at a time. `size` is how long it is, about 1."""
    rng = np.random.default_rng(seed)
    grown = []

    def layer(count, long, way, wide=.009, tiles=THICK, steps=7, field=None, edge=.004, light=1.0, **more):
        p, n, deep = head.roots(rng, field or head.scalp, count, edge)
        k = len(p)
        loose = tousle(rng, p)
        length = (long(p, deep) if callable(long) else np.full(k, long)) * (.82 + .36 * rng.random(k))
        for key in ("low", "high"):
            if callable(more.get(key)):
                more[key] = more[key](p, rng.random(k))
        if "ceiling" in more:
            more["high"] = more.pop("ceiling")
        path, face = head.grow(p, n, length, lambda q, m, t: way(q, m, t, p, loose), steps, **more)
        grown.append((path, face, wide * (.75 + .5 * rng.random(k)), tiles, light))
        return path, face

    def sides(long, count=1700, lift=.003, wide=.0052, back=.5):
        """Clipped sides and back, lying down."""
        layer(count, lambda p, deep: long * (.5 + .5 * smooth(deep, 0, .03)) * (1 + .5 * topmost(p)),
              lambda q, n, t, p, loose: toward([0, -back, -1], q, n) + n * (.2 - .3 * t) + loose * .07, wide, BRISTLE, 4,
              field=lambda p: np.minimum.reduce([head.scalp(p), (.7 - topmost(p)) * .03, np.maximum(np.abs(p[:, 0]) - .05, .05 - p[:, 1])]), stiff=.25, low=lambda p, r: .0006 + .0018 * r, high=lambda p, r: .0014 + lift * r, light=.85)

    def over(high, edge=.0045):
        """How far off the head hair may be: less where it goes over the side."""
        return lambda t, q: edge + (high(q) if callable(high) else high) * topmost(q)
    on_top = lambda p: np.minimum(head.scalp(p), (topmost(p) - .12) * .03)

    if name == "buzz":
        layer(3000, .0075, lambda q, n, t, p, loose: out_of(q, WHORL, n) + n * .55 + loose * .15, .0055, BRISTLE, 3, stiff=.3, edge=.006)

    elif name == "short":  # parted on the left, and combed over
        part = -.034
        sides(.02 * size)

        def way(q, n, t, p, loose):
            aside = np.where(p[:, :1] > part, 1.0, -1.0)
            fore = smooth(p[:, 1:2], -.02, .06)
            comb = np.column_stack([aside[:, 0] * (.95 - .25 * fore[:, 0]), .15 + .3 * fore[:, 0] - 1.1 * smooth(-p[:, 1], .03, .09), -.12 - .9 * (1 - topmost(q))])
            return unit(flat(comb, n)) + n * (.5 - 1.1 * t) + loose * .13
        rise = lambda p, r: (.002 + .012 * smooth(p[:, 1], -.05, .06) * r) * (.7 + .3 * size)
        lift = over(lambda q: .005 + .013 * smooth(q[:, 1], -.06, .05) * size)
        layer(950, lambda p, deep: (.05 + .018 * smooth(p[:, 1], 0, .06)) * size * (.55 + .45 * smooth(deep, 0, .012)), way, .0085, THICK, 9, field=on_top, low=rise, ceiling=lift, stiff=.5)
        layer(180, .052 * size, way, .008, THIN, 8, field=on_top, low=.009, ceiling=lift, stiff=.5)

    elif name == "crop":  # forward, and uneven
        sides(.011, 1900, .002)

        def way(q, n, t, p, loose):
            lie = toward([0, 1, -.15], q, n) + out_of(q, WHORL, n) * .5
            return lie + n * (.7 - 1.35 * t) + loose * .36
        layer(1500, lambda p, deep: (.032 + .012 * smooth(p[:, 1], -.02, .05)) * size, way, .0075, THICK, 6, field=on_top, low=lambda p, r: .002 + .008 * r, ceiling=over(.013 * size, .006), stiff=.45)
        layer(260, .036 * size, way, .007, THIN, 6, field=on_top, low=.009, ceiling=over(.015 * size, .006), stiff=.45)

    elif name == "quiff":  # up from the forehead and back
        sides(.013, 1900)

        def way(q, n, t, p, loose):
            fore = smooth(p[:, 1:2], .0, .06)
            up = np.array([0, -.25, 1.0]) * (1 - t) + np.array([0, -1.0, -.1 - .5 * t]) * t
            return fore * (up * 1.5 + np.array([.15, 0, 0]) + np.array([0, 0, .6]) * (t < .3)) + (1 - fore) * (toward([.05, -1, -.1], q, n) + n * (.45 - .9 * t)) + loose * .12
        layer(1250, lambda p, deep: (.04 + .034 * smooth(p[:, 1], .0, .055)) * size, way, .0085, THICK, 9, field=lambda p: on_top(p) - .0025, low=lambda p, r: .002 + .007 * r,
              ceiling=over(lambda q: .007 + .024 * smooth(q[:, 1], -.03, .05) * size, .005), stiff=.5)
        layer(260, .066 * size, way, .008, THIN, 9, field=lambda p: on_top(p) - .008, low=.009, ceiling=over(lambda q: .009 + .026 * smooth(q[:, 1], -.03, .05) * size, .006), stiff=.5)

    elif name == "swept":  # straight back, close to the head
        # Clipped ahead of the ears, rather than led over them.
        burn = lambda p: np.minimum(p[:, 1] + .012, .036 - p[:, 2])
        layer(420, .012, lambda q, n, t, p, loose: toward([0, -.25, -1], q, n) + n * (.2 - .3 * t) + loose * .07, .0052, BRISTLE, 4,
              field=lambda p: np.minimum(head.scalp(p), burn(p) + .004), stiff=.25, low=lambda p, r: .0006 + .0018 * r, high=lambda p, r: .0014 + .003 * r, light=.85)
        def way(q, n, t, p, loose):
            side = 1 - topmost(p)[:, None]
            return toward([0, -1, -.12], q, n) * (1 - side) + toward([0, -1, -.38], q, n) * side + n * (.35 - .6 * t) * (1 - side) + loose * .05
        layer(1500, lambda p, deep: (.045 + .055 * topmost(p)) * size * (.45 + .55 * smooth(deep, 0, .02)), way, .009, THICK, 9, field=lambda p: np.minimum(head.scalp(p), -burn(p)), low=lambda p, r: .001 + .006 * r * (.35 + .65 * topmost(p)),
              ceiling=over(.008, .004), stiff=.4)
        layer(200, .08 * size, way, .008, THIN, 8, field=on_top, low=.007, ceiling=over(.009, .005), stiff=.4)

    elif name == "curly":
        for count, low, light in ((640, .002, .65), (1000, .008, 1.0)):
            p, n, deep = head.roots(rng, head.scalp, count, .006)
            k, steps = len(p), 11
            top = .35 + .65 * topmost(p)
            path, face = head.grow(p, n, .034 * size * top * (.8 + .4 * rng.random(k)), lambda q, m, t: m * (1.1 - 1.5 * t) + out_of(q, WHORL, m) * .8 + jitter(rng, k, .12), steps,
                                   low=low * top, high=(.013 + .015 * size) * top)
            # Wound round the way it grows.
            along = unit(np.gradient(path, axis=1))
            one = unit(np.cross(along, face))
            two = np.cross(along, one)
            turn = rng.random(k)[:, None] * 6.3 + np.linspace(0, 1, steps) * 2 * math.pi * (1.25 + .6 * rng.random(k))[:, None] * np.where(rng.random(k) < .5, 1, -1)[:, None]
            wide = (.0062 * np.linspace(.25, 1, steps))[None, :, None] * (.7 + .5 * rng.random(k))[:, None, None]
            path = path + (one * np.cos(turn)[..., None] + two * np.sin(turn)[..., None]) * wide + face * wide * .7
            grown.append((path, unit(face * .6 + one * np.cos(turn)[..., None] + two * np.sin(turn)[..., None]), .0062 * (.8 + .4 * rng.random(k)), THICK, light))

    elif name in ("wavy", "bob", "long"):
        end = {"wavy": -.075 - .035 * (size - 1) / .3, "bob": -.102 - .03 * (size - 1) / .3, "long": -.29 - .13 * (size - 1) / .3}[name]
        part = {"wavy": -.02, "bob": .02, "long": .0}[name]
        loose_ = {"wavy": .10, "bob": .045, "long": .06}[name]

        def shed(q):
            """Long hair goes behind the shoulders rather than over them."""
            near = smooth(-q[:, 2], .0, .05) * (1 - smooth(-q[:, 2], .15, .2))
            return np.column_stack([-q[:, 0] * 6 * near, -1.1 * near * smooth(q[:, 1], -.13, -.05), 0 * near])

        def way(q, n, t, p, loose):
            aside = np.where(p[:, :1] > part, 1.0, -1.0)
            behind = smooth(-p[:, 1:2], .02, .08)
            # Off the parting, then back past the temple, and down.
            comb = aside * np.array([1.0, 0, 0]) * (1 - .85 * behind) + np.array([0, -.42, -.1]) - behind * np.array([0, .3, 1.1])
            fall = smooth(-q[:, 2:3], -.07, .01)
            lie = unit(flat(comb, n)) * (1 - fall) + (np.array([0, -.12, -1.0]) + aside * [.05, 0, 0] + shed(q) * (name == "long")) * fall
            inward = smooth(-q[:, 2:3], -end - .05, -end) if name == "bob" else 0 * fall
            return unit(lie) + n * (.35 * (1 - t) ** 3) - inward * unit(q * [1, 1, 0]) * .75 + loose * loose_

        for count, low, light, tiles, wide in ((620, .0025, .55, THICK, .014), (900, .0085, 1.0, THICK, .013), (170, .013, 1.0, THIN, .010)):
            p, n, _ = head.roots(rng, head.scalp, count)
            k, steps = len(p), 14 if name == "long" else 12
            loose = tousle(rng, p)
            reach = np.linalg.norm(p - [0, -.02, .09], axis=1)
            gap = low * (.45 + .55 * smooth(np.abs(p[:, 0] - part), 0, .025)) + (.006 if name != "wavy" else .009) * rng.random(k) * topmost(p) * smooth(np.abs(p[:, 0] - part), 0, .03) + .002 * rng.random(k)
            path, face = head.grow(p, n, (p[:, 2] - end) * 1.12 + .05 * topmost(p), lambda q, m, t: way(q, m, t, p, loose), steps + 6, stiff=.45, low=gap,
                                   high=lambda t, q: gap + .007 + smooth(-q[:, 2], -.005, .05), worn=True)
            stop = end + (.02 if name != "bob" else .006) * rng.normal(0, .6, k)
            path, face = cut(path, face, stop, steps)
            # Any that caught on something, and stand out or turn up again where they should hang, go with their neighbours.
            u = unit(np.diff(path, axis=1))
            out = np.abs(path[..., 0]).max(1)
            bad = ((u[:, 3:, 2] > -.15) & (path[:, 4:, 2] < -.03)).any(1) | (out > np.percentile(out, 97) + .01)
            fine = np.flatnonzero(~bad)
            for i in np.flatnonzero(bad):
                j = fine[np.argmin(((path[fine, 0] - path[i, 0]) ** 2).sum(1))]
                path[i], face[i] = path[j] + face[j] * .001, face[j]
            if name == "wavy":
                t = np.linspace(0, 1, steps)[None, :, None]
                along = np.cumsum(np.linalg.norm(np.diff(path, axis=1, prepend=path[:, :1]), axis=2), 1)
                bend = np.sin(along / .052 * 2 * math.pi + 9 * p[:, :1] / .08 + rng.normal(0, .5, k)[:, None])[..., None]
                path = path + face * (.0045 * bend + .002) * smooth(t, .1, .5) + unit(np.cross(face, [0, 0, 1.])) * .004 * bend * smooth(t, .2, .7)
            grown.append((path, face, wide * (.75 + .5 * rng.random(k)), tiles, light))

    elif name in ("tail", "bun", "braid"):
        tie = {"tail": np.array([0, -.118, .036]), "bun": np.array([0, -.114, .046]), "braid": np.array([0, -.1, -.046])}[name]

        def way(q, n, t, p, loose):
            # Over the top first, or some would find it shorter across the face.
            front = smooth(q[:, 1:2], -.06, .0)
            return unit(flat(tie - q, n)) * (1 - front) + toward([0, -1, 0], q, n) * front + np.sign(p[:, :1]) * [.25, 0, 0] * front * (name == "braid") + n * .1 * (1 - t) + loose * .05
        for count, low, light, tiles in ((560, .0015, .6, THICK), (820, .0045, 1.0, THICK), (110, .0075, 1.0, THIN)):
            p, n, _ = head.roots(rng, lambda q: np.where((q[:, 1] > -.04) & (q[:, 2] < .026), -1, head.scalp(q)), count)
            k = len(p)
            loose = tousle(rng, p)
            path, face = head.grow(p, n, np.linalg.norm(p - tie, axis=1) * 1.22, lambda q, m, t: way(q, m, t, p, loose), 16, stiff=.35, low=low, high=low + .004)
            path, face = gathered(path, face, tie, 10)
            grown.append((path, face, .012 * (.75 + .5 * rng.random(k)), tiles, light))
        if name == "tail":
            # Out of the tie, over, and down the back.
            for count, spread, light in ((130, .008, .6), (170, .016, 1.0)):
                a, r = rng.random(count) * 6.3, np.sqrt(rng.random(count)) * spread
                across = np.stack([np.cos(a), 0 * a, np.sin(a)], 1)
                p = tie + across * r[:, None] * .5
                back = np.tile([0, -1., 0], (count, 1))
                path, face = head.grow(p, back, .24 * size * (.8 + .3 * rng.random(count)), lambda q, m, t: np.array([0, -.9 * (1 - t) ** 4 + .10, -1.0 * min(1, .25 + 2 * t)]) + across * (.22 - .3 * t) + jitter(rng, count, .03),
                                       12, stiff=.55, low=lambda t, q: .006 + r * .8, start=np.array([0, -1, .25]), worn=True)
                grown.append((path, unit(across * [1, 1, .3] + [0, -.8, 0])[:, None].repeat(12, 1), .015 * (.7 + .5 * rng.random(count)), THICK, light))
    return grown, rng


def cut(path, face, end, steps):
    """The part of each path down to some height, in even steps."""
    k = len(path)
    out, turned = np.empty((k, steps, 3)), np.empty((k, steps, 3))
    for i in range(k):
        z, stop = path[i, :, 2], path.shape[1] - 1.0
        below = np.flatnonzero((z[1:] < end[i]) & (z[:-1] >= end[i]))
        if len(below):
            j = below[0]
            stop = j + (z[j] - end[i]) / max(z[j] - z[j + 1], 1e-9)
        at = np.linspace(0, stop, steps)
        j = np.minimum(at.astype(int), path.shape[1] - 2)
        f = (at - j)[:, None]
        out[i], turned[i] = path[i, j] * (1 - f) + path[i, j + 1] * f, unit(face[i, j] * (1 - f) + face[i, j + 1] * f)
    return out, turned


def gathered(path, face, tie, steps):
    """Each path as far as it comes nearest to the tie, and then into it."""
    k = len(path)
    out, turned = np.empty((k, steps, 3)), np.empty((k, steps, 3))
    for i in range(k):
        stop = max(int(np.argmin(np.linalg.norm(path[i] - tie, axis=1))), 1)
        at = np.linspace(0, stop, steps)
        j = np.minimum(at.astype(int), path.shape[1] - 2)
        f = (at - j)[:, None]
        out[i], turned[i] = path[i, j] * (1 - f) + path[i, j + 1] * f, unit(face[i, j] * (1 - f) + face[i, j + 1] * f)
        out[i] += (tie - out[i, -1]) * (np.linspace(0, 1, steps) ** 5)[:, None] * .8
    return out, turned


def ropes(head, name, size):
    """What is wound or woven out of long hair: a bun, or a plait down the back, and the ties that hold them."""
    n, c = head.count, head.c
    done = []

    def rope(path, radius, sides=9):
        m = tube(path + c, radius, n, sides)
        v, u = m.uv[:, 1], m.uv[:, 0]
        long = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
        a, b, _, _ = THICK[1]
        m.uv = np.stack([a + (b - a) * (.12 + .76 * np.abs(2 * u - 1)), .05 + .45 * np.abs((v * long / .16) % 2 - 1)], 1)
        along = np.repeat(unit(np.gradient(path, axis=0)), sides + 1, 0)
        middle = np.repeat(path + c, sides + 1, 0)
        out = unit(m.p - middle)
        deep = .5 + .5 * smooth(((m.p - c) - path.mean(0)) @ np.array([0, -1., 0]), -.02, .02)
        m.c = np.column_stack([fold(along), .55 + .45 * deep])
        m.n = out
        return m
    if name == "bun":
        at = np.array([0, -.119, .05])
        t = np.linspace(0, 1, 90)
        a = t * 2 * math.pi * 2.7
        r = .029 * (1 - t * .78)
        done.append(rope(at + np.stack([np.cos(a) * r, -.006 - .021 * t, np.sin(a) * r], 1), .0135 * (1 - .2 * t)))
    if name == "braid":
        low = -.33 - .1 * (size - 1) / .3
        zs = np.linspace(-.046, low, 80)
        down = []
        for z in zs:  # down the nape and the back, clear of both
            hit = head.worn.ray_cast(Vector(np.array([0, -.4, z]) + c), Vector((0, 1, 0)))[0]
            down.append([0, (hit[1] - c[1] if hit else -.1) - .017, z])
        down = np.array(down)
        for _ in range(12):
            down[1:-1, 1] = down[1:-1, 1] * .5 + (down[:-2, 1] + down[2:, 1]) * .25
        s = (zs[0] - zs) / .058 * 2 * math.pi
        thin = np.interp(np.linspace(0, 1, 80), [0, .1, .8, 1], [.75, 1, .8, .55])
        for third in range(3):
            q = s + third * 2 * math.pi / 3
            done.append(rope(down + np.stack([.0125 * thin * np.sin(q), -.0065 * np.sin(2 * q), 0 * q], 1), .0098 * thin))
        end = down[-1]
        tuft = np.linspace(0, 1, 10)
        done.append(rope(end + np.stack([0 * tuft, .004 * tuft, -.05 * tuft], 1), .011 * np.interp(tuft, [0, .3, 1], [.7, 1, .15])))
    m = None
    for it in done:
        m = it if m is None else m + it
    return m


HAIR = ("buzz", "short", "crop", "quiff", "swept", "curly", "wavy", "bob", "long", "tail", "bun", "braid")
SIZES = {name: (.72, 1.3) for name in HAIR} | {"buzz": None, "bun": None, "curly": (.7, 1.5), "short": (.75, 1.35), "swept": (.8, 1.25)}


def laid(head, name, size):
    """One style: the locks, and what is solid."""
    grown, rng = styles(head, name, size)
    m = None
    for path, face, wide, tiles, light in grown:
        one = head.cards(rng, path, face, wide, tiles, light, tilt=14, across=2)
        m = one if m is None else m + one
    paths = np.concatenate([path.reshape(-1, 3) for path, *_ in grown])
    return m, paths, grown


def hair(head, name):
    """The locks of a style and its cap, each ready to be worn. Those that may be long have `far`, where every point is when it is."""
    sizes = SIZES[name]
    m, paths, grown = laid(head, name, sizes[0] if sizes else 1)
    if name in ("bun", "braid"):
        m = m + ropes(head, name, sizes[0] if sizes else 1)
    if sizes:
        other, longest, locks = laid(head, name, sizes[1])
        if name == "braid":
            other = other + ropes(head, name, sizes[1])
        assert len(other.p) == len(m.p), name
        m.far = {"long": other.p}
        _, middle, between = laid(head, name, 1)
    else:
        middle, between = paths, grown

    # Within the locks at their shortest and their longest, for those seen close to, and as full as they are for those who have nothing else.
    hangs = name in ("wavy", "bob", "long")
    kinds = [("short", paths, grown, sizes[0], .42, .007, .013), ("long", longest, locks, sizes[1], .42, .007, .013)] if sizes else [("short", paths, grown, 1, .42, .007, .013)]
    kinds.append(("full", middle, between, 1, .95, .002, .022))
    # What is on the head is much the same at any length.
    tops = [cap(head, middle, it[4], most=.013 if hangs and it[4] < .9 else .03, tucked=hangs) for it in kinds]
    sheet = curtain(head, middle, [(it[1], it[5], top) for it, top in zip(kinds, tops)]) if hangs else None
    done = []
    for i, (_, _, locks, size, _, _, thick) in enumerate(kinds):
        out = tops[i]
        if sheet:
            down = sheet[0].like(sheet[0].rows(), sheet[0].t)
            down.p = sheet[1][i]
            out = out + down
        if name == "tail":
            path = np.median(np.concatenate([it[0] for it in locks[-2:]]), 0)
            out = out + tube(path + head.c, thick * np.interp(np.linspace(0, 1, len(path)), [0, .2, .8, 1], [.5, 1, .9, .4]), head.count, 7)
        out = solid(out)
        done.append(out + ropes(head, name, size) if name in ("bun", "braid") else out)
    under = done[0]
    under.n = under.normals()
    for it in (m, under):
        head.weigh(it, .9 if name in ("long", "braid") else .6)
    assert all(len(it.p) == len(under.p) for it in done), name
    under.far = {kind[0]: it.p for kind, it in zip(kinds[1:], done[1:])}
    return m, under


# --- the face --------------------------------------------------------------------------------

def beard(head, style):
    """Growing down and forward to the chin. As cut close, with `far` as grown out."""
    def at(long):
        rng = np.random.default_rng(5)
        count = {"full": 3600, "boxed": 3400, "goatee": 1300}[style]
        p, n, deep = head.roots(rng, lambda q: head.beard(q, style), count, .003)
        k = len(p)
        back, x, z = head.eye - p[:, 1], np.abs(p[:, 0]), p[:, 2]
        chin = smooth(-z, .078, .112) * (1 - smooth(x, .022, .05)) * (1 - smooth(back, .02, .05))
        jaw = smooth(-z, .06, .105) * (1 - chin)
        short = np.where(jaw + chin > .5, .0085, .0068)
        grown = {"full": .012 + .024 * jaw + .062 * chin, "boxed": .0095 + .010 * jaw + .019 * chin, "goatee": .012 + .034 * chin}[style]
        length = (short * (1 - long) + grown * long) * (.4 + .6 * smooth(deep, 0, .008)) * (.8 + .4 * rng.random(k))
        loose = tousle(rng, p)
        sway = np.sign(p[:, :1])

        def way(q, m, t):
            down = np.array([0, .32, -1.0]) - sway * [.18, 0, 0] * np.clip(x / .05, 0, 1)[:, None]
            # Under the jaw it comes forward, to join the rest.
            down = down + (np.clip(-n[:, 2:3], 0, 1) * [0, .9, .35])
            return unit(flat(down, m)) * (1 - .35 * long * t) + down * .35 * long * t + m * (.3 - .5 * t) + loose * (.16 - .06 * long)
        path, face = head.grow(p, n, length, way, 4, stiff=.3, low=(.0004 + .0018 * rng.random(k)) * (1 + 1.6 * long), worn=long > 0)
        light = .72 + .28 * rng.random(k)
        return head.cards(rng, path, face, .0031 * (.8 + .5 * rng.random(k)) * (1 + .55 * long) * (.4 + .6 * smooth(deep, 0, .016)), BRISTLE, light, tilt=14, taper=.6, root=.6)
    m, other = at(0), at(1)
    m.far = {"long": other.p}
    return head.weigh(m, 0)


def moustache(head, style):
    rng = np.random.default_rng(9)
    m = None

    def add(field, count, long, way, wide=.0027, steps=4, low=.0005, **more):
        nonlocal m
        p, n, deep = head.roots(rng, field, count, .0012)
        k = len(p)
        loose = tousle(rng, p)
        length = (long(p) if callable(long) else long) * (.8 + .4 * rng.random(k)) * (.55 + .45 * smooth(deep, 0, .003))
        path, face = head.grow(p, n, length, lambda q, f, t: way(q, f, t, p) + loose * .11, steps, stiff=.3, low=low * (.5 + rng.random(k) * 1.6), **more)
        one = head.cards(rng, path, face, wide * (.8 + .5 * rng.random(k)), BRISTLE, .65 + .35 * rng.random(k), tilt=18, taper=.5, root=.6)
        m = one if m is None else m + one

    def combed(down, lift=.35):
        """Away from the middle, and down."""
        def way(q, n, t, p):
            x = p[:, :1]
            out = np.sign(x) * np.clip(np.abs(x) / .012, .25, 1) * [1.0, 0, 0]
            return unit(flat(out * (1 - down) + np.array([0, 0, -1.0]) * down, n)) + n * (lift - .55 * t)
        return way
    lip = lambda q: head.tache(q)
    if style == "chevron":
        add(lip, 1250, .0080, combed(.62, .28), low=.0008)
    elif style == "thin":
        add(lambda q: head.tache(q, "thin"), 420, .0046, combed(.45, .15), .0024, 4, .0005)
    elif style == "walrus":
        add(lip, 900, .0125, combed(.7, .5), .0032, 5, .0014)
        add(lip, 620, .0135, combed(.62, .65), .0032, 5, .0034)
    elif style == "horseshoe":
        add(lip, 1100, .0080, combed(.55, .28), low=.0008)
        add(head.handle, 1000, .0080, lambda q, n, t, p: unit(flat(np.tile([0, .1, -1.0], (len(q), 1)), n)) + n * (.32 - .5 * t), low=.0012)
    elif style == "handlebar":
        add(lip, 1050, .0100, combed(.3), .0030, 5, .0012)
        # Two waxed ends, thick at the lip and turned up to a point.
        for s in (-1, 1):
            path = spline(np.array([[.012, 0, -.0585], [.022, 0, -.0632], [.033, 0, -.0668], [.043, 0, -.0655], [.0505, 0, -.0595], [.0535, 0, -.052], [.0505, 0, -.0475]]), 22)
            for i, q in enumerate(path):
                y = head.near(np.array([[s * q[0], head.eye + .012, q[2]]]))
                path[i] = [s * q[0], y[0][0][1] + y[1][0][1] * (.0025 + .006 * smooth(i / 21, .3, 1)), q[2]]
            for _ in range(6):
                path[1:-1] = path[1:-1] * .5 + (path[:-2] + path[2:]) * .25
            thick = np.interp(np.linspace(0, 1, 22), [0, .25, .6, 1], [.0022, .0036, .0024, .0003])
            along = unit(np.gradient(path, axis=0))
            k = 46
            a, r = rng.random(k) * 6.3, np.sqrt(rng.random(k))
            one = unit(np.cross(along, [0, 1., 0]))
            two = np.cross(along, one)
            lay = (one[None] * np.cos(a)[:, None, None] + two[None] * np.sin(a)[:, None, None])
            first = (rng.random(k) * 8).astype(int)
            pick = np.linspace(0, 1, 9)[None] * (21 - first[:, None]) + first[:, None]
            j = np.minimum(pick.astype(int), 20)
            f = (pick - j)[..., None]
            take = lambda v: v[j] * (1 - f) + v[j + 1] * f
            lays = np.stack([lay[i][j[i]] for i in range(k)])
            curl = take(path) + lays * (take(thick[:, None]) * r[:, None, None])
            one = head.cards(rng, curl, lays, .0036, BRISTLE, .7 + .3 * r, tilt=10, taper=.3, root=.8)
            m = m + one
    return head.weigh(m, 0)


BEARDS = ("full", "boxed", "goatee")
TACHES = ("chevron", "thin", "walrus", "handlebar", "horseshoe")


# --- pictures ------------------------------------------------------------------------------------

def strands(size=1024):
    """Locks of hair, light and dark about the middle, and clear between the strands. The root is at the bottom."""
    rng = np.random.default_rng(3)
    shade, cover = np.full((size, size), .5), np.zeros((size, size))

    def lock(x0, x1, y0, y1, count, thick, ragged, gather):
        x0, x1, y0, y1 = (round(v * size) for v in (x0, x1, y0, y1))
        w, h = x1 - x0, y1 - y0
        t = (np.arange(h) + .5) / h
        order = rng.permutation(count)
        for i in range(count):
            at = (order[i] + rng.random()) / count * 2 - 1
            pull = 1 - gather * smooth(t, .35, 1) * (.6 + .4 * rng.random())
            wander = rng.normal(0, .05) * np.sin(t * rng.uniform(2, 5) + rng.random() * 6) + rng.normal(0, .05) * t
            x = w / 2 + (at * .9 * pull + wander) * w / 2
            end = 1 - ragged * rng.random() ** 1.6
            begin = .05 * rng.random()
            wide = thick * rng.uniform(.7, 1.3) * smooth(end - t, 0, .3) ** .7 * smooth(t, begin - .01, begin + .015)
            bright = .5 + rng.normal(0, .12) + .035 * np.sin(t * rng.uniform(6, 20) + rng.random() * 6)
            cols = np.floor(x).astype(int)[:, None] + np.arange(-4, 6)[None]
            off = (cols + .5 - x[:, None])
            a = np.clip(wide[:, None] / 2 + .5 - np.abs(off), 0, 1) * (wide[:, None] > .08)
            tone = bright[:, None] * (1.12 - .5 * (off / np.maximum(wide[:, None], 1)) ** 2 - .10 * off / np.maximum(wide[:, None], 1))
            ok = (cols >= 1) & (cols < w - 1)
            r = np.broadcast_to(np.arange(h)[:, None], cols.shape)[ok] + y0
            c, a, tone = cols[ok] + x0, a[ok], tone[ok]
            shade[r, c] = shade[r, c] * (1 - a) + tone * a
            cover[r, c] = 1 - (1 - cover[r, c]) * (1 - a)
    for a, b, lo, hi in THICK:
        lock(a, b, lo, hi, 74, 3.1, .45, .35)
    for a, b, lo, hi in THIN:
        lock(a, b, lo, hi, 9, 2.0, .5, -.1)
    for a, b, lo, hi in BRISTLE:
        lock(a, b, lo, hi, 13, 3.6, .55, .25)
    a, b, _, _ = SOLID
    lock(a - .002, 1, 0, 1, 60, 3.4, 0, 0)
    cover[:, round(.9385 * size):] = 1
    # What is clear takes on the shade beside it, or it would show at the edges.
    fill, weight = shade * cover, cover.copy()
    for _ in range(6):
        for axis in (0, 1):
            fill = fill + .5 * (np.roll(fill, 1, axis) + np.roll(fill, -1, axis))
            weight = weight + .5 * (np.roll(weight, 1, axis) + np.roll(weight, -1, axis))
        fill, weight = fill / 2, weight / 2
    shade = np.where(cover > .6, shade, np.where(weight > 1e-4, fill / np.maximum(weight, 1e-4), .5))
    return np.dstack([shade] * 3 + [cover])


def stubble(size=512, count=1500):
    """Cut hairs on skin, that tile. How bright each is says how early it comes as the hair gets denser."""
    rng = np.random.default_rng(4)
    out = np.zeros((size, size))
    y, x = np.mgrid[-14:15, -14:15]
    for _ in range(count):
        cx, cy = rng.random(2) * size
        a = rng.normal(0, .3)
        along, across = x * math.cos(a) + y * math.sin(a), -x * math.sin(a) + y * math.cos(a)
        one = np.clip(1.35 - np.abs(across), 0, 1) * np.clip(rng.uniform(5, 11) - np.abs(along), 0, 1) * rng.uniform(.3, 1)
        r, c = (y + int(cy)) % size, (x + int(cx)) % size
        out[r, c] = np.maximum(out[r, c], one)
    return out


TILES = {"scalp": (0, 0, 2), "stubble": (2, 2, 1), "full": (2, 0, 1), "boxed": (3, 0, 1), "goatee": (2, 1, 1), "chevron": (3, 1, 1), "thin": (0, 2, 1), "horseshoe": (1, 2, 1)}


def growth(head, size=1024):
    """Where on the skin each thing grows, as pictures side by side, and which part of the skin's own picture they are of."""
    s = head.skin
    fields = {"scalp": head.scalp, **({} if head.woman else {name: (lambda q, name=name: head.beard(q, name)) for name in (*BEARDS, "stubble")} | {name: (lambda q, name=name: head.tache(q, name)) for name in ("chevron", "thin", "horseshoe")})}
    out, crops = np.zeros((size, size)), {}
    uv, place = s.uv[head.faces], head.p[head.faces]
    for kind, names in (("scalp", ["scalp"]), ("face", [name for name in fields if name != "scalp"])):
        if not names:
            continue
        near = np.any([(fields[name](head.p) > -.006)[head.faces].any(1) for name in names], 0)
        near &= (np.abs(uv.mean(1) - np.median(uv[near].mean(1), 0)) < .32).all(1)
        lo, hi = uv[near].min((0, 1)) - .004, uv[near].max((0, 1)) + .004
        crops[kind] = (lo, hi)
        for name in names:
            # A beard lies down over the skin below it.
            field = fields[name] if name not in BEARDS else lambda q, name=name: np.maximum(fields[name](q), fields[name](q + [0, 0, .0075]) - .001)
            i, j, wide = TILES[name]
            n = wide * size // 4
            tile = np.zeros((n, n))
            for corner, at in zip((uv[near] - lo) / (hi - lo) * n, place[near]):
                a, b = np.floor(corner.min(0) - 1).astype(int), np.ceil(corner.max(0) + 1).astype(int)
                a, b = np.clip(a, 0, n), np.clip(b, 0, n)
                if (b <= a).any():
                    continue
                y, x = np.mgrid[a[1]:b[1], a[0]:b[0]]
                p, q, r = corner
                d = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
                if abs(d) < 1e-9:
                    continue
                u = ((x + .5 - p[0]) * (r[1] - p[1]) - (y + .5 - p[1]) * (r[0] - p[0])) / d
                v = ((q[0] - p[0]) * (y + .5 - p[1]) - (q[1] - p[1]) * (x + .5 - p[0])) / d
                inside = (u > -.08) & (v > -.08) & (u + v < 1.08)
                if inside.any():
                    spot = at[0] + u[inside][:, None] * (at[1] - at[0]) + v[inside][:, None] * (at[2] - at[0])
                    soft = {"scalp": (-.001, .011), "stubble": (-.003, .012), "thin": (-.0006, .0012)}.get(name, (-.0012, .0045) if name in ("chevron", "horseshoe", "goatee", "boxed") else (-.002, .007))
                    tile[y[inside], x[inside]] = np.maximum(tile[y[inside], x[inside]], smooth(field(spot), *soft))
            out[j * size // 4:j * size // 4 + n, i * size // 4:i * size // 4 + n] = tile
    return out, crops
