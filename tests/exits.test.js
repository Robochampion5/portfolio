// The frames of light around the doors: they have to be on the wall, lead where they say, and be easy to find.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { brightness, exits, OFF } = await import('../src/exits.js');
const { roomAt, rooms } = await import('../src/rooms.js');
const { DOORS } = await import('../src/ui/plan.js');
const { createWalk } = await import('../src/walk.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const boxes = floor.boxes.map(([cx, cz, hx, hz, y0, y1, yaw]) => {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  /* a point as the box sees it */
  const local = ([x, y, z]) => [(x - cx) * c - (z - cz) * s, y, (x - cx) * s + (z - cz) * c];
  return { local, low: [-hx, y0, -hz], high: [hx, y1, hz] };
});
const nameOf = ({ room, to }) => `${rooms[room].id} to ${rooms[to].id}`;
const EYE = 1.65;

/* metres from a point to the nearest wall, negative inside one */
const toWall = (point) =>
  Math.min(
    ...boxes.map(({ local, low, high }) => {
      const off = local(point).map((v, k) => Math.max(low[k] - v, v - high[k]));
      return Math.max(...off) < 0 ? Math.max(...off) : Math.hypot(...off.map((v) => Math.max(v, 0)));
    }),
  );

/* whether something stands between two points */
const blocked = (from, to) =>
  boxes.some(({ local, low, high }) => {
    const [a, b] = [local(from), local(to)];
    let [first, last] = [0, 1];
    for (let k = 0; k < 3; k++) {
      const way = b[k] - a[k] || 1e-9;
      const [enter, leave] = [(low[k] - a[k]) / way, (high[k] - a[k]) / way].sort((p, q) => p - q);
      first = Math.max(first, enter);
      last = Math.min(last, leave);
    }
    return first <= last;
  });

test('every door has a frame on both sides', () => {
  for (const [, , , , one, other] of DOORS) {
    for (const way of [`${one} to ${other}`, `${other} to ${one}`])
      assert.ok(
        exits.some((exit) => exit.path && nameOf(exit) === way),
        way,
      );
  }
});

test('go through a frame and you are in the room it names, or in front of the next frame that names it', () => {
  for (const exit of exits) {
    const [x, , z] = exit.at(exit.wide / 2, 0, -4.2);
    const here = roomAt(x, z);
    const next = exits.some(
      ({ index, room, to, from }) =>
        index !== exit.index && room === here && to === exit.to && from(x, z) < 5,
    );
    assert.ok(here === exit.to || next, `${nameOf(exit)} ends in ${rooms[here].id}`);
  }
});

test('the light runs around the opening, on the wall and not inside of it', () => {
  for (const exit of exits.filter(({ path }) => path)) {
    for (const [i, from] of exit.path.slice(0, -1).entries()) {
      const to = exit.path[i + 1];
      for (const k of [0.1, 0.5, 0.9]) {
        const point = from.map((v, j) => v + (to[j] - v) * k);
        const gap = toWall(point);
        assert.ok(gap > 0.04 && gap < 0.3, `${nameOf(exit)}: ${gap.toFixed(2)} m from a wall`);
      }
    }
    for (const k of [0.1, 0.9])
      assert.ok(toWall(exit.at(exit.wide * k, 1, -0.2)) > 0.1, `${nameOf(exit)} is not open`);
  }
});

test('every name has a wall behind it and nothing in front', () => {
  for (const exit of exits.filter(({ hasName }) => hasName)) {
    for (const s of [-1.1, 0, 1.1]) {
      for (const up of [0.62, 0.92]) {
        const at = (off) => exit.at(exit.middle + s, exit.high + up, off);
        assert.ok(toWall(at(OFF)) > 0.05, `${nameOf(exit)} is inside a wall`);
        assert.ok(blocked(at(OFF), at(-0.7)), `${nameOf(exit)} hangs in the air`);
        assert.ok(!blocked(at(OFF), at(3)), `something hides ${nameOf(exit)}`);
      }
    }
  }
});

test('wherever you stand, you can see a way out', () => {
  const walk = createWalk(floor.boxes);
  const free = (x, z) => {
    walk.start({ eye: { x, y: EYE, z }, yaw: 0, pitch: 0 });
    return Math.hypot(walk.me.x - x, walk.me.z - z) < 0.05 && walk.me.base > -2.1;
  };
  const canSee = (exit, eye) => {
    const [nx, nz, edge] = exit.wall;
    if (eye[0] * nx + eye[2] * nz - edge < 0.1) return false; // behind it
    const parts = exit.path
      ? [0.15, 0.5, 0.85].map((k) => exit.at(exit.wide * k, exit.high + 0.05, 0.12))
      : [exit.at(exit.middle, exit.high + 0.77, 0.12)];
    return parts.some((part) => !blocked(eye, part));
  };
  /* everywhere you can walk to from the start */
  const [seen, queue] = [new Set(['0 11']), [[0, 11]]];
  let hidden = 0;
  while (queue.length) {
    const [x, z] = queue.pop();
    if (!exits.some((exit) => canSee(exit, [x, EYE, z]))) hidden++;
    for (const [i, j] of [
      [0.5, 0],
      [-0.5, 0],
      [0, 0.5],
      [0, -0.5],
    ]) {
      const next = [x + i, z + j];
      if (seen.has(next.join(' ')) || !free(...next)) continue;
      seen.add(next.join(' '));
      queue.push(next);
    }
  }
  assert.ok(seen.size > 6000, `only ${seen.size} spots reached`);
  assert.ok(hidden / seen.size < 0.01, `no door in sight from ${hidden} of ${seen.size} spots`);
});

test('a frame is soft from far away, and brighter the closer you come', () => {
  assert.ok(brightness(30) > 0.3 && brightness(30) < 0.7);
  assert.equal(brightness(0), 1);
  for (let metres = 0; metres < 30; metres += 0.5)
    assert.ok(brightness(metres) >= brightness(metres + 0.5), `${metres} m`);
});
