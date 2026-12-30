// The beads have to be where you are, soon: from any room to any other, by the shortest way, and also if you change your mind.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';

globalThis.matchMedia = () => ({ matches: false });
const { createDirector } = await import('../src/director.js');
const { createFlights } = await import('../src/flight.js');
const { indexOf, roomAt, rooms } = await import('../src/rooms.js');
const { vec3 } = await import('../src/scene/shared.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const flights = createFlights(floor, rooms);
const solid = floor.boxes.filter((box) => box[12]);
const LAST = rooms.length - 1;
const sculptures = rooms.map((_, i) => i).filter((i) => rooms[i].shape !== null);
const pairs = sculptures.flatMap((a) => sculptures.filter((b) => b !== a).map((b) => [a, b]));
const hall = (i) => vec3(rooms[i].stage[0], rooms[i].stage[1] + 3.2, rooms[i].stage[2]);
const named = (a, b) => `${rooms[a].id} to ${rooms[b].id}`;

/* metres to the nearest wall */
function clearance(x, y, z) {
  let least = Infinity;
  for (const [cx, cz, hx, hz, y0, y1, yaw] of solid) {
    if (y1 < y - 0.3 || y0 > y + 0.3) continue;
    const [c, s, dx, dz] = [Math.cos(yaw), Math.sin(yaw), x - cx, z - cz];
    const u = Math.abs(dx * c - dz * s) - hx;
    const w = Math.abs(dx * s + dz * c) - hz;
    least = Math.min(least, Math.max(u, w) < 0 ? Math.max(u, w) : Math.hypot(Math.max(u, 0), Math.max(w, 0)));
  }
  return least;
}

/* the shortest way there is over a grid of half metres, without squeezing past a wall */
function shortest(a, b) {
  const STEP = 0.5;
  const [WIDE, DEEP] = [146, 104];
  const [x0, z0] = [-36, -24];
  shortest.free ??= Array.from(
    { length: WIDE * DEEP },
    (_, k) => clearance(x0 + (k % WIDE) * STEP, 2.15, z0 + Math.floor(k / WIDE) * STEP) > 0.5,
  );
  const cell = ({ x, z }) => Math.round((x - x0) / STEP) + Math.round((z - z0) / STEP) * WIDE;
  const [from, to] = [cell(a), cell(b)];
  const best = new Float64Array(WIDE * DEEP).fill(Infinity);
  best[from] = 0;
  const open = [[0, from]];
  while (open.length) {
    let k = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i;
    const [d, at] = open.splice(k, 1)[0];
    if (at === to) return d;
    if (d > best[at]) continue;
    for (const [i, j] of [
      ...[1, -1].flatMap((s) => [0, 1, -1, 2, -2].map((t) => [s, t])),
      ...[1, -1].flatMap((s) => [0, 2, -2].map((t) => [t, s])),
    ]) {
      const next = at + i + j * WIDE;
      if (!shortest.free[next]) continue;
      const far = d + Math.hypot(i, j) * STEP;
      if (far < best[next] - 1e-9) {
        best[next] = far;
        open.push([far, next]);
      }
    }
  }
  return Infinity;
}

test('between any two sculptures the beads fly through the doors, not through walls', () => {
  for (const [a, b] of pairs) {
    const { points, jump } = flights(hall(a), b);
    assert.ok(jump || points[0].distanceTo(hall(a)) < 0.01, `${named(a, b)}: it starts somewhere else`);
    assert.ok(points.at(-1).distanceTo(hall(b)) < 0.01, `${named(a, b)}: it ends somewhere else`);
    const line = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
    for (let k = 0; k <= 200; k++) {
      const { x, y, z } = line.getPoint(k / 200);
      const free = clearance(x, y, z);
      assert.ok(free > 0.3, `${named(a, b)}: ${free.toFixed(2)} m at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});

test('and they take the shortest way, also the one that the ride does not take', () => {
  for (const [a, b] of pairs) {
    const least = shortest(hall(a), hall(b));
    const { length, jump } = flights(hall(a), b);
    assert.ok(
      length < least * 1.12 + 1.5,
      `${named(a, b)}: ${length.toFixed(1)} m instead of ${least.toFixed(1)} m`,
    );
    assert.ok(!jump || least > 40, `${named(a, b)}: they do not come all the way`);
  }
});

test('when you are in a hurry they are there within two seconds, from the far end of the building too', () => {
  for (const [a, b] of pairs) {
    for (const seen of [() => true, () => false]) {
      const { seconds, spread } = flights(hall(a), b, { hurry: 1, seen });
      /* the last bead sets off after 1.2 seconds, or a share of that */
      assert.ok(seconds + spread * 1.2 < 2, `${named(a, b)}: ${(seconds + spread * 1.2).toFixed(2)} s`);
    }
  }
});

test('if nobody sees them leave, they come in from just around the corner', () => {
  const visitor = vec3(-8, 1.6, -14); // in Munimji
  const inside = (x, z) => x > -11.8 && x < 11.8 && z < -10;
  const { points, seconds, spread, length, jump } = flights(hall(8), 3, {
    hurry: 1,
    seen: ({ x, z }) => inside(x, z),
  });
  assert.ok(jump);
  assert.ok(!inside(points[0].x, points[0].z), 'they appear in front of you');
  assert.ok(length < 26, `${length.toFixed(1)} m`);
  assert.ok(points[0].distanceTo(visitor) < 40);
  assert.ok(seconds + spread * 1.2 < 1.6);
});

/* ---------- what the director asks for ---------- */

const sim = () =>
  Object.fromEntries(
    ['uForm', 'uGather', 'uDropV', 'uHit', 'uLong', 'uSince'].map((name) => [name, { value: 0 }]),
  );

function stage({ ready = () => true, seen = () => true, time = 90 } = {}) {
  const shows = [];
  const particles = {
    sim: sim(),
    show(shape, look, place, way) {
      shows.push({ shape, way, at: clock });
      return true;
    },
  };
  let clock = 0;
  const labels = [];
  const opening = { arrived: true, time };
  const director = createDirector({
    particles,
    flights,
    opening,
    ready,
    seen,
    onRoom: (index) => labels.push(index),
  });
  return {
    director,
    shows,
    labels,
    particles,
    /* on foot, in a room, for some seconds */
    stay(room, seconds, next) {
      for (let t = 0; t < seconds; t += 1 / 60) {
        clock += 1 / 60;
        opening.time += 1 / 60;
        director.walk(room, true, next);
        director.step(1 / 60, clock);
      }
    },
    /* on the ride, from one place to another */
    ride(from, to, seconds) {
      for (let t = 0; t < seconds; t += 1 / 60) {
        clock += 1 / 60;
        opening.time += 1 / 60;
        const p = from + ((to - from) * t) / seconds;
        director.ride(1 / 60, p, p);
        director.step(1 / 60, clock);
      }
    },
  };
}

test('someone who walks on does not have to wait until the beads have been everywhere', () => {
  const { stay, shows } = stage();
  stay(1, 0.5);
  stay(2, 0.5);
  stay(3, 0.1);
  assert.deepEqual(
    shows.map(({ shape }) => shape),
    [1, 2, 3].map((i) => rooms[i].shape),
  );
  assert.ok(shows[2].at - 1 < 0.1, `they turned round ${(shows[2].at - 1).toFixed(2)} s after you came in`);
});

test('beads that are still on their way turn round where they are', () => {
  const { stay, shows, director } = stage();
  stay(3, 0.9);
  const half = director.swarm.clone();
  assert.ok(half.distanceTo(hall(0)) > 3 && half.distanceTo(hall(3)) > 1, 'they are between two rooms');
  stay(0, 0.05);
  assert.ok(shows[1].way.points[0].distanceTo(half) < 2, 'the new way starts somewhere else');
});

test('on foot they know which door you are heading for', () => {
  const { stay, shows, labels } = stage();
  stay(0, 0.5, 1);
  assert.equal(shows.at(-1)?.shape, rooms[1].shape);
  assert.ok(!labels.includes(1), 'the words of a room wait until you are in it');
});

test('the drop falls again at the end of the ride, and only there', () => {
  const ride = stage();
  ride.stay(LAST, 6);
  ride.ride(LAST, LAST + 1, 4);
  assert.ok(ride.director.replaying, 'nothing falls at the end of the ride');

  const walk = stage();
  walk.stay(LAST, 6);
  walk.stay(0, 1.5);
  assert.ok(!walk.director.replaying, 'on foot you had to wait for the drop and the robot');
  assert.equal(walk.director.form, 1);
  assert.equal(walk.particles.sim.uGather.value, 0);
});

test('nobody has to wait for the robot: you can leave while it is still printing', () => {
  const first = stage({ time: 3 });
  first.stay(1, 0.2);
  assert.equal(first.director.form, 1, 'the beads that are not printed yet stay in the robot');

  const second = stage();
  second.stay(LAST, 6);
  second.ride(LAST, LAST + 1, 6);
  assert.ok(second.director.replaying);
  second.stay(1, 0.1);
  assert.equal(second.shows.at(-1).shape, rooms[1].shape);
  assert.ok(!second.director.replaying);
  assert.equal(second.particles.sim.uGather.value, 0);
});

test('a jump through the menu brings them along at once, and you do not see them wait at the door', () => {
  const to = indexOf('open-source');
  const { director, shows, stay } = stage({ seen: ({ x, z }) => roomAt(x, z) === to });
  stay(2, 4);
  director.jump(to);
  const { shape, way } = shows.at(-1);
  assert.equal(shape, rooms[to].shape);
  assert.ok(way.jump);
  assert.ok(way.seconds < 1);
  assert.notEqual(roomAt(way.points[0].x, way.points[0].z), to);
});
