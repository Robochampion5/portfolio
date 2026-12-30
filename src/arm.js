// The arm that the camera hangs on while you walk. It begins beside his head and points backwards. Walls make it shorter, and
// because it knows where he goes, it has made itself shorter before one of them gets in between.
import { clamp, ease, lerp, smooth, vec3 } from './scene/shared.js';

export const BACK = 3.6; // metres, when nothing is in the way
export const SIDE = 0.62; // from the middle of his head to his right shoulder
export const SKIN = 0.2; // around the camera, so that it does not look into a wall
const LEAST = 0.05;

/* where else it can begin when something is in the way there, the best place first */
const SEATS = [SIDE, SIDE * 0.45, 0, -SIDE * 0.7];
const MOVES = 0.35; // metres that it has to get longer, for each place further down the list

/* seconds it looks ahead, and metres that it may still be longer now than it can be then */
const SOON = [
  [0.06, 0.2],
  [0.13, 0.6],
  [0.26, 1.5],
  [0.42, 2.7],
];
/* radians that you could turn, and metres that it is longer than what a wall there would leave */
const TURNS = [
  [0.16, 0.35],
  [0.36, 1.1],
  [0.6, 2],
];
const PULL = 9; // metres per second that it gets shorter, as long as there is time
const SNATCH = 22; // and when a wall is right beside it
const GROW = 3.4; // how quickly it gets longer again

/* reach: how much of the way between two places is free, as in sight.js */
export function createArm(reach) {
  const from = vec3(); // where it begins
  const start = vec3();
  const to = vec3();
  const next = vec3();
  let [sin, cos, flat, dip] = [0, 1, 1, 0]; // where it points
  let seat = 0;
  let aside = SIDE;
  let long = BACK;
  let last = 0; // where you looked before
  let turning = 0; // radians per second

  function point(yaw, pitch) {
    [sin, cos, flat, dip] = [Math.sin(yaw), Math.cos(yaw), Math.cos(pitch), Math.sin(pitch)];
  }
  /* metres that it can begin beside his head. To the left they are negative */
  function beside(head, wish) {
    const [way, far] = [Math.sign(wish), Math.abs(wish) + SKIN];
    to.set(head.x + cos * way * far, head.y, head.z - sin * way * far);
    return way * Math.max(0, reach(head, to) * far - SKIN);
  }
  const sit = (head, wish) => from.set(head.x + cos * wish, head.y, head.z - sin * wish);
  /* metres that are free behind it, also a little beside it, above it and below it */
  function free(wide = 0, high = 0) {
    const far = BACK + SKIN;
    start.set(from.x + cos * wide * 0.8, from.y + high * 0.8, from.z - sin * wide * 0.8);
    to.copy(from);
    to.x += sin * flat * far + cos * wide;
    to.y += high - dip * far;
    to.z += cos * flat * far - sin * wide;
    return reach(start, to) * far - SKIN;
  }
  const room = () => Math.min(free(), free(SKIN), free(-SKIN), free(0, SKIN), free(0, -SKIN));

  return {
    from,
    get long() {
      return long;
    },
    /*
      head      where his head is
      vx, vz    metres per second that he moves
      yaw       where you look, and pitch
      least     metres until something else than a wall is in the way, from where the arm begins
      fresh     whether there is nothing to move on from
    */
    step(dt, { head, vx, vz, yaw, pitch, least, fresh }) {
      const rate = Math.atan2(Math.sin(yaw - last), Math.cos(yaw - last)) / Math.max(dt, 1e-3);
      turning = fresh ? 0 : ease(turning, clamp(rate, -4, 4), 12, dt);
      last = yaw;
      point(yaw, pitch);

      /* where it has the most room. It stays where it is unless another place is a good deal better */
      const worth = (i, metres) => metres - i * MOVES + (i === seat && !fresh ? MOVES * 0.7 : 0);
      let [best, most, longest] = [0, -9, 0];
      for (let i = 0; i < SEATS.length; i++) {
        if (worth(i, BACK) <= most) continue;
        sit(head, beside(head, SEATS[i]));
        const metres = clamp(room(), 0, BACK);
        if (worth(i, metres) > most) [best, most, longest] = [i, worth(i, metres), metres];
      }
      seat = best;
      /* with his back to a wall it is right behind his head, or he would not be in the picture */
      let side = beside(head, SEATS[seat]) * smooth(0.3, 2, longest);
      let want = BACK;

      /* where he will be in a moment, and where you will look then */
      const speed = Math.hypot(vx, vz);
      if (!fresh && (speed > 0.5 || Math.abs(turning) > 0.3))
        for (const [t, more] of SOON) {
          point(yaw + turning * t, pitch);
          next.set(head.x + vx * t, head.y, head.z + vz * t);
          const way = reach(head, next);
          if (way < 1) next.lerpVectors(head, next, Math.max(0, way - SKIN / (speed * t)));
          const there = beside(next, aside);
          const wide = Math.abs(there) + 2.5 * t;
          if (Math.abs(side) > wide) side = Math.sign(side) * wide;
          sit(next, there);
          want = Math.min(want, room() + more);
        }

      point(yaw, pitch);
      aside = fresh ? side : ease(aside, side, lerp(6, 16, smooth(1.6, 0.5, long)), dt);
      const wall = beside(head, aside);
      if (Math.abs(wall) < Math.abs(aside)) aside = wall;
      sit(head, aside);
      const sees = free(); // any longer, and something would hide him
      const now = room();
      for (const [turn, more] of TURNS)
        for (const way of [turn, -turn]) {
          point(yaw + way, pitch);
          want = Math.min(want, free() + more);
        }
      want = clamp(Math.min(want, now, least(from)), LEAST, BACK);
      if (fresh) long = want;
      else if (want < long) long = Math.max(want, long - (long > now ? SNATCH : PULL) * dt);
      else long = ease(long, want, GROW, dt);
      long = Math.max(LEAST, Math.min(long, sees));
    },
  };
}
