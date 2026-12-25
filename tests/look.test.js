// Looking around like in a game: the mouse turns you, A and D step sideways, and the cursor is there again whenever you need it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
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
