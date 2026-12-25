"""Build how the 3D body gets fat: how far each vertex of body.bin moves when its body part is.

Source: MakeHuman's target for the most weight and the least muscle (CC0, like the body itself; see
build_body.py). It's taken from MakeHuman's package on PyPI (30 MB), downloaded into tools/.cache/makehuman.

Output (committed):
  public/data/fat.bin   for the man, then the woman: how many vertices move (uint32) and the size of a step
                        (float32, m); then for each of them which ones (uint16) and how far (int16 x, y, z in steps)

Run it after build_body.py: python3 tools/build_fat.py   (numpy)
"""
from __future__ import annotations

import hashlib
import io
import json
import sys
import urllib.request
import zipfile

import numpy as np

from build_body import CACHE, MUSCLE, OUT

WHEEL = CACHE / "makehuman-1.3.2.whl"
URL = "https://files.pythonhosted.org/packages/52/7b/d3d997e4b8ee3b16af4d5e9ff5994af82c6467db18fa50e535bb057ff077/makehuman-1.3.2-py3-none-any.whl"
SHA256 = "384f0553a66659be95ff05b7c2d2d837376062f1d525dbd8920b029c4c6fa85e"
SEXES = {"m": "male", "f": "female"}
LEAST = 0.0005  # m; what moves less stays where it is


def targets() -> zipfile.ZipFile:
    if not WHEEL.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(URL, timeout=120) as r:
            WHEEL.write_bytes(r.read())
    data = WHEEL.read_bytes()
    assert hashlib.sha256(data).hexdigest() == SHA256, "not the package this was made with"
    return zipfile.ZipFile(io.BytesIO(zipfile.ZipFile(io.BytesIO(data)).read("makehuman/data/targets.npz")))


def main() -> None:
    z = targets()

    def target(name: str, n: int) -> np.ndarray:
        """How far the first `n` vertices of the base mesh move, in metres."""
        part = lambda k: np.load(io.BytesIO(z.read(f"targets/macrodetails/{name}.{k}.npy")))
        i, d = part("index").astype(int), part("vector").reshape(-1, 3) * 1e-4
        out = np.zeros((max(n, i.max() + 1), 3))
        out[i] = d
        return out[:n]

    meta, blob = json.loads((OUT / "body.json").read_text()), (OUT / "body.bin").read_bytes()
    arr = lambda k, dt, w: np.frombuffer(blob, dt, meta["offsets"][k][1] // np.dtype(dt).itemsize, meta["offsets"][k][0]).reshape(-1, w)
    # the skin comes first, in the order of MakeHuman's mesh; the eyes stay as they are
    skin = int(np.argmax(arr("material", "u1", 1)[:, 0] > 0))
    trained = {s: target(f"universal-{sex}-young-maxmuscle-averageweight", skin) * MUSCLE for s, sex in SEXES.items()}
    bodies = {s: sum(target(f"{e}-{sex}-young", skin) for e in ("african", "asian", "caucasian")) / 3 + trained[s] for s, sex in SEXES.items()}
    apart = arr("posM", "<f4", 3)[:skin] - arr("posF", "<f4", 3)[:skin]
    assert np.abs(apart - (bodies["m"] - bodies["f"])).max() < 1e-5, "body.bin isn't made of these targets"

    head, body = b"", b""
    for s, sex in SEXES.items():
        d = target(f"universal-{sex}-young-minmuscle-maxweight", skin) - trained[s]
        moves = np.flatnonzero(np.linalg.norm(d, axis=1) > LEAST)
        step = float(np.abs(d).max()) / 32767
        head += np.uint32(len(moves)).tobytes() + np.float32(step).tobytes()
        body += moves.astype("<u2").tobytes() + np.round(d[moves] / step).astype("<i2").tobytes()
        print(f"{sex}: {len(moves)} vertices move, up to {np.linalg.norm(d, axis=1).max() * 100:.1f} cm")
    (OUT / "fat.bin").write_bytes(head + body)
    print(f"fat.bin: {len(head + body)} bytes")


if __name__ == "__main__":
    sys.exit(main())
