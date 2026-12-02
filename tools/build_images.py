"""Convert free-exercise-db photos used by the exercise list into small WebP files.

Usage: python3 tools/build_images.py <path to a free-exercise-db checkout>

Writes public/img/ex/<folder>/t.webp (list thumbnail), 0.webp and 1.webp (start/end position, full resolution).
Existing outputs are skipped, so re-runs are cheap.
"""
from __future__ import annotations

import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "img" / "ex"


def convert(args):
    src_dir, folder = args
    dst = OUT / folder
    dst.mkdir(parents=True, exist_ok=True)
    done = 0
    for i in (0, 1):
        src = src_dir / folder / f"{i}.jpg"
        if not src.exists():
            continue
        with Image.open(src) as im:
            im = im.convert("RGB")
            full = dst / f"{i}.webp"
            if not full.exists():
                # full resolution of the source (850 px wide) for sharp previews on 3x phone screens
                big = im if im.width <= 900 else im.resize((900, round(im.height * 900 / im.width)), Image.LANCZOS)
                big.save(full, "WEBP", quality=72, method=6)
            if i == 0 and not (dst / "t.webp").exists():
                w = 200
                h = round(im.height * w / im.width)
                im.resize((w, h), Image.LANCZOS).save(dst / "t.webp", "WEBP", quality=55, method=6)
        done += 1
    return folder, done


def main():
    src_dir = Path(sys.argv[1]) / "exercises"
    data = json.loads((ROOT / "public" / "data" / "exercises.json").read_text())
    folders = sorted({r["img"] for r in data["ex"] if r.get("img")})
    with ProcessPoolExecutor() as pool:
        results = list(pool.map(convert, [(src_dir, f) for f in folders], chunksize=8))
    missing = [f for f, n in results if n == 0]
    print(f"folders: {len(folders)}, missing source photos: {len(missing)} {missing[:5]}")


if __name__ == "__main__":
    main()
