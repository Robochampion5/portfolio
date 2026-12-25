// Looking around like in a game. A click hides the cursor, and from then on the mouse turns you.
// Escape gives the cursor back: the browser takes care of that, and tells people about it.
import { touch } from './device.js';

const SPEED = 0.0022; // radians for every pixel the mouse moves
const JUMP = 400; // pixels at once. No hand does that, but some browsers report it
const HINT = 9; // seconds
const SCROLL = 40; // pixels. Less than that is a finger that brushes the wheel

/*
  pointer  where the cursor is, from -1 to 1. The middle, while it is hidden
  pose     the present view
  busy     whether something is open that needs the cursor
*/
export function createLook({
  page = document,
  canvas,
  walk,
  pointer,
  pose,
  busy,
  now = () => performance.now(),
}) {
  const { me } = walk;
  let on = false;
  let possible = !touch && typeof canvas.requestPointerLock === 'function';
  let tried = false;
  let again = false; // the cursor is only needed for a while
  let walked = 0; // seconds
  let shown = -1e9; // when the cursor came back
  let rolled = { much: 0, at: 0 };

  function refused() {
    if (!tried) possible = false; // right after an Escape a browser says no as well, but only for a second
  }
  function hide() {
    try {
      canvas.requestPointerLock()?.catch?.(refused);
    } catch {
      refused();
    }
  }
  page.addEventListener('pointerlockerror', refused);

  page.addEventListener('pointerlockchange', () => {
    if (on === (page.pointerLockElement === canvas)) return;
    on = me.looks = !on;
    me.owed = [0, 0];
    if (on) {
      tried = true;
      /* the view leaned towards the cursor. It stays like that, although there is no cursor any more */
      Object.assign(me, { yaw: pose.yaw, pitch: pose.pitch });
      Object.assign(pointer, { x: 0, y: 0, slowX: 0, slowY: 0 });
    } else shown = now();
  });

  return {
    get on() {
      return on;
    },
    get possible() {
      return possible;
    },
    /* whether to say that a click does something */
    get hint() {
      return possible && !tried && me.on && !busy() && walked < HINT;
    },
    start() {
      if (possible && !on && me.on) hide();
    },
    move({ movementX, movementY }) {
      if (Math.hypot(movementX, movementY) < JUMP) walk.turn(movementX * SPEED, -movementY * SPEED);
    },
    /* returns whether Escape was for the cursor. Most browsers keep that one to themselves, but not all */
    escape() {
      if (on) page.exitPointerLock();
      return on || now() - shown < 300;
    },
    /* whether that was a real scroll */
    scrolled({ deltaY, deltaMode }) {
      if (now() - rolled.at > 400) rolled.much = 0;
      rolled = { much: rolled.much + Math.abs(deltaY) * (deltaMode ? 30 : 1), at: now() };
      return rolled.much > SCROLL;
    },
    step(dt) {
      walked = me.on ? walked + dt : 0;
      if (on && (!me.on || busy())) {
        again = me.on;
        page.exitPointerLock();
      } else if (!me.on) again = false;
      else if (again && !on && !busy()) {
        again = false;
        hide();
      }
    },
  };
}
