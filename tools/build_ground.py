# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "pillow>=11"]
# ///
"""Turn photographed ground into public/models/ground, for the shader in src/ground.ts.

    uv run tools/build_ground.py

All of it is CC0, from polyhaven.com, and is kept in data/ground:
  Asphalt Pit Lane, Brick Pavement 03, Dry Ground Rocks and Floor Pebbles 01

The game has its own colours for the ground, so only the grain is taken from the photographs. Each picture is
grey, in four squares: how light it is and how high along the top, and below them how far it leans to the
right and to the bottom. All of them average one half, so that nothing changes shade as it fades out with distance.
src/photos.ts takes them apart.
"""
import hashlib
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, median_filter

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data/ground"
OUT = ROOT / "public/models/ground"
SITE = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k"
SIDE = 1024
# How much of the contrast to keep, and the first letters of the SHA-256 of the colours, slopes and heights.
GROUND = {
    "asphalt": ("asphalt_pit_lane", 0.8, ("8aad5097f6de913a", "a215356a1180664f", "8c760ab68b32557b")),
    "paving": ("brick_pavement_03", 0.9, ("e318710f1e302187", "2ee64837b303853d", "f4efd2f3679a28e9")),
    "soil": ("dry_ground_rocks", 0.9, ("491ac5be54859171", "0bba49a710d0d1f7", "cda36e17af747c98")),
    "gravel": ("floor_pebbles_01", 0.9, ("975dbfbd4e855c51", "4f6ee9d0370facf2", "275d5080a87cdb95")),
}


def fetch(name, part, sha):
    path = DATA / f"{name}_{part}_1k.jpg"
    if not path.exists():
        request = urllib.request.Request(f"{SITE}/{name}/{path.name}", headers={"User-Agent": "Mozilla/5.0"})
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(urllib.request.urlopen(request).read())
    if not hashlib.sha256(path.read_bytes()).hexdigest().startswith(sha):
        raise SystemExit(f"{path.name} is not the file it was")
    return np.asarray(Image.open(path), dtype=np.float64) / 255


def spread(x):
    """Stretched to go from 0 to 1, with a middle of one half."""
    low, high = np.percentile(x, [1, 99])
    x = np.clip((x - low) / (high - low), 0, 1)
    return np.clip(x + 0.5 - x.mean(), 0, 1)


def build(kind):
    name, contrast, sums = GROUND[kind]
    colour, slope, height = (fetch(name, part, sha) for part, sha in zip(("diff", "nor_gl", "disp"), sums))
    light = np.where(colour <= 0.04045, colour / 12.92, ((colour + 0.055) / 1.055) ** 2.4) @ [0.2126, 0.7152, 0.0722]
    if kind == "paving":
        # A few of the blocks are pale, and would be seen to come round again. Most of the difference goes.
        shade = median_filter(light, 35, mode="wrap")  # of each block, as the joints are too thin to count
        light = light * (np.median(shade) / shade) ** 0.8
    # Broad patches would be seen to repeat. The game has its own.
    light /= gaussian_filter(light, SIDE / 40, mode="wrap")
    height = height - gaussian_filter(height, SIDE / 10, mode="wrap")
    # Twice as light as usual is stored as 0.71, and four times as 1.
    tone = np.sqrt(np.clip(light**contrast / np.mean(light**contrast), 0, 4) / 4)
    tone = np.clip(tone + 0.5 - tone.mean(), 0, 1)
    # Green points up the picture, but the rows go down it.
    right, down = slope[..., 0], 1 - slope[..., 1]
    # A lean that drifts across the picture would jump where it comes round again, and a low sun shows it.
    right, down = (np.clip(it - gaussian_filter(it, SIDE / 24, mode="wrap") + 0.5, 0, 1) for it in (right, down))
    squares = np.block([[tone, spread(height)], [right, down]])
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{kind}.webp"
    Image.fromarray(np.round(squares * 255).astype(np.uint8)).convert("RGB").save(path, quality=66, method=6)
    drift = max(gaussian_filter(it, SIDE / 16, mode="wrap").std() for it in (tone, right, down))
    if drift > 0.004:
        raise SystemExit(f"{kind} is uneven by {drift:.4f}, and would be seen to repeat")
    print(f"uneven by {drift:.4f}  {path.relative_to(ROOT)}  {path.stat().st_size / 1e3:.0f} kB, tone varies by {tone.std():.3f}")


if __name__ == "__main__":
    for kind in GROUND:
        build(kind)
