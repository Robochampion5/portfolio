// How it looks when he moves: feet that stand still while they stand, legs that bend the right way, and no sudden jerks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';

globalThis.matchMedia = () => ({ matches: false });
const { createMoves, FOOT, slotOf } = await import('../src/moves.js');
const { readPack } = await import('../src/scene/pack.js');
const { TANK, uniforms } = await import('../src/scene/shared.js');
const { createWalk } = await import('../src/walk.js');

const load = (path) => readFileSync(new URL(path, import.meta.url));
const floor = JSON.parse(load('../src/assets/floor/floor.json'));
const packed = gunzipSync(load('../src/assets/character/builder.bin'));
const { head } = readPack(packed.buffer.slice(packed.byteOffset, packed.byteOffset + packed.byteLength));
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} instead of ${b}`);
const key = (name) => ({ key: name, shiftKey: name === 'Shift' });

/* his joints, as in the model */
function skeleton() {
  const place = new THREE.Group();
  const root = new THREE.Group();
  root.position.y = head.hips;
  place.add(root);
  const joints = { root };
  for (const [name, parent, x, y, z] of head.joints) {
    joints[name] = new THREE.Group();
    joints[name].position.set(x, y, z);
    (parent < 0 ? root : joints[head.joints[parent][0]]).add(joints[name]);
  }
  return { place, joints };
}

/* someone who walks and moves, on the drying line, where there is room */
function player({ x = 16, z = 11, yaw = 0, pitch = 0, water = -9 } = {}) {
  uniforms.uWater.value = water;
  const walk = createWalk(floor.boxes);
  walk.start({ eye: { x, y: 1.65, z }, yaw, pitch });
  const { me } = walk;
  me.looks = true;
  const { place, joints } = skeleton();
  const steps = [];
  const moves = createMoves({ joints, hips: head.hips, tell: (...what) => steps.push(what) });
  moves.reset(me);
  const at = new THREE.Vector3();
  const play = {
    ...{ walk, me, moves, joints, steps },
    time: 0,
    down: (...names) => names.forEach((name) => walk.press(key(name))),
    up: (...names) => names.forEach((name) => walk.release({ key: name })),
    run(seconds, { fps = 60, look, rain } = {}) {
      for (let i = 0; i < Math.round(seconds * fps); i++) {
        walk.step(1 / fps);
        play.time += 1 / fps;
        moves.step(1 / fps, { m: me, time: play.time, ground: walk.ground, gaze: me, rain });
        moves.wear();
        place.position.set(me.x, me.feet, me.z);
        place.rotation.y = me.turn + Math.PI;
        place.updateMatrixWorld(true);
        look?.(1 / fps);
      }
    },
    /* where a point of the body is: a joint, and from there in its own directions */
    where: (name, px = 0, py = 0, pz = 0) => joints[name].localToWorld(at.set(px, py, pz)).clone(),
    /* the lowest point of a sole */
    sole(side) {
      const foot = `foot${side}`;
      const points = [-FOOT.HEEL, FOOT.BALL].map((pz) => play.where(foot, 0, -FOOT.ANKLE, pz));
      return points[0].y < points[1].y ? points[0] : points[1];
    },
  };
  return play;
}

test('he stands on both feet', () => {
  const play = player();
  play.run(9, {
    look() {
      for (const side of ['L', 'R'])
        near(play.sole(side).y, 0, 0.004, `${side} after ${play.time.toFixed(1)} s`);
    },
  });
  const top = play.where('head', 0, 0.47, 0).y;
  assert.ok(top > 1.4 && top < 1.6, `${top.toFixed(2)} m tall`);
});

test('a foot that is on the ground stays where it is, walking and running', () => {
  for (const [keys, fps] of [
    [['w'], 60],
    [['w'], 120],
    [['Shift', 'w'], 60],
    [['Shift', 'w'], 144],
  ]) {
    const play = player();
    play.down(...keys);
    play.run(0.7, { fps });
    const stood = { L: null, R: null };
    const worst = { slide: 0, low: 0, high: 0 };
    let count = 0;
    play.run(1.5, {
      fps,
      look() {
        const { share } = play.moves.gait(Math.hypot(play.me.vx, play.me.vz));
        for (const [side, off] of [
          ['L', 0],
          ['R', 0.5],
        ]) {
          const p = (play.moves.phase - off + 1) % 1;
          const sole = play.sole(side);
          worst.low = Math.min(worst.low, sole.y);
          if (p > share) {
            stood[side] = null;
            continue;
          }
          worst.high = Math.max(worst.high, sole.y);
          /* while it is flat on the ground */
          if (p < share * 0.2 || p > share * 0.48) continue;
          const ankle = play.where(`foot${side}`);
          stood[side] ??= ankle;
          worst.slide = Math.max(worst.slide, Math.hypot(ankle.x - stood[side].x, ankle.z - stood[side].z));
          count++;
        }
      },
    });
    const how = `${keys.join(' ')} at ${fps} fps`;
    assert.ok(count > 12, `${how}: ${count}`);
    assert.ok(worst.slide < 0.03, `${how}: slides ${(worst.slide * 100).toFixed(1)} cm`);
    assert.ok(worst.low > -0.02, `${how}: ${(worst.low * 100).toFixed(1)} cm into the floor`);
    assert.ok(worst.high < 0.035, `${how}: ${(worst.high * 100).toFixed(1)} cm above the floor`);
  }
});

test('he takes about four steps a second, and every one is told', () => {
  const play = player({ z: 12 });
  play.down('w');
  play.run(0.5);
  play.steps.length = 0;
  play.run(2);
  assert.ok(play.steps.length >= 7 && play.steps.length <= 10, `${play.steps.length} steps in two seconds`);
  play.steps.forEach(([, , side], i) => i && assert.notEqual(side, play.steps[i - 1][2], 'hops on one leg'));
});

test('a landing goes into his knees, and the feet stay on the floor', () => {
  const play = player();
  play.run(0.3);
  const high = play.where('hips').y;
  play.down(' ');
  play.run(0.35);
  play.up(' ');
  play.run(0.2);
  while (!play.me.floor) play.run(1 / 60);
  let [low, deepest] = [9, 0];
  play.run(0.5, {
    look() {
      low = Math.min(low, play.where('hips').y);
      if (play.time > 0) deepest = Math.min(deepest, play.sole('L').y, play.sole('R').y);
    },
  });
  assert.ok(high - low > 0.06, `only ${((high - low) * 100).toFixed(1)} cm`);
  assert.ok(deepest > -0.03, `${(deepest * 100).toFixed(1)} cm into the floor`);
  near(play.where('hips').y, high, 0.02, 'half a second later he stands again');
});

test('on an edge one foot stands higher than the other', () => {
  /* the foot of a column in the hall is 24 cm high */
  const play = player({ x: 7.45, z: 4.6 });
  play.run(0.8);
  const [left, right] = [play.sole('L').y, play.sole('R').y];
  near(Math.max(left, right), 0.24, 0.02, 'the foot on the step');
  near(Math.min(left, right), 0, 0.03, 'the foot beside it');
});

test('hands on the edge while he pulls himself up', () => {
  const play = player({ x: -4.5, z: 11.6, yaw: Math.PI });
  play.down('w');
  play.run(0.2);
  play.down(' ');
  let seen = 0;
  play.run(1.6, {
    look() {
      const c = play.me.climb;
      if (!c || c.free || c.k < 0.22 || c.k > 0.46) return;
      seen++;
      for (const side of ['L', 'R']) {
        const hand = play.where(`hand${side}`, 0, -0.05, 0);
        near(hand.y, c.y1, 0.12, `${side}, height`);
        near(hand.z, 13.1, 0.14, `${side}, distance`);
      }
    },
  });
  assert.ok(seen > 3, 'he does not climb');
});

test('in the water he lies flat along the way he swims, at the height of his chest', () => {
  for (const [pitch, keys] of [
    [0, ['w']],
    [-0.9, ['w']],
    [0.6, ['w', 'Shift']],
  ]) {
    const play = player({ x: 15, z: -20, yaw: -Math.PI / 2, pitch, water: TANK.full });
    play.me.base = play.me.feet = pitch < 0 ? 1.5 : -1;
    play.down(...keys);
    play.run(1.2);
    play.run(0.6, {
      look() {
        const { me } = play;
        const [hips, neck] = [play.where('hips'), play.where('head')];
        const way = neck.clone().sub(hips).normalize();
        const v = new THREE.Vector3(me.vx, me.vy, me.vz).normalize();
        assert.ok(
          way.dot(v) > 0.85,
          `looks ${way.toArray().map((n) => n.toFixed(2))}, swims ${v.toArray().map((n) => n.toFixed(2))}`,
        );
        const middle = hips.lerp(neck, 0.5);
        near(middle.y, me.base + 0.95, 0.22, 'the middle of the body');
        assert.ok(Math.hypot(middle.x - me.x, middle.z - me.z) < 0.25, 'beside himself');
      },
    });
  }
  uniforms.uWater.value = -9;
});

test('every stroke is told: at the surface when a hand comes down in front of him, below it when his feet kick', () => {
  for (const [base, most, side] of [
    [TANK.full - 1.12, 6, 1],
    [0.4, 4, -1],
  ]) {
    const play = player({ x: 15, z: -20, yaw: -Math.PI / 2, water: TANK.full });
    Object.assign(play.me, { base, feet: base, swims: true, floor: false });
    play.down('w');
    play.run(1.5);
    play.steps.length = 0;
    play.run(2);
    const count = play.steps.length;
    assert.ok(count >= 2 && count <= most, `${count} strokes in two seconds`);
    assert.ok(play.steps.every(([what, , where]) => what === 'stroke' && where === side));
  }
});

test('he holds a torch only while there is something to point it at, and his arm goes there', () => {
  const play = player();
  play.run(0.5);
  assert.ok(play.joints.torch.scale.x < 0.01);
  for (const [yaw, pitch] of [
    [0, 0],
    [0.6, 0.3],
    [-0.8, -0.3],
  ]) {
    for (let i = 0; i < 60; i++)
      play.moves.step(1 / 60, {
        ...{ m: play.me, time: i / 60, ground: play.walk.ground, gaze: play.me },
        light: { yaw, pitch, on: 1 },
      });
    for (let i = 0; i < 60; i++) play.moves.wear();
    play.joints.root.updateMatrixWorld(true);
    assert.ok(play.joints.torch.scale.x > 0.99);
    const way = play.where('beam').sub(play.where('torch')).normalize();
    /* the skeleton faces z, the visitor faces the other way at yaw 0 */
    near(Math.atan2(-way.x, -way.z), yaw, 0.05, 'to the side');
    near(Math.asin(way.y), pitch, 0.05, 'up');
  }
});

test('the hood goes up in the rain, and down again when it is dry', () => {
  const play = player();
  play.run(0.2);
  assert.equal(play.moves.hood, 0);
  play.run(0.8, { rain: true });
  assert.equal(play.moves.hood, 1);
  assert.ok(
    play.joints.cowl.scale.x > 0.99 && play.joints.hood.scale.x < 0.01 && play.joints.phones.scale.x < 0.01,
  );
  play.run(0.8);
  assert.equal(play.moves.hood, 0);
  assert.ok(play.joints.cowl.scale.x < 0.01 && play.joints.hood.scale.x > 0.99);
});

test('whatever he does, nothing twitches and no knee bends the wrong way', () => {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const names = ['w', 'a', 's', 'd', ' ', 'c', 'Shift'];
  const turn = new THREE.Quaternion();
  for (const [place, water] of [
    [{}, -9],
    [{ x: 16, z: -20 }, TANK.full],
    [{ x: -4.5, z: 11.6 }, -9],
  ]) {
    const play = player({ ...place, water });
    const before = new Map();
    const held = new Set();
    let fastest = [0, ''];
    for (let i = 0; i < 400; i++) {
      for (const name of names) {
        const on = random() < (name === 'w' ? 0.7 : 0.25);
        if (on && !held.has(name)) play.down(name);
        if (!on && held.has(name)) play.up(name);
        held[on ? 'add' : 'delete'](name);
      }
      play.me.yaw += (random() - 0.5) * 1.2;
      play.me.pitch = (random() - 0.5) * 1.4;
      play.run(0.1 + random() * 0.3, {
        fps: 120,
        look() {
          for (const side of ['shinL', 'shinR'])
            assert.ok(play.moves.pose[slotOf[side]] > -0.05, `${side} ${play.moves.pose[slotOf[side]]}`);
          for (const name of [
            'hips',
            'chest',
            'head',
            'armL',
            'armR',
            'foreL',
            'foreR',
            'legL',
            'legR',
            'shinL',
            'shinR',
          ]) {
            turn.copy(play.joints[name].quaternion);
            assert.ok(turn.toArray().every(Number.isFinite), name);
            const old = before.get(name);
            if (old) {
              const speed = old.angleTo(turn) * 120;
              if (speed > fastest[0])
                fastest = [speed, `${name}, ${JSON.stringify({ ...play.me, owed: 0 })}`];
              old.copy(turn);
            } else before.set(name, turn.clone());
          }
        },
      });
    }
    assert.ok(fastest[0] < 60, `${fastest[0].toFixed(0)} radians per second: ${fastest[1]}`);
  }
  uniforms.uWater.value = -9;
});
