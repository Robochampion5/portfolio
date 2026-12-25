// Looking around like in a game: the mouse turns you, A and D step sideways, and the cursor is there again whenever you need it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { createLook } = await import('../src/look.js');
const { rooms } = await import('../src/rooms.js');
const { createWalk } = await import('../src/walk.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} instead of ${b}`);
const key = (name) => ({ key: name, shiftKey: false });

/* someone in the middle of the drying line, looking north, with nothing around them */
function visitor({ looks }) {
  const walk = createWalk(floor.boxes);
  walk.start({ eye: { x: 16, y: 1.65, z: 6.5 }, yaw: 0, pitch: 0 });
  walk.me.looks = looks;
  return walk;
}
const pass = (walk, seconds, fps = 60) => {
  for (let i = 0; i < seconds * fps; i++) walk.step(1 / fps);
};

test('while the mouse turns you, A and D step sideways and the arrow keys still turn', () => {
  const walk = visitor({ looks: true });
  walk.press(key('d'));
  pass(walk, 1);
  assert.ok(walk.me.x > 17.5, `D: only ${(walk.me.x - 16).toFixed(2)} m to the right`);
  near(walk.me.z, 6.5, 0.01, 'D goes straight to the side');
  near(walk.me.yaw, 0, 0.001, 'D turned the view');
  walk.release(key('d'));
  walk.press(key('ArrowRight'));
  pass(walk, 0.5);
  assert.ok(walk.me.yaw < -0.5, 'the right arrow turns to the right');
});

test('walking and stepping sideways at once is not faster than walking', () => {
  const walk = visitor({ looks: true });
  walk.press(key('w'));
  walk.press(key('d'));
  pass(walk, 0.6);
  const [x, z] = [walk.me.x, walk.me.z];
  pass(walk, 0.5);
  const pace = Math.hypot(walk.me.x - x, walk.me.z - z) / 0.5;
  assert.ok(pace > 2.9 && pace < 3.45, `${pace.toFixed(2)} m per second`);
});

test('the mouse turns you by the same angle on a slow and on a fast screen, and it is all there at once', () => {
  for (const fps of [30, 60, 120, 240]) {
    const walk = visitor({ looks: true });
    /* a quarter turn to the right and a little up, spread over a fifth of a second */
    const frames = fps / 5;
    for (let i = 0; i < frames; i++) {
      walk.turn(Math.PI / 2 / frames, 0.3 / frames);
      walk.step(1 / fps);
    }
    assert.ok(walk.me.yaw < -1.3, `${fps} fps: lags behind the hand, ${walk.me.yaw.toFixed(2)}`);
    pass(walk, 0.15, fps);
    near(walk.me.yaw, -Math.PI / 2, 0.01, `${fps} fps, to the right`);
    near(walk.me.pitch, 0.3, 0.01, `${fps} fps, up`);
  }
});

test('you can look up and down as far as a neck allows', () => {
  const walk = visitor({ looks: true });
  walk.turn(0, 9);
  pass(walk, 1);
  assert.ok(walk.me.pitch > 1 && walk.me.pitch < 1.4, `up ${walk.me.pitch.toFixed(2)}`);
  walk.turn(0, -18);
  pass(walk, 1);
  assert.ok(walk.me.pitch < -1 && walk.me.pitch > -1.4, `down ${walk.me.pitch.toFixed(2)}`);
});

test('while you walk, your head stays where the mouse put it, and without the mouse it comes level again', () => {
  for (const looks of [true, false]) {
    const walk = visitor({ looks });
    walk.me.pitch = 0.5;
    walk.press(key('w'));
    pass(walk, 2);
    if (looks) near(walk.me.pitch, 0.5, 0.001, 'with the mouse');
    else assert.ok(walk.me.pitch < 0.2, `without it: ${walk.me.pitch.toFixed(2)}`);
  }
});

test('stepping sideways gets you neither into a sculpture nor through a wall', () => {
  const walk = createWalk(floor.boxes);
  for (const { id, shape, stage } of rooms) {
    if (shape === null) continue;
    for (let k = 0; k < 8; k++) {
      const angle = (k / 8) * 2 * Math.PI;
      const [x, z] = [stage[0] + 4 * Math.cos(angle), stage[2] + 4 * Math.sin(angle)];
      walk.start({ eye: { x, y: 1.7, z }, yaw: 0, pitch: 0 });
      walk.me.looks = true;
      walk.press(key('d'));
      for (let i = 0; i < 400; i++) {
        /* the sculpture stays on your right for two seconds. Then you step away from it, until a wall stops you */
        const right = i < 120 ? 1 : -1;
        walk.me.yaw = Math.atan2(right * (walk.me.z - stage[2]), right * (stage[0] - walk.me.x));
        walk.step(1 / 60);
        const far = Math.hypot(walk.me.x - stage[0], walk.me.z - stage[2]);
        if (i > 30)
          assert.ok(far > 3.4, `${id} from ${angle.toFixed(1)}: ${far.toFixed(2)} m from its middle`);
        const inside = Math.abs(walk.me.x) < 35.4 && walk.me.z > -23.4 && walk.me.z < 26.8;
        assert.ok(inside, `${id}: outside at ${walk.me.x.toFixed(1)}, ${walk.me.z.toFixed(1)}`);
      }
      walk.held.clear();
    }
  }
});

/* a page that hides the cursor a moment after it was asked to, and shows it again on Escape, like a browser */
function visit({ refuses = false, walking = true } = {}) {
  const page = new EventTarget();
  const tell = (name) => page.dispatchEvent(new Event(name));
  const hide = (canvas) =>
    setTimeout(() => {
      if (page.pointerLockElement === canvas) return;
      page.pointerLockElement = canvas;
      tell('pointerlockchange');
    });
  page.pointerLockElement = null;
  page.exitPointerLock = () => hide(null);
  const canvas = {
    async requestPointerLock() {
      if (!refuses) return hide(canvas);
      tell('pointerlockerror');
      throw new DOMException('not here', 'SecurityError');
    },
  };
  const walk = visitor({ looks: false });
  if (!walking) walk.stop();
  const pointer = { x: 0.6, y: -0.2, slowX: 0.6, slowY: -0.2 };
  const pose = { yaw: walk.me.yaw - 0.1, pitch: walk.me.pitch - 0.02 }; // the view leans towards the cursor
  const open = { plan: false };
  let ms = 1000;
  const look = createLook({ page, canvas, walk, pointer, pose, busy: () => open.plan, now: () => ms });
  return {
    ...{ walk, look, pointer, pose, open, escape: page.exitPointerLock },
    hidden: () => page.pointerLockElement === canvas,
    /* a few frames */
    async wait(seconds = 0.1) {
      for (let i = 0; i < seconds * 60; i++) {
        look.step(1 / 60);
        if (walk.me.on) walk.step(1 / 60);
        ms += 1000 / 60;
        if (i % 3 === 0) await new Promise((done) => setTimeout(done));
      }
      await new Promise((done) => setTimeout(done, 2));
    },
  };
}
const moved = (x, y) => ({ movementX: x, movementY: y });

test('a click on foot hides the cursor, and the view does not move by itself', async () => {
  const { look, walk, pointer, pose, hidden, wait } = visit();
  const seen = [pose.yaw, pose.pitch];
  look.start();
  await wait();
  assert.ok(hidden() && look.on && walk.me.looks);
  near(walk.me.yaw, seen[0], 1e-9, 'the way you look');
  near(walk.me.pitch, seen[1], 1e-9, 'and how high');
  assert.deepEqual(pointer, { x: 0, y: 0, slowX: 0, slowY: 0 }, 'it aims from the middle of the screen');
});

test('the mouse to the right turns you right, away from you is up, and you can turn all the way round', async () => {
  const { look, walk, wait } = visit();
  look.start();
  await wait();
  const { yaw, pitch } = walk.me;
  for (let i = 0; i < 10; i++) look.move(moved(30, -10));
  await wait(0.2);
  assert.ok(walk.me.yaw < yaw - 0.4 && walk.me.yaw > yaw - 1, `turned by ${(yaw - walk.me.yaw).toFixed(2)}`);
  assert.ok(walk.me.pitch > pitch + 0.1, `up by ${(walk.me.pitch - pitch).toFixed(2)}`);
  for (let i = 0; i < 100; i++) look.move(moved(30, 0));
  await wait(0.2);
  assert.ok(walk.me.yaw < yaw - 2 * Math.PI, 'round and round');
});

test('a jump that no hand can make is ignored', async () => {
  const { look, walk, wait } = visit();
  look.start();
  await wait();
  const { yaw } = walk.me;
  look.move(moved(-1800, 40));
  await wait(0.2);
  near(walk.me.yaw, yaw, 1e-9, 'turned');
});

test('Escape gives the cursor back, and you are still on foot', async () => {
  const { look, walk, hidden, escape, wait } = visit();
  look.start();
  await wait();
  assert.ok(look.on);
  escape();
  await wait();
  assert.ok(!hidden() && !look.on && !walk.me.looks && walk.me.on);
  await wait(3);
  assert.ok(!look.on, 'it does not come back by itself');
  look.start();
  await wait();
  assert.ok(look.on, 'but with a click');
});

test('the same Escape does not also end the walk, in browsers that pass it on to the page', async () => {
  const { look, escape, wait } = visit();
  assert.ok(!look.escape(), 'nothing is hidden, so Escape ends the walk');
  look.start();
  await wait();
  escape();
  await wait(0.05);
  assert.ok(look.escape(), 'right after the browser has shown the cursor');
  await wait(0.6);
  assert.ok(!look.escape(), 'the next one ends the walk');
});

test('Escape works too if the browser leaves it to the page', async () => {
  const { look, walk, hidden, wait } = visit();
  look.start();
  await wait();
  assert.ok(look.escape());
  await wait();
  assert.ok(!hidden() && !look.on && walk.me.on);
  await wait(2);
  assert.ok(!hidden(), 'and it stays that way');
});

test('the plan and the resume get the cursor for as long as they are open', async () => {
  const { look, walk, open, hidden, wait } = visit();
  look.start();
  await wait();
  open.plan = true;
  await wait();
  assert.ok(!hidden() && !look.on);
  await wait(2);
  assert.ok(!hidden(), 'still open');
  open.plan = false;
  await wait();
  assert.ok(look.on && walk.me.looks, 'and you carry on where you were');
});

test('back on the ride the cursor is there again, and stays', async () => {
  const { look, walk, hidden, wait } = visit();
  look.start();
  await wait();
  walk.stop();
  await wait();
  assert.ok(!hidden() && !look.on);
  walk.start({ eye: { x: 16, y: 1.65, z: 6.5 }, yaw: 0, pitch: 0 });
  await wait(1);
  assert.ok(!hidden(), 'the next walk starts with a cursor');
});

test('a click on the ride does nothing', async () => {
  const { look, hidden, wait } = visit({ walking: false });
  look.start();
  await wait();
  assert.ok(!hidden() && !look.on);
});

test('a browser that says no: everything stays as it was, and nobody is told to click any more', async () => {
  const { look, walk, wait } = visit({ refuses: true });
  await wait();
  assert.ok(look.possible && look.hint);
  look.start();
  await wait();
  assert.ok(!look.on && !walk.me.looks && !look.possible && !look.hint);
});

test('the hint is there for the first seconds of a walk, until someone has tried it', async () => {
  const { look, walk, open, escape, wait } = visit();
  await wait();
  assert.ok(look.hint);
  open.plan = true;
  assert.ok(!look.hint, 'not on top of the plan');
  open.plan = false;
  await wait(20);
  assert.ok(!look.hint, 'not for ever');
  walk.stop();
  await wait();
  walk.start({ eye: { x: 16, y: 1.65, z: 6.5 }, yaw: 0, pitch: 0 });
  await wait();
  assert.ok(look.hint, 'again on the next walk');
  look.start();
  await wait();
  assert.ok(!look.hint);
  escape();
  await wait();
  assert.ok(!look.hint, 'you know it now');
});

test('a finger that brushes the wheel does not end the walk, and a real scroll does', async () => {
  const { look, wait } = visit();
  look.start();
  await wait();
  assert.ok(!look.scrolled({ deltaY: 2, deltaMode: 0 }));
  await wait(1);
  assert.ok(!look.scrolled({ deltaY: -3, deltaMode: 0 }));
  await wait(1);
  assert.ok(look.scrolled({ deltaY: 100, deltaMode: 0 }), 'a notch of a wheel');
  await wait(1);
  assert.ok(look.scrolled({ deltaY: 3, deltaMode: 1 }), 'the same, counted in lines');
  await wait(1);
  const swipe = Array.from({ length: 9 }, () => look.scrolled({ deltaY: 7, deltaMode: 0 }));
  assert.ok(!swipe[0] && swipe.at(-1), 'two fingers on a trackpad');
});
