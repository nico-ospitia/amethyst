"""Draw the logo, a dumbbell cut as a gem, and what the app plays with it when it opens.

It's a 3D scene, drawn by Blender (bpy). What there is to draw:

  logo     the gem, big. Output: every icon, on its violet, and public/img/opening/logo.webp, without it
  stills   the same dumbbell made of stone, its three cracks, and the gem lit from three sides
  spin     the gem turning once until it stops as the logo: 37 pictures, thirty a second
  bits     the pieces of the stone as it breaks, around that gem: 19 pictures

Output (committed): public/icons/logo-*.png and public/img/opening/*.webp. public/opening.js puts them together, and says how
many pictures a reel has and how many go in each strip: change both at once.

  python3 tools/build_logo.py              # everything: about half an hour with four cores
  python3 tools/build_logo.py logo spin    # only those
  python3 tools/build_logo.py --draft /tmp/logo spin    # quick and rough, in that folder, to look at a change

The pictures as they come out of Blender stay in tools/.cache/logo, and those that are there aren't drawn again: after changing
the scene, take them away. Needs bpy (from PyPI, 400 MB, for one exact version of Python), numpy, scipy and pillow.
"""
from __future__ import annotations

import argparse
import math
import random
from pathlib import Path
from typing import Callable

import bpy  # first: the next two come inside it
import bmesh
from mathutils import Matrix, Vector, noise
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import ConvexHull, HalfspaceIntersection

ROOT = Path(__file__).resolve().parent.parent
FPS = 30
AMETHYST = ["#1a0350", "#330a8c", "#4f12b4", "#7022e0", "#8f3dff", "#ab66ff", "#c48cff", "#d9b3ff", "#ecd8ff", "#ffffff"]
STONE = "#8e8b7a"

# the dumbbell lies along z, from -(GAP + HEAD) to GAP + HEAD, and TILT turns it as the logo is
RADIUS, HEAD, GAP, BAR = 0.55, 0.5, 0.27, 0.17


def aim(d, roll=0.0) -> Matrix:
    """Turns z to that direction."""
    return Vector((0, 0, 1)).rotation_difference(Vector(d).normalized()).to_matrix().to_4x4() @ Matrix.Rotation(math.radians(roll), 4, "Z")


TILT = aim((-0.84, -0.46, 0.38), 27)
turned = lambda p: Vector(np.array(TILT.to_3x3()) @ np.array(p, float))
unit = lambda v: np.array(v, float) / np.linalg.norm(v)


def linear(code: str) -> np.ndarray:
    c = np.array([int(code[i : i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


rgba = lambda code: (*linear(code), 1.0)


# --- the studio ---------------------------------------------------------------------------------------------------------


def studio(pixels: int, samples: int, wide=2.0, high=2.0, light=1.0, sky=1.8) -> None:
    """An empty place with its lights, seen without perspective: that much of it, around the middle. `light`: how strong they
    are; `sky`: how bright what's seen through the glass is."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    c = s.cycles
    c.device, c.samples, c.use_adaptive_sampling, c.adaptive_threshold = "CPU", samples, True, 0.02
    c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
    c.max_bounces, c.transmission_bounces, c.glossy_bounces, c.diffuse_bounces, c.transparent_max_bounces = 24, 20, 8, 3, 16
    c.caustics_reflective = c.caustics_refractive = True
    c.sample_clamp_indirect, c.blur_glossy = 6, 0.3
    r = s.render
    r.resolution_x, r.resolution_y = pixels, round(pixels * high / wide)
    r.film_transparent = True
    r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGBA"
    s.view_settings.view_transform = "Standard"
    camera = bpy.data.cameras.new("camera")
    camera.type, camera.ortho_scale, camera.clip_end = "ORTHO", max(wide, high), 100
    s.camera = add("camera", camera, Matrix.Translation((0, 0, 12)))
    s.world = bpy.data.worlds.new("world")
    s.world.use_nodes = True
    around(s.world.node_tree)
    behind(sky)
    lamp((-3.2, 4.2, 4.6), 2.2, 420 * light)
    lamp((4.2, 1.6, 2.5), 1.4, 170 * light, "#ffd9f2")
    lamp((-3.8, -2.4, 2.2), 1.6, 110 * light, "#cfe0ff")
    lamp((0.6, 3.4, -2.2), 2.6, 260 * light, "#d9b8ff")


def add(name: str, data, at=None):
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    if at is not None:
        o.matrix_world = at
    return o


def lamp(at, size, power, color="#ffffff") -> None:
    d = bpy.data.lights.new("lamp", "AREA")
    d.size, d.energy, d.color = size, power, linear(color)
    o = add("lamp", d)
    o.location = at
    o.rotation_euler = (-Vector(at)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False


class Nodes:
    """A material, a node at a time: `new(type, input=value…)` gives the node, and what's a node's output is linked."""

    def __init__(self, tree):
        self.tree = tree
        tree.nodes.clear()

    def new(self, kind: str, props: dict | None = None, **inputs):
        n = self.tree.nodes.new(f"ShaderNode{kind}")
        for k, v in (props or {}).items():
            setattr(n, k, v)
        for k, v in inputs.items():
            to = n.inputs[int(k[1:]) if k[1:].isdigit() else k.replace("_", " ")]
            if isinstance(v, bpy.types.NodeSocket):
                self.tree.links.new(v, to)
            else:
                to.default_value = v
        return n

    def ramp(self, colors: list[str], at):
        """Those colours, the same distance apart."""
        n = self.new("ValToRGB", _0=at)
        e = n.color_ramp.elements
        e[0].color, e[1].color = rgba(colors[0]), rgba(colors[-1])
        for i, c in enumerate(colors[1:-1], 1):
            e.new(i / (len(colors) - 1)).color = rgba(c)
        return n.outputs[0]


def around(tree) -> None:
    """What the glass reflects: a sky lit from above."""
    n = Nodes(tree)
    y = n.new("SeparateXYZ", _0=n.new("TexCoord").outputs["Generated"]).outputs["Y"]
    color = n.ramp(["#35108f", "#7a35ea", "#c08bff"], n.new("MapRange", _0=y, _1=-1, _2=1).outputs[0])
    n.new("OutputWorld", _0=n.new("Background", _0=color, _1=1.15).outputs[0])


def behind(power: float) -> None:
    """What's seen through the glass, and only through it: that sky again, brighter, with a glint of pink and another of blue."""
    n = 256
    y, x = np.mgrid[0:n, 0:n] / (n - 1)
    t = np.clip(0.5 + (x - 0.5) * -0.55 + (y - 0.5) * 1.05, 0, 1) * 4
    i = np.minimum(t.astype(int), 3)
    f = (t - i)[..., None]
    tones = np.array([linear(h) for h in ("#2a0878", "#6a22e6", "#a95cff", "#e2c4ff", "#ffffff")])
    c = tones[i] * (1 - f) + tones[i + 1] * f
    for h, cx, cy, r, k in (("#ff4d9d", 1.0, 0.35, 0.42, 0.75), ("#4a63ff", 0.32, 0.0, 0.45, 0.8)):
        c = c + (linear(h) - c) * (np.clip(1 - np.hypot(x - cx, y - cy) / r, 0, 1)[..., None] * k)
    img = bpy.data.images.new("sky", n, n, float_buffer=True)
    img.colorspace_settings.name = "Linear Rec.709"
    img.pixels.foreach_set(np.dstack([c, np.ones((n, n))]).astype(np.float32).ravel())
    img.update()
    m = bpy.data.materials.new("sky")
    m.use_nodes = True
    q = Nodes(m.node_tree)
    place = q.new("Mapping", Vector=q.new("TexCoord").outputs["Object"], Location=(0.5, 0.5, 0), Scale=(0.5, 0.5, 1)).outputs[0]
    color = q.new("TexImage", {"image": img, "extension": "EXTEND"}, _0=place).outputs[0]
    q.new("OutputMaterial", _0=q.new("Emission", _0=color, _1=power).outputs[0])
    o = mesh([(-8, -8, 0), (8, -8, 0), (8, 8, 0), (-8, 8, 0)], [(0, 1, 2, 3)], m, at=Matrix.Translation((0, 0, -3)))
    o.visible_diffuse = o.visible_glossy = o.visible_shadow = o.visible_camera = False


# --- what things are made of --------------------------------------------------------------------------------------------


def gem(share=0.45, light=(-0.4, 0.8, 0.45), power=1.4):
    """Amethyst: each face has the tone that the light gives it (`share` of it), and the rest is real glass, with what's behind
    it and its faces on the other side."""
    m = bpy.data.materials.new("gem")
    m.use_nodes = True
    n = Nodes(m.node_tree)
    glass = n.new("BsdfPrincipled", Base_Color=(1, 1, 1, 1), Transmission_Weight=1, Roughness=0, IOR=1.54)
    faces = n.new("VectorMath", {"operation": "DOT_PRODUCT"}, _0=n.new("NewGeometry").outputs["True Normal"], _1=tuple(unit(light)))
    lit = n.new("Math", {"operation": "POWER"}, _0=n.new("MapRange", _0=faces.outputs["Value"], _1=-1, _2=1).outputs[0], _1=power)
    tone = n.new("Emission", _0=n.ramp(AMETHYST, n.new("MapRange", _0=lit.outputs[0], _3=0.05, _4=1).outputs[0]), _1=1)
    deep = n.new("VolumeAbsorption", _0=(0.46, 0.09, 0.88, 1), _1=1)
    n.new("OutputMaterial", _0=n.new("MixShader", _0=share, _1=glass.outputs[0], _2=tone.outputs[0]).outputs[0], _1=deep.outputs[0])
    return m


def solid(color: str, rough: float, bump=0.0, grain=8.0, shine=0.5, glow=0.0):
    m = bpy.data.materials.new("solid")
    m.use_nodes = True
    n = Nodes(m.node_tree)
    p = n.new("BsdfPrincipled", Base_Color=rgba(color), Roughness=rough, Specular_IOR_Level=shine)
    if glow:
        p.inputs["Emission Color"].default_value, p.inputs["Emission Strength"].default_value = rgba(color), glow
    if bump:
        height = n.new("TexNoise", Scale=grain, Detail=8).outputs[0]
        n.tree.links.new(n.new("Bump", Strength=bump, Distance=0.05, Height=height).outputs[0], p.inputs["Normal"])
    n.new("OutputMaterial", _0=p.outputs[0])
    return m


rock = lambda: solid(STONE, 0.85, bump=0.5, grain=9, shine=0.25)


# --- solids -------------------------------------------------------------------------------------------------------------


def mesh(points, faces, material, bevel=0.0, at=None):
    me = bpy.data.meshes.new("mesh")
    me.from_pydata([tuple(p) for p in points], [], faces)
    me.validate()
    me.update()
    me.materials.append(material)
    o = add("mesh", me, at)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = bevel, 2, "ANGLE", math.radians(12)
    return o


def loop(points: np.ndarray, ids, normal) -> list[int]:
    """The corners of a face, in order."""
    c = points[ids].mean(0)
    u = unit(points[ids[0]] - c)
    v = np.cross(normal, u)
    return sorted(ids, key=lambda i: math.atan2((points[i] - c) @ v, (points[i] - c) @ u))


def hull(points):
    """The solid around those points, with its flat faces whole."""
    p = np.array(points, float)
    found = ConvexHull(p)
    groups: list = []
    for corners, plane in zip(found.simplices, found.equations):
        for g in groups:
            if np.allclose(g[0], plane, atol=1e-3):
                g[1].update(corners)
                break
        else:
            groups.append([plane, set(corners)])
    return p, [loop(p, list(ids), plane[:3]) for plane, ids in groups]


def splinter(length: float, width: float, seed: int):
    """A crystal of quartz with a tip at each end: six sides, and six faces on each tip, three of them bigger, none quite alike."""
    r = random.Random(seed)
    s, c = math.sin(math.radians(51.8)), math.cos(math.radians(51.8))
    w = width / 2
    planes = []
    for k in range(6):
        x, y = math.cos(math.pi * k / 3), math.sin(math.pi * k / 3)
        planes.append(((x, y, 0), w * (1 + r.uniform(-0.1, 0.1))))
        big = -w * 0.16 if k % 2 else w * 0.1
        for end in (1, -1):
            planes.append(((x * s, y * s, end * c), length * c + (big + w * r.uniform(-0.1, 0.1) * 1.2) * s))
    normals, far = np.array([unit(n) for n, _ in planes]), np.array([d for _, d in planes])
    points: list = []
    for a in HalfspaceIntersection(np.c_[normals, -far], np.array([0, 0, length * 0.3])).intersections:
        if not any(np.linalg.norm(a - b) < 1e-5 for b in points):
            points.append(a)
    p = np.array(points)
    faces = []
    for n, d in zip(normals, far):
        ids = [i for i, a in enumerate(p) if abs(a @ n - d) < 1e-4]
        if len(ids) > 2:
            faces.append(loop(p, ids, n))
    return p, faces


def rings(*rows):
    """The points of something turned: (height, radius, sides, degrees it's turned)."""
    return [(r * math.cos(math.radians(a + 360 * k / n)), r * math.sin(math.radians(a + 360 * k / n)), z) for z, r, n, a in rows for k in range(n)]


def weight(z0: float, z1: float, flat=0.5):
    """One of its heads: a hexagon cut as a gem, with a smaller one on each side. `flat`: how big those are."""
    side = (z1 - z0) * 0.27
    return hull(rings((z0, RADIUS * flat, 6, 30), (z0 + side, RADIUS * 0.99, 6, 0), (z1 - side, RADIUS * 0.99, 6, 0), (z1, RADIUS * flat, 6, 30)))


ENDS = ((-GAP - HEAD, -GAP), (GAP, GAP + HEAD))


def tube(radius: float, half: float, sides=6):
    return hull(rings((-half, radius, sides, 0), (half, radius, sides, 0)))


def dumbbell(material, by=None) -> list:
    out = [mesh(*weight(*z), material, 0.006, TILT) for z in ENDS] + [mesh(*tube(BAR, GAP + 0.02), material, 0.005, TILT)]
    for o in out:
        o.parent = by
    return out


# --- the stone ----------------------------------------------------------------------------------------------------------


def baked(o):
    """The mesh it is with its modifiers on."""
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    return me


def rough(seed=4, amount=0.05):
    """The dumbbell as somebody would hack it out of a rock, in one piece: a bit bigger than the gem, pushed in and out, and then
    chipped into flat faces."""
    points, faces = [], []
    parts = [tube(0.25, GAP + 0.1, 8)]
    for z0, z1 in reversed(ENDS):
        p, f = weight(z0, z1, 0.62)
        middle = np.array([0, 0, (z0 + z1) / 2])
        parts.insert(0, ((p - middle) * 1.1 + middle, f))
    for p, f in parts:
        faces += [[i + len(points) for i in q] for q in f]
        points += [tuple(a) for a in p]
    me = bpy.data.meshes.new("stone")
    me.from_pydata(points, [], faces)
    o = add("stone", me)
    whole = o.modifiers.new("whole", "REMESH")
    whole.mode, whole.voxel_size = "VOXEL", 0.032
    me = baked(o)
    off = Vector((seed * 7.3, seed * 3.1, seed * 1.7))
    b = bmesh.new()
    b.from_mesh(me)
    b.normal_update()
    for v in b.verts:
        k = noise.fractal(v.co * 2.1 + off, 1.0, 2.0, 4) * amount + noise.noise(v.co * 5.5 + off) * amount * 0.55
        v.co = v.co + v.normal * (k + 0.012)
    b.to_mesh(me)
    b.free()
    o = add("stone", me)
    o.modifiers.new("chips", "DECIMATE").ratio = 0.09
    me = baked(o)
    return np.array([tuple(p.co) for p in me.vertices]), [list(p.vertices) for p in me.polygons]


def shared(points, faces, n: int, seed=3):
    """Its faces shared out among `n` places far from each other: the pieces it breaks into."""
    rng = np.random.default_rng(seed)
    c = np.array([points[f].mean(0) for f in faces])
    places = [int(rng.integers(len(c)))]
    far = np.linalg.norm(c - c[places[0]], axis=1)
    while len(places) < n:
        places.append(int(np.argmax(far * rng.uniform(0.75, 1, len(far)))))
        far = np.minimum(far, np.linalg.norm(c - c[places[-1]], axis=1))
    jagged = np.array([[noise.noise(Vector(p * 4) + Vector((9 * k, 3, 1))) * 0.09 for k in range(n)] for p in c])
    own = np.argmin(np.linalg.norm(c[:, None] - c[places][None], axis=2) + jagged, axis=1)
    return [[faces[i] for i in np.where(own == k)[0]] for k in range(n)]


def pieces(apart=0.0) -> list:
    """The stone, in its pieces: (object, the way it goes, where it is). Each is a slab, grey outside, white where it broke and
    violet inside. `apart`: how far they've come out."""
    points, faces = rough()
    materials = [rock(), solid("#efe7ff", 0.35, bump=0.05, grain=30), solid("#5a1fc8", 0.35, glow=0.35)]
    out = []
    for own in shared(points, faces, 26):
        ids = sorted({i for f in own for i in f})
        p = points[ids]
        middle = p.mean(0)
        way = unit(middle - np.array([0, 0, np.clip(middle[2], -0.52, 0.52)]))
        me = bpy.data.meshes.new("piece")
        me.from_pydata([tuple(a + way * apart) for a in p], [], [[ids.index(i) for i in f] for f in own])
        me.update()
        for m in materials:
            me.materials.append(m)
        o = add("piece", me, TILT)
        s = o.modifiers.new("slab", "SOLIDIFY")
        s.thickness, s.offset, s.use_even_offset, s.material_offset, s.material_offset_rim = 0.075, -1, False, 2, 1
        out.append((o, turned(way), turned(middle)))
    return out


# --- what moves ---------------------------------------------------------------------------------------------------------


def move(o, frames: int, where: Callable[[float], Matrix]) -> None:
    """Where it is at each moment (s). Four times in each picture with straight lines in between, so that it blurs as in a film."""
    r = bpy.context.scene.render
    r.use_motion_blur, r.motion_blur_shutter = True, 0.5
    o.rotation_mode = "QUATERNION"
    last = None
    for k in range(-4, 4 * frames + 12):
        at, turn, size = where(k / 4 / FPS).decompose()
        if last and turn.dot(last) < 0:
            turn.negate()
        last = turn.copy()
        o.location, o.rotation_quaternion, o.scale = at, turn, size
        for path in ("location", "rotation_quaternion", "scale"):
            o.keyframe_insert(path, frame=k / 4)
    for layer in o.animation_data.action.layers:
        for bag in (b for strip in layer.strips for b in strip.channelbags):
            for key in (p for curve in bag.fcurves for p in curve.keyframe_points):
                key.interpolation = "LINEAR"


def turning(t: float) -> Matrix:
    """The gem: once around, slower and slower, in 1.2 seconds."""
    angle = -360 * (1 - max(0, 1 - t / 1.2) ** 2.3)
    return Matrix.Rotation(math.radians(angle), 4, Vector((0.12, 1, 0.1)).normalized())


def fly(o, frames: int, start: Vector, speed: Vector, axis: Vector, spin: float, drag: float, fall: float, size, base=None) -> None:
    """Thrown from there: the air stops it, it falls, and it has shrunk to nothing before it's over."""

    def where(t: float) -> Matrix:
        t = max(0, t)
        go = (1 - math.exp(-drag * t)) / drag
        at = start + speed * go + Vector((0, -fall * t * t, 0))
        left = 1 - min(1, max(0, (t - 0.38) / 0.22)) ** 1.6
        m = Matrix.Translation(at) @ Matrix.Rotation(spin * go, 4, axis) @ Matrix.Scale(max(1e-3, left * size(t, at)), 4)
        return m @ base if base else m

    move(o, frames, where)


def some(r: random.Random) -> Vector:
    return Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1)))


# --- what there is to draw ----------------------------------------------------------------------------------------------


class Pictures:
    """Draws, and keeps what it drew. `draft`: small and rough."""

    def __init__(self, folder: Path, draft: bool):
        self.folder, self.draft = folder, draft

    def studio(self, pixels: int, samples: int, **k) -> None:
        studio(*((pixels // 4, 12) if self.draft else (pixels, samples)), **k)

    def path(self, name: str) -> Path:
        return (self.folder / name).with_suffix(".png")

    def missing(self, name: str) -> bool:
        return not self.path(name).exists()

    def draw(self, name: str, frame=0) -> None:
        s = bpy.context.scene
        s.frame_set(frame)
        s.render.filepath = str(self.path(name))
        bpy.ops.render.render(write_still=True)
        print(name, flush=True)


def draw_logo(to: Pictures) -> None:
    if to.missing("logo"):
        to.studio(2048, 128)
        c = bpy.context.scene.cycles
        c.adaptive_threshold, c.adaptive_min_samples = 0.006, 48
        dumbbell(gem())
        to.draw("logo")


def draw_stills(to: Pictures) -> None:
    # how far apart its pieces are, how much light there is inside, and in the studio
    for name, apart, inside, light in (("stone", 0, 0, 1.4), ("crack1", 0.016, 5, 1.4), ("crack2", 0.05, 16, 1.2), ("crack3", 0.1, 26, 1.1)):
        if to.missing(name):
            to.studio(1024, 48, light=light)
            pieces(apart)
            if inside:
                dumbbell(solid("#a566ff", 0.5, glow=inside))
                lamp((0, 0, 0.1), 0.5, 14 * inside**0.5, "#c89bff")
            to.draw(name)
    # the light that goes from the left to the right: other faces shine
    for name, light, at, color in (
        ("lit1", (-0.85, 0.1, 0.5), (-4.5, 0.4, 3.4), "#ffffff"),
        ("lit2", (0.2, 0.75, 0.62), (0.8, 4.6, 3.6), "#fff4ff"),
        ("lit3", (0.85, 0.05, 0.5), (4.6, 0.3, 3.2), "#ffe6fb"),
    ):
        if to.missing(name):
            to.studio(1024, 48, light=0.55, sky=2.2)
            lamp(at, 1.2, 700, color)
            dumbbell(gem(0.5, light, 1.3))
            to.draw(name)


SPIN, BITS = range(37), range(1, 20)


def draw_spin(to: Pictures) -> None:
    left = [i for i in SPIN if to.missing(f"spin/{i:03d}")]
    if left:
        to.studio(512, 32)
        by = add("turn", None)
        dumbbell(gem(), by)
        move(by, len(SPIN), turning)
        for i in left:
            to.draw(f"spin/{i:03d}", i)


def draw_bits(to: Pictures) -> None:
    left = [i for i in BITS if to.missing(f"bits/{i:03d}")]
    if not left:
        return
    to.studio(436, 32, wide=3.4, high=7, light=1.5)
    n = len(BITS) + 2
    lamp((0, 0, 0.1), 0.5, 60, "#c89bff")  # what comes out of it when it breaks
    r = random.Random(7)
    for o, way, at in pieces():
        speed = way * r.uniform(4.94, 7.98) + Vector((at.x, at.y, at.z * 0.8)).normalized() * r.uniform(3.04, 5.7)
        speed.z *= 0.8
        axis = some(r).normalized()
        # what comes closer gets bigger: this camera doesn't do it
        fly(o, n, at, speed, axis, r.uniform(5.25, 13.5), 1.5, 3.2, lambda t, at: 1 / max(0.35, 1 - at.z / 7), Matrix.Translation(-at) @ TILT)
    # chips of the rock, and splinters of the gem
    r = random.Random(21)
    materials = [gem(0.6), rock()]
    for i in range(46):
        z = r.choice((-1, 1)) * r.uniform(0.2, 0.75)
        th = r.uniform(0, 2 * math.pi)
        at, k = turned((math.cos(th) * 0.5, math.sin(th) * 0.5, z)), r.uniform(0.02, 0.055)
        shape = hull([np.array(some(r)) * (1, 1, 1.6) * k * 0.7 for _ in range(7)]) if i % 2 else splinter(k * 2.2, k * 1.5, i)
        speed = at.normalized() * r.uniform(6.75, 13.5) + (some(r) + Vector((0, 1, 0))) * 1.65
        axis = some(r).normalized()
        fly(mesh(*shape, materials[i % 2]), n, at, speed, axis, r.uniform(8, 20), 2.2, 4.5, lambda t, at: min(1, 0.2 + t * 20))
    # the gem isn't in these pictures, but it hides what's behind it
    hole = bpy.data.materials.new("hole")
    hole.use_nodes = True
    q = Nodes(hole.node_tree)
    q.new("OutputMaterial", _0=q.new("Holdout").outputs[0])
    by = add("turn", None)
    for o in dumbbell(hole, by):
        o.visible_diffuse = o.visible_shadow = o.visible_glossy = o.visible_transmission = False
    move(by, n, turning)
    for i in left:
        to.draw(f"bits/{i:03d}", i)


# --- from those pictures to the app's files -----------------------------------------------------------------------------

GAMMA = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 0) ** (1 / 2.4) - 0.055)
LMS = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]])
OKLAB = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]])


def layers(im: Image.Image) -> np.ndarray:
    """With each colour as strong as it's there, so that the edges don't take the colour of nothing."""
    q = np.array(im.convert("RGBA")).astype(np.float32) / 255
    q[..., :3] *= q[..., 3:]
    return q


def graded(q: np.ndarray) -> np.ndarray:
    """A little more colour in the violets, and more distance between light and dark."""
    a = np.maximum(q[..., 3:], 1e-4)
    c = np.clip(q[..., :3] / a, 0, 1)
    lab = np.cbrt(np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4) @ LMS.T) @ OKLAB.T
    light, x, y = lab[..., 0], lab[..., 1], lab[..., 2]
    violet = np.clip(1 - np.abs((np.arctan2(y, x) + 1.05 + np.pi) % (2 * np.pi) - np.pi), 0, 1) * np.clip(np.hypot(x, y) / 0.05, 0, 1)
    k = 1 + 0.2 * violet * np.clip((0.985 - light) / 0.15, 0, 1)
    light = light - 0.07 * np.sin(2 * np.pi * np.clip(light, 0, 1)) * 0.5
    lab = np.stack([np.clip(light, 0, 1), x * k, y * k], -1)
    out = np.clip(GAMMA(np.clip((lab @ np.linalg.inv(OKLAB).T) ** 3 @ np.linalg.inv(LMS).T, 0, 1)), 0, 1)
    return np.concatenate([out * a, q[..., 3:]], -1)


def picture(q: np.ndarray) -> Image.Image:
    out = q.copy()
    out[..., :3] = np.clip(out[..., :3] / np.maximum(out[..., 3:], 1e-4), 0, 1)
    return Image.fromarray((np.clip(out, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def violet(n: int) -> np.ndarray:
    """The ground of the icon, the amethyst of the app: lit from above, with a glint of red and another of blue."""
    y, x = np.mgrid[0:n, 0:n] / (n - 1)
    t = y * 2
    i = np.minimum(t.astype(int), 1)
    f = (t - i)[..., None]
    stops = np.array([linear(h) for h in ("#6a2ee0", "#4316b0", "#1c0656")])
    c = stops[i] * (1 - f) + stops[i + 1] * f
    for h, cx, cy, rx, ry, k in (("#a95cff", 0.84, 1.06, 0.95, 0.85, 0.5), ("#ff3a70", 1.04, 0.62, 0.5, 0.7, 0.1), ("#3a50ff", 0.6, -0.1, 0.62, 0.5, 0.18), ("#8f3dff", 0.5, 0.54, 0.62, 0.62, 0.55)):
        c = c + (linear(h) - c) * (np.clip(1 - np.hypot((x - cx) / rx, (1 - y - cy) / ry), 0, 1) ** 1.6 * k)[..., None]
    return c


def centred(q: np.ndarray, size: int, share: float) -> np.ndarray:
    """What's drawn, in the middle of a square: `share` of its side."""
    ys, xs = np.where(q[..., 3] > 0.096)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    half = max(x1 - x0, y1 - y0) / share / 2
    h, w = q.shape[:2]
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    air = int(max(0, half - cx, half - cy, cx + half - w, cy + half - h)) + 2
    big = np.pad(q, ((air, air), (air, air), (0, 0)))
    box = (cx - half + air, cy - half + air, cx + half + air, cy + half + air)
    return np.clip(np.dstack([np.array(Image.fromarray(big[..., i]).resize((size, size), Image.LANCZOS, box)) for i in range(4)]), 0, 1)


def icon(logo: np.ndarray, n: int, share=0.8) -> Image.Image:
    size = n * 4 if n < 256 else n * 2
    q = graded(centred(logo, size, share))
    c = GAMMA(violet(size)) * (1 - q[..., 3:]) + q[..., :3]
    c += np.random.default_rng(1).uniform(-0.5, 0.5, (size, size, 1)) / 255  # so that the violet has no steps
    return Image.fromarray((np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((n, n), Image.LANCZOS)


def rounded(im: Image.Image) -> Image.Image:
    n = im.size[0]
    mask = Image.new("L", (n * 8, n * 8), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, n * 8 - 1, n * 8 - 1), n * 8 * 0.225, fill=255)
    im = im.convert("RGBA")
    im.putalpha(mask.resize((n, n), Image.LANCZOS))
    return im


def small(im: Image.Image) -> Image.Image:
    return im.convert("RGBA").resize((768, 768), Image.LANCZOS)


def put_logo(to: Pictures, icons: Path, opening: Path) -> None:
    im = Image.open(to.path("logo"))
    logo = layers(im)
    for n in (180, 192, 512):
        icon(logo, n).save(icons / f"logo-{n}.png", optimize=True)
    # whatever shape the phone cuts it to, all of it stays inside a circle of 80% of its width
    ys, xs = np.where(centred(logo, 1024, 0.8)[..., 3] > 0.1)
    far = np.hypot(xs - 511.5, ys - 511.5).max() / 1024
    icon(logo, 512, round(0.8 * 0.385 / far, 3)).save(icons / "logo-maskable-512.png", optimize=True)
    # the one with its own corners, for the browser and inside the app
    rounded(icon(logo, 192, 0.86)).save(icons / "logo-round-192.png", optimize=True)
    picture(graded(layers(small(im)))).save(opening / "logo.webp", quality=88)


def put_stills(to: Pictures, _icons: Path, opening: Path) -> None:
    for name in ("stone", "crack1", "crack2", "crack3", "lit1", "lit2", "lit3"):
        picture(graded(layers(small(Image.open(to.path(name)))))).save(opening / f"{name}.webp", quality=80, method=6, alpha_quality=92)


def put_reel(to: Pictures, opening: Path, name: str, frames: range, strip: int) -> None:
    """Its pictures side by side, a few in each file: a phone gets one ready faster than all of them."""
    for k in range(0, len(frames), strip):
        ims = [picture(graded(layers(Image.open(to.path(f"{name}/{i:03d}"))))) for i in frames[k : k + strip]]
        w, h = ims[0].size
        sheet = Image.new("RGBA", (w * len(ims), h))
        for i, im in enumerate(ims):
            sheet.paste(im, (i * w, 0))
        sheet.save(opening / f"{name}-{k // strip}.webp", quality=74, method=6, alpha_quality=90)


WHAT = {
    "logo": (draw_logo, put_logo),
    "stills": (draw_stills, put_stills),
    "spin": (draw_spin, lambda to, _icons, opening: put_reel(to, opening, "spin", SPIN, 7)),
    "bits": (draw_bits, lambda to, _icons, opening: put_reel(to, opening, "bits", BITS, 5)),
}


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("what", nargs="*", help=" ".join(WHAT))
    p.add_argument("--draft", type=Path, metavar="FOLDER")
    a = p.parse_args()
    if unknown := set(a.what) - set(WHAT):
        p.error(f"there's no {', '.join(unknown)}")
    pictures = Pictures((a.draft or ROOT / "tools/.cache/logo").resolve(), bool(a.draft))
    icons, opening = (a.draft, a.draft) if a.draft else (ROOT / "public/icons", ROOT / "public/img/opening")
    pictures.folder.mkdir(parents=True, exist_ok=True)
    opening.mkdir(parents=True, exist_ok=True)
    for name in a.what or WHAT:
        draw, put = WHAT[name]
        draw(pictures)
        put(pictures, icons, opening)


if __name__ == "__main__":
    main()
