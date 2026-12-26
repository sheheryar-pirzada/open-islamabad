"""How a person moves: each clip as the turn of every bone, frame by frame.

The axes are a body's own: x to its right, y ahead and z up. A turn is from the pose the body was
modelled in, so the same clip suits any body. While a foot is down it follows the ground at the clip's
own speed and the leg is bent to reach it, so nothing slides when the clip is played at the pace of the
player. While it is in the air the hip and knee bend as they do in people filmed walking and running.
"""
import math

import numpy as np

FPS = 30
# How each pace goes: metres a second, seconds a stride, and what share of it a foot is down. `hip`, `knee` and `ankle` are
# how far each is bent, in degrees, at some moments of a stride while the foot is in the air: rounded from the usual published
# averages for walking and running (Winter; Novacheck). A thigh is measured from straight down.
# `rise` is how far the hips go up and down, `sway` from side to side, `drop` how far they tip and `turn` how far they twist, with
# the chest twisting `chest` against them. The arms swing about `back` by `arm`, their elbows between `elbow` and that and `pump`.
GAITS = {
    "stroll": dict(speed=1.1, time=1.14, down=.63, strike=17, off=-52, rise=.021, sway=.024, drop=3.5, turn=4, chest=4, lean=1, arm=13, back=2, elbow=12, pump=9,
                   wide=7, inward=(5, 5), palm=-30, curl=20, straight=.993, narrow=.78,
                   hip=[(.7, 10), (.77, 21), (.84, 27), (.92, 27)], knee=[(.7, 55), (.745, 60), (.82, 44), (.91, 15)],
                 ankle=[(.7, -10), (.78, -2), (.87, 2)]),
    "walk": dict(speed=2.2, time=.84, down=.585, strike=24, off=-62, rise=.038, sway=.017, drop=4.5, turn=8, chest=8, lean=4, arm=25, back=3, elbow=20, pump=22,
                 wide=7, inward=(8, 8), palm=-24, curl=30, straight=.994, narrow=.62,
                 hip=[(.66, 8), (.74, 25), (.82, 34), (.91, 33)], knee=[(.66, 58), (.715, 66), (.8, 48), (.9, 17)],
                 ankle=[(.66, -14), (.75, -3), (.86, 3)]),
    "jog": dict(speed=4.0, time=.7, down=.31, strike=8, off=-56, rise=-.032, sway=.009, drop=4, turn=7, chest=10, lean=7, arm=30, back=10, elbow=84, pump=10,
                wide=12, inward=(3, 13), palm=-14, curl=62, straight=.985, narrow=.45,
                hip=[(.46, -15), (.58, 12), (.7, 34), (.82, 43), (.92, 37)], knee=[(.46, 56), (.58, 92), (.65, 98), (.76, 78), (.88, 36)],
                 ankle=[(.46, -20), (.6, -8), (.8, 2)]),
    "run": dict(speed=7.0, time=.6, down=.205, strike=1, off=-58, rise=-.030, sway=.005, drop=5, turn=10, chest=14, lean=11, arm=48, back=9, elbow=88, pump=14,
                wide=11, inward=(0, 13), palm=-8, curl=66, straight=.98, narrow=.3,
                hip=[(.34, -25), (.46, 4), (.6, 44), (.73, 64), (.87, 52)], knee=[(.34, 60), (.46, 107), (.55, 121), (.67, 106), (.8, 66), (.91, 32)],
                 ankle=[(.34, -24), (.5, -12), (.75, 2)]),
}
RUNS = ("jog", "run")
FINGERS = ("index", "middle", "ring", "pinky")


def rot(axis, degrees):
    a = np.asarray(axis, float)
    x, y, z = a / np.linalg.norm(a)
    c, s = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + s * k + (1 - c) * k @ k


X, Y, Z = np.eye(3)
pitch, roll, yaw = (lambda d: rot(X, d)), (lambda d: rot(Y, d)), (lambda d: rot(Z, d))
unit = lambda v: v / np.linalg.norm(v)
wave = lambda t: math.cos(2 * math.pi * t)
ease = lambda t: (lambda s: s * s * (3 - 2 * s))(min(max(t, 0), 1))


def frame(along, hinge):
    """Axes for a limb: down its length, and the axis its next joint turns on."""
    a = unit(along)
    h = unit(hinge - a * (hinge @ a))
    return np.stack([a, h, np.cross(a, h)], 1)


def curve(keys, t):
    """Smoothly through (time, value, slope) keys."""
    for (a, p, m), (b, q, n) in zip(keys, keys[1:]):
        if t <= b:
            d = b - a
            s = (t - a) / d
            return (2 * s**3 - 3 * s**2 + 1) * p + (s**3 - 2 * s**2 + s) * d * m + (3 * s**2 - 2 * s**3) * q + (s**3 - s**2) * d * n
    return keys[-1][1]


def through(keys, t, first, last):
    """Smoothly through (time, value) keys, without going past any of them. `first` and `last` are how fast it goes at the ends."""
    slope = [(q - p) / (b - a) for (a, p), (b, q) in zip(keys, keys[1:])]
    lean = [first] + [0 if m * n <= 0 else 2 * m * n / (m + n) for m, n in zip(slope, slope[1:])] + [last]
    return curve([(a, v, m) for (a, v), m in zip(keys, lean)], t)


class Mover:
    """Works out the turn of every bone of one body. `bones` is as Body.bones() gives them."""

    def __init__(self, bones):
        self.parent = {b: p for b, (p, _, _) in bones.items()}
        self.at = {b: h for b, (_, h, _) in bones.items()}
        self.tail = {b: t for b, (_, _, t) in bones.items()}
        at = self.at
        self.thigh = np.linalg.norm(at["calf_l"] - at["thigh_l"])
        self.shin = np.linalg.norm(at["foot_l"] - at["calf_l"])
        self.leg = self.thigh + self.shin
        self.ankle = at["foot_l"][2]
        self.toe = at["ball_l"][1] - at["foot_l"][1]  # ankle to the ball of the foot, along the ground
        self.heel = -.3 * self.toe
        self.size = self.leg / .863  # beside the man these gaits were timed on
        self.hip = at["thigh_l"][2]

    # --- a pose, from the hips out -------------------------------------------------

    def begin(self, shift=(0, 0, 0), hips=None):
        self.turn = {"pelvis": np.eye(3) if hips is None else hips}
        self.shift = np.asarray(shift, float)
        self.place = {"pelvis": self.at["pelvis"] + self.shift}

    def put(self, bone, world):
        self.turn[bone] = world
        p = self.parent[bone]
        self.place[bone] = self.place[p] + self.turn[p] @ (self.at[bone] - self.at[p])

    def trunk(self, chest, head, shrug=0):
        """The chest and head as turned in the world, shared out along the spine and neck."""
        hips = self.turn["pelvis"]
        for bone, share in (("spine_01", .3), ("spine_02", .65), ("spine_03", 1)):
            self.put(bone, blend(hips, chest, share))
        self.put("neck_01", blend(chest, head, .45))
        self.put("head", head)
        for side, s in (("l", -1), ("r", 1)):
            self.put(f"clavicle_{side}", chest @ roll(-s * shrug))

    def arm(self, side, swing, wide, elbow, inward=0, wrist=0, curl=25, thumb=12, palm=-28):
        """`swing` ahead, `wide` from the body, and `inward` how far the forearm turns across it. With a
        `palm` of 0 the thumbs are ahead on a hanging arm, and below that the backs of the hands turn that way."""
        s = -1 if side == "l" else 1
        chest = self.turn["spine_03"]
        upper, fore, hand = (f"{b}_{side}" for b in ("upperarm", "lowerarm", "hand"))
        a, b = unit(self.at[fore] - self.at[upper]), unit(self.at[hand] - self.at[fore])
        rest_hinge = np.cross(a, b)
        down = roll(-s * wide) @ pitch(swing)
        along = chest @ down @ -Z
        hinge = chest @ down @ yaw(s * inward) @ X
        ahead = rot(hinge, elbow) @ along
        self.put(upper, frame(along, hinge) @ frame(a, rest_hinge).T)
        # Turn the palm, half of it in the forearm.
        self.put(fore, rot(ahead, s * palm * .5) @ frame(ahead, hinge) @ frame(b, rest_hinge).T)
        self.hand(side, rot(ahead, s * palm * .5), wrist, curl, thumb)

    def hand(self, side, palm, wrist, curl, thumb=12):
        hand = f"hand_{side}"
        middle = unit(self.at[f"middle_02_{side}"] - self.at[f"middle_01_{side}"])
        across = unit(self.at[f"index_01_{side}"] - self.at[f"pinky_01_{side}"])
        if np.cross(across, middle) @ Z > 0:  # so that fingers curl towards the palm, which was modelled facing down
            across = -across
        flat = np.cross(across, middle)
        self.put(hand, palm @ self.turn[f"lowerarm_{side}"] @ rot(across, wrist))
        for k, finger in enumerate(FINGERS):
            # Modelled spread; bring them together.
            own = unit(self.at[f"{finger}_02_{side}"] - self.at[f"{finger}_01_{side}"])
            apart = math.degrees(math.atan2(np.cross(middle, own) @ flat, middle @ own))
            t = self.turn[hand] @ rot(flat, -.75 * apart)
            for joint, much in ((1, .8), (2, 1.1), (3, .7)):
                t = t @ rot(across, curl * much * (1 + .1 * k))
                self.put(f"{finger}_0{joint}_{side}", t)
        t = self.turn[hand]
        for joint in (1, 2, 3):
            t = t @ rot(across, thumb * .6)
            self.put(f"thumb_0{joint}_{side}", t)

    def step(self, side, ankle, tilt, out=6, toes=None, knee=(0, 0)):
        """Bend a leg to put the ankle somewhere. `tilt` lifts the toes, and `knee` moves the knee out."""
        s = -1 if side == "l" else 1
        thigh, calf, foot, ball = (f"{b}_{side}" for b in ("thigh", "calf", "foot", "ball"))
        self.put(thigh, np.eye(3))
        hip = self.place[thigh]
        reach = np.asarray(ankle, float) - hip
        far = min(np.linalg.norm(reach), self.leg * .9985)
        d = unit(reach)
        pole = yaw(-s * (out + knee[0])) @ Y
        hinge = unit(np.cross(d, pole))
        at_hip = math.degrees(math.acos(np.clip((self.thigh**2 + far**2 - self.shin**2) / (2 * self.thigh * far), -1, 1)))
        upper = rot(hinge, at_hip) @ d
        lower = unit(d * far - upper * self.thigh)
        a, b = unit(self.at[calf] - self.at[thigh]), unit(self.at[foot] - self.at[calf])
        self.put(thigh, frame(upper, hinge) @ frame(a, X).T)
        self.put(calf, frame(lower, hinge) @ frame(b, X).T)
        self.put(foot, yaw(-s * out) @ pitch(tilt))
        self.put(ball, yaw(-s * out) @ pitch(tilt * .25 if toes is None else toes))

    def angles(self, side):
        """How far a thigh is ahead and out, beside the hips and the pose it was modelled in, and the bend of the knee."""
        d = lambda bone, end, base: base.T @ self.turn[bone] @ unit(self.at[end] - self.at[bone])
        rest, now = unit(self.at[f"calf_{side}"] - self.at[f"thigh_{side}"]), d(f"thigh_{side}", f"calf_{side}", self.turn["pelvis"])
        ahead = lambda v: math.degrees(math.atan2(v[1], -v[2]))
        out = lambda v: math.degrees(math.atan2(v[0], math.hypot(v[1], v[2])))
        shin = d(f"calf_{side}", f"foot_{side}", self.turn["pelvis"])
        return ahead(now) - ahead(rest), out(now) - out(rest), max(math.degrees(math.acos(np.clip(now @ shin, -1, 1))), 0)

    def done(self):
        return dict(turn=self.turn, shift=self.shift, legs={side: self.angles(side) for side in "lr"})

    # --- walking and running --------------------------------------------------------

    def grounded(self, g, q):
        """A foot that is down, `q` of the way through its stride, which begins as it lands: the ankle, ahead and up, and its tilt."""
        down, run = g["down"], g["rise"] < 0
        flat, rise = (.15 if not run else .22) * down, (.40 if not run else .4) * down * min(1, 1 - 2.2 * (1 - self.size))
        if q < flat:
            angle = g["strike"] * (1 - ease(q / flat))
        else:  # the heel comes up slowly, and then the toes push off
            angle = g["off"] * max((q - rise) / (down - rise), 0) ** 1.9
        ahead = -.015 - .02 * g["lean"] / 4
        ball = g["speed"] * g["time"] * (down / 2 - q) + ahead * self.size + self.toe * .5
        # It turns about the heel, and then about the ball of the foot, which stays where it is.
        pivot, spot = (self.heel, ball - self.toe + self.heel) if angle > 0 else (self.toe, ball)
        c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        return np.array([spot - (pivot * c + self.ankle * s), -(pivot * s - self.ankle * c), angle])

    def bent(self, g, q, hip):
        """How the leg of a foot that is down is bent, from the side: the thigh, the knee and the ankle."""
        y, z, tilt = self.grounded(g, q)
        ahead, up = np.array([y, z]) - hip(q)
        far = min(math.hypot(ahead, up), self.leg * .9985)
        line = math.degrees(math.atan2(ahead, -up))
        inner = lambda a, b, c: math.degrees(math.acos(np.clip((a * a + b * b - c * c) / (2 * a * b), -1, 1)))
        thigh, knee = line + inner(self.thigh, far, self.shin), 180 - inner(self.thigh, self.shin, far)
        return np.array([thigh, knee, tilt - (thigh - knee)])

    def track(self, g, q, hip):
        """Where a foot is, whether up or down. `hip` gives where its hip is at any moment, ahead and up."""
        down = g["down"]
        if q <= down:
            return self.grounded(g, q)
        # It leaves the ground bent as it was, and comes back as it will be, going on at much the same rate.
        e = 2e-3
        off, on = self.bent(g, down, hip), self.bent(g, 0, hip)
        going, coming = (off - self.bent(g, down - e, hip)) / e, (self.bent(g, e, hip) - on) / e
        thigh, knee, ankle = (through([(down, off[i]), *g[joint], (1, on[i])], q, going[i] * fast, coming[i] * slow)
                              for i, (joint, fast, slow) in enumerate((("hip", .35, .5), ("knee", .7, 0), ("ankle", .2, 0))))
        a, b = math.radians(thigh), math.radians(thigh - knee)
        y, z = hip(q)
        out = np.array([y + self.thigh * math.sin(a) + self.shin * math.sin(b), z - self.thigh * math.cos(a) - self.shin * math.cos(b), thigh - knee + ankle])
        # The toes, and the heel, clear the ground.
        c, s = math.cos(math.radians(out[2])), math.sin(math.radians(out[2]))
        lowest = self.ankle * c - (self.toe * 1.35 if s < 0 else self.heel) * s
        out[1] = max(out[1], lowest + .010 * math.sin(math.pi * (q - down) / (1 - down)))
        return out

    def gait(self, name):
        g = dict(GAITS[name])
        # Shorter legs take the same strides, so each foot leaves the ground a little sooner, from further up on its toes.
        g["down"] *= 1 - .75 * (1 - self.size)
        g["off"] *= 1 + 1.2 * (1 - self.size)
        g["strike"] *= 1 + 1.5 * (1 - self.size)
        count, size, run = 48, self.size, g["rise"] < 0
        half = abs(self.at["thigh_l"][0]) * g["narrow"]  # how wide the feet fall
        middle = g["down"] / 2

        def carried(p, height):
            """The hips: highest over a straight leg in walking, and lowest over a bent one in running."""
            up = g["rise"] * size * wave(2 * (p - middle))
            if run:  # they drop faster than they rise again
                up += g["rise"] * size * .16 * math.sin(4 * math.pi * (p - middle))
            surge = (.010 if not run else .014) * size * math.sin(4 * math.pi * (p - middle) + (.4 if run else 0))
            return np.array([-g["sway"] * size * math.cos(2 * math.pi * (p - middle)), surge, height + up])

        def pose(p, height):
            side_ = math.cos(2 * math.pi * (p - middle))
            tilt = pitch(-g["lean"] * .7 - (1.0 if not run else 2.0) * wave(2 * (p - middle) + .1))
            hips = yaw(-g["turn"] * wave(p)) @ roll(g["drop"] * math.cos(2 * math.pi * (p - middle + .04))) @ tilt
            self.begin(carried(p, height), hips)
            # The chest goes against the hips, a moment later, and the head keeps nearly still.
            chest = yaw(g["chest"] * wave(p - .035)) @ roll(-.45 * g["drop"] * side_) @ pitch(-g["lean"] - (1.6 if run else .9) * wave(2 * (p - middle) - .12))
            head = yaw(g["chest"] * .08 * wave(p - .05)) @ pitch(-g["lean"] * .25 + .7 * wave(2 * (p - middle)))
            self.trunk(chest, head, shrug=2 if run else 0)
            for side, q, s in (("l", p, -1), ("r", (p + .5) % 1, 1)):
                def hip(when, q=q, side=side):
                    # Only how high and how far ahead matter here, and the twist of the hips moves that a little too.
                    at = carried((p + when - q) % 1, height)
                    twist = g["turn"] * wave(p + when - q) * (1 if side == "r" else -1)
                    return np.array([at[1] + abs(self.at["thigh_l"][0]) * -math.sin(math.radians(twist)) * 1.0, at[2] + self.hip])
                y, z, angle = self.track(g, q, hip)
                # The toes stay on the ground as the heel comes up, and hang a little just after.
                toes = 0 if q <= g["down"] and angle < 0 else angle
                if q > g["down"] and angle < 0:
                    toes = angle * ease((q - g["down"]) / .1) * .8
                x = s * half * (1 + (.25 if not run else .5) * math.sin(math.pi * max(q - g["down"], 0) / (1 - g["down"])))
                self.step(side, (x, y + self.at["thigh_l"][1], z), angle, out=3 if run else 7, toes=toes)
                # The arm goes with the other leg, and the forearm follows the upper arm.
                swing, late = -wave(q - .02), -wave(q - .07)
                near, far = g["inward"]
                forward = (1 + late) / 2
                bend = g["elbow"] + g["pump"] * (forward if not run else forward * 1.4 - .4 * math.cos(4 * math.pi * (q - .07)))
                self.arm(side, g["arm"] * swing - g["back"], g["wide"] - 2 * swing, bend, inward=near + (far - near) * forward,
                         wrist=(3 + 5 * -wave(q - .16)) if not run else 4, curl=g["curl"], palm=g["palm"], thumb=17 if not run else 24)
            return self.done()

        # As tall as the legs allow, short of locking straight.
        def reach(height):
            worst = 0
            for i in range(count):
                pose(i / count, height)
                for side, q in (("l", i / count), ("r", (i / count + .5) % 1)):
                    if q <= g["down"] * .9:
                        y, z, _ = self.grounded(g, q)
                        ankle = np.array([(-1 if side == "l" else 1) * half, y + self.at["thigh_l"][1], z])
                        worst = max(worst, np.linalg.norm(ankle - self.place[f"thigh_{side}"]))
            return worst / self.leg
        low, high = -.2, .02
        for _ in range(8):
            mid = (low + high) / 2
            low, high = (mid, high) if reach(mid) < g["straight"] else (low, mid)
        return [pose((i % count) / count, low) for i in range(count + 1)], count / g["time"]

    # --- the rest -------------------------------------------------------------------

    def idle(self):
        """Standing at ease: breathing, and the weight going slowly from one foot to the other."""
        count, out = 180, []
        for i in range(count + 1):
            t = i / count
            breath, shift, look = math.sin(2 * math.pi * 2 * t), math.sin(2 * math.pi * t), math.sin(2 * math.pi * t + 1.1)
            self.begin((.012 * shift - .008, -.004, -.012 + .0012 * breath), yaw(1.5 * shift - 2) @ roll(1.2 * shift + 1) @ pitch(-1))
            self.trunk(yaw(1.5) @ roll(-.6 * shift - .6) @ pitch(-.5 + .9 * breath), yaw(5 * look + 2) @ roll(.8 * shift) @ pitch(-1.5 + .7 * look), shrug=.9 * breath)
            foot = abs(self.at["thigh_l"][0])
            self.step("l", (-foot * .98, self.at["foot_l"][1] - .015, self.ankle), 0, out=9)
            self.step("r", (foot * 1.0, self.at["foot_r"][1] + .035, self.ankle), 0, out=13)
            for side, s in (("l", -1), ("r", 1)):
                self.arm(side, 1.5 * s + 1.2 * math.sin(2 * math.pi * t + .7 + s * .3), 8.5 + .5 * breath, 15 + 1.5 * shift * s, inward=20, wrist=5, curl=22 + 2 * shift)
            out.append(self.done())
        return out, FPS

    def air(self):
        """Off the ground, arms out for balance."""
        count, out = 40, []
        for i in range(count + 1):
            w = math.sin(2 * math.pi * i / count)
            self.begin((0, 0, 0), pitch(-6))
            self.trunk(pitch(-9 + w), pitch(-6))
            y = self.at["thigh_l"][1]
            self.step("l", (-.09, y + .16, .36 * self.size + .01 * w), -22, toes=-10)
            self.step("r", (.1, y - .2, .22 * self.size - .012 * w), -46, toes=-22)
            self.arm("l", 4 + 5 * w, 42 + 3 * w, 48, inward=24, curl=28)
            self.arm("r", 24 - 5 * w, 36 + 3 * w, 56, inward=24, curl=28)
            out.append(self.done())
        return out, FPS

    def sit(self):
        """At the wheel. The game moves the arms to it."""
        self.begin((0, 0, 0), pitch(16))
        self.trunk(pitch(12), pitch(-1))
        for side, s in (("l", -1), ("r", 1)):
            hip = self.place["pelvis"] + self.turn["pelvis"] @ (self.at[f"thigh_{side}"] - self.at["pelvis"])
            ahead, drop = math.radians(12), math.radians(34)
            knee = hip + self.thigh * np.array([s * .12, math.cos(ahead), math.sin(ahead)])
            self.step(side, knee + self.shin * np.array([0, math.sin(drop + .12), -math.cos(drop + .12)]), 22, out=5, toes=22)
            self.arm(side, 50, 10, 45, inward=16, curl=58, thumb=20, palm=-70)
        return [self.done()] * 2, FPS

    def hang(self):
        """Sitting back in a harness, holding the brake lines."""
        count, out = 90, []
        for i in range(count + 1):
            w = math.sin(2 * math.pi * i / count)
            self.begin((0, 0, 0), pitch(26))
            self.trunk(pitch(13), pitch(-3 + 1.5 * w))
            for side, s in (("l", -1), ("r", 1)):
                hip = self.place["pelvis"] + self.turn["pelvis"] @ (self.at[f"thigh_{side}"] - self.at["pelvis"])
                ahead = math.radians(2 + 2 * w * s)
                knee = hip + self.thigh * np.array([s * .1, math.cos(ahead), math.sin(ahead)])
                bend = math.radians(24 + 4 * w * s)
                self.step(side, knee + self.shin * np.array([0, math.sin(bend), -math.cos(bend)]), -14, out=5, toes=-8)
                self.arm(side, 148 + 2 * w, 14, 42, inward=-14, curl=66, thumb=24, palm=-70)
            out.append(self.done())
        return out, FPS

    def clips(self):
        """Name: poses, and how many go by in a second."""
        return {"idle": self.idle(), **{name: self.gait(name) for name in GAITS}, "air": self.air(), "sit": self.sit(), "hang": self.hang()}


def blend(a, b, share):
    """Part of the way from one turn to another."""
    d = a.T @ b
    angle = math.acos(np.clip((np.trace(d) - 1) / 2, -1, 1))
    if angle < 1e-6:
        return b
    axis = np.array([d[2, 1] - d[1, 2], d[0, 2] - d[2, 0], d[1, 0] - d[0, 1]])
    return a @ rot(axis, math.degrees(angle) * share)


def flaps(poses, sitting):
    """The four quarters of a long shirt's skirt, pushed about by the legs: how far each is swung ahead and out."""
    soft = lambda *v: math.log(sum(math.exp(.2 * x) for x in v)) / .2
    out = []
    for pose in poses:
        one = {}
        for side, other in (("l", "r"), ("r", "l")):
            (ahead, wide, knee), (far, _, _) = pose["legs"][side], pose["legs"][other]
            if sitting:
                front, back = ahead + 3, ahead - 12
            else:
                front = max(soft(ahead, .5 * far, -4), -4)
                back = min(-soft(-(ahead - .22 * knee), -.5 * far, -4), 2)
            one[f"skirt_f{side}"], one[f"skirt_b{side}"] = (front, wide), (back, wide)
        out.append(one)
    return out
