// Walking: W A S D or the arrow keys. Walls and sculptures stop you, low steps do not, and in deep water you swim where you look.
import { still } from './device.js';
import { CAR, carAt, GATES } from './flood.js';
import { rooms } from './rooms.js';
import { clamp, ease, ROUND, TANK, uniforms } from './scene/shared.js';

const EYE = 1.65; // metres from the floor
const BODY = 0.42; // radius of the visitor
const STEP = 0.55; // the highest step you can take
const PACE = 3.3; // metres per second
const HURRY = 1.75;
const TURN = 1.75; // radians per second
const NECK = 1.2; // radians you can look up and down
const HAND = 45; // how quickly the view follows the mouse. It hides that a mouse and a screen never tick alike
const AFLOAT = 1.35; // metres of water that lift you off your feet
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
export const isWalkingKey = (e) =>
  !e.metaKey && !e.ctrlKey && !e.altKey && KEYS[e.key.toLowerCase()] !== undefined;

/*
  Where nobody can go: the invisible boxes that hold the beads, the robot, the city, and the prints on the line.
    box   x, z, half its width, and its turn
    disc  x, z, radius
    ring  x, z, from and to in metres, and the angles between which it is closed
  height: from and to, when it is not closed all the way up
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
  const angle = Math.atan2(dz, dx) - middle * rad;
  const off = Math.atan2(Math.sin(angle), Math.cos(angle)); // from the middle of the closed part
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
  const all = boxes.map(([cx, cz, hx, hz, y0, y1, yaw, , , , , , solid]) => ({
    cx,
    cz,
    hx,
    hz,
    y0,
    y1,
    c: Math.cos(yaw),
    s: Math.sin(yaw),
    reach: Math.hypot(hx, hz),
    solid: solid === 1,
  }));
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
  const held = new Set();
  const me = {
    x: 0,
    z: 0,
    base: 0,
    feet: 0,
    yaw: 0,
    pitch: 0,
    speed: 0,
    aside: 0, // the same, to the right
    spin: 0,
    owed: [0, 0], // radians the mouse has asked for and the view has not turned yet: to the right, and up
    rise: 0, // metres per second, while swimming
    eye: EYE,
    stride: 0,
    bob: 0,
    on: false,
    looks: false, // the mouse turns the visitor, so A and D step sideways
    hurry: false,
    swims: false,
    lost: 0,
    going: [0, 0], // metres per second, east and south
  };
  const touched = { x: 0, z: 0, hard: 0 }; // the last invisible wall you walked into

  /* the ground under a point: the highest top you could step onto from a height */
  function ground(x, z, feet) {
    let best = -2.6;
    for (const b of all) {
      if (b.y1 <= best || b.y1 > feet + STEP) continue;
      const [dx, dz] = [x - b.cx, z - b.cz];
      if (Math.abs(dx * b.c - dz * b.s) < b.hx && Math.abs(dx * b.s + dz * b.c) < b.hz) best = b.y1;
    }
    return best;
  }
  const inTank = () => me.x > TANK.x0 && me.x < TANK.x1 && me.z > TANK.z0 && me.z < TANK.z1;

  /* push the body out of a wall */
  function leave(b) {
    if (!b.solid || b.y1 < me.base + STEP || b.y0 > me.base + 1.75) return;
    const [dx, dz] = [me.x - b.cx, me.z - b.cz];
    if (Math.abs(dx) > b.reach + BODY || Math.abs(dz) > b.reach + BODY) return;
    const [u, w] = [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
    const [nu, nw] = [clamp(u, -b.hx, b.hx), clamp(w, -b.hz, b.hz)];
    let [ou, ow] = [u - nu, w - nw];
    let far = Math.hypot(ou, ow);
    if (far >= BODY) return;
    let push = BODY - far;
    if (far < 1e-6) {
      /* inside the wall: leave by the nearest side */
      const [eu, ew] = [b.hx - Math.abs(u), b.hz - Math.abs(w)];
      [ou, ow] = eu < ew ? [Math.sign(u) || 1, 0] : [0, Math.sign(w) || 1];
      far = 1;
      push = Math.min(eu, ew) + BODY;
    }
    [ou, ow] = [(ou / far) * push, (ow / far) * push];
    me.x += ou * b.c + ow * b.s;
    me.z += -ou * b.s + ow * b.c;
  }
  /*
    The car hangs in the water. A swimmer lies flat, so there is room to pass below it and above it, and someone who
    nearly fits is guided past. Returns false when it is in the way
  */
  function passCar() {
    const at = carAt(uniforms.uWater.value);
    const down = me.base + 1.9 - at - CAR.low; // how far you would have to go down, or up
    const up = at + CAR.high - me.base - (me.swims ? 1.15 : 0);
    if (down <= 0 || up <= 0) return true;
    if (!me.swims || Math.min(down, up) > 0.5) return false;
    me.base += up < down ? up : -down;
    return true;
  }
  /* and out of everything it touches. most: metres that a sculpture may push you at once */
  function collide(most) {
    for (let round = 0; round < 3; round++) {
      for (const space of SPACES) {
        const push = outOf(space, me.x, me.z);
        if (!push || (space === car && passCar())) continue;
        const far = Math.hypot(...push);
        const k = Math.min(1, most / far);
        Object.assign(touched, { x: me.x, z: me.z, hard: 1 });
        me.x += push[0] * k;
        me.z += push[1] * k;
      }
      all.forEach(leave);
      if (walk.gate < 0.8) gates.forEach(leave);
    }
  }

  const walk = {
    me,
    held,
    touched,
    gate: 1, // how far the glass doors are open
    /* start from wherever the camera is */
    start({ eye, yaw, pitch }) {
      me.on = true;
      [me.x, me.z, me.yaw, me.pitch] = [eye.x, eye.z, yaw, pitch];
      me.base = me.feet = ground(me.x, me.z, Math.max(0, eye.y - EYE - 0.4));
      if (inTank() && uniforms.uWater.value - me.base > AFLOAT)
        me.base = me.feet = Math.max(me.base, eye.y - EYE);
      me.eye = eye.y - me.feet;
      me.speed = me.aside = me.spin = me.rise = 0;
      me.owed = [0, 0];
      collide(99);
    },
    stop() {
      me.on = false;
      held.clear();
    },
    press(e) {
      held.add(KEYS[e.key.toLowerCase()]);
      me.hurry = e.shiftKey;
    },
    release(e) {
      held.delete(KEYS[e.key?.toLowerCase()]);
      me.hurry = e.shiftKey;
    },
    /* dragging the room along */
    look(dx, dy) {
      me.yaw -= dx;
      me.pitch = clamp(me.pitch - dy, -NECK, NECK);
      me.lost = 0;
    },
    /* turning your head with the mouse */
    turn(right, up) {
      me.owed[0] += right;
      me.owed[1] += up;
    },
    step(dt) {
      const go = (held.has('forward') ? 1 : 0) - (held.has('back') ? 0.7 : 0);
      const side = (held.has('aside-right') ? 1 : 0) - (held.has('aside-left') ? 1 : 0);
      const turn = (held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0) - (me.looks ? 0 : side);
      const step = me.looks ? side * 0.8 : 0;
      const both = go && step ? 0.78 : 1; // not faster just because you go two ways at once
      const follow = 1 - Math.exp(-HAND * dt);
      const [right, up] = me.owed.map((angle) => angle * follow);
      me.yaw -= right;
      me.pitch = clamp(me.pitch + up, -NECK, NECK);
      me.owed = [me.owed[0] - right, me.owed[1] - up];
      const water = inTank() ? uniforms.uWater.value : -9;
      const bottom = ground(me.x, me.z, me.base);
      me.swims = water - bottom > AFLOAT && water - me.base > AFLOAT - 0.5;
      /* water slows you down, and lets you glide */
      const wade = clamp((water - me.base) / AFLOAT);
      const pace = PACE * (me.hurry ? HURRY : 1) * (1 - 0.42 * wade);
      me.speed = ease(me.speed, go * both * pace, (go ? 7 : 11) * (1 - 0.72 * wade), dt);
      me.aside = ease(me.aside, step * both * pace, (step ? 7 : 11) * (1 - 0.72 * wade), dt);
      me.spin = ease(me.spin, turn * TURN, 10 - 5 * wade, dt);
      me.yaw += me.spin * dt;
      /* the head comes level again once you walk on. A swimmer keeps looking where they like, and so does the mouse */
      me.lost += dt;
      if (me.lost > 0.6 && Math.abs(me.speed) > 0.5 && !me.swims && !me.looks)
        me.pitch = ease(me.pitch, 0.02, 1.4, dt);

      const [bx, bz] = [me.x, me.z];
      const along = me.swims ? Math.cos(me.pitch) : 1;
      touched.hard = Math.max(0, touched.hard - dt * 3);
      /* short steps, so that nobody runs through a thin wall */
      const parts = Math.ceil((Math.hypot(me.speed, me.aside) * dt) / 0.2) || 1;
      const [s, c] = [Math.sin(me.yaw), Math.cos(me.yaw)];
      for (let i = 0; i < parts; i++) {
        const [x, z] = [me.x, me.z];
        me.x += ((c * me.aside - s * me.speed * along) * dt) / parts;
        me.z -= ((s * me.aside + c * me.speed * along) * dt) / parts;
        collide((5 * dt) / parts + 0.02);
        const floor = ground(me.x, me.z, me.base);
        if (me.swims) me.base = Math.max(me.base, floor);
        /* too deep to step down, or nothing to stand on */
        else if (floor < me.base - 0.8 && water < me.base - 0.3) [me.x, me.z] = [x, z];
        else if (floor >= me.base) me.base = floor;
      }
      const floor = ground(me.x, me.z, me.base);
      if (me.swims) {
        /* up and down where you look. By itself a body drifts up a little, and hangs there */
        const drift = me.base - floor < 0.75 ? 0.09 : 0;
        me.rise = ease(me.rise, me.speed * Math.sin(me.pitch) + drift, 2.2, dt);
        me.base = clamp(me.base + me.rise * dt, floor, Math.max(floor, water - EYE + 0.24));
        if (outOf(car, me.x, me.z, BODY - 0.1)) passCar();
      } else {
        /* down a step at once, but not faster than you would fall when the water goes */
        me.rise = 0;
        me.base = Math.max(floor, me.base - (me.base - floor > 0.8 ? 3.2 * dt : 9));
      }
      me.feet = ease(me.feet, me.base, me.base > me.feet ? 13 : 9, dt); // the eye follows a little later
      me.eye = ease(me.eye, EYE, 4, dt);
      const gone = Math.hypot(me.x - bx, me.z - bz);
      me.going = [(me.x - bx) / Math.max(dt, 1e-3), (me.z - bz) / Math.max(dt, 1e-3)];
      me.stride += gone;
      const pace_ = clamp(gone / Math.max(dt, 1e-3) / PACE);
      if (still) me.bob = 0;
      else if (me.swims) me.bob = ease(me.bob, Math.sin(performance.now() / 900) * 0.05, 3, dt);
      else me.bob = ease(me.bob, Math.sin(me.stride * 4.1) * 0.022 * pace_, 30, dt);
      return gone;
    },
  };
  return walk;
}
