"""Studio renders for the public site. Each job uses an orthographic camera."""

import os
from math import cos, pi, radians, sin
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

root = Path(os.getenv("ART_OUT", ".")).resolve()
bpy.ops.wm.read_factory_settings(use_empty=True)
world = bpy.data.worlds.new("studio")
world.use_nodes = True


def color(hexcode):
    return tuple((int(hexcode[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)) + (1,)


bg = world.node_tree.nodes.get("Background")
bg.inputs[0].default_value = color("fffbf5")
bg.inputs[1].default_value = 0.19
job = os.environ["JOB"]
samples, scale = {
    "torque": (98, 1.57),
    "area512": (136, 1.18),
    "area437": (136, 1.18),
    "drape": (82, 1.55),
    "lou-graphite": (165, 1.32),
    "reverb": (98, 1.57),
    "rings": (180, 1.45),
    "sling": (95, 1.65),
    "star-milk": (256, 1.48),
    "hash-lime": (256, 1.48),
}[job]
if os.getenv("PROOF") == "1":
    samples, scale = 2, 0.35
s = bpy.context.scene
s.world = world
s.render.engine = "CYCLES"
s.cycles.device = "CPU"
s.cycles.samples = samples
s.cycles.use_denoising = False
s.cycles.max_bounces = 4
s.cycles.diffuse_bounces = 2
s.cycles.glossy_bounces = 2
s.render.threads_mode = "FIXED"
s.render.threads = int(os.getenv("THREADS", "3"))
s.render.film_transparent = True
s.render.image_settings.file_format = "PNG"
s.render.image_settings.color_mode = "RGBA"
s.view_settings.view_transform = "Standard"
s.view_settings.look = "None"
s.view_settings.exposure = -0.29
s.render.resolution_percentage = 100


def setup(name, w, h):
    s.render.resolution_x = int(w * scale)
    s.render.resolution_y = int(h * scale)
    root.mkdir(parents=True, exist_ok=True)
    s.render.filepath = str(root / (name + ".png"))


def camera(width, location=(0, 0, 350)):
    data = bpy.data.cameras.new("Ortho")
    data.type = "ORTHO"
    data.ortho_scale = width
    cam = bpy.data.objects.new("Table", data)
    bpy.context.collection.objects.link(cam)
    s.camera = cam
    cam.location = Vector(location)
    cam.rotation_euler = (
        (-cam.location).to_track_quat("-Z", "Y").to_euler() if location != (0, 0, 350) else (0, 0, 0)
    )
    return cam


def lamp(name, pos, width, height, power, tint="fffdf8"):
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE"
    data.size = width
    data.size_y = height
    data.energy = power * 0.082
    data.color = color(tint)[:3]
    area = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(area)
    area.location = Vector(pos)
    area.rotation_euler = (-area.location).to_track_quat("-Z", "Y").to_euler()
    return area


def surface(name, paint="c3ff25", rough=0.28, spec=0.44, grain=0, coat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bs = nt.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = color(paint)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Specular IOR Level"].default_value = spec
    bs.inputs["Coat Weight"].default_value = coat
    bs.inputs["Coat Roughness"].default_value = 0.155
    if grain > 0:
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 24
        noise.inputs["Detail"].default_value = 2
        tex = nt.nodes.new("ShaderNodeTexCoord")
        nt.links.new(tex.outputs["Object"], noise.inputs["Vector"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = grain
        bump.inputs["Distance"].default_value = 0.017
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bs.inputs["Normal"])
    return mat


def add(points, faces, material, label):
    mesh = bpy.data.meshes.new(label)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    part = bpy.data.objects.new(label, mesh)
    bpy.context.collection.objects.link(part)
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.materials.append(material)
    return part


def curve(points, mat, radius=0.39, label="vinyl", loop=False):
    line = bpy.data.curves.new(label, "CURVE")
    line.dimensions = "3D"
    line.resolution_u = 1
    line.bevel_depth = radius
    line.bevel_resolution = 4
    path = line.splines.new("POLY")
    path.points.add(len(points) - 1)
    for p, q in zip(path.points, points):
        p.co = (*q, 1)
    path.use_cyclic_u = loop
    line.materials.append(mat)
    inst = bpy.data.objects.new(label, line)
    bpy.context.collection.objects.link(inst)
    return inst


def tubing(points, n, ampl, tube, mat, phase=0.53, loop=False):
    pts = list(map(Vector, points))
    aim = Vector((0, 0, 1))
    lengths = [0]
    for i, b in enumerate(pts[1:]):
        lengths.append(lengths[-1] + (b - pts[i]).length)
    co = []
    for i, pt in enumerate(pts):
        u = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        b = u.cross(aim).normalized()
        t = b.cross(u).normalized()
        a = n * 2 * pi * lengths[i] / lengths[-1] + phase
        co.append(pt + ampl * (b * cos(a) + t * sin(a)))
    print("length", round(lengths[-1], 2), "pitch", lengths[-1] / n)
    return curve(co, mat, tube, loop=loop)


def spline(cubics, num):
    out = []
    p0 = Vector(cubics[0])
    for start in range(1, len(cubics), 3):
        b, c, d = list(map(Vector, cubics[start : start + 3]))
        for i in range(num):
            t = i / num
            u = 1 - t
            out.append(p0 * u**3 + 3 * t * u * u * b + 3 * t * t * u * c + t**3 * d)
        p0 = d
    out.append(d)
    return out


def studio():
    lamp("softbox", (-64, 110, 104), 103, 45, 2060000)
    lamp("right", (87, 23, 55), 31, 117, 560000, "f5f6ff")
    lamp("edge", (-92, -50, 0), 110, 23, 380000)
    lamp("stripe", (34, 99, -70), 39, 121, 959000)


def expose():
    bpy.ops.render.render(write_still=True)


def level(x, y, dip=0.74):
    return 3.75 + dip * ((x * x + y * y) / (12.5**2) - 0.65)


def body(mat, dip=0.74):
    # A tapered keycap with radiused corners, dished top, and eased lower edge
    n = 56
    rings = [
        (11.63, 3.1, -4.75),
        (12.1, 3.57, -4.68),
        (12.46, 3.93, -4.39),
        (12.56, 4.03, -4.01),
        (12.57, 4.04, -3.57),
        (12.14, 4.14, 0.21),
        (11.82, 4.14, 2.32),
        (11.72, 4.14, 2.87),
    ]
    for j in range(1, 10):
        a = j * pi / 18
        r = 10.09 + 1.66 * cos(a)
        rings.append((r, 4.14 - (11.75 - r), 2.71 + 1.04 * sin(a)))
    for i in range(1, 29):
        f = 1 - i / 29
        r = f * 10.09
        rings.append((r, r * 0.253, 3.75))
    p = []
    faces = []
    for i, (width, r, z) in enumerate(rings):
        for k, (x0, y0) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
            for m in range(n):
                a = (k + min(1, m / 22)) * pi / 2
                side = max(0, (m - 22) / (n - 22))
                x = x0 * (width - r) + cos(a) * r - sin(a) * 2 * (width - r) * side
                y = y0 * (width - r) + sin(a) * r + cos(a) * 2 * (width - r) * side
                j = len(p)
                p.append((x, y, z + max(0, min(1, z / 2.7)) * (level(x, y, dip) - 3.75)))
                if i:
                    d = 4 * n
                    b = j + 1 if (j + 1) % d else j + 1 - d
                    faces.append((j - d, b - d, b, j))
    faces.extend((tuple(reversed(range(n * 4))), tuple(range(len(p) - n * 4, len(p)))))
    return add(p, faces, mat, "shaped face")


def imprint(mat, name, dip=0.74):
    # Screen printed artwork
    pts = []
    fs = []

    def bar(b, length, shift, ang, skew=0):
        base = len(pts)
        n = 48
        for i in range(n + 1):
            t = length * (i / n - 0.5)
            u = shift + skew * t
            for v in [u - b / 2, u + b / 2]:
                x = cos(ang) * v - sin(ang) * t
                y = sin(ang) * v + cos(ang) * t
                pts.append((x, y, level(x, y, dip) + 0.011))
            if i:
                j = i * 2 + base
                fs.append((j - 2, j - 1, j + 1, j))

    if name == "star":
        for a in range(3):
            bar(2.45, 14.8, 0, a * pi / 3)
    if name == "hash":
        for d in [-1, 1]:
            bar(1.92, 14.5, d * 2.81, 0, 0.185)
            bar(1.9, 14.5, d * 2.84, pi / 2)
    return add(pts, fs, mat, name)


def glyph(t, ink, dip):
    # Conform the outline of each digit to the dished top of the key.
    data = bpy.data.curves.new("lab", "FONT")
    face = bpy.data.objects.new(t, data)
    bpy.context.collection.objects.link(face)
    data.body = t
    data.font = bpy.data.fonts.load(str(root / "digit.ttf"))
    data.align_x = "CENTER"
    data.align_y = "CENTER"
    data.size = 19.85
    data.fill_mode = "BOTH"
    data.resolution_u = 10
    m = bpy.data.meshes.new_from_object(face.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(face, do_unlink=True)
    bm = bmesh.new()
    bm.from_mesh(m)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=7, use_grid_fill=True)
    ys = [v.co.y for v in bm.verts]
    mid = (max(ys) + min(ys)) / 2
    for v in bm.verts:
        v.co.y -= mid
        v.co.z = level(v.co.x, v.co.y, dip) + 0.028
    bm.to_mesh(m)
    bm.free()
    m.update()
    obj = bpy.data.objects.new(t, m)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(ink)
    return obj


def badge(mat, dip):
    # The eight dots in the Lou mark. See components/ui/lou-icon.ts.
    pts = []
    faces = []
    for index in range(8):
        theta = index * pi / 4
        size = 8.02
        xc = size * cos(theta)
        yc = size * sin(theta)
        j = len(pts)
        pts.append((xc, yc, level(xc, yc, dip) + 0.014))
        for i in range(72):
            a = i * pi / 36
            x = xc + 1.54 * cos(a)
            y = yc + 1.54 * sin(a)
            pts.append((x, y, level(x, y, dip) + 0.027))
            faces.append((j, j + 1 + i, j + 1 + (i + 1) % 72))
    return add(pts, faces, mat, "Lou")


def tilt(obj, angle):
    obj.rotation_euler = Euler(tuple(map(radians, angle)), "XYZ")


studio()
if job in ("hash-lime", "star-milk"):
    ink = surface("Citrus Ink", "11120b", 0.27, 0.28, 0.05, 0.055)
    ivory = surface("Pearl key", "fffef1", 0.33, 0.42, 0.095, 0.1)
    lime = surface("Nectar", "bbff00", 0.29, 0.42, 0.109, 0.22)
    name = job.split("-")[0]
    cap, angle = (ivory, (27, 18, 14)) if name == "star" else (lime, (17, -16, -15))
    setup(job, 620, 620)
    camera(34.4)
    for item in [body(cap, 0.57), imprint(ink, name, 0.57)]:
        tilt(item, angle)
elif job in ("reverb", "torque"):
    setup(job, 1050, 1050)
    camera(148)
    coil = surface("Citrus", "b9fa06", 0.255, 0.465, 0.071, 0.3)
    if job == "reverb":
        path = spline(
            [
                (85, 54, 0),
                (28, 43, 2),
                (-59, 67, -8),
                (-55, 5, -12),
                (-52, -37, -21),
                (-5, -60, -19),
                (29, -47, 1),
                (83, -24, 15),
                (44, 61, 25),
                (4, 26, 17),
                (-36, -9, 4),
                (12, -61, -4),
                (84, -64, 2),
            ],
            2160,
        )
        tubing(path, 138, 5.67, 1.20, coil)
    elif job == "torque":
        path = spline(
            [
                (86, 59, 0),
                (13, 11, 0),
                (6, -64, 13),
                (-36, -45, 12),
                (-71, -25, 4),
                (-48, 70, -5),
                (4, 47, -15),
                (32, 36, -11),
                (25, -41, -5),
                (84, -52, 3),
            ],
            3300,
        )
        tubing(path, 109, 6.43, 1.49, coil)
elif job in ("area512", "area437", "drape", "lou-graphite"):
    black = surface("Carbon", "181914", 0.31, 0.44, 0.085, 0.15)
    ivory = surface("Porcelain", "fcfbed", 0.32, 0.38, 0.09, 0.08)
    lime = surface("Acid", "c2fc09", 0.245, 0.45, 0.106, 0.17)
    if job in ("area512", "area437"):
        setup(job, 1460, 820)
        camera(106)
        for j, digit in enumerate(job[-3:]):
            pos, rot = [
                ((-30, 3, 0), (21, 20, 14)),
                ((1, -8, 6), (20, 6, -11)),
                ((31, 6, 1), (13, -18, -13)),
            ][j]
            for obj in (body([ivory, lime, ivory][j], 0.57), glyph(digit, black, 0.57)):
                obj.location = Vector(pos)
                tilt(obj, rot)
    elif job == "drape":
        setup(job, 1120, 1170)
        camera(150)
        path = spline(
            [
                (15, 101, 5),
                (32, 60, 7),
                (71, 29, 3),
                (11, 19, 5),
                (-50, 9, 7),
                (-89, -4, 2),
                (-13, -26, 0),
                (51, -43, 0),
                (45, -75, 7),
                (1, -94, 7),
            ],
            2250,
        )
        tubing(path, 102, 6.8, 1.5, lime)
    else:
        setup(job, 720, 720)
        camera(35.7)
        for obj in [body(black, 0.57), badge(lime, 0.57)]:
            tilt(obj, (21, -21, -12))
else:
    green = surface("Citrus", "b9fa06", 0.27, 0.4, 0.1, 0.16)
    bone = surface("Milk", "e8e6dd", 0.29, 0.45, 0.13, 0.135)
    if job == "rings":
        setup(job, 1100, 600)
        camera(122)
        for j, (x, material) in enumerate([(-29, bone), (29, green)]):
            path = [
                (x + 22 * cos(i * 2 * pi / 2800), 22 * sin(i * 2 * pi / 2800), 0) for i in range(2801)
            ]
            tubing(path, 57, 4.69, 0.828, material, loop=True)
    elif job == "sling":
        setup(job, 1200, 680)
        camera(209)
        p = spline(
            [
                (-126, 5, 0),
                (-91, 8, 0),
                (-4, -77, 6),
                (19, -28, 0),
                (47, 30, 0),
                (-37, 65, 0),
                (-30, 10, -25),
                (-22, -43, -7),
                (88, -19, 4),
                (111, 42, 5),
            ],
            2400,
        )
        tubing(p, 119, 5.65, 1.25, green)
expose()
