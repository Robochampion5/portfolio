// The resume: it lies on the table that is in the plan, it flies up to exactly where the page is, and it matches the PDF.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';

globalThis.matchMedia = () => ({ matches: false });
const { asTransform, inHand, LAMP, pose, SEAT, SHEET, SPOT, TABLE } = await import('../src/table.js');
const { createWalk } = await import('../src/walk.js');

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const floor = JSON.parse(read('src/assets/floor/floor.json'));
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} instead of ${b}`);

test('the sheet was made from the PDF that people download', () => {
  const sha1 = createHash('sha1').update(read('public/Adarsh_Singh_Resume.pdf')).digest('hex');
  const [, from] = read('src/assets/resume/text.svg')
    .toString()
    .match(/data-pdf="(\w+)"/);
  assert.equal(from, sha1, 'the PDF is new: run npm run resume');
});

test('every link to the resume leads to that file', () => {
  const links = [
    ...read('index.html')
      .toString()
      .matchAll(/href="(\/[^"]+\.pdf)"/g),
  ].map(([, href]) => href);
  assert.ok(links.length >= 4);
  for (const href of links) assert.ok(existsSync(new URL(`../public${href}`, import.meta.url)), href);
});

test('the table and its lamp are where the plan has them, and the sheet fits on it whichever way it turns', () => {
  const at = (x, z, y1) =>
    floor.boxes.find((b) => Math.abs(b[0] - x) < 0.01 && Math.abs(b[1] - z) < 0.01 && b[5] === y1);
  const table = at(TABLE.x, TABLE.z, TABLE.high);
  assert.ok(table, 'no table');
  assert.deepEqual([table[2] * 2, table[3] * 2], [TABLE.wide, TABLE.long]);
  const [x, y, z, , , , , , long] = floor.lamps.find(
    (l) => Math.abs(l[1] - LAMP.y) < 0.02 && l[0] > 17 && l[0] < 17.4,
  );
  near(x + 0.2, LAMP.x, 0.01, 'lamp');
  assert.deepEqual([y, z, z + long], [LAMP.y, LAMP.from, LAMP.to]);

  const reach = Math.hypot(SHEET.wide, SHEET.high) / 2;
  assert.ok(reach < TABLE.wide / 2);
  assert.ok(SPOT.z + reach < TABLE.z + TABLE.long / 2);
  const stack = at(17.3, 1.4, 0.9);
  assert.ok(SPOT.z - reach > stack[1] + stack[3], 'it lies on the other paper');
});

test('there is room to stand where you read it, and nothing in between', () => {
  const walk = createWalk(floor.boxes);
  walk.start({ eye: new THREE.Vector3(SEAT.x, 1.65, SEAT.z), yaw: SEAT.yaw, pitch: SEAT.pitch });
  near(walk.me.x, SEAT.x, 0.001, 'pushed');
  near(walk.me.z, SEAT.z, 0.001, 'pushed');
  assert.equal(walk.me.base, 0);
  for (let s = 0; s < 1; s += 0.02) {
    const [x, y, z] = [
      SEAT.x + (SPOT.x - SEAT.x) * s,
      1.65 + (SPOT.y + 0.05 - 1.65) * s,
      SEAT.z + (SPOT.z - SEAT.z) * s,
    ];
    for (const [cx, cz, hx, hz, y0, y1, yaw] of floor.boxes) {
      const [c, n, dx, dz] = [Math.cos(yaw), Math.sin(yaw), x - cx, z - cz];
      const inside = Math.abs(dx * c - dz * n) < hx && Math.abs(dx * n + dz * c) < hz && y > y0 && y < y1;
      assert.ok(!inside, `something is in the way at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});

test('the page on the screen lies exactly on the sheet in the room, and ends up exactly in its place', () => {
  for (const [width, height, shift] of [
    [1710, 955, 0],
    [1440, 810, -170],
    [390, 844, 0],
  ]) {
    const view = { width, height };
    const wide = Math.min(880, width - 32);
    const box = { left: (width - wide) / 2, top: 32 - 140, width: wide }; // scrolled down a little
    const camera = new THREE.PerspectiveCamera(52, width / height, 0.08, 90);
    camera.rotation.order = 'YXZ';
    camera.position.set(14.6, 1.66, 2.4);
    camera.rotation.set(-0.12, -1.45, 0);
    camera.setViewOffset(width, height, shift, 0, width, height);
    camera.updateMatrixWorld();

    /* a corner of the box, through the CSS transform */
    const css = (m, x, y) => {
      const w = m[3] * x + m[7] * y + m[15];
      return [(m[0] * x + m[4] * y + m[12]) / w + box.left, (m[1] * x + m[5] * y + m[13]) / w + box.top];
    };
    const high = (wide * SHEET.high) / SHEET.wide;
    const sheet = new THREE.Object3D();
    pose(sheet, { angle: -1.5, rise: 0.8, lift: 0.3 });
    sheet.updateMatrixWorld();
    const m = asTransform(sheet, { camera, view, box });
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
      [0.3, 0.7],
    ]) {
      const p = new THREE.Vector3((u - 0.5) * SHEET.wide, (0.5 - v) * SHEET.high, 0)
        .applyMatrix4(sheet.matrixWorld)
        .project(camera);
      const [x, y] = css(m, u * wide, v * high);
      near(x, ((p.x + 1) / 2) * width, 0.01, 'across');
      near(y, ((1 - p.y) / 2) * height, 0.01, 'down');
    }

    const hand = inHand(
      { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() },
      { camera, view, box },
    );
    const end = asTransform(hand, { camera, view, box });
    for (const [u, v] of [
      [0, 0],
      [1, 1],
    ]) {
      const [x, y] = css(end, u * wide, v * high);
      near(x, box.left + u * wide, 0.01, 'left in the hand');
      near(y, box.top + v * high, 0.01, 'top in the hand');
    }
  }
});
