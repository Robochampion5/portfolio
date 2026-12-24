// The scroll wheel on the left: it follows the page, stretches with speed, and can be dragged or clicked.
import { still } from '../device.js';
import { clamp } from '../scene/shared.js';

export function createWheel(el, names, scroll) {
  el.innerHTML = names.map((name) => `<i><span>${name}</span></i>`).join('') + '<b></b>';
  const bars = [...el.querySelectorAll('i')];
  const thumb = el.querySelector('b');
  let grab = null;
  let lit = 0;
  let drawn = '';
  bars[0].classList.add('now');

  /* the position under the pointer */
  const under = (e) => {
    const first = bars[0].getBoundingClientRect();
    const step = bars[1].getBoundingClientRect().top - first.top;
    return clamp((e.clientY - first.top - first.height / 2) / step, 0, scroll.last);
  };

  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('held');
    grab = { y: e.clientY, moved: false };
  });
  el.addEventListener('pointermove', (e) => {
    if (!grab) return;
    if (Math.abs(e.clientY - grab.y) > 4) grab.moved = true;
    if (grab.moved) scrollTo({ top: scroll.offsetOf(under(e)), behavior: 'instant' });
  });
  const release = (e) => {
    if (!grab) return;
    grab = null;
    el.classList.remove('held');
    scrollTo({ top: scroll.offsetOf(Math.round(under(e))), behavior: still ? 'instant' : 'smooth' });
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);

  return {
    get held() {
      return grab !== null;
    },
    /* position: where the page is. speed: sections per second */
    update(position, speed) {
      const near = Math.round(position);
      if (near !== lit && bars[near]) {
        bars[lit].classList.remove('now');
        bars[(lit = near)].classList.add('now');
      }
      const tall = 1 + Math.min(speed * 0.5, 0.9);
      const next = [position.toFixed(3), tall.toFixed(2), (1.5 - tall / 2).toFixed(2)];
      if (next.join() === drawn) return;
      drawn = next.join();
      thumb.style.setProperty('--p', next[0]);
      thumb.style.setProperty('--v', next[1]);
      thumb.style.setProperty('--w', next[2]);
    },
  };
}
