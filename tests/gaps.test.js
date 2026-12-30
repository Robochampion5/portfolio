// Gaps that nobody fits through are closed for his body.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withoutGaps } from '../src/gaps.js';

/* a solid box: from and to, in metres east, south and up */
const box = (x, z, y, turn = 0) => [
  ...[(x[0] + x[1]) / 2, (z[0] + z[1]) / 2],
  ...(turn ? [(z[1] - z[0]) / 2, (x[1] - x[0]) / 2] : [(x[1] - x[0]) / 2, (z[1] - z[0]) / 2]),
  ...[y[0], y[1], turn, 0, 0, 0, 0, 0, 1],
];
const added = (...boxes) => withoutGaps(boxes, 0.56).slice(boxes.length);
const round = (list) => list.map((v) => Math.round(v * 100) / 100);

test('between a wall and a crate it is as high as the crate, and as long as both of them', () => {
  const wall = box([0, 0.6], [-5, 5], [0, 7]);
  const crate = box([0.8, 2], [1, 3], [0, 1]);
  for (const pair of [
    [wall, crate],
    [crate, wall],
  ]) {
    const [gap, ...more] = added(...pair);
    assert.deepEqual(round(gap.slice(0, 6)), [0.7, 2, 0.1, 1, 0, 1]);
    assert.equal(gap[12], 1);
    assert.equal(more.length, 0);
  }
});

test('it does not matter which way round a wall was drawn', () => {
  const wall = box([-5, 5], [0, 0.6], [0, 7], -Math.PI / 2);
  const crate = box([1, 3], [0.9, 2], [0, 1.2]);
  assert.deepEqual(round(added(wall, crate)[0].slice(0, 6)), [2, 0.75, 1, 0.15, 0, 1.2]);
});

test('a way that is wide enough stays open, and so does what touches, is far apart, or is over his head', () => {
  const wall = box([0, 0.6], [-5, 5], [0, 7]);
  assert.equal(added(wall, box([1.2, 2], [1, 3], [0, 1])).length, 0, 'wide enough');
  assert.equal(added(wall, box([0.6, 2], [1, 3], [0, 1])).length, 0, 'touches');
  assert.equal(added(wall, box([0.8, 2], [6, 7], [0, 1])).length, 0, 'not beside each other');
  assert.equal(added(wall, box([0.8, 2], [1, 3], [5, 6])).length, 0, 'over his head');
  assert.equal(added(box([0, 1], [0, 1], [0, 1]), box([1.2, 2], [0, 1], [2, 3])).length, 0, 'not as high');
});
