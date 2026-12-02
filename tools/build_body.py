"""Build the 3D body used for the "muscles worked" figure.

Source: the MakeHuman base mesh (hm08), its default skeleton and skin weights, and the targets that
turn it into a young man or woman. MakeHuman's assets are CC0 (see LICENSE.ASSETS.md in
https://github.com/makehumancommunity/makehuman); they are downloaded into tools/.cache/makehuman.

Output (committed):
  public/data/body.json   regions (joints, centroids, radii) and byte offsets
  public/data/body.bin    float32 positions (man, woman), uint16 triangles, 4 regions + weights per
                          vertex, a material per vertex (skin, eye, iris) and where clothes may go

The app scales each region (chest, upper arms, thighs…) by how much it was trained.
"""
from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
ROOT = HERE.parent
CACHE = HERE / ".cache" / "makehuman"
OUT = ROOT / "public" / "data"
SRC = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/"
FILES = ["3dobjs/base.obj", "rigs/default.mhskel", "rigs/default_weights.mhw"] + [
    f"targets/macrodetails/{e}-{s}-young.target" for e in ("african", "asian", "caucasian") for s in ("male", "female")
] + [f"targets/macrodetails/universal-{s}-young-maxmuscle-averageweight.target" for s in ("male", "female")]

# how athletic the starting body is (0 = average, 1 = MakeHuman's max muscle)
MUSCLE = 0.35

# MakeHuman bone -> region; bones not listed take their parent's region (fingers -> hand, face -> head)
REGION_OF = {
    "root": "pelvis", "spine05": "pelvis", "pelvis.L": "pelvis", "pelvis.R": "pelvis",
    "spine04": "abs", "spine03": "abs",
    "spine02": "chest", "spine01": "chest", "breast.L": "chest", "breast.R": "chest",
    "neck01": "neck", "neck02": "neck", "neck03": "neck",
    "head": "head",
}
for s in ("L", "R"):
    REGION_OF.update({
        f"clavicle.{s}": f"shoulder.{s}", f"shoulder01.{s}": f"shoulder.{s}",
        f"upperarm01.{s}": f"upperarm.{s}", f"upperarm02.{s}": f"upperarm.{s}",
        f"lowerarm01.{s}": f"forearm.{s}", f"lowerarm02.{s}": f"forearm.{s}",
        f"wrist.{s}": f"hand.{s}",
        f"upperleg01.{s}": f"thigh.{s}", f"upperleg02.{s}": f"thigh.{s}",
        f"lowerleg01.{s}": f"calf.{s}", f"lowerleg02.{s}": f"calf.{s}",
        f"foot.{s}": f"foot.{s}",
    })

# region -> (parent, head joint, tail joint); joints are "bone.head" / "bone.tail" or a midpoint "a+b"
REGIONS = {
    "pelvis": (None, "upperleg01.L.head+upperleg01.R.head", "spine05.tail"),
    "abs": ("pelvis", "spine04.head", "spine03.tail"),
    "chest": ("abs", "spine02.head", "spine01.tail"),
    "neck": ("chest", "neck01.head", "neck03.tail"),
    "head": ("neck", "head.head", "head.tail"),
}
for s in ("L", "R"):
    REGIONS.update({
        f"shoulder.{s}": ("chest", f"clavicle.{s}.head", f"shoulder01.{s}.tail"),
        f"upperarm.{s}": (f"shoulder.{s}", f"upperarm01.{s}.head", f"upperarm02.{s}.tail"),
        f"forearm.{s}": (f"upperarm.{s}", f"lowerarm01.{s}.head", f"lowerarm02.{s}.tail"),
        f"hand.{s}": (f"forearm.{s}", f"wrist.{s}.head", f"finger3-3.{s}.tail"),
        f"thigh.{s}": ("pelvis", f"upperleg01.{s}.head", f"upperleg02.{s}.tail"),
        f"calf.{s}": (f"thigh.{s}", f"lowerleg01.{s}.head", f"lowerleg02.{s}.tail"),
        f"foot.{s}": (f"calf.{s}", f"foot.{s}.head", f"toe3-3.{s}.tail"),
    })
REGION_NAMES = list(REGIONS)

SKIN, EYE, IRIS = 0, 3, 4


def fetch() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    for f in FILES + ["../../LICENSE.ASSETS.md"]:
        dest = CACHE / Path(f).name
        if dest.exists():
            continue
        url = SRC + f if not f.startswith("..") else "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/LICENSE.ASSETS.md"
        print("download", url)
        with urllib.request.urlopen(url, timeout=60) as r:
            dest.write_bytes(r.read())


def load_obj(path: Path):
    verts, faces, group = [], [], None
    for line in path.read_text().splitlines():
        if line.startswith("v "):
            verts.append([float(x) for x in line.split()[1:4]])
        elif line.startswith("g "):
            group = line[2:].strip()
        elif line.startswith("f "):
            faces.append((group, [int(t.split("/")[0]) - 1 for t in line.split()[1:]]))
    return np.array(verts, dtype=np.float64), faces


def load_target(path: Path):
    idx, d = [], []
    for line in path.read_text().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        p = line.split()
        idx.append(int(p[0]))
        d.append([float(x) for x in p[1:4]])
    return np.array(idx), np.array(d)


def morph(base: np.ndarray, sex: str) -> np.ndarray:
    v = base.copy()
    for e in ("african", "asian", "caucasian"):
        i, d = load_target(CACHE / f"{e}-{sex}-young.target")
        v[i] += d / 3
    i, d = load_target(CACHE / f"universal-{sex}-young-maxmuscle-averageweight.target")
    v[i] += d * MUSCLE
    return v


def main() -> None:
    fetch()
    base, faces = load_obj(CACHE / "base.obj")
    skel = json.loads((CACHE / "default.mhskel").read_text())
    weights = json.loads((CACHE / "default_weights.mhw").read_text())["weights"]
    bones = skel["bones"]

    def region(bone: str) -> str:
        b = bone
        while b not in REGION_OF:
            b = bones[b]["parent"]
        return REGION_OF[b]

    # body + eyeballs, as triangles
    keep = [f for f in faces if f[0] in ("body", "helper-l-eye", "helper-r-eye")]
    used = sorted({i for _, f in keep for i in f})
    remap = {old: new for new, old in enumerate(used)}
    tris = []
    for _, f in keep:
        f = [remap[i] for i in f]
        for k in range(1, len(f) - 1):
            tris.append((f[0], f[k], f[k + 1]))
    tris = np.array(tris, dtype=np.uint16)
    n = len(used)
    eye_verts = {remap[i] for g, f in keep if g != "body" for i in f}

    # region weights per vertex: top 4, as bytes summing to 255
    rw = np.zeros((n, len(REGION_NAMES)))
    for bone, pairs in weights.items():
        r = REGION_NAMES.index(region(bone))
        for vi, w in pairs:
            if vi in remap:
                rw[remap[vi], r] += w
    eye_l, eye_r = REGION_NAMES.index("head"), REGION_NAMES.index("head")
    for v in eye_verts:  # eyeballs follow the head
        rw[v] = 0
        rw[v, eye_l] = 1
    assert (rw.sum(1) > 0).all(), "vertex without weights"
    top = np.argsort(-rw, axis=1)[:, :4]
    tw = np.take_along_axis(rw, top, axis=1)
    tw = tw / tw.sum(1, keepdims=True)
    wb = np.floor(tw * 255).astype(np.int32)
    wb[:, 0] += 255 - wb.sum(1)  # rounding goes to the strongest region
    bidx = top.astype(np.uint8)
    bw = wb.astype(np.uint8)
    dom = top[:, 0]

    out_regions = [{"name": r, "parent": REGIONS[r][0]} for r in REGION_NAMES]
    positions = {}
    for sex, key in (("male", "m"), ("female", "f")):
        allv = morph(base, sex)
        joints = {k: allv[v].mean(axis=0) for k, v in skel["joints"].items()}

        def jpos(spec: str) -> np.ndarray:
            parts = spec.split("+")
            pts = []
            for p in parts:
                bone, end = p.rsplit(".", 1)
                pts.append(joints[bones[bone][end]])
            return np.mean(pts, axis=0)

        v = allv[used] * 0.1  # decimetres -> metres
        positions[key] = v.astype(np.float32)
        for i, r in enumerate(REGION_NAMES):
            _, h, t = REGIONS[r]
            head, tail = jpos(h) * 0.1, jpos(t) * 0.1
            core = rw[:, i] / max(rw.sum(1).max(), 1e-9)
            core = (rw[:, i] >= 0.6 * rw.sum(1)) & (rw[:, i] > 0)
            pts = v[core] if core.any() else v[dom == i]
            centroid = pts.mean(axis=0)
            axis = (tail - head) / np.linalg.norm(tail - head)
            rel = pts - centroid
            radial = rel - np.outer(rel @ axis, axis)
            radius = float(np.sqrt((radial ** 2).sum(1)).mean())
            out_regions[i][key] = {
                "head": [round(float(x), 5) for x in head],
                "tail": [round(float(x), 5) for x in tail],
                "centroid": [round(float(x), 5) for x in centroid],
                "radius": round(radius, 5),
            }

        if key == "m":
            vm = v
        else:
            vf = v

    # clothes are drawn by the shader from each vertex's rest height (so the edges come out straight):
    # cloth mask bit 1 = may wear shorts (not arms, hands, head), bit 2 = may wear the top (chest, belly)
    reg = {r: i for i, r in enumerate(REGION_NAMES)}
    no_shorts = {reg[f"{p}.{s}"] for p in ("upperarm", "forearm", "hand", "shoulder") for s in "LR"} | {reg["head"], reg["neck"]}
    cloth = np.zeros(n, dtype=np.uint8)
    cloth[~np.isin(dom, list(no_shorts))] |= 1
    cloth[np.isin(dom, [reg["chest"], reg["abs"]])] |= 2
    for vi in eye_verts:
        cloth[vi] = 0
    mat = np.zeros(n, dtype=np.uint8)
    for vi in eye_verts:
        mat[vi] = EYE
    for side in (1, -1):  # iris: the front of each eyeball
        ev = [vi for vi in eye_verts if np.sign(vm[vi, 0]) == side]
        c = vm[ev].mean(axis=0)
        for vi in ev:
            d = vm[vi] - c
            d /= np.linalg.norm(d)
            if d[2] > 0.82:
                mat[vi] = IRIS
    clothes = {}
    for key in ("m", "f"):
        rr = {r["name"]: r[key] for r in out_regions}
        hip = rr["pelvis"]["head"][1]
        knee = rr["thigh.L"]["tail"][1]
        ab = rr["abs"]
        ch = rr["chest"]
        clothes[key] = {
            "shorts": [round(hip - 0.42 * (hip - knee), 4), round(ab["head"][1] + 0.38 * (ab["tail"][1] - ab["head"][1]), 4)],
            "top": [round(ch["head"][1] + 0.04 * (ch["tail"][1] - ch["head"][1]), 4), round(ch["head"][1] + 0.6 * (ch["tail"][1] - ch["head"][1]), 4)],
        }

    # binary: float32 positions (man, woman), uint16 triangles, uint8 regions, weights, materials
    parts = [("posM", vm.astype(np.float32).tobytes()), ("posF", vf.astype(np.float32).tobytes()),
             ("tris", tris.tobytes()), ("regions", bidx.tobytes()), ("weights", bw.tobytes()), ("material", mat.tobytes()), ("cloth", cloth.tobytes())]
    offsets, blob = {}, b""
    for name, b in parts:
        while len(blob) % 4:
            blob += b"\0"
        offsets[name] = [len(blob), len(b)]
        blob += b
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "body.bin").write_bytes(blob)
    meta = {"v": 1, "source": "MakeHuman base mesh hm08 (CC0)", "vertices": n, "triangles": len(tris),
            "offsets": offsets, "regions": out_regions, "clothes": clothes}
    (OUT / "body.json").write_text(json.dumps(meta, separators=(",", ":")))
    print(f"body: {n} vertices, {len(tris)} triangles, {len(blob)} bytes; regions: {len(REGION_NAMES)}")
    print("eyes:", int((mat == EYE).sum()), "iris:", int((mat == IRIS).sum()), "| clothes:", clothes)


if __name__ == "__main__":
    sys.exit(main())
