# /// script
# requires-python = ">=3.12"
# dependencies = ["ziglang==0.17.1"]
# ///
"""Compile src/bc7.c, which packs the ground pictures, into src/bc7.wasm.

    uv run tools/build_packer.py

It uses the C compiler that comes with Zig, so there is nothing else to install.
"""
import subprocess
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "src"

subprocess.run(
    [sys.executable, "-m", "ziglang", "cc", "--target=wasm32-freestanding", "-O3", "-msimd128", "-std=c17", "-Wall", "-Wextra",
     "-Wno-parentheses", "-nostdlib", "-Wl,--no-entry", "-Wl,--strip-all", "-o", str(SRC / "bc7.wasm"), str(SRC / "bc7.c")],
    check=True)
print(f"src/bc7.wasm, {(SRC / 'bc7.wasm').stat().st_size / 1000:.1f} kB")
