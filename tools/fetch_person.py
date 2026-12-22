# /// script
# requires-python = ">=3.12"
# dependencies = []
# ///
"""Download the bodies, hair and clothes that tools/build_person.py starts from into data/people.

    uv run tools/fetch_person.py

They are MakeHuman's, released as CC0: the base mesh, its shapes and skeleton as packed in the MPFB
extension for Blender, whose own code is not used, and the system assets.
"""
import hashlib
import io
import urllib.request
import zipfile
from pathlib import Path

PEOPLE = Path(__file__).resolve().parent.parent / "data/people"
SHA = "c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad"
BASE = f"https://extensions.blender.org/download/sha256:{SHA}/add-on-mpfb-v2.0.18.zip"
ASSETS = "https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip"
ASSETS_SHA = "b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107"


def fetch(url, sha, folder, inside=""):
    if folder.exists():
        print("have", folder.name)
        return
    data = urllib.request.urlopen(url).read()
    if hashlib.sha256(data).hexdigest() != sha:
        raise SystemExit(f"{url} is not the file it was")
    part = folder.with_name(folder.name + ".part")
    with zipfile.ZipFile(io.BytesIO(data)) as pack:
        for name in pack.namelist():
            to = (part / name.removeprefix(inside)).resolve()
            if name.startswith(inside) and not name.endswith("/") and to.is_relative_to(part.resolve()):
                to.parent.mkdir(parents=True, exist_ok=True)
                to.write_bytes(pack.read(name))
    part.rename(folder)
    print("got ", folder.name)


if __name__ == "__main__":
    PEOPLE.mkdir(parents=True, exist_ok=True)
    fetch(BASE, SHA, PEOPLE / "base", "data/")
    fetch(ASSETS, ASSETS_SHA, PEOPLE / "assets")
