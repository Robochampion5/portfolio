// The body of the visitor: it runs, jumps, climbs and swims, and walls and sculptures stop it. Only how it moves. What you see
// of it is in scene/character.js.
import { CAR, carAt, GATES } from './flood.js';
import { withoutGaps } from './gaps.js';
import { withGlass } from './glass.js';
import { rooms } from './rooms.js';
import { clamp, ease, lerp, ROUND, smooth, TANK, uniforms } from './scene/shared.js';

const EYE = 1.65; // metres from the floor to a camera that looks through someone's eyes
const TICK = 1 / 100; // seconds: a longer frame is cut into pieces, so that a jump is the same on every screen

/* the body, in metres */
const BODY = 0.42; // the distance it keeps from a sculpture
const WIDE = 0.3; // its radius
const TALL = 1.6;
const CHIN = 1.12; // from the feet. That is where the water is while he floats
const SOLE = 0.14; // how far from the middle something can be and still hold him up

/* on the ground, in metres and seconds */
const PACE = 3.3;
const RUN = 6;
const START = 27; // speeding up
const STOP = 36; // slowing down, once you let go
const SWERVE = 50; // and to turn round
const BEND = [15, 9.5]; // radians per second he can turn, walking and running
const ABOUT = 2.2; // radians. A sharper turn than that means stopping first
const TIGHT = 0.06; // metres that he fits in where there is too little room
const RUB = 0.06; // seconds that he remembers a wall he touched
const HEAD_ON = 0.12; // the sine of the angle from which on a wall simply stops him

/* steps and ledges, from the feet */
const LOW = 0.3; // he just walks up
const HOP = 0.58; // he takes it in his stride
const REACH = 1.42; // the highest edge he can hold on to

/* in the air */
const LEAP = 6.45; // metres per second
const UP = 17; // gravity on the way up, while you hold the key
const CUT = 2.8; // so much stronger once you let go
const HANG = 0.55; // weaker around the top
const DOWN = 1.5; // and stronger on the way down
const MOST = 14; // metres per second
const STEER = 10; // metres per second, every second
const LATE = 0.1; // seconds after the edge in which he can still jump
const EARLY = 0.13; // seconds before he lands in which you can already ask for it

/* in the water */
const AFLOAT = CHIN; // metres of water that lift him off his feet
const SWIM = 2.3;
const CRAWL = 3.5; // with Shift
const DIP = -0.55; // radians. Look down further than that, and he dives from the surface

/* the inner faces of the outer walls. Whatever happens, he does not leave the building */
const HOUSE = { x0: -35.35, x1: 35.35, z0: -23.3, z1: 26.7 };

const TURN = 1.75; // radians per second, for the view
const NECK = 1.2; // radians you can look up and down
const HAND = 45; // how quickly the view follows the mouse. It hides that a mouse and a screen never tick alike
const rad = Math.PI / 180;

const KEYS = {
  w: 'forward',
  arrowup: 'forward',
  s: 'back',
  arrowdown: 'back',
  a: 'aside-left',
  arrowleft: 'left',
  d: 'aside-right',
  arrowright: 'right',
};
/* the same four keys on keyboards where other letters are printed on them */
const PLACES = { KeyW: 'forward', KeyA: 'aside-left', KeyS: 'back', KeyD: 'aside-right' };
/* these mean something else until you are on foot */
const MORE = { ' ': 'jump', c: 'dive', shift: 'hurry' };
const nameOf = (e, onFoot = true) => {
  const key = e.key?.toLowerCase();
  return PLACES[e.code] ?? KEYS[key] ?? (onFoot ? MORE[key] : undefined);
};
export const isWalkingKey = (e, onFoot = false) =>
  !e.metaKey && !e.ctrlKey && !e.altKey && nameOf(e, onFoot) !== undefined;

const short = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle)); // the short way round

/*
  Where nobody can go: the invisible boxes that hold the beads, the robot, the city, and the prints on the line.
    box   x, z, half its width, and its turn
    disc  x, z, radius
    ring  x, z, from and to in metres, and the angles between which it is closed
*/
const SPACES = [
  ...rooms
    .filter(({ shape }) => shape !== null)
    .map(({ id, stage: [x, , z] }) =>
      id === 'about'
        ? { id, disc: [x, z, 3.5] }
        : { id, box: [x, z, 3.05, id === 'parknear' ? 17 * rad : 0] },
    ),
  { disc: [5, -2.9, 1.2] },
  { ring: [ROUND.x, ROUND.z, 0, 6.85, 15.5, 344.5] },
  { ring: [9, 2.2, 21.75, 23.4, -25, 25] },
];

const car = SPACES.find(({ id }) => id === 'will-it-sink');

/* the way out of a space, for a body at x, z: [x, z] in metres, or null when they do not touch */
function outOf({ box, disc, ring }, x, z, body = BODY) {
  if (box) {
    const [cx, cz, half, turn] = box;
    const [c, s, dx, dz] = [Math.cos(turn), Math.sin(turn), x - cx, z - cz];
    const [u, w] = [dx * c - dz * s, dx * s + dz * c];
    const [ou, ow] = [u - clamp(u, -half, half), w - clamp(w, -half, half)];
    const far = Math.hypot(ou, ow);
    if (far >= body) return null;
    let push;
    if (far > 1e-6) push = [(ou / far) * (body - far), (ow / far) * (body - far)];
    else if (half - Math.abs(u) < half - Math.abs(w)) push = [Math.sign(u) * (half - Math.abs(u) + body), 0];
    else push = [0, (Math.sign(w) || 1) * (half - Math.abs(w) + body)];
    return [push[0] * c + push[1] * s, -push[0] * s + push[1] * c];
  }
  const [cx, cz, ...rest] = disc ?? ring;
  const [dx, dz] = [x - cx, z - cz];
  const far = Math.hypot(dx, dz) || 1e-6;
  if (disc) return far < rest[0] + body ? [dx, dz].map((v) => (v / far) * (rest[0] + body - far)) : null;
  const [from, to, first, last] = rest;
  if (far <= from - body || far >= to + body) return null;
  const middle = (first + last) / 2;
  const half = ((last - first) / 2) * rad;
  const off = short(Math.atan2(dz, dx) - middle * rad); // from the middle of the closed part
  const beside = (Math.abs(off) - half) * far; // metres past its end
  if (beside >= body) return null;
  const [inwards, outwards] = [far - from + body, to + body - far];
  const along = body - beside;
  if (along < Math.min(inwards, outwards)) {
    const side = Math.sign(off) || 1;
    return [(-dz / far) * side * along, (dx / far) * side * along];
  }
  return inwards < outwards
    ? [(-dx / far) * inwards, (-dz / far) * inwards]
    : [(dx / far) * outwards, (dz / far) * outwards];
}

export function createWalk(boxes) {
  const all = withoutGaps(withGlass(boxes), WIDE * 2 - 0.04).map(
    ([cx, cz, hx, hz, y0, y1, yaw, , , , , , solid]) => ({
      ...{ cx, cz, hx, hz, y0, y1 },
      c: Math.cos(yaw),
      s: Math.sin(yaw),
      reach: Math.hypot(hx, hz),
      solid: solid === 1 || y0 < -0.2, // the ground is one too, for someone who stands lower down
    }),
  );
  /* the glass doors of the stepwell are walls too, while they are shut */
  const gates = GATES.map(({ x, z, half, high, out: [ox] }) => ({
    cx: x,
    cz: z,
    hx: ox ? 0.12 : half,
    hz: ox ? half : 0.12,
    y0: 0,
    y1: high,
    c: 1,
    s: 0,
    reach: Math.hypot(half, 0.12),
    solid: true,
  }));
  /* most of the building is far away. This is what is around him */
  const AROUND = 3.5;
  const close = { x: 1e9, z: 1e9, list: [] };
  function around(x, z) {
    if (Math.abs(x - close.x) > 1 || Math.abs(z - close.z) > 1)
      Object.assign(close, {
        ...{ x, z },
        list: all.filter(
          (b) => Math.abs(x - b.cx) < b.reach + AROUND && Math.abs(z - b.cz) < b.reach + AROUND,
        ),
      });
    return close.list;
  }

  const held = new Set();
  const me = {
    on: false,
    /* where his feet are, and how fast he moves, in metres and seconds */
    x: 0,
    z: 0,
    base: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    turn: 0, // the way he faces, in radians. 0 is north, and it grows to the left
    feet: 0, // the height of his feet as you see it: smooth over steps
    lag: 0, // the difference to where they are
    floor: true, // whether he stands on something
    swims: false,
    lie: 0, // in the water: 0 upright, 1 flat
    sunk: 0, // and how far below the surface, in metres. 0 when his head is out
    wade: 0, // how deep he stands in it, from 0 to 1
    skid: 0, // how hard he brakes to turn round, from 0 to 1
    air: 0, // seconds since he left the ground
    from: 0, // and the height he left it at
    stood: 0, // the height of what he stands on, or stood on last
    hit: 0, // how hard he landed, in metres per second. It fades
    climb: null,
    /* the view */
    yaw: 0,
    pitch: 0,
    spin: 0,
    owed: [0, 0], // radians the mouse has asked for and the view has not turned yet: to the right, and up
    looks: false, // the mouse turns the view, so nothing else does
    aims: null, // where he points, in radians. Standing still he turns that way
    lost: 0, // seconds since you looked around

    hurry: false,
    asked: 0, // seconds in which a jump you asked for still counts
    late: 0, // seconds in which he can still jump off an edge he is past
    leaps: false, // he jumped, so the key decides how high
    swing: 0, // the speed he jumped off with
    heavy: 0, // seconds until he has got over a hard landing
    pop: 0, // seconds in which the water pushes him up, after he fell into it
    going: [0, 0], // metres per second that he really moved, east and south
  };
  const touched = { x: 0, z: 0, hard: 0 }; // the last invisible wall you walked into
  const wall = { x: 0, z: 0, hard: 0 }; // the way out of the wall he pushes against, and how hard he does
  const rub = { x: 0, z: 0, left: 0 }; // the same for everything he can slide along, for a moment longer: seconds

  const inside = (b, x, z, more = 0) => {
    const [dx, dz] = [x - b.cx, z - b.cz];
    return Math.abs(dx * b.c - dz * b.s) < b.hx + more && Math.abs(dx * b.s + dz * b.c) < b.hz + more;
  };
  /* the ground under a point: the highest top that is not above some height */
  function ground(x, z, most) {
    let best = -2.6;
    for (const b of around(x, z)) if (b.y1 > best && b.y1 <= most && inside(b, x, z)) best = b.y1;
    return best;
  }
  /* the same under both feet, so that nobody falls because the middle of the body is just past an edge */
  function support(x, z, most) {
    return Math.max(
      ground(x, z, most),
      ground(x + SOLE, z, most),
      ground(x - SOLE, z, most),
      ground(x, z + SOLE, most),
      ground(x, z - SOLE, most),
    );
  }
  /* whether there is room for him to stand at a place. The next step up may touch his shins */
  function room(x, z, base) {
    if (SPACES.some((space) => outOf(space, x, z))) return false;
    return !around(x, z).some(
      (b) => b.solid && b.y1 > base + HOP && b.y0 < base + TALL && inside(b, x, z, WIDE - 0.04),
    );
  }
  const waterHere = () =>
    me.x > TANK.x0 && me.x < TANK.x1 && me.z > TANK.z0 && me.z < TANK.z1 ? uniforms.uWater.value : -9;

  /* up or down at once. What you see of it comes a little later */
  function snap(height) {
    me.lag += me.base - height;
    me.base = height;
  }

  /* push the body out of a wall. low: what is not higher than that is no wall, but something to stand on */
  function leave(b, low, most) {
    if (!b.solid || b.y1 <= me.base + low || b.y0 >= me.base + TALL) return;
    const [dx, dz] = [me.x - b.cx, me.z - b.cz];
    if (Math.abs(dx) > b.reach + WIDE || Math.abs(dz) > b.reach + WIDE) return;
    const [u, w] = [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
    let [ou, ow] = [u - clamp(u, -b.hx, b.hx), w - clamp(w, -b.hz, b.hz)];
    let far = Math.hypot(ou, ow);
    if (far >= WIDE) return;
    let push = WIDE - far;
    if (far < 1e-6) {
      /* inside the wall: leave by the nearest side */
      const [eu, ew] = [b.hx - Math.abs(u), b.hz - Math.abs(w)];
      [ou, ow] = eu < ew ? [Math.sign(u) || 1, 0] : [0, Math.sign(w) || 1];
      far = 1;
      push = Math.min(eu, ew) + WIDE;
    }
    const [nx, nz] = [(ou * b.c + ow * b.s) / far, (-ou * b.s + ow * b.c) / far];
    /* he is on his way down past the edge he came from: ease him away from it */
    if (!me.floor && !me.swims && b.y1 <= me.from + 0.05) push = Math.min(push, most);
    me.x += nx * push;
    me.z += nz * push;
    const into = -(me.vx * nx + me.vz * nz);
    if (into > 0) {
      me.vx += nx * into;
      me.vz += nz * into;
    }
    if (into >= wall.hard) Object.assign(wall, { x: nx, z: nz, hard: Math.max(into, 1e-3) });
    if (into > 0) Object.assign(rub, { x: nx, z: nz, left: RUB });
  }
  /*
    The car hangs in the water. A swimmer lies flat, so there is room to pass below it and above it, and someone who
    nearly fits is guided past. Returns false when it is in the way
  */
  function passCar() {
    const at = carAt(uniforms.uWater.value);
    if (!me.swims && uniforms.uWater.value < at + CAR.high) return false; // out of the water it is like the others
    const down = me.base + 1.35 - at - CAR.low; // how far you would have to go down, or up
    const up = at + CAR.high - me.base - (me.swims ? 0.55 : 0);
    if (down <= 0 || up <= 0) return true;
    if (!me.swims || Math.min(down, up) > 0.5) return false;
    snap(me.base + (up < down ? up : -down));
    return true;
  }
  /* and out of everything it touches. most: metres that a sculpture may push you at once */
  function collide(low, most) {
    let tight = false;
    for (let round = 0; round < 3; round++) {
      for (const b of around(me.x, me.z)) leave(b, low, most);
      if (walk.gate < 0.8) for (const b of gates) leave(b, low, most);
      for (const space of SPACES) {
        const push = outOf(space, me.x, me.z);
        if (!push || (space === car && passCar())) continue;
        const far = Math.hypot(...push);
        const k = Math.min(1, most / far);
        tight = true;
        Object.assign(touched, { x: me.x, z: me.z, hard: 1 });
        me.x += push[0] * k;
        me.z += push[1] * k;
        const into = -(me.vx * push[0] + me.vz * push[1]) / far;
        if (into > 0) {
          me.vx += (push[0] / far) * into;
          me.vz += (push[1] / far) * into;
          Object.assign(rub, { x: push[0] / far, z: push[1] / far, left: RUB });
        }
      }
    }
    me.x = clamp(me.x, HOUSE.x0 + WIDE, HOUSE.x1 - WIDE);
    me.z = clamp(me.z, HOUSE.z0 + WIDE, HOUSE.z1 - WIDE);
    if (me.swims || !tight) return;
    /* between a step and a sculpture there can be too little room to stand. Then he stays on the step */
    for (const b of around(me.x, me.z))
      if (b.solid && b.y1 > me.base + low && b.y1 < me.base + REACH && inside(b, me.x, me.z, WIDE - 0.12))
        snap(b.y1);
  }
  /* how far his body is in a wall, in metres. Two things can be closer together than he is wide */
  function squeezed(low) {
    let most = 0;
    for (const b of around(me.x, me.z)) {
      if (!b.solid || b.y1 <= me.base + low || b.y0 >= me.base + TALL) continue;
      const [dx, dz] = [me.x - b.cx, me.z - b.cz];
      const [u, w] = [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
      most = Math.max(most, WIDE - Math.hypot(u - clamp(u, -b.hx, b.hx), w - clamp(w, -b.hz, b.hz)));
    }
    return most;
  }
  /* something above his head stops him on the way up. before: where his feet were */
  function bump(before) {
    for (const b of around(me.x, me.z)) {
      if (!b.solid || b.y0 < before + TALL - 0.02 || b.y0 >= me.base + TALL || !inside(b, me.x, me.z, 0.18))
        continue;
      me.base = b.y0 - TALL;
      me.vy = Math.min(0, me.vy);
    }
  }
  /* in short steps, so that nobody runs through a thin wall */
  function move(h, low) {
    const parts = Math.ceil((Math.hypot(me.vx, me.vz) * h) / 0.12) || 1;
    for (let i = 0; i < parts; i++) {
      const [x, z] = [me.x, me.z];
      me.x += (me.vx * h) / parts;
      me.z += (me.vz * h) / parts;
      collide(low, (5 * h) / parts + 0.01);
      const tight = squeezed(low);
      if (tight < TIGHT) continue;
      /* there is no room for him. Then he stays where he was, unless it was even worse there */
      const [nx, nz] = [me.x, me.z];
      Object.assign(me, { x, z });
      if (squeezed(low) > tight - 0.01) Object.assign(me, { x: nx, z: nz });
      else me.vx = me.vz = 0;
    }
  }

  /* ---------- on the ground ---------- */

  /* what a wall leaves over of the direction you ask for: he slides along it, and does not stick to it */
  const slide = { x: 0, z: 0 };
  function along(wish) {
    const into = rub.left > 0 ? wish.x * rub.x + wish.z * rub.z : 0;
    if (into > -0.02) return 1;
    slide.x = wish.x - into * rub.x;
    slide.z = wish.z - into * rub.z;
    return Math.hypot(slide.x, slide.z);
  }

  /* the speed over the floor. asks: the direction you ask for, or null */
  function stride(h, asks) {
    const free = asks ? along(asks) : 1;
    const wish = free < 1 && free > HEAD_ON ? slide : asks;
    const pace =
      (me.hurry ? RUN : PACE) *
      (1 - 0.42 * me.wade) *
      (me.heavy > 0 ? 0.4 : 1) *
      (free > HEAD_ON ? free ** 0.7 : 0);
    let speed = Math.hypot(me.vx, me.vz);
    let way = speed > 0.05 ? Math.atan2(-me.vx, -me.vz) : me.turn;
    let brakes = 0;
    if (!wish) speed = Math.max(0, speed - STOP * h);
    else {
      const to = Math.atan2(-wish.x, -wish.z);
      if (speed < 0.8) way = to; // from standing still he just goes
      const off = short(to - way);
      if (Math.abs(off) > ABOUT) {
        speed = Math.max(0, speed - SWERVE * h);
        brakes = 1;
      } else {
        const bend = lerp(...BEND, clamp((speed - PACE) / (RUN - PACE))) * h;
        way += clamp(off, -bend, bend);
        const want = pace * (1 - 0.3 * Math.min(1, Math.abs(off) / 1.6));
        speed += clamp(want - speed, -STOP * h, START * (speed > PACE ? 0.55 : 1) * h);
      }
    }
    me.skid = brakes ? Math.max(me.skid, clamp((speed - 1.5) / 3)) : ease(me.skid, 0, 9, h);
    me.vx = -Math.sin(way) * speed;
    me.vz = -Math.cos(way) * speed;
    if (speed > 0.1) me.turn += short(way - me.turn) * (1 - Math.exp(-14 * h));
    else if (me.aims !== null) me.turn += short(me.aims - me.turn) * (1 - Math.exp(-4 * h));
  }

  function jump(speed, name = 'jump') {
    me.vy = speed;
    me.floor = false;
    me.leaps = true;
    me.asked = me.late = me.air = 0;
    me.from = me.base;
    me.swing = Math.hypot(me.vx, me.vz);
    walk.tell(name, clamp(me.swing / RUN));
  }
  function land(height) {
    const hard = -me.vy;
    me.base = height;
    me.vy = 0;
    me.floor = true;
    me.leaps = false;
    me.hit = hard;
    if (hard > 9.5) me.heavy = 0.16;
    if (hard > 1.5) walk.tell('land', hard);
  }

  function onFeet(h, wish, water) {
    me.wade = clamp((water - me.base) / AFLOAT);
    stride(h, wish);
    if (me.asked > 0) {
      const run = clamp((Math.hypot(me.vx, me.vz) - PACE) / (RUN - PACE));
      jump((LEAP + 0.35 * run) * (1 - 0.35 * me.wade));
      return;
    }
    move(h, LOW);
    const floor = support(me.x, me.z, me.base + LOW);
    if (floor >= me.base - LOW - 0.04) {
      snap(floor);
      if (wish) climbOn(wish, HOP);
    } else {
      /* there is nothing under him any more */
      me.floor = false;
      me.late = LATE;
      me.air = me.vy = 0;
      me.from = me.base;
      me.swing = Math.hypot(me.vx, me.vz);
    }
  }

  /* ---------- in the air ---------- */

  function inAir(h, wish, water) {
    me.air += h;
    me.late = Math.max(0, me.late - h);
    if (me.asked > 0 && me.late > 0) jump(LEAP);
    const holds = held.has('jump');
    let g = UP * DOWN;
    if (me.vy > 0) {
      if (me.leaps && !holds) g = UP * CUT;
      else g = me.vy < 1.2 ? UP * HANG : UP;
    }
    const rise = me.vy * h - (g * h * h) / 2;
    me.vy = Math.max(-MOST, me.vy - g * h);

    /* he keeps his swing, and can steer a little */
    if (wish) {
      const pace = Math.max(PACE * 0.9, me.swing);
      const [dx, dz] = [wish.x * pace - me.vx, wish.z * pace - me.vz];
      const k = Math.min(1, (STEER * h) / (Math.hypot(dx, dz) || 1));
      me.vx += dx * k;
      me.vz += dz * k;
      me.turn += short(Math.atan2(-wish.x, -wish.z) - me.turn) * (1 - Math.exp(-6 * h));
    }
    const before = me.base;
    me.base += rise;
    if (rise > 0) bump(before);
    move(h, 0.1);
    if (me.vy <= 0) {
      const floor = support(me.x, me.z, Math.max(before, me.base) + 0.1);
      if (me.base <= floor) {
        land(floor);
        return;
      }
      if (water - me.base > CHIN * 0.8 && water - floor > AFLOAT) {
        dive(-me.vy);
        return;
      }
    }
    /* an edge that the jump itself does not reach: he holds on to it and pulls himself up */
    const top = me.base + (me.vy > 0 ? (me.vy * me.vy) / (2 * UP) : 0);
    if (wish && me.vy < 2.5) climbOn(wish, REACH, top + 0.04);
  }

  /*
    Up on the thing he pushes against, if there is room on it.
      reach  the highest edge, from the feet
      above  the height that he gets to without climbing
  */
  function climbOn(wish, reach, above = -9) {
    if (!wall.hard || -(wish.x * wall.x + wish.z * wall.z) < 0.5) return;
    /* where he ends up. There can be something on top, like a pile of paper */
    const [x, z] = [me.x - wall.x * (WIDE + 0.26), me.z - wall.z * (WIDE + 0.26)];
    const top = ground(x, z, me.base + reach + (me.floor ? 0 : 0.4));
    const rise = top - me.base;
    if (rise < 0.02 || top < above || !room(x, z, top)) return;
    const over = (k) => (b) =>
      b.solid && b.y1 > top + 0.1 && b.y0 < top + TALL && inside(b, lerp(me.x, x, k), lerp(me.z, z, k));
    if ([0.3, 0.6, 0.85].some((k) => around(x, z).some(over(k)))) return;
    const speed = Math.hypot(me.vx, me.vz);
    const free = me.floor;
    me.climb = {
      ...{ x0: me.x, z0: me.z, y0: me.base, x1: x, z1: z, y1: top, rise, free },
      k: 0,
      long: free ? 0.17 + 0.2 * rise : 0.24 + 0.24 * rise,
      out: Math.max(speed, free ? PACE * 0.8 : 1.5),
      turn: Math.atan2(wall.x, wall.z),
    };
    me.vx = me.vz = me.vy = 0;
    me.floor = false;
    me.leaps = false;
    walk.tell('climb', rise);
  }
  function climbing(h) {
    const c = me.climb;
    c.k = Math.min(1, c.k + h / c.long);
    const over = c.free ? smooth(0.1, 1, c.k) : smooth(0.42, 1, c.k);
    me.x = lerp(c.x0, c.x1, over);
    me.z = lerp(c.z0, c.z1, over);
    me.base = lerp(c.y0, c.y1, smooth(0, c.free ? 0.62 : 0.72, c.k));
    me.turn += short(c.turn - me.turn) * (1 - Math.exp(-16 * h));
    if (c.k < 1) return;
    me.climb = null;
    me.floor = true;
    me.air = 0;
    const [sin, cos] = [Math.sin(c.turn), Math.cos(c.turn)];
    me.vx = -sin * c.out;
    me.vz = -cos * c.out;
  }

  /* ---------- in the water ---------- */

  function dive(hard) {
    me.swims = true;
    me.floor = me.leaps = false;
    me.vy *= 0.62;
    me.pop = hard > 2 ? 2.6 : 0;
    if (hard > 0.5) walk.tell('splash', hard);
  }

  /* he swims no longer. Flat in the water he can be a little lower than the ground */
  function upright() {
    me.swims = false;
    const floor = ground(me.x, me.z, me.base + 0.6);
    if (me.base < floor) snap(floor);
    return floor;
  }

  function swimming(h, wish, water, go) {
    const afloat = water - CHIN; // his feet, while he floats
    const sunk = afloat - me.base;
    me.sunk = sunk;
    /* at the surface he stays there while you look ahead. Under it he goes where you look */
    const under = sunk > 0.35 || me.pitch < DIP;
    const slope = under ? Math.sign(me.pitch) * Math.max(0, Math.abs(me.pitch) - 0.06) : 0;
    const lift = (held.has('jump') ? 1 : 0) - (held.has('dive') ? 1 : 0);
    const pace = me.hurry ? CRAWL : SWIM;

    if (me.asked > 0 && sunk < 0.3 && !me.pop) {
      upright();
      jump(4.9, 'leap');
      return;
    }
    const flat = wish ? Math.cos(slope) * pace : 0;
    const k = 1 - Math.exp(-(wish ? 3.4 : 1.15) * h);
    me.vx += ((wish?.x ?? 0) * flat - me.vx) * k;
    me.vz += ((wish?.z ?? 0) * flat - me.vz) * k;

    const floor = ground(me.x, me.z, me.base + 0.6);
    let rise = 0;
    if (lift) rise = lift * 2.1;
    else if (wish && under) rise = Math.sin(slope) * go * pace;
    else if (wish)
      rise = clamp(sunk * 6, -2.5, 1.6); // he stays on top, also while the room is still filling up
    else if (sunk < 0) rise = Math.max(-2.5, sunk * 5);
    else if (sunk < 1.3) rise = 0.5 * Math.min(1, sunk / 0.25);
    else if (me.pop > 0) rise = 1;
    /* rising water takes him off the floor and closes over him. Then he hangs there */
    else if (me.base - floor < 0.9) rise = 0.35;
    me.pop = lift || wish ? 0 : Math.max(0, me.pop - h);
    me.vy += (rise - me.vy) * (1 - Math.exp(-(lift || wish ? 4 : 2.6) * h));
    me.lie = ease(me.lie, wish || Math.abs(me.vy) > 1 ? 1 : 0, 3.2, h);

    move(h, 0.6);
    const before = me.base;
    me.base += me.vy * h;
    if (me.vy > 0) bump(before);
    /* flat in the water he can get closer to the bottom than on his feet */
    if (outOf(car, me.x, me.z, BODY - 0.1)) passCar();
    if (me.base > afloat + 0.1) {
      snap(Math.max(afloat + 0.1, me.base - 4 * h));
      me.vy = Math.min(me.vy, 0);
    }
    const low = ground(me.x, me.z, me.base + 0.6) - 0.5 * me.lie;
    if (me.base < low) {
      snap(low);
      me.vy = Math.max(0, me.vy);
    }
    if (wish) {
      const way = Math.atan2(-wish.x, -wish.z);
      me.turn += short(way - me.turn) * (1 - Math.exp(-5 * h));
    }
  }

  /* ---------- everything together ---------- */

  function tick(h) {
    const go = (held.has('forward') ? 1 : 0) - (held.has('back') ? 1 : 0);
    let side = (held.has('aside-right') ? 1 : 0) - (held.has('aside-left') ? 1 : 0);
    if (!me.looks) side = clamp(side + (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0), -1, 1);
    const [s, c] = [Math.sin(me.yaw), Math.cos(me.yaw)];
    const far = Math.hypot(go, side);
    const wish = far ? { x: (c * side - s * go) / far, z: (-s * side - c * go) / far } : null;

    me.asked = Math.max(0, me.asked - h);
    me.heavy = Math.max(0, me.heavy - h);
    me.hit = ease(me.hit, 0, 7, h);
    rub.left = Math.max(0, rub.left - h);
    wall.hard = 0;
    if (me.climb) {
      climbing(h);
      return;
    }

    const water = waterHere();
    const floor = ground(me.x, me.z, me.base + (me.swims ? 0.6 : 0.1));
    const deep = water - floor;
    if (me.swims && deep < AFLOAT - 0.1) {
      me.floor = me.base <= upright() + 0.02;
      me.from = me.base;
      me.air = 0;
    } else if (!me.swims && me.floor && deep > AFLOAT) dive(0);

    if (me.swims) swimming(h, wish, water, go || 1);
    else if (me.floor) onFeet(h, wish, water);
    else inAir(h, wish, water);
    if (!me.swims) me.lie = ease(me.lie, 0, 8, h);

    /* without the mouse the view comes round behind him */
    const pace = Math.hypot(me.vx, me.vz);
    if (me.looks || me.lost < 0.5 || pace < 0.3) return;
    const off = short(Math.atan2(-me.vx, -me.vz) - me.yaw);
    me.yaw += Math.sin(off) * TURN * Math.min(1.35, 0.4 + pace / PACE) * smooth(3.1, 2.6, Math.abs(off)) * h;
  }

  const walk = {
    me,
    held,
    touched,
    ground,
    gate: 1, // how far the glass doors are open
    /* what just happened, and how hard: jump, leap (out of the water), land, climb, splash */
    tell() {},

    /* start where the camera is */
    start({ eye, yaw, pitch }) {
      Object.assign(me, { on: true, x: eye.x, z: eye.z, yaw, pitch, turn: yaw });
      Object.assign(me, {
        vx: 0,
        vy: 0,
        vz: 0,
        spin: 0,
        owed: [0, 0],
        climb: null,
        floor: true,
        leaps: false,
      });
      Object.assign(me, { asked: 0, late: 0, heavy: 0, pop: 0, hit: 0, lie: 0, skid: 0, swims: false });
      collide(LOW, 99);
      me.base = ground(me.x, me.z, Math.max(0, eye.y - EYE - 0.4) + 0.55);
      if (waterHere() - me.base > AFLOAT) {
        me.swims = true;
        me.floor = false;
        me.base = clamp(eye.y - 0.95, me.base, waterHere() - CHIN);
      }
      collide(me.swims ? 0.6 : LOW, 99);
      me.lag = 0;
      me.feet = me.stood = me.base;
    },
    /* or in front of it, so that you see him from behind */
    meet({ eye, yaw, pitch }) {
      const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
      for (const ahead of [2.6, 2.2, 1.8, 1.4, 1, 0.6, 0]) {
        const at = { x: eye.x - s * ahead, y: eye.y, z: eye.z - c * ahead };
        walk.start({ eye: at, yaw, pitch });
        const moved = Math.hypot(me.x - at.x, me.z - at.z);
        if (moved < 0.35 && !blocked(eye, at)) return;
      }
    },
    stop() {
      me.on = false;
      held.clear();
    },
    press(e) {
      const name = nameOf(e);
      if (name === 'jump' && !held.has(name) && !e.repeat) me.asked = EARLY;
      if (name) held.add(name);
      me.hurry = e.shiftKey || held.has('hurry');
    },
    release(e) {
      held.delete(nameOf(e));
      me.hurry = e.shiftKey || held.has('hurry');
    },
    /* dragging the room along */
    look(dx, dy) {
      me.yaw -= dx;
      me.pitch = clamp(me.pitch - dy, -NECK, NECK);
      me.lost = 0;
    },
    /* turning the view with the mouse */
    turn(right, up) {
      me.owed[0] += right;
      me.owed[1] += up;
    },
    step(dt) {
      const follow = 1 - Math.exp(-HAND * dt);
      const [right, up] = me.owed.map((angle) => angle * follow);
      me.yaw -= right;
      me.pitch = clamp(me.pitch + up, -NECK, NECK);
      me.owed = [me.owed[0] - right, me.owed[1] - up];
      const turn = me.looks ? (held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0) : 0;
      me.spin = ease(me.spin, turn * TURN, 10, dt);
      me.yaw += me.spin * dt;
      /* the view comes level again once you walk on. Under water it stays where you like, and with the mouse as well */
      me.lost += dt;
      if (me.lost > 0.6 && Math.hypot(me.vx, me.vz) > 0.5 && !me.swims && !me.looks)
        me.pitch = ease(me.pitch, 0, 1.4, dt);

      const [bx, bz] = [me.x, me.z];
      touched.hard = Math.max(0, touched.hard - dt * 3);
      const ticks = Math.max(1, Math.ceil(dt / TICK - 1e-6));
      for (let i = 0; i < ticks; i++) tick(dt / ticks);
      me.going = [(me.x - bx) / Math.max(dt, 1e-3), (me.z - bz) / Math.max(dt, 1e-3)];

      if (me.floor || me.swims) me.stood = me.base;
      me.lag = clamp(me.lag * Math.exp(-(me.swims ? 8 : 15) * dt), -0.7, 0.7);
      me.feet = me.base + me.lag;
      return Math.hypot(me.x - bx, me.z - bz);
    },
  };

  /* whether a wall is between two places */
  function blocked(a, b) {
    const n = 24;
    for (let i = 1; i <= n; i++) {
      const [x, y, z] = [lerp(a.x, b.x, i / n), lerp(a.y, me.base + 1.1, i / n), lerp(a.z, b.z, i / n)];
      if (all.some((box) => box.solid && y > box.y0 && y < box.y1 && inside(box, x, z, 0.1))) return true;
    }
    return false;
  }
  return walk;
}
