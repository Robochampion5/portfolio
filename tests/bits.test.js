// The small things that fly when he moves: pixels, drops and bubbles.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

globalThis.matchMedia = () => ({ matches: false });
const { buildBits } = await import('../src/scene/bits.js');
const { TANK, uniforms } = await import('../src/scene/shared.js');

const DRY = -9;
const body = (more) => ({
  x: 16,
  z: 8,
  base: 0,
  feet: 0,
  turn: 0,
  vx: 0,
  vz: 0,
  wade: 0,
  skid: 0,
  sunk: 0,
  ...more,
});

function visit(m, water = DRY) {
  uniforms.uWater.value = water;
  const bits = buildBits(new THREE.Scene(), { value: 900 });
  const [pixels, bubbles] = bits.parts;
  const { spot, ink } = pixels.geometry.attributes;
  const pushes = [];
  return {
    ...{ bits, pixels, bubbles, pushes },
    tell: (what, hard, side) => bits.tell(what, hard, { m, side, push: (...push) => pushes.push(push) }),
    run(seconds, look) {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        bits.step(1 / 60, { m, on: true });
        look?.();
      }
    },
    /* the cubes in the air or on the floor */
    get cubes() {
      return Array.from({ length: spot.count }, (_, i) => ({
        ...{ x: spot.getX(i), y: spot.getY(i), z: spot.getZ(i), size: spot.getW(i), ink: ink.getX(i) },
      })).filter(({ size }) => size > 0);
    },
  };
}

test('a landing throws pixels in the inks of his soles. They come to rest around him, and are gone after a second', () => {
  const v = visit(body());
  v.tell('land', 8);
  let [most, high] = [0, 0];
  v.run(0.9, () => {
    for (const { x, y, z, size, ink } of v.cubes) {
      assert.ok(y > size * 0.4, `below the floor: ${y}`);
      assert.ok(ink < 4, 'that is a drop of water');
      most = Math.max(most, Math.hypot(x - 16, z - 8));
      high = Math.max(high, y);
    }
  });
  assert.ok(most > 0.3 && most < 1.5, `they get ${most.toFixed(2)} m away`);
  assert.ok(high > 0.05 && high < 0.6, `and ${high.toFixed(2)} m high`);
  assert.equal(v.cubes.length, 0);
  assert.equal(v.pixels.visible, false);
});

test('a hard landing throws more than a soft one', () => {
  const [soft, hard] = [2, 11].map((speed) => {
    const v = visit(body());
    v.tell('land', speed);
    v.run(1 / 60);
    return v.cubes.length;
  });
  assert.ok(hard > soft * 2, `${soft} and ${hard}`);
});

test('walking leaves the floor clean, running does not', () => {
  const v = visit(body({ vz: -6 }));
  v.tell('step', 0.5, 1);
  v.run(1 / 60);
  assert.equal(v.cubes.length, 0);
  v.tell('step', 1, 1);
  v.run(1 / 60);
  assert.ok(v.cubes.length > 0);
});

test('every step sends a ring over the wet floor, and the last four are remembered', () => {
  const m = body();
  const v = visit(m);
  const steps = uniforms.uSteps.value;
  for (let i = 0; i < 6; i++) {
    m.z = 8 - i;
    v.tell('step', 0.5, i % 2 ? 1 : -1);
    v.run(0.3);
  }
  const places = steps.map(({ y }) => y).sort((a, b) => a - b);
  assert.ok(places[0] < 3.1 && places[3] < 6.1, places.join());
  v.run(3);
  assert.ok(
    steps.every(({ z }) => z > 1.3),
    'they do not end',
  );
});

test('whoever falls into the water throws it up. The drops fall back in, and bubbles rise to the surface', () => {
  const v = visit(body({ x: 24, z: -14, base: 3, feet: 3 }), TANK.full);
  uniforms.uDive.value = 1;
  v.tell('splash', 6);
  let high = 0;
  const place = v.bubbles.geometry.attributes.position;
  const size = v.bubbles.geometry.attributes.size;
  v.run(1.5, () => {
    for (const { y, ink } of v.cubes) {
      assert.equal(ink, 4);
      assert.ok(y > TANK.full - 0.15, `a drop below the surface: ${y}`);
      high = Math.max(high, y - TANK.full);
    }
    for (let i = 0; i < size.count; i++)
      if (size.getX(i) > 0) assert.ok(place.getY(i) < TANK.full, 'a bubble above the surface');
  });
  assert.ok(high > 0.5 && high < 2, `${high.toFixed(2)} m high`);
  assert.equal(v.cubes.length, 0);
  assert.ok(v.bubbles.visible);
  assert.equal(v.pushes.length, 1, 'the water feels it');
  v.run(4);
  assert.equal(v.bubbles.visible, false);
  uniforms.uDive.value = 0;
  uniforms.uWater.value = DRY;
});
