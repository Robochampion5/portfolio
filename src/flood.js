// The stepwell room as a tank. It floods while you are in it, and the water is gone again before a door opens.
import { clamp, ease, smooth, TANK, WELL } from './scene/shared.js';

const FILL = 0.92; // metres per second
const EMPTY = 2.3;
const SHUT = [-0.95, -0.12]; // the gates close while the water climbs from the first height to the second
const NEAR = 3.4; // metres: from here on, someone who walks towards a door is on the way out
const AT = 1.5; // and here they always are
const DRY = 16; // seconds until a puddle is gone

/* the two doors: their middle, half their width and height, and the way out */
export const GATES = [
  { x: 11.8, z: -16.8, half: 3.4, high: 4.8, out: [-1, 0] },
  { x: 28.1, z: -10, half: 2.3, high: 4.6, out: [0, 1] },
];

/* metres from a spot on the floor to a door. Negative on the other side of it */
export function toGate({ x, z, half, out: [ox, oz] }, px, pz) {
  const [dx, dz] = [px - x, pz - z];
  const through = -(dx * ox + dz * oz);
  const beside = Math.max(0, Math.abs(dx * oz + dz * ox) - half);
  return through < 0 ? through : Math.hypot(through, beside);
}

/*
  What the ride allows, from 0 to 1. The water has to be gone when the camera goes through a door.
    place  where the camera is, in rooms from the stop. room: how far you have scrolled through its section, 0 to 1
    doors  where the ride goes through the two doors, counted from the same stop
*/
export function onRide(place, room, [enter, leave]) {
  const inside = place > enter && place < leave;
  const limit = Math.min(
    smooth(enter + 0.03, -0.02, place),
    1 - smooth(0.04, leave - 0.07, place),
    1 - smooth(0.41, 0.66, room),
  );
  return { inside, limit, least: inside ? smooth(0.03, 0.33, room) * limit : 0 };
}

/* the car, in metres above its stage: the space it takes up, wheels to roof */
export const CAR = { low: 0.6, high: 2.88 };
const DRAUGHT = 1.02; // how much water it needs to float
const MIDDLE = (WELL.floor + TANK.full - CAR.low - CAR.high) / 2;
const SLOW = 0.5; // metres before the middle where it begins to slow down

/* how high its stage is. It lifts off with the water, and stays in the middle of it: as far from the bottom as from the surface */
export function carAt(level) {
  const left = MIDDLE - (level - DRAUGHT);
  const rest = left > SLOW ? left : left < -SLOW ? 0 : (left + SLOW) ** 2 / (4 * SLOW);
  return Math.max(WELL.floor, MIDDLE - rest);
}

export function createFlood() {
  const flood = {
    level: TANK.low, // height of the water
    full: 0, // the same as a share: 0 low, 1 full
    open: 1, // the gates
    rising: 0, // how hard it rushes in, from 0 to 1
    spill: GATES.map(() => ({ far: 0, wet: 0 })), // the puddle in front of each door
    leaving: false,
    waited: 0, // seconds since it began to fill

    /*
      inside  whether the visitor is in the room
      on foot: eye and walking, the way they walk in metres per second
      riding:  limit, the most that the ride allows here, and least, what the scroll asks for. Both from 0 to 1
    */
    step(dt, { inside, eye, walking, limit = 1, least = 0 }) {
      const before = flood.level;
      let goal = 0;
      if (inside) {
        flood.waited += dt;
        goal = clamp((flood.waited - 0.5) / 1.5); // it starts gently
        if (walking) {
          const near = GATES.map((gate) => toGate(gate, eye.x, eye.z));
          const door = near[0] < near[1] ? 0 : 1;
          const [ox, oz] = GATES[door].out;
          const towards = walking[0] * ox + walking[1] * oz;
          if (near[door] < AT || (near[door] < NEAR && towards > 0.7)) flood.leaving = true;
          else if (near[door] > NEAR + 0.6 || towards < -0.5) flood.leaving = false;
          if (flood.leaving) goal = 0;
        } else flood.leaving = false;
      } else {
        flood.waited = 0;
        flood.leaving = false;
      }
      const speed = FILL * (0.35 + 0.65 * goal);
      const top = TANK.low + (TANK.full - TANK.low) * limit;
      const want = goal > 0 ? TANK.full : TANK.low;
      let level = flood.level + clamp(want - flood.level, -EMPTY * dt, speed * dt);
      level = Math.max(level, TANK.low + (TANK.full - TANK.low) * least);
      flood.level = Math.min(level, top);
      flood.full = clamp((flood.level - TANK.low) / (TANK.full - TANK.low));
      flood.open = 1 - smooth(...SHUT, flood.level);

      const climb = (flood.level - before) / Math.max(dt, 1e-3);
      flood.rising = ease(flood.rising, clamp(climb / 0.8), climb > 0.05 ? 3 : 0.7, dt);

      /* a little gets out: some under the closed gates, some when they open */
      const pressed = flood.open < 0.05 ? flood.full : 0;
      const pours = climb < -0.1 && flood.level < 0.1 && flood.level > SHUT[0] - 0.4;
      flood.spill.forEach((puddle) => {
        const far = pours ? 3.6 : pressed * 1.5;
        if (far > puddle.far) puddle.far = ease(puddle.far, far, pours ? 2.4 : 0.25, dt);
        if (pours || pressed > 0) puddle.wet = ease(puddle.wet, 1, pours ? 5 : 0.8, dt);
        else {
          puddle.wet = Math.max(0, puddle.wet - dt / DRY);
          if (puddle.wet === 0) puddle.far = 0;
        }
      });
      return flood.level;
    },
  };
  return flood;
}
