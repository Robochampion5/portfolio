"""Bakes the light of the print room.

Traces every visible wall in scene.py with bake.c, then writes two lightmaps and
the list of walls to src/assets/room, where src/scene/room.js reads them.

    python3 tools/bake/bake.py                    final quality, a few minutes
    python3 tools/bake/bake.py --detail 5 --samples 16 --out /tmp/room   a quick look

Needs a C compiler, numpy and opencv-python.
"""

import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np

from scene import BOXES, LAMPS

HERE = Path(__file__).resolve().parent
ATLAS_WIDTH = 2048
MAX_ROOM, MAX_GLOW = 5.0, 3.0  # brightness that white stands for in each lightmap

# for each axis a wall can face: the two axes that run along it
ALONG = {0: (2, 1), 1: (0, 2), 2: (0, 1)}


def compile_tracer(folder):
    tracer = folder / "bake"
    flags = ["-O3", "-march=native", "-ffast-math", "-pthread"]
    subprocess.check_call(["cc", *flags, str(HERE / "bake.c"), "-o", str(tracer), "-lm"])
    return tracer


def is_hidden(points):
    """True for points inside another box, or outside the building."""
    b = np.array([box[:6] for box in BOXES])
    x, y, z = (points[:, None, i] for i in range(3))
    buried = (b[:, 0] < x) & (x < b[:, 1]) & (b[:, 2] < y) & (y < b[:, 3]) & (b[:, 4] < z) & (z < b[:, 5])
    x, y, z = points.T
    outside = (x <= -12) | (x >= 12) | (y <= 0) | (y >= 13) | (z <= -13.71) | (z >= 15)
    return buried.any(1) | outside


def visible_faces(detail):
    """[box, face, width, height] for every face that shows, sized in lumels."""
    s, t = (v.ravel() for v in np.meshgrid(np.linspace(0.02, 0.98, 15), np.linspace(0.02, 0.98, 15)))
    faces = []
    for i, box in enumerate(BOXES):
        low, high = np.array(box[0:6:2], float), np.array(box[1:6:2], float)
        for face in range(6):
            axis = face // 2
            u, v = ALONG[axis]
            points = np.zeros((s.size, 3))
            points[:, axis] = high[axis] + 0.004 if face % 2 == 0 else low[axis] - 0.004
            points[:, u] = low[u] + s * (high[u] - low[u])
            points[:, v] = low[v] + t * (high[v] - low[v])
            if is_hidden(points).all():
                continue
            size = [max(2, int(np.ceil((high[k] - low[k]) * detail)) + 1) for k in (u, v)]
            faces.append([i, face, *size])
    return faces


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


def trace(tracer, folder, faces, atlas_height, samples):
    """Runs the tracer. Returns direct and bounced light, each as rgb and glow."""
    job = folder / "job"
    with open(f"{job}.txt", "w") as out:
        print(len(BOXES), len(LAMPS), len(faces), ATLAS_WIDTH, atlas_height, samples, file=out)
        for row in [box[:9] for box in BOXES] + LAMPS + faces:
            print(*row, file=out)
    subprocess.check_call([str(tracer), str(job)])
    return np.fromfile(f"{job}.bin", np.float32).reshape(atlas_height, ATLAS_WIDTH, 8)


def smooth(light, detail):
    """Removes the grain from bounced light, which is soft anyway."""
    log = np.log1p(light * 30).astype(np.float32)
    radius = max(1.2, detail * 0.16)
    channels = []
    for k in range(4):
        channel = cv2.medianBlur(np.ascontiguousarray(log[..., k]), 3)
        channels.append(cv2.bilateralFilter(channel, int(radius * 4) | 1, 0.45, radius))
    return np.expm1(cv2.merge(channels)) / 30


def encode(light, white, rng):
    """Square root coding, with a little noise against banding."""
    value = np.sqrt(np.clip(light / white, 0, 1)) * 255 + rng.random(light.shape) - 0.5
    return np.clip(value, 0, 255).round().astype(np.uint8)


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--detail", type=float, default=15, help="lumels per metre")
    parser.add_argument("--samples", type=int, default=144, help="bounced light samples per lumel")
    parser.add_argument("--out", type=Path, default=HERE.parents[1] / "src/assets/room")
    args = parser.parse_args()

    faces = visible_faces(args.detail)
    atlas_height = pack(faces)
    print(
        f"{len(faces)} faces of {len(BOXES)} boxes, {len(LAMPS)} lamps, atlas {ATLAS_WIDTH} x {atlas_height}",
        flush=True,
    )
    with tempfile.TemporaryDirectory() as temporary:
        folder = Path(temporary)
        light = trace(compile_tracer(folder), folder, faces, atlas_height, args.samples)

    atlas = np.zeros((atlas_height, ATLAS_WIDTH, 4), np.float32)
    for _, _, width, height, x, y in faces:
        patch = light[y : y + height, x : x + width]
        direct, bounced = patch[..., :4], patch[..., 4:]
        if min(width, height) > 3:
            bounced = smooth(bounced, args.detail)
        edged = cv2.copyMakeBorder(direct + bounced, 1, 1, 1, 1, cv2.BORDER_REPLICATE)
        atlas[y - 1 : y + height + 1, x - 1 : x + width + 1] = edged

    args.out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(1)
    room, glow = encode(atlas[..., :3], MAX_ROOM, rng), encode(atlas[..., 3], MAX_GLOW, rng)
    cv2.imwrite(str(args.out / "light-room.webp"), room[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 92])
    cv2.imwrite(str(args.out / "light-glow.webp"), glow, [cv2.IMWRITE_WEBP_QUALITY, 90])

    # what the page needs of each box: corners, material, colour, and whether it is part of the press
    boxes = [
        [round(v, 3) for v in box[:6]] + [box[9]] + [round(c, 3) for c in box[6:9]] + [box[10]]
        for box in BOXES
    ]
    summary = dict(
        w=ATLAS_WIDTH, h=atlas_height, maxRoom=MAX_ROOM, maxGlow=MAX_GLOW, boxes=boxes, faces=faces
    )
    (args.out / "room.json").write_text(json.dumps(summary, separators=(",", ":")))


if __name__ == "__main__":
    main()
