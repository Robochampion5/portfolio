// Labels decode themselves, one character at a time.
import { still } from '../device.js';

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/\\<>+=';
const STEP = 30; // milliseconds per character
const running = new WeakMap();

export function decode(el) {
  const state = running.get(el) ?? { text: el.textContent.trim(), run: 0 };
  running.set(el, state);
  const { text } = state;
  if (el.tagName === 'H2') el.setAttribute('aria-label', text);
  if (still) return;

  const run = ++state.run;
  const start = performance.now();
  (function next() {
    if (state.run !== run) return; // a newer run has taken over
    const typed = Math.floor((performance.now() - start) / STEP);
    const done = Math.max(0, typed - 5);
    if (done >= text.length) {
      el.textContent = text;
      return;
    }
    const noise = [...text.slice(done, typed)]
      .map((c) => (c === ' ' ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
      .join('');
    el.textContent = text.slice(0, done) + noise + (typed <= text.length ? '\u258C' : '');
    setTimeout(next, STEP);
  })();
}
