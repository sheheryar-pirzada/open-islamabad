# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "scipy", "soundfile>=0.13", "py7zr"]
# ///
"""Turn recordings of footsteps, rain, trees and crickets into public/sounds.

    uv run tools/build_sounds.py

All of them are CC0, from opengameart.org, and are kept in data/sounds:
  Fantozzi's Footsteps, by Fantozzi and qubodup       hard ground and grass
  42 Snow and Gravel Footsteps, by Corsica_S          gravel, and the grit under every step
  Different steps on wood, stone..., by TinyWorlds    the weight of the heel
  Australwaves ambience pack, by yorgen               rain, trees and a night with crickets

Steps are made soft and close: sharp clicks are held down, hiss is taken off, and a little weight is
put under them. They go one after another into steps.wav, SLOT seconds each and in the order of STEPS,
with the foot coming down LEAD seconds in. src/audio.ts has the same numbers.
"""
import hashlib
import io
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
import py7zr
import soundfile
from scipy.signal import butter, resample_poly, sosfilt, sosfiltfilt

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data/sounds"
OUT = ROOT / "public/sounds"
SITE = "https://opengameart.org/sites/default/files/"
PACKS = {
    "fantozzi": ("Fantozzi-footsteps.7z", "415d360e0911c1c1c5355ee94023b772e6f4044f59b9b580610e7dbffd1840fd"),
    "gravel": ("corsica_s-walking_in_snow.7z", "206306b51f8eeedf82043d6628174ec8ff9b16230dffb5192a5c74688e62abd4"),
    "steps": ("%5Bkdd%5DDifferentSteps_0.zip", "987d072b7deaa65177e005ddd8185f2351be7c9a76cd7575dea560549c39b33b"),
    "ambience": ("australwaves_cc0_ambience_pack.zip", "0c68fff106689aa62317f1428361564ebc54b32284d07465e76947d5c8a9985d"),
}

RATE = 22050  # for steps, which have nothing left above 6 kHz
SLOT, LEAD = 0.5, 0.045
STEPS = {"hard": 10, "grass": 10, "gravel": 12}
LOOP, SPARE = 24, 0.5  # seconds before a loop comes round, and more of it at each end


def fetch(name):
    file, sha = PACKS[name]
    folder = DATA / name
    if folder.exists():
        return folder
    request = urllib.request.Request(SITE + file, headers={"User-Agent": "Mozilla/5.0"})
    data = urllib.request.urlopen(request).read()
    if hashlib.sha256(data).hexdigest() != sha:
        raise SystemExit(f"{file} is not the file it was")
    part = folder.with_name(name + ".part")
    part.mkdir(parents=True, exist_ok=True)
    pack = py7zr.SevenZipFile(io.BytesIO(data)) if file.endswith(".7z") else zipfile.ZipFile(io.BytesIO(data))
    with pack:
        names = pack.namelist()
        if any(not (part / it).resolve().is_relative_to(part.resolve()) for it in names):
            raise SystemExit(f"{file} would unpack outside its folder")
        pack.extractall(part)
    part.rename(folder)
    print("got ", name)
    return folder


def find(name, pattern):
    return sorted(fetch(name).rglob(pattern))


def band(x, rate, low=None, high=None, order=2):
    if low:
        x = sosfilt(butter(order, low, "high", fs=rate, output="sos"), x, axis=0)
    if high:
        x = sosfilt(butter(order, high, "low", fs=rate, output="sos"), x, axis=0)
    return x


# --- steps -----------------------------------------------------------------------------


def smooth(x, seconds):
    return np.sqrt(np.maximum(sosfiltfilt(butter(1, 1 / (2 * np.pi * seconds), fs=RATE, output="sos"), x * x), 1e-12))


def step(path, low, high):
    """One recorded step without its clicks and hiss, as loud as any other, coming down at LEAD."""
    x, rate = soundfile.read(path, always_2d=True)
    x = resample_poly(x.mean(1), RATE, rate)
    end = int(0.16 * RATE)  # some were cut short
    x[-end:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, end))
    x = band(np.concatenate([np.zeros(RATE // 10), x, np.zeros(RATE)]), RATE, low, high)
    # Hold down whatever jumps out from the sound around it.
    for _ in range(2):
        x = x * np.minimum(1, (1.25 * smooth(x, 0.022) / smooth(x, 0.0015)) ** 0.8)
    loud = smooth(x, 0.012)
    down = int(np.argmax(loud > 0.5 * loud.max()))
    n = int(SLOT * RATE)
    start = down - int(LEAD * RATE)
    x = np.concatenate([np.zeros(max(-start, 0)), x[max(start, 0):]])[:n]
    x = np.pad(x, (0, n - len(x)))
    # In gently, and out more gently still.
    rise, fall = int(0.03 * RATE), int(0.2 * RATE)
    x[:rise] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, rise))
    x[-fall:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, fall))
    return level(x)


def level(x):
    """As loud as the rest over the tenth of a second where it is loudest."""
    return x * 0.1 / smooth(x, 0.05).max()


def steps():
    stone, sand = find("fantozzi", "*Stone*.flac"), find("fantozzi", "*Sand*.flac")
    wood = find("steps", "wood*.ogg")
    # The dullest and evenest of the gravel, leaving out the odd stone that was kicked.
    gravel = sorted(find("gravel", "*.flac"), key=lambda it: peaky(it))[:24]
    heel = [step(it, 45, 170) for it in wood]
    grit = [step(it, 90, 2200) for it in gravel]
    made = {
        "hard": lambda k: 0.75 * step(stone[k % 6], 90, 2300) + 0.45 * grit[(k * 5 + 3) % 24] + 0.5 * heel[k % 3],
        "grass": lambda k: 0.5 * step(sand[k % 6], 150, 3000) + 0.75 * band(grit[(k * 7 + 1) % 24], RATE, None, 1100) + 0.35 * heel[k % 3],
        "gravel": lambda k: 0.95 * step(gravel[k * 2], 70, 4200) + 0.3 * heel[k % 3],
    }
    return np.concatenate([level(made[kind](k)) for kind, count in STEPS.items() for k in range(count)])


def peaky(path):
    x, _ = soundfile.read(path, always_2d=True)
    x = x.mean(1)
    return np.abs(x).max() / np.sqrt(np.mean(x * x))


# --- loops -----------------------------------------------------------------------------


def loop(name, start, low, high, order=2, fade=4):
    """A stretch of a recording that runs into itself. There is some to spare at both ends, as an MP3 may
    begin a little late, and going round from anywhere in it is the same."""
    with soundfile.SoundFile(find("ambience", name)[0]) as file:
        rate = file.samplerate
        file.seek(int((start - 1) * rate))
        x = file.read(int((LOOP + fade + 1) * rate), always_2d=True)
    x = band(band(x, rate, low, None, 4), rate, None, high, order)[rate:]
    n, f = LOOP * rate, fade * rate
    t = np.linspace(0, np.pi / 2, f)[:, None]
    x = np.concatenate([x[:f] * np.sin(t) + x[n:n + f] * np.cos(t), x[f:n]])
    spare = int(SPARE * rate)
    x = np.concatenate([x[-spare:], x, x[:spare]])
    return x * 0.08 / np.sqrt(np.mean(x * x)), rate


LOOPS = {
    "rain": ("01_*.mp3", 472, 160, 5500),
    "trees": ("08_*.mp3", 44, 140, 5000),
    "night": ("09_*.mp3", 64, 700, 4200),
}


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    soundfile.write(OUT / "steps.wav", steps(), RATE, subtype="PCM_16")
    for name, how in LOOPS.items():
        x, rate = loop(*how)
        soundfile.write(OUT / f"{name}.mp3", x, rate, format="MP3", subtype="MPEG_LAYER_III", bitrate_mode="VARIABLE", compression_level=0.6)
    for file in sorted(OUT.iterdir()):
        print(f"{file.name:10s} {file.stat().st_size / 1000:5.0f} kB  loudest {np.abs(soundfile.read(file)[0]).max():.2f}")
