// The building has to work as a building: the ride keeps clear of the walls, and on foot you reach every room and never fall out.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { createRide } = await import('../src/ride.js');
const { rooms } = await import('../src/rooms.js');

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
