"""Model the player's figure in Blender: a man and a woman, everything they can wear, and how they move.

    npm run person

Writes art/blender/person.blend, to look at or adjust, public/models/man.glb and woman.glb, and the
textures they share in public/models/person. The bodies, hair, shirts, jeans and shoes are MakeHuman's,
which are CC0 (tools/fetch_person.py); the rest is made here to fit them, and src/avatar.ts puts a look
together and colours it. The figure faces +y here, which is -z in the game, and stands on the ground.

Every piece has its own name in the .glb, and carries the shade of its folds in the red of its colours.
On the skin of the head red is where hair grows, green a beard and blue the lips.
"""
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from person_base import ASSETS, BODY, ROOT, body  # noqa: E402
from person_mesh import Mesh, ball, fitted, grid, outward, smooth, spline, to_blender, tube  # noqa: E402
from person_motion import GAITS, Mover, flaps  # noqa: E402

FLAPS = ["skirt_fl", "skirt_fr", "skirt_bl", "skirt_br"]
HAIR = {"short": "short01", "swept": "short04", "curly": "afro01", "long": "long01", "tail": "ponytail01"}
rng = np.random.default_rng(7)


def folds(a, seed, count=5, low=3, high=11):
    """Uneven ripples round a circle, about -1 to 1."""
    r = np.random.default_rng(seed)
    return sum(np.sin(a * k + r.uniform(0, 6.3)) / (1 + i * .4) for i, k in enumerate(r.integers(low, high, count))) / 1.9


class Person:
    def __init__(self, who):
        self.who, self.woman = who, who == "woman"
        self.body = b = body(who)
        weights, names = b.weights()
        self.bones = names + FLAPS
        self.count = len(self.bones)
        self.raw = np.concatenate([weights, np.zeros((len(weights), 4))], 1)
        self.scale = b.joint("joint-head")[2] / 1.601  # beside the man
        skin = [i for i, g in enumerate(b.groups) if g == "body"]
        self.skin = fitted(b.placed[:BODY], b.uv, [b.faces[i] for i in skin], [b.corners[i] for i in skin], self.raw[:BODY], 0)
        self.under = self.skin.tree()
        self.parts = {}

    def col(self, *names):
        return self.skin_w(self.skin, *names)

    def skin_w(self, m, *names):
        return m.w[:, [self.bones.index(n) for n in names]].sum(1)

    def bone(self, name):
        out = np.zeros(self.count)
        out[self.bones.index(name)] = 1
        return out

    def held(self, m, name):
        m.w = np.tile(self.bone(name), (len(m.p), 1))
        return m

    def asset(self, path, levels=0, pick=None):
        """One of MakeHuman's pieces, fitted. `pick` chooses among its separate parts by their highest and lowest points."""
        p, uv, faces, corners, (index, w) = self.body.fit(ASSETS / path)
        weights = np.clip((self.raw[index] * np.clip(w, 0, 1)[..., None]).sum(1), 0, None)
        weights /= np.maximum(weights.sum(1, keepdims=True), 1e-9)
        if pick:
            parent = np.arange(len(p))

            def find(a):
                while parent[a] != a:
                    parent[a] = parent[parent[a]]
                    a = parent[a]
                return a
            for f in faces:
                for v in f[1:]:
                    parent[find(v)] = find(f[0])
            root = np.array([find(i) for i in range(len(p))])
            good = {r for r in np.unique(root) if pick(p[root == r])}
            keep = [i for i, f in enumerate(faces) if root[f[0]] in good]
            faces, corners = [faces[i] for i in keep], [corners[i] for i in keep]
        return fitted(p, uv, faces, corners, weights, levels)

    # --- the body ------------------------------------------------------------------

    def landmarks(self):
        """Where things are on the head. Heights are from the eyes."""
        s = self.skin
        self.eye = -self.body.joint("joint-l-eye") * [1, -1, -1]  # the right one
        head = s.p[self.col("head") > .5]
        self.crown = head[:, 2].max()
        self.head_middle = np.array([0, (head[:, 1].min() + head[:, 1].max() - .02) / 2, self.eye[2]])

    def face(self):
        """Colours for the head: where hair, beard and lips are."""
        s = self.skin
        hair = self.asset("hair/short01/short01.mhclo").tree()
        near = np.array([hair.find_nearest(Vector(p), .05)[3] or .05 for p in s.p])
        up = s.p[:, 2] - self.eye[2]
        head = self.col("head") > .3
        scalp = np.where(head & (up > .0) | (head & (s.p[:, 1] < self.head_middle[1] + .02) & (up > -.055)), 1 - smooth(near, .004, .011), 0)
        s.c = np.stack([scalp, np.clip(self.bearded(s.p) / .008, 0, 1) * head, np.zeros(len(s.p))], 1)

    def bearded(self, p):
        """How far inside the part of the face where a beard grows, in metres, more or less."""
        k = self.scale
        x, y, z = np.abs(p[:, 0]) / k, (p[:, 1] - self.eye[1]) / k, (p[:, 2] - self.eye[2]) / k
        # From the ear, down the cheek, to the corner of the mouth and under the nose.
        back = -y  # behind the eyes
        top = np.interp(back, [-.04, -.012, .005, .03, .05, .066, .08], [-.045, -.047, -.055, -.05, -.03, .0, .004])
        lip = (np.hypot(x / .0285, (z + .0705) / .0125) - 1) * .012
        below = z + .138 + .25 * np.clip(back - .02, 0, 1)  # not down the neck
        rear = .079 - back
        nose = np.where(x < .014, -.0515 - z, 1)
        return np.minimum.reduce([top - z, np.where(back < .03, lip, 1), below, rear, nose])

    def skins(self):
        s = self.skin
        hand = self.col(*(b for b in self.bones if b.split("_")[0] in ("hand", "index", "middle", "ring", "pinky", "thumb")))
        neck = s.p[:, 2] - (self.body.joint("joint-neck")[2] - .085 * self.scale)
        middle = .15 * self.scale - np.abs(s.p[:, 0])
        head = s.clip(np.minimum(neck, middle))
        # The ears come last, to be left out under a hijab.
        at = head.p[head.t].mean(1)
        ear = (np.abs(at[:, 0]) > .066 * self.scale) & (at[:, 2] > self.eye[2] - .06 * self.scale) & (at[:, 1] < self.eye[1] - .055 * self.scale)
        head.t = head.t[np.argsort(ear, kind="stable")]
        head.notes = {"hijab": [0, int((~ear).sum() * 3)]}
        self.parts["skin-head"] = head
        # Along the arm, from the elbow.
        elbow, wrist = self.body.joint("joint-r-elbow"), self.body.joint("joint-r-hand")
        shoulder = self.body.joint("joint-r-shoulder")
        q = np.abs(s.p) * [1, 0, 0] + s.p * [0, 1, 1]
        fore = (wrist - elbow) / np.linalg.norm(wrist - elbow)
        upper = (elbow - shoulder) / np.linalg.norm(elbow - shoulder)
        arm = np.where(self.col("upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r") + hand > .5, 1, -1)
        down = (q - wrist) @ fore
        self.parts["skin-hands"] = s.clip(np.where(arm > 0, down + .055, -1))
        self.parts["skin-arms"] = s.clip(np.where(arm > 0, np.minimum((q - shoulder) @ upper - .07, .001 - (down + .055)), -1))
        shin = np.where(self.col("calf_l", "calf_r", "foot_l", "foot_r", "ball_l", "ball_r") > .5, .25 * self.scale - s.p[:, 2], -1)
        self.parts["skin-feet"] = s.clip(shin)

    # --- clothes -------------------------------------------------------------------

    def shirts(self):
        top = lambda p: p[:, 2].max() > 1.2 * self.scale
        legs = lambda p: p[:, 2].max() < 1.2 * self.scale
        self.shirt = self.asset("clothes/male_casualsuit03/male_casualsuit03.mhclo", 1, top)
        self.tee = self.asset("clothes/male_casualsuit04/male_casualsuit04.mhclo", 1, top)
        self.round = self.asset("clothes/male_casualsuit02/male_casualsuit02.mhclo", 1, top)
        self.parts["shirt"] = self.shirt.rim(.004)
        tee = Mesh(self.tee.p, self.tee.t, self.count, self.tee.uv * 0 + .995, self.tee.w)
        self.parts["tee"] = self.crease(tee, .0065).rim(.004)
        self.parts["jeans"] = self.asset("clothes/male_casualsuit03/male_casualsuit03.mhclo", 1, legs).rim(.004)

    def crease(self, m, much):
        """Slack in a shirt: soft folds from the armpits down to the waist."""
        a = np.arctan2(m.p[:, 0], m.p[:, 1])
        z = m.p[:, 2] / self.scale
        low = 1 - smooth(z, 1.0, 1.32)
        arm = self.skin_w(m, "upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r")
        ripple = folds(a + 1.6 * (z - 1.1), 3, 5, 3, 9) * low + .7 * np.sin(z * 46 + 3 * np.sin(a * 2) + 9 * np.abs(m.p[:, 0])) * smooth(np.abs(m.p[:, 0]), .1, .17) * (1 - low)
        m.p = m.p + m.n * (much * ripple * (1 - .5 * arm))[:, None]
        m.shade(1 - .13 * smooth(-ripple, 0, 1))
        return m.fresh()

    def kameez(self):
        """A shirt let down to the knee, open at the sides, and swung by the legs."""
        k = self.scale
        m = self.shirt
        waist, hem = 1.07 * k, (.5 if not self.woman else .47) * k
        z = m.p[:, 2]
        arms = self.skin_w(m, "upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "hand_l", "hand_r")
        low = (z < waist) & (arms < .3)
        # The shirt's tail is uneven, and this is to end level.
        round_it = np.arctan2(m.p[:, 0], m.p[:, 1] - .004)
        ends = np.array([p for a, b in m.edges() for p in (a, b)])
        ends = ends[low[ends]]
        bins = np.floor(round_it[ends] / (2 * math.pi) * 60).astype(int)  # the front edges are open too, so take the lowest
        spots = np.unique(bins)
        tail = np.interp(round_it, (spots + .5) / 60 * 2 * math.pi, [z[ends][bins == b].min() for b in spots], period=2 * math.pi)
        drop = np.where(low, np.clip((waist - z) / np.maximum(waist - tail, .01), 0, 1), 0)
        m = Mesh(m.p.copy(), m.t, self.count, m.uv.copy(), m.w.copy())
        centre = np.array([0, .004])
        a = np.arctan2(m.p[:, 0], m.p[:, 1] - centre[1])
        fall = drop**1.12
        wide, deep = (.285, .19) if not self.woman else (.29, .2)
        ring = np.stack([np.sin(a) * wide * k, centre[1] + np.cos(a) * deep * k], 1)
        # An ellipse is pinched at the diagonals; square it a little, so as to clear the legs.
        square = (1 + .07 * np.sin(2 * a) ** 2) * (.8 + .2 * smooth(fall, .2, 1))
        flare = smooth(fall, .0, .3 if not self.woman else .5)[:, None]
        m.p[:, :2] = m.p[:, :2] * (1 - flare) + ring * square[:, None] * flare
        m.p[:, 2] = np.where(low, waist - fall * (waist - hem), z)
        ripple = folds(a, 11 if self.woman else 5, 5, 3, 10) * smooth(drop, .08, .9)
        much = (.017 if self.woman else .012) * k
        m.p[:, 0] += np.sin(a) * ripple * much
        m.p[:, 1] += np.cos(a) * ripple * much
        m.fresh()
        m.shade(1 - .22 * smooth(-ripple, 0, 1.1))
        # The skirt hangs from the hips, a quarter from each side of each leg.
        body_only = m.w.copy()
        for side in "lr":
            thigh = self.bones.index(f"thigh_{side}")
            body_only[:, self.bones.index("pelvis")] += body_only[:, thigh]
            body_only[:, thigh] = 0
        hip = self.body.joint("joint-r-upper-leg")[2]
        self.slit = .86 * k
        ahead = np.where(m.p[:, 2] > self.slit - .001, smooth(m.p[:, 1] - centre[1], -.07 * k, .07 * k), (m.p[:, 1] > centre[1]) * 1.)
        right = smooth(m.p[:, 0], -.085 * k, .085 * k)
        quarter = np.zeros_like(m.w)
        for f, front in (("f", ahead), ("b", 1 - ahead)):
            for s, side in (("l", 1 - right), ("r", right)):
                quarter[:, self.bones.index(f"skirt_{f}{s}")] = front * side
        swing = (smooth(-m.p[:, 2], -(hip + .03 * k), -(hip - .2 * k)) * (arms < .3))[:, None]
        m.w = np.where(low[:, None], body_only * (1 - swing) + quarter * swing, m.w)
        depth = m.p[:, 2] - self.slit
        above = m.clip(np.where(low, depth, 1))
        below = m.clip(np.where(low, -depth, -1))
        front = below.clip(below.p[:, 1] - centre[1])
        back = below.clip(centre[1] - below.p[:, 1])
        for part, side in ((front, "f"), (back, "b")):  # no point on the edge of one follows the other
            other = "b" if side == "f" else "f"
            for s in "lr":
                i, j = self.bones.index(f"skirt_{other}{s}"), self.bones.index(f"skirt_{side}{s}")
                fade = smooth(-part.p[:, 2], -self.slit, -(self.slit - .06 * k))
                part.w[:, j] += part.w[:, i] * fade
                part.w[:, i] *= 1 - fade
        self.long = above + front + back
        self.parts["kameez"] = above.rim(.004, above.p[:, 2] > 1.0 * k) + front.rim(.006, front.p[:, 2] < self.slit - .004) + back.rim(.006, back.p[:, 2] < self.slit - .004)
        # A worked border on hers, and buttons on his.
        if self.woman:
            edge = Mesh(np.zeros((0, 3)), np.zeros((0, 3), int), self.count)
            for part in (front, back):
                band = part.clip(np.minimum(hem + .045 * k - part.p[:, 2], 1))
                band.p = band.p + band.n * .0022
                edge = edge + band.rim(.002)
            cuff = self.long.clip(np.where(self.skin_w(self.long, "lowerarm_l", "lowerarm_r", "hand_l", "hand_r") > .5, self.cuffs(self.long, .03 * k), -1))
            cuff.p = cuff.p + cuff.n * .0022
            self.parts["kameez-trim"] = edge + cuff
        self.parts["buttons"] = self.buttons(self.shirt, np.arange(1.385, 1.17, -.062) * k)
        self.parts["shirt-buttons"] = self.buttons(self.shirt, np.arange(1.385, .95, -.075) * k)

    def cuffs(self, m, deep):
        elbow, wrist = self.body.joint("joint-r-elbow"), self.body.joint("joint-r-hand")
        fore = (wrist - elbow) / np.linalg.norm(wrist - elbow)
        down = (np.abs(m.p) * [1, 0, 0] + m.p * [0, 1, 1] - wrist) @ fore
        return down - (down[self.skin_w(m, "lowerarm_l", "lowerarm_r") > .5].max() - deep)

    def buttons(self, m, heights, x=0.0, out=.0015, size=.0052):
        tree, done = m.tree(), None
        for z in heights:
            hit, normal, _, _ = tree.ray_cast(Vector((x, .6, z)), Vector((0, -1, 0)))
            if hit is None:
                continue
            one = ball(np.array(hit) + np.array(normal) * out, (size, size * .5, size), self.count, 8)
            one.follow(m, tree)
            done = one if done is None else done + one
        return done

    def shalwar(self):
        """Loose legs, gathered at the ankle."""
        k, out = self.scale, None
        for s in (-1, 1):
            side = "l" if s < 0 else "r"
            hip, knee, ankle = (self.body.joint(f"joint-{side}-{j}") for j in ("upper-leg", "knee", "ankle"))
            path = spline([hip + [0, 0, -.02 * k], hip * .55 + knee * .45, knee, knee * .45 + ankle * .55, ankle + [0, -.004, .055 * k], ankle + [0, 0, .022 * k]], 46)
            t = np.linspace(0, 1, 46)
            wide = np.interp(t, [0, .2, .45, .62, .8, .9, .93, 1], [.078, .087, .103, .108, .096, .076, .062, .064]) * k
            deep = np.interp(t, [0, .2, .45, .62, .8, .9, .93, 1], [.076, .086, .106, .114, .102, .082, .07, .073]) * k
            a = np.linspace(0, 2 * math.pi, 48, endpoint=False)
            rows = []
            for i, (p, w, d) in enumerate(zip(path, wide, deep)):
                slack = smooth(t[i], .05, .5) * (1 - smooth(t[i], .9, .925))
                fold = folds(a + 1.2 * t[i], 21 + s, 5, 3, 9) * .008 * slack
                # The cloth sits in rolls above the cuff.
                roll = .009 * np.sin(t[i] * 105 + 1.3 * np.sin(a + s) + .6 * np.sin(2 * a)) * smooth(t[i], .66, .84) * (1 - smooth(t[i], .895, .925))
                gather = .0022 * np.sin(a * 22) * smooth(t[i], .84, .92)
                r = 1 + (fold + roll + gather) / w
                x = p[0] + np.cos(a) * w * r
                x = np.maximum(x * s, .003) * s  # not through the other leg
                rows.append(np.stack([x, p[1] + np.sin(a) * d * r, np.full_like(a, p[2])], 1))
            leg = outward(grid(rows, self.count, closed=True), None)
            centre = np.repeat(path, 49, 0)
            if ((leg.p - centre) * leg.n).sum() < 0:
                leg.t = leg.t[:, ::-1]
                leg.fresh()
            ridge = np.linalg.norm((leg.p - centre)[:, :2] / np.repeat(np.stack([wide, deep], 1), 49, 0), axis=1) - 1
            leg.shade(1 - .25 * smooth(-ridge, .0, .09))
            leg.follow(self.skin, self.under)
            leg = self.ease(leg, 47)
            leg = leg.rim(.004, leg.p[:, 2] < .2 * k)
            out = leg if out is None else out + leg
        # Nothing of one leg follows the other.
        for side, other, on in (("l", "r", out.p[:, 0] < 0), ("r", "l", out.p[:, 0] > 0)):
            for bone in ("thigh", "calf", "foot"):
                i, j = self.bones.index(f"{bone}_{other}"), self.bones.index(f"{bone}_{side}")
                out.w[on, j] += out.w[on, i]
                out.w[on, i] = 0
        self.parts["shalwar"] = out

    def ease(self, m, rows):
        """Share the bones evenly round a loose leg, so that it bends as one."""
        z = m.p[:, 2]
        order = np.unique(np.round(z, 5))
        keep = m.w.copy()
        for h in order:
            on = np.abs(z - h) < 1e-4
            keep[on] = m.w[on] * .35 + m.w[on].mean(0) * .65
        m.w = keep
        return m

    def shoes(self):
        def lifted(name, levels):
            return self.asset(f"clothes/{name}/{name}.mhclo", levels, lambda p: p[:, 2].max() < .15 * max(self.scale, .95) and p[:, 2].min() < .03)
        self.parts["chappal"], self.parts["chappal-sole"] = self.chappal()
        self.parts["shoes"] = lifted("shoes01", 0)
        self.parts["trainers"] = lifted("shoes05", 0)
        self.soles = {name: float(-self.parts[name].p[:, 2].min()) for name in ("shoes", "trainers")}
        self.soles["chappal"] = .024 * self.scale

    def chappal(self):
        """A Peshawari chappal: two broad straps crossed over the foot, another behind the heel, and a thick sole."""
        k, n, uppers, soles = self.scale, self.count, None, None
        feet = self.parts["skin-feet"]
        for s, side in ((-1, "l"), (1, "r")):
            foot = feet.clip(feet.p[:, 0] * s)
            tree = foot.tree()
            low = foot.p[foot.p[:, 2] < .035 * k]
            ys = np.linspace(low[:, 1].min(), low[:, 1].max(), 26)
            inner, outer = [], []
            for y in ys:
                near = low[np.abs(low[:, 1] - y) < .012 * k][:, 0]
                inner.append(near.min())
                outer.append(near.max())
            even = lambda v: np.convolve(np.pad(v, 3, mode="edge"), np.ones(7) / 7, "valid")
            inner, outer = even(np.array(inner)), even(np.array(outer))
            middle, half = (inner + outer) / 2, (outer - inner) / 2 + .005 * k
            t = np.linspace(-1, 1, 26)
            half = half * np.clip(1 - np.abs(t) ** 7, 0, 1) ** .5 + .001
            ys = ys + t * .007 * k
            outline = np.concatenate([np.stack([middle + half, ys], 1), np.stack([middle - half, ys], 1)[::-1]])
            centre = np.append(outline.mean(0), 0)
            rows = []
            for z, grow in ((.004, .0), (.004, .97), (.002, 1), (-.008, 1.0), (-.0085, .975), (-.011, .975), (-.0115, 1.0), (-.024, .99), (-.024, .0)):
                ring = (outline - centre[:2]) * max(grow, .001) + centre[:2]
                rows.append(np.column_stack([ring, np.full(len(ring), z * k)]))
            sole = outward(grid(rows, n, closed=True), centre - [0, 0, .01])
            sole.c = np.where((sole.p[:, 2] < -.009 * k)[:, None], .45, 1.0) * np.ones(3)
            soles = sole if soles is None else soles + sole

            def strap(points, wide, lift):
                """Over the top of the foot, from one side of the sole to the other."""
                path = spline(np.array(points), 34)
                along = np.gradient(path, axis=0)
                along /= np.linalg.norm(along, axis=1, keepdims=True)
                rows = []
                for p, a in zip(path, along):
                    at, normal, _, _ = tree.find_nearest(Vector(p))
                    out = np.array(normal)
                    across = np.cross(a, out)
                    across /= np.linalg.norm(across)
                    row = []
                    for u in np.linspace(-1, 1, 9):
                        q = Vector(p + across * u * wide * k)
                        at, normal, _, _ = tree.find_nearest(q)
                        row.append(np.array(at) + np.array(normal) * (lift + .0012 * (1 - u**6)) * k)
                    rows.append(row)
                m = grid(rows, n)
                if (m.n * (m.p - np.append(np.array([middle.mean(), ys.mean()]), .03 * k))).sum() < 0:
                    m.t = m.t[:, ::-1]
                    m.fresh()
                return m.rim(.0035 * k)
            top = lambda x, y: (lambda hit: np.array(hit[0]) if hit[0] else np.array([x, y, .02]))(tree.ray_cast(Vector((x, y, .3)), Vector((0, 0, -1))))
            ankle = self.body.joint(f"joint-{side}-ankle")
            edge = lambda y, sign: np.array([np.interp(y, ys, middle + sign * half * .97), y, .003 * k])
            y0, y1 = ankle[1] + .045 * k, ankle[1] + .125 * k
            for sign, lift in ((1, .002), (-1, .0045)):
                a, b = edge(y0, sign), edge(y1, -sign)
                m = (y0 + y1) / 2
                path = [a, top(np.interp(y0 + .02 * k, ys, middle + sign * half * .6), y0 + .02 * k), top(np.interp(m, ys, middle), m), top(np.interp(y1 - .015 * k, ys, middle - sign * half * .6), y1 - .015 * k), b]
                one = strap(path, .0215, lift)
                uppers = one if uppers is None else uppers + one
            heel = []
            for q in np.linspace(-1.9, 1.9, 9):
                heel.append([ankle[0] + math.sin(q) * .045 * k, ankle[1] - .01 * k - math.cos(q) * .055 * k, (.05 - .02 * abs(q) / 1.9) * k])
            uppers = uppers + strap(heel, .009, .002)
        for m in (uppers, soles):
            m.follow(self.skin, self.under)
        # A sole bends only at the ball of the foot.
        for bone in ("l", "r"):
            i, j = self.bones.index(f"calf_{bone}"), self.bones.index(f"foot_{bone}")
            soles.w[:, j] += soles.w[:, i]
            soles.w[:, i] = 0
        return uppers, soles

    def waistcoat(self):
        k = self.scale
        m = Mesh(self.tee.p.copy(), self.tee.t, self.count, np.full((len(self.tee.p), 2), .995), self.tee.w.copy())
        z = m.p[:, 2]
        m.p += m.n * .012 * k
        # Straight down from the chest, over the belt, and a little longer than the shirt it is made from.
        low = z < 1.13 * k
        base = 1.0 * k
        a = np.arctan2(m.p[:, 0], m.p[:, 1] - .004)
        ring = np.stack([np.sin(a) * .208 * k, .004 + np.cos(a) * .152 * k], 1)
        t = smooth(-z, -1.17 * k, -base)[:, None] * .75
        m.p[:, :2] = m.p[:, :2] * (1 - t) + ring * t
        m.p[:, 2] = np.where(low, 1.13 * k - (1.13 * k - z) * 1.32, z)
        m.fresh()
        m.clear(self.long.tree(), .011)
        m.fresh()
        for side in "lr":  # it hangs from the chest and hips, not the thighs
            i = self.bones.index(f"thigh_{side}")
            m.w[:, self.bones.index("pelvis")] += m.w[:, i]
            m.w[:, i] = 0
        x, z = np.abs(m.p[:, 0]), m.p[:, 2] / k
        hole = .15 * k + .006 * k * smooth(z, 1.36, 1.44) - .02 * k * smooth(z, 1.2, 1.32) * (1 - smooth(z, 1.34, 1.42)) - x
        hole = hole + .5 * k * np.clip(1.215 - z, 0, 1) ** 1.2
        neck = np.hypot(x / k / .09, (m.p[:, 1] / k - .02) / np.where(m.p[:, 1] > .02 * k, .11, .062)) - 1
        neck = np.where(z > 1.34, neck * .07, 1)
        opening = .0015 + (.004 + .083 * smooth(z, 1.23, 1.39)) * (z > 0)
        front = np.where(m.p[:, 1] > .02, x / k - opening, 1)
        m = m.clip(np.minimum.reduce([hole, neck, front]))
        a = np.arctan2(m.p[:, 0], m.p[:, 1])
        ripple = folds(a, 31, 4, 3, 8) * (1 - smooth(m.p[:, 2] / k, .95, 1.2))
        m.p += m.n * (ripple * .003)[:, None]
        self.coat = m
        self.parts["waistcoat"] = m.rim(.009)
        gold = self.buttons(m, np.array([1.25, 1.185, 1.12, 1.055]) * k, .014 * k, .001, .0068)
        # A pocket on the breast, and one each side below.
        tree = m.tree()
        welts = None
        for x0, x1, h, rise in ((-.115, -.055, 1.3, .006), (-.135, -.065, 1.06, .012), (.065, .135, 1.06, -.012)):
            path = []
            for s in np.linspace(0, 1, 8):
                hit, normal, _, _ = tree.ray_cast(Vector(((x0 + (x1 - x0) * s) * k, .6, (h + rise * (.5 - s)) * k)), Vector((0, -1, 0)))
                if hit:
                    path.append(np.array(hit) + np.array(normal) * .001)
            if len(path) > 3:
                welt = tube(path, .0055 * k, self.count, 6, flat=1)
                welt.p = welt.p * [1, 1, 1]
                welts = welt if welts is None else welts + welt
        if welts:
            welts.follow(m, tree)
            self.parts["waistcoat"] = self.parts["waistcoat"] + welts
        self.parts["waistcoat-buttons"] = gold

    def drape(self, keys, width, thick, over, seed, pleats=5, rows=70, pile=0.0):
        """A length of cloth along a path, lying on whatever is under it, in loose pleats."""
        k = self.scale
        path = spline(np.asarray(keys) * k, rows)
        along = np.gradient(path, axis=0)
        along /= np.linalg.norm(along, axis=1, keepdims=True)
        points, height, across = [], [], 27
        u = np.linspace(-1, 1, across)
        for i, (p, a) in enumerate(zip(path, along)):
            at, normal, _, _ = over.find_nearest(Vector(p))
            out = (p - np.array(at))
            out = np.array(normal) if np.linalg.norm(out) < .004 else out / np.linalg.norm(out)
            if (p - np.array(at)) @ np.array(normal) < 0:
                out = np.array(normal)
            side = np.cross(a, out)
            side /= np.linalg.norm(side)
            s = i / (rows - 1)
            pleat = np.sin(u * pleats * math.pi + .8 * math.sin(s * 9 + seed) + seed) * .6 + np.sin(u * pleats * 1.9 * math.pi + 4 * s) * .4
            w = width * k * (1 + .12 * math.sin(s * 7 + seed))
            points.append(p + side * (u * w)[:, None])
            height.append(pleat)
        m = grid(points, self.count)
        rise = np.array(height).ravel()
        for i, p in enumerate(m.p):
            at, normal, _, far = over.find_nearest(Vector(p), .2)
            if at is None:
                continue
            # `pile` lifts the later turns clear of the first.
            gap = (.006 + thick * 1.6 + thick * 1.1 * rise[i] + pile * (i // across) / rows) * k
            inside = (Vector(p) - at).dot(normal)
            if inside < gap:
                m.p[i] = np.array(at + normal * gap)
            else:
                m.p[i] = p + (np.array(at + normal * gap) - p) * .75
        q = m.p.reshape(rows, across, 3)
        for _ in range(2):  # settle
            q[1:-1, 1:-1] = q[1:-1, 1:-1] * .5 + (q[:-2, 1:-1] + q[2:, 1:-1] + q[1:-1, :-2] + q[1:-1, 2:]) * .125
        m.p = q.reshape(-1, 3)
        m.fresh()
        m.shade(1 - .3 * smooth(-rise, -.1, 1))
        middle = np.array([0, 0, 1.2 * k])
        if ((m.p - middle) * m.n * [1, 1, 0]).sum() < 0:
            m.t = m.t[:, ::-1]
            m.fresh()
        return m

    def scarves(self):
        k = self.scale
        under = self.long + self.coat
        tree = under.tree()
        if self.woman:
            # Across the front with both ends down the back.
            w = .118
            keys = [[-w - .01, -.2, .9], [-w, -.17, 1.18], [-w + .002, -.05, 1.435], [-w + .03, .1, 1.41], [-.045, .17, 1.32], [.045, .17, 1.32],
                    [w - .03, .1, 1.41], [w - .002, -.05, 1.435], [w, -.17, 1.18], [w + .01, -.2, .9]]
            shawl = self.drape(keys, .078, .0055, tree, 1.7, 5, 96)
        else:
            # Over one shoulder, round the back and over the other, as a chadar is worn.
            keys = [[-.125, .21, .8], [-.125, .17, 1.12], [-.12, .11, 1.4], [-.115, -.02, 1.455], [-.07, -.13, 1.34], [.03, -.15, 1.3], [.1, -.09, 1.42],
                    [.125, .04, 1.445], [.115, .15, 1.32], [.03, .19, 1.24], [-.06, .19, 1.33], [-.115, .09, 1.45], [-.13, -.06, 1.44], [-.13, -.17, 1.18], [-.135, -.2, .92]]
            shawl = self.drape(keys, .088, .0065, tree, .6, 5, 130, .016)
        self.settle(shawl, under, tree)
        self.parts["shawl"] = shawl.rim(.004)

    def settle(self, m, under, tree):
        m.follow(under, tree)
        for side in "lr":  # the arms do not carry it off
            for bone in ("upperarm", "lowerarm"):
                i = self.bones.index(f"{bone}_{side}")
                m.w[:, self.bones.index(f"clavicle_{side}")] += m.w[:, i] * .45
                m.w[:, i] *= .55
        return m

    # --- the head ------------------------------------------------------------------

    def round_head(self, z, tilt, gap, count=72, over=None):
        """A ring round the head at a height above the eyes, lower at the back by `tilt`."""
        k, tree, out = self.scale, over or self.skull, []
        for a in np.linspace(0, 2 * math.pi, count, endpoint=False):
            d = np.array([math.sin(a), math.cos(a), 0])
            h = self.head_middle + [0, 0, z * k + tilt * k * math.cos(a)]
            hit, _, _, far = tree.ray_cast(Vector(h + d * .3), Vector(-d))
            r = .3 - far if hit else .02
            out.append((h, d, r + gap * k))
        # Even out ears and the like.
        r = np.array([it[2] for it in out])
        for _ in range(3):
            r = (np.roll(r, 1) + 2 * r + np.roll(r, -1)) / 4
        return np.array([h + d * q for (h, d, _), q in zip(out, r)])

    def hats(self):
        k, n = self.scale, self.count
        no_ears = self.skin.clip(np.where((self.col("head") > .3), .078 * k - np.abs(self.skin.p[:, 0]), -1))
        self.skull = no_ears.tree()
        top = (self.crown - self.eye[2]) / k
        c = self.head_middle

        def dome(rows, name, texture=(1, 1)):
            """Rings from the brim up, as (height, tilt, share of the brim's size), closed at the top."""
            rows = spline(rows, len(rows) * 5 - 4)
            rows[:, 2] = np.maximum(rows[:, 2], .002)
            base = self.round_head(*rows[0][:2], rows[0][3])
            rings = []
            for z, tilt, share, gap in rows:
                ring = self.round_head(min(z, top - .035), tilt, gap)
                flat = (base[:, :2] - c[:2]) * share + c[:2]
                a = np.linspace(0, 2 * math.pi, len(ring), endpoint=False)
                rings.append(np.column_stack([flat, c[2] + (z + tilt * np.cos(a)) * k]))
            m = outward(grid(rings, n, closed=True, uv=texture), c + [0, 0, .04 * k])
            self.held(m, "head")
            return m
        brim = .052
        if not self.woman:
            # A white crocheted topi, close to the head.
            t = [(brim, .012, 1, .0045), (brim + .012, .012, 1.0, .005), (brim + .03, .01, .965, .005), (top - .02, .006, .84, .005), (top - .004, .004, .66, .005), (top + .006, .002, .4, .005), (top + .0095, 0, .12, .005), (top + .0098, 0, .002, .005)]
            m = dome(t, "topi")
            self.parts["topi"] = m.rim(.003)
            # A Sindhi topi: straight sides, a flat crown, and a notch over the forehead.
            t = [(brim - .004, .008, 1, .007), (brim + .01, .008, 1.005, .007), (brim + .03, .008, 1.0, .007), (brim + .052, .006, .985, .007), (top + .008, .004, .965, .007), (top + .0135, .004, .93, .007), (top + .0155, .002, .5, .007), (top + .016, .0, .002, .007)]
            m = dome(t, "sindhi")
            a = np.arctan2(m.p[:, 0] - c[0], m.p[:, 1] - c[1])
            z = (m.p[:, 2] - c[2]) / k
            m.uv = np.stack([a / (2 * math.pi) * 14 % 14, np.clip((z - brim + .004) / (top + .012 - brim), 0, 1.3)], 1)
            notch = z - (brim + .034 * np.clip(1 - np.abs(a) / .55, 0, 1) ** .8)
            m = m.clip(np.where(np.abs(a) < .6, notch, 1))
            self.parts["sindhi"] = self.unwrap(m).rim(.004)
            # A pakol: a flat round crown on a rolled brim.
            t = [(brim + .004, .01, 1.0, .008), (brim + .02, .01, 1.05, .008), (brim + .04, .008, 1.13, .008), (brim + .054, .006, 1.17, .008), (brim + .064, .004, 1.13, .008), (brim + .07, .003, .9, .008), (brim + .072, .002, .5, .008), (brim + .0725, .0, .002, .008)]
            m = dome(t, "pakol")
            for lift, wide, gap in ((.002, .0155, .0095), (.021, .0135, .013)):
                ring = self.round_head(brim + lift, .01, gap + .006)
                ring[:, 2] += .0015 * np.sin(np.linspace(0, 40, len(ring)))
                m = m + self.held(tube(ring, wide * k, n, 12, closed=True), "head")
            self.parts["pakol"] = m
        # A cap with a peak.
        t = [(brim - .006, .012, 1, .008), (brim + .01, .012, 1.01, .008), (brim + .035, .01, .99, .008), (top - .015, .006, .87, .008), (top + .004, .003, .66, .008), (top + .0135, .001, .36, .008), (top + .0165, 0, .1, .008), (top + .0168, 0, .002, .008)]
        m = dome(t, "cap")
        ring = self.round_head(brim - .006, .012, .008, 96)
        rows = []
        a = np.linspace(-1.02, 1.02, 25)
        base = np.stack([np.interp(a % (2 * math.pi), np.linspace(0, 2 * math.pi, 97), np.append(ring[:, i], ring[0, i])) for i in range(3)], 1)
        for s in np.linspace(0, 1, 7):
            out = s * .078 * k * np.clip(np.cos(a * 1.5), 0, 1) ** .55
            rows.append(base + np.stack([np.sin(a) * out * .25, out, -.24 * out - .014 * k * s * np.sin(a) ** 2 * 1.4], 1))
        peak = grid(rows, n)
        if peak.n[:, 2].sum() < 0:
            peak.t = peak.t[:, ::-1]
            peak.fresh()
        self.held(peak, "head")
        self.parts["cap"] = m.rim(.003) + peak.rim(.004) + self.held(ball(c + [0, 0, (top + .018) * k], (.007, .007, .004), n), "head")

        if self.woman:
            self.covered()

    def unwrap(self, m):
        """Where a pattern going round meets itself, give the far side points of its own."""
        u = m.uv[m.t][:, :, 0]
        wide = u.max(1) - u.min(1) > 7
        rows, extra, t = m.rows(), [], m.t.copy()
        for f in np.flatnonzero(wide):
            for i in range(3):
                if u[f, i] < 7:
                    row = rows[t[f, i]].copy()
                    row[3] += 14
                    t[f, i] = len(rows) + len(extra)
                    extra.append(row)
        return m.like(np.concatenate([rows, np.array(extra)]), t) if extra else m

    def covered(self):
        """A hijab, close round the face, and a dupatta set back on the hair."""
        k, n, c = self.scale, self.count, self.head_middle
        neck = self.body.joint("joint-neck")
        under = self.long
        tree, skin = under.tree(), self.under
        a = np.linspace(0, 2 * math.pi, 72, endpoint=False)

        def cloth(rows, gap, seed, deep, body_gap=.012):
            """Rings from the crown down: how high above the eyes, how far forward the middle, the least radius, and how loose the folds."""
            rings, ripples = [], []
            for z, fwd, wide, long, slack in rows:
                ring = []
                fold = folds(a + 1.5 * z, seed, 5, 3, 10) * slack
                for q, f in zip(a, fold):
                    d = np.array([math.sin(q), math.cos(q), 0])
                    h = c + np.array([0, fwd * k, z * k])
                    r = 1 / math.hypot(math.sin(q) / (wide * k), math.cos(q) / (long * k)) if wide else .001
                    for t, g in ((skin, gap), (tree, body_gap)):
                        hit, _, _, far = t.ray_cast(Vector(h + d * .45), Vector(-d))
                        if hit is not None and far < .45:
                            r = max(r, .45 - far + g * k)
                    ring.append(h + d * (r + f * deep * k))
                rings.append(ring)
                ripples.append(fold)
            q = np.array(rings)
            for _ in range(2):
                q[1:-1] = q[1:-1] * .4 + (q[:-2] + q[2:]) * .1 + (np.roll(q, 1, 1) + np.roll(q, -1, 1))[1:-1] * .2
            m = outward(grid(q, n, closed=True), c - [0, 0, .1 * k])
            m.shade(1 - .3 * smooth(-np.column_stack([np.array(ripples), np.array(ripples)[:, 0]]).ravel(), 0, 1))
            m.follow(self.skin + under)
            self.settle(m, self.skin + under, (self.skin + under).tree())
            head = smooth(m.p[:, 2], neck[2] - .01 * k, neck[2] + .075 * k)[:, None]
            m.w = m.w * (1 - head) + self.bone("head") * head
            return m
        top = (self.crown - self.eye[2]) / k
        # The sleeves are no part of what the cloth lies on.
        torso = under.clip(.45 - self.skin_w(under, "upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "hand_l", "hand_r"))
        tree = torso.tree()
        dome = lambda high, wide, long, slack: [(.045 + (high - .045) * math.sin(q), 0, wide * math.cos(q) + .0005, long * math.cos(q) + .0005, slack * math.cos(q)) for q in np.linspace(math.pi / 2, .15, 16)]
        rows = dome(top + .011, .079, .098, .1)
        rows += [(z, 0, .01, .01, .1) for z in np.linspace(.045, -.05, 9)]
        rows += [(z, lerp(0, .0, s), lerp(.066, .06, s), lerp(.07, .07, s), .25 + .5 * s) for s, z in zip(np.linspace(0, 1, 9), np.linspace(-.065, -.165, 9))]
        rows += [(z, .0, lerp(.075, .13, s), lerp(.08, .1, s), 1) for s, z in zip(np.linspace(0, 1, 16), np.linspace(-.175, -.37, 16))]
        m = cloth(rows, .0065, 41, .006, .02)
        z, x = (m.p[:, 2] - self.eye[2]) / k, m.p[:, 0] / k
        oval = np.hypot(x / .0565, (z + .031) / .089) - 1
        hem = z + .355 - .9 * np.clip(np.abs(x) - .03, 0, 1)
        self.parts["hijab"] = m.clip(np.minimum(np.where(m.p[:, 1] > c[1] + .018 * k, oval * .06, 1), hem)).rim(.007)

        rows = dome(top + .027, .097, .112, .35)
        rows += [(z, 0, lerp(.096, .098, s), lerp(.111, .1, s), .35 + .3 * s) for s, z in zip(np.linspace(0, 1, 12), np.linspace(.045, -.1, 12))]
        rows += [(z, 0, lerp(.098, .125, s), lerp(.1, .11, s), .7 + .3 * s) for s, z in zip(np.linspace(0, 1, 14), np.linspace(-.115, -.36, 14))]
        m = cloth(rows, .02, 43, .009, .014)
        z, q = (m.p[:, 2] - self.eye[2]) / k, np.abs(np.arctan2(m.p[:, 0], m.p[:, 1] - c[1]))
        edge = np.interp(z, [-.44, -.3, -.2, -.1, 0, .06, top - .01, top + .03], [.95, .8, .82, 1.02, 1.12, 1.0, .62, .45])
        crown = np.where(z > top + .008, (c[1] + .042 * k - m.p[:, 1]) / k, 1)
        hem = z + .33 - .75 * np.clip(np.abs(m.p[:, 0]) / k - .05, 0, 1)
        self.veil = m.tree()
        veil = m.clip(np.minimum(np.where(z > top + .008, crown, (q - edge) * .1), hem)).rim(.005)
        # The rest of its length goes round the shoulders.
        self.parts["dupatta"] = veil + self.parts["shawl"]

    def hair(self):
        for name, asset in HAIR.items():
            m = self.asset(f"hair/{asset}/{asset}.mhclo")
            if name == "long":
                cut = m.clip(m.p[:, 2] - (self.eye[2] - .118 * self.scale))
                bob = Mesh(cut.p.copy(), cut.t, self.count, cut.uv, cut.w)
                # The ends turn in under the jaw.
                t = smooth(self.eye[2] - bob.p[:, 2], .03, .12)
                bob.p[:, :2] -= (bob.p[:, :2] - self.head_middle[:2]) * (.13 * t)[:, None]
                bob.p[:, :2] += (bob.p[:, :2] - self.head_middle[:2]) * (.1 * np.sin(t * math.pi))[:, None]
                self.parts["hair-bob"] = self.held(bob.fresh(), "head")
                m = m.clip(m.p[:, 2] - 1.2 * self.scale + .02 * np.sin(m.p[:, 0] * 90))
            if name == "curly":  # not so big
                d = m.p - self.head_middle
                m.p = self.head_middle + d * [.95, .95, .93]
                m.fresh()
            if name == "tail":
                bun = m.clip(m.p[:, 1] - (self.head_middle[1] - .108 * self.scale))
                self.held(bun, "head")
                knot = self.knot()
                self.parts["hair-bun"] = bun + knot
            self.held(m, "head")
            if name in ("long", "tail"):
                # Below the nape it lies on the back.
                low = smooth(-m.p[:, 2], -(self.eye[2] - .09 * self.scale), -(self.eye[2] - .24 * self.scale))[:, None] * (.9 if name == "long" else .5)
                m.w = m.w * (1 - low) + self.bone("spine_03") * low
            self.parts[f"hair-{name}"] = m
        for name in [it for it in self.parts if it.startswith("hair-")]:
            self.tucked(self.parts[name])
        self.parts["brows"] = self.held(self.asset("eyebrows/eyebrow%s.mhclo" % ("010/eyebrow010" if self.woman else "001/eyebrow001")), "head")
        self.parts["lashes"] = self.held(self.asset("eyelashes/eyelashes0%d/eyelashes0%d.mhclo" % ((2, 2) if self.woman else (1, 1))), "head")
        self.parts["eyes"] = self.held(self.asset("eyes/high-poly/high-poly.mhclo", 0, None), "head")

    def tucked(self, m):
        """Put the faces in order, so that a run of them is what shows below a hat, and another what shows before a dupatta."""
        k = self.scale
        q = m.p[m.t].mean(1) - self.head_middle
        low = q[:, 2] < (.05 + .11 * q[:, 1]) * k
        front = np.zeros(len(q), bool)
        if self.woman:
            inside = np.zeros(len(m.p), bool)
            for i, p in enumerate(m.p):
                at, normal, _, _ = self.veil.find_nearest(Vector(p))
                inside[i] = (Vector(p) - at).dot(normal) < -.004 * k and p[2] - self.eye[2] > -.13 * k
            front = inside[m.t].all(1)
        kind = np.where(low & ~front, 0, np.where(low, 1, np.where(front, 2, 3)))
        m.t = m.t[np.argsort(kind, kind="stable")]
        a, b, c = ((kind <= i).sum() * 3 for i in range(3))
        m.notes = {"hat": [0, int(b)], "dupatta": [int(a), int(c - a)]}

    def knot(self):
        """Hair wound into a bun."""
        k = self.scale
        at = self.head_middle + [0, -.118 * k, .035 * k]
        t = np.linspace(0, 1, 70)
        a = t * 2 * math.pi * 2.6
        r = .03 * (1 - t * .72) * k
        path = at + np.stack([np.cos(a) * r, -.004 * k - .022 * k * t, np.sin(a) * r], 1)
        m = tube(path, .0145 * k * (1 - .25 * t), self.count, 10)
        m = m + ball(at, (.03 * k, .02 * k, .03 * k), self.count, 12)
        # A stretch of the long hair's texture, along the coil.
        m.uv = np.stack([.12 + .1 * (m.uv[:, 0] % 1), .35 + .4 * m.uv[:, 1]], 1)
        return self.held(m, "head")

    def beards(self):
        """Strands, each a thin blade, growing down and out of the face."""
        s = self.skin
        inside = self.bearded(s.p)
        k = self.scale
        tri = s.t[((inside[s.t] > 0).any(1)) & (self.col("head")[s.t] > .3).all(1)]
        styles = {"short": (6500, .009, .0018), "full": (6500, .03, .0023), "moustache": (2400, .009, .0014)}
        every = tri
        for name, (count, long, wide) in styles.items():
            tri = every
            if name == "moustache":
                q = s.p[every].mean(1)
                tri = every[(np.abs(q[:, 0]) < .045 * k) & (q[:, 2] - self.eye[2] > -.085 * k) & (q[:, 1] - self.eye[1] > -.02 * k)]
            area = np.linalg.norm(np.cross(s.p[tri[:, 1]] - s.p[tri[:, 0]], s.p[tri[:, 2]] - s.p[tri[:, 0]]), axis=1)
            pick = rng.choice(len(tri), count * 3, p=area / area.sum())
            r = np.sort(rng.random((count * 3, 2)), 1)
            bary = np.stack([r[:, 0], r[:, 1] - r[:, 0], 1 - r[:, 1]], 1)
            p = (s.p[tri[pick]] * bary[..., None]).sum(1)
            nrm = (s.n[tri[pick]] * bary[..., None]).sum(1)
            nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
            deep = self.bearded(p)
            x, z = p[:, 0] / k, (p[:, 2] - self.eye[2]) / k
            lip = (np.abs(x) < .031) & (z > -.0725 - .25 * np.clip(np.abs(x) - .02, 0, 1)) & ((p[:, 1] - self.eye[1]) / k > -.012)
            good = deep > rng.random(len(p)) * np.where(lip, .0004, .003)
            good &= lip if name == "moustache" else ~lip
            keep = np.flatnonzero(good)[:count]
            p, nrm, deep, lip, x, z = p[keep], nrm[keep], deep[keep], lip[keep], x[keep], z[keep]
            chin = smooth(-z, .07, .115) * (1 - smooth(np.abs(x), .035, .07))
            grow = long * k * (.45 + .55 * smooth(deep, 0, .012)) * (.8 + .4 * rng.random(len(p)))
            if name == "full":
                grow *= .38 + .85 * chin
            grow = np.where(lip, (.0065 + .0025 * rng.random(len(p))) * k, grow)
            down = np.stack([np.where(lip, x * 28, x * -2.0), np.where(lip, .1, .12), np.where(lip, -.9, -1.0)], 1) + rng.normal(0, .16, (len(p), 3))
            down -= nrm * (down * nrm).sum(1, keepdims=True)
            down /= np.linalg.norm(down, axis=1, keepdims=True)
            side = np.cross(down, nrm)
            root = p - nrm * .0006
            mid = root + (down * .5 + nrm * .3) * grow[:, None]
            tip = root + (down * .97 + nrm * (.34 if name != "full" else .22) * (1 - .8 * np.clip(-nrm[:, 2:], 0, 1))) * grow[:, None]
            half = side * wide * k * .5
            pts = np.stack([root - half, root + half, mid, tip], 1).reshape(-1, 3)
            base = np.arange(len(p))[:, None] * 4
            t = np.concatenate([base + [0, 1, 2], base + [0, 2, 3], base + [1, 3, 2]])
            m = Mesh(pts, t, self.count, n=np.repeat(nrm * .8 + down * -.1 + [0, 0, .25], 4, 0))
            m.n /= np.linalg.norm(m.n, axis=1, keepdims=True)
            m.c = np.repeat((.72 + .28 * rng.random(len(p)))[:, None], 4, 0) * np.tile([.55, .55, .85, 1.0], len(p))[:, None] * np.ones(3)
            self.parts[f"beard-{name}"] = self.held(m, "head")
        for name in ("short", "full"):
            self.parts[f"beard-{name}"] += self.parts["beard-moustache"]

    def glasses(self):
        k, n = self.scale, self.count
        e = self.eye
        frame = lens = None
        for s in (-1, 1):
            a = np.linspace(0, 2 * math.pi, 40, endpoint=False)
            x, z = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .8 * .0275 * k, np.sign(np.sin(a)) * np.abs(np.sin(a)) ** .85 * .0215 * k
            c = np.array([s * (e[0] + .0035 * k), e[1] + .0235 * k, e[2] - .0035 * k])
            bend = lambda q: -.35 * np.maximum((q * s) + .005 * k, 0) ** 1.0 * .35  # follow the brow round
            ring = c + np.stack([x, bend(x), z], 1)
            one = tube(ring, .00155 * k, n, 6, closed=True)
            disc = grid(np.stack([c + np.stack([x, bend(x), z], 1) * 1.0, np.tile(c, (40, 1))]), n, closed=True)
            if disc.n[:, 1].sum() < 0:
                disc.t = disc.t[:, ::-1]
                disc.fresh()
            hinge = c + [s * .0275 * k, bend(np.array([s * .0275 * k]))[0], .004 * k]
            ear = np.array([s * .0765 * k, e[1] - .083 * k, e[2] + .003 * k])
            arm = tube(spline([hinge, hinge + [s * .005 * k, -.008 * k, 0], ear, ear + [0, -.016 * k, -.02 * k]], 18), .0016 * k, n, 6)
            one = one + arm
            disc.n[:] = [s * .12, .99, .06]
            frame = one if frame is None else frame + one
            lens = disc if lens is None else lens + disc
        z = e[2] + .001 * k
        frame = frame + tube(spline([[-.0065 * k, e[1] + .0245 * k, z], [0, e[1] + .027 * k, z + .003 * k], [.0065 * k, e[1] + .0245 * k, z]], 9), .0016 * k, n, 6)
        self.parts["glasses"] = self.held(frame, "head")
        self.parts["lenses"] = self.held(lens, "head")

    def dress(self):
        for make in (self.landmarks, self.face, self.skins, self.shirts, self.kameez, self.shalwar, self.shoes, self.waistcoat, self.scarves,
                     self.hats, self.hair, self.beards, self.glasses):
            make()
        if self.woman:
            for name in [it for it in self.parts if it.startswith("beard")]:
                del self.parts[name]
        return self


def lerp(a, b, t):
    return a + (b - a) * t


# --- the skeleton and its clips --------------------------------------------------------

def skeleton(person):
    data = bpy.data.armatures.new(person.who)
    rig = bpy.data.objects.new(person.who, data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    bones = person.body.bones()
    for name, (parent, head, tail) in bones.items():
        bone = data.edit_bones.new(name)
        bone.head, bone.tail = Vector(head), Vector(tail)
        bone.parent = data.edit_bones[parent] if parent else None
    for name in FLAPS:
        hip = person.body.joint(f"joint-{name[-1]}-upper-leg")
        bone = data.edit_bones.new(name)
        bone.head = Vector((hip[0], hip[1], hip[2] + .02))
        bone.tail = bone.head + Vector((0, 0, -.2))
        bone.parent = data.edit_bones["pelvis"]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def animate(person, rig):
    """Every clip as an action of its own, with the skirt following the legs a moment late."""
    mover = Mover(person.body.bones())
    rest = {b.name: b.matrix_local.to_3x3() for b in rig.data.bones}
    parent = {b.name: b.parent.name if b.parent else None for b in rig.data.bones}
    rig.animation_data_create()
    actions = {}
    for clip, (poses, fps) in mover.clips().items():
        action = bpy.data.actions.new(f"{person.who}-{clip}")
        action.use_fake_user = True
        rig.animation_data.action = action
        skirts = flaps(poses, clip in ("sit", "hang"))
        late = round(.035 * (len(poses) - 1)) if clip in GAITS else 0
        before = {}
        for i, pose in enumerate(poses):
            at = 1 + i * bpy.context.scene.render.fps / fps
            for name, turn in pose["turn"].items():
                p = parent[name]
                local = Matrix((pose["turn"][p].T @ turn).tolist()) if p else Matrix(turn.tolist())
                key(rig, name, rest[name].inverted() @ local @ rest[name], at, before)
            swing = skirts[(i - late) % (len(poses) - 1)] if late else skirts[i]
            for name, (ahead, out) in swing.items():
                flutter = 2.2 * math.sin(4 * math.pi * i / (len(poses) - 1) + (1 if "b" in name[6] else 0)) if clip in ("jog", "run", "air", "hang") else 0
                local = Matrix.Rotation(math.radians(-out * .85), 3, "Y") @ Matrix.Rotation(math.radians(ahead + flutter), 3, "X")
                key(rig, name, rest[name].inverted() @ local @ rest[name], at, before)
            hips = rig.pose.bones["pelvis"]
            hips.location = rest["pelvis"].inverted() @ Vector(pose["shift"])
            hips.keyframe_insert("location", frame=at)
        actions[clip] = action
    # A track for each, of which the first is on show.
    rig.animation_data.action = None
    for clip, action in actions.items():
        track = rig.animation_data.nla_tracks.new()
        track.name = clip
        track.strips.new(clip, 1, action)
        track.mute = clip != "idle"


def key(rig, name, turn, at, before):
    bone = rig.pose.bones[name]
    q = turn.to_quaternion()
    if name in before and before[name].dot(q) < 0:
        q.negate()
    before[name] = q.copy()
    bone.rotation_quaternion = q
    bone.keyframe_insert("rotation_quaternion", frame=at)


# --- textures ------------------------------------------------------------------------------

def pixels(path):
    image = bpy.data.images.load(str(path), check_existing=False)
    image.colorspace_settings.name = "Non-Color"
    w, h = image.size
    out = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(out)
    bpy.data.images.remove(image)
    return out.reshape(h, w, 4)


def shrink(a, size):
    while a.shape[0] > size:
        a = (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
    return a


def save(a, name, quality=86):
    h, w = a.shape[:2]
    if a.shape[2] == 3:
        a = np.concatenate([a, np.ones((h, w, 1), a.dtype)], 2)
    image = bpy.data.images.new(name, w, h, alpha=True)
    image.colorspace_settings.name = "Non-Color"
    image.alpha_mode = "CHANNEL_PACKED"
    image.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel())
    image.file_format = "WEBP"
    folder = ROOT / "public/models/person"
    folder.mkdir(parents=True, exist_ok=True)
    image.save(filepath=str(folder / f"{name}.webp"), quality=quality)
    bpy.data.images.remove(image)


def textures():
    """Colours are left out wherever the player chooses them: what is kept is light and dark, about a middle of .75 or so."""
    for who, skin in (("man", "young_caucasian_male/young_lightskinned_male_diffuse"), ("woman", "young_caucasian_female/young_lightskinned_female_diffuse")):
        a = shrink(pixels(ASSETS / f"skins/{skin}.png"), 1024)[..., :3]
        face = a[int(1024 * .3):int(1024 * .75), int(1024 * .75):int(1024 * .97)].reshape(-1, 3)
        save(a / np.median(face, 0) * .8, f"skin-{who}", 88)
    suit = ASSETS / "clothes/male_casualsuit03"
    save(shrink(pixels(suit / "male_casualsuit03_normal.png"), 1024)[..., :3], "cloth-normal", 90)
    shade = shrink(pixels(suit / "male_casualsuit03_ao.png"), 512)[..., :1]
    denim = shrink(pixels(suit / "male_casualsuit03_diffuse.png"), 1024)[..., :3].mean(2, keepdims=True)
    legs = denim[600:, :800]
    denim = np.clip(denim / np.median(legs[legs > .2]) * .5, 0, 1)
    shade = np.repeat(np.repeat(shade, 2, 0), 2, 1)
    save(np.concatenate([np.clip(shade * 1.05, .35, 1), denim, np.zeros_like(denim)], 2), "cloth", 84)
    for name, asset in {**HAIR, "tail": "ponytail01"}.items():
        a = pixels(next((ASSETS / f"hair/{asset}").glob("*_diffuse.png")))
        light, cover = a[..., :3].mean(2), a[..., 3]
        # Even out the dye: only the strands are wanted.
        size = 128
        tile = lambda v: v.reshape(size, 2048 // size, size, 2048 // size).mean((1, 3))
        broad = tile(light * cover) / np.maximum(tile(cover), .02)
        broad = np.where(tile(cover) > .05, broad, np.median(light[cover > .7]))
        at = np.clip((np.arange(2048) + .5) / 2048 * size - .5, 0, size - 1.001)
        i, f = at.astype(int), at % 1
        rows = broad[i] * (1 - f)[:, None] + broad[i + 1] * f[:, None]
        light = light / np.maximum(rows[:, i] * (1 - f) + rows[:, i + 1] * f, .02) * .5
        light = .5 + (light - .5) * .85
        a = shrink(np.stack([light * cover, light * cover, light * cover, cover], 2), 1024 if name in ("long", "tail") else 1024)
        a[..., :3] = np.where(a[..., 3:] > .02, a[..., :3] / np.maximum(a[..., 3:], .02), .4)
        save(a, f"hair-{name}", 80)
    for name, path in (("brows-man", "eyebrows/eyebrow001/eyebrow001"), ("brows-woman", "eyebrows/eyebrow010/eyebrow010"), ("lashes-man", "eyelashes/eyelashes01/eyelashes01"),
                       ("lashes-woman", "eyelashes/eyelashes02/eyelashes02"), ("eyes", "eyes/materials/brown_eye"), 
                       ("shoes", "clothes/shoes01/shoes01_diffuse"), ("trainers", "clothes/shoes05/shoes05_diffuse")):
        a = shrink(pixels(ASSETS / f"{path}.png"), 512)
        if name == "shoes":  # leather of any colour
            grey = a[..., :3].mean(2)
            a[..., :3] = np.clip(grey / np.median(grey[a[..., 3] > .5]) * .5, 0, 1)[..., None]
        save(a, name, 84)
    save(sindhi(), "sindhi", 90)


def sindhi():
    """One fourteenth of the way round a Sindhi topi: mirror work and stitching in bands."""
    h, w = 256, 128
    v, u = np.meshgrid((np.arange(h) + .5) / h, np.abs((np.arange(w) + .5) / w * 2 - 1), indexing="ij")
    red, cream, black, gold = (np.array(c) / 255 for c in ((166, 24, 36), (240, 232, 210), (28, 26, 30), (222, 164, 44)))
    out = np.ones((h, w, 3)) * red
    for lo, hi, colour in ((0, .06, black), (.06, .085, gold), (.3, .325, cream), (.325, .345, black), (.72, .745, cream), (.745, .765, black), (.9, .93, gold), (.93, 1, black)):
        out[(v >= lo) & (v < hi)] = colour
    for low, high, size in ((.085, .3, 1), (.345, .72, 1.25), (.765, .9, .75)):
        y = np.abs((v - (low + high) / 2) / ((high - low) / 2))
        d = u + y
        for edge, colour in ((.98, black), (.86, cream), (.66, red), (.5, gold), (.34, black)):
            out[(d < edge) & (v >= low) & (v < high)] = colour
        out[(np.hypot(u, y * size) < .2) & (v >= low) & (v < high)] = [.9, .93, .96]
    return out.astype(np.float32)


# --- all of it --------------------------------------------------------------------------------

def main():
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    who = [a for a in args if a in ("man", "woman")] or ["man", "woman"]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.render.fps = 30
    if "--no-textures" not in args:
        textures()
    if "--textures" in args:
        return
    for i, name in enumerate(who):
        person = Person(name).dress()
        rig = skeleton(person)
        obs = {part: to_blender(f"{name}-{part}", m, person.bones, rig) for part, m in person.parts.items()}
        material = bpy.data.materials.new(name)
        for ob in obs.values():
            ob.data.materials.append(material)
        animate(person, rig)
        rig["soles"] = person.soles
        rig["eyes"] = float(person.eye[2])
        for other in scene.objects:
            other.select_set(other == rig or other.parent == rig)
        bpy.ops.export_scene.gltf(
            filepath=str(ROOT / f"public/models/{name}.glb"), export_format="GLB", use_selection=True, export_yup=True, export_extras=True,
            export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_materials="PLACEHOLDER", export_animations=True,
            export_animation_mode="NLA_TRACKS", export_force_sampling=True, export_optimize_animation_size=False, export_anim_single_armature=True,
            export_skins=True, export_def_bones=False)
        print(name, "points", sum(len(m.p) for m in person.parts.values()), {k: len(m.p) for k, m in person.parts.items()}, person.soles)
        rig.location.x = i * 1.4
    if "--no-blend" not in args:
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/person.blend"), compress=True)


if __name__ == "__main__":
    main()
