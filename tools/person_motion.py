"""How a person moves: each clip as the turn of every bone, frame by frame.

The axes are a body's own: x to its right, y ahead and z up. A turn is from the pose the body was
modelled in, so the same clip suits any body. Feet follow the ground at the clip's own speed and
the legs are bent to reach them, so nothing slides when the clip is played at the pace of the player.
"""
import math

import numpy as np

FPS = 30
# How each pace goes: metres a second, seconds a stride, and what share of it a foot is down.
GAITS = {
    "stroll": dict(speed=1.1, time=1.14, down=.62, strike=16, off=-48, high=.105, kick=.16, bob=.016, sway=.022, turn=4, chest=5,
                   lean=1.5, arm=15, back=1, elbow=17, pump=8, wide=8, ahead=-.01, curl=24),
    "walk": dict(speed=2.0, time=.86, down=.585, strike=21, off=-58, high=.12, kick=.21, bob=.022, sway=.02, turn=7, chest=9,
                 lean=4, arm=27, back=2, elbow=30, pump=16, wide=9, ahead=-.02, curl=30),
    "jog": dict(speed=4.0, time=.7, down=.37, strike=9, off=-56, high=.17, kick=.33, bob=-.032, sway=.012, turn=7, chest=12,
                lean=8, arm=33, back=8, elbow=82, pump=16, wide=13, ahead=-.07, curl=55),
    "run": dict(speed=7.0, time=.6, down=.245, strike=2, off=-60, high=.27, kick=.47, bob=-.036, sway=.008, turn=10, chest=16,
                lean=12, arm=47, back=8, elbow=92, pump=24, wide=12, ahead=-.15, curl=62),
}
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

    def arm(self, side, swing, wide, elbow, inward=0, wrist=0, curl=25, thumb=12, palm=-70):
        """`swing` ahead, `wide` from the body, and `inward` how far the forearm turns across it."""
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
        # The body was modelled palms down. Turn them in, half of it in the forearm.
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

    def track(self, g, p):
        """One foot `p` of the way through its stride, which begins as it lands: the ankle, ahead and up, and its tilt."""
        size = self.size
        stride = g["speed"] * g["time"]
        down, strike, off = g["down"], g["strike"], g["off"]

        def tilt(q):
            flat, rise = .16 * down, (.62 if g["bob"] > 0 else .42) * down
            if q < flat:
                return strike * (1 - ease(q / flat))
            return off * ((q - rise) / (down - rise)) ** 1.7 if q > rise else 0

        def grounded(q):
            ball = stride * (down / 2 - q) + g["ahead"] * size + self.toe * .5
            angle = tilt(q)
            pivot, spot = (self.heel, ball - self.toe + self.heel) if angle > 0 else (self.toe, ball)
            c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
            return np.array([spot - (pivot * c + self.ankle * s), -(pivot * s - self.ankle * c), angle])

        if p <= down:
            return grounded(p)
        e = 1e-3
        a, z = grounded(down), grounded(0)
        va, vz = (a - grounded(down - e)) / e, (grounded(e) - z) / e
        va[2], vz[2] = np.clip(va[2], -500, 0), 0
        air = 1 - down
        back, through = down + .36 * air, down + .68 * air
        run = g["bob"] < 0
        middle = (.5 * a[0] + .5 * z[0])
        ys = [(down, a[0], va[0] * .55), (back, a[0] + (.16 if run else .24) * (z[0] - a[0]), (z[0] - a[0]) / air * (.9 if run else 1.3)),
              (through, middle + .28 * (z[0] - middle) + (.12 if run else .08) * size, (z[0] - a[0]) / air * 1.45), (1, z[0], vz[0])]
        zs = [(down, a[1], va[1] * .8), (back, self.ankle + g["kick"] * size, 0), (through, self.ankle + g["high"] * size, -(.9 if run else .28) * size),
              (1, z[1], vz[1] if run else 0)]
        ts = [(down, a[2], va[2] * .5), (back, off * (1.35 if run else 1.05), 60 if run else 160), (through, off * (.35 if run else .02), 190), (1, z[2], 0)]
        return np.array([curve(ys, p), curve(zs, p), curve(ts, p)])

    def gait(self, name):
        g = GAITS[name]
        count = max(round(g["time"] * FPS * 1.6), 28)
        size, run = self.size, g["bob"] < 0
        half = abs(self.at["thigh_l"][0]) * (.62 if run else .8)  # how wide the feet fall

        def pose(p, height):
            mid = g["down"] / 2
            bob = g["bob"] * size * wave(2 * (p - mid))
            sway = -g["sway"] * size * math.cos(2 * math.pi * (p - mid))
            surge = .012 * size * math.sin(4 * math.pi * (p - mid))
            hips = yaw(-g["turn"] * wave(p)) @ roll((3.2 if not run else 4) * math.cos(2 * math.pi * (p - mid))) @ pitch(-g["lean"] * .75)
            self.begin((sway, surge, height + bob), hips)
            chest = yaw(g["chest"] * wave(p - .02)) @ roll(-1.6 * math.cos(2 * math.pi * (p - mid))) @ pitch(-g["lean"] - (1.5 if run else .8) * wave(2 * p))
            head = yaw(g["chest"] * .12 * wave(p)) @ pitch(-g["lean"] * .3 + .8 * wave(2 * p + .1))
            self.trunk(chest, head, shrug=3 if run else 0)
            for side, q, s in (("l", p, -1), ("r", (p + .5) % 1, 1)):
                y, z, tilt = self.track(g, q)
                # Toes stay on the ground as the heel comes up.
                toes = 0 if q <= g["down"] and tilt < 0 else tilt * (.35 if tilt < 0 else 1)
                if g["down"] < q < g["down"] + .12:
                    toes = tilt * .35 * ease((q - g["down"]) / .12)
                self.step(side, (s * half, y + self.at["thigh_l"][1], z), tilt, out=3 if run else 7, toes=toes)
                swing = -wave(q - .03)
                bend = g["elbow"] + g["pump"] * (-wave(q - .1) if run else -wave(q - .08))
                self.arm(side, g["arm"] * swing - g["back"], g["wide"] - 3 * swing, bend, inward=(24 + 14 * swing) if run else 14 + 6 * swing,
                         wrist=4 + 5 * wave(q - .2), curl=g["curl"])
            return self.done()

        # As tall as the legs allow, short of locking straight.
        def reach(height):
            worst = 0
            for i in range(48):
                pose(i / 48, height)
                for side, q in (("l", i / 48), ("r", (i / 48 + .5) % 1)):
                    if q <= g["down"] or q > .93:
                        y, z, _ = self.track(g, q)
                        ankle = np.array([(-1 if side == "l" else 1) * half, y + self.at["thigh_l"][1], z])
                        worst = max(worst, np.linalg.norm(ankle - self.place[f"thigh_{side}"]))
            return worst / self.leg
        low, high = -.2, .02
        for _ in range(9):
            middle = (low + high) / 2
            low, high = (middle, high) if reach(middle) < (.99 if run else .994) else (low, middle)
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
            self.arm(side, 50, 10, 45, inward=16, curl=58, thumb=20)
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
                self.arm(side, 148 + 2 * w, 14, 42, inward=-14, curl=66, thumb=24)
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
