"""Models the robot arm that prints the first sculpture, and writes it for the website.

    pip install bpy numpy
    python3 robot.py                 writes ../../src/assets/robot/robot.bin
    python3 robot.py --look out.png  renders a picture of it as well

x points to the front, y to the left, z up. Sizes are in metres and get scaled by SCALE at the end.
"""
import gzip
import json
import math
import struct
import sys
from pathlib import Path

import bpy  # first, because it brings the next two along
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

SCALE = 1.2
PAINT, EDGE, STEEL, RUBBER, LIGHT, CYAN, MAGENTA, YELLOW, COPPER, WHITE = range(10)
SHOULDER = (0.42, 1.38)  # x and z of the second joint
UPPER, OFFSET, FORE, TOOL = 2.35, 0.18, 2.25, 0.80  # lengths of the links
TURN = 0.55  # height of the first joint

parts = {}  # link name: list of objects
link = None


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    colours = [(.05, .056, .07), (.16, .18, .22), (.5, .5, .52), (.012, .012, .014), (.3, .6, 1), (0, .45, .8), (.8, .03, .25), (.95, .6, .02), (.75, .33, .14), (.8, .8, .8)]
    for i, c in enumerate(colours):
        m = bpy.data.materials.new(str(i))
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*c, 1)
        b.inputs["Metallic"].default_value = 1 if i in (STEEL, COPPER) else 0.0
        b.inputs["Roughness"].default_value = [.42, .3, .3, .7, .5, .15, .15, .15, .25, .5][i]
        if i in (PAINT, EDGE):
            b.inputs["Coat Weight"].default_value = 0.5
        if i == LIGHT:
            b.inputs["Emission Color"].default_value = (*c, 1)
            b.inputs["Emission Strength"].default_value = 6


def add(mesh, m=PAINT, bevel=0.0, at=(0, 0, 0), turn=None, segments=3, sharp=32):
    """Make an object of a mesh and give it rounded edges. The edges of painted parts are worn a little brighter."""
    ob = bpy.data.objects.new(f"{link}-{len(parts[link])}", mesh)
    bpy.context.collection.objects.link(ob)
    for mat in bpy.data.materials:
        mesh.materials.append(mat)
    for poly in mesh.polygons:
        poly.material_index = m if poly.material_index == 0 else poly.material_index % 100
        poly.use_smooth = True
    ob.matrix_world = Matrix.Translation(at) @ (turn or Matrix())
    if bevel:
        b = ob.modifiers.new("bevel", "BEVEL")
        b.width, b.segments, b.limit_method, b.angle_limit = bevel, segments, "ANGLE", math.radians(sharp)
        b.harden_normals = True
        b.miter_outer = "MITER_ARC"
        if m == PAINT:
            b.material = EDGE
    else:
        mesh.set_sharp_from_angle(angle=math.radians(sharp))
    parts[link].append(ob)
    return ob


def from_bmesh(bm):
    mesh = bpy.data.meshes.new("part")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return mesh


AXIS = {"z": Matrix(), "x": Matrix.Rotation(math.pi / 2, 4, "Y"), "y": Matrix.Rotation(-math.pi / 2, 4, "X"), "-x": Matrix.Rotation(-math.pi / 2, 4, "Y"), "-y": Matrix.Rotation(math.pi / 2, 4, "X"), "-z": Matrix.Rotation(math.pi, 4, "X")}


def lathe(profile, axis="z", at=(0, 0, 0), m=PAINT, bevel=0.006, seg=48, segments=2):
    """Turn a profile of (radius, height) around an axis. A third number in a point sets the material from there on."""
    bm = bmesh.new()
    rings, mats = [], []
    now = 0
    for point in profile:
        r, z = point[:2]
        if len(point) > 2:
            now = point[2]
        mats.append(now)
        if r < 1e-5:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for k in range(seg):
            n = (k + 1) % seg
            quad = [a[k % len(a)], a[n % len(a)], b[n % len(b)], b[k % len(b)]]
            quad = [v for j, v in enumerate(quad) if v not in quad[:j]]
            if len(quad) > 2:
                bm.faces.new(quad).material_index = mats[i]
    for ring, flip in ((rings[0], True), (rings[-1], False)):
        if len(ring) > 1:
            bm.faces.new(ring if not flip else ring[::-1])
    return add(from_bmesh(bm), m, bevel, at, AXIS[axis], segments)


def hull(circles, y0, y1, seg=20):
    """The outline around circles (x, z, r), as a plate from y0 to y1."""
    pts = [(x + r * math.cos(t), z + r * math.sin(t)) for x, z, r in circles for t in np.linspace(0, 2 * math.pi, seg * 2, endpoint=False)]
    pts = sorted(set((round(a, 5), round(b, 5)) for a, b in pts))
    half = lambda P: [p for p in _chain(P)]
    outline = half(pts)[:-1] + half(pts[::-1])[:-1]
    bm = bmesh.new()
    lo = [bm.verts.new((x, y0, z)) for x, z in outline]
    hi = [bm.verts.new((x, y1, z)) for x, z in outline]
    bm.faces.new(lo)
    bm.faces.new(hi[::-1])
    for i in range(len(outline)):
        j = (i + 1) % len(outline)
        bm.faces.new((lo[i], hi[i], hi[j], lo[j]))
    return from_bmesh(bm)


def _chain(points):
    out = []
    for p in points:
        while len(out) > 1 and (out[-1][0] - out[-2][0]) * (p[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0]) <= 1e-9:
            out.pop()
        out.append(p)
    return out


def box_mesh(sx, sy, sz):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    return from_bmesh(bm)


def rbox(size, at, m=PAINT, bevel=0.02, turn=None):
    return add(box_mesh(*size), m, bevel, at, turn)


def cut(ob, *tools):
    """Take the shape of the tools out of an object. This happens before its edges are rounded."""
    for mesh, at in tools:
        t = bpy.data.objects.new("tool", mesh)
        bpy.context.collection.objects.link(t)
        t.location = at
        t.hide_render = True
        t["tool"] = True
        c = ob.modifiers.new("cut", "BOOLEAN")
        c.operation, c.object, c.solver = "DIFFERENCE", t, "EXACT"
        ob.modifiers.move(len(ob.modifiers) - 1, 0)
    return ob


def bolts(n, ring, r, axis, at, h=0.014, start=0.0, m=STEEL):
    """A circle of socket head bolts."""
    for k in range(n):
        a = start + 2 * math.pi * k / n
        p = AXIS[axis].to_3x3() @ Vector((ring * math.cos(a), ring * math.sin(a), 0))
        lathe([(r, -0.002), (r, h), (r * 0.52, h + 0.0005, RUBBER), (0, h + 0.0005)], axis, Vector(at) + p, m, 0, 9)


def hose(points, r, m=RUBBER, seg=8, steps=6):
    """A bent tube through the points."""
    P = [Vector(p) for p in points]
    line = []
    for i in range(len(P) - 1):
        a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        for k in range(steps):
            t = k / steps
            line.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    line.append(P[-1])
    bm = bmesh.new()
    up = Vector((0.123, 0.34, 0.93)).normalized()
    rings = []
    for i, p in enumerate(line):
        t = (line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]).normalized()
        u = (up - t * up.dot(t)).normalized()
        up = u
        v = t.cross(u)
        rings.append([bm.verts.new(p + (u * math.cos(2 * math.pi * k / seg) + v * math.sin(2 * math.pi * k / seg)) * r) for k in range(seg)])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    return add(from_bmesh(bm), m, sharp=60)


def motor(r, length, axis, at, fins=9, m=PAINT):
    """A servo motor: flange, cooling fins, end cap with a plug on it."""
    p = [(r * 1.12, 0), (r * 1.12, 0.020), (r * 1.08, 0.026), (r * 0.96, 0.03)]
    step = (length - 0.11) / fins
    for k in range(fins):
        z = 0.035 + k * step
        p += [(r * 0.86, z), (r * 0.86, z + step * 0.45), (r, z + step * 0.45), (r, z + step)]
    p += [(r * 0.9, length - 0.07), (r * 0.94, length - 0.066), (r * 0.94, length - 0.014), (r * 0.91, length - 0.004), (r * 0.80, length), (0, length)]
    lathe(p, axis, at, m, 0, 30)
    d = AXIS[axis].to_3x3() @ Vector((0, 0, 1))
    plug = Vector(at) + d * (length - 0.045)
    side = Vector((0, 0, 1)) if abs(d.z) < 0.5 else Vector((-1, 0, 0))
    rbox((0.07, 0.07, 0.07), plug + side * (r * 0.95 + 0.012), RUBBER, 0.01)
    return plug + side * (r + 0.05)


def words(text, size, at, turn, m=WHITE, depth=0.0025):
    c = bpy.data.curves.new("text", "FONT")
    c.body, c.size, c.extrude, c.align_x, c.align_y = text, size, depth, "CENTER", "CENTER"
    c.resolution_u = 2
    c.space_character = 1.06
    t = bpy.data.objects.new("text", c)
    bpy.context.collection.objects.link(t)
    mesh = bpy.data.meshes.new_from_object(t.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mesh.materials.clear()
    bpy.data.objects.remove(t)
    return add(mesh, m, 0, at, turn)


def begin(name):
    global link
    link = name
    parts[name] = []


# ---------------------------------------------------------------- the robot

def build():
    x2, z2 = SHOULDER

    begin("base")
    lathe([(0.80, 0), (0.80, 0.055), (0.735, 0.075), (0.62, 0.095), (0.60, 0.13), (0.565, 0.30), (0.575, 0.385), (0.65, 0.40), (0.65, 0.475), (0.60, 0.485), (0.60, 0.49)], bevel=0.010, seg=64, segments=2)
    lathe([(0.586, 0.488), (0.586, 0.53), (0.5, 0.53)], m=LIGHT, bevel=0, seg=72)
    bolts(12, 0.735, 0.026, "z", (0, 0, 0.066), 0.03, math.pi / 12)
    bolts(24, 0.625, 0.012, "z", (0, 0, 0.475), 0.012)
    for k in range(8):  # ribs
        a = math.pi * 2 * (k + 0.5) / 8
        rib = hull([(0.55, 0.14, 0.02), (0.55, 0.36, 0.02), (0.68, 0.10, 0.02)], -0.022, 0.022, 6)
        add(rib, PAINT, 0.008, turn=Matrix.Rotation(a, 4, "Z"))
    rbox((0.24, 0.40, 0.24), (-0.66, 0, 0.235), bevel=0.025)
    lid = rbox((0.03, 0.34, 0.18), (-0.785, 0, 0.235), STEEL, 0.008)
    for y, m in ((-0.12, STEEL), (-0.04, STEEL), (0.05, STEEL), (0.125, STEEL)):
        lathe([(0.030, 0), (0.030, 0.03), (0.024, 0.034), (0.024, 0.07), (0.028, 0.072), (0.028, 0.095)], "-x", (-0.795, y, 0.25), m, 0.002, 20, 1)
        hose([(-0.87, y, 0.25), (-0.97, y, 0.245), (-1.03, y * 1.1, 0.17), (-1.05, y * 1.3, 0.05), (-1.16, y * 1.7, 0.02), (-1.5, y * 2.2, 0.02)], 0.020)

    begin("turn")  # everything that turns on the base, measured from the first joint
    lathe([(0.56, -0.01), (0.60, 0.005), (0.62, 0.02), (0.62, 0.10), (0.585, 0.125), (0.4, 0.125)], bevel=0.008, seg=64, segments=2)
    bolts(16, 0.60, 0.012, "z", (0, 0, 0.108), 0.012)
    body = add(hull([(-0.33, 0.17, 0.09), (0.42, 0.17, 0.09), (-0.30, 0.42, 0.10), (0.30, 0.46, 0.10)], -0.345, 0.345), PAINT, 0.045, segments=3)
    cut(body, (box_mesh(1.0, 0.44, 0.7), (0.52, 0, 0.62)), (box_mesh(0.5, 0.30, 0.36), (-0.42, 0, 0.52)))
    for s in (-1, 1):  # two cheeks that hold the shoulder
        y0, y1 = sorted((s * 0.235, s * 0.40))
        cheek = add(hull([(x2, z2 - TURN, 0.315), (-0.20, 0.24, 0.10), (0.46, 0.22, 0.10)], y0, y1), PAINT, 0.028, segments=3)
        o0, o1 = sorted((s * 0.365, s * 0.45))
        cut(cheek, (hull([(0.10, 0.43, 0.055), (0.0, 0.285, 0.04), (0.31, 0.285, 0.045), (0.20, 0.52, 0.03)], o0, o1, 12), (0, 0, 0)))
        lathe([(0.265, 0), (0.265, 0.035), (0.235, 0.055), (0.235, 0.07)], "y" if s > 0 else "-y", (x2, s * 0.395, z2 - TURN), PAINT, 0.006, 44, 1)
        bolts(10, 0.247, 0.0125, "y" if s > 0 else "-y", (x2, s * 0.43, z2 - TURN), 0.012, 0.3)
    end = motor(0.165, 0.42, "y", (x2, 0.455, z2 - TURN))
    hose([end + Vector((0, 0, -0.01)), end + Vector((-0.02, 0.0, 0.10)), (x2 - 0.22, 0.72, z2 - TURN + 0.18), (x2 - 0.46, 0.50, z2 - TURN - 0.16), (-0.24, 0.30, 0.42)], 0.017)
    lathe([(0.215, 0), (0.215, 0.018), (0.19, 0.03), (0.15, 0.03, LIGHT), (0.15, 0.034), (0.132, 0.034, PAINT + 100), (0.132, 0.05), (0, 0.05)], "-y", (x2, -0.463, z2 - TURN), PAINT, 0.003, 44, 1)
    drive = motor(0.125, 0.38, "z", (-0.34, 0.245, 0.36), 8)  # turns the base, beside the balancer
    hose([drive, drive + Vector((-0.06, 0, 0.06)), (-0.54, 0.26, 0.60), (-0.50, 0.28, 0.36), (-0.38, 0.30, 0.30)], 0.016)
    for s in (-1, 1):  # ears for the balancer
        add(hull([(-0.62, 0.235, 0.062), (-0.36, 0.20, 0.08)], *sorted((s * 0.17, s * 0.215))), PAINT, 0.012)
    lathe([(0.030, -0.23), (0.030, 0.23)], "y", (-0.62, 0, 0.235), STEEL, 0.004, 24)

    begin("balancer")  # a gas spring that carries the weight of the arm. From its lower end along z
    lathe([(0.052, -0.05), (0.052, 0.05)], "y", (0, 0, 0), STEEL, 0.006, 28)
    lathe([(0.055, 0.02), (0.085, 0.06), (0.105, 0.075), (0.105, 0.115), (0.094, 0.12), (0.094, 0.54), (0.105, 0.545), (0.105, 0.60), (0.07, 0.615), (0.05, 0.615)], "z", (0, 0, 0), PAINT, 0.005, 36, 1)
    bolts(6, 0.090, 0.009, "z", (0, 0, 0.602), 0.008)

    begin("rod")  # its piston rod, from the upper end down
    lathe([(0.060, -0.055), (0.060, 0.055)], "y", (0, 0, 0), STEEL, 0.006, 28)
    lathe([(0.040, -0.70), (0.040, -0.10), (0.052, -0.095), (0.052, -0.04)], "z", (0, 0, 0), STEEL, 0.003, 32)

    begin("upper")  # from the shoulder to the elbow
    arm = add(hull([(0, 0, 0.30), (0, UPPER, 0.235)], -0.165, 0.165, 26), PAINT, 0.034, segments=3)
    pockets = []
    for z0, z1 in ((0.47, 0.90), (1.02, 1.45), (1.57, 1.93)):
        w = lambda z: 0.30 - 0.065 * z / UPPER - 0.105
        for s in (-1, 1):
            pockets.append((hull([(-w(z0) + 0.03, z0, 0.03), (w(z0) - 0.03, z0, 0.03), (-w(z1) + 0.03, z1, 0.03), (w(z1) - 0.03, z1, 0.03)], *sorted((s * 0.105, s * 0.2)), 8), (0, 0, 0)))
    cut(arm, *pockets)
    for s, a in ((1, "y"), (-1, "-y")):
        lathe([(0.225, 0), (0.225, 0.03), (0.20, 0.04)], a, (0, s * 0.16, 0), STEEL, 0.004, 44, 1)
        lathe([(0.185, 0), (0.185, 0.035), (0.165, 0.045)], a, (0, s * 0.16, UPPER), STEEL, 0.004, 44, 1)
        bolts(8, 0.205, 0.011, a, (0, s * 0.19, UPPER), 0.0, 0.2)
    crank = add(hull([(-0.02, 0, 0.17), (-0.36, 0.02, 0.085)], -0.075, 0.075), PAINT, 0.02)
    lathe([(0.032, -0.10), (0.032, 0.10)], "y", (-0.36, 0, 0.02), STEEL, 0.004, 24)
    for i, y in enumerate((-0.085, -0.03, 0.03, 0.085)):  # cables up the back
        hose([(-0.29, y, 0.30), (-0.305, y, 0.50), (-0.29, y, 0.95), (-0.275, y, 1.5), (-0.265, y, 2.0), (-0.285, y * 0.9, 2.22), (-0.34, y * 0.8, 2.38)], 0.021 if i in (0, 3) else 0.015)
    for z, x in ((0.52, -0.298), (1.0, -0.284), (1.5, -0.27), (1.98, -0.26)):
        rbox((0.052, 0.24, 0.05), (x, 0, z), STEEL, 0.008)
        for y in (-0.055, 0.055):
            lathe([(0.009, 0), (0.009, 0.010), (0, 0.010)], "-x", (x - 0.026, y, z), RUBBER, 0.001, 12, 1)
    up = Matrix.Rotation(math.pi / 2, 4, "Y")
    words("AS-01", 0.17, (0, -0.1075, 1.235), Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Rotation(math.pi / 2, 4, "Z"))
    words("AS-01", 0.17, (0, 0.1075, 1.235), Matrix.Rotation(math.pi, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Rotation(-math.pi / 2, 4, "Z"))

    begin("elbow")
    O = OFFSET
    body = add(hull([(0, 0, 0.225), (-0.30, O + 0.03, 0.20), (0.27, O, 0.205)], -0.21, 0.21, 24), PAINT, 0.04, segments=3)
    for s, a in ((1, "y"), (-1, "-y")):
        lathe([(0.21, 0), (0.21, 0.04), (0.18, 0.06), (0.18, 0.075)], a, (0, s * 0.205, 0), PAINT, 0.006, 44, 1)
        bolts(8, 0.195, 0.011, a, (0, s * 0.243, 0), 0.012, 0.1)
    motor(0.125, 0.30, "-y", (0, -0.275, 0), 7)
    lathe([(0.15, 0), (0.15, 0.02), (0.11, 0.02, LIGHT), (0.11, 0.024), (0.096, 0.024, PAINT + 100), (0.096, 0.035), (0, 0.035)], "y", (0, 0.278, 0), PAINT, 0.003, 40, 1)
    rbox((0.17, 0.44, 0.40), (-0.50, 0, O + 0.03), bevel=0.03)
    for y, z, r in ((-0.115, O + 0.115, 0.082), (0.115, O + 0.115, 0.082), (0.0, O - 0.065, 0.088)):
        end = motor(r, 0.30, "-x", (-0.58, y, z), 7)
        hose([end, end + Vector((0.0, 0, 0.07)), (-0.62, y * 0.6, O + 0.36), (-0.40, y * 0.4, O + 0.335), (-0.24, y * 0.3, O + 0.28)], 0.013, seg=8)
    lathe([(0.215, 0), (0.215, 0.06), (0.20, 0.075), (0.20, 0.10)], "x", (0.33, 0, O), PAINT, 0.006, 44, 1)
    lathe([(0.187, 0.10), (0.187, 0.122), (0.15, 0.122)], "x", (0.33, 0, O), LIGHT, 0, 56)
    bolts(10, 0.206, 0.0095, "x", (0.39, 0, O), 0.010)
    rbox((0.16, 0.12, 0.05), (-0.10, 0, O + 0.255), STEEL, 0.010)  # holds the hose to the tool
    lathe([(0.05, 0), (0.05, 0.05), (0.036, 0.055), (0.036, 0.10), (0.042, 0.105), (0.042, 0.13)], "z", (-0.10, 0, O + 0.27), PAINT, 0.004, 28, 1)

    begin("fore")  # rolls inside the elbow. Measured from the middle of its axis
    F = FORE
    tube = lathe([(0.19, 0.455), (0.19, 0.55), (0.20, 0.555), (0.20, 0.61), (0.178, 0.62), (0.166, 1.0), (0.142, 1.52), (0.150, 1.53), (0.150, 1.585), (0.135, 1.595), (0.135, 1.72)], "x", (0, 0, 0), PAINT, 0.006, 44, 1)
    for a in range(0, 360, 90):  # long flutes
        t = Matrix.Rotation(math.radians(a + 45), 4, "X")
        flute = hull([(0.72, 0.200, 0.026), (1.42, 0.180, 0.022)], -0.045, 0.045, 10)
        flute.transform(t)
        cut(tube, (flute, (0, 0, 0)))
    bolts(8, 0.189, 0.009, "x", (0.605, 0, 0), 0.011, 0.2)
    bolts(8, 0.1425, 0.007, "x", (1.582, 0, 0), 0.009, 0.2)
    lathe([(0.1405, 1.60), (0.1405, 1.618), (0.12, 1.618)], "x", (0, 0, 0), LIGHT, 0, 48)
    for s in (-1, 1):  # the fork of the wrist
        prong = add(hull([(1.73, 0, 0.118), (F, 0, 0.112)], *sorted((s * 0.105, s * 0.168)), 20), PAINT, 0.014)
        cut(prong, (hull([(1.86, 0, 0.045), (2.06, 0, 0.04)], *sorted((s * 0.15, s * 0.2)), 10), (0, 0, 0)))
        a = "y" if s > 0 else "-y"
        lathe([(0.092, 0), (0.092, 0.014), (0.078, 0.02), (0.05, 0.02), (0.045, 0.012), (0, 0.012)], a, (F, s * 0.166, 0), STEEL, 0.003, 28, 1)
        bolts(6, 0.066, 0.0075, a, (F, s * 0.184, 0), 0.006)
    lathe([(0.128, 1.70), (0.128, 1.86), (0.10, 1.90), (0.06, 1.92)], "x", (0, 0, 0), PAINT, 0.005, 36, 1)
    hose([(0.60, 0.05, 0.19), (0.72, 0.05, 0.205), (1.1, 0.05, 0.19), (1.5, 0.05, 0.172), (1.72, 0.05, 0.16)], 0.013, seg=8)
    hose([(0.60, -0.05, 0.19), (0.72, -0.05, 0.205), (1.1, -0.05, 0.19), (1.5, -0.05, 0.172), (1.72, -0.05, 0.16)], 0.013, seg=8)
    for x, z in ((0.80, 0.196), (1.14, 0.182), (1.46, 0.168)):
        rbox((0.045, 0.16, 0.040), (x, 0, z), STEEL, 0.006)

    begin("wrist")
    lathe([(0.104, -0.100), (0.104, 0.100)], "y", (0, 0, 0), PAINT, 0.012, 40, 2)
    lathe([(0.085, 0.02), (0.085, 0.13), (0.10, 0.145), (0.10, 0.185), (0.07, 0.185)], "x", (0, 0, 0), STEEL, 0.004, 32, 1)
    bolts(8, 0.086, 0.007, "x", (0.183, 0, 0), 0.008)

    begin("tool")  # the print head: three inks, one nozzle
    lathe([(0.092, 0.192), (0.092, 0.215), (0.118, 0.225), (0.118, 0.275), (0.10, 0.29), (0.065, 0.29)], "x", (0, 0, 0), PAINT, 0.005, 36, 1)
    for k, m in enumerate((CYAN, MAGENTA, YELLOW)):
        a = math.pi / 2 + k * 2 * math.pi / 3
        y, z = 0.118 * math.cos(a), 0.118 * math.sin(a)
        lathe([(0.046, 0.255), (0.050, 0.262), (0.050, 0.292), (0.043, 0.298)], "x", (0, y, z), STEEL, 0.002, 22, 1)
        lathe([(0.041, 0.295), (0.041, 0.505)], "x", (0, y, z), m, 0, 24)
        lathe([(0.043, 0.500), (0.050, 0.506), (0.050, 0.535), (0.030, 0.548), (0.018, 0.550), (0.018, 0.575)], "x", (0, y, z), STEEL, 0.002, 22, 1)
        hose([(0.572, y, z), (0.605, y * 0.98, z * 0.98), (0.640, y * 0.72, z * 0.72), (0.655, y * 0.38, z * 0.38)], 0.0095, m, 8, 6)
    fins = [(0.040, 0.285)]
    for k in range(7):
        x = 0.33 + k * 0.034
        fins += [(0.040, x), (0.060, x + 0.004), (0.060, x + 0.016), (0.040, x + 0.020)]
    lathe(fins + [(0.040, 0.60), (0.056, 0.606), (0.056, 0.645), (0.046, 0.652)], "x", (0, 0, 0), STEEL, 0, 26)
    lathe([(0.0475, 0.648), (0.0475, 0.660), (0.03, 0.660)], "x", (0, 0, 0), LIGHT, 0, 36)
    lathe([(0.044, 0.658), (0.044, 0.690), (0.030, 0.712), (0.022, 0.750), (0.013, 0.775), (0.013, TOOL), (0.006, TOOL), (0.006, TOOL - 0.03)], "x", (0, 0, 0), COPPER, 0.0015, 28, 1)


# ---------------------------------------------------------------- where each link sits in the rest pose

REST = dict(turn=(0, 0), upper=-0.35, elbow=0.25, wrist=0.7)


def pose():
    x2, z2 = SHOULDER
    y = lambda a: Matrix.Rotation(a, 4, "Y")
    t = Matrix.Translation
    out = {"base": Matrix(), "turn": t((0, 0, TURN))}
    out["upper"] = t((x2, 0, z2)) @ y(REST["upper"])
    out["elbow"] = out["upper"] @ t((0, 0, UPPER)) @ y(REST["elbow"] - REST["upper"])
    out["fore"] = out["elbow"] @ t((0, 0, OFFSET))
    out["wrist"] = out["fore"] @ t((FORE, 0, 0)) @ y(REST["wrist"])
    out["tool"] = out["wrist"]
    a, b = Vector((-0.62, 0, TURN + 0.235)), out["upper"] @ Vector((-0.36, 0, 0.02))
    d = b - a
    lean = y(math.atan2(d.x, d.z))
    out["balancer"], out["rod"] = t(a) @ lean, t(b) @ lean
    return out


def collect():
    """All triangles, link by link: positions, normals, materials."""
    graph = bpy.context.evaluated_depsgraph_get()
    out = {}
    for name, obs in parts.items():
        P, N, M = [], [], []
        for ob in obs:
            mesh = ob.evaluated_get(graph).to_mesh()
            mesh.calc_loop_triangles()
            rot = ob.matrix_world.to_3x3()
            verts = np.array([ob.matrix_world @ v.co for v in mesh.vertices], np.float32)
            norms = np.array([rot @ Vector(n.vector) for n in mesh.corner_normals], np.float32)
            mats = np.array([p.material_index for p in mesh.polygons])
            if not len(verts):
                continue
            for tri in mesh.loop_triangles:
                P.append(verts[list(tri.vertices)])
                N.append(norms[list(tri.loops)])
                M.append(mats[tri.polygon_index])
            ob.evaluated_get(graph).to_mesh_clear()
        out[name] = (np.array(P), np.array(N), np.array(M))
    return out


def shade(meshes, rays=72, reach=0.75):
    """How open every point is to the air around it, in the rest pose: dark joints and pockets."""
    rng = np.random.default_rng(3)
    where = pose()
    tris = np.concatenate([(P.reshape(-1, 3) @ np.array(where[k].to_3x3()).T + np.array(where[k].translation)) for k, (P, _, _) in meshes.items()])
    tree = BVHTree.FromPolygons(tris.tolist(), np.arange(len(tris)).reshape(-1, 3).tolist())
    out = {}
    for k, (P, N, _) in meshes.items():
        R, t = np.array(where[k].to_3x3()), np.array(where[k].translation)
        p, n = P.reshape(-1, 3) @ R.T + t, N.reshape(-1, 3) @ R.T
        keys, first, back = np.unique(np.round(np.concatenate([p, n * 0.2], 1), 3), axis=0, return_index=True, return_inverse=True)
        ao = np.zeros(len(first))
        for i, j in enumerate(first):
            q, m = Vector(p[j]), Vector(n[j])
            open_ = 0.0
            for _ in range(rays):
                d = Vector(rng.normal(size=3)).normalized() + m
                d.normalize()
                hit = tree.ray_cast(q + m * 0.004, d, reach)
                open_ += 1 if hit[0] is None else min(1, hit[3] / reach) ** 0.7
            ao[i] = open_ / rays
        out[k] = ao[back.ravel()]
    return out


def write(meshes, ao, path):
    """Squeezed with gzip: a header (JSON), 8 bytes per vertex for place and material, 4 for normal and openness,
    then 16-bit indices, counted from the first vertex of their link. The website has y up, so x, y, z become x, z, -y."""
    lim = 3.0
    V, I, links, at = [], [], [], 0
    for k, (P, N, M) in meshes.items():
        p, n = P.reshape(-1, 3), N.reshape(-1, 3)
        n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        p, n = (np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1) for v in (p, n))
        q = np.zeros(len(p), np.dtype([("p", "<i2", 3), ("m", "<i2"), ("n", "i1", 3), ("a", "i1")]))
        q["p"], q["m"] = np.round(p / lim * 32767), np.repeat(M, 3)
        q["n"], q["a"] = np.round(n * 127), np.round(ao[k] * 60) * 4 - 120
        u, back = np.unique(q, return_inverse=True)
        links.append(dict(name=k, start=sum(len(i) for i in I), count=len(back), first=at, vertices=len(u)))
        I.append(back.ravel().astype("<u2"))
        V.append(u)
        at += len(u)
    head = json.dumps(dict(scale=SCALE, limit=lim, vertices=at, links=links, shoulder=[SHOULDER[0], SHOULDER[1] - TURN], turn=TURN, upper=UPPER, offset=OFFSET, fore=FORE, tool=TOOL, balancer=[-0.62, 0.235], crank=[-0.36, 0.02], hose=[-0.10, OFFSET + 0.40])).encode()
    head += b" " * (-(len(head) + 4) % 8)
    data = struct.pack("<I", len(head)) + head
    data += b"".join(v[["p", "m"]].copy().astype([("p", "<i2", 3), ("m", "<i2")]).tobytes() for v in V)
    data += b"".join(v[["n", "a"]].copy().astype([("n", "i1", 3), ("a", "i1")]).tobytes() for v in V)
    data += b"".join(i.tobytes() for i in I)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(gzip.compress(data, 9, mtime=0))
    print({k: len(v[2]) for k, v in meshes.items()})
    print(at, "vertices,", sum(len(i) for i in I) // 3, "triangles,", path.stat().st_size // 1024, "KB")


def look(path, size=(1100, 900), samples=48, eye=(-4.4, -6.2, 3.4), to=(0.9, 0, 1.75), lens=42):
    """A picture, to judge the shape by."""
    where = pose()
    for k, obs in parts.items():
        for ob in obs:
            ob.matrix_world = where[k] @ ob.matrix_world
    for ob in bpy.data.objects:
        if ob.get("tool"):
            for k, obs in parts.items():
                for o in obs:
                    if any(m.type == "BOOLEAN" and m.object == ob for m in o.modifiers):
                        ob.matrix_world = where[k] @ ob.matrix_world
            ob.hide_set(True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples, s.cycles.use_denoising, s.cycles.device = samples, True, "CPU"
    s.render.resolution_x, s.render.resolution_y = size
    s.view_settings.view_transform = "AgX"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.02, 0.025, 0.04, 1)
    for at, power, dim, colour in (((-3, -5, 6), 700, 3, (0.8, 0.9, 1)), ((4, 3, 5), 900, 2.5, (1, 0.75, 0.5)), ((-5, 4, 3), 400, 3, (0.5, 0.65, 1)), ((3, -4, 1), 150, 2, (1, 1, 1))):
        d = bpy.data.lights.new("l", "AREA")
        d.energy, d.size, d.color = power, dim, colour
        o = bpy.data.objects.new("l", d)
        s.collection.objects.link(o)
        o.location = at
        o.rotation_euler = (Vector((0.6, 0, 1.6)) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.ops.mesh.primitive_plane_add(size=30)
    c = bpy.data.cameras.new("c")
    c.lens = lens
    o = bpy.data.objects.new("c", c)
    s.collection.objects.link(o)
    o.location = eye
    o.rotation_euler = (Vector(to) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    s.camera = o
    s.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    args = sys.argv[1:]
    reset()
    build()
    if "--look" in args:
        look(Path(args[args.index("--look") + 1]).resolve(), **json.loads(args[args.index("--view") + 1]) if "--view" in args else {})
    else:
        meshes = collect()
        write(meshes, shade(meshes, 16 if "--quick" in args else 72), Path(__file__).resolve().parents[2] / "src/assets/robot/robot.bin")
