"""The print room, as boxes and light panels. bake.py traces it, and room.json hands it to the page."""

import random

random.seed(4)  # the same drawers and paper stacks every time
CONCRETE = (0.40, 0.385, 0.37)
STEEL = (0.07, 0.075, 0.085)
PAPER = (0.80, 0.78, 0.73)
WOOD = (0.34, 0.19, 0.105)
DARK_CONCRETE = (0.20, 0.198, 0.20)
BLACK_STEEL = (0.075, 0.077, 0.082)
BOXES = []


# material: 0 concrete, 1 steel, 2 paper, 3 wood, 4 floor, 10+ a hanging print
def box(x0, x1, y0, y1, z0, z1, col=CONCRETE, m=0, hero=0):
    BOXES.append([x0, x1, y0, y1, z0, z1, *col, m, hero])


def between(a, c):
    return random.uniform(a, c)


box(-13, 13, -0.5, 0, -14, 16, DARK_CONCRETE, 4)  # floor, always index 0
box(-13, -12, 0, 10, -14, 16)
box(12, 13, 0, 10, -14, 16)
box(-13, 13, 0, 10, 15, 16)
# ceiling with the skylight opening and its shaft
box(-13, -3, 10, 10.6, -14, 16)
box(3, 13, 10, 10.6, -14, 16)
box(-3, 3, 10, 10.6, -14, -3.4)
box(-3, 3, 10, 10.6, 3, 16)
box(-3.4, -3, 10.6, 13, -3.8, 3.4)
box(3, 3.4, 10.6, 13, -3.8, 3.4)
box(-3.4, 3.4, 10.6, 13, -3.8, -3.4)
box(-3.4, 3.4, 10.6, 13, 3, 3.4)
# back wall: two tall slits either side of a backlit monolith
xs = [-13, -6.35, -5.75, 5.75, 6.35, 13]
for i in range(0, 6, 2):
    box(xs[i], xs[i + 1], 0, 10, -13.7, -13)
for i in (1, 3):
    box(xs[i], xs[i + 1], 0, 1.1, -13.7, -13)
    box(xs[i], xs[i + 1], 8.9, 10, -13.7, -13)
box(-4.1, 4.1, 0.5, 8.2, -12.5, -12.05, BLACK_STEEL)
# columns, plinths, beams
for z in (-9, -3.6, 3.4):
    for x in (-6.4, 6.4):
        box(x - 0.55, x + 0.55, 0, 9.1, z - 0.55, z + 0.55)
        box(x - 0.85, x + 0.85, 0, 0.24, z - 0.85, z + 0.85, DARK_CONCRETE)
    if z == -3.6:
        box(-12, -3.1, 9.1, 10, z - 0.4, z + 0.4)
        box(3.1, 12, 9.1, 10, z - 0.4, z + 0.4)
    else:
        box(-12, 12, 9.1, 10, z - 0.4, z + 0.4)
for x in (-9.4, 9.4):
    box(x - 0.18, x + 0.18, 9.5, 10, -13, 15, DARK_CONCRETE)
# mezzanine on the right, with a rail
box(7.6, 12, 4.7, 5.15, -13, 9)
box(7.5, 7.62, 5.15, 5.25, -13, 9, STEEL, 1)
box(7.5, 7.57, 6.1, 6.17, -13, 9, STEEL, 1)
box(7.5, 7.55, 5.62, 5.66, -13, 9, STEEL, 1)
for i in range(12):
    z = -12.6 + i * 1.9
    box(7.51, 7.57, 5.25, 6.1, z, z + 0.06, STEEL, 1)
box(9.6, 11.6, 5.15, 6.9, -8, -4.6, DARK_CONCRETE)
box(9.8, 11.4, 5.15, 6.2, -1, 1.4, WOOD, 3)
# type-case cabinets under it, some drawers left open, paper on top
for z0 in (-11.6, -7.4, -2.0, 2.2):
    box(10.7, 12, 0, 2.9, z0, z0 + 3.4, STEEL, 1)
    for r in range(6):
        for k in range(2):
            o = random.choice((0, 0, 0, 0, 0.05, 0.22, 0.4))
            box(
                10.62 - o,
                10.7,
                0.18 + r * 0.44,
                0.56 + r * 0.44,
                z0 + 0.1 + k * 1.62,
                z0 + 1.68 + k * 1.62,
                WOOD,
                3,
            )
    for k in range(3):
        box(11, 11.7, 2.9, 2.9 + between(0.12, 0.5), z0 + 0.2 + k * 1.05, z0 + 1 + k * 1.05, PAPER, 2)
# left: broad steps, a long bench with paper stacks
for i in range(6):
    box(-12, -9.0, 0.2 * i, 0.2 * (i + 1), -13, -5.0 - 0.5 * i)
box(-12, -10.5, 0, 0.5, -3, 8.5)
box(-10.5, -10.3, 0, 0.78, -3, 8.5, DARK_CONCRETE)
for z in (-1.8, 0.2, 1.9, 4.6):
    box(-11.7, -10.8, 0.5, 0.5 + between(0.25, 0.9), z, z + 1.2, PAPER, 2)
# drying lines and prints
n = 0
for z, y, x0, k in ((-1.1, 6.35, -11.5, 4), (1.0, 6.95, -11.2, 3), (-6.3, 6.35, -11.4, 4)):
    box(-12, -5.6, y, y + 0.025, z - 0.012, z + 0.012, STEEL, 1)
    for i in range(k):
        x = x0 + i * 1.46 + between(-0.1, 0.1)
        h = 1.72
        box(x, x + 1.15, y - 0.03 - h, y - 0.03, z - 0.012, z + 0.012, PAPER, 10 + n % 8)
        n += 1
# crates near the camera
box(-9.6, -7.9, 0, 1.1, 6.6, 8.2, WOOD, 3)
box(-9.3, -8.2, 1.1, 1.9, 6.9, 8.0, WOOD, 3)
box(8.2, 9.6, 0, 0.9, 6.8, 8.4, WOOD, 3)
box(8.4, 9.4, 0.9, 1.35, 7, 8.1, PAPER, 2)


# ink tray: a low double rim, the ink itself is the floor plane
def ring(o, i, y0, y1, col, m=1, hero=1):
    box(-o, o, y0, y1, i, o, col, m, hero)
    box(-o, o, y0, y1, -o, -i, col, m, hero)
    box(-o, -i, y0, y1, -i, i, col, m, hero)
    box(i, o, y0, y1, -i, i, col, m, hero)


ring(3.55, 3.05, 0, 0.13, DARK_CONCRETE, 0)
ring(3.05, 2.8, 0, 0.30, STEEL)
# print head, hung in the skylight
box(-1.75, 1.75, 6.55, 7.45, -1.75, 1.75, STEEL, 1, 1)
ring(2.05, 1.75, 6.38, 6.82, DARK_CONCRETE, 1)
box(-1.1, 1.1, 7.45, 7.8, -1.1, 1.1, DARK_CONCRETE, 1, 1)
box(-2.6, 2.6, 7.8, 7.98, -0.16, 0.16, STEEL, 1, 1)
box(-0.16, 0.16, 7.8, 7.98, -2.6, 2.6, STEEL, 1, 1)
for x in (-1.6, 1.53):
    for z in (-1.6, 1.53):
        box(x, x + 0.07, 7.45, 13, z, z + 0.07, STEEL, 1)
# lights: corner, edge, edge, rgb, group (0 the room, 1 the sculpture)
LAMPS = []


def lamp(o, e, f, c, g=0):
    LAMPS.append([*o, *e, *f, *c, g])


sky = (3.4, 4.9, 7.6)
warm = (1, 0.385, 0.105)
warm_light = lambda k: tuple(k * v for v in warm)
lamp((-3, 12.9, -3.4), (6, 0, 0), (0, 0, 6.4), sky)
for x in (-6.35, 5.75):
    lamp((x, 1.1, -13.72), (0, 7.8, 0), (0.6, 0, 0), (5, 7.6, 12.5))
lamp((-3.7, 0.8, -12.78), (7.4, 0, 0), (0, 0.16, 0), warm_light(46))
lamp((-3.7, 7.8, -12.78), (7.4, 0, 0), (0, 0.16, 0), warm_light(30))  # halo behind the monolith
lamp((-3.85, 0.9, -12.78), (0, 6.9, 0), (0.16, 0, 0), warm_light(38))
lamp((3.69, 0.9, -12.78), (0, 6.9, 0), (0.16, 0, 0), warm_light(38))
for z0, z1 in ((-2.8, 2.4), (3.4, 8.3)):
    lamp((-10.62, 0.53, z0), (0, 0, z1 - z0), (0.1, 0, 0), warm_light(34))  # behind the bench curb
for z in (-10.6, -6.4, -1.0, 3.2):
    lamp((9.7, 4.68, z), (0.8, 0, 0), (0, 0, 1.1), warm_light(26))  # under the mezzanine
lamp((11.7, 5.18, -12), (0, 0, 3.2), (-0.14, 0, 0), warm_light(60))
for x in (-6.4, 6.4):  # uplights on the plinths
    s = 1 if x < 0 else -1
    lamp((x + s * 0.62, 0.26, -9.4), (0, 0, 0.8), (s * 0.12, 0, 0), warm_light(170))
    lamp((x + s * 0.62, 0.26, -4.0), (0, 0, 0.8), (s * 0.12, 0, 0), warm_light(120))
    lamp((x + s * 0.62, 0.26, 3.0), (0, 0, 0.8), (s * 0.12, 0, 0), warm_light(38))
a = 1.0
y = 2.6
g = (5, 5, 5)
for o, e, f in (
    ((-a, y - a, -a), (0, 0, 2 * a), (0, 2 * a, 0)),
    ((a, y - a, -a), (0, 2 * a, 0), (0, 0, 2 * a)),
    ((-a, y - a, -a), (0, 2 * a, 0), (2 * a, 0, 0)),
    ((-a, y - a, a), (2 * a, 0, 0), (0, 2 * a, 0)),
    ((-a, y - a, -a), (2 * a, 0, 0), (0, 0, 2 * a)),
    ((-a, y + a, -a), (0, 0, 2 * a), (2 * a, 0, 0)),
):
    lamp(o, e, f, g, 1)
lamp((-1.6, 6.36, -1.6), (3.2, 0, 0), (0, 0, 3.2), (2.2, 2.2, 2.2), 1)
