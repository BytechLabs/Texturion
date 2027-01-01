"""Generate the packed shell for Loonext’s handset. Millimetres. X down the length of the grip."""

import os
import struct
import zlib
from math import cos, pi, sin
from pathlib import Path

import fast_simplification as fs
import numpy as np
from skimage.measure import marching_cubes
from trimesh import Trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector

root = Path(os.getenv("ART_OUT", ".")).resolve()
root.mkdir(parents=True, exist_ok=True)
a = 0.34
xc = 81.5
zc = 1


def norm(x):
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 0.000001)


def smooth_union(a, b, k):
    return np.minimum(a, b) - np.maximum(0, k - np.abs(a - b)) ** 2 / (4 * k)


def sq(a, b, r):
    a, b = a + r, b + r
    return np.minimum(0, np.maximum(a, b)) + np.hypot(np.maximum(0, a), np.maximum(0, b)) - r


def field(x, y, z):
    x = np.abs(x)
    h = (x / 84) ** 2
    # Gently swept crown and changing grip thickness
    grip = sq(np.abs(y) - 15.7 - 2.2 * h, np.abs(z + 25 - 5.3 * h) - 10.4 - 2.7 * h + y * y * 0.004, 7.8)
    grip = -smooth_union(-grip, 80 - x, 9.0)
    x0 = x - xc
    z0 = z - zc
    r = np.hypot(cos(a) * x0 + sin(a) * z0, y)
    w = cos(a) * z0 - sin(a) * x0
    shell = sq(r - (29.66 + w * 0.17 - 0.0009 * w * w), -32.0 - w, 10.3)
    shell = np.maximum(shell, w - 3.36)
    return smooth_union(shell, grip, 11.9)


def hull():
    step = 0.45
    x, y, z = [
        np.arange(start, end, step, dtype="f") for start, end in [(-121, 121), (-40, 40), (-46, 24)]
    ]
    f = field(x[:, None, None], y[None, :, None], z[None, None, :])
    v, t, _, _ = marching_cubes(f, 0, allow_degenerate=False, gradient_direction="ascent")
    v = v * step + [x.min(), y.min(), z.min()]
    v, t = fs.simplify(v, t, target_count=14600, agg=5)
    # Project simplified vertices back onto the true surface, use its gradient.
    for _ in range(2):
        n = norm(np.array([field(*(v + m).T) - field(*(v - m).T) for m in np.eye(3) * 0.11]).T)
        v -= field(*v.T)[:, None] * n
    return v, t, n


parts = []


def part(points, triangles, normals, material, base=1):
    v, t, n = np.array(points), np.array(triangles), np.array(normals)
    a, b, c = v[t].transpose(1, 0, 2)
    bad = np.einsum("ij,ij->i", np.cross(b - a, c - a), np.mean(n[t], axis=1)) < 0
    t[bad] = t[bad, ::-1]
    parts.append((v, t, n, np.ones(len(v)) * material, np.ones(len(v)) * base))


def lathe(profile, center, zdir, mat, seg=84, base=1):
    # Each profile goes from the back towards the face.
    u = norm(np.array(zdir))
    v = norm(np.cross([0, 1, 0], u))
    w = np.cross(u, v)
    ang = np.linspace(0, pi * 2, seg, endpoint=False)
    dial = np.cos(ang)[:, None] * v + np.sin(ang)[:, None] * w
    rings = []
    normals = []
    ids = []
    d = norm(np.diff(np.array(profile), axis=0))
    for j, (r, z) in enumerate(profile):
        rings.extend(center + max(0.005, r) * dial + z * u)
        dr, dz = norm(d[min(j, len(d) - 1)] + d[max(0, j - 1)])
        normals.extend(dz * dial - dr * u)
        if j:
            for i in range(seg):
                s = (j - 1) * seg + i
                b = (j - 1) * seg + (i + 1) % seg
                ids.extend([[s, b, b + seg], [s, b + seg, s + seg]])
    part(rings, ids, normals, mat, base)


def add_ear(k):
    origin = np.array([k * xc, 0, zc])
    direction = [-k * sin(a), 0, cos(a)]

    def lat(profile, mat=0, seg=84, base=1):
        lathe(profile, origin, direction, mat, seg, base)

    # housing, contact seam, rolled cap, edge of perforation field
    lat([(29.5, 2), (30.13, 2.8), (30.31, 3.35), (30.22, 3.68), (29.96, 3.9), (29.3, 4.02)], 0)
    lat([(29.25, 3.5), (29.75, 3.9), (29.93, 4.38), (30.18, 4.55), (30.4, 4.85)], 2, base=0.4)
    lat(
        [
            (29.8, 4.39),
            (30.26, 4.45),
            (30.6, 4.75),
            (30.73, 5.2),
            (30.83, 5.83),
            (31.1, 6.45),
            (31.53, 7.02),
            (31.78, 7.85),
            (31.82, 8.64),
            (31.5, 14.71),
            (31.17, 16.43),
            (30.61, 17.83),
            (29.95, 18.76),
            (29.05, 19.51),
            (27.75, 20.02),
            (26.5, 20.27),
            (24.5, 20.4),
            (22.9, 20.22),
            (21.56, 19.8),
            (20.55, 19.18),
            (19.84, 18.25),
            (19.37, 17.03),
            (19.25, 16.4),
            (19.23, 15.52),
        ],
        1,
    )
    lat([(19.25, 16.23), (19.05, 16.04), (18.66, 15.97), (18.34, 16.14), (18.19, 16.54)], 2, base=0.58)
    lat(
        [
            (18.49, 15.84),
            (18.39, 16.36),
            (18.26, 16.62),
            (17.77, 16.78),
            (17.13, 16.72),
            (14, 16.02),
            (10, 15.4),
            (6, 14.98),
            (1, 14.81),
            (0.005, 14.81),
        ],
        3,
    )
    # narrow band on the two caps
    lat([(31.44, 7.04), (31.71, 7.17), (31.81, 7.5), (31.73, 7.65)], 4)


def add_socket():
    origin = np.array([-110.5, 0, -6.8])
    direction = [-0.993, 0, -0.13]

    def lat(p, m=2):
        lathe(p, origin, direction, m, 32)

    lat([(8, -6), (8, -0.2), (7.84, 0.48), (7.4, 0.88), (6.72, 1.16), (5.22, 1.22)], 0)
    lat([(6, 0), (6, 1.3), (5.8, 1.74), (5.1, 1.84), (4.9, 1.92), (4.11, 1.92)], 2)
    lat([(5, 1.0), (5.06, 2.04), (5, 4.5), (4.8, 4.76), (4.1, 4.81)], 4)
    lat([(4.8, 4.5), (4.8, 5.37), (4.5, 5.69), (3.1, 21), (2.52, 21.2)], 5)
    for j in range(6):
        r = 4.86 - j * 0.269
        z = 5.5 + j * 2.36
        lat(
            [
                (r - 0.58, z - 0.28),
                (r - 0.03, z),
                (r, z + 0.17),
                (r - 0.08, z + 1.42),
                (r - 0.21, z + 1.5),
                (r - 0.55, z + 1.51),
            ],
            5,
        )
    lat([(3.25, 19.1), (3.43, 19.64), (3.32, 21.6), (2.98, 22.05), (2.37, 22.13), (2.29, 22.1)], 5)
    return origin + 22 * norm(np.array(direction))


def bake_ao(v, t, n, samples):
    if samples == 0:
        return np.ones(len(v))
    mesh = Trimesh(v, t, process=False)
    ray = RayMeshIntersector(mesh)
    ao = np.zeros(len(v))
    gen = np.random.default_rng(8)
    for j in range(samples):
        rays = norm(n + norm(gen.standard_normal(size=n.shape)))
        ao += ray.intersects_any(v + 0.055 * n, rays).astype(float)
    ao = ao / samples
    from scipy.sparse import coo_matrix

    edges = np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    W = coo_matrix((np.ones(len(edges)), edges.T), shape=(len(v), len(v))).tocsr()
    W = W + W.T
    W = W.multiply((1 / np.maximum(1, np.array(W.sum(axis=1)))).reshape(-1, 1)).tocsr()
    for k in range(6):
        ao = 0.33 * ao + 0.67 * W.dot(ao)
    return np.clip(1 - 0.98 * ao, 0.08, 1)


h = hull()
part(*h, 0)
for k in (-1, 1):
    add_ear(k)
plug = add_socket()
p, n, t, m, b = [], [], [], [], []
count = 0
for v, idx, normals, mat, base in parts:
    t.append(idx + count)
    count += len(v)
    p.append(v)
    n.append(normals)
    m.extend(mat)
    b.extend(base)
v = np.vstack(p)
t = np.vstack(t)
n = np.vstack(n)
assert count < 65536
ambient = bake_ao(v, t, n, int(os.environ.get("AO", "144"))) * b
p = np.round(v * 225).astype("<i2")
nn = np.round(n * 127).astype("i1")
data = np.zeros((count, 12), "u1")
data[:, 0:6] = p.view("u1")
data[:, 6:9] = nn.view("u1").reshape((-1, 3))
data[:, 9] = np.array(m, dtype="u1")
data[:, 10] = np.round(ambient * 255).astype("u1")


def columns(rows):
    # Deltas wrap at 256. Adjacent vertices have similar positions and
    # normals, so each byte column compresses well with plain DEFLATE.
    return np.diff(rows, axis=0, prepend=np.zeros_like(rows[:1])).T.tobytes()


indices = t.astype("<u2").reshape(-1, 1).view("u1")
body = struct.pack("<I", count) + columns(data) + columns(indices)
asset = zlib.compress(body, 9)
print(len(v), "vertices", len(t), "triangles, socket", plug)
print("bytes", len(body), len(asset))
(root / "site").mkdir(exist_ok=True)
(root / "site" / "receiver-2.bin").write_bytes(asset)
