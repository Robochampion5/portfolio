// Holding, letting go, and the clock that starts when the drop lands.
import { gate } from './gate.js';

const HOLD = 1.5; // seconds the button has to be held
const ARRIVAL = 2.75; // seconds after landing when the page itself appears

export function createOpening({ landingHeight, onArrive }) {
  const button = document.querySelector('#enter');
  const skipButton = document.querySelector('#skip');
  let pressed = false;
  let automatic = false; // started by a click without a pointer, such as from a screen reader
  let spaceDown = false;

  const opening = {
    hold: 0, // 0 to 1
    released: false,
    time: -1, // seconds since the drop landed, -1 before that
    arrived: false, // the page can be used

    step(dt) {
      if (!opening.released) {
        const change = pressed || automatic ? dt / HOLD : -dt * 1.4;
        opening.hold = Math.min(1, Math.max(0, opening.hold + change));
        gate.hold(opening.hold);
        if (opening.hold >= 1) release();
      } else if (opening.time >= 0) {
        opening.time += dt;
        if (opening.time > ARRIVAL) arrive();
      }
    },

    skip() {
      if (opening.arrived) return;
      opening.released = true;
      opening.time = 90; // long past every part of the show
      arrive();
    },
  };

  function release() {
    opening.released = true;
    pressed = false;
    gate.fall(landingHeight()).then(() => {
      if (opening.time < 0) opening.time = 0;
    });
  }

  function arrive() {
    if (opening.arrived) return;
    opening.arrived = true;
    document.documentElement.classList.remove('gated');
    setTimeout(gate.end, 60);
    onArrive();
  }

  button.addEventListener('pointerdown', (e) => {
    if (!gate.opened || e.button) return;
    pressed = true;
    button.setPointerCapture(e.pointerId);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(name, () => {
      pressed = false;
    });
  }
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  button.addEventListener('click', (e) => {
    if (!e.detail && gate.opened) automatic = true;
  });
  skipButton.addEventListener('click', opening.skip);

  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && gate.opened) opening.skip();
    /* keep swallowing the space bar until it is let go, or the page would start scrolling */
    if (e.key !== ' ' || (opening.released && !spaceDown) || document.activeElement === skipButton) return;
    e.preventDefault();
    spaceDown = true;
    pressed = !opening.released && gate.opened;
  });
  addEventListener('keyup', (e) => {
    if (e.key !== ' ') return;
    if (spaceDown) e.preventDefault();
    pressed = spaceDown = false;
  });
  addEventListener('blur', () => {
    pressed = spaceDown = false;
  });

  return opening;
}
