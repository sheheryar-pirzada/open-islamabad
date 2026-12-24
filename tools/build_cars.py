"""Model the cars seen most in Islamabad in Blender: a low saloon, a taller one and a small hatchback.

    npm run cars

Writes art/blender/cars.blend, to look at or adjust, and public/models/cars.glb for the game.

They follow a 2016 to 2021 Honda Civic, a 2017 onwards Toyota Corolla and a 2019 onwards Suzuki Alto,
without any maker's name, badge or real number. The numbers were measured from openly licensed photos on
Wikimedia Commons: published wheelbases and tyre sizes give where each photo was taken from, and lines
seen in photos from in front and from behind then give places in metres.

Names in the .glb: <saloon|family|hatch>-body, -glass, -driver (with the steering wheel), -far (all
of it, simply, for a distance) and -wheel, whose outer face points to +x. There is also saloon-helm,
the steering wheel alone, for the player's own car. Cars face +y here, which is -z in the game, and stand on the
ground. Paint is left white, with the second texture coordinate 1, for the game to colour. (It is 0 in the .glb, which
counts from the other end.)
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from build_taxi import PALETTE, bake, box, lathe, material, pipe, prism, rounded, srgb, thing, writing  # noqa: E402
from car_form import Form  # noqa: E402

PALETTE.update({
    "alloy": ("#aeb2b6", .9), "gloss": ("#0d0e10", .95), "clear": ("#dfe5e8", 1), "deep": ("#6d0d12", .95),
    "bright": ("#c81a1f", .9), "smoke": ("#5d6166", 1), "graphite": ("#2b2d30", .8), "disc": ("#8d8f90", .5),
    "gap": ("#3a3c40", .1),  # between panels: not black, or it would look drawn on from a distance
    "cover": ("#b9c4c9", 1, .22),  # over the lamps
    "lining": ("#a9a397", .05), "seat": ("#4c4a47", .05), "dash": ("#35363a", .12),
})
WHITE = {"paint": "#ffffff", "panel": "#ffffff"}  # a panel is paint at the bottom of a hollow
FACES, FAR = 13000, 700  # triangles in the bare body, close to and for a distance

# Sizes in metres, also in src/traffic.ts. The curves are explained in car_form.py.
CARS = {
    "saloon": dict(
        long=4.63, wide=1.8, front=1.385, rear=-1.315, track=.775, radius=.322, arch=.372, floor=.19,
        plan=[(2.3, .86), (1.7, .885), (1.0, .88), (0, .888), (-.9, .896), (-1.6, .89), (-2.0, .87), (-2.3, .84)],
        edge=[(2.3, .66), (2.1, .705), (1.9, .77), (1.6, .848), (1.3, .91), (1.0, .95), (.6, .965), (-.25, .995), (-1.09, 1.03), (-1.47, 1.075), (-1.9, 1.07), (-2.25, 1.035)],
        deck=[(2.3, .69), (2.2, .735), (2.05, .797), (1.8, .88), (1.5, .95), (1.15, .99), (.9, .97), (-1.5, 1.0), (-1.87, 1.105), (-2.05, 1.078), (-2.2, 1.065), (-2.3, 1.05)],
        roof=[(1.6, .75), (1.16, .985), (.9, 1.105), (.6, 1.24), (.33, 1.345), (.1, 1.393), (-.2, 1.416), (-.6, 1.41), (-1.0, 1.38), (-1.21, 1.348), (-1.5, 1.253), (-1.87, 1.118), (-2.1, 1.04), (-2.3, .95)],
        base=[(1.3, .62), (.95, .705), (.6, .76), (0, .79), (-.25, .787), (-.8, .768), (-1.09, .745), (-1.47, .7), (-1.9, .62), (-2.2, .54)],
        sweep=[(1.1, .42), (.3, .18), (0, 0), (-.9, 0), (-1.2, -.12), (-1.9, 0)], crown=.045, lean=.5, belly=.012,
        section=[(.205, -.05, 0), (.265, -.022, 0), (.31, -.04, -.004),
                 ([(1.2, .36), (.75, .385), (-.2, .46), (-.8, .525), (-1.2, .56)], [(1.1, -.022), (.75, -.008), (-.8, -.004), (-1.1, -.012)], .004), (.68, 0, 0),
                 ([(2, .64), (1.6, .68), (.93, .715), (-.2, .795), (-1.1, .875), (-1.6, .9), (-2.1, .88)], [(1.2, 0), (.9, -.012), (-1.1, -.014), (-1.7, -.004)], 0),
                 ([(2, .70), (1.6, .745), (.93, .78), (-.2, .86), (-1.1, .94), (-1.6, .962), (-2.1, .945)], .002, .022),
                 ([(2.1, .76), (1.6, .86), (1.0, .95), (-.25, .998), (-1.09, 1.035), (-1.47, 1.08), (-2.2, 1.06)], [(2, -.05), (1.5, -.09), (-.9, -.098), (-1.5, -.11), (-2.0, -.1)], 0)],
        soft=.005, flare=(.474, .045, .013), fall=2.4, power=([(1.0, .62), (2.1, .40)], .011),
        shoulder=.05, rail=.07, blend=[(.9, .03), (-.8, .03), (-1.4, .09), (-2.0, .12)], corner=(.05, .04),
        nose=[(.18, 2.2), (.25, 2.265), (.45, 2.3), (.55, 2.315), (.65, 2.275), (.74, 2.17), (.8, 2.06), (.9, 1.9)], bow=(.48, 3.2, .55, 3.4),
        tail=[(.18, -2.2), (.3, -2.27), (.42, -2.3), (.62, -2.315), (.69, -2.285), (.8, -2.25), (.93, -2.265), (1.02, -2.285), (1.07, -2.27)],
        dents=[(-1, .2, 1, .28, .625, 0, .015, .012)],
        square=.5, under=[(2.3, .2), (1.7, .19), (-1.1, .19), (-1.6, .27), (-2.3, .315)],
        room=(-1.86, 1.12, .92), spine=(-1.25, 1.25), low=.34,
        windows=[[(-.205, 1.001), (.745, .966), (.60, 1.09), (.41, 1.2), (.125, 1.30), (-.27, 1.343)],
                 [(-.295, 1.004), (-.365, 1.342), (-.72, 1.32), (-1.0, 1.258), (-1.06, 1.236), (-1.045, 1.036)],
                 [(-1.09, 1.042), (-1.11, 1.222), (-1.43, 1.108), (-1.35, 1.078)]],
        screen=[(0, 1.0), (.30, .997), (.476, .988), (.60, .978), (.655, .99), (.677, 1.04), (.632, 1.169), (.569, 1.31), (.3, 1.328), (0, 1.335)],
        back=[(0, 1.128), (.522, 1.124), (.517, 1.318), (.3, 1.333), (0, 1.338)], plate="ISB 1973",
        mirror=((.985, .705, 1.005), (.235, .145, .135)), handles=[(-.054, .853), (-1.046, .93)], flap=(-1.62, .84),
        seams=[[(.905, .945), (.927, .88), (.933, .8), (.93, .5), (.905, .36), (.875, .296)],
               [(.885, .29), (.75, .287), (.3, .30), (-.223, .315), (-.70, .33), (-.80, .378), (-.90, .5), (-1.045, .70), (-1.19, .87), (-1.232, .945), (-1.18, 1.0), (-1.08, 1.03)],
               [(-.25, .995), (-.222, .9), (-.214, .8), (-.202, .5), (-.21, .4), (-.223, .315)]],
        bonnet=[(.63, .985), (.67, 1.05), (.745, 1.16), (.80, 1.30), (.822, 1.45), (.826, 1.62), (.815, 1.72)]),
    "family": dict(
        long=4.62, wide=1.775, front=1.38, rear=-1.32, track=.76, radius=.317, arch=.385, floor=.2,
        plan=[(2.3, .85), (1.7, .872), (1.0, .874), (0, .884), (-.9, .885), (-1.6, .875), (-2.0, .85), (-2.3, .82)],
        edge=[(2.3, .67), (2.1, .73), (1.85, .81), (1.6, .872), (1.3, .926), (1.0, .96), (.6, .985), (-.2, 1.028), (-.9, 1.06), (-1.3, 1.088), (-1.7, 1.085), (-2.1, 1.05), (-2.3, 1.02)],
        deck=[(2.32, .72), (2.2, .785), (1.95, .876), (1.6, .955), (1.28, .997), (1.0, .98), (-1.4, 1.0), (-1.86, 1.118), (-2.05, 1.098), (-2.2, 1.085), (-2.3, 1.06)],
        roof=[(1.7, .78), (1.28, .995), (1.0, 1.135), (.75, 1.255), (.5, 1.362), (.25, 1.425), (0, 1.453), (-.3, 1.465), (-.7, 1.457), (-1.0, 1.43), (-1.204, 1.398), (-1.5, 1.283), (-1.857, 1.12), (-2.1, 1.02), (-2.3, .93)],
        base=[(1.4, .60), (1.1, .69), (.8, .742), (.3, .765), (-.2, .762), (-.9, .75), (-1.3, .735), (-1.8, .68), (-2.2, .6)],
        sweep=[(1.2, .42), (.45, .22), (.1, 0), (-.9, 0), (-1.2, -.15), (-1.9, -.1)], crown=.05, lean=.52, belly=.014,
        section=[(.225, -.05, 0), (.255, -.025, 0), (.3, -.035, 0),
                 ([(1.0, .32), (.6, .335), (-.2, .385), (-.8, .435), (-1.2, .45)], [(1.0, -.02), (.6, -.01), (-.8, -.006), (-1.1, -.014)], .004), (.66, 0, 0),
                 ([(2, .68), (1.0, .755), (-.1, .825), (-1.1, .88), (-1.8, .9)], [(1.6, -.002), (.9, -.007), (-1.1, -.008), (-1.7, -.002)], 0),
                 ([(2, .74), (1.0, .82), (-.1, .89), (-1.1, .945), (-1.8, .965)], .001, .024),
                 ([(2.1, .80), (1.6, .88), (1.0, .957), (-.2, 1.032), (-.9, 1.066), (-1.3, 1.095), (-2.2, 1.07)], [(2, -.05), (1.5, -.085), (-.9, -.098), (-1.5, -.105), (-2.0, -.1)], 0)],
        soft=.011, flare=(.475, .1, .012), fall=2.4, power=([(1.0, .60), (2.1, .42)], .006),
        shoulder=.07, rail=.075, blend=[(.9, .03), (-.8, .03), (-1.3, .10), (-2.0, .14)], corner=(.06, .07),
        nose=[(.18, 2.2), (.26, 2.275), (.42, 2.31), (.55, 2.305), (.66, 2.285), (.73, 2.25), (.8, 2.12), (.9, 1.95)], bow=(.42, 2.6, .5, 3.2),
        tail=[(.2, -2.2), (.3, -2.275), (.45, -2.31), (.6, -2.29), (.68, -2.262), (.84, -2.25), (.95, -2.268), (1.05, -2.275), (1.1, -2.25)],
        dents=[(-1, 0, .30, .72, .90, .2, .035, .018), (-1, 0, .60, .315, .40, 0, .02, .014), (1, .0, .60, .30, .535, .1, .012, .012)],
        square=.5, under=[(2.3, .225), (1.7, .21), (-1.1, .215), (-1.6, .275), (-2.3, .3)],
        room=(-1.85, 1.24, .93), spine=(-1.25, 1.25), low=.35,
        windows=[[(-.165, 1.035), (.96, .972), (.64, 1.17), (.36, 1.288), (.13, 1.345), (-.19, 1.378)],
                 [(-.255, 1.042), (-.30, 1.382), (-.66, 1.368), (-.86, 1.32), (-.845, 1.072)],
                 [(-.885, 1.078), (-.90, 1.308), (-.98, 1.278), (-1.185, 1.142)]],
        screen=[(0, 1.01), (.4, 1.01), (.536, 1.018), (.59, 1.061), (.565, 1.163), (.47, 1.35), (0, 1.368)],
        back=[(0, 1.132), (.604, 1.132), (.453, 1.388), (.2, 1.4), (0, 1.402)], plate="ISB 1966",
        mirror=((.965, .80, 1.045), (.235, .145, .14)), handles=[(.013, .888), (-1.033, .947)], flap=(-1.58, .87),
        seams=[[(1.0, .955), (.985, .88), (.977, .8), (.955, .5), (.93, .36), (.885, .289)],
               [(.90, .289), (.4, .29), (-.158, .294), (-.76, .303), (-.86, .345), (-.94, .5), (-1.08, .69), (-1.2, .83), (-1.232, .93), (-1.222, 1.03), (-1.205, 1.125)],
               [(-.21, 1.03), (-.155, .92), (-.136, .8), (-.136, .5), (-.158, .294)]],
        bonnet=[(.60, 1.13), (.655, 1.20), (.715, 1.30), (.745, 1.40), (.745, 1.56)]),
    "hatch": dict(
        long=3.395, wide=1.475, front=1.15, rear=-1.31, track=.648, radius=.281, arch=.325, floor=.2,
        plan=[(1.7, .72), (1.2, .732), (0, .737), (-1.2, .735), (-1.7, .715)],
        edge=[(1.7, .74), (1.55, .815), (1.3, .895), (1.0, .95), (.75, .972), (-.2, 1.008), (-.8, 1.035), (-1.2, 1.05), (-1.7, 1.05)],
        deck=[(1.7, .74), (1.6, .825), (1.45, .905), (1.2, .963), (.92, .995), (.6, .98), (-1.7, 1.0)],
        roof=[(1.35, .72), (.93, .995), (.7, 1.15), (.45, 1.302), (.2, 1.4), (0, 1.443), (-.3, 1.468), (-.7, 1.475), (-1.1, 1.462), (-1.35, 1.438), (-1.7, 1.395)],
        base=[(1.0, .62), (.75, .662), (.3, .682), (-.3, .686), (-1.0, .68), (-1.3, .672), (-1.7, .64)],
        sweep=[(.9, .30), (.2, .15), (0, 0), (-1.7, 0)], crown=.035, lean=.29, belly=.012,
        section=[(.225, -.035, 0), (.25, -.014, 0), (.285, -.026, 0), ([(.8, .385), (-1.0, .405)], [(.95, -.01), (.7, -.001), (-.9, -.001), (-1.1, -.01)], .003), (.66, 0, .001),
                 ([(1.4, .80), (.7, .90), (-1.4, .95)], -.007, .012),
                 ([(1.6, .82), (1.3, .885), (.75, .97), (-.2, 1.012), (-.8, 1.038), (-1.7, 1.055)], [(1.4, -.04), (.7, -.05), (-1.6, -.05)], 0)],
        soft=.006, flare=(.442, .03, .011), fall=2.6, power=([(.9, .58), (1.7, .5)], .006),
        shoulder=.055, rail=.07, blend=[(.7, .02), (-.7, .02), (-1.1, .07), (-1.6, .08)], corner=(.07, .05),
        nose=[(.2, 1.61), (.3, 1.668), (.45, 1.695), (.6, 1.69), (.7, 1.672), (.77, 1.635), (.83, 1.55), (.9, 1.45)], bow=(.30, 3.0, .2, 3.4),
        tail=[(.2, -1.63), (.28, -1.68), (.45, -1.695), (.6, -1.695), (.64, -1.672), (.77, -1.683), (.9, -1.678), (.99, -1.63), (1.04, -1.585), (1.2, -1.487), (1.4, -1.35), (1.47, -1.29)],
        dents=[],
        square=.85, under=[(1.7, .22), (1.4, .2), (-1.0, .2), (-1.5, .235), (-1.7, .25)],
        room=(-1.52, .9, .9), spine=(-1.0, .95), low=.35,
        windows=[[(-.2, 1.018), (.70, .994), (.62, 1.085), (.46, 1.2), (.28, 1.29), (0, 1.352), (-.25, 1.372)],
                 [(-.385, 1.028), (-.385, 1.372), (-.97, 1.362), (-1.07, 1.30), (-1.11, 1.21), (-.82, 1.055), (-.76, 1.042)]],
        screen=[(0, 1.008), (.45, 1.004), (.585, .998), (.598, 1.02), (.515, 1.338), (0, 1.362)],
        back=[(0, 1.046), (.424, 1.052), (.475, 1.074), (.488, 1.215), (.492, 1.335), (.434, 1.372), (0, 1.39)], plate="ISB 786",
        mirror=((.83, .60, 1.075), (.19, .13, .15)), handles=[(-.08, .87), (-1.06, .93)], flap=(-1.40, .878),
        seams=[[(.70, .975), (.79, .87), (.825, .75), (.825, .6), (.805, .45), (.77, .345), (.70, .284)],
               [(.72, .284), (-.315, .287), (-.90, .298), (-.932, .4), (-.985, .53), (-1.11, .63), (-1.155, .70), (-1.27, .95), (-1.27, 1.06), (-1.22, 1.2), (-1.1, 1.35), (-1.0, 1.395)],
               [(-.345, 1.01), (-.30, .91), (-.262, .75), (-.288, .5), (-.245, .388), (-.315, .287)]],
        frames=[[(-.345, 1.01), (-.318, 1.1), (-.32, 1.25), (-.335, 1.405)],
                [(-1.0, 1.395), (-.7, 1.408), (-.33, 1.403), (0, 1.385), (.3, 1.322), (.49, 1.230), (.65, 1.11), (.745, 1.003)]],
        surround=[(25, .728), (29.5, .772), (34, .800), (38.5, .813), (41.4, .810), (43, .790), (42.9, .70), (42, .612), (38.4, .585), (31.6, .593), (26.4, .611), (24.4, .640), (24.2, .689), (25, .728)],
        bonnet=[(.63, .93), (.66, 1.03), (.685, 1.17), (.675, 1.34), (.64, 1.46), (.615, 1.505)]),
}
# Outlines of the lamps, by degrees round the corner and height.
LENS = {
    "saloon": [(67, .747), (52.8, .729), (41.1, .698), (34.6, .656), (35.6, .612), (43, .614), (52.1, .638), (58.9, .668), (64.3, .711)],
    "family": [(76, .878), (62, .845), (48.7, .808), (35, .782), (25.6, .763), (24.4, .736), (21.8, .674), (30.7, .662), (32.8, .656), (43, .664), (53.2, .687), (61.9, .766), (71.5, .838)],
    "hatch": [(27.2, .737), (33.6, .777), (38.6, .790), (41, .785), (41.7, .757), (41.6, .690), (40.8, .624), (38.4, .607), (33.9, .613), (29.4, .626), (27, .642), (26.8, .690)],
}
LAMP = [(17.5, .935), (24.3, .990), (42.2, 1.016), (54, 1.018), (60.7, .990), (55.9, .912), (48, .839), (37.4, .861), (21.5, .859)]
LAMP_LOW = [(14.6, .541), (32, .541), (32.7, .463), (16.5, .454)]
SLOTS = (13.7, 15.9, 18.1, 20.3)
# For a distance: the lamps in front and behind, what is dark in front, and the height of the number plate.
FAR_FACE = {
    "saloon": ([[(66, .75), (35, .69), (35, .62), (58, .66)]], [[(26, 1.04), (46, 1.03), (61, .95), (54, .82), (31, .75), (40, .95)]],
               [[(0, .55), (26, .58), (34, .64), (34, .73), (0, .74)], [(0, .27), (47, .29), (54, .34), (50, .46), (0, .39)]], .775),
    "family": ([[(74, .87), (48, .80), (25, .755), (23, .68), (53, .69)]], [[(18, .935), (25, .99), (54, 1.01), (60, .98), (48, .84), (22, .86)]],
               [[(0, .63), (22, .675), (24, .73), (0, .70)], [(0, .28), (53, .31), (50, .45), (0, .42)]], .815),
    "hatch": ([[(27, .735), (39, .785), (41.5, .75), (40.5, .62), (27, .64)]], [[(15, .54), (32, .54), (32.5, .465), (16.5, .455)]],
              [[(0, .29), (23, .29), (23, .475), (0, .475)]], .395),
}
# How each looks in the .blend, and in previews.
SHOWN = {"saloon": "#e9eaea", "family": "#8f1520", "hatch": "#2f6f9f"}


def corners(points, radius, n=4):
    """A flat outline with its corners rounded off."""
    out = []
    for i, p in enumerate(points):
        p, a, b = Vector(p), Vector(points[i - 1]), Vector(points[(i + 1) % len(points)])
        u, v = a - p, b - p
        r = min(radius, u.length * .45, v.length * .45)
        u, v = p + u.normalized() * r, p + v.normalized() * r
        out += [tuple(u * (1 - t) ** 2 + p * 2 * t * (1 - t) + v * t * t) for t in (k / n for k in range(n + 1))]
    return out


def even(points):
    """The whole of an outline or line, given its right half starting from the middle."""
    return [(-a, b) for a, b in reversed(points) if a] + list(points)


def shrunk(outline, by):
    """An outline drawn in all round by a distance."""
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, [*outline[1:], outline[0]]))
    out = []
    for i, p in enumerate(outline):
        p, a, b = Vector(p), Vector(outline[i - 1]), Vector(outline[(i + 1) % len(outline)])
        u, v = (p - a).normalized(), (b - p).normalized()
        n, m = Vector((-u.y, u.x)), Vector((-v.y, v.x))
        way = (n + m).normalized() / max(.5, math.sqrt(max((1 + n.dot(m)) / 2, 0))) * math.copysign(1, area)
        out.append(tuple(p + way * by))
    return out


def filled(outline, holes=()):
    """A flat mesh of triangles inside an outline, but outside any holes, all facing the same way."""
    def within(p, shape):
        hit = False
        for (x0, y0), (x1, y1) in zip(shape, [*shape[1:], shape[0]]):
            if (y0 > p.y) != (y1 > p.y) and p.x < (x1 - x0) * (p.y - y0) / (y1 - y0) + x0:
                hit = not hit
        return hit
    points, edges = [], []
    for shape in (outline, *holes):
        n = len(points)
        points += [Vector(p) for p in shape]
        edges += [(n + i, n + (i + 1) % len(shape)) for i in range(len(shape))]
    verts, _, faces, *_ = delaunay_2d_cdt(points, edges, [], 0, 1e-5)
    bm = bmesh.new()
    made = [bm.verts.new((*v, 0)) for v in verts]
    for f in faces:
        middle = sum((verts[i] for i in f), Vector((0, 0))) / len(f)
        if within(middle, outline) and not any(within(middle, h) for h in holes):
            bm.faces.new([made[i] for i in f])
    for v in made:
        if not v.link_faces:
            bm.verts.remove(v)
    return bm


def dress(ob, normals):
    """Gives something the shading of the exact surface, one normal for each corner of each face."""
    ob.data.shade_smooth()
    ob.data.normals_split_custom_set([tuple(n) for n in normals])
    ob["own"] = 1
    return ob


def egg(at, size, stuff, flat=.3, square=.6, turn=0.0):
    """A rounded lump, like a mirror, cut off flat behind."""
    verts, faces, n, m = [], [], *((8, 12) if max(size) < .2 else (10, 18))
    def power(v):
        return math.copysign(abs(v) ** square, v)
    for i in range(n + 1):
        a = math.pi * i / n
        for k in range(m):
            b = math.tau * k / m
            p = Vector((power(math.cos(a)), power(math.sin(a)) * power(math.cos(b)), power(math.sin(a)) * power(math.sin(b))))
            p = Vector((p.x * size[0] / 2, max(p.y, -flat) * size[1] / 2, p.z * size[2] / 2))
            verts.append(Vector(at) + Matrix.Rotation(turn, 3, "Z") @ p)
    faces = [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for i in range(n) for k in range(m)]
    return thing(verts, faces, stuff)


class Car:
    def __init__(self, name):
        self.name = name
        self.__dict__.update(CARS[name])
        self.end = self.long / 2
        self.form = Form(CARS[name])
        self.solid = self.form.solid(FACES)
        self.solid.data.materials.append(material("paint"))
        self.skin = self.tree(self.solid)
        self.pockets, self.covers = [], []

    @staticmethod
    def tree(ob):
        return BVHTree.FromPolygons([v.co[:] for v in ob.data.vertices], [p.vertices[:] for p in ob.data.polygons])

    # --- things that lie on the body ---

    def cast(self, view, a, b, skin=None):
        """Where a point seen from one side lands on the body, and which way the body faces there."""
        if view in ("nose", "tail"):  # by degrees round the corner, from a point inside
            s = 1 if view == "nose" else -1
            t = math.radians(a)
            start, way = Vector((0, s * (self.end - .9), b)), Vector((math.sin(t), s * math.cos(t), 0))
        else:
            start, way = {"front": (Vector((a, 5, b)), Vector((0, -1, 0))), "rear": (Vector((a, -5, b)), Vector((0, 1, 0))),
                          "side": (Vector((5, a, b)), Vector((-1, 0, 0))), "top": (Vector((a, b, 5)), Vector((0, 0, -1)))}[view]
        hit, normal, _, _ = (skin or self.skin).ray_cast(start, way)
        if hit is None:
            raise ValueError(f"{self.name}: nothing at {view} {a:.2f} {b:.2f}")
        return hit, Vector(self.form.normal([hit])[0])

    def sheet(self, view, outline, skin=None, fine=True):
        """A piece of the surface by its outline as seen from one side: points, the way it faces there, triangles."""
        ends = view in ("nose", "tail")
        unit = math.radians(1) if ends else 1  # so that both ways are about metres
        bm = filled([(a * unit, b) for a, b in outline])
        for axis in (0, 1):
            low, high = min(v.co[axis] for v in bm.verts), max(v.co[axis] for v in bm.verts)
            gap = (.05 if ends else .07) if fine else .25
            count = math.ceil((high - low) / gap)
            for k in range(1, count):
                spot, way = [0, 0, 0], [0, 0, 0]
                spot[axis], way[axis] = low + (high - low) * k / count, 1
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=spot, plane_no=way, dist=.0015)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.verts.index_update()
        spots = [self.cast(view, v.co.x / unit, v.co.y, skin) for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        facing = sum((spots[b][0] - spots[a][0]).cross(spots[c][0] - spots[a][0]).dot(spots[a][1]) for a, b, c in faces)
        if facing < 0:
            faces = [f[::-1] for f in faces]
        return [s[0] for s in spots], [s[1] for s in spots], faces

    @staticmethod
    def rim(faces):
        """The edges round the outside of a sheet."""
        edges = {(f[i], f[(i + 1) % 3]) for f in faces for i in range(3)}
        return [(a, b) for a, b in edges if (b, a) not in edges]

    def patch(self, view, outline, stuff, lift=.003, both=False, skin=None, fine=True, thick=0.0):
        """Lays a piece of something on the surface. A `thick` one has edges."""
        points, normals, faces = self.sheet(view, outline, skin, fine)
        made = []
        for s in (1, -1) if both else (1,):
            turn = Vector((s, 1, 1))
            verts = [(p + n * lift) * turn for p, n in zip(points, normals)]
            sides = [tuple(f)[::s] for f in faces]
            shade = [normals[i] * turn for f in sides for i in f]
            if thick:
                n = len(verts)
                verts += [(p + m * (lift - thick)) * turn for p, m in zip(points, normals)]
                for a, b in self.rim(faces):
                    wall = (a, n + a, n + b, b)[::s]
                    out = (verts[wall[1]] - verts[wall[0]]).cross(verts[wall[2]] - verts[wall[0]]).normalized()
                    sides.append(wall)
                    shade += [(normals[a] * turn * .5 + out).normalized()] * 4
            mesh = bpy.data.meshes.new(stuff)
            mesh.from_pydata(verts, [], sides)
            mesh.materials.append(material(stuff))
            ob = bpy.data.objects.new(stuff, mesh)
            bpy.context.scene.collection.objects.link(ob)
            made.append(dress(ob, shade))
        return made

    def pocket(self, view, outline, deep, stuff, both=False):
        """Hollows out the body behind an outline. Must come before the shell is cut."""
        points, normals, faces = self.sheet(view, outline)
        n = len(points)
        for s in (1, -1) if both else (1,):
            turn = Vector((s, 1, 1))
            verts = [(p + m * .02) * turn for p, m in zip(points, normals)] + [(p - m * deep) * turn for p, m in zip(points, normals)]
            sides = [*faces, *(tuple(n + i for i in reversed(f)) for f in faces), *((a, n + a, n + b, b) for a, b in self.rim(faces))]
            self.pockets.append(thing(verts, sides, stuff))

    def seam(self, view, path, stuff="gap", radius=.0042, both=False, lift=0.0, closed=False, side=1):
        """A line drawn on the surface."""
        path = [Vector(p) for p in path]
        unit = Vector((math.radians(1), 1)) if view in ("nose", "tail") else Vector((1, 1))
        points = []
        for p, q in zip(path, [*path[1:], path[0]] if closed else path[1:]):
            n = max(1, math.ceil(((q - p) * unit).length / (.06 if unit.x == 1 else .035)))
            points += [p + (q - p) * k / n for k in range(n)]
        if not closed:
            points.append(path[-1])
        spots = [self.cast(view, *p) for p in points]
        if not closed:  # leave out what lies on a straight line anyway
            kept = [spots[0]]
            for spot, after in zip(spots[1:], spots[2:]):
                way, reach = after[0] - kept[-1][0], spot[0] - kept[-1][0]
                if (reach - way * (reach.dot(way) / way.length_squared)).length > .0008 or reach.length > .3:
                    kept.append(spot)
            spots = [*kept, spots[-1]]
        sides = (1, -1) if both else (side,)
        if radius >= .005:
            return [pipe([(hit + normal * lift) * Vector((s, 1, 1)) for hit, normal in spots], radius, stuff, 6, closed) for s in sides]
        # A gap between panels is only a dark ribbon.
        n, made = len(spots), []
        verts, shade = [], []
        for i, (hit, normal) in enumerate(spots):
            before, after = (spots[i - 1][0], spots[(i + 1) % n][0]) if closed else (spots[max(i - 1, 0)][0], spots[min(i + 1, n - 1)][0])
            across = normal.cross(after - before).normalized() * radius
            verts += [hit + normal * (lift + .0026) + across, hit + normal * (lift + .0026) - across]
            shade += [normal, normal]
        faces = [(i * 2, i * 2 + 1, (i + 1) % n * 2 + 1, (i + 1) % n * 2) for i in range(n if closed else n - 1)]
        for s in sides:
            turn = Vector((s, 1, 1))
            ob = thing([v * turn for v in verts], [f[::s] for f in faces], stuff)
            made.append(dress(ob, [shade[i] * turn for f in faces for i in f[::s]]))
        return made

    def smooth(self, points, n=5):
        """More points along a line, so that it bends rather than turns."""
        p = [Vector(points[0]), *map(Vector, points), Vector(points[-1])]
        out = []
        for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
            out += [tuple(((b * 2) + (c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t + (b * 3 - a - c * 3 + d) * t ** 3) / 2) for t in (k / n for k in range(n))]
        return [*out, tuple(points[-1])]

    def bowl(self, view, a, b, radius, deep, lift, stuff="chrome", bulb=.4, both=False):
        """A round reflector with its bulb, looking ahead."""
        hit, normal = self.cast(view, a, b)
        way = (normal + Vector((0, 3 if view == "nose" else -3, 0))).normalized()
        out = []
        for s in (1, -1) if both else (1,):
            made = [lathe([(radius, 0), (radius * .82, -deep * .4), (radius * .5, -deep * .8), (.003, -deep)], stuff, 20, axis="Z", ring=True),
                    lathe([(radius * 1.06, -.006), (radius * 1.06, .003), (radius * .97, .003), (radius * .97, -.004)], stuff, 20, axis="Z", ring=True)]
            if bulb:
                made.append(lathe([(radius * bulb * .9, -deep), (radius * bulb, -deep * .45), (radius * bulb * .7, -deep * .15), (.002, 0)], "lamp", 12, axis="Z"))
            turn = Vector((s, 1, 1))
            for ob in made:
                ob.data.transform(Matrix.Translation((hit + normal * lift) * turn) @ (way * turn).to_track_quat("Z", "Y").to_matrix().to_4x4())
            out += made
        return out

    # --- the shell ---

    @staticmethod
    def pane(points, grow=0.0):
        """The outline of a windscreen or rear window."""
        return shrunk(corners(even(points), .05, 3), -grow)

    def window(self, w, grow=0.0):
        return shrunk(corners(w, .022, 3), -grow)

    def shell(self):
        f, (y0, y1, _) = self.form, self.room
        cutters = [f.mesh(f.hollow, (y0 + .45, y1 - .4), .95, .03, 2600)]
        for w in map(self.window, self.windows):
            cutters.append(prism([(-2, y, z) for y, z in w], [(2, y, z) for y, z in w], "inside"))
        for pane, y in ((self.screen, 3), (self.back, -3)):
            pane, reach = self.pane(pane), -.1 if y > 0 else self.room[0] + .75
            cutters.append(prism([(x, y, z) for x, z in pane], [(x, reach, z) for x, z in pane], "inside"))
        for y in (self.front, self.rear):
            for s in (-1, 1):
                cutters.append(lathe([(self.arch, s * (self.track - .15)), (self.arch, s * 1.2)], "inside", 48, (0, y, self.radius)))
        cutters += self.pockets
        for i, cutter in enumerate(cutters):
            bm = bmesh.new()
            bm.from_mesh(cutter.data)
            if any(not e.is_manifold or not e.is_contiguous for e in bm.edges):
                raise RuntimeError(f"{self.name}: cutter {i} of {len(cutters)} leaks")
            if bm.calc_volume(signed=True) < 0:
                bmesh.ops.reverse_faces(bm, faces=bm.faces)
                bm.to_mesh(cutter.data)
            bm.free()
        slots = ["paint", "inside", "gloss", "trim", "panel"]
        body = self.solid.copy()
        body.data = self.solid.data.copy()
        bpy.context.scene.collection.objects.link(body)
        body.data.materials.clear()
        for name in slots:
            body.data.materials.append(material(name))
        for cutter in cutters:
            stuff = cutter.data.materials[0].name if cutter.data.materials else "inside"
            cutter.data.materials.clear()  # all of them, so that what is cut shows the right one
            for name in slots:
                cutter.data.materials.append(material(name))
            cutter.data.polygons.foreach_set("material_index", [slots.index(stuff)] * len(cutter.data.polygons))
            m = body.modifiers.new("cut", "BOOLEAN")
            m.operation, m.object, m.solver = "DIFFERENCE", cutter, "MANIFOLD"
        done = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        for ob in (body, *cutters):
            bpy.data.objects.remove(ob)
        # A cut that goes wrong can lose the whole body, or cut nothing, without a word.
        whole = sum(p.area for p in self.solid.data.polygons)
        left, cut = (sum(p.area for p in done.polygons if (p.material_index > 0) == i) for i in (0, 1))
        print(f"{self.name}: {left / whole:.0%} of the skin left, {cut:.1f} m2 cut")
        if not .55 < left / whole < .9 or cut < 5:
            raise RuntimeError(f"{self.name}: the cutting failed")
        done.materials.append(material("lining"))  # the ceiling, and the sides down to the windows
        exact = self.form.normal([v.co[:] for v in done.vertices])
        shade = []
        for face in done.polygons:
            if face.material_index == 1 and face.center.z > self.waist(face.center.y) - .05 and self.room[0] < face.center.y < self.room[1]:
                face.material_index = 5
            shade += [exact[v] if face.material_index == 0 else face.normal[:] for v in face.vertices]
        ob = bpy.data.objects.new("shell", done)
        bpy.context.scene.collection.objects.link(ob)
        return dress(ob, shade)

    def waist(self, y):
        return float(self.form.edge_at(y))

    def glass(self):
        out = list(self.covers)
        for w in self.windows:
            out += self.patch("side", self.window(w, .01), "glass", -.007, True)
        for view, pane in (("front", self.screen), ("rear", self.back)):
            out += self.patch(view, self.pane(pane, .01), "glass", -.006)
        return out

    def border(self, view, outline, wide, stuff, lift, both=False):
        """A strip just inside an outline."""
        unit = math.radians(1) if view in ("nose", "tail") else 1
        outline = [(a * unit, b) for a, b in outline]
        inner, out = shrunk(outline, wide), []
        n = len(outline)
        for i in range(n):
            k = (i + 1) % n
            p, q = Vector(outline[i]), Vector(outline[k])
            r, s = Vector(inner[k]), Vector(inner[i])
            for j in range(m := max(1, math.ceil((q - p).length / .08))):
                t, u = j / m, (j + 1) / m
                quad = [p.lerp(q, t), p.lerp(q, u), s.lerp(r, u), s.lerp(r, t)]
                out.append([self.cast(view, c.x / unit, c.y) for c in quad])
        made = []
        for side in (1, -1) if both else (1,):
            turn = Vector((side, 1, 1))
            verts, faces, shade = [], [], []
            for quad in out:
                flat = (quad[1][0] - quad[0][0]).cross(quad[2][0] - quad[0][0]).dot(quad[0][1]) > 0
                quad = quad if flat == (side > 0) else quad[::-1]
                faces.append(tuple(range(len(verts), len(verts) + 4)))
                verts += [(c + m * lift) * turn for c, m in quad]
                shade += [m * turn for _, m in quad]
            mesh = bpy.data.meshes.new(stuff)
            mesh.from_pydata(verts, [], faces)
            mesh.materials.append(material(stuff))
            ob = bpy.data.objects.new(stuff, mesh)
            bpy.context.scene.collection.objects.link(ob)
            made.append(dress(ob, shade))
        return made

    # --- fittings ---

    def common(self):
        out = [self.shell()]
        hatch = self.name == "hatch"
        for w in self.windows:  # rubber round each
            out += self.border("side", self.window(w, .012 if hatch else .002), .024 if hatch else .012, "trim", .0015 if hatch else .0025, True)
        for view, pane in (("front", self.screen), ("rear", self.back)):  # and the black edge of the glass
            out += self.border(view, self.pane(pane, .004), .045, "gloss", -.003)
        if not hatch:  # the saloons' windows are all in one black band
            front, rear, last = self.windows
            band = [*front[1:], *rear[1:-1], *last[1:], last[0], rear[-1], rear[0], front[0]]
            out += self.around("side", shrunk(band, -.014), [self.window(w) for w in self.windows], "gloss", .0015, True)
        # A black strip below the windscreen, and the wipers.
        curve = float(self.form.sweep_at(1.0))
        foot = self.room[1] + .035
        wide = np.linspace(-1, 1, 13) * self.screen[3 if not hatch else 2][0]
        near, far = [(x, foot - curve * x * x) for x in wide], [(x, foot + .055 - curve * x * x) for x in wide]
        out += self.patch("top", near + far[::-1], "trim", .004)
        low = self.screen[0][1]
        for x in (-.52, .02) if not hatch else (-.42, .06):
            out += self.seam("front", [(x + k * .1, low + .026 + .004 * k + .004 * k * (5 - k) * .5) for k in range(6)], "ink", .007, lift=.01)
        # Mirrors: a painted or black shell over a black foot.
        (x, y, z), size = self.mirror
        shade = "trim" if hatch else "paint"
        for s in (-1, 1):
            out.append(egg((s * x, y, z + size[2] * .06), (size[0], size[1], size[2] * .88), shade, .3, .74, s * -.16))
            out.append(egg((s * x, y + .002, z - size[2] * .16), (size[0] * .99, size[1] * .97, size[2] * .70), "gloss", .33, .74, s * -.16))
            glass = rounded(box((0, 0, 0), (size[0] * .82, .006, size[2] * .66), "chrome"), .022, 3)
            out.append(self.turned(glass, (s * x, y - size[1] * .163, z - size[2] * .02), Matrix.Rotation(s * -.16, 4, "Z")))
            root = self.cast("side", y + .02, self.waist(y) + .012)[0].x
            out.append(pipe([(s * (root - .02), y + .02, self.waist(y) + .012), (s * (root + .04), y + .015, z - size[2] * .42), (s * (x - size[0] * .15), y, z - size[2] * .4)], .02, "gloss", 8))
        # Handles, each over a shallow cup.
        for y, z in self.handles:
            for s in (-1, 1):
                hit, normal = self.cast("side", y, z)
                lean = Matrix.Rotation(-s * math.asin(max(min(normal.z, 1), -1)), 4, "Y")
                at = Vector((s * (hit.x + .012), y, z))
                stuff = "trim" if hatch else "paint"
                size = (.02, .145, .036) if hatch else (.024, .19, .028)
                out.append(self.turned(egg((0, 0, 0), size, stuff, 1, .5 if hatch else .7), at, lean))
            cup = [(y + .045 * math.cos(a), z - .012 + .017 * math.sin(a)) for a in (k / 14 * math.tau for k in range(14))]
            out += self.patch("side", cup, "ink", .0015, True)
        for path in self.seams:
            out += self.seam("side", self.smooth(path), both=True)
        y, z = self.flap
        out += self.seam("side", corners([(y - .08, z - .07), (y + .08, z - .07), (y + .08, z + .07), (y - .08, z + .07)], .025), closed=True, side=-1)
        out += self.seam("top", self.smooth(self.bonnet), both=True)
        for y in (self.front, self.rear):  # a rolled edge to the arches
            r = self.arch + .004
            ends = range(-8, 189, 7)
            out += self.seam("side", [(y + r * math.cos(a), self.radius + r * math.sin(a)) for a in map(math.radians, ends) if self.radius + r * math.sin(a) > float(self.form.under_at(y + r * math.cos(a))) + .03],
                             "inside", .0035, True, -.001)
        return out + self.inside()

    @staticmethod
    def turned(ob, at, turn):
        ob.data.transform(Matrix.Translation(at) @ turn)
        return ob

    def plates(self, front, rear, sunk=0.0):
        out = []
        for s, z, back in ((1, front, 0), (-1, rear, sunk)):
            y = self.cast("front" if s > 0 else "rear", 0, z)[0].y + s * (.014 - back)
            out += [box((0, y, z), (.45, .012, .118), "white", .004), box((0, y - s * .004, z), (.468, .012, .136), "ink", .004),
                    writing(self.plate, .088, (0, y + s * .0075, z), (-s, 0, 0), (0, 0, 1), "ink")]
        return out

    def inside(self):
        out = []
        add = out.append
        x, low, seat = self.wide * .215, self.low, .22 if self.name != "hatch" else .13
        lean = Matrix.Rotation(math.radians(16), 4, "X")
        for s in (-x, x):
            add(box((s, seat, low + .12), (.48, .5, .17), "seat", .06))
            add(box((s, seat - .29, low + .42), (.44, .13, .58), "seat", .055, lean))
            for side in (-1, 1):  # sides of the seat
                add(box((s + side * .2, seat - .25, low + .38), (.07, .15, .42), "seat", .03, lean))
            add(box((s, seat - .41, low + .78), (.25, .09, .16), "seat", .04, lean))
            for side in (-.06, .06):
                add(pipe([(s + side, seat - .385, low + .64), (s + side, seat - .405, low + .74)], .006, "steel", 5))
        wide = self.wide - .4
        add(box((0, self.rear + .46, low + .16), (wide, .46, .17), "seat", .05))
        add(box((0, self.rear + .19, low + .44), (wide - .06, .13, .5), "seat", .05, lean))
        for s in (-.36, .36):
            add(box((s, self.rear + .08, low + .74), (.24, .08, .13), "seat", .035, lean))
        dash, top = self.room[1] - .32, self.waist(.8) - .015
        add(box((0, dash, top - .075), (wide + .04, .42, .15), "dash", .05))
        add(box((0, dash - .02, top - .24), (wide, .3, .3), "dash", .05))
        add(box((x, dash - .16, top + .01), (.34, .15, .07), "dash", .03))
        add(box((x, dash - .238, top + .004), (.26, .008, .045), "gloss", .003))
        add(box((0, dash - .19, top + .01), (.24, .035, .14), "gloss", .008, Matrix.Rotation(-.15, 4, "X")))  # the screen
        add(box((0, seat + .22, low + .09), (.2, .75, .16), "dash", .04))
        add(pipe([(0, seat + .3, low + .16), (0, seat + .28, low + .28)], .012, "steel", 6))
        add(egg((0, seat + .28, low + .3), (.045, .05, .06), "ink", 1, 1))
        add(box((0, self.room[1] - .72, float(self.form.roof_at(self.room[1] - .72)) - .13), (.2, .02, .055), "ink", .012))
        return out

    def hub(self):
        return Vector((self.wide * .215, (.22 if self.name != "hatch" else .13) + .32, self.low + .5))

    def helm(self):
        """The steering wheel. The saloon's is placed in src/models.ts too."""
        out = []
        add = out.append
        hub = self.hub()
        wheel = Matrix.Translation(hub) @ Matrix.Rotation(math.radians(64), 4, "X")
        add(pipe([wheel @ Vector((.18 * math.cos(a), .18 * math.sin(a), 0)) for a in (k / 24 * math.tau for k in range(24))], .0135, "ink", 6, True))
        for a in (0, math.pi, -math.pi / 2):
            add(pipe([wheel @ Vector((.04 * math.cos(a), .04 * math.sin(a), -.012)), wheel @ Vector((.17 * math.cos(a), .17 * math.sin(a), 0))], .014, "graphite", 6))
        add(lathe([(.055, -.03), (.058, 0), (.045, .012), (.004, .016)], "ink", 14, axis="Z"))
        out[-1].data.transform(wheel)
        add(pipe([hub, wheel @ Vector((0, 0, -.2))], .02, "ink", 5))
        return out

    def driver(self):
        """On the right."""
        out = []
        add = out.append
        x, low, seat = self.wide * .215, self.low, .22 if self.name != "hatch" else .13
        lean = Matrix.Rotation(math.radians(16), 4, "X")
        tall = float(self.form.roof_at(-.3)) - 1.41  # moves heads up with the roof
        hub, y = self.hub(), seat - .14
        add(box((x, y, low + .42), (.38, .22, .48), "cloth", .08, lean))
        neck = low + .67 + tall * .3
        add(lathe([(.05, -.05), (.05, .06)], "skin", 8, (x, y - .05, neck), "Z"))
        add(lathe([(.02, -.12), (.07, -.09), (.088, -.02), (.09, .04), (.07, .1), (.02, .125)], "skin", 14, (x, y - .035, neck + .12), "Z"))
        add(lathe([(.098, .045), (.097, .075), (.078, .118), (.02, .14)], "hair", 14, (x, y - .046, neck + .12), "Z"))
        for s in (-1, 1):
            add(pipe([(x + s * .2, y, low + .6), (x + s * .23, y + .18, low + .42), hub + Vector((s * .15, -.03, .04))], .045, "cloth", 7))
        return out

    # --- each car's own face ---

    def saloon_openings(self):
        self.pocket("nose", LENS["saloon"], .06, "gloss", True)
        self.pocket("nose", even([(0, .702), (12, .701), (26.4, .7), (29.5, .712), (12, .727), (0, .729)]), .035, "gloss")
        self.pocket("nose", even([(0, .548), (12, .551), (25, .58), (31, .635), (26.5, .668), (12, .672), (0, .672)]), .06, "gloss")
        self.pocket("nose", even([(0, .266), (23, .27), (33, .277), (47.4, .287), (55.4, .334), (50.6, .47), (33.7, .447), (25.5, .394), (0, .386)]), .06, "trim")
        self.pocket("tail", even([(0, .682), (19.5, .676), (23.6, .765), (16.5, .866), (0, .872)]), .024, "panel")
        self.pocket("tail", [(30, .462), (34, .52), (50, .528), (52.6, .492), (53.6, .455), (50.2, .413), (38.3, .413)], .035, "gloss", True)

    def saloon(self):
        out = self.plates(.45, .775, .02)
        # One black band from lamp to lamp, crossed by a dark metal bar.
        band = [(72.2, .787), (61.6, .768), (49, .741), (34.8, .738), (20, .744), (0, .746)]
        lower = [(0, .54), (12, .543), (26.1, .577), (33.9, .600), (43, .608), (52.1, .633), (59.8, .664), (65.3, .711)]
        ring = even(lower + band[:-1] + [(0, .746)])
        out += self.around("nose", ring, [LENS["saloon"], [(-a, b) for a, b in LENS["saloon"]],
                                          even([(0, .702), (12, .701), (26.4, .7), (29.5, .712), (12, .727), (0, .729)]),
                                          even([(0, .548), (12, .551), (25, .58), (31, .635), (26.5, .668), (12, .672), (0, .672)])], "gloss", .004)
        out += self.patch("nose", even([(0, .674), (12, .674), (26.5, .67), (31.5, .637), (33.4, .66), (33, .71), (26.4, .698), (12, .699), (0, .7)]), "smoke", .012, thick=.016)
        for z in (.585, .62, .65):
            out += self.seam("nose", even([(0, z), (15, z + .003), (27, z + .012)]), "trim", .006, lift=-.03)
        # A row of small lenses behind a clear cover, and a bright line along the top.
        for a, z in ((60.5, .701), (56, .686), (51.5, .672), (47, .660), (42.5, .648), (38, .638)):
            hit, normal = self.cast("nose", a, z)
            for s in (1, -1):
                out.append(self.turned(box((0, 0, 0), (.044, .03, .034), "chrome", .006), (hit - normal * .034) * Vector((s, 1, 1)), Matrix.Rotation(-s * math.radians(a * .55), 4, "Z")))
                out.append(self.turned(box((0, .017, 0), (.026, .006, .02), "lamp", .002), (hit - normal * .034) * Vector((s, 1, 1)), Matrix.Rotation(-s * math.radians(a * .55), 4, "Z")))
        out += self.seam("nose", [(65.5, .737), (52.8, .717), (41.1, .686), (35.5, .652)], "lamp", .0065, True, -.012)
        out += self.seam("nose", [(63.5, .712), (58.5, .672), (52.1, .643), (43, .621), (37, .617)], "chrome", .004, True, -.012)
        self.covers += self.patch("nose", LENS["saloon"], "cover", 0, True)
        out += self.patch("side", [(1.605, .634), (1.772, .619), (1.783, .607), (1.723, .580), (1.639, .604)], "clear", .003, True, thick=.006)
        out += self.patch("side", [(1.68, .612), (1.765, .608), (1.722, .588)], "amber", .0045, True)
        # The openings in the bumper, their blades, and the lip below.
        out += self.bowl("nose", 48.5, .374, .036, .025, -.018, "smoke", .55, True)
        out += self.seam("nose", even([(0, .30), (22, .302)]), "graphite", .008, lift=-.025) + self.seam("nose", even([(0, .34), (24, .34)]), "graphite", .008, lift=-.025)
        out += self.seam("nose", [(33, .43), (44, .443), (51, .452)], "graphite", .007, True, -.012)
        out += self.patch("nose", [(24.6, .275), (31, .281), (33, .44), (26.5, .398)], "graphite", -.012, True, thick=.02)
        out += self.seam("nose", even([(0, .245), (23.5, .250), (27.2, .238), (42.7, .254), (52, .277), (60.2, .345)]), "paint", .012, lift=.004)
        out += self.seam("nose", even([(0, .762), (15, .7605), (26.3, .756), (41.5, .7465), (55, .762), (70, .789)]), radius=.004)
        out += self.seam("side", [(1.80, .632), (1.876, .684)], both=True)
        # Tail lamps shaped like a C, which reach in along the lip of the boot.
        out += self.patch("tail", [(23.2, 1.043), (35.8, 1.062), (45.9, 1.036), (56.6, .996), (61.9, .960), (61.4, .922), (56.8, .843), (54.8, .818), (46.8, .782), (30.6, .742), (31.2, .780), (36.4, .885), (39.9, .944), (40.1, .978), (34.3, 1.015)],
                          "deep", .007, True, thick=.02)
        out += self.patch("tail", [(27.7, 1.045), (36.1, 1.052), (46.8, 1.012), (56.8, .976), (56.5, .944), (43.9, .980), (34.3, 1.022)], "bright", .011, True, thick=.006)
        out += self.patch("tail", [(41, .935), (47, .930), (46.4, .876), (42, .825), (34.6, .800), (36.6, .85)], "gloss", .0095, True)
        out += self.patch("tail", [(41.2, .925), (45.6, .92), (45.2, .897), (39.6, .897)], "clear", .012, True, thick=.004)
        out += self.patch("tail", [(38.8, .875), (44.8, .875), (41.2, .832), (36.4, .814)], "clear", .012, True, thick=.004)
        out += self.patch("tail", [(48.6, .935), (55, .925), (52, .84), (46, .795), (33, .762), (33.4, .784), (43.4, .81), (47.6, .86)], "bright", .010, True, thick=.004)
        out += self.seam("tail", even([(0, .972), (20, .968), (37.5, .952)]))
        out += self.seam("tail", even([(0, .643), (25.9, .643), (30.0, .735)]))
        out += self.seam("top", self.smooth([(.539, -1.90), (.629, -1.95), (.68, -2.04), (.634, -2.115)]), both=True)
        out += self.seam("side", self.smooth([(-1.90, .815), (-1.80, .737), (-1.62, .640)]), both=True)
        out += self.seam("tail", [(33, .462), (43, .46), (51.5, .468)], "graphite", .008, True, -.008)
        out += self.patch("tail", [(47.5, .518), (50, .521), (50.4, .428), (47.9, .428)], "bright", -.004, True, thick=.02)
        out += self.patch("tail", even([(0, .378), (27.9, .366), (25.4, .420), (0, .433)]), "trim", .008, thick=.012)
        out += self.seam("tail", even([(0, .366), (28.4, .354)]), "smoke", .006)
        line = [(.775, .964), (.62, 1.106), (.42, 1.219), (.13, 1.318), (-.30, 1.361), (-.72, 1.337), (-1.03, 1.266), (-1.25, 1.188), (-1.462, 1.104)]
        out += self.seam("side", self.smooth(line), "chrome", .0075, True)
        out.append(self.fin(-1.02))
        return out

    def family_openings(self):
        self.pocket("nose", LENS["family"], .06, "gloss", True)
        self.pocket("nose", even([(0, .632), (6, .637), (21.4, .671), (23.6, .733), (12, .709), (0, .699)]), .03, "gloss")
        self.pocket("nose", even([(0, .276), (32, .287), (54.4, .30), (50.6, .452), (26.9, .431), (0, .419)]), .06, "trim")

    def family(self):
        out = self.plates(.49, .815)
        # Long lamps with bright strips between them.
        for a, z, r in ((53.6, .748, .044), (45, .722, .038)):
            out += self.bowl("nose", a, z, r, .035, -.018, bulb=.3, both=True)
        out += self.seam("nose", [(74, .868), (62, .834), (48.7, .796), (35, .770), (26.4, .751)], "chrome", .006, True, -.01)
        out += self.seam("nose", [(70, .822), (61.9, .776), (53.5, .698), (42, .675), (33, .665)], "chrome", .005, True, -.012)
        out += self.seam("nose", [(39.6, .752), (37.4, .710), (39.4, .678)], "chrome", .006, True, -.016)
        out += self.patch("nose", [(35.5, .742), (27.2, .735), (25.4, .70), (34.5, .684)], "smoke", -.03, True, thick=.01)
        out += self.patch("nose", [(66, .817), (60.5, .80), (58.6, .755), (62.4, .782)], "amber", -.02, True, thick=.01)
        self.covers += self.patch("nose", LENS["family"], "cover", 0, True)
        out += self.border("nose", LENS["family"], .006, "gloss", .002, True)
        out += self.seam("nose", even([(0, .682), (8, .688), (23, .717)]), "chrome", .0085, lift=.002)
        out += self.seam("nose", even([(0, .650), (7, .655), (21.8, .688)]), "chrome", .0075, lift=.002)
        out += self.seam("nose", even([(0, .7265), (13.6, .739), (25.4, .7625)]), radius=.004)
        # A wide mouth with slats between black corners, over a bright strip.
        for k in range(4):
            z = .305 + k * .033
            out += self.seam("nose", even([(0, z), (28, z + .006), (53 - k * .9, z + .016)]), "graphite", .008, lift=-.02)
        out += self.patch("nose", [(56.6, .268), (55, .262), (53.1, .327), (50.2, .455), (47.6, .556), (50.6, .558), (54, .471), (57, .335)], "trim", .006, True, thick=.014)
        out += self.seam("nose", even([(0, .2525), (28.7, .256), (31, .266)]), "steel", .009, lift=.002)
        out += self.seam("side", [(1.79, .786), (1.63, .662)], both=True)
        # Tail lamps, clear above and red below, joined by a bright bar.
        out += self.patch("tail", LAMP, "deep", .006, True, thick=.02)
        out += self.patch("tail", [(20.7, .952), (24.6, .985), (39.8, 1.006), (52, 1.012), (56.6, .990), (50, .962), (35, .958)], "clear", .010, True, thick=.005)
        out += self.patch("tail", [(24.4, .967), (39.5, .984), (51.5, .990), (48.5, .974), (35, .970)], "steel", .0125, True, thick=.004)
        out += self.patch("tail", [(19.2, .934), (23, .905), (37.4, .908), (48.3, .888), (57.2, .962), (50.8, .938), (34.9, .934)], "bright", .010, True, thick=.005)
        out += self.patch("tail", [(22.6, .887), (37.4, .890), (47.6, .864), (46.6, .85), (37.4, .872), (22.2, .868)], "red", .009, True)
        out += self.seam("tail", [(38.6, 1.012), (37.9, .855)], "gap", .004, True, .010)
        out += self.patch("tail", even([(0, .934), (19, .930), (19.6, .945), (18, .956), (0, .960)]), "chrome", .010, thick=.014)
        out += self.seam("tail", self.smooth(even([(0, .661), (17, .663), (22.1, .669), (25.3, .686), (34.9, .793), (37.6, .853)]), 3))
        out += self.seam("top", self.smooth([(.622, -1.885), (.585, -1.95), (.574, -2.039), (.592, -2.135)], 3), both=True)
        out += self.seam("tail", [(38.6, 1.012), (38.3, 1.075)], both=True)
        out += self.patch("tail", corners([(39.4, .444), (48.5, .444), (49, .408), (40.5, .408)], .006), "bright", .004, True, thick=.008)
        out += self.seam("side", self.smooth([(-1.965, .815), (-1.89, .752), (-1.70, .715), (-1.53, .690)]), both=True)
        out.append(self.fin(-1.02))
        return out

    def hatch_openings(self):
        self.pocket("nose", LENS["hatch"], .055, "gloss", True)
        for a in SLOTS:
            self.pocket("nose", corners([(-a - .75, .585), (-a + .75, .585), (-a + .75, .656), (-a - .75, .656)], .01), .025, "trim")
        self.pocket("nose", corners(even([(0, .262), (31, .255), (30, .488), (0, .488)]), .03), .02, "panel")
        self.pocket("nose", even([(0, .284), (23.3, .290), (23.3, .474), (0, .474)]), .05, "trim")
        self.pocket("tail", even([(0, .275), (11.5, .275), (13.6, .468), (0, .468)]), .018, "panel")
        self.pocket("tail", LAMP_LOW, .02, "gloss", True)

    def hatch(self):
        out = self.plates(.40, .385, .012)
        # Round reflectors in big square lamps, each with a raised painted lip.
        out += self.bowl("nose", 37.0, .715, .074, .04, -.010, bulb=.2, both=True)
        out += self.patch("nose", [(27.8, .729), (30.9, .737), (32, .663), (27.6, .659)], "amber", -.018, True, thick=.02)
        self.covers += self.patch("nose", LENS["hatch"], "cover", 0, True)
        out += self.border("nose", LENS["hatch"], .006, "gloss", .002, True)
        out += self.seam("nose", self.smooth([*(lip := LENS["hatch"]), lip[0]], 2), "paint", .012, True, -.001)
        middle = [(24.4, .7345), (15.6, .7345), (2.3, .7345)]
        out += self.seam("nose", even([(0, .7345), *middle[::-1]]), radius=.004)
        out += self.seam("nose", self.smooth(self.surround, 3), both=True)
        out += self.seam("nose", even([(0, .703), (23, .699)]), radius=.0025)
        for z in (.350, .414):  # painted slats across the mouth
            out += self.seam("nose", even([(0, z), (15, z + .001), (29.5, z + .004)]), "paint", .0135, lift=-.004)
        for a in (0, 11.5):
            out += self.seam("nose", [(a, .288), (a, .474)], "paint", .005, a > 0, -.008)
        out += self.seam("side", [(1.545, .612), (1.46, .582)], both=True)
        out += self.patch("side", [(.94 + .035 * math.cos(a), .795 + .017 * math.sin(a)) for a in (k / 14 * math.tau for k in range(14))], "amber", .008, True, thick=.01)
        # Tail: one big door, with the lamps low down in the bumper.
        gate = [(0, .630), (13.8, .632), (28, .640), (34, .652), (38.4, .682), (42, .748), (40.7, .97), (41.3, 1.066), (44.5, 1.22), (48, 1.36)]
        out += self.seam("tail", self.smooth(even(gate), 3))
        out += self.patch("tail", LAMP_LOW, "deep", -.004, True)
        out += self.patch("tail", [(25.6, .530), (31.2, .530), (31.8, .473), (25.8, .467)], "bright", .001, True, thick=.006)
        out += self.patch("tail", [(16.6, .528), (20.6, .528), (20.9, .474), (17.2, .467)], "clear", .001, True, thick=.006)
        out += self.patch("tail", [(21.2, .528), (24.9, .529), (25.1, .479), (21.5, .474)], "clear", .001, True, thick=.006)
        out += self.patch("tail", even([(0, .741), (4.7, .743), (5.0, .765), (3.3, .783), (0, .784)]), "paint", .016, thick=.02)
        out += self.patch("tail", even([(0, .728), (4.4, .73), (4.7, .743), (0, .741)]), "graphite", .002)
        out += self.seam("rear", [(.02, 1.032), (.05, 1.062), (-.12, 1.072), (-.34, 1.075)], "ink", .008, lift=.012)
        out.append(box((0, -1.345, 1.355), (.2, .05, .035), "deep", .012))
        out.append(pipe([(-.35, .15, 1.415), (-.35, .02, 1.50)], .0045, "ink", 5))
        # The frames of the doors, up to the roof.
        for path in self.frames:
            out += self.seam("side", self.smooth(path), both=True)
        a, b = Vector((-.80, 1.045)), Vector((-.735, 1.372))
        out += self.patch("side", [a + Vector((-.016, 0)), a + Vector((.016, 0)), b + Vector((.016, 0)), b + Vector((-.016, 0))], "trim", .0, True)
        return out

    def fin(self, y):
        """The aerial."""
        z = float(self.form.top(np.array([0.]), np.array([y]))[0])
        side = [(y + .09, z - .004), (y + .02, z + .03), (y - .05, z + .062), (y - .075, z + .058), (y - .085, z - .012)]
        return rounded(prism([(-.022 if q < z + .01 else -.006, p, q) for p, q in side], [(.022 if q < z + .01 else .006, p, q) for p, q in side], "paint"), .004)

    def around(self, view, outline, holes, stuff, lift, both=False):
        """A sheet with holes in it."""
        unit = math.radians(1) if view in ("nose", "tail") else 1
        outline = [(a * unit, b) for a, b in outline]
        bm = filled(outline, [[(a * unit, b) for a, b in h] for h in holes])
        for axis in (0, 1):
            low, high = min(p[axis] for p in outline), max(p[axis] for p in outline)
            for k in range(1, count := math.ceil((high - low) / .06)):
                spot, way = [0, 0, 0], [0, 0, 0]
                spot[axis], way[axis] = low + (high - low) * k / count, 1
                bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=spot, plane_no=way, dist=.001)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.verts.index_update()
        used = [v for v in bm.verts if v.link_faces]
        spots = {v.index: self.cast(view, v.co.x / unit, v.co.y) for v in used}
        order = {v.index: i for i, v in enumerate(used)}
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        if sum((spots[b][0] - spots[a][0]).cross(spots[c][0] - spots[a][0]).dot(spots[a][1]) for a, b, c in faces) < 0:
            faces = [f[::-1] for f in faces]
        made = []
        for s in (1, -1) if both else (1,):
            turn = Vector((s, 1, 1))
            sides = [f[::s] for f in faces]
            mesh = bpy.data.meshes.new(stuff)
            mesh.from_pydata([(p + n * lift) * turn for p, n in spots.values()], [], [tuple(order[i] for i in f) for f in sides])
            mesh.materials.append(material(stuff))
            ob = bpy.data.objects.new(stuff, mesh)
            bpy.context.scene.collection.objects.link(ob)
            made.append(dress(ob, [spots[i][1] * turn for f in sides for i in f]))
        return made

    # --- for a distance, and the wheels ---

    def far(self):
        body = self.form.solid(FAR, .03)
        body.data.materials.append(material("paint"))
        skin = self.tree(body)
        dress(body, [n for f in body.data.polygons for n in self.form.normal([body.data.vertices[v].co[:] for v in f.vertices])])
        def on(view, outline, stuff, both=False, lift=.02):
            return self.patch(view, outline, stuff, lift, both, skin, False)
        out = [body]
        for w in self.windows[:2]:
            out += on("side", w, "window", True)
        for view, pane in (("front", self.screen), ("rear", self.back)):
            top = max(z for _, z in pane)
            low = min(z for _, z in pane)
            wide, narrow = max(x for x, z in pane if z < (low + top) / 2), max(x for x, z in pane if z > top - .06)
            out += on(view, [(-wide, low + .01), (wide, low + .01), (narrow, top), (-narrow, top)], "window")
        front, back, mouth, plate = FAR_FACE[self.name]
        out += on("nose", front[0], "lamp", True, .024) + on("tail", back[0], "red", True, .024)
        for shape in mouth:
            out += on("nose", even(shape), "trim", lift=.018)
        out += on("rear", [(-.22, plate - .055), (.22, plate - .055), (.22, plate + .055), (-.22, plate + .055)], "white")
        for y in (self.front, self.rear):
            for s in (-1, 1):
                x = float(self.form.side(np.array([y]), np.array([self.radius + self.arch]))[0])
                out.append(lathe([(self.arch, .55 * s), (self.arch, (x + .003) * s)], "ink", 14, (0, y, self.radius)))
                out.append(lathe([(self.radius, .55 * s), (self.radius, (x + .010) * s)], "tyre", 14, (0, y, self.radius)))
                out.append(lathe([(self.radius * .66, .6 * s), (self.radius * .66, (x + .016) * s)], "alloy" if self.name != "saloon" else "smoke", 10, (0, y, self.radius)))
        return out

    def wheel(self):
        r, (w, rim) = self.radius, {"saloon": (.107, .222), "family": (.1, .2), "hatch": (.078, .172)}[self.name]
        tread = []
        for x in (.72, .3, -.3, -.72):  # grooves
            tread += [(r, (x + .07) * w), (r - .006, (x + .05) * w), (r - .006, (x - .05) * w), (r, (x - .07) * w)]
        wall = [(rim, .72), (rim + .010, .93), (rim + (r - rim) * .45, 1.06), (r - .022, .99), (r - .006, .9)]
        out = [lathe([(a, x * w) for a, x in wall] + tread + [(a, -x * w) for a, x in reversed(wall)], "tyre", 40, ring=True),
               lathe([(rim + .003, w * .84), (rim + .004, w * .93), (rim - .006, w * .95), (rim - .012, w * .86), (rim - .02, w * .3), (rim - .022, -w * .9)], "graphite" if self.name == "saloon" else "alloy", 40, ring=True),
               lathe([(rim - .02, -w * .5), (.02, -w * .5)], "ink", 24),
               lathe([(rim * .74, -.002), (rim * .74, .012), (.07, .012), (.066, .03), (.004, .03)], "disc", 28)]
        def at(a, d, h, x):
            return Vector((x, d * math.cos(a) - h * math.sin(a), d * math.sin(a) + h * math.cos(a)))
        def spoke(a, line, deep, stuff):
            """From the hub out to the rim, along (distance, sideways, half width, forward) points, with a ridge."""
            verts, faces = [], []
            for d, side, half, x in line:
                verts += [at(a, d, side - half, x - .006), at(a, d, side, x), at(a, d, side + half, x - .006), at(a, d, side + half * .8, x - deep), at(a, d, side - half * .8, x - deep)]
            for i in range(len(line) - 1):
                faces += [(i * 5 + k, i * 5 + (k + 1) % 5, i * 5 + 5 + (k + 1) % 5, i * 5 + 5 + k) for k in range(5)]
            faces += [tuple(range(5)), tuple(range(len(verts) - 5, len(verts)))]
            return thing(verts, faces, stuff)
        face = w * .86
        if self.name == "saloon":  # five pairs, bright on dark, each with a twist
            for k in range(5):
                a = k / 5 * math.tau + math.pi / 2
                out.append(spoke(a, [(.03, 0, .024, face - .016), (.09, 0, .034, face - .022), (rim - .012, .004, .062, face - .016)], .03, "graphite"))
                for s, bend in ((-1, .012), (1, .022)):
                    out.append(spoke(a, [(.036, s * .012, .008, face - .008), (.10, s * (.017 + bend * .2), .0105, face - .010), (rim - .055, s * (.018 + bend * .7), .016, face - .005), (rim - .006, s * (.022 + bend * .8), .0205, face)], .02, "alloy"))
            out.append(lathe([(.044, face - .04), (.042, face - .010), (.031, face - .004), (.029, face - .008), (.004, face - .007)], "graphite", 20))
        elif self.name == "family":  # a silver cover with eight wide spokes
            for k in range(8):
                a = k / 8 * math.tau + math.pi / 8
                wide = .034 if k % 2 else .026
                out.append(spoke(a, [(.028, 0, .014, face - .004), (.09, 0, .017, face - .003), (rim - .008, 0, wide, face - .004)], .026, "alloy"))
            out.append(lathe([(rim - .004, face), (rim - .016, face + .002), (rim - .02, face - .012)], "alloy", 40, ring=True))
            out.append(lathe([(.05, face - .03), (.048, face - .003), (.034, face + .005), (.004, face + .006)], "alloy", 20))
        else:  # a steel wheel's cover, with four openings
            out += self.cover(rim, face, at)
        for k in range(5 if self.name == "saloon" else 0):
            p = at(k / 5 * math.tau + math.pi / 2 + math.pi / 5, .057, 0, 0)
            out.append(lathe([(.009, .02), (.009, face - .03), (.002, face - .028)], "steel", 6, (0, p.y, p.z)))
        return out

    def cover(self, rim, face, at):
        """A dished disc with holes through it, as a grid of points round the middle."""
        rings = [(.004, .012), (.030, .012), (.036, .004), (.052, .002), (.060, .005), (.138, .010), (.146, .012), (rim - .014, .010), (rim - .003, .0)]
        n = 36
        def hole(i, k):
            return 4 <= i < 5 and (k % 9) in (2, 3, 4, 5, 6)
        verts, faces = [], []
        for d, x in rings:
            verts += [at(k / n * math.tau, d, 0, face + x) for k in range(n)]
        for i in range(len(rings) - 1):
            faces += [(i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for k in range(n) if not hole(i, k)]
        faces.append(tuple(range(n)))
        disc = thing(verts, faces, "alloy")
        thick = disc.modifiers.new("thick", "SOLIDIFY")
        thick.thickness, thick.offset = .014, -1
        return [disc]


def look(name, alpha):
    """Shows the paint in the object's own colour."""
    made = bpy.data.materials.new(name)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    tint, own, uv, split, mix, dull, clear = (nodes.new(f"ShaderNode{n}") for n in ("VertexColor", "ObjectInfo", "UVMap", "SeparateXYZ", "MixRGB", "MapRange", "Math"))
    tint.layer_name, uv.uv_map = "Color", "UVMap"
    links.new(uv.outputs[0], split.inputs[0])
    links.new(split.outputs[1], mix.inputs[0])
    links.new(tint.outputs["Color"], mix.inputs[1])
    links.new(own.outputs["Color"], mix.inputs[2])
    links.new(mix.outputs[0], shader.inputs["Base Color"])
    links.new(split.outputs[0], dull.inputs[0])
    dull.inputs[3].default_value, dull.inputs[4].default_value = .7, .1
    links.new(dull.outputs[0], shader.inputs["Roughness"])
    clear.operation, clear.inputs[1].default_value = "MULTIPLY", alpha
    links.new(tint.outputs["Alpha"], clear.inputs[0])
    links.new(clear.outputs[0], shader.inputs["Alpha"])
    return made


def build(name, solid, clear):
    car = Car(name)
    getattr(car, f"{name}_openings")()
    parts = {"body": car.common() + getattr(car, name)(), "glass": car.glass(), "driver": car.driver() + car.helm(), "far": car.far(), "wheel": car.wheel()}
    if name == "saloon":
        parts["helm"] = car.helm()
    done = {f"{name}-{part}": bake(f"{name}-{part}", things, WHITE, clear if part == "glass" else solid) for part, things in parts.items()}
    for ob in {car.solid, *(ob for things in parts.values() for ob in things)}:
        bpy.data.objects.remove(ob)
    return done


def export(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", export_yup=True, export_vertex_color="ACTIVE",
                              export_all_vertex_colors=False, export_animations=False, export_materials="NONE")


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    solid, clear = look("car", 1), look("car-glass", .45)
    done = {}
    for name in CARS:
        done.update(build(name, solid, clear))
    export(ROOT / "public/models/cars.glb")
    # Set out side by side to look at, on their wheels.
    for i, (name, size) in enumerate(CARS.items()):
        for part, shift in (("body", 0), ("glass", 0), ("driver", 0), ("far", 7)):
            done[f"{name}-{part}"].location = (i * 2.6, shift, 0)
            done[f"{name}-{part}"].color = [*srgb(SHOWN[name]), 1]
        wheel = done[f"{name}-wheel"]
        for y in (size["front"], size["rear"]):
            for s in (-1, 1):
                copy = bpy.data.objects.new("wheel", wheel.data)
                copy.location, copy.rotation_euler = (i * 2.6 + s * size["track"], y, size["radius"]), (0, 0, 0 if s > 0 else math.pi)
                scene.collection.objects.link(copy)
        wheel.location = (-2, i, size["radius"])
    done["saloon-helm"].location = (-3, 0, 0)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/cars.blend"), compress=True)


if __name__ == "__main__":
    main()
