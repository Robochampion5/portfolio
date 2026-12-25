// The ways out of every room. Each one has a frame of light around it, and above that the name of the room it leads to.
import { indexOf, roomAt } from './rooms.js';
import { lerp, ROUND, smooth } from './scene/shared.js';

const SOFT = 0.42; // how bright a frame is from far away. Close up it is 1
const [FAR, CLOSE] = [11, 2.6]; // metres between which it changes
export const GAP = 0.05; // metres between the opening and the light around it
export const OFF = 0.09; // and between the wall and the light
const INNER = ROUND.radius; // metres from the middle of the round room to its wall
const TURNED = 0.3 * Math.SQRT1_2; // half a wall, on the one that stands at 45 degrees

/*
  to      the room it leads to
  feet    both ends of the opening, on the face of the wall: x and z, from left to right as you look at it
  high    height of the opening
  curved  the wall is the round one, and the frame follows it
  frame   false for a beam without a doorway, where there is only a name
  name    false in a low passage, where there is no wall above the door
  middle  where the name goes, in metres from the left foot, if that is not the middle
  parts   the parts of the plan in front of it, if there are two. The first one is where you see it from
*/
const EXITS = [
  /* the hall */
  { to: 'about', feet: [-11.5, 4.2, -11.5, 0.2], high: 3.4 },
  { to: 'contact', feet: [-7.95 + TURNED, 13.45 - TURNED, -10.85 + TURNED, 10.55 - TURNED], high: 4.4 },
  { to: 'line', feet: [11.5, -4.4, 11.5, 9.6], high: 5.6, middle: 6.7 },
  /* the round room, and the lobby behind it */
  { to: 'start', feet: [-15.6, 0.2, -15.6, 4.2], high: 3.4 },
  { to: 'nyaya-setu', feet: [-29.89, -3.59, -26.89, -5.69], high: 4, curved: true },
  { to: 'nyaya-setu', feet: [-32.4, -9.7, -28.6, -9.7], high: 4.2, name: false },
  { to: 'about', feet: [-28.6, -10.3, -32.4, -10.3], high: 4.2 },
  { to: 'munimji', feet: [-12.1, -18.6, -12.1, -13], high: 4.8 },
  { to: 'nyaya-setu', feet: [-11.5, -13, -11.5, -18.6], high: 4.8 },
  { to: 'will-it-sink', feet: [11.5, -20.2, 11.5, -13.4], high: 4.8 },
  /* the stepwell. Its two doors shut while it floods */
  { to: 'munimji', feet: [12.1, -13.4, 12.1, -20.2], high: 4.8 },
  { to: 'line', feet: [30.4, -10.3, 25.8, -10.3], high: 4.6 },
  { to: 'will-it-sink', feet: [25.8, -9.7, 30.4, -9.7], high: 4.6 },
  { to: 'start', feet: [12.1, 9.6, 12.1, -4.4], high: 5.6, middle: 7.3 },
  /* nothing but a beam divides the drying line from ParkNear */
  { to: 'parknear', feet: [23.6, 14.1, 18.6, 14.1], high: 6.05, frame: false },
  { to: 'line', feet: [18.6, 14.7, 23.6, 14.7], high: 6.05, frame: false },
  { to: 'open-source', feet: [12.1, 24.3, 12.1, 17.1], high: 4.8 },
  { to: 'parknear', feet: [11.5, 17.1, 11.5, 24.3], high: 4.8 },
  { to: 'contact', feet: [-11.5, 24, -11.5, 17.4], high: 4.8 },
  { to: 'open-source', feet: [-12.1, 17.4, -12.1, 24], high: 4.8 },
  /* the low passage back to the hall */
  { to: 'start', feet: [-17.75, 14.7, -13.35, 14.7], high: 4.2 },
  { to: 'contact', feet: [-13.35, 14.1, -17.75, 14.1], high: 4.2, name: false },
  {
    to: 'start',
    feet: [-10.85 - TURNED, 10.55 + TURNED, -7.95 - TURNED, 13.45 + TURNED],
    high: 4.4,
    name: false,
    parts: ['about', 'start'],
  },
];

export const exits = EXITS.map(
  ({ to, feet, high, curved = false, frame = true, name = true, middle, parts }, index) => {
    const [x0, z0, x1, z1] = feet;
    const wide = Math.hypot(x1 - x0, z1 - z0);
    const [ux, uz] = [(x1 - x0) / wide, (z1 - z0) / wide];
    const [nx, nz] = [-uz, ux]; // away from the wall
    /* how far a curved wall lies behind the straight line between the feet */
    const behind = (s) =>
      curved ? Math.sqrt(INNER ** 2 - (s - wide / 2) ** 2) - Math.sqrt(INNER ** 2 - (wide / 2) ** 2) : 0;
    /* a point near the wall: metres from the left foot, up, and away from the wall */
    const at = (s, y, off) => {
      const out = off - behind(s);
      return [x0 + ux * s + nx * out, y, z0 + uz * s + nz * out];
    };

    /* the light: up one side, across, and down the other */
    const [left, right, top] = [-GAP, wide + GAP, high + GAP];
    const bends = curved ? 10 : 1;
    const across = Array.from({ length: bends + 1 }, (_, i) => at(lerp(left, right, i / bends), top, OFF));
    const rooms = parts?.map(indexOf) ?? [roomAt((x0 + x1) / 2 + nx, (z0 + z1) / 2 + nz)];
    return {
      index,
      rooms, // where its light falls
      room: rooms[0], // where you see it from
      to: indexOf(to),
      feet,
      wide,
      high,
      depth: behind(wide / 2),
      wall: [nx, nz, x0 * nx + z0 * nz], // the plane it is on: a spot is in front of it if x * nx + z * nz is more than the last
      middle: middle ?? wide / 2,
      hasName: name,
      path: frame ? [at(left, 0, OFF), ...across, at(right, 0, OFF)] : null,
      at,
      /* metres to it, over the floor */
      from(x, z) {
        const [dx, dz] = [x - x0, z - z0];
        const s = Math.min(wide, Math.max(0, dx * ux + dz * uz));
        return Math.hypot(dx - ux * s, dz - uz * s);
      },
    };
  },
);

/* soft from far away, and brighter as you come closer */
export const brightness = (metres) => lerp(SOFT, 1, smooth(FAR, CLOSE, metres));
