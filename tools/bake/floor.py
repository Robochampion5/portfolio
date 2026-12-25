"""The floor: one rectangle, nine rooms, one loop.

It is a B2 press sheet at 1:100, so 70.7 by 50 metres. The press hall is in the middle, the other eight rooms lie
around it, and each room has a shape of its own. Walls are boxes that may be turned around the vertical axis; round
walls are made of flat panels. bake.py traces the light, and floor.json hands everything to the page.

x runs east, y up, z south. The pool of the press hall is at the origin.
"""

import math
import random

random.seed(4)  # the same drawers and paper stacks every time

CONCRETE = (0.40, 0.385, 0.37)
DARK = (0.20, 0.198, 0.20)  # darker concrete
STEEL = (0.07, 0.075, 0.085)
BLACK = (0.055, 0.057, 0.062)
PAPER = (0.80, 0.78, 0.73)
WOOD = (0.34, 0.19, 0.105)

# materials, as room.js knows them
CAST, METAL, SHEET, TIMBER, GROUND, PLAIN, STENCIL, POOL = range(8)

WEST, EAST, NORTH, SOUTH = -35.35, 35.35, -23.3, 26.7
RING = 7.4  # height of the ceiling in the eight outer rooms
HALL = 11.0  # and in the press hall
T = 0.3  # half the thickness of a wall

# the loop through all rooms, as points on the floor. It starts and ends where you first stand
LOOP = [
    (0, 11.2), (-5.2, 8.4), (-9.0, 4.0), (-11.8, 2.4), (-15.2, 2.2), (-17.2, -2.0), (-20.4, -4.9), (-24.6, -5.5), (-28.4, -5.0),
    (-30.3, -7.6), (-31.0, -10.4), (-31.0, -13.6), (-23.5, -14.75), (-16.0, -15.9), (-11.8, -15.7), (-8.0, -13.6),
    (-3.6, -12.0), (4.6, -12.0), (8.8, -14.4), (11.8, -16.4), (13.2, -15.6), (13.8, -12.4), (16.4, -11.25), (24.0, -11.25),
    (27.4, -10.9), (28.0, -8.2), (27.7, -4.4), (27.5, 2.2), (26.6, 8.0), (22.6, 12.6), (19.6, 15.2), (18.6, 18.6),
    (15.6, 20.6), (11.8, 20.7), (9.6, 20.7), (6.2, 17.4), (3.2, 16.0), (-3.2, 16.0), (-6.2, 17.4), (-9.6, 20.7),
    (-11.8, 20.7), (-14.4, 20.0), (-15.6, 17.4), (-15.5, 14.4), (-14.0, 12.4), (-9.4, 12.0), (-4.6, 11.8),
]

ROOMS = ["start", "about", "nyaya-setu", "munimji", "will-it-sink", "line", "parknear", "open-source", "contact"]
# where each sculpture stands: x, floor height, z, and the way it faces in degrees (0 is south, 90 is east)
STAGES = {
    "start": (0.0, 0.0, 0.0, 0),
    "about": (-23.6, 0.0, 2.2, 90),
    "nyaya-setu": (-23.9, 0.0, -18.7, -52),
    "munimji": (0.6, 0.0, -16.6, -76),
    "will-it-sink": (26.0, -2.0, -18.2, -64),
    "parknear": (24.4, 0.0, 20.3, 200),
    "open-source": (0.0, 0.0, 20.7, 106),
    "contact": (-24.0, 0.0, 20.7, 90),
}

BOXES, LAMPS, LINES = [], [], []
zone = "start"


def box(cx, cz, w, d, y0, y1, col=CONCRETE, m=CAST, yaw=0.0, line=1, solid=1):
    """A box around (cx, cz). line: 0 no running light, 1 a faint one, 2 a bright one. solid: it stops people."""
    BOXES.append(
        dict(cx=cx, cz=cz, hx=w / 2, hz=d / 2, y0=y0, y1=y1, yaw=math.radians(yaw), col=col, m=m, line=line,
             solid=solid, room=ROOMS.index(zone))
    )


def span(x0, x1, z0, z1, y0, y1, col=CONCRETE, m=CAST, **more):
    box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0, y1, col, m, **more)


def bar(x0, z0, x1, z1, thick, y0, y1, col=CONCRETE, m=CAST, **more):
    """A straight wall or beam between two points."""
    box((x0 + x1) / 2, (z0 + z1) / 2, math.hypot(x1 - x0, z1 - z0), thick, y0, y1, col, m,
        yaw=-math.degrees(math.atan2(z1 - z0, x1 - x0)), **more)


def wall(x0, z0, x1, z1, height, holes=(), base=0.0, col=CONCRETE, **more):
    """A wall with openings. A hole is (from, to, bottom, top), measured along the wall in metres."""
    length = math.hypot(x1 - x0, z1 - z0)
    at = lambda s: (x0 + (x1 - x0) * s / length, z0 + (z1 - z0) * s / length)
    cuts = sorted({0.0, length, *(s for h in holes for s in h[:2])})
    for a, b in zip(cuts, cuts[1:]):
        y = base
        for _, _, low, high in sorted((h for h in holes if h[0] < b and h[1] > a), key=lambda h: h[2]):
            if low > y:
                bar(*at(a), *at(b), 2 * T, y, low, col, **more)
            y = high
        if y < height:
            bar(*at(a), *at(b), 2 * T, y, height, col, **more)


def arc(cx, cz, radius, start, end, panels, thick, y0, y1, col=CONCRETE, m=CAST, line=1, **more):
    """A round wall of flat panels. Angles in degrees: 0 east, 90 south, 180 west, 270 north."""
    more["line"] = 0  # the light runs along the whole curve instead of around each panel
    for y in (y0, y1):
        for r in (radius - thick / 2, radius + thick / 2) if line == 2 else (radius - thick / 2,):
            if line and y > 0.05:
                curve = [math.radians(start + (end - start) * i / panels) for i in range(panels + 1)]
                LINES.append([line] + [round(v, 3) for a in curve for v in (cx + r * math.cos(a), y, cz + r * math.sin(a))])
    step = (end - start) / panels
    wide = 2 * (radius + thick / 2) * math.tan(math.radians(abs(step)) / 2) + 0.004
    for i in range(panels):
        a = math.radians(start + (i + 0.5) * step)
        box(cx + radius * math.cos(a), cz + radius * math.sin(a), wide, thick, y0, y1, col, m,
            yaw=90 - math.degrees(a), **more)


def slab(x0, x1, z0, z1, y0, y1, holes=(), col=CONCRETE, m=CAST, **more):
    """A floor or ceiling with rectangular holes (x0, x1, z0, z1), cut into strips."""
    cuts = sorted({z0, z1, *(z for h in holes for z in h[2:] if z0 < z < z1)})
    for a, b in zip(cuts, cuts[1:]):
        x = x0
        for h in sorted(h for h in holes if h[2] < b and h[3] > a):
            if h[0] > x:
                span(x, h[0], a, b, y0, y1, col, m, **more)
            x = max(x, h[1])
        if x < x1:
            span(x, x1, a, b, y0, y1, col, m, **more)


def lamp(corner, u, v, colour, group):
    """A glowing rectangle. group: 0 sky, 1 lamps, 2 the sculptures."""
    LAMPS.append([*corner, *u, *v, *colour, group])


def warm(corner, u, v, power):
    lamp(corner, u, v, (power,) * 3, 1)


def sky(corner, u, v, power):
    lamp(corner, u, v, (power,) * 3, 0)


def ring(cx, cz, yaw, outer, inner, y0, y1, col, m=CAST, line=2):
    """A square frame around a stage."""
    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    mid, w = (outer + inner) / 2, outer - inner
    for u, v, a, b in ((0, mid, 2 * outer, w), (0, -mid, 2 * outer, w), (mid, 0, w, 2 * inner), (-mid, 0, w, 2 * inner)):
        box(cx + u * c + v * s, cz - u * s + v * c, a, b, y0, y1, col, m, yaw=yaw, line=line)


def glow(cx, cy, cz):
    """The light a sculpture gives off, as a cube of light."""
    a, g = 1.0, (5.0,) * 3
    for o, e, f in (
        ((-a, -a, -a), (0, 0, 2 * a), (0, 2 * a, 0)),
        ((a, -a, -a), (0, 2 * a, 0), (0, 0, 2 * a)),
        ((-a, -a, -a), (0, 2 * a, 0), (2 * a, 0, 0)),
        ((-a, -a, a), (2 * a, 0, 0), (0, 2 * a, 0)),
        ((-a, -a, -a), (2 * a, 0, 0), (0, 0, 2 * a)),
        ((-a, a, -a), (0, 0, 2 * a), (2 * a, 0, 0)),
    ):
        lamp((cx + o[0], cy + o[1], cz + o[2]), e, f, g, 2)


def stage(name, turn=None):
    """The light of a sculpture, and the tray of ink under it unless it stands in water already."""
    x, y, z, _ = STAGES[name]
    if turn is not None:
        ring(x, z, turn, 3.45, 3.05, y, y + 0.13, DARK)
        ring(x, z, turn, 3.05, 2.8, y, y + 0.28, STEEL, METAL)
    glow(x, y + 2.6, z)


def coffer(x, z, half, low, high, power):
    """A shaft up through the ceiling, with the sky at the top."""
    for a, b, c, d in (
        (-half - 0.3, -half, -half - 0.3, half + 0.3),
        (half, half + 0.3, -half - 0.3, half + 0.3),
        (-half, half, -half - 0.3, -half),
        (-half, half, half, half + 0.3),
    ):
        span(x + a, x + b, z + c, z + d, low, high, line=0)
    sky((x - half, high - 0.05, z - half), (2 * half, 0, 0), (0, 0, 2 * half), power)


def head(x, z, y=6.55):
    """The print head of the outer rooms: a thin frame full of nozzles."""
    ring(x, z, 0, 1.95, 1.7, y - 0.1, y + 0.32, DARK, METAL)
    span(x - 1.7, x + 1.7, z - 1.7, z + 1.7, y, y + 0.22, STEEL, METAL, line=2)
    for a in (-1.5, 1.43):
        for b in (-1.5, 1.43):
            span(x + a, x + a + 0.07, z + b, z + b + 0.07, y + 0.22, 9.0, STEEL, METAL, line=0)


def uplight(x, z, nx, nz, power, width=0.8):
    """A small lamp on the floor that washes the wall behind it. (nx, nz) points from the lamp to that wall."""
    warm((x - nz * width / 2, 0.06, z - nx * width / 2), (nz * width, 0, nx * width), (nx * 0.12, 0, nz * 0.12), power)


def column(x, z, height, lit=(), size=0.55):
    box(x, z, 2 * size, 2 * size, 0, height)
    box(x, z, 2 * size + 0.6, 2 * size + 0.6, 0, 0.24, DARK)
    for sx, sz, power in lit:
        warm((x + sx * (size + 0.08) - abs(sz) * 0.4, 0.26, z + sz * (size + 0.08) - abs(sx) * 0.4),
             (abs(sz) * 0.8, 0, abs(sx) * 0.8), (sx * 0.12, 0, sz * 0.12), power)


def reveal(x0, z0, x1, z1, high, power=20):
    """A strip of warm light inside the top of a doorway, so the next door can always be seen."""
    length = math.hypot(x1 - x0, z1 - z0)
    ux, uz = (x1 - x0) / length, (z1 - z0) / length
    inset = 0.15
    warm((x0 + ux * inset - uz * 0.05, high - 0.02, z0 + uz * inset + ux * 0.05),
         (ux * (length - 2 * inset), 0, uz * (length - 2 * inset)), (uz * 0.1, 0, -ux * 0.1), power)


def near_loop(x, z):
    """Distance to the way through, so nothing is put on it."""
    best = 99.0
    for (ax, az), (bx, bz) in zip(LOOP, LOOP[1:] + LOOP[:1]):
        ux, uz = bx - ax, bz - az
        t = min(1, max(0, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)))
        best = min(best, math.hypot(x - ax - t * ux, z - az - t * uz))
    return best


def between(a, c):
    return random.uniform(a, c)


# ---------- the sheet ----------

A = 0.3  # half the thickness of the outer walls, which stand outside the sheet
north_slits = [  # x, half width, bottom, top
    (-29.6, 0.28, 0.9, 6.5), (-23.9, 0.28, 0.9, 6.5), (-18.2, 0.28, 0.9, 6.5),
    (-9.5, 0.22, 1.0, 5.6), (-6.6, 0.22, 1.0, 5.6), (-3.7, 0.22, 1.0, 5.6), (-0.8, 0.22, 1.0, 5.6),
    (2.1, 0.22, 1.0, 5.6), (5.0, 0.22, 1.0, 5.6), (7.9, 0.22, 1.0, 5.6),
    (32.6, 1.0, 2.6, 6.4),
]
zone = "munimji"
wall(WEST - 2 * A, NORTH - A, EAST + 2 * A, NORTH - A, RING,
     [(x - w - WEST + 2 * A, x + w - WEST + 2 * A, a, b) for x, w, a, b in north_slits], line=0)
for x, w, a, b in north_slits:
    sky((x - w, a, NORTH - 2 * A - 0.02), (2 * w, 0, 0), (0, b - a, 0), 11 if w < 0.5 else 8)
zone = "nyaya-setu"
wall(WEST - A, NORTH, WEST - A, SOUTH, RING, [(6.6, 7.2, 0.9, 6.5)], line=0)
sky((WEST - 2 * A - 0.02, 0.9, NORTH + 6.6), (0, 0, 0.6), (0, 5.6, 0), 11)
zone = "parknear"
east_slits = [(-14.6, 0.3, 1.2, 6.5), (18.2, 0.26, 0.8, 6.5), (20.8, 0.26, 0.8, 6.5), (23.4, 0.26, 0.8, 6.5)]
wall(EAST + A, NORTH, EAST + A, SOUTH, RING, [(z - w - NORTH, z + w - NORTH, a, b) for z, w, a, b in east_slits], line=0)
for z, w, a, b in east_slits:
    sky((EAST + 2 * A + 0.02, a, z - w), (0, 0, 2 * w), (0, b - a, 0), 11)
zone = "open-source"
# a long low window at eye height, like a line of history
wall(WEST - 2 * A, SOUTH + A, EAST + 2 * A, SOUTH + A, RING, [(-8.6 - WEST + 2 * A, 8.6 - WEST + 2 * A, 1.15, 1.75)], line=0)
sky((-8.6, 1.15, SOUTH + 2 * A + 0.02), (17.2, 0, 0), (0, 0.6, 0), 12)

# ---------- walls between the rooms ----------

zone = "nyaya-setu"
wall(WEST, -10.0, -12.1, -10.0, RING, [(2.95, 6.75, 0, 4.2)])  # to the round room
reveal(-32.4, -10.0, -28.6, -10.0, 4.2)
wall(-11.8, NORTH, -11.8, -10.3, RING, [(4.7, 10.3, 0, 4.8)])  # to Munimji
reveal(-11.8, -18.6, -11.8, -13.0, 4.8)
zone = "munimji"
wall(11.8, NORTH, 11.8, -10.3, RING, [(3.1, 9.9, 0, 4.8)])  # to the stepwell
reveal(11.8, -20.2, 11.8, -13.4, 4.8)
zone = "line"
wall(12.1, -10.0, EAST, -10.0, RING, [(13.7, 18.3, 0, 4.6)])  # to the drying line
reveal(25.8, -10.0, 30.4, -10.0, 4.6)
bar(12.1, 14.4, EAST, 14.4, 0.6, 6.2, RING, line=1)  # a beam is all that divides the line from ParkNear
zone = "open-source"
wall(11.8, 14.7, 11.8, SOUTH, RING, [(2.4, 9.6, 0, 4.8)])
reveal(11.8, 17.1, 11.8, 24.3, 4.8)
wall(-11.8, 14.7, -11.8, SOUTH, RING, [(2.7, 9.3, 0, 4.8)])
reveal(-11.8, 17.4, -11.8, 24.0, 4.8)
zone = "contact"
wall(WEST, 14.4, -12.1, 14.4, RING, [(17.6, 22.0, 0, 4.2)])  # the way back
reveal(-17.75, 14.4, -13.35, 14.4, 4.2)

# ---------- floors and ceilings ----------

F = dict(col=DARK, m=GROUND, line=0, solid=0)
C = dict(line=0, solid=0)


def skylit(name, extra=()):
    """Ceiling over a stage: a shaft with a head hanging in it."""
    x, _, z, _ = STAGES[name]
    return (x - 2.1, x + 2.1, z - 2.1, z + 2.1)


zone = "start"
slab(-12.1, 12.1, -10.3, 14.7, -0.5, 0, **F)
slab(-12.1, 12.1, -10.3, 14.7, HALL, HALL + 0.6, [(-3, 3, -3.4, 3)], **C)
zone = "about"
slab(WEST, -12.1, -10.3, 14.7, -0.5, 0, **F)
slab(WEST, -12.1, -10.3, 14.7, RING, RING + 0.5, [(-25.3, -21.9, 0.5, 3.9)], **C)
zone = "nyaya-setu"
slab(WEST, -12.1, NORTH, -10.3, -0.5, 0, [(-34.75, -12.7, -22.9, -10.7)], **F)
slab(-34.75, -12.7, -22.9, -10.7, -0.95, -0.30, **{**F, "m": POOL})  # the black water under the bridge
slab(WEST, -12.1, NORTH, -10.3, RING, RING + 0.5, [skylit("nyaya-setu")], **C)
zone = "munimji"
slab(-12.1, 12.1, NORTH, -10.3, -0.5, 0, **F)
slab(-12.1, 12.1, NORTH, -10.3, RING, RING + 0.5, [skylit("munimji")], **C)
zone = "will-it-sink"
STEPS = [  # the stepwell: each square sits off centre in the one before. x0, x1, z0, z1, depth
    (14.3, 34.7, -22.9, -12.2, 0.0),
    (16.1, 34.1, -22.5, -13.1, -0.5),
    (17.9, 33.5, -22.1, -14.0, -1.0),
    (19.7, 32.9, -21.7, -14.9, -1.5),
]
BOTTOM = -2.0
slab(12.1, EAST, NORTH, -10.3, -2.6, 0, [STEPS[0][:4]], **F)
for (x0, x1, z0, z1, _), inner in zip(STEPS, STEPS[1:]):
    slab(x0, x1, z0, z1, -2.6, inner[4], [inner[:4]], DARK, CAST, line=2, solid=0)
slab(*STEPS[-1][:4], -2.6, BOTTOM, **{**F, "m": CAST})
slab(12.1, EAST, NORTH, -10.3, RING, RING + 0.5, [skylit("will-it-sink")], **C)
zone = "line"
slab(12.1, EAST, -10.3, 14.7, -0.5, 0, **F)
slab(12.1, EAST, -10.3, 14.7, RING, RING + 0.5, [(22.4, 24.4, -6.5, 11.0)], **C)
zone = "parknear"
slab(12.1, EAST, 14.7, SOUTH, -0.5, 0, **F)
slab(12.1, EAST, 14.7, SOUTH, RING, RING + 0.5, [skylit("parknear")], **C)
zone = "open-source"
slab(-12.1, 12.1, 14.7, SOUTH, -0.5, 0, **F)
slab(-12.1, 12.1, 14.7, SOUTH, RING, RING + 0.5, [skylit("open-source")], **C)
zone = "contact"
slab(WEST, -12.1, 14.7, SOUTH, -0.5, 0, **F)
slab(WEST, -12.1, 14.7, SOUTH, RING, RING + 0.5, [skylit("contact")], **C)
TURN = 17.0  # how far the car park has slipped off the grid
for name, turn in (("nyaya-setu", None), ("munimji", 0), ("will-it-sink", None), ("parknear", TURN), ("open-source", 0), ("contact", 0)):
    zone = name
    x, _, z, _ = STAGES[name]
    coffer(x, z, 2.1, RING + 0.5, 9.2, 4.2)
    head(x, z)
    stage(name, turn)

# ---------- 1. the press hall ----------

zone = "start"
stage("start", 0)
north_holes = [(5.75, 6.35, 1.1, 6.6), (17.85, 18.45, 1.1, 6.6)]
wall(-12.1, -10.0, 12.1, -10.0, HALL, north_holes)
high = [(z, z + 1.5, 8.3, 10.3) for z in (2.0, 7.2, 15.2)]  # windows over the lower roofs
wall(-11.8, -9.7, -11.8, 9.6, HALL, [(9.9, 13.9, 0, 3.4), *high])
wall(-7.0, 14.4, 12.1, 14.4, HALL)
wall(-12.1, 14.4, -7.0, 14.4, RING)
wall(-11.8, 9.6, -7.0, 14.4, HALL, [(1.35, 5.45, 0, 4.4)])  # the cut corner, where the loop comes home
reveal(-10.85, 10.55, -7.95, 13.45, 4.4)
wall(11.8, -9.7, 11.8, 14.1, HALL, [(5.2, 19.4, 0, 5.6), *high])
for z in (-0.1, 4.7):
    box(11.8, z, 0.9, 0.9, 0, 5.6)
reveal(11.8, -4.4, 11.8, 9.6, 5.6, 12)
# the backlit monolith
span(-4.1, 4.1, -8.75, -8.3, 0.5, 8.4, BLACK, METAL)
for x, y, w, h, k in ((-3.7, 0.8, 7.4, 0.16, 46), (-3.7, 8.0, 7.4, 0.16, 30), (-3.85, 0.9, 0.16, 7.0, 38), (3.69, 0.9, 0.16, 7.0, 38)):
    warm((x, y, -9.0), (w, 0, 0), (0, h, 0), k)
# columns and beams
for z, k in ((-6.9, 170), (-1.7, 120), (4.6, 46)):
    for x in (-6.6, 6.6):
        s = 1 if x < 0 else -1
        column(x, z, 10.1, [(s, 0, k)])
    if z == -1.7:
        span(-11.5, -3.1, z - 0.4, z + 0.4, 10.1, HALL)
        span(3.1, 11.5, z - 0.4, z + 0.4, 10.1, HALL)
    else:
        span(-11.5, 11.5, z - 0.4, z + 0.4, 10.1, HALL)
# skylight shaft
for a, b, c, d in ((-3.4, -3, -3.8, 3.4), (3, 3.4, -3.8, 3.4), (-3.4, 3.4, -3.8, -3.4), (-3.4, 3.4, 3, 3.4)):
    span(a, b, c, d, HALL + 0.6, 13.6, line=0)
sky((-3, 13.5, -3.4), (6, 0, 0), (0, 0, 6.4), 5.2)
for x, side in ((-11.8, -1), (11.8, 1)):
    for a, b, low, top in high:
        sky((x + side * 0.32, low, -9.7 + a), (0, 0, b - a), (0, top - low, 0), 13)
# type cases along the south wall, some drawers left open, paper on top
for x0 in (-5.7, 2.0, 6.1):  # the gap in between is where the ride starts
    span(x0, x0 + 3.6, 13.1, 14.1, 0, 2.4, STEEL, METAL)
    for r in range(5):
        for k in range(2):
            o = random.choice((0, 0, 0, 0, 0.05, 0.22, 0.4))
            span(x0 + 0.1 + k * 1.72, x0 + 1.78 + k * 1.72, 13.02 - o, 13.1, 0.16 + r * 0.44, 0.54 + r * 0.44, WOOD, TIMBER, line=0)
    for k in range(3):
        span(x0 + 0.2 + k * 1.1, x0 + 1.1 + k * 1.1, 13.3, 13.95, 2.4, 2.4 + between(0.12, 0.5), PAPER, SHEET, line=0)
# a bench with paper on the west side
span(-11.5, -10.2, -8.6, -1.2, 0, 0.5)
span(-10.2, -10.0, -8.6, -1.2, 0, 0.78, DARK)
warm((-10.32, 0.53, -8.2), (0, 0, 6.6), (0.1, 0, 0), 34)
for z in (-7.6, -5.4, -3.2):
    span(-11.3, -10.5, z, z + 1.2, 0.5, 0.5 + between(0.25, 0.9), PAPER, SHEET, line=0)
# lamps for the corners, so nobody walks into the dark
for x, z, nx, nz in ((-8.9, -9.35, 0, -1), (8.9, -9.35, 0, -1), (11.1, -7.2, 1, 0), (11.1, 11.9, 1, 0), (-11.1, 6.6, -1, 0), (0.1, 13.75, 0, 1)):
    uplight(x, z, nx, nz, 85)
# the robot's plinth
box(5.0, -2.9, 2.0, 2.0, 0, 0.18, DARK, line=2)

# ---------- 2. the round room ----------

zone = "about"
CX, CZ, R = -23.6, 2.2, 8.8
door_e, door_n = math.degrees(math.asin(2.0 / R)), -125.0
half_n = 12.4
arc(CX, CZ, R, door_e, 360 + door_n - half_n, 34, 0.5, 0, RING, m=STENCIL)
arc(CX, CZ, R, 360 + door_n + half_n, 360 - door_e, 16, 0.5, 0, RING, m=STENCIL)
arc(CX, CZ, R, -door_e, door_e, 4, 0.5, 3.4, RING, m=STENCIL)
arc(CX, CZ, R, 360 + door_n - half_n, 360 + door_n + half_n, 4, 0.5, 4.0, RING, m=STENCIL)
glow(CX, 3.4, CZ)
arc(CX, CZ, 3.55, 0, 360, 48, 0.24, 0, 0.28, STEEL, METAL, line=2)  # a round tray
arc(CX, CZ, 6.75, 14, 346, 60, 0.14, 0, 0.16, DARK, PLAIN)  # the kerb around the city, open towards the door
for a in range(0, 360, 30):  # lamps in the floor, before the lights go out
    if a in (0, 240):
        continue
    t = math.radians(a)
    px, pz = CX + 8.1 * math.cos(t), CZ + 8.1 * math.sin(t)
    warm((px - 0.3 * math.sin(t), 0.05, pz + 0.3 * math.cos(t)), (0.6 * math.sin(t), 0, -0.6 * math.cos(t)),
         (0.12 * math.cos(t), 0, 0.12 * math.sin(t)), 90)
# an eye in the roof
for a, b, c, d in ((-25.6, -25.3, 0.2, 4.2), (-21.9, -21.6, 0.2, 4.2), (-25.3, -21.9, 0.2, 0.5), (-25.3, -21.9, 3.9, 4.2)):
    span(a, b, c, d, RING + 0.5, 9.6, line=0)
sky((-25.3, 9.5, 0.5), (3.4, 0, 0), (0, 0, 3.4), 3.0)
# the low tunnel to the hall, and the passage to the north
wall(-15.6, -0.1, -12.1, -0.1, RING, col=DARK)
wall(-15.6, 4.5, -12.1, 4.5, RING, col=DARK)
span(-15.4, -12.1, 0.2, 4.2, 3.4, 3.8, DARK)
warm((-14.9, 0.05, 0.24), (2.4, 0, 0), (0, 0, 0.08), 30)
warm((-14.9, 0.05, 4.08), (2.4, 0, 0), (0, 0, 0.08), 30)
wall(-25.6, -9.7, -25.6, -6.2, RING)
wall(WEST, -2.6, -32.0, -2.6, RING)
uplight(-34.4, -9.2, 0, -1, 60)
uplight(-26.3, -9.2, 0, -1, 60)
uplight(-34.95, -6.4, -1, 0, 90)
# the way back to the hall
zone = "contact"
wall(-19.6, 10.0, -19.6, 14.1, RING)
wall(-19.2, 9.9, -12.1, 9.9, RING)
uplight(-19.0, 13.4, -1, 0, 70)
warm((-18.7, 0.05, 10.24), (6.2, 0, 0), (0, 0, 0.08), 26)
span(-19.3, -12.1, 10.2, 14.1, 4.6, 5.0, DARK, line=0)  # a low roof, so the hall feels tall when you come out
box(-10.96, 13.56, 7.4, 3.8, 4.6, 5.0, DARK, yaw=-45, line=0)

# ---------- 3. Nyaya Setu: two squares held level by a bridge ----------

zone = "nyaya-setu"
P, Q = (-31.0, -13.6), (-16.0, -15.9)
tilt = math.degrees(math.atan2(P[1] - Q[1], Q[0] - P[0]))
box(*P, 5.4, 5.4, -0.32, 0, m=GROUND, col=DARK, yaw=tilt, line=2, solid=0)
box(*Q, 5.4, 5.4, -0.32, 0, m=GROUND, col=DARK, yaw=tilt, line=2, solid=0)
bar(*P, *Q, 2.3, -0.12, 0, DARK, GROUND, line=2, solid=0)
c, s = math.cos(math.radians(tilt)), math.sin(math.radians(tilt))
for t in (-3.2, 0, 3.2):  # piers
    box((P[0] + Q[0]) / 2 + t * c, (P[1] + Q[1]) / 2 - t * s, 0.35, 1.5, -0.32, -0.12, DARK, yaw=tilt, solid=0, line=0)
for side in (-1, 1):  # light under the bridge
    ox, oz = side * 1.0 * s, side * 1.0 * c
    warm(((P[0] + Q[0]) / 2 - 4.4 * c + ox, -0.14, (P[1] + Q[1]) / 2 + 4.4 * s + oz), (8.8 * c, 0, -8.8 * s), (0.08 * s, 0, 0.08 * c), 26)
span(-33.6, -32.4, -13.3, -10.3, -0.32, 0, DARK, GROUND, line=0, solid=0)
span(-32.8, -28.4, -11.6, -10.3, -0.32, 0, DARK, GROUND, line=0, solid=0)  # the step in from the door
span(-14.2, -12.1, -18.9, -12.8, -0.32, 0, DARK, GROUND, line=0, solid=0)
for i in range(3):  # the public gallery, against the west wall
    span(WEST, -33.4 - i * 0.6, -22.4, -17.2, 0.42 * i - (0.32 if i == 0 else 0), 0.42 * (i + 1))
for x in (-27.0, -20.8):
    uplight(x, -22.75, 0, -1, 120)
uplight(-13.1, -21.6, 1, 0, 90)
for x in (-25.4, -18.6):
    uplight(x, -10.62, 0, 1, 80)
for i in range(3):  # and a thin one under the edge of every seat
    warm((-33.38 - i * 0.6, 0.42 * (i + 1) - 0.09, -22.2), (0, 0, 4.8), (0, 0.05, 0), 22)

# ---------- 4. Munimji: ribs that open like a fan, over a market lane ----------

zone = "munimji"
RIBS = []
for i in range(9):
    north, south = -10.95 + i * 2.9, -8.6 + i * 2.15
    if north > 11.2:
        break
    RIBS.append((north, south))
    low = 5.75
    bar(north, NORTH, south, -10.3, 0.34, low, RING, line=2)
    bar(north, NORTH, north + (south - north) * 0.07, NORTH + 0.9, 0.34, 0, low)  # the pier under its north end
    bar(south - (south - north) * 0.045, -10.9, south, -10.3, 0.34, 0, low)
for i in range(0, len(RIBS) - 1):  # counters and crates between the piers
    x = (RIBS[i][0] + RIBS[i + 1][0]) / 2
    if i in (0, 2, 3, 5, 6):
        span(x - 1.0, x + 1.0, NORTH + 0.05, NORTH + 0.75, 0, 0.78, WOOD, TIMBER)
    if i in (0, 3, 6):
        span(x - 0.7, x - 0.05, NORTH + 0.1, NORTH + 0.65, 0.78, 0.78 + between(0.2, 0.5), PAPER, SHEET, line=0)
    if i in (2, 5):
        span(x + 0.1, x + 0.8, NORTH + 0.1, NORTH + 0.65, 0.78, 1.15, WOOD, TIMBER, line=0)
for i in (1, 3, 5, 7):
    if i < len(RIBS):
        uplight(RIBS[i][1] + 1.0, -10.62, 0, 1, 80)
for x in (-8.0, 9.2):
    uplight(x, NORTH + 1.0, 0, -1, 90)

# ---------- 5. Will It Sink: a stepwell that fills ----------

zone = "will-it-sink"
for x in (18.6, 24.4, 28.6):  # spouts
    span(x - 0.55, x + 0.55, NORTH, NORTH + 0.75, 2.5, 2.7, DARK, CAST)
    span(x - 0.55, x - 0.4, NORTH, NORTH + 0.75, 2.7, 2.95, DARK, CAST, line=0)
    span(x + 0.4, x + 0.55, NORTH, NORTH + 0.75, 2.7, 2.95, DARK, CAST, line=0)
for i, (x0, x1, z0, z1, y) in enumerate(STEPS[1:]):  # a thin lamp under each nosing, on the sides you come down
    warm((x0 - 0.02, y + 0.42, z0 + 1), (0, 0, z1 - z0 - 2), (-0.05, 0, 0), 14)
    warm((x0 + 1, y + 0.42, z1 + 0.02), (x1 - x0 - 2, 0, 0), (0, 0, 0.05), 14)
for k in range(8):  # narrow stairs for feet
    top = -0.25 * (k + 1)
    if k % 2 == 0:
        step = STEPS[k // 2]
        span(step[0], step[0] + 0.55, -17.4, -15.4, -2.6, step[4] - 0.25, DARK, line=0, solid=0)
uplight(13.0, -11.0, -1, 0, 80)
uplight(33.9, -11.0, 0, 1, 90)
uplight(24.0, -11.0, 0, 1, 70)
uplight(34.95, -20.6, 1, 0, 70)
uplight(12.75, -21.9, -1, 0, 60)

# ---------- 6. the drying line: a bowed wall with posters in front ----------

zone = "line"
LX, LZ, LR = 9.0, 2.2, 23.2
arc(LX, LZ, LR, -25, 25, 24, 0.4, 0, 6.2)
wall(30.1, -7.6, 30.9, -9.7, RING)  # nobody needs to see behind it
wall(30.0, 11.9, EAST, 14.4, RING)
arc(LX, LZ, LR - 1.1, -23.5, 23.5, 24, 0.5, 0, 0.12, DARK, PLAIN, solid=0)  # a kerb with the lamps in it
for i in range(12):
    t = math.radians(-22 + i * 4)
    px, pz = LX + (LR - 0.95) * math.cos(t), LZ + (LR - 0.95) * math.sin(t)
    warm((px + 0.55 * math.sin(t), 0.14, pz - 0.55 * math.cos(t)), (-1.1 * math.sin(t), 0, 1.1 * math.cos(t)),
         (0.1 * math.cos(t), 0, 0.1 * math.sin(t)), 40)
for t in (-24, 24):  # posts for the line
    a = math.radians(t)
    box(LX + (LR - 0.9) * math.cos(a), LZ + (LR - 0.9) * math.sin(a), 0.1, 0.1, 0, 4.5, STEEL, METAL, line=0)
for a, b, c, d in ((22.1, 22.4, -6.8, 11.3), (24.4, 24.7, -6.8, 11.3), (22.4, 24.4, -6.8, -6.5), (22.4, 24.4, 11.0, 11.3)):
    span(a, b, c, d, RING + 0.5, 9.4, line=0)
sky((22.4, 9.3, -6.5), (2, 0, 0), (0, 0, 17.5), 4.6)
for z in (-7.4, 11.8):  # flat files, with prints in them
    span(12.3, 13.7, z - 1.4, z + 1.4, 0, 1.0, STEEL, METAL)
    span(12.45, 13.5, z - 1.2, z + 1.0, 1.0, 1.0 + between(0.1, 0.3), PAPER, SHEET, line=0)
span(16.6, 18.0, 0.4, 3.8, 0, 0.82, WOOD, TIMBER)  # a table to look at proofs
span(16.8, 17.8, 0.7, 2.1, 0.82, 0.9, PAPER, SHEET, line=0)
span(17.05, 17.55, 0.5, 3.7, 3.0, 3.1, STEEL, METAL, line=0)  # with a long lamp hanging over it
warm((17.1, 2.99, 0.6), (0.4, 0, 0), (0, 0, 3.0), 46)
for z in (0.9, 3.3):
    span(17.285, 17.315, z, z + 0.03, 3.1, RING, STEEL, METAL, line=0)
uplight(15.0, -9.35, 0, -1, 85)
uplight(21.6, -9.35, 0, -1, 85)

# ---------- 7. ParkNear: a car park that has slipped off the grid ----------

zone = "parknear"
sx, _, sz, _ = STAGES["parknear"]
GAP = 3.9
c, s = math.cos(math.radians(TURN)), math.sin(math.radians(TURN))
for i in range(-5, 6):
    for j in range(-5, 6):
        u, v = i * GAP, j * GAP
        x, z = sx + u * c + v * s, sz - u * s + v * c
        if not (12.9 < x < 34.6 and 11.4 < z < 26.0) or max(abs(i), abs(j)) < 1 or near_loop(x, z) < 1.5:
            continue
        if max(abs(i), abs(j)) == 1 and abs(i) != abs(j):
            continue  # only the corners of the tray
        if x < 21.8 and z < 18.4 or (x > 29 and z < 15.2):
            continue  # keep the view open
        box(x, z, 0.56, 0.56, 0, RING, yaw=TURN)
        box(x, z, 0.6, 0.6, 0, 1.1, (0.55, 0.44, 0.06), PLAIN, yaw=TURN, line=0, solid=0)
for z in (17.0, 19.5, 22.1, 24.7):
    uplight(EAST - 0.4, z, 1, 0, 70)
uplight(18.0, SOUTH - 0.4, 0, 1, 90)
uplight(27.5, SOUTH - 0.4, 0, 1, 90)
uplight(33.2, SOUTH - 0.4, 0, 1, 70)
uplight(12.6, 15.8, -1, 0, 70)
uplight(31.9, 13.55, 0.42, -0.91, 80)

# ---------- 8. Open source: the way forks around the stage and merges again ----------

zone = "open-source"
OX, _, OZ, _ = STAGES["open-source"]
for side in (-1, 1):  # two low wedges, pointing east and west
    tip, wide, back = OX + side * 8.6, 2.5, OX + side * 4.3
    bar(tip, OZ, back, OZ - wide, 0.32, 0, 0.95, line=2)
    bar(tip, OZ, back, OZ + wide, 0.32, 0, 0.95, line=2)
    warm((back + side * 0.4, 0.05, OZ - 1.7), (0, 0, 3.4), (side * 0.12, 0, 0), 30)
for x in (-9.6, -4.8, 0.0, 4.8, 9.6):
    uplight(x, 15.1, 0, -1, 80)
for x in (-10.5, 10.5):
    uplight(x, SOUTH - 0.4, 0, 1, 65)

# ---------- 9. Contact: a niche that turns you round ----------

zone = "contact"
KX, _, KZ, _ = STAGES["contact"]
arc(KX, KZ, 5.75, 96, 264, 26, 0.4, 0, 6.4)
for i in range(9):
    t = math.radians(104 + i * 19)
    px, pz = KX + 5.3 * math.cos(t), KZ + 5.3 * math.sin(t)
    warm((px + 0.4 * math.sin(t), 0.05, pz - 0.4 * math.cos(t)), (-0.8 * math.sin(t), 0, 0.8 * math.cos(t)),
         (0.12 * math.cos(t), 0, 0.12 * math.sin(t)), 70)
uplight(-12.5, 25.6, 1, 0, 80)
uplight(-12.5, 15.6, 1, 0, 80)
uplight(-20.9, 15.1, 0, -1, 70)
uplight(-19.6, SOUTH - 0.4, 0, 1, 70)
