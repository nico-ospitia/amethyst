"""Build the hairstyles of the 3D body.

Each style is modelled as a signed-distance field around the head of the body that build_body.py made
(so it fits the man and the woman), meshed with marching cubes, smoothed, simplified and bound to the
body's regions by the nearest skin, so the hair follows the head (and the back, for long hair) when the
body bulks up.

Output (committed):
  public/data/hair.json              the styles, and for each style and body where its parts are in its file
  public/data/hair/<style>-<m|f>.bin uint16 positions, uint16 triangles, 4 regions + weights per vertex
                                     (like body.bin), the direction the hair runs (for its sheen),
                                     ambient occlusion and a material (hair, the hair tie, or shaved hair)

Run: python3 tools/build_hair.py [style ...]   (numpy, scipy, scikit-image, fast-simplification)
"""
from __future__ import annotations

import json
import sys
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import fast_simplification
import numpy as np
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

HERE = Path(__file__).parent
DATA = HERE.parent / "public" / "data"
CACHE = HERE / ".cache" / "hair"
STEP = 0.0025  # grid spacing (m)
HAIR, TIE, STUBBLE = 5, 6, 7  # materials (body.bin uses 0 skin, 3 eye, 4 iris)
f32 = np.float32


# ------------------------------------------------------------------ the body
@dataclass
class Body:
    pos: dict
    tris: np.ndarray
    ridx: np.ndarray
    rw: np.ndarray
    mat: np.ndarray
    regions: list


def load_body() -> Body:
    meta = json.loads((DATA / "body.json").read_text())
    buf = (DATA / "body.bin").read_bytes()
    off = meta["offsets"]

    def arr(k, dt, w):
        o, n = off[k]
        return np.frombuffer(buf, dtype=dt, count=n // np.dtype(dt).itemsize, offset=o).reshape(-1, w)

    return Body(
        pos={"m": arr("posM", f32, 3).astype(np.float64), "f": arr("posF", f32, 3).astype(np.float64)},
        tris=arr("tris", np.uint16, 3).astype(np.int64),
        ridx=arr("regions", np.uint8, 4),
        rw=arr("weights", np.uint8, 4),
        mat=arr("material", np.uint8, 1)[:, 0],
        regions=[r["name"] for r in meta["regions"]],
    )


@dataclass
class Head:
    """Landmarks of one body's head, in metres (x right, y up, z forward)."""

    C: np.ndarray  # centre of the cranium (ellipsoid fit)
    R: np.ndarray  # its radii
    top: float
    eye: float
    brow: float
    hairline: float  # front hairline height
    ear: np.ndarray  # (|x|, y, z) of the ear
    ear_top: float
    ear_bottom: float
    ear_theta: tuple  # azimuths (deg) the ear spans, front to back
    nape: float
    chin: float
    back: float  # z of the back of the skull
    forehead: float  # z of the forehead
    shoulder: float  # top of the shoulders, 12 cm out


def head_of(b: Body, sex: str) -> Head:
    p = b.pos[sex]
    dom = b.ridx[:, 0]
    head = p[dom == b.regions.index("head")]
    eyes = p[b.mat == 3]
    eye = float(eyes[:, 1].mean())
    top = float(head[:, 1].max())
    xmax = np.abs(head[:, 0]).max()
    ear_pts = head[np.abs(head[:, 0]) > xmax - 0.012]
    ear = np.array([np.abs(ear_pts[:, 0]).mean(), ear_pts[:, 1].mean(), ear_pts[:, 2].mean()])
    ear_top, ear_bottom = float(ear_pts[:, 1].max()), float(ear_pts[:, 1].min())
    # cranium: the skull above the brows, without the ears
    brow = eye + 0.022
    sk = head[(head[:, 1] > brow + 0.006) & ~((np.abs(head[:, 0]) > xmax - 0.022) & (head[:, 1] < ear_top + 0.012))]
    x, y, z = sk[:, 0], sk[:, 1] - top, sk[:, 2]
    A = np.stack([x * x, y * y, z * z, y, z], 1)
    k = np.linalg.lstsq(A, np.ones(len(sk)), rcond=None)[0]
    cy, cz = -k[3] / (2 * k[1]), -k[4] / (2 * k[2])
    g = 1 + k[3] ** 2 / (4 * k[1]) + k[4] ** 2 / (4 * k[2])
    C = np.array([0.0, cy + top, cz])
    R = np.sqrt(g / k[:3])
    th = np.degrees(np.arctan2(ear_pts[:, 0] * np.sign(ear_pts[:, 0]), ear_pts[:, 2] - C[2]))
    mid = p[(np.abs(p[:, 0]) < 0.004) & (b.mat == 0)]
    upper = mid[(mid[:, 1] > eye - 0.2) & (mid[:, 1] < eye - 0.06)]
    # the chin: lowest point of the face before the throat goes back
    zs = [(yy, upper[np.abs(upper[:, 1] - yy) < 0.004][:, 2].max()) for yy in np.arange(eye - 0.06, eye - 0.2, -0.004) if (np.abs(upper[:, 1] - yy) < 0.004).any()]
    chin = next(yy for (yy, zz), (_, z2) in zip(zs, zs[1:]) if zz - z2 > 0.02)
    sh = p[(np.abs(np.abs(p[:, 0]) - 0.12) < 0.006) & (b.mat == 0) & (p[:, 1] < top - 0.15)]
    fore = mid[np.abs(mid[:, 1] - (brow + 0.03)) < 0.004]
    return Head(
        C=C, R=R, top=top, eye=eye, brow=brow, hairline=brow + 0.052, ear=ear, ear_top=ear_top, ear_bottom=ear_bottom,
        ear_theta=(float(th.min()), float(th.max())), nape=ear_bottom - 0.012, chin=float(chin),
        back=float(head[:, 2].min()), forehead=float(fore[:, 2].max()), shoulder=float(sh[:, 1].max()),
    )


# ------------------------------------------------------------------ the grid and the body's distance field
@dataclass
class Grid:
    origin: np.ndarray
    shape: tuple
    X: np.ndarray
    Y: np.ndarray
    Z: np.ndarray
    dB: np.ndarray  # signed distance to the skin (negative inside the body)

    def sample(self, field: np.ndarray, pts: np.ndarray) -> np.ndarray:
        """Trilinear lookup of a grid field at points."""
        c = ((pts - self.origin) / STEP).T
        return ndimage.map_coordinates(field, c, order=1, mode="nearest")


def body_grid(b: Body, sex: str, h: Head) -> Grid:
    lo = np.array([-0.23, h.top - 0.46, h.back - 0.17])
    hi = np.array([0.23, h.top + 0.13, h.forehead + 0.09])
    shape = tuple(int(np.ceil((hi[i] - lo[i]) / STEP)) + 1 for i in range(3))
    xs, ys, zs = (lo[i] + STEP * np.arange(shape[i]) for i in range(3))
    X, Y, Z = np.meshgrid(xs.astype(f32), ys.astype(f32), zs.astype(f32), indexing="ij")
    CACHE.mkdir(parents=True, exist_ok=True)
    cache = CACHE / f"sdf-{sex}-{STEP}.npy"
    if cache.exists():
        dB = np.load(cache)
    else:
        t = time.time()
        p = b.pos[sex]
        tris = b.tris[(b.mat[b.tris] == 0).all(1)]  # skin only: the eyeballs are separate meshes
        a, bb, c = p[tris[:, 0]], p[tris[:, 1]], p[tris[:, 2]]
        keep = (np.minimum(np.minimum(a, bb), c) < hi + 0.05).all(1) & (np.maximum(np.maximum(a, bb), c) > lo - 0.05).all(1)
        a, bb, c = a[keep], bb[keep], c[keep]
        n = np.cross(bb - a, c - a)
        area = np.linalg.norm(n, axis=1) / 2
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
        rng = np.random.default_rng(1)
        count = np.maximum(1, np.ceil(area / (0.0006**2)).astype(int))
        ti = np.repeat(np.arange(len(a)), count)
        r1, r2 = rng.random(len(ti)), rng.random(len(ti))
        s = np.sqrt(r1)
        pts = a[ti] * (1 - s)[:, None] + bb[ti] * (s * (1 - r2))[:, None] + c[ti] * (s * r2)[:, None]
        nrm = n[ti]
        # far from the skin: distance to the nearest voxel holding skin (a few mm off, plenty out there)
        vi = np.floor((pts - lo) / STEP + 0.5).astype(np.int64)
        ok = ((vi >= 0) & (vi < np.array(shape))).all(1)
        surf = np.zeros(shape, bool)
        surf[tuple(vi[ok].T)] = True
        dist = ndimage.distance_transform_edt(~surf).astype(f32) * f32(STEP)
        # near the skin: exact, from the samples, with the side from their normals
        band = dist < 0.016
        q = np.stack([X[band], Y[band], Z[band]], 1).astype(np.float64)
        d, j = cKDTree(pts).query(q, distance_upper_bound=0.04, workers=-1)
        side = np.where(((q - pts[j]) * nrm[j]).sum(1) < 0, -1, 1).astype(np.int8)
        dist[band] = d
        sign = np.zeros(shape, np.int8)
        sign[band] = side
        # a few voxels get the wrong side where the skin folds (ears, armpits): majority vote
        inside = ndimage.median_filter((sign < 0).astype(np.uint8), size=3).astype(bool)
        sign[band] = np.where(inside[band], -1, 1)
        # everywhere else: the side of the nearest voxel near the skin
        _, (ix, iy, iz) = ndimage.distance_transform_edt(~band, return_indices=True)
        sign = sign[ix, iy, iz]
        dB = (dist * sign).astype(f32)
        np.save(cache, dB)
        print(f"  body distance field {sex}: {shape}, {len(pts)} samples, {band.sum()} near the skin, {time.time() - t:.0f}s")
    return Grid(origin=lo, shape=shape, X=X, Y=Y, Z=Z, dB=dB)


# ------------------------------------------------------------------ shape helpers (all distances in metres)
def smin(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def keys(x, pts):
    """Smooth (cosine) interpolation through (x, value) keys; x is clamped to their range."""
    xs = np.array([k[0] for k in pts], dtype=np.float64)
    vs = np.array([k[1] for k in pts], dtype=np.float64)
    x = np.clip(x, xs[0], xs[-1])
    i = np.clip(np.searchsorted(xs, x, side="right") - 1, 0, len(xs) - 2)
    t = (x - xs[i]) / (xs[i + 1] - xs[i])
    t = (1 - np.cos(np.pi * t)) / 2
    return (vs[i] + (vs[i + 1] - vs[i]) * t).astype(f32)


def ellipsoid(X, Y, Z, c, r):
    """Approximate signed distance to an ellipsoid."""
    qx, qy, qz = (X - c[0]) / r[0], (Y - c[1]) / r[1], (Z - c[2]) / r[2]
    k = np.sqrt(qx * qx + qy * qy + qz * qz)
    return ((k - 1) * min(r)).astype(f32)


def capsule_chain(X, Y, Z, pts, radii, mask=None):
    """Distance to a tube along a polyline whose radius changes along it."""
    out = np.full(X.shape, 1.0, f32)
    sel = mask if mask is not None else np.ones(X.shape, bool)
    px, py, pz = X[sel], Y[sel], Z[sel]
    best = np.full(px.shape, 1.0, f32)
    for (a, ra), (b, rb) in zip(zip(pts, radii), zip(pts[1:], radii[1:])):
        ab = b - a
        L2 = float(ab @ ab)
        t = np.clip(((px - a[0]) * ab[0] + (py - a[1]) * ab[1] + (pz - a[2]) * ab[2]) / L2, 0, 1)
        dx, dy, dz = px - (a[0] + ab[0] * t), py - (a[1] + ab[1] * t), pz - (a[2] + ab[2] * t)
        d = np.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t)
        best = np.minimum(best, d)
    out[sel] = best
    return out


def torus(X, Y, Z, c, axis, R, r):
    axis = axis / np.linalg.norm(axis)
    qx, qy, qz = X - c[0], Y - c[1], Z - c[2]
    along = qx * axis[0] + qy * axis[1] + qz * axis[2]
    rx, ry, rz = qx - along * axis[0], qy - along * axis[1], qz - along * axis[2]
    ring = np.sqrt(rx * rx + ry * ry + rz * rz) - R
    return (np.sqrt(ring * ring + along * along) - r).astype(f32)


def bezier(p0, p1, p2, p3, n=40):
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t**2 * p2 + t**3 * p3


def noise(G: Grid, cell: float, seed: int) -> np.ndarray:
    """Smooth value noise in about -1..1 with features `cell` metres apart."""
    rng = np.random.default_rng(seed)
    n = [int(np.ceil(s * STEP / cell)) + 4 for s in G.shape]
    lattice = rng.uniform(-1, 1, n).astype(f32)
    coords = [np.arange(s, dtype=f32) * STEP / cell + 1 for s in G.shape]
    cx, cy, cz = np.meshgrid(*coords, indexing="ij")
    return ndimage.map_coordinates(lattice, [cx, cy, cz], order=3, mode="wrap").astype(f32) * 1.6


def curls(G: Grid, base: np.ndarray, centres: np.ndarray, radii: np.ndarray, k=0.004) -> np.ndarray:
    """Blobby curls: balls at `centres`, smoothly merged with each other and with `base`."""
    band = base < 0.03
    pts = np.stack([G.X[band], G.Y[band], G.Z[band]], 1)
    tree = cKDTree(centres)
    d, j = tree.query(pts, k=6, workers=-1)
    dist = d - radii[j]
    # exponential smooth minimum over the nearest balls
    m = dist.min(1)
    s = np.exp(-(dist - m[:, None]) / k).sum(1)
    blobs = (m - k * np.log(s)).astype(f32)
    out = base.copy()
    out[band] = smin(base[band], blobs, k)
    return out


# ------------------------------------------------------------------ hairlines
def azimuth(G: Grid, h: Head) -> np.ndarray:
    """Degrees around the vertical axis through the skull: 0 in front, 90 at the ears, 180 behind."""
    return np.degrees(np.arctan2(np.abs(G.X), G.Z - f32(h.C[2]))).astype(f32)


def hairline(h: Head, front_drop=0.0, nape_drop=0.0, sideburn=True) -> list:
    """Keys (azimuth, height) of where the hair starts, all around the head."""
    e0, e1 = h.ear_theta
    sb = h.ear[1] - 0.004 if sideburn else h.ear_top + 0.008
    return [
        (0, h.hairline - front_drop),
        (28, h.hairline - front_drop * 0.7 + 0.003),
        (52, h.hairline - 0.006),
        (e0 - 8, sb + 0.012),
        (e0 - 3, sb),
        (e0 + 2, h.ear_top + 0.012),
        (e1 - 2, h.ear_top + 0.012),
        (e1 + 10, h.ear[1] - 0.004),
        (e1 + 30, h.nape + 0.012 - nape_drop),
        (180, h.nape - nape_drop),
    ]


def below(G: Grid, h: Head, line: list) -> np.ndarray:
    """Positive below the hairline (no hair there), negative above it."""
    return keys(azimuth(G, h), line) - G.Y


def up(G: Grid, h: Head) -> np.ndarray:
    """How high on the head, 0 at the ears to 1 at the top."""
    return ((G.Y - f32(h.ear_top)) / f32(h.top - h.ear_top)).astype(f32)


# ------------------------------------------------------------------ styles
@dataclass
class Shape:
    F: np.ndarray  # signed distance-ish field of the hair (negative inside)
    tie: np.ndarray | None = None  # field of the hair tie, if any
    stubble: np.ndarray | None = None  # negative where the hair is shaved so short that the skin shows through
    hangs: bool = False  # long and loose: it moves with the head, the neck and the chest, never with the shoulders
    flow: Callable | None = None  # (points, normals) -> direction the hair runs
    tris: int = 6000  # target triangle count


def flow_from(point):
    """Hair running away from a point (the crown, a parting), along the surface."""

    def f(p, n):
        return p - np.asarray(point)

    return f


def crown(h: Head) -> np.ndarray:
    return h.C + [0, h.R[1] * 0.85, -0.03]


def front_point(h: Head) -> np.ndarray:
    """Where combed-back hair starts: the middle of the front hairline."""
    return np.array([0.0, h.hairline, h.forehead - 0.01])


def combed(G, axis: str, period=0.0105, depth=0.0011):
    """Shallow grooves left by a comb: lines along the hair."""
    v = G.X if axis == "x" else G.Y
    return depth * (0.5 + 0.5 * np.sin(v * f32(2 * np.pi / period)))


def style_buzz(G, h):
    F = smax(G.dB - 0.0024, below(G, h, hairline(h)), 0.0012)
    return Shape(F, flow=flow_from(crown(h)), tris=2600)


def style_crop(G, h):
    u = up(G, h)
    T = 0.0042 + 0.0085 * smoothstep(0.2, 0.75, u)
    T = T + 0.0011 * noise(G, 0.013, 3) * smoothstep(0.3, 0.7, u)
    line = hairline(h, front_drop=0.011)
    F = smax(G.dB - T, below(G, h, line), 0.002)
    return Shape(F, flow=flow_from(crown(h)), tris=3800)


def undercut(G, h, sides=0.0034) -> np.ndarray:
    """Short sides and back, fading down to the nape."""
    T = sides - 0.0014 * smoothstep(h.ear_top + 0.01, h.nape, G.Y)
    return smax(G.dB - T, below(G, h, hairline(h)), 0.0012)


def top_line(G, h, front=0.0, side=0.03, back=0.012) -> np.ndarray:
    """Positive below the line where the long hair on top starts (the undercut's edge)."""
    line = [(0, h.hairline - front), (55, h.ear_top + side), (120, h.ear_top + side - 0.006), (180, h.ear_top + back)]
    return keys(azimuth(G, h), line) - G.Y


def front_taper(G, h, slope=1.3) -> np.ndarray:
    """Over the forehead, hair can only be as thick as it is high above the hairline (a rounded front)."""
    behind = 1 - smoothstep(h.C[2] + 0.005, h.C[2] + 0.05, G.Z)
    return G.dB - (0.004 + f32(slope) * np.maximum(G.Y - f32(h.hairline), 0) + 0.3 * behind)


def style_quiff(G, h):
    edge = top_line(G, h)
    rise = smoothstep(0.0, 0.022, -edge)  # 0 at the undercut's edge, 1 a couple of cm above it
    fwd = smoothstep(h.C[2] - 0.05, h.forehead, G.Z)  # 0 behind the crown, 1 at the front
    T = 0.0034 + rise * (0.0075 + 0.034 * fwd**1.8 * np.exp(-((G.X / 0.05) ** 2)))
    T = T - combed(G, "x") * rise
    top = smax(smax(G.dB - T, edge, 0.003), front_taper(G, h, 1.6), 0.006)
    F = smin(undercut(G, h), top, 0.0015)
    return Shape(F, flow=flow_from(front_point(h)), tris=5200)


def style_slick(G, h):
    u = up(G, h)
    T = 0.0065 + 0.0075 * smoothstep(0.0, 0.7, u) + 0.004 * smoothstep(0.05, -0.04, G.Z - h.C[2]) * smoothstep(0.9, 0.3, u)
    top = smoothstep(0.45, 0.75, u)
    T = T - combed(G, "x") * top - combed(G, "y") * (1 - top) * smoothstep(h.forehead - 0.03, h.C[2], G.Z)
    F = smax(G.dB - T, below(G, h, hairline(h, nape_drop=0.014, sideburn=False)), 0.002)
    return Shape(F, flow=flow_from(front_point(h)), tris=4600)


def scalp_points(b: Body, sex: str, h: Head, region: Callable, spacing: float, seed: int):
    """Points spread over the skin of the head where `region(p)` holds, with their normals."""
    p = b.pos[sex]
    head = (b.ridx[:, 0] == b.regions.index("head")) & (b.mat == 0)
    f = b.tris[head[b.tris].all(1)]
    a, bb, c = p[f[:, 0]], p[f[:, 1]], p[f[:, 2]]
    n = np.cross(bb - a, c - a)
    area = np.linalg.norm(n, axis=1) / 2
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    rng = np.random.default_rng(seed)
    m = int(area.sum() / spacing**2 * 6)
    ti = rng.choice(len(f), m, p=area / area.sum())
    r1, r2 = rng.random(m), rng.random(m)
    w = np.sqrt(r1)
    pts = a[ti] * (1 - w)[:, None] + bb[ti] * (w * (1 - r2))[:, None] + c[ti] * (w * r2)[:, None]
    nrm = n[ti]
    keep = region(pts)
    pts, nrm = pts[keep], nrm[keep]
    tree = cKDTree(pts)
    free = np.ones(len(pts), bool)
    chosen: list[int] = []
    for i in range(len(pts)):
        if free[i]:
            chosen.append(i)
            free[tree.query_ball_point(pts[i], spacing)] = False
    return pts[chosen], nrm[chosen]


def style_curly(G, h, b=None, sex=None):
    sides = undercut(G, h, 0.004)
    base = smax(G.dB - 0.009, top_line(G, h, front=-0.004, side=0.022, back=0.004), 0.003)
    pts, nrm = scalp_points(b, sex, h, lambda p: p[:, 1] > keys(np.degrees(np.arctan2(np.abs(p[:, 0]), p[:, 2] - h.C[2])), [(0, h.hairline), (55, h.ear_top + 0.024), (180, h.ear_top + 0.006)]), 0.0098, 7)
    rng = np.random.default_rng(8)
    r = rng.uniform(0.0068, 0.0102, len(pts))
    centres = pts + nrm * (0.0095 + rng.uniform(-0.003, 0.003, len(pts)))[:, None]
    top = curls(G, base, centres, r, 0.0042)
    top = smax(top, front_taper(G, h, 1.1), 0.004)
    F = smin(sides, top, 0.002)
    return Shape(F, flow=None, tris=6500)


def face_cut(G, h, front: float, fringe: float) -> np.ndarray:
    """Positive in front of the face (in front of z = front, below y = fringe): no hair there."""
    return smin(G.Z - f32(front), f32(fringe) - G.Y, 0.012)


def style_afro(G, h, b=None, sex=None):
    c = h.C + [0, 0.012, -0.016]
    r = np.array([h.R[0] + 0.052, h.R[1] + 0.06, 0.118])
    vol = ellipsoid(G.X, G.Y, G.Z, c, r)
    cut = smax(face_cut(G, h, h.ear[2] + 0.018, h.hairline - 0.003), below(G, h, hairline(h, nape_drop=0.004)), 0.01)
    vol = smax(vol, cut, 0.008)
    # curls all over the outside
    rng = np.random.default_rng(11)
    n = 520
    k = np.arange(n) + 0.5
    phi = np.arccos(1 - 2 * k / n)
    th = np.pi * (1 + 5**0.5) * k
    d = np.stack([np.sin(phi) * np.sin(th), np.cos(phi), np.sin(phi) * np.cos(th)], 1)
    centres = c + d * r * 0.93 + rng.normal(0, 0.003, (n, 3))
    keep = G.sample(cut, centres) < -0.004
    radii = rng.uniform(0.0115, 0.0155, keep.sum())
    F = curls(G, vol + 0.006, centres[keep], radii, 0.005)
    F = smax(F, cut, 0.006)
    F = smax(F, front_taper(G, h, 0.9), 0.012)
    return Shape(F, flow=None, tris=8500)


def style_mohawk(G, h):
    C = h.C
    phi = np.degrees(np.arctan2(G.Y - f32(C[1]), -(G.Z - f32(C[2]))))  # 0 behind, 90 on top, 180 in front
    H = keys(phi, [(-60, 0.004), (-38, 0.018), (10, 0.042), (90, 0.056), (140, 0.046), (168, 0.026), (180, 0.012)])
    tooth = 1 - np.mod((phi + 12) / 31, 1)  # a sawtooth: each spike rises gently from the front and drops behind
    H = H * (0.66 + 0.34 * tooth**1.4)
    w = 0.0175 * (1 - 0.62 * np.clip(G.dB / np.maximum(H, 1e-3), 0, 1))
    ridge = smax(G.dB - H, np.abs(G.X) - w, 0.005)
    F = smax(ridge, below(G, h, hairline(h)), 0.003)
    return Shape(F, flow=lambda p, n: np.tile([0.0, 0.0, 1.0], (len(p), 1)), tris=4200)


def curtain(G, h, bottom, grow=0.014, narrow=None, round_=0.006) -> np.ndarray:
    """Hair hanging straight down from the widest part of the head to `bottom` (a height, or a field of them)."""
    ax, az = f32(h.R[0] + grow), f32(0.098 + grow)
    if narrow is not None:  # long hair gets a little narrower as it falls
        ax = ax * (1 - narrow)
        az = az * (1 - narrow * 0.6)
    cz = f32(h.C[2] - 0.004)
    ring = (np.sqrt((G.X / ax) ** 2 + ((G.Z - cz) / az) ** 2) - 1) * np.minimum(ax, az)
    # strands: shallow vertical grooves all around
    ring = ring + 0.0011 * (0.5 + 0.5 * np.sin(np.arctan2(G.X, G.Z - cz) * 58))
    tube = smax(ring, G.Y - f32(h.C[1]), 0.02)
    return smax(tube, bottom - G.Y, round_)


def helmet(G, h, t: float) -> np.ndarray:
    """Hair following the skull, down to the ears."""
    return smax(G.dB - f32(t), f32(h.ear_bottom) - G.Y, 0.01)


def style_bob(G, h):
    # a little longer in front than behind
    bottom = f32(h.chin + 0.004) + 0.03 * smoothstep(h.C[2] + 0.03, h.C[2] - 0.08, G.Z)
    outer = smin(helmet(G, h, 0.013), curtain(G, h, bottom, round_=0.004), 0.02)
    shell = smax(outer, -(outer + 0.017), 0.004)
    # the sides come forward a little as they fall, framing the cheeks
    front = f32(h.ear[2] + 0.024) + 0.014 * smoothstep(h.brow, h.chin, G.Y)
    F = smax(shell, smin(G.Z - front, f32(h.brow + 0.012) - G.Y, 0.012), 0.006)
    F = F + 0.0006 * noise(G, 0.02, 5)
    return Shape(F, flow=flow_from([0, h.top + 0.01, h.C[2] + 0.02]), tris=6500)


def style_long(G, h):
    end = h.shoulder - 0.1
    bottom = f32(end) + 0.04 * (G.X / 0.085) ** 2  # a soft U at the ends
    outer = smin(helmet(G, h, 0.012), curtain(G, h, bottom, narrow=0.2 * smoothstep(h.chin, end, G.Y)), 0.02)
    # a centre parting: a soft valley over the front of the head
    part = 0.0028 * np.exp(-((G.X / 0.0045) ** 2)) * smoothstep(h.C[2] - 0.03, h.C[2] + 0.03, G.Z) * smoothstep(h.ear_top, h.top, G.Y)
    outer = outer + part
    shell = smax(outer, -(outer + 0.012), 0.004)
    # the face, and below the jaw only behind the neck, so it falls on the back
    front = keys(G.Y, [(end - 0.1, h.ear[2] - 0.022), (h.chin - 0.01, h.ear[2] - 0.022), (h.chin + 0.03, h.ear[2] + 0.024), (h.top, h.ear[2] + 0.024)])
    F = smax(shell, smin(G.Z - front, below(G, h, hairline(h, sideburn=False)), 0.012), 0.008)
    # it lies on the shoulders and back instead of going through them
    F = smax(F, 0.002 - G.dB, 0.003)
    return Shape(F, flow=flow_from([0, h.top + 0.01, h.C[2] + 0.02]), tris=7500)


def style_ponytail(G, h):
    C, R = h.C, h.R
    cap = smax(G.dB - 0.0055, below(G, h, hairline(h, nape_drop=0.004)), 0.0015)
    tie_c = np.array([0.0, C[1] + R[1] * 0.12, h.back - 0.002])
    axis = np.array([0.0, 0.3, -1.0])
    tie = torus(G.X, G.Y, G.Z, tie_c - axis / np.linalg.norm(axis) * 0.004, axis, 0.013, 0.0045)
    start = tie_c + np.array([0, 0.0, -0.008])
    spine = bezier(start, start + [0, 0.012, -0.03], start + [0, -0.06, -0.036], start + [0, -0.17, 0.01])
    t = np.linspace(0, 1, len(spine))
    radii = np.interp(t, [0, 0.08, 0.25, 0.55, 0.85, 1], [0.0105, 0.0135, 0.0175, 0.0135, 0.009, 0.0055])
    near = (G.Z < h.back + 0.03) & (G.Y > start[1] - 0.25)
    tail = capsule_chain(G.X, G.Y, G.Z, spine, radii, near)
    tail = smax(tail, 0.003 - G.dB, 0.003)
    F = smin(cap, tail, 0.006)
    F = smin(F, tie, 0.0015)
    spine_tree = cKDTree(spine)
    dirs = np.gradient(spine, axis=0)

    def flow(p, n):
        d, j = spine_tree.query(p)
        to_tie = tie_c - p
        return np.where((d < 0.028)[:, None] & (p[:, 2] < h.back + 0.004)[:, None], dirs[j], to_tie)

    return Shape(F, tie=tie, flow=flow, tris=5500)


def style_bun(G, h):
    C, R = h.C, h.R
    cap = smax(G.dB - 0.0055, below(G, h, hairline(h, nape_drop=0.004)), 0.0015)
    bc = C + [0, R[1] * 0.98, -0.032]
    q = np.stack([G.X - f32(bc[0]), G.Y - f32(bc[1]), G.Z - f32(bc[2])])
    ang = np.arctan2(q[0], q[2])
    bun = ellipsoid(G.X, G.Y, G.Z, bc + [0, 0.012, 0], [0.029, 0.024, 0.029])
    bun = bun - 0.0016 * (0.5 + 0.5 * np.sin(ang * 5 + q[1] * 160))
    tie = torus(G.X, G.Y, G.Z, bc - [0, 0.006, 0], np.array([0.0, 1.0, 0.08]), 0.019, 0.004)
    F = smin(cap, bun, 0.008)
    F = smin(F, tie, 0.0015)

    def flow(p, n):
        rel = p - bc
        around = np.cross(rel, [0.0, 1.0, 0.0])
        return np.where((rel[:, 1] > -0.004)[:, None], around, bc - p)

    return Shape(F, tie=tie, flow=flow, tris=5500)


# ------------------------------------------------------------------ longer, made of locks
def signed_azimuth(G: Grid, h: Head) -> np.ndarray:
    """Degrees around the vertical axis through the skull: 0 in front, 90 at the ear on the right (+x), -90 at the other."""
    return np.degrees(np.arctan2(G.X, G.Z - f32(h.C[2]))).astype(f32)


def gradient_of(G: Grid):
    """The way out of the body at any point."""
    g = [ndimage.gaussian_filter(np.gradient(G.dB, axis=k), 1.0) for k in range(3)]

    def at(p):
        n = np.stack([G.sample(c, p) for c in g], 1)
        return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9)

    return at


def smooth_path(pts, n: int) -> np.ndarray:
    """A curve through the points (Catmull-Rom), as n points at even distances."""
    p = np.asarray(pts, dtype=np.float64)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(q) - 2):
        t = np.linspace(0, 1, 24, endpoint=False)[:, None]
        a, b, c, d = q[i - 1], q[i], q[i + 1], q[i + 2]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    c = np.vstack(out + [p[-1:]])
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
    return np.stack([np.interp(np.linspace(0, s[-1], n), s, c[:, k]) for k in range(3)], 1)


def off_skin(G: Grid, out, p: np.ndarray, gap, rounds=6) -> np.ndarray:
    """The points, moved out until they are at least `gap` over the skin."""
    p = p.copy()
    for _ in range(rounds):
        d = G.sample(G.dB, p)
        p += out(p) * np.maximum(gap - d, 0)[:, None]
    return p


def tubes(G: Grid, chains: list, k: float) -> np.ndarray:
    """Many tubes, each a list of points and their radii, softly merged where they touch."""
    F = np.full(G.shape, 1.0, f32)
    for pts, radii in chains:
        lo = np.floor((pts.min(0) - radii.max() - 0.012 - G.origin) / STEP).astype(int)
        hi = np.ceil((pts.max(0) + radii.max() + 0.012 - G.origin) / STEP).astype(int) + 1
        box = tuple(slice(max(0, a), max(1, b)) for a, b in zip(lo, hi))
        X, Y, Z = G.X[box], G.Y[box], G.Z[box]
        q = np.stack([X.ravel(), Y.ravel(), Z.ravel()], 1)
        # the points are close together: the nearest one and its two neighbours are enough
        d, j = cKDTree(pts).query(q, distance_upper_bound=0.03)
        near = np.isfinite(d)
        best = np.full(len(q), 1.0)
        qn, jn = q[near], j[near]
        m = np.full(len(qn), 1.0)
        for a, b in ((np.maximum(jn - 1, 0), jn), (jn, np.minimum(jn + 1, len(pts) - 1))):
            ab = pts[b] - pts[a]
            L2 = (ab * ab).sum(1) + 1e-12
            t = np.clip(((qn - pts[a]) * ab).sum(1) / L2, 0, 1)
            m = np.minimum(m, np.linalg.norm(qn - pts[a] - ab * t[:, None], axis=1) - (radii[a] + (radii[b] - radii[a]) * t))
        best[near] = m
        F[box] = smin(F[box], best.reshape(X.shape).astype(f32), k)
    return F


def along(chains: list):
    """The way the nearest tube runs."""
    pts = np.vstack([p for p, _ in chains])
    dirs = np.vstack([np.gradient(p, axis=0) for p, _ in chains])
    tree = cKDTree(pts)

    def f(p, n):
        return dirs[tree.query(p)[1]]

    return f


def plait(spine: np.ndarray, out: np.ndarray, wide: float, deep: float, r: float, pitch: float) -> list:
    """Three strands woven around a spine: `out` is the way away from the body at each of its points."""
    step = np.r_[0, np.cumsum(np.linalg.norm(np.diff(spine, axis=0), axis=1))]
    t = np.gradient(spine, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    side = np.cross(t, out)
    side /= np.linalg.norm(side, axis=1, keepdims=True)
    up_ = np.cross(side, t)
    # thinner toward the end
    slim = np.interp(step / step[-1], [0, 0.13, 0.6, 1], [0.58, 1, 0.96, 0.7])
    chains = []
    for i in range(3):
        a = 2 * np.pi * (step / pitch + i / 3)
        pts = spine + side * (wide * slim * np.sin(a))[:, None] + up_ * (deep * slim * np.sin(2 * a))[:, None]
        chains.append((pts, r * slim))
    return chains


def style_braids(G, h):
    """Two braids from the forehead to the nape, tight to the head, that fall over the shoulders."""
    out = gradient_of(G)
    C, R = h.C, h.R
    chains, ties, tails, ends = [], [], [], []
    for sx in (1, -1):
        on_head = np.array([
            [0.026, h.hairline + 0.004, h.forehead - 0.006],
            [0.036, h.top - 0.012, C[2] + R[2] * 0.42],
            [0.046, h.top - 0.012, C[2] - R[2] * 0.12],
            [0.056, C[1] + 0.018, h.back + 0.035],
            [0.054, h.ear[1] + 0.002, h.back + 0.03],
            [0.056, h.nape + 0.004, h.back + 0.052],
        ])
        falling = np.array([
            [0.066, h.nape - 0.035, h.ear[2] - 0.022],
            [0.078, h.shoulder + 0.045, h.ear[2] + 0.012],
            [0.080, h.shoulder + 0.002, h.ear[2] + 0.05],
            [0.078, h.shoulder - 0.075, h.ear[2] + 0.075],
        ])
        spine = smooth_path(np.vstack([on_head, falling]) * [sx, 1, 1], 190)
        t = np.linspace(0, 1, len(spine))
        # half sunk in the hair on the head, and lying on the body as it falls
        gap = np.interp(t, [0, 0.42, 0.56, 1], [0.007, 0.0085, 0.0165, 0.0155])
        for _ in range(3):
            d = G.sample(G.dB, spine)
            head_part = t < 0.5
            move = np.where(head_part, gap - d, np.maximum(gap - d, 0))
            spine = spine + out(spine) * move[:, None]
            for k in range(3):
                spine[:, k] = ndimage.gaussian_filter1d(spine[:, k], 3, mode="nearest")
        braid = plait(spine, out(spine), 0.0104, 0.0052, 0.0076, 0.046)
        chains += braid
        # the tie, and the tuft under it
        e, d = spine[-1], spine[-1] - spine[-6]
        d = d / np.linalg.norm(d)
        ties.append(torus(G.X, G.Y, G.Z, e + d * 0.003, d, 0.0052, 0.0042))
        tuft = np.stack([e + d * x for x in np.linspace(0, 0.034, 14)])
        tuft = off_skin(G, out, tuft, 0.011)
        tails.append((tuft, np.interp(np.linspace(0, 1, 14), [0, 0.2, 0.55, 1], [0.006, 0.0075, 0.0098, 0.0035])))
        ends.append(e)
    weave = tubes(G, chains + tails, 0.0012)
    # the rest of the hair, pulled tight toward them from a parting in the middle
    part = smoothstep(0.0015, 0.006, np.abs(G.X))
    pull = 0.0009 * (0.5 + 0.5 * np.sin((G.Y * 0.35 + G.Z) * f32(2 * np.pi / 0.0085)))
    T = -0.0012 + (0.0062 - pull) * part
    cap = smax(G.dB - T, below(G, h, hairline(h, nape_drop=0.002)), 0.0014)
    F = smin(cap, weave, 0.0022)
    tie = np.minimum(ties[0], ties[1])
    F = smin(F, tie, 0.001)
    run = along(chains + tails)
    spines = np.vstack([p for p, _ in chains])
    tree = cKDTree(spines)

    def flow(p, n):
        d, j = tree.query(p)
        return np.where((d < 0.0125)[:, None], run(p, n), spines[j] - p)

    return Shape(F, tie=tie, flow=flow, tris=11000, hangs=True)


def style_locs(G, h, b=None, sex=None):
    """Dreadlocks down to the shoulders, falling to the sides of the face and behind."""
    out = gradient_of(G)
    line = hairline(h, sideburn=False)

    def azim(p):
        return np.degrees(np.arctan2(np.abs(p[:, 0]), p[:, 2] - h.C[2]))

    roots, nrm = scalp_points(b, sex, h, lambda p: p[:, 1] > keys(azim(p), line) + 0.004, 0.0245, 21)
    rng = np.random.default_rng(22)
    chains = []
    laid = np.full(G.shape, 1.0, f32)
    for i in np.argsort(roots[:, 1]):  # the lowest first: the ones from the top fall over them
        p0, n0 = roots[i], nrm[i]
        side = np.sign(p0[0]) if abs(p0[0]) > 0.004 else rng.choice([-1, 1])
        front = float(np.clip((p0[2] - h.C[2] + 0.01) / h.R[2], 0, 1))  # 0 from the ears back, 1 at the forehead
        r = rng.uniform(0.0066, 0.0084)
        end = h.shoulder + rng.uniform(0.0, 0.034) - 0.03 * float(np.clip((h.C[2] - p0[2]) / h.R[2], 0, 1))
        d = n0 * 0.5 + np.array([side * (0.05 + 0.95 * front), 0.1, -0.2 - 0.75 * front])
        d /= np.linalg.norm(d)
        p = p0 + n0 * 0.002
        pts = [p0 - n0 * 0.003, p]
        phase, sway = rng.uniform(0, 6.28), rng.uniform(0.02, 0.06)
        for s in range(90):
            height = float(np.clip((p[1] - h.ear_top) / (h.top - h.ear_top), 0, 1))
            d = d + np.array([side * 0.1 * front * height, -0.36, -0.1 * front])
            d = d + np.array([np.sin(phase + s * 0.42), 0, np.cos(phase * 1.7 + s * 0.35)]) * sway
            # past the widest part of the head it comes in toward the neck
            if p[1] < h.ear[1]:
                d = d - np.array([p[0], 0, p[2] - h.C[2] + 0.02]) * 1.3
            # out of the face: from the brows down, nothing in front of the ears
            if p[1] < h.brow + 0.03 and p[2] > h.ear[2] + 0.018:
                d = d + np.array([side * 0.25, 0, -0.5])
            d /= np.linalg.norm(d)
            p = p + d * 0.005
            # over the skin and, a little, over the locks that are already there
            q = p[None]
            for _ in range(3):
                skin = float(G.sample(G.dB, q)[0])
                if skin < r + 0.0015:
                    q = q + out(q) * (r + 0.0015 - skin)
                other = float(G.sample(laid, q)[0])
                if other < r * 0.5:
                    away = q[0] - np.array([0, q[0][1], h.C[2] - 0.004])
                    q = q + (away / (np.linalg.norm(away) + 1e-9))[None] * (r * 0.5 - other) * 0.7
            d = q[0] - pts[-1]
            d /= np.linalg.norm(d) + 1e-9
            p = q[0]
            pts.append(p)
            if p[1] < end:
                break
        pts = np.array(pts)
        for k in range(3):
            pts[2:, k] = ndimage.gaussian_filter1d(pts[:, k], 1.6, mode="nearest")[2:]
        m = len(pts)
        knots = 1 + 0.1 * np.sin(np.arange(m) * 0.9 + phase)
        radii = r * knots * np.interp(np.linspace(0, 1, m), [0, 0.06, 0.9, 1], [0.95, 1, 0.92, 0.62])
        chains.append((pts, radii))
        laid = np.minimum(laid, tubes(G, [(pts, radii)], 0.001))
    cap = smax(G.dB - 0.0035, below(G, h, line), 0.0015)
    F = smin(cap, tubes(G, chains, 0.0007), 0.0016)
    F = smax(F, 0.0015 - G.dB, 0.002)
    F = smin(F, cap, 0.001)
    return Shape(F, flow=along(chains), tris=12000, hangs=True)


def style_undercut(G, h):
    """Shaved around, and long on top: parted at one side, it falls over the other."""
    th = signed_azimuth(G, h)
    shaved = smax(G.dB - 0.0016, below(G, h, hairline(h, nape_drop=-0.004)), 0.001)
    # where the long hair ends: at the parting's side, high; at the other, down to the cheekbone
    line = keys(th, [
        (-180, h.ear_top + 0.036), (-150, h.ear_top + 0.026), (-122, h.ear_top - 0.002), (-98, h.ear[1] - 0.008), (-74, h.ear_bottom + 0.004),
        (-56, h.eye - 0.014), (-34, h.brow - 0.004), (-10, h.brow + 0.018), (16, h.hairline - 0.01), (40, h.hairline + 0.002),
        (62, h.ear_top + 0.05), (105, h.ear_top + 0.046), (150, h.ear_top + 0.042), (180, h.ear_top + 0.036),
    ])
    edge = line - G.Y
    over = smoothstep(0.045, -0.05, G.X)  # 0 at the parting, 1 at the other side
    rise = smoothstep(0.0, 0.016, -edge)
    ridge = np.exp(-(((G.X - 0.016) / 0.036) ** 2)) * smoothstep(h.C[2] - 0.085, h.C[2] + 0.02, G.Z)
    T = 0.004 + rise * (0.0095 + 0.0145 * ridge + 0.002 * over)
    # past the widest part of the head it hangs straight down, thinner toward the ends
    hang = curtain(G, h, line, grow=0.011, round_=0.004)
    hang = smax(hang, G.X + f32(0.02), 0.012)
    outer = smin(G.dB - T, hang, 0.014) + 0.0055 * smoothstep(-0.028, 0.0, edge) * over
    # locks that run away from the parting
    a = np.arctan2(G.Z - f32(h.C[2] - 0.01), f32(0.06) - G.X)
    locks = np.sin(a * 17 + 4 * over)
    shell = smax(outer + 0.0021 * (0.5 + 0.5 * locks) * rise, -(outer + 0.015), 0.004)
    long_ = smax(shell, edge + 0.004 * locks * over, 0.003)
    F = smin(shaved, long_, 0.0008)
    return Shape(F, stubble=0.0009 - long_, flow=flow_from([0.06, h.top - 0.012, h.C[2] + 0.006]), tris=7000)


def style_wavy(G, h):
    """Down to the shoulders, in waves, with the parting at one side."""
    cz = f32(h.C[2] - 0.004)
    a = np.arctan2(G.X, G.Z - cz)
    fall = smoothstep(h.C[1] + 0.02, h.chin + 0.01, G.Y)  # the waves grow as it falls
    wave = np.sin(G.Y * f32(2 * np.pi / 0.052) + 0.9 * np.sin(a * 2 + 0.6))
    end = h.shoulder + 0.026
    bottom = f32(end) + 0.005 * np.sin(a * 11)
    top = helmet(G, h, 0.0155)
    # without its lower end, to hollow it out: otherwise it would have a floor, in front of the neck
    tube = smin(top, curtain(G, h, f32(end - 0.2), grow=0.019), 0.024)
    outer = smin(top, curtain(G, h, bottom, grow=0.019, round_=0.007), 0.024)
    outer = outer - fall * 0.0052 * wave
    # locks that go from side to side
    locks = np.sin((a + fall * 0.13 * np.sin(G.Y * f32(2 * np.pi / 0.052) + 1.3)) * 17)
    outer = outer + 0.0021 * (0.5 + 0.5 * locks) * (0.35 + 0.65 * fall)
    # the parting, off the middle
    part = 0.0042 * np.exp(-(((G.X - 0.021) / 0.0046) ** 2)) * smoothstep(h.C[2] - 0.035, h.C[2] + 0.03, G.Z) * smoothstep(h.ear_top, h.top, G.Y)
    outer = outer + part
    shell = smax(outer, -(tube - fall * 0.0052 * wave + 0.017), 0.004)
    front = f32(h.ear[2] + 0.03) + 0.006 * wave * fall
    F = smax(shell, smin(G.Z - front, below(G, h, hairline(h, front_drop=0.004, sideburn=False)), 0.014), 0.007)
    F = smax(F, 0.002 - G.dB, 0.003)

    def flow(p, n):
        d = p - np.array([0.021, h.top + 0.008, h.C[2] + 0.02])
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        k = np.clip((h.C[1] - p[:, 1]) / 0.08, 0, 1)
        side = np.cross(n, [0.0, 1.0, 0.0])
        return d + side * (0.75 * k * np.sin(p[:, 1] * 2 * np.pi / 0.052 + 0.4))[:, None]

    return Shape(F, flow=flow, tris=8500, hangs=True)


def style_pixie(G, h):
    """Short and layered, round behind, with a long fringe to one side."""
    th = signed_azimuth(G, h)
    line = keys(th, [
        (-180, h.nape - 0.002), (-140, h.nape + 0.008), (-110, h.ear[1] - 0.004), (-102, h.ear_top - 0.002), (-86, h.ear_top - 0.007),
        (-80, h.ear[1] - 0.014), (-70, h.ear[1] - 0.004), (-54, h.eye + 0.008), (-36, h.brow - 0.002), (-14, h.brow + 0.008),
        (12, h.hairline - 0.014), (36, h.hairline + 0.002), (54, h.hairline - 0.01), (70, h.ear[1] - 0.004), (80, h.ear[1] - 0.014),
        (86, h.ear_top - 0.007), (102, h.ear_top - 0.002), (110, h.ear[1] - 0.004), (140, h.nape + 0.008), (180, h.nape - 0.002),
    ])
    edge = line - G.Y
    # a rounder skull, fuller behind the crown, on hair that gets shorter toward the nape and the ears
    crown_ = ellipsoid(G.X, G.Y, G.Z, h.C + [0, 0.004, -0.012], h.R + [0.0095, 0.0215, 0.006])
    near = G.dB - (0.0042 + 0.0035 * smoothstep(h.ear[1], h.ear_top + 0.02, G.Y))
    fringe = G.dB - (0.0062 + 0.0075 * smoothstep(h.C[2] + 0.02, h.C[2] + 0.07, G.Z) * smoothstep(0.052, -0.02, G.X))
    outer = smin(smin(near, crown_, 0.012), fringe, 0.006)
    # layers: locks that turn away from the crown, some longer than others
    c = (f32(0.014), f32(h.C[2] - 0.034))
    far = np.sqrt((G.X - c[0]) ** 2 + (G.Z - c[1]) ** 2 + (0.9 * (f32(h.top) - G.Y)) ** 2)
    a = np.arctan2(G.X - c[0], G.Z - c[1]) + 5.5 * far + 0.22 * noise(G, 0.03, 31)
    lock = np.sin(a * 11)
    layer = np.sin(far * f32(2 * np.pi / 0.036) + 1.6 * np.sin(a * 5.5))
    outer = outer + (0.0019 * (0.5 - 0.5 * lock) + 0.0013 * (0.5 - 0.5 * layer)) * smoothstep(0.012, 0.045, far)
    F = smax(outer, edge + 0.0042 * lock, 0.0022)

    def flow(p, n):
        d = p - np.array([0.014, h.top + 0.004, h.C[2] - 0.034])
        return d / np.linalg.norm(d, axis=1, keepdims=True) - 0.55 * np.cross(n, [0.0, 1.0, 0.0])

    return Shape(F, flow=flow, tris=7000)


STYLES: dict[str, Callable] = {
    "buzz": style_buzz,
    "crop": style_crop,
    "undercut": style_undercut,
    "quiff": style_quiff,
    "slick": style_slick,
    "pixie": style_pixie,
    "curly": style_curly,
    "afro": style_afro,
    "mohawk": style_mohawk,
    "bob": style_bob,
    "wavy": style_wavy,
    "long": style_long,
    "braids": style_braids,
    "locs": style_locs,
    "ponytail": style_ponytail,
    "bun": style_bun,
}
NEEDS_BODY = {"curly", "afro", "locs"}


# ------------------------------------------------------------------ mesh
def taubin(v: np.ndarray, f: np.ndarray, iters=8, lam=0.5, mu=-0.53) -> np.ndarray:
    n = len(v)
    i = np.concatenate([f[:, 0], f[:, 1], f[:, 2], f[:, 1], f[:, 2], f[:, 0]])
    j = np.concatenate([f[:, 1], f[:, 2], f[:, 0], f[:, 0], f[:, 1], f[:, 2]])
    A = coo_matrix((np.ones(len(i)), (i, j)), shape=(n, n)).tocsr()
    A.data[:] = 1
    deg = np.asarray(A.sum(1)).ravel()
    for _ in range(iters):
        for s in (lam, mu):
            v = v + s * (A @ v / deg[:, None] - v)
    return v


def normals(v: np.ndarray, f: np.ndarray) -> np.ndarray:
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    vn = np.zeros_like(v)
    for k in range(3):
        np.add.at(vn, f[:, k], fn)
    return vn / (np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12)


def compact(v, f):
    used = np.unique(f)
    remap = -np.ones(len(v), np.int64)
    remap[used] = np.arange(len(used))
    return v[used], remap[f]


def mesh(G: Grid, s: Shape, b: Body, sex: str):
    F = s.F
    v, f, _, _ = marching_cubes(F, 0.0, spacing=(STEP, STEP, STEP), allow_degenerate=False)
    v = v + G.origin
    f = f.astype(np.int64)
    # what is inside the body is never seen
    dv = G.sample(G.dB, v)
    f = f[~(dv[f] < -0.0015).all(1)]
    # drop crumbs
    n = len(v)
    A = coo_matrix((np.ones(len(f) * 2), (np.r_[f[:, 0], f[:, 1]], np.r_[f[:, 1], f[:, 2]])), shape=(n, n))
    _, lab = connected_components(A, directed=False)
    sizes = np.bincount(lab[f[:, 0]], minlength=lab.max() + 1)
    f = f[sizes[lab[f[:, 0]]] >= 60]
    v, f = compact(v, f)
    v = taubin(v, f)
    # outward = towards increasing field
    g = np.stack(np.gradient(F), -1)
    gn = np.stack([G.sample(g[..., k], v) for k in range(3)], 1)
    if (normals(v, f) * gn).sum() < 0:
        f = f[:, ::-1]
    reduction = max(0.0, 1 - s.tris / len(f))
    if reduction > 0:
        v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_reduction=reduction, agg=5)
        v, f = v.astype(np.float64), f.astype(np.int64)
    v, f = compact(v, f)
    vn = normals(v, f)

    # bind to the body: weights of the nearest skin, averaged
    p = b.pos[sex]
    skin = np.where(b.mat == 0)[0]
    tree = cKDTree(p[skin])
    d, j = tree.query(v, k=10, workers=-1)
    w = 1 / (d**2 + 1e-6)
    W = np.zeros((len(v), len(b.regions)))
    for k in range(10):
        vi = skin[j[:, k]]
        for m in range(4):
            np.add.at(W, (np.arange(len(v)), b.ridx[vi, m]), w[:, k] * b.rw[vi, m])
    if s.hangs:
        # huge shoulders would tear it apart; and what is close together moves together
        for i, name in enumerate(b.regions):
            if name.startswith("shoulder"):
                W[:, b.regions.index("chest")] += W[:, i]
                W[:, i] = 0
        W /= W.sum(1, keepdims=True)
        i, j = np.r_[f[:, 0], f[:, 1], f[:, 2]], np.r_[f[:, 1], f[:, 2], f[:, 0]]
        A = coo_matrix((np.ones(len(i)), (i, j)), shape=(len(v), len(v))).tocsr()
        A = A + A.T
        deg = np.asarray(A.sum(1)).ravel()[:, None]
        for _ in range(20):
            W = 0.5 * W + 0.5 * (A @ W) / deg
    top = np.argsort(-W, axis=1)[:, :2]
    tw = np.take_along_axis(W, top, axis=1)
    wa = np.round(tw[:, 0] / tw.sum(1) * 255).astype(np.int32)
    top[wa == 255, 1] = top[wa == 255, 0]

    # ambient occlusion from the hair and the body
    both = np.minimum(F, G.dB)
    occ = np.zeros(len(v))
    for dist, wt in ((0.004, 0.5), (0.009, 0.3), (0.016, 0.2), (0.026, 0.12)):
        occ += wt * np.clip(dist - G.sample(both, v + vn * dist), 0, None) / dist
    ao = np.clip(1 - occ * 1.1, 0.25, 1)

    # which way the hair runs (for the sheen): along the surface
    if s.flow:
        t = s.flow(v, vn)
        t = t - (t * vn).sum(1, keepdims=True) * vn
        t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
    else:
        t = np.zeros_like(v)

    mat = np.full(len(v), HAIR, np.uint8)
    if s.tie is not None:
        mat[G.sample(s.tie, v) < 0.0012] = TIE
        t[mat == TIE] = 0
    if s.stubble is not None:
        mat[G.sample(s.stubble, v) < 0] = STUBBLE
        t[mat == STUBBLE] = 0
    return v, f, top.astype(np.uint8), wa.astype(np.uint8), t, ao, mat


def octahedral(t: np.ndarray) -> np.ndarray:
    """Unit vectors as two signed bytes each."""
    p = t[:, :2] / (np.abs(t).sum(1, keepdims=True) + 1e-12)
    back = t[:, 2] < 0
    p[back] = (1 - np.abs(p[back][:, ::-1])) * np.where(p[back] >= 0, 1, -1)
    return np.round(p * 127).astype(np.int8)


def write(style: str, sex: str, parts) -> dict:
    v, f, ridx, wa, t, ao, mat = parts
    lo, hi = v.min(0), v.max(0)
    scale = (hi - lo) / 65535
    q = np.round((v - lo) / scale).astype(np.uint16)
    # per vertex: region a, region b, weight of a (0–255), ambient occlusion (0–255)
    bind = np.stack([ridx[:, 0], ridx[:, 1], wa, np.round(ao * 255).astype(np.uint8)], 1).astype(np.uint8)
    sections = [
        ("pos", q.tobytes()),
        ("tris", f.astype(np.uint16).tobytes()),
        ("bind", bind.tobytes()),
        ("material", mat.tobytes()),
    ]
    if np.abs(t).sum() > 0:
        sections.append(("flow", octahedral(t).tobytes()))
    offsets, blob = {}, b""
    for name, data in sections:
        while len(blob) % 4:
            blob += b"\0"
        offsets[name] = [len(blob), len(data)]
        blob += data
    (DATA / "hair").mkdir(exist_ok=True)
    name = f"{style}-{sex}.bin"
    (DATA / "hair" / name).write_bytes(blob)
    return {
        "file": f"hair/{name}",
        "vertices": len(v),
        "triangles": len(f),
        "origin": [round(float(x), 6) for x in lo],
        "scale": [float(x) for x in scale],
        "offsets": offsets,
        "bytes": len(blob),
    }


def main(argv: list[str]) -> None:
    b = load_body()
    want = argv or list(STYLES)
    index_path = DATA / "hair.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {"v": 1, "styles": {}}
    for sex in ("m", "f"):
        h = head_of(b, sex)
        print(f"{sex}: C={np.round(h.C, 4)} R={np.round(h.R, 4)} hairline={h.hairline:.3f} ear={np.round(h.ear, 3)} ear θ={np.round(h.ear_theta, 1)} chin={h.chin:.3f} shoulder={h.shoulder:.3f}")
        G = body_grid(b, sex, h)
        for style in want:
            t = time.time()
            shape = STYLES[style](G, h, b, sex) if style in NEEDS_BODY else STYLES[style](G, h)
            info = write(style, sex, mesh(G, shape, b, sex))
            index["styles"].setdefault(style, {})[sex] = info
            print(f"  {style}-{sex}: {info['vertices']} vertices, {info['triangles']} triangles, {info['bytes'] // 1024} KB, {time.time() - t:.1f}s")
    index["styles"] = {k: index["styles"][k] for k in STYLES if k in index["styles"]}
    index["source"] = "made by tools/build_hair.py for the MakeHuman body (CC0)"
    index_path.write_text(json.dumps(index, separators=(",", ":")))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
