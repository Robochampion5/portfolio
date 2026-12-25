"""Bakes the light of the floor.

Traces every wall of floor.py that can be seen with bake.c, then writes three lightmaps (sky, lamps, sculptures) and
the geometry to src/assets/floor, where src/scene/building.js reads them.

    python3 tools/bake/bake.py                    final quality, about half an hour on two cores
    python3 tools/bake/bake.py --detail 4 --samples 16 --out /tmp/floor   a quick look

Needs a C compiler, numpy, scipy and opencv-python.
"""

import argparse
import json
import math
import os
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np
from scipy import ndimage

import floor
from floor import BOXES, LAMPS

HERE = Path(__file__).resolve().parent
ATLAS_WIDTH = 2048
MAPS = {"sky": 3.0, "lamps": 5.0, "glow": 3.0}  # the brightness that white stands for in each
ALONG = {0: (2, 1), 1: (0, 2), 2: (0, 1)}  # for each axis a wall can face: the two that run along it
CELL = 0.2  # metres, for finding out what can be seen


def compile_tracer(folder):
    tracer = folder / "bake"
    flags = ["-O3", "-march=native", "-ffast-math", "-pthread"]
    subprocess.check_call([os.environ.get("CC", "cc"), *flags, str(HERE / "bake.c"), "-o", str(tracer), "-lm"])
    return tracer


def to_world(b, u, y, w):
    c, s = math.cos(b["yaw"]), math.sin(b["yaw"])
    return b["cx"] + u * c + w * s, y, b["cz"] - u * s + w * c


class Air:
    """The space that is connected to where you first stand. Faces that only touch other space cannot be seen."""

    def __init__(self):
        self.low = np.array([floor.WEST - 1.5, -3.0, floor.NORTH - 1.5])
        high = np.array([floor.EAST + 1.5, 14.5, floor.SOUTH + 1.5])
        shape = np.ceil((high - self.low) / CELL).astype(int)
        solid = np.zeros(shape, bool)
        for b in BOXES:
            self.fill(solid, b["cx"], b["cz"], b["hx"], b["hz"], b["y0"], b["y1"], b["yaw"])
        for ox, oy, oz, ux, uy, uz, vx, vy, vz, *_, group in LAMPS:  # windows let light in, but nobody out
            if group == 0:
                e = np.array([ux + vx, uy + vy, uz + vz])
                mid = np.array([ox, oy, oz]) + e / 2
                half = np.abs(e) / 2 + 0.16
                self.fill(solid, mid[0], mid[2], half[0], half[2], mid[1] - half[1], mid[1] + half[1], 0)
        parts, _ = ndimage.label(~solid)
        here = parts[tuple(((np.array([0, 1.7, 11.2]) - self.low) / CELL).astype(int))]
        self.seen = ndimage.binary_dilation(parts == here, np.ones((3, 3, 3)))
        self.share = (parts == here).mean()

    def fill(self, solid, cx, cz, hx, hz, y0, y1, yaw):
        c, s = math.cos(yaw), math.sin(yaw)
        ex, ez = abs(c) * hx + abs(s) * hz, abs(s) * hx + abs(c) * hz
        a = np.floor((np.array([cx - ex, y0, cz - ez]) - self.low) / CELL).astype(int).clip(0)
        b = np.ceil((np.array([cx + ex, y1, cz + ez]) - self.low) / CELL).astype(int) + 1
        x, y, z = (self.low[k] + (np.arange(a[k], min(b[k], solid.shape[k])) + 0.5) * CELL for k in range(3))
        dx, dz = (x - cx)[:, None], (z - cz)[None, :]
        pad = 0.02 if min(hx, hz) > 0.12 else 0.09
        inside = (np.abs(dx * c - dz * s) < hx + pad) & (np.abs(dx * s + dz * c) < hz + pad)
        tall = (y > y0 - 0.02) & (y < y1 + 0.02)
        part = solid[a[0] : a[0] + x.size, a[1] : a[1] + y.size, a[2] : a[2] + z.size]
        part |= inside[:, None, :] & tall[None, :, None]

    def sees(self, x, y, z):
        i = [((v - low) / CELL).astype(int).clip(0, n - 1) for v, low, n in zip((x, y, z), self.low, self.seen.shape)]
        return self.seen[tuple(i)]


def visible_faces(detail):
    """[box, side, width, height] for every face that shows, sized in lumels."""
    air = Air()
    b = np.array([[q[k] for k in ("cx", "cz", "hx", "hz", "y0", "y1", "yaw")] for q in BOXES])
    cos, sin = np.cos(b[:, 6]), np.sin(b[:, 6])

    def buried(x, y, z):
        dx, dz = x[:, None] - b[:, 0], z[:, None] - b[:, 1]
        inside = np.abs(dx * cos - dz * sin) < b[:, 2]
        inside &= np.abs(dx * sin + dz * cos) < b[:, 3]
        inside &= (y[:, None] > b[:, 4]) & (y[:, None] < b[:, 5])
        return inside.any(1)

    s, t = (v.ravel() for v in np.meshgrid(np.linspace(0.02, 0.98, 13), np.linspace(0.02, 0.98, 13)))
    faces = []
    for i, q in enumerate(BOXES):
        low, high = np.array([-q["hx"], q["y0"], -q["hz"]]), np.array([q["hx"], q["y1"], q["hz"]])
        for side in range(6):
            axis = side // 2
            u, v = ALONG[axis]
            p = np.zeros((s.size, 3))
            p[:, axis] = high[axis] + 0.004 if side % 2 == 0 else low[axis] - 0.004
            p[:, u] = low[u] + s * (high[u] - low[u])
            p[:, v] = low[v] + t * (high[v] - low[v])
            x, y, z = to_world(q, p[:, 0], p[:, 1], p[:, 2])
            open_air = ~buried(x, y, z)
            if not (open_air & air.sees(x, y, z)).any():
                continue
            size = [max(2, int(np.ceil((high[k] - low[k]) * detail)) + 1) for k in (u, v)]
            faces.append([i, side, *size])
    return faces, air.share


def pack(faces):
    """Gives every face a place in the atlas, tallest first. Returns the atlas height."""
    faces.sort(key=lambda face: -face[3])
    x = y = row = 0
    for face in faces:
        width, height = face[2] + 2, face[3] + 2
        if x + width > ATLAS_WIDTH:
            x, y, row = 0, y + row, 0
        face += [x + 1, y + 1]
        x += width
        row = max(row, height)
    return (y + row + 3) // 4 * 4


def trace(tracer, folder, faces, atlas_height, samples, threads):
    """Runs the tracer. Returns the direct and the bounced light of the three groups."""
    job = folder / "job"
    with open(f"{job}.txt", "w") as out:
        print(len(BOXES), len(LAMPS), len(faces), ATLAS_WIDTH, atlas_height, samples, file=out)
        for b in BOXES:
            print(*(b[k] for k in ("cx", "cz", "hx", "hz", "y0", "y1", "yaw")), *b["col"], file=out)
        for row in LAMPS:
            print(*row[:10], row[12], file=out)
        for row in faces:
            print(*row, file=out)
    subprocess.check_call([str(tracer), str(job), str(threads)])
    return np.fromfile(f"{job}.bin", np.float32).reshape(atlas_height, ATLAS_WIDTH, 6)


def smooth(light, detail):
    """Removes the grain from bounced light, which is soft anyway."""
    log = np.log1p(light * 30).astype(np.float32)
    radius = max(1.2, detail * 0.2)
    channels = []
    for k in range(3):
        channel = cv2.medianBlur(np.ascontiguousarray(log[..., k]), 3)
        channels.append(cv2.bilateralFilter(channel, int(radius * 4) | 1, 0.5, radius))
    return np.expm1(cv2.merge(channels)) / 30


def encode(light, white, rng):
    """Square root coding, with a little noise against banding."""
    value = np.sqrt(np.clip(light / white, 0, 1)) * 255 + rng.random(light.shape) - 0.5
    return np.clip(value, 0, 255).round().astype(np.uint8)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--detail", type=float, default=11, help="lumels per metre")
    parser.add_argument("--samples", type=int, default=112, help="bounced light samples per lumel")
    parser.add_argument("--threads", type=int, default=os.cpu_count())
    parser.add_argument("--out", type=Path, default=HERE.parents[1] / "src/assets/floor")
    args = parser.parse_args()

    faces, share = visible_faces(args.detail)
    height = pack(faces)
    lumels = sum(face[2] * face[3] for face in faces)
    print(f"{len(BOXES)} boxes, {len(faces)} faces, {len(LAMPS)} lamps, {lumels / 1e6:.2f} M lumels in {ATLAS_WIDTH} x {height}, air {share:.0%}", flush=True)
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        light = trace(compile_tracer(folder), folder, faces, height, args.samples, args.threads)

    atlas = np.zeros((height, ATLAS_WIDTH, 3), np.float32)
    for _, _, w, h, x, y in faces:
        patch = light[y : y + h, x : x + w]
        direct, bounced = patch[..., :3], patch[..., 3:]
        if min(w, h) > 3:
            bounced = smooth(bounced, args.detail)
        atlas[y - 1 : y + h + 1, x - 1 : x + w + 1] = cv2.copyMakeBorder(direct + bounced, 1, 1, 1, 1, cv2.BORDER_REPLICATE)

    args.out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(1)
    for k, (name, white) in enumerate(MAPS.items()):
        cv2.imwrite(str(args.out / f"light-{name}.webp"), encode(atlas[..., k], white, rng), [cv2.IMWRITE_WEBP_QUALITY, 92])

    r = lambda v: round(v, 3)
    summary = dict(
        w=ATLAS_WIDTH, h=height, max=list(MAPS.values()), rooms=floor.ROOMS, stages=floor.STAGES, loop=floor.LOOP,
        # middle x, middle z, half width, half depth, bottom, top, turn, material, colour, line, solid, room
        boxes=[
            [r(b["cx"]), r(b["cz"]), r(b["hx"]), r(b["hz"]), r(b["y0"]), r(b["y1"]), round(b["yaw"], 5), b["m"],
             *(r(c) for c in b["col"]), b["line"], b["solid"], b["room"]]
            for b in BOXES
        ],
        faces=faces,
        # corner, two edges, power, group (0 sky, 1 lamps)
        lamps=[[*(r(v) for v in row[:9]), row[9], row[12]] for row in LAMPS if row[12] < 2],
        lines=floor.LINES,
        well=[list(step) for step in floor.STEPS],
    )
    (args.out / "floor.json").write_text(json.dumps(summary, separators=(",", ":")))


if __name__ == "__main__":
    main()
