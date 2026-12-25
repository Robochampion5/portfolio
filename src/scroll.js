// The scroll position as a number: 2.5 is halfway from the third to the fourth room.
import { clamp, lerp, smooth } from './scene/shared.js';

export function createScroll(elements, stays) {
  const last = elements.length - 1; // from there to the end of the page the way leads back to the start
  let tops = [];

  return {
    last,
    measure() {
      tops = elements.map((el) => el.offsetTop);
      tops.push(Math.max(tops[last] + 1, document.documentElement.scrollHeight - innerHeight)); // the end of the page
    },
    position() {
      const y = Math.max(0, scrollY);
      for (let i = 0; i <= last; i++) if (y < tops[i + 1]) return i + (y - tops[i]) / (tops[i + 1] - tops[i]);
      return last + 1;
    },
    /* page offset, in pixels, of a position */
    offsetOf(position) {
      const p = clamp(position, 0, last + 1);
      const i = Math.min(last, Math.floor(p));
      return tops[i] + (p - i) * (tops[i + 1] - tops[i]);
    },
    /* the same number, but it rests on whole rooms for the first stretch of each one */
    settled(position) {
      const i = Math.min(last, Math.floor(position));
      return i + smooth(stays[i], 1, position - i);
    },
    /* and back: where on the page the ride is at a given place */
    unsettled(place) {
      const i = Math.min(last, Math.floor(place));
      const k = 0.5 - Math.sin(Math.asin(clamp(1 - 2 * (place - i), -1, 1)) / 3); // undo smooth()
      return place - i < 1e-4 ? i : i + lerp(stays[i], 1, k);
    },
  };
}
