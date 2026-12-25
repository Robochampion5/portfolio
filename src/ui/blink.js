// A blink: the picture goes black for a moment, and something changes while nobody can see it.
import { still } from '../device.js';
import { smooth } from '../scene/shared.js';

const SHUT = 0.24; // seconds
const DONE = 0.75;

export function createBlink(shutter) {
  let time = -1;
  let then = null;
  return {
    get running() {
      return time >= 0;
    },
    get closing() {
      return time >= 0 && time < SHUT;
    },
    /* does nothing during another blink that has not come to its change yet */
    start(change) {
      if (still) change();
      else if (then) then = ((first) => () => [first(), change()])(then);
      else [time, then] = [0, change];
    },
    step(dt) {
      if (time < 0) return;
      time += dt;
      if (time >= SHUT && then) {
        const change = then;
        then = null;
        change();
      }
      if (time > DONE) time = -1;
      shutter.style.opacity =
        time < 0 ? 0 : time < SHUT ? smooth(0, SHUT * 0.85, time) : 1 - smooth(SHUT + 0.04, DONE, time);
    },
  };
}
