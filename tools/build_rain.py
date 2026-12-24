"""Model rain in Blender and photograph it for the game: drops as they fall past, splashes, and rain in the distance.

    npm run rain

Writes art/blender/rain.blend, to look at or adjust, and public/models/sky for the game:

  rain.webp         on the left, STREAKS falling drops side by side, blurred by their speed as an eye sees them.
                    On the right, a splash from its start to its end, in rows from the top left.
  rain-sheet.webp   a great many drops further off, which repeats both ways.

The drops are water, and what shows in them is the sky above and the ground below, upside down. Red, green and
blue are all how bright that is, where 1 is the sky at the horizon. Alpha is how much of the view it takes up.
src/rain.ts has the same numbers.
"""
import math
import random
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
SKY = ROOT / "public/models/sky"
DRAFT = "--draft" in sys.argv

HALF = 512  # pixels down the first picture, and across each half of it
STREAKS = 8
FRAMES = 16  # of the splash, four to a row
WIDE = .1  # of a streak against its length, as photographed
SPLASH = 2.2  # units across the picture of a splash, whose crown is about one wide
SHEET = (512, 1024)  # pixels
FIELD = (3.0, 6.0)  # metres that the sheet shows
KEYS = 17  # moments in the fall of a drop at which its shape is given


# --- scene -------------------------------------------------------------------

def studio():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Raw"
    settings = scene.render.image_settings
    settings.file_format, settings.color_mode, settings.color_depth = "OPEN_EXR", "RGBA", "32"
    look = scene.cycles
    look.use_adaptive_sampling = False
    look.use_denoising = False
    look.max_bounces = look.transmission_bounces = 10
    scene.render.motion_blur_shutter = 1
    scene.render.motion_blur_position = "START"

    # Overcast above, a paler band at the horizon and dark ground.
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    where = nodes.new("ShaderNodeTexCoord")
    apart = nodes.new("ShaderNodeSeparateXYZ")
    ramp = nodes.new("ShaderNodeValToRGB")
    half = nodes.new("ShaderNodeMath")
    half.operation = "MULTIPLY_ADD"
    half.inputs[1].default_value = half.inputs[2].default_value = .5
    links.new(where.outputs["Generated"], apart.inputs[0])
    links.new(apart.outputs["Z"], half.inputs[0])
    links.new(half.outputs[0], ramp.inputs[0])
    stops = ramp.color_ramp.elements
    for at, tone in ((0, .1), (.47, .22), (.51, 1), (.65, .85), (1, 1.5)):
        stop = stops[0] if at == 0 else stops[-1] if at == 1 else stops.new(at)
        stop.position, stop.color = at, (tone, tone, tone, 1)
    links.new(ramp.outputs[0], next(n for n in nodes if n.type == "BACKGROUND").inputs[0])
    scene.world = world

    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.type = "ORTHO"
    scene.collection.objects.link(camera)
    scene.camera = camera
    return camera


def water():
    made = bpy.data.materials.new("water")
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    nodes.clear()
    glass = nodes.new("ShaderNodeBsdfGlass")
    glass.inputs["Roughness"].default_value = 0
    glass.inputs["IOR"].default_value = 1.33
    links.new(glass.outputs[0], nodes.new("ShaderNodeOutputMaterial").inputs["Surface"])
    return made


def photograph(size, samples, folder, name):
    """How bright what is seen is, and how much of each pixel it takes up. The first row is the top."""
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.cycles.samples = 16 if DRAFT else samples
    scene.render.filepath = str(folder / f"{name}.exr")
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    image.colorspace_settings.name = "Non-Color"
    pixels = np.empty(size[0] * size[1] * 4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    pixels = pixels.reshape(size[1], size[0], 4)[::-1]
    alpha = pixels[..., 3]
    # Colours are multiplied by alpha already. Nothing is there to be seen where there is none of it.
    return np.where(alpha > .004, pixels[..., :3].mean(2) / np.maximum(alpha, .004), .8), alpha


def save(name, bright, alpha, quality=90):
    a = np.stack([bright / 1.6] * 3 + [np.maximum(alpha, 1 / 255)], 2)[::-1]  # with none at all, WEBP would throw the colour away
    h, w = a.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=True)
    image.colorspace_settings.name = "Non-Color"
    image.alpha_mode = "CHANNEL_PACKED"
    image.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel())
    image.file_format = "WEBP"
    SKY.mkdir(parents=True, exist_ok=True)
    path = SKY / f"{name}.webp"
    image.save(filepath=str(path), quality=quality)
    bpy.data.images.remove(image)
    print(f"{name}.webp {w} x {h}, {path.stat().st_size / 1024:.0f} KB")


def ball(stuff, rings=16):
    mesh = bpy.data.meshes.new("drop")
    points, faces = [Vector((0, 0, 1))], []
    sides = rings * 2
    for i in range(1, rings):
        a = math.pi * i / rings
        # Falling flattens a drop underneath.
        flat = .82 if a > math.pi / 2 else 1
        points += [Vector((math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a) * flat))
                   for b in (k / sides * math.tau for k in range(sides))]
    points.append(Vector((0, 0, -.82)))
    last = len(points) - 1
    for k in range(sides):
        n = (k + 1) % sides
        faces.append((0, 1 + k, 1 + n))
        faces.append((last, last - sides + n, last - sides + k))
        for i in range(rings - 2):
            a, b = 1 + i * sides, 1 + (i + 1) * sides
            faces.append((a + k, b + k, b + n, a + n))
    mesh.from_pydata(points, [], faces)
    mesh.shade_smooth()
    mesh.materials.append(stuff)
    return mesh


def put(name, mesh, group, at=(0, 0, 0), size=1.0):
    ob = bpy.data.objects.new(name, mesh)
    ob.location, ob.scale = at, (size,) * 3
    group.objects.link(ob)
    return ob


def fall(ob, start, drop, radius, wobble, phase, beats):
    """Let it fall `drop` in one frame, wider and narrower by turns, as real drops shiver on the way down."""
    for k in range(KEYS):
        t = k / (KEYS - 1)
        swell = 1 + wobble * math.sin(phase + t * beats * math.tau)
        ob.location = (start[0], start[1], start[2] - drop * t)
        ob.scale = (radius * swell, radius * swell, radius / swell ** 2)
        for path in ("location", "scale"):
            ob.keyframe_insert(path, frame=1 + t)
    ob.cycles.use_motion_blur = True
    ob.cycles.motion_steps = 5


def group(name):
    made = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(made)
    return made


# --- drops -------------------------------------------------------------------

def streaks(camera, drop, folder):
    rng = random.Random(2)
    here = group("streaks")
    for k in range(STREAKS):
        radius = WIDE * rng.uniform(.2, .36)
        fall(put(f"drop-{k}", drop, here), ((k + .5) * WIDE, 0, .97), .94, radius, rng.uniform(.04, .16), rng.uniform(0, 6), rng.uniform(1.5, 4))
    camera.location, camera.rotation_euler = (STREAKS * WIDE / 2, -5, .5), (math.pi / 2, 0, 0)
    camera.data.ortho_scale = 1  # the longer side
    bpy.context.scene.render.use_motion_blur = True
    w = round(HALF * STREAKS * WIDE)
    bright, alpha = photograph((w, HALF), 1024, folder, "streaks")
    here.hide_render = True
    # Stretch each to fill its column, and let it come and go at the ends.
    across = (np.arange(HALF) + .5) / HALF * w - .5
    low = np.clip(np.floor(across).astype(int), 0, w - 2)
    share = np.clip(across - low, 0, 1)
    bright, alpha = (a[:, low] * (1 - share) + a[:, low + 1] * share for a in (bright, alpha))
    along = np.linspace(0, 1, HALF)
    alpha = alpha * (np.clip(along / .45, 0, 1) * np.clip((1 - along) / .12, 0, 1))[:, None]
    # As much of the view as the drop covers is not much, so make the most of the numbers there are.
    peak = np.array([alpha[:, k * HALF // STREAKS:(k + 1) * HALF // STREAKS].max() for k in range(STREAKS)])
    return bright, alpha / np.repeat(peak, HALF // STREAKS)[None]


def sheet(camera, drop, folder):
    rng = random.Random(8)
    here = group("sheet")
    w, h = FIELD
    for k in range(60 if DRAFT else 520):
        # Few near and many far, and those that are near look longer and wider.
        near = rng.random() ** 2.2
        long, radius = .22 + .5 * near, .0032 + .0068 * near
        x, z, y = rng.uniform(0, w), rng.uniform(0, h), rng.uniform(0, 1)
        wobble, phase, beats = rng.uniform(.03, .12), rng.uniform(0, 6), rng.uniform(1, 3)
        for i in (-1, 0, 1):
            for j in (0, 1):
                if -.05 < x + i * w < w + .05 and z + j * h - long < h + .05:
                    fall(put(f"far-{k}", drop, here), (x + i * w, y, z + j * h), long, radius, wobble, phase, beats)
    camera.location, camera.rotation_euler = (w / 2, -5, h / 2), (math.pi / 2, 0, 0)
    camera.data.ortho_scale = max(w, h)
    bpy.context.scene.render.use_motion_blur = True
    bright, alpha = photograph(SHEET, 256, folder, "sheet")
    here.hide_render = True
    return bright, alpha / np.percentile(alpha, 99.7)


# --- the splash --------------------------------------------------------------

def crown(t, stuff, drop, here, rng_seed=4):
    """A drop has hit wet ground: a ring of water stands up, breaks into beads at its rim, and falls back. `t` goes from 0 to 1."""
    rng = random.Random(rng_seed)
    fingers = 15
    lean = [rng.uniform(.75, 1.25) for _ in range(fingers)]
    turn = [(k + rng.uniform(-.25, .25)) / fingers * math.tau for k in range(fingers)]
    radius = .1 + .46 * t ** .5
    tall = .62 * math.sin(math.pi * min(t / .72, 1)) ** .8 if t < .72 else 0
    if tall > .02:
        sides, rows = 180, 14
        points, faces = [], []
        thin = .028 * (1 - .55 * t)
        for skin in (1, -1):
            for i in range(rows + 1):
                v = i / rows
                for k in range(sides):
                    a = k / sides * math.tau
                    near = min(range(fingers), key=lambda f: abs(math.remainder(a - turn[f], math.tau)))
                    off = abs(math.remainder(a - turn[near], math.tau)) * fingers / math.tau
                    # The rim is drawn up into fingers, the more so the longer it has stood.
                    up = tall * (1 - .55 * min(t * 2.2, 1) * min(off * 2, 1) ** .7) * lean[near] ** .6
                    out = radius * (1 + .1 * math.exp(-v * 7) + .34 * v * v) + skin * thin * (1.1 - .75 * v) * .5
                    points.append((math.cos(a) * out, math.sin(a) * out, up * v))
        ring = (rows + 1) * sides
        for i in range(rows):
            for k in range(sides):
                n = (k + 1) % sides
                a, b = i * sides, (i + 1) * sides
                faces.append((a + k, a + n, b + n, b + k))
                faces.append((ring + a + k, ring + b + k, ring + b + n, ring + a + n))
        for k in range(sides):
            n, top = (k + 1) % sides, rows * sides
            faces.append((top + k, top + n, ring + top + n, ring + top + k))
            faces.append((k, ring + k, ring + n, n))
        mesh = bpy.data.meshes.new("crown")
        mesh.from_pydata(points, [], faces)
        mesh.shade_smooth()
        mesh.materials.append(stuff)
        put("crown", mesh, here)
    for f in range(fingers):  # a bead at each tip
        if tall > .08:
            up = tall * lean[f] ** .6
            put("bead", drop, here, (math.cos(turn[f]) * radius * 1.36, math.sin(turn[f]) * radius * 1.36, up), .03 * lean[f])
    for _ in range(34):  # and those that have been thrown off
        a, start = rng.uniform(0, math.tau), rng.uniform(.04, .4)
        out, up, size = rng.uniform(.35, 1.05), rng.uniform(1.6, 3.4), rng.uniform(.011, .03)
        since = t - start
        z = .25 * math.sin(math.pi * min(start / .72, 1)) + up * since - 4.6 * since * since
        r = .1 + .46 * start ** .5 + out * since
        if since > 0 and z > 0 and r < SPLASH / 2 - .06:
            put("thrown", drop, here, (math.cos(a) * r, math.sin(a) * r, z), size)
    if t > .5:  # last, a little column from the middle
        rise = math.sin(math.pi * (t - .5) / .56)
        for i in range(7):
            put("column", drop, here, (0, 0, .34 * rise * i / 6), .055 * (1 - .09 * i) * rise ** .5)


def splash(camera, stuff, drop, folder):
    scene = bpy.context.scene
    scene.render.use_motion_blur = False
    # Wet ground shines, and it is right behind the splash.
    ramp = next(n for n in scene.world.node_tree.nodes if n.type == "VALTORGB").color_ramp
    for stop, tone in zip(ramp.elements, (.5, .75)):
        stop.color = (tone, tone, tone, 1)
    n = HALF // 4
    bright, alpha = np.zeros((HALF, HALF), np.float32), np.zeros((HALF, HALF), np.float32)
    up = math.radians(16)
    camera.data.ortho_scale = SPLASH
    # The ground is an eighth of the way up the picture.
    camera.location = Vector((0, -math.cos(up), math.sin(up))) * 6 + Vector((0, 0, SPLASH * .375 / math.cos(up)))
    camera.rotation_euler = (math.pi / 2 - up, 0, 0)
    for k in range(FRAMES):
        here = group(f"splash-{k:02}")
        t = (k + .6) / FRAMES
        crown(t, stuff, drop, here)
        b, a = photograph((n, n), 192, folder, f"splash-{k}")
        here.hide_render = True
        here.hide_viewport = k != 5
        spot = np.s_[k // 4 * n:(k // 4 + 1) * n, k % 4 * n:(k % 4 + 1) * n]
        edge = np.minimum(np.arange(n), np.arange(n)[::-1])
        bright[spot] = b
        alpha[spot] = a * np.clip(np.minimum(edge[:, None], edge[None]) / 4, 0, 1) * min(1, (1 - t) * 3)
    return bright, alpha


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    camera = studio()
    stuff = water()
    drop = ball(stuff)
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        falling, far = streaks(camera, drop, folder), sheet(camera, drop, folder)
        parts = falling, splash(camera, stuff, drop, folder)
        save("rain", *(np.concatenate(pair, 1) for pair in zip(*parts)))
        save("rain-sheet", *far, quality=80)
    bpy.context.scene.render.filepath = "//"
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/rain.blend"), compress=True)


main()
