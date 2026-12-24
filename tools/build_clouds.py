"""Model clouds in Blender and photograph them for the game: heaped ones that stand in the sky, and the sheet of an overcast day.

    npm run clouds

Writes art/blender/clouds.blend, to look at or adjust, and public/models/sky for the game:

  cumulus-a.webp   four clouds across and five heights to see them from down. Red, green and blue are how
                   bright they are with the light from the right, the left and above. Alpha is the cloud.
  cumulus-b.webp   the same from below, from the eye and from behind.
  overcast.webp    a sheet of cloud from below, which repeats. Red is the light that comes through it, green
                   and blue how much brighter it is lit from +x and from +y than from the other side, about
                   a half, and alpha is how thick it is.

Any light at all can be made up from those six, so the same pictures do at noon, at sunset and under the moon:
see src/clouds.ts. Lights are measured so that 1 is what a white wall facing them would send back, and the
pictures of the heaped ones are brighter than that by BRIGHT.

It takes an hour or so. With --only cumulus or --only overcast just that is made, and --draft is quick and rough.
--keep leaves the photographs in a folder, and those already there are not taken again. With --heap as well, only
those of one cloud are taken, so that several can be done side by side.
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
ARGS = sys.argv[1:]
DRAFT = "--draft" in ARGS
ONLY = ARGS[ARGS.index("--only") + 1] if "--only" in ARGS else ""
HEAP = int(ARGS[ARGS.index("--heap") + 1]) if "--heap" in ARGS else None
KEEP = Path(ARGS[ARGS.index("--keep") + 1]) if "--keep" in ARGS else None

TILE = (128, 80) if DRAFT else (512, 320)  # pixels for each cloud, seen from each height
FRAME = (2.4, 1.5)  # and how much of the world that takes in
HEIGHTS = (-78, -42, -8, 30, 75)  # degrees that the eye is above the cloud. The same numbers are in src/clouds.ts.
SHEET, PATCH, LAP = 256 if DRAFT else 768, 6.0, 1.2  # pixels, how much of the sheet repeats, and how much is seen twice to hide the joins
BRIGHT = 1.6  # the pictures are brighter than the clouds by this, to make the most of them, and by half that from behind
LIGHTS = {  # where the light comes from, as the camera sees it
    "right": (1, 0, 0), "left": (-1, 0, 0), "above": (0, 1, 0), "below": (0, -1, 0), "front": (0, 0, 1), "behind": (0, 0, -1),
}


# --- heaps -------------------------------------------------------------------

def on_ball(rng, low=-.25):
    """A direction, though not far below level."""
    while True:
        v = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
        if v.z > low:
            return v


def heap(seed, towers, base):
    """Balls upon balls upon balls, as a cloud boils up. `towers` are x, y, radius and height, and the base is flat."""
    rng = random.Random(seed)
    balls = []
    for x, y, radius, height in towers:
        z = base + radius * .45
        r = radius
        while True:
            balls.append((Vector((x, y, z)), r, 0))
            if z + r >= base + height:
                break
            z += r * rng.uniform(.45, .7)
            r *= rng.uniform(.8, .97)
            x += rng.uniform(-.25, .25) * r
            y += rng.uniform(-.25, .25) * r
    for level, (many, share) in enumerate((((13), (.34, .56)), (9, (.3, .5)), (6, (.3, .5))), 1):
        for centre, r, _ in [b for b in balls if b[2] == level - 1]:
            for _ in range(many):
                way = on_ball(rng)
                small = r * rng.uniform(*share)
                balls.append((centre + way * (r - small * .25), small, level))
    out = []
    for centre, r, _ in balls:
        if centre.z < base + r * .3:  # nothing hangs down
            centre = Vector((centre.x, centre.y, base + r * .3))
        out.append((centre, r))
    return out


# Wide and low, a middling one, a tall one, and a long bank of them.
HEAPS = [
    (3, [(-.62, .05, .2, .3), (-.28, -.1, .27, .42), (.1, .08, .3, .46), (.45, -.05, .24, .36), (.76, .06, .15, .2)], -.26),
    (12, [(-.84, .02, .14, .2), (-.54, .06, .23, .36), (-.2, -.1, .29, .5), (.18, .06, .37, .84), (.54, -.08, .25, .44), (.82, .04, .14, .2)], -.42),
    (24, [(-.42, .05, .3, .56), (-.08, -.05, .4, 1.12), (.26, .1, .38, .92), (.6, -.05, .25, .46), (-.72, -.02, .18, .28)], -.6),
    (37, [(-.88, .02, .15, .2), (-.6, -.05, .2, .36), (-.28, .1, .2, .28), (.02, -.04, .23, .44), (.34, .08, .19, .27), (.62, -.02, .21, .33), (.9, .03, .13, .16)], -.24),
]


# --- the overcast ------------------------------------------------------------

def rolls():
    """Puffs all over a square that repeats, crowded in some places and thin in others."""
    rng = random.Random(5)
    out = []
    half = PATCH / 2

    # Waves of all sizes that fit in the square a whole number of times, so that it repeats.
    waves = []
    for i in range(-9, 10):
        for j in range(10):
            size = math.hypot(i, j)
            if 2 <= size <= 9:
                waves.append((i / PATCH * math.tau, j / PATCH * math.tau, rng.uniform(0, math.tau), rng.gauss(0, 1) / size))
    evens = math.sqrt(sum(w[3] ** 2 for w in waves) / 2)

    def crowd(x, y):
        return sum(big * math.cos(x * a + y * b + start) for a, b, start, big in waves) / evens

    for _ in range(5200):
        x, y = rng.uniform(-half, half), rng.uniform(-half, half)
        deep = crowd(x, y)
        r = max(.08, .17 + .035 * deep) * rng.uniform(.6, 1.35)
        z = rng.uniform(-.06, .08) - .11 * max(deep, 0) * rng.random()
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                u, v = x + i * PATCH, y + j * PATCH
                if max(abs(u), abs(v)) < half + LAP + .4:
                    out.append((Vector((u, v, z)), r))
    return out


# --- cloud -------------------------------------------------------------------

def vapour(density):
    """What all the clouds are made of: next to no light is lost in it, only sent another way."""
    made = bpy.data.materials.new("vapour")
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    nodes.clear()
    grid = nodes.new("ShaderNodeAttribute")
    grid.attribute_name = "density"
    thick = nodes.new("ShaderNodeMath")
    thick.operation = "MULTIPLY"
    thick.inputs[1].default_value = density
    volume = nodes.new("ShaderNodeVolumeScatter")
    volume.inputs["Color"].default_value = (.9985, .9985, .9985, 1)
    volume.inputs["Anisotropy"].default_value = .55
    out = nodes.new("ShaderNodeOutputMaterial")
    links.new(grid.outputs["Fac"], thick.inputs[0])
    links.new(thick.outputs[0], volume.inputs["Density"])
    links.new(volume.outputs[0], out.inputs["Volume"])
    return made


def cloud(name, balls, stuff, cell, low, high, base=None, lumpy=.9, wispy=.7, sharp=2.2):
    """A volume in the box from `low` to `high`. The balls only say roughly where the cloud is, and noise breaks up their edges.
    `cell` is how fine it is, and above `base` is where the ragged underside gives way to firm heaps."""
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([b[0] for b in balls], [], [])
    mesh.attributes.new("size", "FLOAT", "POINT").data.foreach_set("value", [b[1] for b in balls])
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(ob)
    tree = bpy.data.node_groups.new(name, "GeometryNodeTree")
    for way in ("INPUT", "OUTPUT"):
        tree.interface.new_socket("Geometry", in_out=way, socket_type="NodeSocketGeometry")
    nodes, links = tree.nodes, tree.links

    def node(kind, *given, **choices):
        """`given` are its first inputs in order, and `choices` others by name, with _ for a space."""
        made = nodes.new(kind)
        pairs = list(zip([s for s in made.inputs if s.enabled], given))
        for key, value in choices.items():
            pairs.append((made.inputs[key.replace("_", " ")], value))
        for socket, value in pairs:
            if isinstance(value, bpy.types.NodeSocket):
                links.new(value, socket)
            elif value is not None:
                socket.default_value = value
        return made

    def maths(kind, *given, clamp=False):
        made = nodes.new("ShaderNodeMath")
        made.operation, made.use_clamp = kind, clamp
        for socket, value in zip(made.inputs, given):
            if isinstance(value, bpy.types.NodeSocket):
                links.new(value, socket)
            else:
                socket.default_value = value
        return made.outputs[0]

    entry, result = nodes.new("NodeGroupInput"), nodes.new("NodeGroupOutput")
    size = nodes.new("GeometryNodeInputNamedAttribute")
    size.data_type = "FLOAT"
    size.inputs["Name"].default_value = "size"
    size = next(s for s in size.outputs if s.enabled)
    points = node("GeometryNodeMeshToPoints", entry.outputs[0], Radius=size)
    fill = node("GeometryNodePointsToVolume", points.outputs[0], Resolution_Mode="Size", Voxel_Size=cell * 1.6, Density=1, Radius=size)
    rough = node("GeometryNodeGetNamedGrid", fill.outputs[0], Name="density")
    # Blurred, it goes from nothing to one over a few cells, which leaves the noise something to bite on.
    soft = node("GeometryNodeGridMean", rough.outputs["Grid"], Iterations=2)
    solid = node("GeometryNodeSampleGrid", soft.outputs[0]).outputs[0]

    where = nodes.new("GeometryNodeInputPosition").outputs[0]
    stir = node("ShaderNodeTexNoise", where, Scale=8, Detail=3)
    nudge = nodes.new("ShaderNodeVectorMath")
    nudge.operation = "MULTIPLY_ADD"
    links.new(stir.outputs["Color"], nudge.inputs[0])
    nudge.inputs[1].default_value = (.07,) * 3
    links.new(where, nudge.inputs[2])
    # Round lumps like those of a cauliflower, with creases between them.
    lumps = maths("ADD", *(maths("MULTIPLY", node("ShaderNodeTexVoronoi", nudge.outputs[0], Scale=scale).outputs["Distance"], share)
                           for scale, share in ((9, .45), (21, .33), (46, .22))))
    wisps = node("ShaderNodeTexNoise", where, Scale=6, Detail=9, Roughness=.7).outputs[0]
    left = maths("SUBTRACT", maths("SUBTRACT", solid, maths("MULTIPLY", lumps, lumpy)), maths("MULTIPLY", wisps, wispy))
    if base is not None:
        height = node("ShaderNodeSeparateXYZ", where).outputs["Z"]
        under = maths("MULTIPLY", maths("SUBTRACT", base + .16, height), 5, clamp=True)
        left = maths("SUBTRACT", left, maths("MULTIPLY", under, maths("MULTIPLY", node("ShaderNodeTexNoise", where, Scale=5, Detail=8, Roughness=.62).outputs[0], .7)))
        left = maths("SUBTRACT", left, maths("MULTIPLY", maths("SUBTRACT", base + .02, height), 9, clamp=True))  # and nothing hangs below it
    density = maths("MULTIPLY", left, sharp, clamp=True)
    counts = [round((b - a) / cell) for a, b in zip(low, high)]
    box = node("GeometryNodeVolumeCube", density, Background=0, Min=low, Max=high,
               Resolution_X=counts[0], Resolution_Y=counts[1], Resolution_Z=counts[2])
    dress = node("GeometryNodeSetMaterial", box.outputs[0], Material=stuff)
    links.new(dress.outputs[0], result.inputs[0])
    ob.modifiers.new("cloud", "NODES").node_group = tree
    return ob


# --- photographs -------------------------------------------------------------

def studio():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.film_transparent = True
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = "Raw"
    settings = scene.render.image_settings
    settings.file_format, settings.color_mode, settings.color_depth = "OPEN_EXR", "RGBA", "32"
    look = scene.cycles
    look.use_denoising = True
    look.denoiser = "OPENIMAGEDENOISE"
    look.max_bounces = look.volume_bounces = 12 if DRAFT else 28
    look.use_adaptive_sampling = False
    look.sample_clamp_indirect = 0
    world = bpy.data.worlds.new("dark")
    world.use_nodes = True
    next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs[1].default_value = 0
    scene.world = world
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.type = "ORTHO"
    camera.data.clip_end = 100
    scene.collection.objects.link(camera)
    scene.camera = camera
    lamps = {}
    for name, way in LIGHTS.items():
        lamp = bpy.data.objects.new(name, bpy.data.lights.new(name, "SUN"))
        lamp.data.energy = math.pi  # so that a white wall facing it comes out as 1
        lamp.data.angle = math.radians(25)
        lamp.parent = camera
        lamp.rotation_euler = Vector(way).to_track_quat("Z", "Y").to_euler()
        scene.collection.objects.link(lamp)
        lamps[name] = lamp
    return camera, lamps


def photograph(lamps, light, size, samples, folder, name):
    """How bright each pixel of the cloud is under one light, and how much of it is cloud. The first row is the top."""
    scene = bpy.context.scene
    for key, lamp in lamps.items():
        lamp.hide_render = key != light
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.cycles.samples, scene.cycles.seed = samples, list(LIGHTS).index(light)
    path = folder / f"{name}-{light}.exr"
    if not path.exists():
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(path))
    image.colorspace_settings.name = "Non-Color"
    pixels = np.empty(size[0] * size[1] * 4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    pixels = pixels.reshape(size[1], size[0], 4)[::-1]
    return pixels[..., :3].mean(2), pixels[..., 3]


def spread(colour, alpha, firm=.4, rounds=40):
    """The brightness of the cloud itself, carried on past its edge so that nothing dark bleeds in.
    Where the cloud is thinner than `firm` too little of it was seen to go by, so that is filled in as well."""
    known = alpha > firm
    out = np.where(known, colour / np.maximum(alpha, firm), 0)  # Blender multiplies its colours by alpha
    out[~known] = out[known].mean() if known.any() else 0
    share = known.astype(np.float32)
    for _ in range(rounds):
        a, k = np.pad(out * share, 1, mode="edge"), np.pad(share, 1, mode="edge")
        near = sum(a[1 + j:a.shape[0] - 1 + j, 1 + i:a.shape[1] - 1 + i] for i in (-1, 0, 1) for j in (-1, 0, 1))
        many = sum(k[1 + j:k.shape[0] - 1 + j, 1 + i:k.shape[1] - 1 + i] for i in (-1, 0, 1) for j in (-1, 0, 1))
        fill = ~known & (many > 0)
        out[fill] = near[fill] / many[fill]
        share[fill] = 1
    return out


def save(name, channels, quality=94):
    a = np.stack(channels, 2)[::-1]
    a[..., 3] = np.maximum(a[..., 3], 1 / 255)  # with none at all, WEBP would throw the colour away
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


def cumulus(camera, lamps, folder):
    w, h = TILE
    rows, columns = len(HEIGHTS), len(HEAPS)
    maps = {name: np.zeros((rows * h, columns * w), np.float32) for name in LIGHTS}
    alpha = np.zeros((rows * h, columns * w), np.float32)
    heaps, stuff = [], vapour(55)
    for i, (seed, towers, base) in enumerate(HEAPS):
        if HEAP not in (None, i):  # takes a while to work out, so do without
            heaps.append(None)
            continue
        heaps.append(cloud(f"cumulus-{i}", heap(seed, towers, base), stuff, .02 if DRAFT else .008, (-1.2, -.72, -.72), (1.2, .72, .74), base))
        heaps[-1].hide_render = True
    camera.data.ortho_scale = FRAME[0]
    for i, ob in enumerate(heaps):
        if HEAP not in (None, i):
            continue
        ob.hide_render = False
        for j, up in enumerate(HEIGHTS):
            a = math.radians(up)
            camera.location = Vector((0, -math.cos(a), math.sin(a))) * 10
            camera.rotation_euler = (math.pi / 2 - a, 0, 0)
            tile = np.s_[j * h:(j + 1) * h, i * w:(i + 1) * w]
            for name in LIGHTS:
                colour, solid = photograph(lamps, name, TILE, 4 if DRAFT else 12, folder, f"cumulus-{i}-{j}")
                alpha[tile] += solid / len(LIGHTS)
                maps[name][tile] = spread(colour, solid)
            # Nothing may touch the edge of its tile, or its neighbour would show.
            down, across = (np.minimum(np.arange(n), np.arange(n)[::-1]) for n in (h, w))
            alpha[tile] *= np.clip((np.minimum(down[:, None], across[None]) - 2) / 10, 0, 1)
        ob.hide_render = True
    return heaps, maps, alpha


def joined(a, lap):
    """Folds the part seen twice back over the other side, so that the picture repeats without a join."""
    for _ in range(2):
        n = a.shape[0] - lap
        t = np.linspace(0, 1, lap)[:, None]
        t = t * t * (3 - 2 * t)
        # Where two that have nothing to do with each other mix, they would come out flat, so keep them as uneven as before.
        middle = a.mean()
        mix = (a[:lap] - middle) * t + (a[n:] - middle) * (1 - t)
        a = np.concatenate([middle + mix / np.sqrt(t * t + (1 - t) ** 2), a[lap:n]])
        a = a.T
    return a


def overcast(camera, lamps, folder):
    """The underside of a sheet of cloud. The sun is over it, or shines along it from one side or another."""
    lap = round(SHEET * LAP / PATCH)
    size, reach = SHEET + lap, PATCH + LAP
    half = reach / 2 + .1
    # The balls repeat, so what the lap covers is the same but for the noise.
    ob = cloud("overcast", rolls(), vapour(24), .04 if DRAFT else .02, (-half, -half, -.62), (half, half, .34), None, .55, .35, 1.6)
    camera.data.ortho_scale = reach
    camera.location, camera.rotation_euler = (0, 0, -10), (math.pi, 0, 0)  # x to the right, and y down
    seen, solid = {}, 0
    for name in ("behind", "right", "left", "above", "below"):
        seen[name], part = photograph(lamps, name, (size, size), 4 if DRAFT else 6, folder, "overcast")
        solid = solid + part / 5
    seen = {name: spread(a, solid) for name, a in seen.items()}
    # How thick it is, from how little light gets through.
    seen["thick"] = (1 - np.sqrt(np.clip(seen["behind"], 0, 1))) * np.clip(solid, 0, 1)
    seen = {name: joined(a, lap) for name, a in seen.items()}
    for name, a in seen.items():
        print(name, np.round(np.percentile(a, (1, 25, 50, 75, 99)), 3))
    return ob, seen


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    camera, lamps = studio()
    with tempfile.TemporaryDirectory() as temporary:
        folder = KEEP or Path(temporary)
        folder.mkdir(parents=True, exist_ok=True)
        heaps, sheet = [], None
        if ONLY != "overcast":
            heaps, maps, alpha = cumulus(camera, lamps, folder)
            if HEAP is not None:
                return
            for name, m in maps.items():
                print(name, "typical", np.round(np.percentile(m[alpha > .5], (5, 50, 95, 99.5)), 2))
            save("cumulus-a", [maps[name] * BRIGHT for name in ("right", "left", "above")] + [alpha])
            save("cumulus-b", [maps["below"] * BRIGHT, maps["front"] * BRIGHT, maps["behind"] * BRIGHT / 2, alpha])
        if ONLY != "cumulus":
            sheet, seen = overcast(camera, lamps, folder)
            # The camera has its feet towards +y.
            save("overcast", [seen["behind"], .5 + 3 * (seen["right"] - seen["left"]), .5 + 3 * (seen["below"] - seen["above"]), seen["thick"]])

    if ONLY:
        return
    # Set out side by side, with the sun on them and the first one showing.
    for i, ob in enumerate([*heaps, sheet]):
        ob.location.x = i * 2.6 if ob is not sheet else 0
        ob.location.z = 0 if ob is not sheet else 3
        ob.hide_render = ob.hide_viewport = i > 0
    for name, lamp in lamps.items():
        lamp.hide_render = name != "above"
    camera.location, camera.rotation_euler, camera.data.ortho_scale = (0, -10, 0), (math.pi / 2, 0, 0), FRAME[0]
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = TILE
    scene.render.filepath = "//"
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/blender/clouds.blend"), compress=True)


main()
