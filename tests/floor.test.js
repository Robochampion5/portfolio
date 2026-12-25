// The building has to work as a building: the ride keeps clear of the walls, and on foot you reach every room and never fall out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { createRide } = await import('../src/ride.js');
const { roomAt, rooms } = await import('../src/rooms.js');
const { ROOMS } = await import('../src/ui/plan.js');
const { createWalk } = await import('../src/walk.js');
const { DOORS } = await import('../src/ui/plan.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const ride = createRide(floor.loop, rooms);
const solid = floor.boxes.filter((box) => box[12]);

/* distance from a point to the nearest wall */
function clearance(x, y, z) {
  let least = Infinity;
  for (const [cx, cz, hx, hz, y0, y1, yaw] of solid) {
    if (y1 < y - 0.4 || y0 > y + 0.3) continue;
    const [c, s, dx, dz] = [Math.cos(yaw), Math.sin(yaw), x - cx, z - cz];
    const u = Math.abs(dx * c - dz * s) - hx;
    const w = Math.abs(dx * s + dz * c) - hz;
    least = Math.min(least, Math.max(u, w) < 0 ? Math.max(u, w) : Math.hypot(Math.max(u, 0), Math.max(w, 0)));
  }
  return least;
}

test('the plan, the rooms and the building agree with each other', () => {
  assert.deepEqual(
    ROOMS.map(({ id }) => id),
    rooms.map(({ id }) => id),
  );
  for (const { id, stage } of rooms) {
    if (floor.stages[id]) assert.deepEqual(stage, floor.stages[id].slice(0, 3), id);
    assert.equal(rooms[roomAt(stage[0], stage[2])].id, id);
  }
});

test('every door on the plan is an opening in a wall, between the two rooms it names', () => {
  for (const [x0, z0, x1, z1, one, other] of DOORS) {
    const long = Math.hypot(x1 - x0, z1 - z0);
    const [ux, uz] = [(x1 - x0) / long, (z1 - z0) / long];
    for (const s of [0.25, 0.5, 0.75])
      assert.ok(clearance(x0 + ux * long * s, 1, z0 + uz * long * s) > 0.4, `${one} to ${other} is shut`);
    /* just past either end there is wall again */
    for (const s of [-0.12, long + 0.12])
      assert.ok(clearance(x0 + ux * s, 1, z0 + uz * s) < 0.1, `${one} to ${other} is wider than that`);
  }
});

test('the camera never comes close to a wall, and never turns its head too fast', () => {
  ride.legs.forEach(({ table, length }, leg) => {
    table.forEach(([x, y, z, yaw], k) => {
      assert.ok(clearance(x, y, z) > 0.3, `${rooms[leg].id} ${k}: ${clearance(x, y, z).toFixed(2)} m`);
      if (!k) return;
      const turn = (Math.abs(yaw - table[k - 1][3]) * 180) / Math.PI / (length / table.length);
      assert.ok(turn < 25, `${rooms[leg].id} ${k}: ${turn.toFixed(0)} degrees per metre`);
    });
  });
});

test('the ride is one closed loop', () => {
  const [first, last] = [ride.legs[0].table[0], ride.legs.at(-1).table.at(-1)];
  for (let i = 0; i < 6; i++) {
    const gap = i === 3 ? Math.sin(first[i] - last[i]) : first[i] - last[i];
    assert.ok(Math.abs(gap) < 1e-6);
  }
});

test('on foot you can go round the whole floor, through every room', () => {
  const walk = createWalk(floor.boxes);
  const seen = new Set();
  walk.start({ eye: { x: 0, y: 1.7, z: 11 }, yaw: 0, pitch: 0 });
  walk.held.add('forward');
  const { length, at } = ride.line;
  for (let d = ride.line.nearest(0, 11); d < length * 1.02 + ride.line.nearest(0, 11); d += 0.05) {
    /* always turn towards a point a little ahead */
    const [x, z] = at(d + 1.2);
    walk.me.yaw = Math.atan2(walk.me.x - x, walk.me.z - z);
    walk.step(0.05 / 3.3);
    seen.add(rooms[roomAt(walk.me.x, walk.me.z)].id);
    const [px, pz] = at(d);
    assert.ok(
      Math.hypot(walk.me.x - px, walk.me.z - pz) < 2.6,
      `stuck near ${walk.me.x.toFixed(1)}, ${walk.me.z.toFixed(1)}`,
    );
  }
  assert.equal(seen.size, rooms.length);
});

/* metres from the middle of a sculpture to the nearest side of its invisible box, for someone at x, z */
function awayFrom({ id, stage }, x, z) {
  const [dx, dz] = [x - stage[0], z - stage[2]];
  if (id === 'about') return Math.hypot(dx, dz) - 3.5;
  const turn = id === 'parknear' ? (17 * Math.PI) / 180 : 0;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const [u, w] = [Math.abs(dx * c - dz * s) - 3.05, Math.abs(dx * s + dz * c) - 3.05];
  return u < 0 && w < 0 ? Math.max(u, w) : Math.hypot(Math.max(u, 0), Math.max(w, 0));
}

test('nobody can walk into a sculpture, or through the robot', () => {
  const walk = createWalk(floor.boxes);
  for (const room of rooms.filter(({ shape }) => shape !== null)) {
    for (let k = 0; k < 16; k++) {
      /* straight at it, from everywhere around it */
      const angle = (k / 16) * 2 * Math.PI;
      const [x, z] = [room.stage[0] + 4.9 * Math.cos(angle), room.stage[2] + 4.9 * Math.sin(angle)];
      walk.start({ eye: { x, y: 1.7, z }, yaw: 0, pitch: 0 });
      walk.held.add('forward');
      for (let i = 0; i < 240; i++) {
        walk.me.yaw = Math.atan2(walk.me.x - room.stage[0], walk.me.z - room.stage[2]);
        walk.step(i % 9 ? 1 / 60 : 1 / 20);
        if (i > 30)
          assert.ok(
            awayFrom(room, walk.me.x, walk.me.z) > 0.38,
            `${room.id} from ${angle.toFixed(1)}: ${awayFrom(room, walk.me.x, walk.me.z).toFixed(2)} m`,
          );
        assert.ok(Math.hypot(walk.me.x - 5, walk.me.z + 2.9) > 1.4, 'inside the robot');
      }
      walk.held.clear();
    }
  }
});

test('however you walk, you stay inside and on your feet', () => {
  const walk = createWalk(floor.boxes);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const { camera } of rooms) {
    walk.start({ eye: { x: camera[0], y: camera[1], z: camera[2] }, yaw: random() * 6, pitch: 0 });
    walk.held.add('forward');
    walk.me.hurry = true;
    for (let i = 0; i < 9000; i++) {
      if (random() < 0.02) walk.me.yaw += (random() - 0.5) * 3;
      walk.step(random() < 0.05 ? 0.05 : 0.016);
      const { x, z, base: feet } = walk.me;
      assert.ok(Math.abs(x) < 35.4 && z > -23.4 && z < 26.8, `outside at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      assert.ok(
        feet > -2.7 && feet < 1.6,
        `feet at ${feet.toFixed(2)} near ${x.toFixed(1)}, ${z.toFixed(1)}`,
      );
    }
  }
});
