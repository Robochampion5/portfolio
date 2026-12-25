// Every sculpture faces whoever looks at it. It turns on the spot, like someone who follows you with their eyes.
import { smooth } from './scene/shared.js';

const FOLLOW = 7; // how quickly it comes round
export const SWAY = 0.12; // radians it moves to and fro by itself, which keeps it alive

/* the way to face, in radians, so that someone at that place sees the front: 0 is south, a quarter turn is east */
export const towards = (east, south) => Math.atan2(east, south);

/* how far to turn in this frame. angle: the way it faces now. east, south: from the sculpture to the visitor */
export function turnBy(angle, east, south, dt) {
  const rest = towards(east, south) - angle;
  const short = Math.atan2(Math.sin(rest), Math.cos(rest));
  /* right below or above it there is no front to show, so it waits until you come out */
  const sure = smooth(0.4, 2.4, Math.hypot(east, south));
  return short * (1 - Math.exp(-FOLLOW * sure * dt));
}
