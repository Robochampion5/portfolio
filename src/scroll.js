// The scroll position as a number: 2.5 is halfway between the third and the fourth section.
import { clamp, smooth } from './scene/shared.js';

export function createScroll(elements) {
  const last = elements.length - 1;
  let tops = [];

  return {
    last,
    measure() {
      tops = elements.map((el) => el.offsetTop);
    },
    position() {
      const y = scrollY;
      for (let i = 0; i < last; i++) if (y < tops[i + 1]) return i + (y - tops[i]) / (tops[i + 1] - tops[i]);
      return last;
    },
    /* page offset, in pixels, of a position */
    offsetOf(position) {
      const p = clamp(position, 0, last);
      const i = Math.min(last - 1, Math.floor(p));
      return tops[i] + (p - i) * (tops[i + 1] - tops[i]);
    },
    /* the same number, but it rests on whole sections for the first stretch of each one */
    settled(position) {
      const i = Math.min(last, Math.floor(position));
      return i + smooth(0.2, 1, position - i);
    },
  };
}
