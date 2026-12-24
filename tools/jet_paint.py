"""The paint of the F-16 in tools/build_jet.py: what is drawn on it, and how that lands on its texture.

What belongs on the jet is drawn flat first, in metres, on one sheet for each side, one for above and one for
below, as on a drawing of it. The panels follow the public domain three-view drawing on Wikimedia Commons.
Each pixel of the texture then looks up its own place on the jet in the sheet that it faces. So nothing
is stretched or cut, however the jet is unfolded.

Along the jet, places are metres back from the tip of the nose. Heights are from the middle of the wings.
"""
import math

import bpy
import numpy as np

GREEN, WHITE, INK, RED = "#0b5a35", "#e9ebe6", "#3a4046", "#a8322a"
AMBER, PALE = "#c9962b", "#c8d0b4"
UPPER, LOWER, RADOME = "#747d84", "#a7aeb1", "#6b7277"


def rgb(tone):
    return np.array([int(tone[i:i + 2], 16) / 255 for i in (1, 3, 5)], np.float32)


# --- drawing ------------------------------------------------------------------------

class Sheet:
    """A flat drawing, on nothing. `left` and `low` are its corner, and `fine` is pixels to a unit."""

    def __init__(self, left, low, wide, tall, fine):
        self.left, self.low, self.fine = left, low, fine
        self.shape = (round(tall * fine), round(wide * fine))
        self.ink = np.zeros((*self.shape, 4), np.float32)  # colours are multiplied by how solid they are
        self.gaps = np.zeros(self.shape, np.float32)  # between panels
        self.dots = np.zeros(self.shape, np.float32)  # rivets

    def patch(self, points, room):
        """The pixels round some points, as slices, and the middle of each."""
        p = (np.asarray(points, float) - (self.left, self.low)) * self.fine
        x0, y0 = np.maximum(np.floor(p.min(0) - room).astype(int), 0)
        x1, y1 = np.ceil(p.max(0) + room).astype(int)
        x1, y1 = min(x1, self.shape[1]), min(y1, self.shape[0])
        if x1 <= x0 or y1 <= y0:
            return None
        y, x = np.mgrid[y0:y1, x0:x1]
        return (slice(y0, y1), slice(x0, x1)), x + .5, y + .5, p

    def lay(self, where, cover, tone, solid=1.0):
        cover = np.clip(cover, 0, 1)[..., None] * solid
        self.ink[where] = self.ink[where] * (1 - cover) + np.concatenate([np.broadcast_to(rgb(tone), (*cover.shape[:2], 3)), np.ones((*cover.shape[:2], 1))], 2) * cover

    @staticmethod
    def inside(x, y, p):
        """How much of each pixel is inside an outline."""
        cover = np.zeros(x.shape, np.float32)
        for a in (-.375, -.125, .125, .375):
            for b in (-.375, -.125, .125, .375):
                hit = np.zeros(x.shape, bool)
                for (x0, y0), (x1, y1) in zip(p, np.roll(p, -1, 0)):
                    if y0 != y1:
                        hit ^= ((y0 > y + b) != (y1 > y + b)) & (x + a < (x1 - x0) * (y + b - y0) / (y1 - y0) + x0)
                cover += hit / 16
        return cover

    def fill(self, points, tone, solid=1.0):
        got = self.patch(points, 1)
        if got:
            where, x, y, p = got
            self.lay(where, self.inside(x, y, p), tone, solid)

    def box(self, x, y, wide, tall, tone, solid=1.0):
        """By its middle."""
        self.fill([(x - wide / 2, y - tall / 2), (x + wide / 2, y - tall / 2), (x + wide / 2, y + tall / 2), (x - wide / 2, y + tall / 2)], tone, solid)

    def disc(self, x, y, radius, tone, solid=1.0, inner=0.0):
        got = self.patch([(x - radius, y - radius), (x + radius, y + radius)], 1)
        if got:
            where, px, py, p = got
            far = np.hypot(px - p[:, 0].mean(), py - p[:, 1].mean())
            cover = np.clip(radius * self.fine - far + .5, 0, 1)
            if inner:
                cover = np.minimum(cover, np.clip(far - inner * self.fine + .5, 0, 1))
            self.lay(where, cover, tone, solid)

    def reach(self, path, width):
        """How much of each pixel a line covers. One thinner than a pixel is faint."""
        got = self.patch(path, width * self.fine + 1)
        if not got:
            return None
        where, x, y, p = got
        near = np.full(x.shape, 1e9)
        for a, b in zip(p, p[1:]):
            way = b - a
            t = np.clip(((x - a[0]) * way[0] + (y - a[1]) * way[1]) / max(way @ way, 1e-9), 0, 1)
            near = np.minimum(near, np.hypot(x - a[0] - way[0] * t, y - a[1] - way[1] * t))
        half = width * self.fine / 2
        return where, np.clip(half - near + .5, 0, 1) * min(1, 2 * half)

    def line(self, path, width, tone, solid=1.0):
        got = self.reach(path, width)
        if got:
            self.lay(got[0], got[1], tone, solid)

    def gap(self, path, width=.011, rivets=.032):
        """The joint between two panels, with a row of rivets on each side."""
        got = self.reach(path, width)
        if got:
            self.gaps[got[0]] = np.maximum(self.gaps[got[0]], got[1])
        if not rivets:
            return
        for a, b in zip(path, path[1:]):
            a, b = np.array(a, float), np.array(b, float)
            long = np.hypot(*(b - a))
            if long < .1:
                continue
            way = (b - a) / long
            side = np.array([-way[1], way[0]]) * rivets
            for along in np.arange(.04, long - .03, .062):
                for s in (-1, 1):
                    spot = a + way * along + side * s
                    got = self.reach([spot, spot + way * 1e-4], .011)
                    if got:
                        self.dots[got[0]] = np.maximum(self.dots[got[0]], got[1])

    def text(self, words, size, x, y, tone=INK, flip=False, align="CENTER", solid=1.0):
        """`flip` is for where the sheet is seen from its other side."""
        curve = bpy.data.curves.new("words", "FONT")
        curve.body, curve.size, curve.align_x, curve.align_y, curve.resolution_u = words, size, align, "CENTER", 3
        curve.offset = size * .012
        ob = bpy.data.objects.new("words", curve)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.update()
        mesh = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        bpy.data.objects.remove(ob)
        spots = np.array([v.co[:2] for v in mesh.vertices])
        spots = spots * (-1 if flip else 1, 1) + (x, y)
        whole = self.patch(spots, 1)
        if not whole:
            return
        cover = np.zeros(self.shape, np.float32)[whole[0]]
        corner = whole[0][0].start, whole[0][1].start
        for face in mesh.polygons:
            got = self.patch(spots[list(face.vertices)], 1)
            if got:
                (rows, columns), px, py, p = got
                cover[rows.start - corner[0]:rows.stop - corner[0], columns.start - corner[1]:columns.stop - corner[1]] += self.inside(px, py, p)
        self.lay(whole[0], cover, tone, solid)

    def look(self, x, y):
        """Colour, joints, rivets and dirt at some places. After `soil`."""
        h, w = self.shape
        x, y = (x - self.left) * self.fine - .5, (y - self.low) * self.fine - .5
        x, y = np.clip(x, 0, w - 1.001), np.clip(y, 0, h - 1.001)
        i, j = y.astype(int), x.astype(int)
        a, b = (y - i)[:, None], (x - j)[:, None]
        if not hasattr(self, "all"):
            self.all = np.concatenate([self.ink, self.gaps[..., None], self.dots[..., None], self.grime[..., None]], 2)
        s = self.all
        return (s[i, j] * (1 - b) + s[i, j + 1] * b) * (1 - a) + (s[i + 1, j] * (1 - b) + s[i + 1, j + 1] * b) * a

    def soil(self, along):
        """Dirt gathers in the joints, and the air draws it out behind them. `along` is the way that the air goes."""
        def spread(a, n, axis):
            c = np.cumsum(np.concatenate([np.zeros_like(np.take(a, range(n), axis)), a], axis), axis)
            return (np.take(c, range(n, c.shape[axis]), axis) - np.take(c, range(0, c.shape[axis] - n), axis)) / n
        near = self.gaps
        for axis in (0, 1):
            for _ in range(2):
                n = max(3, round(self.fine * .05)) | 1
                near = np.roll(spread(near, n, axis), -(n // 2), axis)
        drawn = self.gaps
        for n in (round(self.fine * .12), round(self.fine * .3)):  # only behind
            drawn = spread(drawn, n, along)
        self.grime = near * 1.3 + drawn * 2.2


def flag(sheet, x, y, wide, tall, s):
    """Pakistan's flag by its middle, with the white in front. `s` is 1 where the front is on the left."""
    sheet.box(x - wide * .375, y, wide * .25, tall, WHITE)
    sheet.box(x + wide * .125, y, wide * .75, tall, GREEN)
    cx, lean = x + wide * .125, .72
    # The moon is a disc without another, shifted towards the top corner.
    n = 40
    outer = [(math.cos(a) * .3, math.sin(a) * .3) for a in (lean + .47 + (math.tau - .94) * k / n for k in range(n + 1))]
    shift = (.095 * math.cos(lean), .095 * math.sin(lean))
    a0 = math.atan2(outer[-1][1] - shift[1], outer[-1][0] - shift[0])
    a1 = math.atan2(outer[0][1] - shift[1], outer[0][0] - shift[0])
    inner = [(shift[0] + math.cos(a) * .255, shift[1] + math.sin(a) * .255) for a in np.linspace(a0, a1 - math.tau if a1 > a0 else a1, n + 1)]
    sheet.fill([(cx + px * tall, y + py * tall) for px, py in outer + inner], WHITE)
    star = (.2 * math.cos(lean), .2 * math.sin(lean))
    sheet.fill([(cx + (star[0] + math.cos(a) * r) * tall, y + (star[1] + math.sin(a) * r) * tall)
                for k in range(10) for a, r in ((lean + k * math.pi / 5, .1 if k % 2 == 0 else .04),)], WHITE)


def roundel(sheet, x, y, radius):
    sheet.disc(x, y, radius, GREEN)
    sheet.disc(x, y, radius * .52, WHITE)


# --- what is on each sheet ----------------------------------------------------------------

# Joints seen from the side, as (back, height), then from above, as (out, back), on both sides.
SIDE = [
    [(1.92, .42), (1.92, -.42)], [(2.54, .54), (2.54, -.42)], [(1.92, .2), (2.54, .32)], [(2.54, .21), (3.08, .21), (3.08, -.42)],
    [(4.44, .51), (4.44, .15)], [(4.44, -.05), (4.44, -.38)], [(5.25, .7), (5.25, .3)], [(6.01, .86), (6.01, .04)], [(6.66, .63), (6.66, -.95)],
    [(6.01, .74), (6.66, .67), (7.85, .6), (9.1, .59)], [(4.3, .48), (5.25, .57), (6.01, .57), (6.66, .51), (7.23, .43), (7.85, .4), (12.49, .4)],
    [(7.23, .43), (7.23, .12)], [(7.85, .69), (7.85, .17)], [(9.1, .69), (9.1, .13)], [(9.96, .67), (9.96, .13)],
    [(9.96, .28), (11.66, .21), (13.27, .12)], [(11.92, .64), (11.92, .17)], [(12.49, .64), (12.49, -.03)], [(13.27, .63), (13.27, -.7)],
    [(11.25, -.25), (12.85, -.25)], [(6.01, -.4), (6.01, -.95)], [(6.66, -.53), (7.57, -.54)], [(9.3, -.48), (12.16, -.45)], [(10.4, -.48), (10.4, -.9)],
    [(9.29, -.48), (9.29, -.92)], [(7.57, -.54), (7.57, -.95)], [(12.16, -.51), (13.27, -.51)], [(11.92, -.26), (11.92, -.45)], [(12.16, -.45), (12.16, -.8)],
    # and the fin
    [(12.0, 1.18), (14.13, 3.35)], [(10.94, .98), (12.0, .98)], [(10.22, .89), (10.22, .64)], [(10.94, 1.07), (10.94, .64)], [(12.0, 1.18), (12.0, .64)],
    [(12.62, 1.8), (13.78, 1.8)], [(13.22, 2.42), (14.2, 2.42)],
]
ABOVE = [
    [(0, 2.02), (.53, 2.02)], [(0, 2.61), (.59, 2.61)], [(.26, 2.02), (.3, 2.61)],
    [(1.42, 9.24), (.21, 9.24)], [(1.42, 7.95), (.21, 7.95)], [(1.42, 7.43), (.68, 7.43)], [(1.39, 6.81), (.21, 6.81)], [(1.24, 6.12), (.21, 6.12)],
    [(.99, 5.36), (.65, 5.36)], [(.83, 4.49), (.47, 4.49)], [(1.42, 10.12), (.21, 10.12)], [(1.1, 10.98), (.21, 10.98)], [(1.1, 12.01), (.18, 12.01)],
    [(1.1, 12.26), (.79, 12.26)], [(1.1, 12.57), (.15, 12.57)], [(.79, 12.97), (.15, 12.97)], [(.63, 7.95), (.63, 10.12)], [(.5, 10.12), (.5, 12.01)],
    [(.79, 10.12), (.79, 13.4)], [(.21, 6.81), (.21, 9.24)], [(.53, 12.57), (.53, 13.4)], [(.35, 12.57), (.35, 13.4)],
    [(1.1, 10.12), (1.1, 8.22), (1.06, 7.17), (.99, 6.46), (.78, 5.36)], [(.7, 7.95), (.65, 7.28), (.51, 6.81), (.46, 4.8), (.4, 2.61)], [(.68, 7.73), (.21, 7.73)],
    [(1.32, 6.99), (1.26, 6.58), (1.12, 5.99), (.95, 5.36), (.79, 4.45), (.64, 3.39)],
]
WINGS = [  # the same above and below
    [(1.42, 7.72), (4.53, 10.08)], [(1.42, 7.93), (4.53, 10.25)], [(1.11, 10.2), (4.53, 10.62)], [(3.57, 10.62), (3.57, 11.04)],
    [(1.9, 8.3), (1.9, 10.3)], [(2.45, 8.72), (2.45, 10.37)], [(3.05, 9.17), (3.05, 10.44)], [(3.57, 9.56), (3.57, 10.5)], [(1.42, 9.35), (3.57, 9.95), (4.53, 10.36)],
    [(1.42, 8.6), (2.45, 9.1)],
    # and the tail
    [(1.2, 12.5), (2.7, 13.86)], [(1.2, 14.2), (2.78, 14.4)], [(1.6, 12.86), (1.6, 14.25)], [(2.2, 13.4), (2.2, 14.32)],
]
UNDER = [
    [(0, 2.02), (.53, 2.02)], [(0, 2.61), (.59, 2.61)], [(.24, 2.61), (.24, 4.2)], [(.24, 3.4), (.6, 3.4)],
    [(0, 5.1), (.3, 5.1), (.3, 6.6), (0, 6.6)], [(0, 5.1), (0, 6.6)],  # where the wheels go up into
    [(.1, 7.6), (.72, 7.6), (.72, 9.3), (.1, 9.3), (.1, 7.6)], [(.1, 8.5), (.72, 8.5)],
    [(1.42, 9.24), (.8, 9.24)], [(1.42, 7.95), (.8, 7.95)], [(1.39, 6.81), (.8, 6.81)], [(1.24, 6.12), (.8, 6.12)], [(.83, 4.49), (.62, 4.49)],
    [(0, 9.8), (.75, 9.8)], [(0, 10.7), (.75, 10.7)], [(0, 11.6), (.7, 11.6)], [(0, 12.5), (.65, 12.5)], [(.3, 9.8), (.3, 13.4)], [(1.42, 10.12), (.75, 10.12)], [(1.1, 12.01), (.7, 12.01)],
    [(1.1, 11), (.75, 11)],
]


def stencil(sheet, x, y, flip, rows, size=.034):
    """Small print, which nobody can read from the air."""
    for i, words in enumerate(rows):
        sheet.text(words, size, x, y - i * size * 1.35, INK, flip, solid=.8)


def triangle(sheet, x, y, size, flip):
    """By an ejection seat."""
    sheet.fill([(x - size, y + size * .8), (x + size, y + size * .8), (x, y - size)], RED, .85)
    sheet.fill([(x - size * .55, y + size * .5), (x + size * .55, y + size * .5), (x, y - size * .48)], WHITE, .9)
    sheet.text("DANGER", size * .5, x, y + size * 1.15, RED, flip)


def side_sheet(s):
    """The left side of the jet for -1, and the right for 1, which has to be written on backwards."""
    sheet, flip = Sheet(-.9, -1.6, 16.4, 5.2, 210), s > 0
    for path in SIDE:
        sheet.gap(path)
    sheet.text("PAKISTAN AIR FORCE", .15, 3.7, .1, INK, flip)
    sheet.text("947", .15, 2.24, .08, INK, flip)
    # To get someone out.
    x = 3.3
    arrow = [(-.24, .045), (.12, .045), (.12, .08), (.24, 0), (.12, -.08), (.12, -.045), (-.24, -.045)]
    sheet.fill([(x + a, .32 + b) for a, b in arrow], AMBER, .9)
    sheet.text("RESCUE", .06, x - .04, .32, INK, flip)
    triangle(sheet, 4.75, .39, .085, flip)
    stencil(sheet, 5.25, .24, flip, ["WARNING", "THIS AIRCRAFT CONTAINS", "A CANOPY REMOVER"])
    stencil(sheet, 7.5, .33, flip, ["GROUND HERE", "BEFORE REFUELLING"])
    stencil(sheet, 5.4, -.78, flip, ["DANGER", "JET INTAKE"], .06)
    stencil(sheet, 11.4, -.33, flip, ["NO STEP"], .05)
    stencil(sheet, 12.9, -.6, flip, ["HOT", "KEEP CLEAR"], .05)
    # Pale strips that glow at night.
    for a, b, h in ((2.62, 2.95, -.2), (11.1, 11.75, .3)):
        sheet.box((a + b) / 2, h, b - a, .055, PALE, .9)
    sheet.box(12.6, 1.08, .75, .05, PALE, .9)
    roundel(sheet, 7.05, -.65, .16)
    for a, b, z in ((6.3, 6.5, .25), (8.2, 8.55, .28), (10.6, 10.9, .5), (12.6, 12.85, .27), (7.9, 8.2, -.75), (9.6, 9.95, -.68), (11.2, 11.5, -.62)):  # hatches
        sheet.gap([(a, z - .07), (b, z - .07), (b, z + .07), (a, z + .07), (a, z - .07)], .009, 0)
    if s < 0:  # the gun is on the left, and its gas goes out through slots
        sheet.disc(5.0, .1, .05, "#0c0d0e")
        for k in range(6):
            sheet.box(5.42 + k * .055, .19, .028, .11, "#22262a")
    else:
        sheet.gap([(5.0, .05), (5.4, .05), (5.4, .2), (5.0, .2), (5.0, .05)], .009, 0)
    # The fin: a green cap, the flag, a band of checks and the number.
    sheet.box(14.4, 3.24, 2.4, .5, GREEN)
    sheet.box(14.4, 2.965, 2.4, .05, WHITE)
    flag(sheet, 13.57, 2.17, .87, .58, s)
    sheet.text("947", .36, 13.02, 1.63, INK, flip)
    for row in range(2):
        for k in range(30):
            sheet.box(11.45 + k * .11, 1.31 + row * .11, .1105, .1105, GREEN if (k + row) % 2 else WHITE)
    # Soot behind the gun, and round the engine.
    sheet.soil(1)
    return sheet


def flat_sheet(up):
    """The jet from above or below, as (right, back). Below is seen from the other side."""
    sheet = Sheet(-5.2, -.9, 10.4, 16.4, 210)
    for path in [*(ABOVE if up else UNDER), *WINGS]:
        for s in (-1, 1):
            sheet.gap([(x * s, y) for x, y in path])
    for s in (-1, 1):
        for k in range(9):  # steps across the hinge of the wing's front edge
            x = 1.6 + k * .34
            y = 7.72 + (x - 1.42) * .759
            sheet.gap([(x * s, y), (x * s, y + .2)], .008, 0)
        for x, y, r in ((1.62, 8.38, .075), (2.8, 9.7, .05), (3.9, 10.1, .045)):  # fuel caps
            sheet.gap([((x + r * math.cos(a)) * s, y + r * math.sin(a)) for a in (k / 20 * math.tau for k in range(21))], .009, 0)
        sheet.gap([(1.15 * s, 9.67), (1.33 * s, 9.67), (1.33 * s, 9.85), (1.15 * s, 9.85), (1.15 * s, 9.67)], .009, 0)
        # Lines not to tread past.
        sheet.line([(1.55 * s, 10.12), (4.4 * s, 10.5)], .016, INK, .55)
        sheet.line([(1.55 * s, 8.12), (4.4 * s, 10.27)], .016, INK, .55)
    roundel(sheet, *((-3.0, 9.72) if up else (3.0, 9.72)), .36)
    if up:
        # The black in front of the pilot, against glare.
        sheet.fill([(-.17, 1.95), (.17, 1.95), (.26, 2.75), (-.26, 2.75)], "#2f3439", .95)
        # Where the tanker's boom goes in.
        sheet.line([(-.2, 7.55), (-.2, 8.3), (-.09, 8.75), (.09, 8.75), (.2, 8.3), (.2, 7.55)], .028, WHITE, .75)
        sheet.fill([(-.09, 8.1), (.09, 8.1), (.07, 8.55), (-.07, 8.55)], "#30353a", .9)
        for s in (-1, 1):
            for x, y in ((1.25, 8.6), (2.6, 10.75), (.95, 11.6)):
                sheet.text("NO STEP", .055, x * s, y, INK, solid=.85)
    sheet.soil(0)
    return sheet


# --- the cockpit --------------------------------------------------------------------------

BLACK, FACE, LIT, DIM = "#0d0e0f", "#3d4346", "#8df7a2", "#1d5a33"


def dial(sheet, x, y, r, angle, marks=12, tone="#e8e8e0"):
    sheet.disc(x, y, r * 1.12, "#3a3f41")
    sheet.disc(x, y, r, "#08090a")
    for k in range(marks):
        a = k / marks * math.tau
        sheet.line([(x + math.cos(a) * r * .78, y + math.sin(a) * r * .78), (x + math.cos(a) * r * .94, y + math.sin(a) * r * .94)], r * .06, tone)
    sheet.line([(x - math.cos(angle) * r * .2, y - math.sin(angle) * r * .2), (x + math.cos(angle) * r * .75, y + math.sin(angle) * r * .75)], r * .09, tone)
    sheet.disc(x, y, r * .12, "#777d7d")


def display(sheet, x, y, size, page):
    """A screen in its frame, with buttons all round."""
    sheet.box(x, y, size * 1.42, size * 1.42, "#33383a")
    sheet.box(x, y, size * 1.36, size * 1.36, "#1c1f21")
    for k in range(5):
        for s in (-1, 1):
            a = (k - 2) * size * .19
            sheet.box(x + a, y + s * size * .6, size * .12, size * .1, "#6d7475")
            sheet.box(x + s * size * .6, y + a, size * .1, size * .12, "#6d7475")
    sheet.box(x, y, size * 1.02, size * 1.02, BLACK)
    sheet.box(x, y, size, size, "#04140b")
    u = size / 2
    if page == "radar":
        for k in (-1, 0, 1):
            sheet.line([(x + k * u * .5, y - u * .8), (x + k * u * .5, y + u * .8)], size * .008, DIM)
            sheet.line([(x - u * .8, y + k * u * .4), (x + u * .8, y + k * u * .4)], size * .008, DIM)
        for a, b in ((-.3, .45), (.22, .2), (.35, .62)):
            sheet.box(x + a * u, y + b * u, size * .035, size * .035, LIT)
        sheet.line([(x - .1 * u, y - .85 * u), (x - .1 * u, y + .85 * u)], size * .014, LIT)
        sheet.line([(x - .28 * u, y - .02 * u), (x - .08 * u, y - .02 * u)], size * .014, LIT)
        sheet.line([(x + .08 * u, y - .02 * u), (x + .28 * u, y - .02 * u)], size * .014, LIT)
        words = [("CRM", -.6, .86), ("RWS", -.1, .86), ("NORM", .5, .86), ("40", -.84, .4), ("A 6", -.82, -.1), ("SWAP", -.6, -.88), ("DCLT", .55, -.88)]
    else:
        for r in (.32, .64):
            for k in range(36):
                a, b = k / 36 * math.tau, (k + 1) / 36 * math.tau
                sheet.line([(x + math.cos(a) * r * u, y - .25 * u + math.sin(a) * r * u), (x + math.cos(b) * r * u, y - .25 * u + math.sin(b) * r * u)], size * .009, DIM if r < .5 else LIT)
        sheet.line([(x - .05 * u, y - .25 * u), (x + .2 * u, y + .2 * u), (x + .05 * u, y + .62 * u), (x - .45 * u, y + .3 * u)], size * .011, "#e9e9e0")
        for a, b in ((.2, .2), (.05, .62), (-.45, .3)):
            sheet.disc(x + a * u, y + b * u, size * .03, "#e9e9e0", 1, size * .018)
        sheet.fill([(x - .06 * u, y - .34 * u), (x + .06 * u, y - .34 * u), (x, y - .16 * u)], "#6fd5ff")
        words = [("HSD", -.6, .86), ("DEP", -.1, .86), ("CNTL", .5, .86), ("15", -.84, .4), ("FRZ", .82, .1), ("SWAP", -.6, -.88), ("DCLT", .55, -.88)]
    for word, a, b in words:
        sheet.text(word, size * .075, x + a * u, y + b * u, LIT)


def main_board():
    """What is in front of the pilot, as (right, height)."""
    sheet = Sheet(-.38, .3, .76, .44, 1150)
    sheet.box(0, .5, 1, 1, FACE)
    for x, y in ((-.36, .72), (.36, .72), (-.36, .32), (.36, .32), (-.1, .72), (.1, .72), (-.1, .45), (.1, .45)):
        sheet.disc(x, y, .004, "#6a7072")
    display(sheet, -.215, .565, .142, "radar")
    display(sheet, .215, .565, .142, "map")
    # Warnings above, and engine gauges to the right.
    for k in range(4):
        sheet.box(-.31 + k * .06, .69, .05, .02, "#4a1512" if k % 2 else "#5a4310")
        sheet.box(.13 + k * .06, .69, .05, .02, "#17381f" if k % 2 else "#5a4310")
    for i, (x, y, r, a) in enumerate(((.345, .635, .02, 2.2), (.345, .58, .02, .9), (.345, .52, .024, .4), (.34, .455, .026, 2.6), (.26, .4, .03, 1.2), (.17, .4, .026, 2.1))):
        dial(sheet, x, y, r, a, 10)
    for x in (-.35, -.31, -.27, -.23, -.19, -.15):  # switches
        for y in (.44, .39, .34):
            sheet.disc(x, y, .009, "#101213")
            sheet.box(x, y + .005, .006, .018, "#b9bdbb")
            sheet.box(x, y + .021, .024, .003, "#9da2a0")
    sheet.box(-.35, .63, .03, .05, AMBER)
    for k in range(4):
        sheet.line([(-.364 + k * .01, .606), (-.354 + k * .01, .654)], .004, BLACK)
    sheet.disc(-.35, .63, .009, RED)
    for x in (.3, .22, .15):
        sheet.box(x, .335, .055, .035, "#171a1b")
        sheet.text(("FUEL", "OXY", "HYD")[round((.3 - x) / .075)], .011, x, .335, "#cfd3cf")
    return sheet


def middle_board():
    """The board between the knees, as (right, height up the slope), with the keys at the top."""
    sheet = Sheet(-.11, 0, .22, .44, 1150)
    sheet.box(0, .2, 1, 1, "#363b3e")
    dial(sheet, -.045, .385, .035, .7)
    dial(sheet, .05, .385, .038, 2.3)
    # The horizon.
    sheet.disc(0, .26, .062, "#3a3f41")
    sheet.disc(0, .26, .054, "#7c4a22")
    sheet.fill([(math.cos(a) * .054, .26 + math.sin(a) * .054) for a in np.linspace(0, math.pi, 30)], "#7fa9c4")
    for k in (-2, -1, 1, 2):
        sheet.line([(-.014, .26 + k * .012), (.014, .26 + k * .012)], .0018, "#f0f0ea")
    sheet.line([(-.04, .26), (-.013, .26), (0, .252), (.013, .26), (.04, .26)], .004, AMBER)
    sheet.disc(0, .125, .062, "#3a3f41")
    sheet.disc(0, .125, .055, "#08090a")
    for k in range(36):
        a = k / 36 * math.tau
        sheet.line([(math.cos(a) * (.044 if k % 3 else .04), .125 + math.sin(a) * (.044 if k % 3 else .04)), (math.cos(a) * .052, .125 + math.sin(a) * .052)], .0018, "#e8e8e0")
    sheet.line([(-.012, .09), (.012, .16)], .004, AMBER)
    sheet.fill([(-.006, .115), (.006, .115), (0, .137)], "#e8e8e0")
    for x in (-.09, .09):
        for y in (.04, .2, .32):
            sheet.disc(x, y, .012, "#56605f")
            sheet.box(x, y, .004, .02, "#d5d8d4")
    sheet.box(0, .035, .1, .03, "#0a0b0b")
    sheet.text("ISB  112.10", .018, 0, .035, LIT)
    return sheet


def keys_board():
    """The keys below the glass."""
    sheet = Sheet(-.08, 0, .16, .13, 1150)
    sheet.box(0, 0, 1, 1, "#3a4043")
    names = "123456789"
    for i in range(3):
        for j in range(3):
            sheet.box(-.028 + j * .028, .083 - i * .026, .021, .019, "#c9cdc8")
            sheet.text(names[i * 3 + j], .013, -.028 + j * .028, .083 - i * .026, "#1c1f20")
    for k in range(6):
        sheet.disc(-.055 + k * .022, .115, .0085, "#c9cdc8")
    for x in (-.066, .066):
        sheet.box(x, .06, .013, .06, "#8d9392")
        for k in range(8):
            sheet.box(x, .035 + k * .0072, .013, .002, "#3a3f41")
    return sheet


def side_board(right):
    """Beside the seat, as (back, across)."""
    sheet, rng = Sheet(0, 0, 1.34, .17, 545), np.random.default_rng(4 + right)
    sheet.box(.5, .1, 3, 1, "#25292b")
    x = .01
    while x < 1.28:
        wide = float(rng.choice([.12, .16, .2]))
        wide = min(wide, 1.33 - x)
        sheet.box(x + wide / 2, .085, wide - .008, .155, "#40464a")
        kind = rng.integers(4)
        if kind == 0:
            for k in range(3):
                sheet.disc(x + wide * (k + .7) / 3.4, .115, .013, "#0c0d0e")
                sheet.line([(x + wide * (k + .7) / 3.4, .115), (x + wide * (k + .7) / 3.4 + .008, .125)], .004, "#d5d8d4")
                sheet.box(x + wide * (k + .7) / 3.4, .05, .006, .028, "#b9bdbb")
        elif kind == 1:
            sheet.box(x + wide / 2, .115, wide * .7, .04, "#06120a")
            sheet.text("251.0", .03, x + wide / 2, .115, LIT)
            for k in range(4):
                sheet.box(x + wide * (.2 + k * .2), .05, .016, .016, "#a9aea9")
        elif kind == 2:
            for i in range(2):
                for k in range(4):
                    sheet.box(x + wide * (.2 + k * .2), .055 + i * .055, .007, .03, "#c4c8c4")
                    sheet.box(x + wide * (.2 + k * .2), .08 + i * .055, .02, .003, "#8d9392")
        else:
            dial(sheet, x + wide / 2, .1, .034, rng.uniform(0, 6), 10)
        x += wide
    return sheet


# --- the texture ------------------------------------------------------------------------------

def noise(p, seed=0):
    """Smooth lumps about a unit across, from 0 to 1."""
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    def chance(j):
        h = (j[:, 0] * 374761393 + j[:, 1] * 668265263 + j[:, 2] * 2147483647 + seed * 974634777) & 0xffffffff
        h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
        return ((h ^ (h >> 16)) & 0xffff) / 65535
    out = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                out = out + chance(i + (a, b, c)) * (f[:, 0] if a else 1 - f[:, 0]) * (f[:, 1] if b else 1 - f[:, 1]) * (f[:, 2] if c else 1 - f[:, 2])
    return out


def rough(p, seed=0, depth=4):
    return sum(noise(p * 2 ** k, seed + k) / 2 ** k for k in range(depth)) / sum(1 / 2 ** k for k in range(depth))


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Painter:
    def __init__(self):
        self.sheets = {"left": side_sheet(-1), "right": side_sheet(1), "above": flat_sheet(True), "below": flat_sheet(False)}

    def skin(self, x, back, z, n, flat, upright):
        """The colour at places on the skin that face `n`. The wings are `flat`, and the fins `upright`."""
        p = np.stack([x, back, z], 1)
        # Darker above, with a soft edge that wanders.
        wander = (rough(p * (.9, .45, .9), 3) - .5) * .9
        high = step(-.15, .4, n[:, 2] + wander * .7 + np.where(upright, .1, 0))
        tone = rgb(LOWER) + (rgb(UPPER) - rgb(LOWER)) * high[:, None]
        tone = np.where(((back < 1.92) & ~flat & ~upright)[:, None], rgb(RADOME), tone)
        # Paint of different ages, and streaks along the way that the air goes.
        tone = tone * (1 + (rough(p * (1.6, .8, 1.6), 11) - .5) * .13 + (noise(p * (22, .9, 22), 5) - .5) * .045 + (noise(p * 60, 9) - .5) * .02)[:, None]
        lit = np.concatenate([np.zeros((len(x), 4)), np.zeros((len(x), 3))], 1).astype(np.float32)
        up, down = np.where(flat, n[:, 2] >= 0, n[:, 2] > .7), np.where(flat, n[:, 2] < 0, n[:, 2] < -.87)
        side = ~(up | down) | upright
        for name, who in (("above", up & ~upright), ("below", down & ~upright), ("left", side & (n[:, 0] < 0)), ("right", side & (n[:, 0] >= 0))):
            if who.any():
                lit[who] = self.sheets[name].look(*((x[who], back[who]) if name in ("above", "below") else (back[who], z[who])))
        ink, gaps, dots, grime = lit[:, :4], lit[:, 4:5], lit[:, 5:6], lit[:, 6:7]
        # Each panel has weathered a little differently.
        cell = np.stack([np.floor(x / .62), np.floor(back / 1.13), np.floor(z / .45)], 1)
        tone = tone * (1 + (noise(cell * 7.31 + .5, 21) - .5) * .05)[:, None]
        tone = tone * (1 - ink[:, 3:]) + ink[:, :3]
        dirt = (grime[:, 0] * (.35 + rough(p * (3, 1.5, 3), 31)))[:, None]
        tone = tone * (1 - np.clip(dirt * .4, 0, .25)) * (1 - gaps * .46) * (1 - dots * .2)
        # Soot at the tail, and down the belly.
        soot = step(12.3, 13.5, back) * .22 * (.4 + rough(p * (4, 1, 4), 41)) + step(-.5, -1, n[:, 2]) * step(8.5, 12, back) * .12 * (~flat)
        return tone * (1 - soot)[:, None]

    def metal(self, x, back, z):
        """The engine: petals of different ages, stained by heat."""
        p, a = np.stack([x, back, z], 1), np.arctan2(z, x)
        k = np.floor(a / math.tau * 15)
        age = noise(np.stack([k * 3.7, k * 0 + .5, k * 0 + .5], 1), 51)
        tone = rgb("#8b8780") * (.62 + .5 * age)[:, None]
        tan = step(.45, .75, noise(np.stack([k * 5.3, k * 0 + .5, back * 1.4], 1), 57))[:, None]
        tone = tone * (1 - tan * .55) + rgb("#7d6240") * tan * .55
        tone = tone * (1 + (noise(np.stack([a * 60, back * 1.5, a * 0], 1), 61) - .5) * .25)[:, None]
        # The band in front has turned blue and gold.
        band = step(13.66, 13.6, back)[:, None]
        heat = rough(np.stack([a * 1.6, back * 9, a * 0], 1), 71)
        stain = np.stack([np.interp(heat, [.2, .4, .52, .62, .8], c) for c in ([.36, .42, .62, .55, .42], [.45, .5, .55, .42, .43], [.58, .6, .38, .27, .45])], 1)
        tone = tone * (1 - band) + stain * .85 * band
        tone = tone * (1 - .5 * step(14.6, 14.92, back))[:, None]
        return tone * (.8 + .3 * rough(p * 9, 81))[:, None]


def spread(picture, filled, times):
    """Lets the colours run out past the edges of each piece, so that nothing else shows at them."""
    for _ in range(times):
        total, count = np.zeros_like(picture), np.zeros(filled.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            near = np.roll(filled, (dy, dx), (0, 1))
            total += np.roll(picture, (dy, dx), (0, 1)) * near[..., None]
            count += near
        new = ~filled & (count > 0)
        picture[new] = total[new] / count[new][:, None]
        filled = filled | new
    return picture


def save(picture, path, quality=90):
    """Writes colours from 0 to 1, with the first row at the bottom."""
    h, w, _ = picture.shape
    image = bpy.data.images.new("paint", w, h, alpha=False)
    image.pixels.foreach_set(np.concatenate([np.clip(picture, 0, 1), np.ones((h, w, 1))], 2).astype(np.float32).ravel())
    image.file_format = "WEBP"
    image.filepath_raw = str(path)
    image.save(quality=quality)
    bpy.data.images.remove(image)
