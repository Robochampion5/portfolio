// Walking: W A S D or the arrow keys. Walls stop you, low steps do not, and in deep water you float.
import { still } from './device.js';
import { clamp, ease, uniforms, WELL } from './scene/shared.js';

const EYE = 1.65; // metres from the floor
const BODY = 0.42; // radius of the visitor
const STEP = 0.55; // the highest step you can take
const PACE = 3.3; // metres per second
const HURRY = 1.75;
const TURN = 1.75; // radians per second

const KEYS = {
  w: 'forward',
  arrowup: 'forward',
  s: 'back',
  arrowdown: 'back',
  a: 'left',
  arrowleft: 'left',
  d: 'right',
  arrowright: 'right',
};
export const isWalkingKey = (e) =>
  !e.metaKey && !e.ctrlKey && !e.altKey && KEYS[e.key.toLowerCase()] !== undefined;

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
  const held = new Set();
  const me = {
    x: 0,
    z: 0,
    base: 0,
    feet: 0,
    yaw: 0,
    pitch: 0,
    speed: 0,
    spin: 0,
    eye: EYE,
    stride: 0,
    on: false,
    hurry: false,
    lost: 0,
  };

  /* the ground under a point: the highest top you could step onto from a height */
  function ground(x, z, feet) {
    let best = -2.6;
    for (const b of all) {
      if (b.y1 <= best || b.y1 > feet + STEP) continue;
      const [dx, dz] = [x - b.cx, z - b.cz];
      if (Math.abs(dx * b.c - dz * b.s) < b.hx && Math.abs(dx * b.s + dz * b.c) < b.hz) best = b.y1;
    }
    const inWell = x > WELL.x0 && x < WELL.x1 && z > WELL.z0 && z < WELL.z1;
    return inWell ? Math.max(best, uniforms.uWater.value - 1.18) : best;
  }

  /* push the body out of everything it touches */
  function collide() {
    for (let round = 0; round < 3; round++) {
      for (const b of all) {
        if (!b.solid || b.y1 < me.base + STEP || b.y0 > me.base + 1.75) continue;
        const [dx, dz] = [me.x - b.cx, me.z - b.cz];
        if (Math.abs(dx) > b.reach + BODY || Math.abs(dz) > b.reach + BODY) continue;
        const [u, w] = [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
        const [nu, nw] = [clamp(u, -b.hx, b.hx), clamp(w, -b.hz, b.hz)];
        let [ou, ow] = [u - nu, w - nw];
        let far = Math.hypot(ou, ow);
        if (far >= BODY) continue;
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
    }
  }

  return {
    me,
    held,
    /* start from wherever the camera is */
    start({ eye, yaw, pitch }) {
      me.on = true;
      [me.x, me.z, me.yaw, me.pitch] = [eye.x, eye.z, yaw, pitch];
      me.base = me.feet = ground(me.x, me.z, Math.max(0, eye.y - EYE - 0.4));
      me.eye = eye.y - me.feet;
      me.speed = me.spin = 0;
      collide();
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
    look(dx, dy) {
      me.yaw -= dx;
      me.pitch = clamp(me.pitch - dy, -0.9, 0.9);
      me.lost = 0;
    },
    step(dt) {
      const go = (held.has('forward') ? 1 : 0) - (held.has('back') ? 0.7 : 0);
      const turn = (held.has('left') ? 1 : 0) - (held.has('right') ? 1 : 0);
      me.speed = ease(me.speed, go * PACE * (me.hurry ? HURRY : 1), go ? 7 : 11, dt);
      me.spin = ease(me.spin, turn * TURN, 10, dt);
      me.yaw += me.spin * dt;
      /* the head comes level again once you walk on */
      me.lost += dt;
      if (me.lost > 0.6 && Math.abs(me.speed) > 0.5) me.pitch = ease(me.pitch, 0.02, 1.4, dt);

      const [bx, bz] = [me.x, me.z];
      /* short steps, so that nobody runs through a thin wall */
      const parts = Math.ceil((Math.abs(me.speed) * dt) / 0.2) || 1;
      for (let i = 0; i < parts; i++) {
        const [x, z] = [me.x, me.z];
        me.x -= (Math.sin(me.yaw) * me.speed * dt) / parts;
        me.z -= (Math.cos(me.yaw) * me.speed * dt) / parts;
        collide();
        const floor = ground(me.x, me.z, me.base);
        /* too deep to step down, or nothing to stand on */
        if (floor < me.base - 0.8) [me.x, me.z] = [x, z];
        else me.base = floor;
      }
      me.base = ground(me.x, me.z, me.base);
      me.feet = ease(me.feet, me.base, me.base > me.feet ? 13 : 9, dt); // the eye follows a little later
      me.eye = ease(me.eye, EYE, 4, dt);
      const gone = Math.hypot(me.x - bx, me.z - bz);
      me.stride += gone;
      me.bob = still ? 0 : Math.sin(me.stride * 4.1) * 0.022 * clamp(gone / Math.max(dt, 1e-3) / PACE);
      return gone;
    },
  };
}
