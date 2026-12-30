// The camera on foot: it follows him from behind, like in a good game, and never ends up in a wall.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';

globalThis.matchMedia = () => ({ matches: false });
const { createCamera } = await import('../src/camera.js');
const { exits } = await import('../src/exits.js');
const { createRide } = await import('../src/ride.js');
const { rooms } = await import('../src/rooms.js');
const { TANK, uniforms } = await import('../src/scene/shared.js');
const { createSight } = await import('../src/sight.js');
const { createWalk } = await import('../src/walk.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const ride = createRide(floor.loop, rooms);
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} instead of ${b}`);
const key = (name) => ({ key: name, shiftKey: name === 'Shift' });
const DRY = -9;

function visit({ x = 16, z = 9, yaw = 0, pitch = 0, water = DRY, looks = true, base } = {}) {
  uniforms.uWater.value = water;
  const walk = createWalk(floor.boxes);
  walk.start({ eye: { x, y: 1.65, z }, yaw, pitch });
  const { me } = walk;
  me.looks = looks;
  if (base !== undefined) me.base = me.feet = base;
  const rig = createCamera(ride, walk, floor.boxes);
  rig.cut();
  const pointer = { x: 0, y: 0, slowX: 0, slowY: 0 };
  const view = { width: 1600, height: 900 };
  rig.camera.aspect = view.width / view.height;
  const visitor = {
    ...{ walk, me, rig },
    down: (...names) => names.forEach((name) => walk.press(key(name))),
    up: (...names) => names.forEach((name) => walk.release({ key: name })),
    run(seconds, { fps = 60, look, reading = false } = {}) {
      for (let i = 0; i < Math.round(seconds * fps); i++) {
        walk.step(1 / fps);
        rig.step(1 / fps, {
          ...{ position: 0, pointer, time: 0, view, swim: 0, words: 0, narrowWords: 0, away: 0, reading },
        });
        look?.(1 / fps);
      }
    },
    /* where something is in the picture: across and up, from -1 to 1 */
    seen(px, py, pz) {
      rig.camera.updateProjectionMatrix();
      return new THREE.Vector3(px, py, pz).project(rig.camera);
    },
    head: () => new THREE.Vector3(me.x, me.feet + 1.26, me.z),
  };
  visitor.run(1 / 60);
  return visitor;
}

test('you see him from behind, as in the picture', () => {
  for (const yaw of [0, 1.2, -2.4]) {
    const v = visit({ x: 17, z: 8, yaw });
    v.run(1);
    const { position } = v.rig.camera;
    const [dx, dz] = [position.x - v.me.x, position.z - v.me.z];
    near(dx * Math.sin(yaw) + dz * Math.cos(yaw), 3.55, 0.1, 'metres behind him');
    near(dx * Math.cos(yaw) - dz * Math.sin(yaw), 0.62, 0.05, 'metres to his right');
    near(position.y, 2.02, 0.05, 'metres above the floor');
    const [head, feet] = [v.seen(v.me.x, 1.55, v.me.z), v.seen(v.me.x, 0, v.me.z)];
    assert.ok(head.x < -0.05 && head.x > -0.45, `left of the middle: ${head.x.toFixed(2)}`);
    assert.ok(head.y < 0.25 && feet.y > -0.95, `head at ${head.y.toFixed(2)}, feet at ${feet.y.toFixed(2)}`);
  }
});

/* metres from a point to the nearest wall, or a negative number inside of one */
function clearance({ x, y, z }) {
  let least = Infinity;
  for (const [cx, cz, hx, hz, y0, y1, yaw, , , , , , solid] of floor.boxes) {
    if (!solid) continue;
    const [c, s, dx, dz] = [Math.cos(yaw), Math.sin(yaw), x - cx, z - cz];
    const out = [Math.abs(dx * c - dz * s) - hx, Math.abs(dx * s + dz * c) - hz, Math.max(y0 - y, y - y1)];
    const deep = Math.max(...out);
    least = Math.min(least, deep < 0 ? deep : Math.hypot(...out.map((d) => Math.max(0, d))));
  }
  return least;
}

test('wherever he goes and wherever you look, the camera is in no wall and sees him, and it does not jump', () => {
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const names = ['w', 'a', 's', 'd', ' ', 'Shift'];
  const walls = createSight(
    floor.boxes.filter(([, , wide, deep, , , , , , , , , solid]) => solid && wide * deep > 0.05),
  );
  let [frames, hidden, tight, jumps, gone, over] = [0, 0, 0, 0, 0, 0];
  for (const room of rooms) {
    const v = visit({
      x: room.camera[0],
      z: room.camera[2],
      yaw: random() * 6,
      water: room.id === 'will-it-sink' ? TANK.full : DRY,
    });
    const held = new Set();
    v.run(0.5);
    let before = v.rig.camera.position.clone();
    for (let i = 0; i < 90; i++) {
      for (const name of names) {
        const on = random() < (name === 'w' ? 0.8 : 0.25);
        if (on && !held.has(name)) v.down(name);
        if (!on && held.has(name)) v.up(name);
        held[on ? 'add' : 'delete'](name);
      }
      const [turn, tilt] = [(random() - 0.5) * 2.5, (random() - 0.5) * 1.2];
      let left = 0.25;
      v.run(0.45, {
        look(dt) {
          if (left > 0) v.walk.turn((-turn * dt) / 0.25, (tilt * dt) / 0.25);
          left -= dt;
          const { position } = v.rig.camera;
          const deep = clearance(position);
          const he = v.head().toArray();
          assert.ok(deep > -0.01, `inside a wall in ${room.id}: ${position.toArray()}, he is at ${he}`);
          if (deep < 0.09) tight++;
          if (before.distanceTo(position) / dt > 45) jumps++;
          before = position.clone();
          frames++;
          if (!walls(position, v.head())) hidden++;
          /* with his back to a wall you see over his head. Everywhere else he is in the picture */
          const { x, y, z } = v.seen(v.me.x, v.me.feet + 1.4, v.me.z);
          if (y < -1 || z > 1) over++;
          else if (v.rig.close > 0.05 && (Math.abs(x) > 1 || y > 1)) gone++;
        },
      });
    }
  }
  /* he can squeeze into places where there is no room for a camera, but that is rare */
  const share = (n) => `in ${((n / frames) * 100).toFixed(2)} % of the time`;
  assert.ok(hidden / frames < 0.005, `a wall hides him ${share(hidden)}`);
  assert.ok(gone / frames < 0.005, `he is not in the picture ${share(gone)}`);
  assert.ok(over / frames < 0.05, `you look over his head ${share(over)}`);
  assert.ok(tight / frames < 0.01, `it is right at a wall ${share(tight)}`);
  assert.ok(jumps / frames < 0.0005, `it jumps ${share(jumps)}`);
  uniforms.uWater.value = DRY;
});

test('with something beside his shoulder it moves behind his head, and does not get caught there', () => {
  /* in front of the cabinets in the hall, whose drawers stand open, and beside a wall */
  for (const [x, z, yaw] of [
    [8.51, 12.5, -2.34],
    [2.6, 12.32, 4.54],
    [12.55, 4.53, Math.PI],
  ]) {
    const v = visit({ x, z, yaw });
    v.run(2);
    const { position } = v.rig.camera;
    const far = Math.hypot(position.x - v.me.x, position.z - v.me.z);
    assert.ok(far > 2.2, `${x}, ${z}: the camera is only ${far.toFixed(2)} m behind him`);
    const chest = v.seen(v.me.x, 1.2, v.me.z);
    assert.ok(
      Math.abs(chest.x) < 0.5 && Math.abs(chest.y) < 0.8,
      `${x}, ${z}: he is at ${chest.x.toFixed(2)}`,
    );
  }
  /* and it comes back to his shoulder once there is room */
  const v = visit({ x: 8.51, z: 12.5, yaw: -2.34 });
  v.run(1.5);
  v.me.x = 17;
  v.me.z = 8;
  v.run(2.5);
  assert.ok(v.seen(17, 1.55, 8).x < -0.05, 'he is in the middle');
});

test('it comes after him through every door in one go, also at an angle and close to the side of it', () => {
  const v = visit();
  let [ways, frames, quick] = [0, 0, 0];
  for (const exit of exits)
    for (const part of [0.1, 0.9])
      for (const turn of [-0.35, 0, 0.35]) {
        const [x, , z] = exit.at(exit.wide * part, 0, 0);
        const yaw = Math.atan2(exit.wall[0], exit.wall[1]) + turn;
        const eye = { x: x + Math.sin(yaw) * 3.2, y: 1.65, z: z + Math.cos(yaw) * 3.2 };
        v.walk.stop();
        v.walk.start({ eye, yaw, pitch: 0 });
        if (Math.hypot(v.me.x - eye.x, v.me.z - eye.z) > 0.3) continue; // something stands there
        v.rig.cut();
        v.run(0.2);
        v.down('Shift', 'w');
        ways++;
        const { position } = v.rig.camera;
        const before = position.clone();
        const he = { x: v.me.x, z: v.me.z };
        v.run(1.2, {
          look(dt) {
            const speed =
              Math.hypot(position.x - before.x - v.me.x + he.x, position.z - before.z - v.me.z + he.z) / dt;
            const where = `${v.me.x.toFixed(1)}, ${v.me.z.toFixed(1)}`;
            assert.ok(
              speed < 26,
              `it jumps at ${where}, on the way to ${rooms[exit.to].id}: ${speed.toFixed(0)} m/s`,
            );
            if (speed > 12) quick++;
            frames++;
            before.copy(position);
            Object.assign(he, { x: v.me.x, z: v.me.z });
          },
        });
      }
  assert.ok(ways > 80, `only ${ways} ways`);
  assert.ok(quick / frames < 0.01, `it hurries in ${((quick / frames) * 100).toFixed(2)} % of the time`);
});

test('squeezed into a corner, turning all the way round, the camera still does not look into the wall', () => {
  /* its nearest plane is 8 cm away. Closer to a wall than that it would look right through it */
  for (const [x, z] of [
    [-8.51, -11.27],
    [-16.01, 4.29],
    [-6.21, -2.81],
    [27.14, 16.07],
    [17.55, 22.6],
    [34.94, 25.26],
  ]) {
    const v = visit({ x, z });
    v.run(0.5);
    let least = 9;
    for (const turn of [6.3, -6.3]) {
      v.walk.turn(turn, 0);
      v.run(2.5, { look: () => (least = Math.min(least, clearance(v.rig.camera.position))) });
    }
    assert.ok(least > 0.12, `${x}, ${z}: ${(least * 100).toFixed(1)} cm from a wall`);
  }
});

test('when he jumps he goes up in the picture, and the camera follows more calmly', () => {
  const v = visit();
  v.run(1);
  const [low, y] = [v.seen(v.me.x, v.me.feet + 1.55, v.me.z).y, v.rig.camera.position.y];
  v.down(' ');
  let [top, most] = [0, 0];
  v.run(0.8, {
    look() {
      top = Math.max(top, v.seen(v.me.x, v.me.feet + 1.55, v.me.z).y);
      most = Math.max(most, v.rig.camera.position.y - y);
    },
  });
  assert.ok(top > low + 0.25, `only from ${low.toFixed(2)} to ${top.toFixed(2)}`);
  assert.ok(most < 0.75 && most > 0.1, `the camera goes up by ${most.toFixed(2)} m`);
});

test('look up from low down, and the camera stays above the floor and comes closer', () => {
  const v = visit({ pitch: 0.9 });
  v.run(1);
  const { position } = v.rig.camera;
  assert.ok(position.y > 0.15, `${position.y.toFixed(2)} m`);
  assert.ok(position.distanceTo(v.head()) > 0.6);
});

test('it is not stuck halfway through the surface of the water, but on his side of it', () => {
  for (const [base, under] of [
    [TANK.full - 1.12, false],
    [TANK.full - 3.4, true],
  ]) {
    for (const pitch of [-0.4, 0, 0.3]) {
      const v = visit({ x: 24, z: -13, yaw: -Math.PI / 2, pitch, water: TANK.full, base });
      v.run(1.5, {
        look() {
          const off = v.rig.camera.position.y - TANK.full;
          assert.ok(
            under ? off < -0.2 : off > 0.2,
            `${under ? 'below' : 'above'}, looking ${pitch}: ${off.toFixed(2)} m`,
          );
        },
      });
    }
  }
  uniforms.uWater.value = DRY;
});

test('he stays in the picture when he dives, when he comes up again, and wherever you look', () => {
  const v = visit({ x: 15, z: -20, yaw: -Math.PI / 2, water: TANK.full, base: TANK.full - 1.12 });
  const seconds = [
    [1, 0],
    [1.6, -1],
    [1.2, 1.2],
    [1.6, 0.9],
    [1, -1.1],
  ];
  v.down('w');
  let time = 0;
  for (const [long, up] of seconds) {
    let left = 0.6;
    v.run(long, {
      look(dt) {
        if (left > 0) v.walk.turn(0, (up * dt) / 0.6);
        left -= dt;
        time += dt;
        const { x, y, z } = v.seen(v.me.x, v.me.feet + 1, v.me.z);
        const at = `after ${time.toFixed(2)} s, ${v.me.sunk.toFixed(2)} m down`;
        assert.ok(z < 1 && Math.abs(x) < 0.8 && Math.abs(y) < 0.98, `${x.toFixed(2)}, ${y.toFixed(2)} ${at}`);
      },
    });
  }
  uniforms.uWater.value = DRY;
});

test('at the table you read through his eyes', () => {
  const v = visit({ x: 14.5, z: 2.95, yaw: -Math.PI / 2, pitch: -0.1 });
  v.run(1, { reading: true });
  const { position, rotation } = v.rig.camera;
  assert.ok(position.distanceTo(new THREE.Vector3(14.5, 1.65, 2.95)) < 0.02);
  near(rotation.y, -Math.PI / 2, 0.01, 'the way it looks');
  near(rotation.x, -0.1, 0.01, 'and down');
  assert.equal(v.rig.close, 0, 'and he is not in the way');
  v.run(1);
  assert.ok(v.rig.close > 0.99);
});
