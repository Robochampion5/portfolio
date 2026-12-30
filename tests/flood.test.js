// The stepwell may flood up to the ceiling, but the water has to stay in there, and nobody may be locked in.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { CAR, carAt, createFlood, GATES, onRide, toGate } = await import('../src/flood.js');
const { createRide } = await import('../src/ride.js');
const { indexOf, rooms } = await import('../src/rooms.js');
const { TANK, uniforms, WELL } = await import('../src/scene/shared.js');
const { createWalk } = await import('../src/walk.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const ride = createRide(floor.loop, rooms);
const FLOOD = indexOf('will-it-sink');
const doors = [
  ride.crossing(FLOOD - 1, (x) => x > GATES[0].x) - FLOOD,
  ride.crossing(FLOOD, (x, z) => z > GATES[1].z) - FLOOD,
];
const EDGE = 0.02; // metres above the floor

/* the gates and the water, whatever happens */
function holds({ level, open }, when) {
  assert.ok(
    level < EDGE || open < 0.01,
    `${when}: ${level.toFixed(2)} m of water at a gate that is ${open.toFixed(2)} open`,
  );
  assert.ok(level >= TANK.low - 1e-6 && level <= TANK.full + 1e-6, `${when}: level ${level}`);
}

test('standing still, it floods the whole room in less than ten seconds', () => {
  const flood = createFlood();
  const eye = { x: 15.3, z: -12.7 };
  let time = 0;
  while (flood.level < TANK.full - 0.05) {
    flood.step(1 / 60, { ...onRide(0, 0, doors), eye });
    holds(flood, `${time.toFixed(1)} s`);
    assert.ok((time += 1 / 60) < 10, `still at ${flood.level.toFixed(2)} m`);
  }
  assert.ok(time > 5, 'too fast to see it');
});

test('on the ride, the water is gone before the camera goes through a door, however fast you scroll', () => {
  for (const seconds of [0.15, 0.5, 2, 9]) {
    for (const way of [1, -1]) {
      const flood = createFlood();
      const step = 1 / 60;
      for (let t = 0; t < 12; t += step)
        flood.step(step, { ...onRide(0, 0.3, doors), eye: { x: 15.3, z: -12.7 } });
      assert.ok(flood.level > 4);
      for (let t = 0; t <= seconds; t += step) {
        const place = way * (t / seconds);
        const room = way > 0 ? 0.5 + 0.5 * place : 0;
        const { x, y, z } = ride.at(FLOOD + place).eye;
        flood.step(step, { ...onRide(place, room, doors), eye: { x, z } });
        holds(flood, `${place.toFixed(2)} rooms on`);
        const near = Math.min(...GATES.map((gate) => Math.abs(toGate(gate, x, z))));
        if (near > 0.6) continue;
        assert.ok(flood.open > 0.95, `a gate is only ${flood.open.toFixed(2)} open when the camera is in it`);
        assert.ok(flood.level < y - 1);
      }
    }
  }
});

/* walk along points on the floor, always towards the next one */
function hike(path, { hurry = false } = {}) {
  const flood = createFlood();
  const walk = createWalk(floor.boxes);
  const { me } = walk;
  walk.start({ eye: { x: path[0][0], y: 1.7, z: path[0][1] }, yaw: 0, pitch: 0 });
  me.hurry = hurry;
  let deepest = 0;
  let time = 0;
  for (const [x, z, wait = 0] of path.slice(1)) {
    walk.held.add('forward');
    for (let left = 30; Math.hypot(me.x - x, me.z - z) > 0.5; left -= 1 / 60) {
      assert.ok(left > 0, `stuck at ${me.x.toFixed(1)}, ${me.z.toFixed(1)} on the way to ${x}, ${z}`);
      me.yaw = Math.atan2(me.x - x, me.z - z);
      step();
    }
    walk.held.clear();
    for (let t = 0; t < wait; t += 1 / 60) step();
  }
  function step() {
    walk.step(1 / 60);
    const inside = me.x > TANK.x0 && me.x < TANK.x1 && me.z > TANK.z0 && me.z < TANK.z1;
    flood.step(1 / 60, { inside, eye: me, walking: me.going });
    walk.gate = flood.open;
    uniforms.uWater.value = flood.level;
    holds(flood, `on foot at ${me.x.toFixed(1)}, ${me.z.toFixed(1)}`);
    if (!inside) assert.ok(me.base < 0.6, `carried up to ${me.base.toFixed(2)} m outside the room`);
    deepest = Math.max(deepest, inside ? flood.level - me.base - 1.65 : 0);
    time += 1 / 60;
  }
  uniforms.uWater.value = -9;
  return { deepest, time };
}

test('on foot you get in, under water, and out again by either door', () => {
  const west = [8, -16.8];
  const south = [28.1, -6];
  for (const [from, to, inner] of [
    [west, south, [28.1, -12.6]],
    [south, west, [13.4, -16.8]],
    [west, west, [13.4, -16.8]],
  ]) {
    for (const hurry of [false, true]) {
      const door = from === west ? [13.6, -16.8] : [28.1, -12.4];
      const { deepest } = hike([from, door, [17.5, -12.4, 9], inner, to], { hurry });
      assert.ok(deepest > 1.5, `the head was only ${deepest.toFixed(2)} m under water`);
    }
  }
});

test('nobody is kept waiting at a gate for long', () => {
  const slow = hike([
    [8, -16.8],
    [13.6, -16.8],
    [17.5, -12.4, 9],
    [28.1, -12.6],
    [28.1, -6],
  ]);
  assert.ok(slow.time < 9 + 24, `${slow.time.toFixed(0)} s`);
});

test('the car lifts off with the water and stays in the middle of it', () => {
  const middle = (WELL.floor + TANK.full) / 2;
  const half = (CAR.low + CAR.high) / 2;
  assert.equal(carAt(TANK.low), WELL.floor, 'while it is dry, it stands in the well');
  assert.ok(Math.abs(carAt(TANK.full) + half - middle) < 0.02, 'halfway between the bottom and the surface');
  let before = WELL.floor;
  for (let level = TANK.low; level < TANK.full; level += 0.01) {
    const height = carAt(level);
    assert.ok(height >= before && height - before < 0.0105, `it jumps at ${level.toFixed(2)}`);
    assert.ok(height + half <= middle + 0.001, `above the middle at ${level.toFixed(2)}`);
    before = height;
  }
  assert.ok(carAt(1.8) + half > middle - 0.02, 'it is there long before the room is full');
});

/* across the flooded room, from the west side to the east, straight at the car */
function crossing(base, pitch = 0) {
  uniforms.uWater.value = TANK.full;
  const walk = createWalk(floor.boxes);
  const { me } = walk;
  walk.start({ eye: { x: 20.6, y: base + 1.65, z: -18.2 }, yaw: -Math.PI / 2, pitch });
  me.base = me.feet = base;
  walk.held.add('forward');
  const [low, high] = [CAR.low, CAR.high].map((y) => y + carAt(TANK.full));
  let inside = 0;
  for (let i = 0; i < 60 * 12 && me.x < 31; i++) {
    walk.step(1 / 60);
    if (Math.abs(me.x - 26) > 2.9 || Math.abs(me.z + 18.2) > 2.9) continue;
    /* he lies flat in the water, at the height of his chest */
    inside = Math.max(inside, Math.min(me.base + 1.3, high) - Math.max(me.base + 0.6, low));
  }
  uniforms.uWater.value = -9;
  return { me, inside };
}

test('a swimmer gets below the car and above it, but never into it', () => {
  for (const [name, base] of [
    ['below', -1.95],
    ['above', 2.7],
  ]) {
    const { me, inside } = crossing(base);
    assert.ok(
      me.x > 30.9 && Math.abs(me.z + 18.2) < 0.3,
      `${name}: only got to ${me.x.toFixed(1)}, ${me.z.toFixed(1)}`,
    );
    assert.ok(inside <= 0.01, `${name}: ${inside.toFixed(2)} m into the car`);
  }
  for (const [name, base, pitch] of [
    ['straight at it', 0.1, 0],
    ['down onto it', 2.6, -0.5],
    ['up into it', -1.95, 0.6],
  ]) {
    const { inside } = crossing(base, pitch);
    assert.ok(inside <= 0.05, `${name}: ${inside.toFixed(2)} m into the car`);
  }
});
