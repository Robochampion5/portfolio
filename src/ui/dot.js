// The dot in the middle of the screen, which stands in for the cursor while the mouse turns you, and the words about it.
import { still } from '../device.js';

const $ = (query) => document.querySelector(query);

export function createDot(look) {
  const dot = $('#dot');
  const hint = $('#hint');
  const [how, up, fast] = ['.how', '.up', '.fast'].map((name) => $(`#map ${name}`));
  const say = (el, words) => {
    if (el.textContent !== words) el.textContent = words;
  };
  let click = null; // where it was
  let on = false;

  function start(e) {
    if (on) return;
    click = [e.clientX, e.clientY];
    look.start();
  }
  hint.addEventListener('click', start);

  return {
    start,
    /* quiet: there is something else to say. swims: some keys do something else in the water */
    step(quiet, swims) {
      hint.classList.toggle('on', look.hint && !quiet);
      say(how, look.on ? 'Esc: cursor' : look.possible ? 'Click: look' : 'Drag: look');
      say(up, swims ? 'Space: up' : 'Space: jump');
      say(fast, swims ? 'C: down' : 'Shift: run');
      if (on === look.on) return;
      on = look.on;
      document.body.classList.toggle('looking', on);
      /* the cursor turns into the dot, so that is where it comes from */
      if (on && click && !still) {
        const [x, y] = [click[0] - innerWidth / 2, click[1] - innerHeight / 2];
        dot.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], {
          duration: 420,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        });
      }
      click = null;
    },
  };
}
