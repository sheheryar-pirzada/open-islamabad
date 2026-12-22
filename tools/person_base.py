"""The MakeHuman body, its skeleton and what is fitted to it, read straight from the files in data/people.

Everything read here is CC0. tools/build_person.py dresses and moves it. A body comes out facing +y,
which is -z in the game, standing on the ground, in metres.
"""
import gzip
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
BASE, ASSETS = ROOT / "data/people/base", ROOT / "data/people/assets"
BODY = 13380  # vertices of skin; the rest are helpers, for clothes and joints


def turned(points):
    """From MakeHuman's axes and decimetres."""
    p = np.asarray(points, float)
    return np.stack([-p[..., 0], p[..., 2], p[..., 1]], -1) * .1


def read_obj(path):
    points, uv, faces, corners, groups, group = [], [], [], [], [], ""
    for line in open(path, encoding="utf-8"):
        kind, *rest = line.split() or [""]
        if kind == "v":
            points.append([float(v) for v in rest[:3]])
        elif kind == "vt":
            uv.append([float(v) for v in rest[:2]])
        elif kind == "g":
            group = rest[0] if rest else ""
        elif kind == "f":
            pairs = [(it.split("/") + [""])[:2] for it in rest]
            face, corner = [int(a) - 1 for a, _ in pairs], [int(b) - 1 if b else 0 for _, b in pairs]
            # Triangles are often written as quads with the last corner twice.
            keep = [i for i, v in enumerate(face) if v not in face[:i]]
            faces.append([face[i] for i in keep])
            corners.append([corner[i] for i in keep])
            groups.append(group)
    return np.array(points), np.array(uv or [[0, 0]]), faces, corners, groups


def target(points, name, amount):
    if not amount:
        return
    for line in gzip.open(BASE / f"targets/{name}.target.gz", "rt"):
        if line[0] not in "#\"\n":
            i, x, y, z = line.split()
            points[int(i)] += np.array([float(x), float(y), float(z)]) * amount


class Body:
    """A person's shape. `mix` is how much of each of MakeHuman's peoples, and `shape` any more targets."""

    def __init__(self, sex, mix, muscle, weight, shape):
        self.points, self.uv, self.faces, self.corners, self.groups = read_obj(BASE / "3dobjs/base.obj")
        p = self.points
        for people, amount in mix.items():
            target(p, f"macrodetails/{people}-{sex}-young", amount)
        for m, a in (("average", 1 - muscle), ("max", muscle)):
            for w, b in ((("average", 1 - weight), ("max", weight)) if weight >= 0 else (("average", 1 + weight), ("min", -weight))):
                target(p, f"macrodetails/universal-{sex}-young-{m}muscle-{w}weight", a * b)
        for name, amount in shape.items():
            for it in ([name.replace("/*-", "/l-"), name.replace("/*-", "/r-")] if "*" in name else [name]):
                target(p, it, amount)
        self.cubes = {}
        for face, group in zip(self.faces, self.groups):
            if group.startswith("joint-"):
                self.cubes.setdefault(group, set()).update(face)
        self.floor = p[list(self.cubes["joint-ground"])].mean(0)[1]
        p[:, 1] -= self.floor
        self.placed = turned(p)

    def joint(self, name):
        return self.placed[sorted(self.cubes[name])].mean(0)

    def bones(self):
        """Name: parent, head and tail, parents first."""
        rig = json.loads((BASE / "rigs/standard/rig.game_engine.json").read_text())
        rig.pop("Root")
        out = {}
        while rig:
            for name, bone in list(rig.items()):
                parent = bone["parent"] if bone["parent"] != "Root" else None
                if parent is None or parent in out:
                    out[name] = (parent, self.joint(bone["head"]["cube_name"]), self.joint(bone["tail"]["cube_name"]))
                    del rig[name]
        return out

    def weights(self):
        """Vertices by bones, and the names of the bones."""
        raw = json.loads((BASE / "rigs/standard/weights.game_engine.json").read_text())["weights"]
        names = [name for name in self.bones()]
        out = np.zeros((len(self.points), len(names)))
        for name, pairs in raw.items():
            if name in names:
                for i, w in pairs:
                    out[i, names.index(name)] = w
        total = out.sum(1, keepdims=True)
        return out / np.where(total > 0, total, 1), names

    def fit(self, path):
        """Something made for this body: points, texture coordinates, faces and corners, and the skin each point follows."""
        path = Path(path)
        _, uv, faces, corners, _ = read_obj(next(path.parent.glob("*.obj")))
        scale, spots, on = np.ones(3), [], False
        for line in open(path, encoding="utf-8"):
            word = line.split()
            if not word or word[0].startswith("#"):
                continue
            if word[0] in ("x_scale", "y_scale", "z_scale"):
                k = "xyz".index(word[0][0])
                scale[k] = abs(self.points[int(word[1])][k] - self.points[int(word[2])][k]) / float(word[3])
            elif word[0] == "verts":
                on = True
            elif on:
                if not word[0].isdigit():
                    if spots:
                        break
                    continue
                n = [float(w) for w in word]
                spots.append(n if len(n) == 9 else [n[0], n[0], n[0], 1, 0, 0, 0, 0, 0])
        spots = np.array(spots)
        index, w, off = spots[:, :3].astype(int), spots[:, 3:6], spots[:, 6:]
        points = (self.points[index] * w[..., None]).sum(1) + off * scale
        return turned(points), uv, faces, corners, (index, w)


SEXES = {
    "man": dict(sex="male", mix={"caucasian": .62, "asian": .13, "african": .25}, muscle=.32, weight=.05,
                shape={"mouth/mouth-angles-up": .45, "eyebrows/eyebrows-angle-up": .15, "eyebrows/eyebrows-trans-up": .25, "head/head-oval": .2,
                       "nose/nose-hump-incr": .25, "eyes/*-eye-scale-incr": .15, "neck/neck-scale-horiz-decr": .15}),
    "woman": dict(sex="female", mix={"caucasian": .62, "asian": .2, "african": .18}, muscle=.05, weight=-.05,
                  shape={"mouth/mouth-angles-up": .5, "eyebrows/eyebrows-trans-up": .55, "eyebrows/eyebrows-angle-up": .3, "head/head-oval": .5,
                         "chin/chin-width-decr": .45, "chin/chin-bones-decr": .35, "nose/nose-scale-horiz-decr": .35, "nose/nose-volume-decr": .3,
                         "eyes/*-eye-scale-incr": .4, "mouth/mouth-upperlip-volume-incr": .35, "mouth/mouth-lowerlip-volume-incr": .3,
                         "neck/neck-scale-horiz-decr": .3, "neck/neck-scale-depth-decr": .2}),
}


def body(name):
    return Body(**SEXES[name])
