// What you can point at is what you can see: nothing behind a wall.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { createSight } = await import('../src/sight.js');
const { SPOT } = await import('../src/table.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const sees = createSight(floor.boxes);
const eye = (x, z) => ({ x, y: 1.65, z });
const print = { x: 31, y: 2.6, z: 2.2 }; // the one in the middle of the line
const sheet = { x: SPOT.x, y: SPOT.y + 0.02, z: SPOT.z };

test('you see the prints from everywhere on the drying line, and from ParkNear, which is open to it', () => {
  for (const [x, z] of [
    [20, 2.2],
    [16, 6.5],
    [26, -4],
    [28, 8],
    [27, 17],
  ])
    assert.ok(sees(eye(x, z), print), `from ${x}, ${z}`);
});

test('you do not see them from the stepwell, or from behind the wall they hang on', () => {
  for (const [x, z] of [
    [24, -12],
    [20, -14],
    [31, -12],
    [31, 15],
    [34.5, 2.2],
  ])
    assert.ok(!sees(eye(x, z), print), `from ${x}, ${z}`);
});

test('you see the resume from all around the table, also when it lies flat', () => {
  for (let k = 0; k < 24; k++) {
    const angle = (k / 24) * 2 * Math.PI;
    const from = eye(SPOT.x + 2.2 * Math.cos(angle), SPOT.z + 2.2 * Math.sin(angle));
    assert.ok(sees(from, sheet), `from ${from.x.toFixed(1)}, ${from.z.toFixed(1)}`);
  }
});

test('a wall that stands at an angle hides what is behind it, and only that', () => {
  const [x, z, long, thick, turn] = [0, 0, 2, 0.1, Math.PI / 4];
  const seesPast = createSight([[x, z, long, thick, 0, 3, turn]]);
  assert.ok(!seesPast(eye(-1, -1), { x: 1, y: 1, z: 1 }), 'straight through it');
  assert.ok(seesPast(eye(-1, -1), { x: -0.4, y: 1, z: -0.4 }), 'in front of it');
  assert.ok(seesPast(eye(-1, -1), { x: 1, y: 9, z: 1 }), 'over it');
  assert.ok(seesPast(eye(3, -3), { x: 4, y: 1, z: 0 }), 'past its end');
});
