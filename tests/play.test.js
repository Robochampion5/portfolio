// How he moves: like in a good game. He answers at once, jumps the same on every screen, climbs, swims, and never gets stuck.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { rooms } = await import('../src/rooms.js');
const { TANK, uniforms, WELL } = await import('../src/scene/shared.js');
const { createWalk, isWalkingKey } = await import('../src/walk.js');

const floor = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const DRY = -9;
const key = (name, more) => ({ key: name, shiftKey: false, ...more });
const near = (a, b, most, what) => assert.ok(Math.abs(a - b) <= most, `${what}: ${a} instead of ${b}`);
const turnOf = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/* someone on foot. In the middle of the drying line, looking north, there is nothing around them */
function player({ x = 16, z = 6.5, yaw = 0, pitch = 0, looks = true, water = DRY } = {}) {
  uniforms.uWater.value = water;
  const walk = createWalk(floor.boxes);
  walk.start({ eye: { x, y: 1.65, z }, yaw, pitch });
  const { me } = walk;
  me.looks = looks;
  const play = {
    walk,
    me,
    time: 0,
    down(...names) {
      for (const name of names)
        walk.press(key(name, { shiftKey: play.shift || name === 'Shift', repeat: false }));
      if (names.includes('Shift')) play.shift = true;
    },
    up(...names) {
      if (names.includes('Shift')) play.shift = false;
      for (const name of names) walk.release(key(name, { shiftKey: play.shift }));
    },
    /* for some seconds, or until something is true. Calls look for every frame */
    run(seconds, { fps = 60, until, look } = {}) {
      const frames = Math.round(seconds * fps);
      for (let i = 0; i < frames; i++) {
        walk.step(1 / fps);
        play.time += 1 / fps;
        look?.(me, 1 / fps);
        if (until?.(me)) return true;
      }
      return !until;
    },
    get pace() {
      return Math.hypot(me.vx, me.vz);
    },
  };
  return play;
}

/* ---------- on the ground ---------- */

test('he answers at once: at full speed after a sixth of a second, and he stops as quickly', () => {
  for (const fps of [30, 60, 120, 240]) {
    const { me, down, up, run, ...play } = player();
    down('w');
    run(1 / fps, { fps });
    assert.ok(me.z < 6.5, `${fps} fps: nothing moves in the first frame`);
    run(0.17, { fps });
    near(Math.hypot(me.vx, me.vz), 3.3, 0.35, `${fps} fps, metres per second`);
    run(0.4, { fps });
    near(Math.hypot(me.vx, me.vz), 3.3, 0.05, `${fps} fps, metres per second`);
    up('w');
    const { z } = me;
    run(0.17, { fps });
    near(Math.hypot(me.vx, me.vz), 0, 0.05, `${fps} fps, after letting go`);
    assert.ok(Math.abs(me.z - z) < 0.35, `${fps} fps: slides ${Math.abs(me.z - z).toFixed(2)} m`);
    assert.ok(play);
  }
});

test('the keys go where you look: away from you, towards you, and to both sides. He turns to where he runs', () => {
  for (const yaw of [0, 0.8, 2.5, -1.9]) {
    for (const [name, off] of [
      ['w', 0],
      ['a', Math.PI / 2],
      ['s', Math.PI],
      ['d', -Math.PI / 2],
    ]) {
      const { me, down, run } = player({ x: 18.5, z: 8.6, yaw });
      down(name);
      run(0.3);
      const way = Math.atan2(-me.vx, -me.vz); // the same way round as yaw
      assert.ok(turnOf(way, yaw + off) < 0.03, `${name}: runs ${way.toFixed(2)}, you look ${yaw}`);
      assert.ok(turnOf(me.turn, yaw + off) < 0.12, `${name}: he faces ${me.turn.toFixed(2)}`);
      assert.equal(me.yaw, yaw, `${name} moved the view`);
    }
  }
});

test('two keys at once are not faster than one', () => {
  const play = player();
  play.down('w', 'd');
  play.run(0.6);
  near(play.pace, 3.3, 0.05, 'metres per second');
});

test('without the mouse the view swings round behind him, and he can run towards you', () => {
  const side = player({ looks: false });
  side.down('d');
  side.run(1.1);
  assert.ok(side.me.yaw < -0.8, `D: the view only turned by ${side.me.yaw.toFixed(2)}`);
  side.up('d');
  side.down('ArrowLeft');
  const { yaw } = side.me;
  side.run(0.6);
  assert.ok(side.me.yaw > yaw + 0.3, 'and back with the left arrow');

  const back = player({ looks: false });
  back.down('s');
  back.run(0.8);
  assert.ok(back.me.z > 8.4, 'S brings him towards you');
  near(back.me.yaw, 0, 0.01, 'the view stays');
});

test('with Shift he runs, and it does not matter which key comes first', () => {
  for (const order of [
    ['w', 'Shift'],
    ['Shift', 'w'],
  ]) {
    const play = player({ z: 9 });
    play.down(...order);
    play.run(0.6);
    assert.ok(play.pace > 5.5 && play.pace < 6.6, `${order}: ${play.pace.toFixed(1)} m per second`);
    play.up('Shift');
    play.run(0.5);
    near(play.pace, 3.3, 0.1, 'and walks again');
  }
});

test('he takes corners like someone with grip, not like on ice', () => {
  const play = player({ x: 14.5, z: 9 });
  play.down('Shift', 'w');
  play.run(0.8);
  const { z } = play.me;
  play.up('w');
  play.down('d');
  play.run(0.3);
  assert.ok(play.me.vx > 5, `only ${play.me.vx.toFixed(1)} m per second to the right`);
  assert.ok(z - play.me.z < 0.9, `carried on for ${(z - play.me.z).toFixed(2)} m`);

  /* turning round on the spot */
  const back = player({ z: 9 });
  back.down('Shift', 'w');
  back.run(0.8);
  back.up('w');
  back.down('s');
  back.run(0.35);
  assert.ok(back.me.vz > 2.5, `still ${back.me.vz.toFixed(1)} m per second`);
});

/* ---------- in the air ---------- */

/* one jump: how high, how long, how far */
function jump({ fps = 60, hold = 1, keys = [], before = 0, ...from } = {}) {
  const play = player(from);
  play.down(...keys);
  play.run(before, { fps });
  const { x, z, base } = play.me;
  play.down(' ');
  let [high, held, time] = [0, true, 0];
  play.run(3, {
    fps,
    look: (me, dt) => {
      time += dt;
      high = Math.max(high, me.base - base);
      if (held && time >= hold) {
        play.up(' ');
        held = false;
      }
    },
    until: () => time > 0.1 && play.me.floor,
  });
  return { high, time, far: Math.hypot(play.me.x - x, play.me.z - z), play };
}

test('a jump is as high on a slow screen as on a fast one', () => {
  const all = [24, 30, 60, 75, 120, 144, 240].map((fps) => jump({ fps }));
  for (const { high, time } of all) {
    assert.ok(high > 1.15 && high < 1.4, `${high.toFixed(2)} m`);
    assert.ok(time > 0.6 && time < 0.9, `${time.toFixed(2)} s`);
  }
  const highs = all.map(({ high }) => high);
  assert.ok(Math.max(...highs) - Math.min(...highs) < 0.04, highs.map((h) => h.toFixed(3)).join(' '));
});

test('a tap is a hop, and the longer you hold the key the higher he goes', () => {
  const [tap, half, whole] = [0.02, 0.18, 1].map((hold) => jump({ hold }).high);
  assert.ok(tap > 0.25 && tap < 0.6, `tap: ${tap.toFixed(2)} m`);
  assert.ok(
    half > tap + 0.2 && half < whole - 0.1,
    `half: ${half.toFixed(2)} m, whole: ${whole.toFixed(2)} m`,
  );
});

test('he comes down faster than he goes up', () => {
  const play = player();
  play.down(' ');
  let [top, up, down] = [0, 0, 0];
  play.run(2, {
    look: (me, dt) => {
      if (me.base > top) [top, up] = [me.base, up + dt];
      else down += dt;
    },
    until: (me) => play.time > 0.1 && me.floor,
  });
  assert.ok(down < up * 0.85, `up ${up.toFixed(2)} s, down ${down.toFixed(2)} s`);
});

test('one press is one jump', () => {
  const { play } = jump({ hold: 9 });
  assert.ok(!play.run(0.6, { until: (me) => !me.floor }), 'he bounces while you hold the key');
});

test('he forgives you: a moment after the edge you can still jump, and a moment before he lands you can ask', () => {
  /* off the edge of the table */
  const edge = (late, wait = 0.6) => {
    const play = player({ yaw: Math.PI / 2 });
    Object.assign(play.me, { x: 17.3, z: 2.9, base: 0.82, feet: 0.82 });
    play.down('w');
    assert.ok(play.run(2, { until: (me) => !me.floor }), 'there is no edge');
    play.run(late);
    const { base } = play.me;
    play.down(' ');
    let top = -9;
    play.run(wait, { look: (me) => (top = Math.max(top, me.base)) });
    return top - base;
  };
  assert.ok(edge(0.05) > 1, `after 0.05 s: ${edge(0.05).toFixed(2)} m`);
  assert.ok(edge(0.14, 0.05) < 0, 'after 0.14 s he jumps off nothing');

  const { play } = jump({ hold: 0.5 });
  play.run(0.3);
  play.down(' ');
  play.run(0.1);
  play.up(' ');
  play.run(1, { until: (me) => !me.floor && me.vy < 0 && me.base < 0.35 });
  play.down(' '); // just before the feet touch the floor
  let top = 0;
  play.run(0.7, { look: (me) => (top = Math.max(top, me.base)) });
  assert.ok(top > 1, `asked too early: ${top.toFixed(2)} m`);
});

test('a running jump goes far, and he can steer a little', () => {
  const { far } = jump({ x: 14.5, z: 11, keys: ['Shift', 'w'], before: 0.7 });
  assert.ok(far > 3.6 && far < 6, `${far.toFixed(1)} m`);

  const play = player({ x: 16, z: 10 });
  play.down('w');
  play.run(0.4);
  play.down(' ');
  play.run(0.1);
  play.down('d');
  play.run(0.4);
  assert.ok(play.me.vx > 1 && play.me.vx < 3.2, `${play.me.vx.toFixed(1)} m per second to the side`);
  assert.ok(play.me.vz < -1.2, 'he keeps his swing');
});

test('nothing below him: he falls, and does not hang in the air', () => {
  const play = player();
  play.me.base = play.me.feet = 5;
  let fastest = 0;
  const landed = play.run(1.5, {
    look: (me) => (fastest = Math.min(fastest, me.vy)),
    until: (me) => play.time > 0.05 && me.floor,
  });
  assert.ok(landed, 'still in the air');
  assert.ok(fastest < -8 && fastest > -16, `${fastest.toFixed(1)} m per second`);
  near(play.me.base, 0, 0.001, 'metres above the floor');
});

/* ---------- steps and ledges ---------- */

test('he goes up and down low steps without a jump, and what you see of it is smooth', () => {
  /* over the foot of a column in the hall, 24 cm high and just wide enough to pass the column on it */
  for (const run of [false, true]) {
    const play = player({ x: 7.32, z: 8 });
    if (run) play.down('Shift');
    play.down('w');
    let [before, jerk, air, top] = [play.me.feet, 0, 0, 0];
    play.run(run ? 1 : 1.8, {
      look: (me, dt) => {
        jerk = Math.max(jerk, Math.abs(me.feet - before) / dt);
        before = me.feet;
        top = Math.max(top, me.base);
        if (!me.floor) air += dt;
      },
    });
    near(top, 0.24, 0.001, 'the height of the step');
    assert.ok(play.me.z < 3.4, `stopped at ${play.me.z.toFixed(1)}`);
    assert.ok(jerk < 4.2, `${run}: moves up at ${jerk.toFixed(1)} m per second`);
    assert.ok(air < 0.35, `in the air for ${air.toFixed(2)} s`);
  }
});

test('he can stand with his toes over an edge, and slowly over it he falls, without a tremble', () => {
  const play = player({ yaw: Math.PI / 2 });
  Object.assign(play.me, { x: 16.62, z: 2.9, base: 0.82, feet: 0.82 });
  let least = 9;
  play.run(0.5, { look: (me) => (least = Math.min(least, me.base)) });
  assert.equal(least, 0.82, 'he slips off');
  /* one short tap after the other, so that he goes over the edge as slowly as he can */
  let turns = 0;
  let before = 0.82;
  for (let i = 0; i < 40 && play.me.base > 0.01; i++) {
    play.down('w');
    play.run(0.017);
    play.up('w');
    play.run(0.2, {
      look: (me) => {
        if (me.base > before + 1e-6) turns++;
        before = me.base;
      },
    });
  }
  assert.equal(play.me.base, 0, 'he never falls');
  assert.equal(turns, 0, 'he goes up again on the way down');
});

/* things to climb: where he stands, which way he looks, and the height of the edge */
const HIGH = [
  ['the bench in the hall', -8.7, -4.9, Math.PI / 2, 0.5],
  ['the table', 17.3, 5.3, 0, 0.82],
  ['a pallet of paper', 15.3, -7.5, Math.PI / 2, 1],
  ['the other pallet', 15.3, 11.7, Math.PI / 2, 1],
  ['a desk in Munimji', -8.9, -21.2, 0, 0.78],
  ['the tribune in Nyaya Setu', -31.9, -19.8, Math.PI / 2, 0.42],
  ['a rack in the hall', -4.5, 11.6, Math.PI, 2.4],
];

test('he gets onto everything that is not higher than he can reach', () => {
  for (const [name, x, z, yaw, edge] of HIGH) {
    for (const keys of [['w'], ['Shift', 'w']]) {
      const play = player({ x, z, yaw });
      assert.ok(Math.hypot(play.me.x - x, play.me.z - z) < 0.01, `${name}: there is no room in front of it`);
      play.down(...keys);
      play.run(keys.length > 1 ? 0.12 : 0.2);
      play.down(' ');
      const up = play.run(2.5, { until: (me) => me.floor && me.base > edge - 0.02 });
      assert.ok(up, `${keys} onto ${name}: ${play.me.base.toFixed(2)} m`);
    }
  }
});

test('he jumps over the rails in Open source', () => {
  for (const [x, z, yaw, far] of [
    [-7.1, 18.35, -2.61, (me) => me.z > 19.9],
    [5.85, 22.95, 0.53, (me) => me.z < 21.6],
  ]) {
    const play = player({ x, z, yaw });
    play.down('w');
    play.run(0.2);
    assert.ok(!far(play.me));
    play.down(' ');
    assert.ok(play.run(1.5, { until: far }), `at ${play.me.x.toFixed(1)}, ${play.me.z.toFixed(1)}`);
  }
});

test('low ledges he takes in his stride, without a key', () => {
  /* up the tribune, step by step, and out of the empty stepwell on its south side */
  for (const [name, x, z, yaw, edge] of [
    ['the tribune', -34.1, -19.8, Math.PI / 2, 1.26],
    ['the stepwell', 24, -16.6, Math.PI, 0],
  ]) {
    const play = player({ x, z, yaw });
    play.me.base = play.me.feet = name === 'the tribune' ? 0.42 : WELL.floor;
    let [before, jerk] = [play.me.feet, 0];
    play.down('w');
    const up = play.run(4, {
      look: (me, dt) => {
        jerk = Math.max(jerk, Math.abs(me.feet - before) / dt);
        before = me.feet;
      },
      until: (me) => me.floor && me.base > edge - 0.02,
    });
    assert.ok(up, `${name}: ${play.me.base.toFixed(2)} m`);
    assert.ok(jerk < 5, `${name}: moves up at ${jerk.toFixed(1)} m per second`);
  }
});

test('a wall stays a wall, however often he jumps at it', () => {
  const play = player({ x: -4, z: -7, yaw: 0 });
  play.down('Shift', 'w');
  let high = 0;
  for (let i = 0; i < 12; i++) {
    play.down(' ');
    play.run(0.7, { look: (me) => (high = Math.max(high, me.base)) });
    play.up(' ');
    play.run(0.1);
  }
  assert.ok(high < 3, `climbed up to ${high.toFixed(1)} m`);
  assert.ok(play.me.z > -9.7, 'he is through');
});

test('he slides along a wall, also when he starts right in front of it', () => {
  const rad = Math.PI / 180;
  for (const [name, x, z, face] of [
    ['a wall of the hall', 8.5, -9, 0],
    ['the box around a sculpture', 0, 3.6, 0],
  ]) {
    for (const [off, least] of [
      [70, 0.8],
      [45, 0.6],
      [20, 0.25],
    ]) {
      for (const side of [1, -1]) {
        const play = player({ x, z, yaw: face });
        play.down('w');
        play.run(0.7);
        play.up('w');
        play.run(0.3);
        const from = { x: play.me.x, z: play.me.z };
        play.me.yaw = face + side * off * rad;
        play.down('w');
        play.run(0.6);
        const far = Math.hypot(play.me.x - from.x, play.me.z - from.z);
        const share = far / (3.3 * 0.55);
        assert.ok(share > least, `${name}, ${side * off} degrees: ${(share * 100).toFixed(0)} % of his pace`);
      }
    }
  }
});

test('where there is no room for him he does not go, also not in a jump', () => {
  /* the crate in Open source stands 20 cm from the wall, and that is at 12.1 */
  for (const high of [1.3, 1.22, 1.14, 1.06, 0.98]) {
    const play = player({ x: 12.4, z: 13.6 });
    play.down('Shift', 'w');
    Object.assign(play.me, { x: 12.4, z: 13, base: high, feet: high, vy: -2.6, vz: -5.3, vx: 0 });
    Object.assign(play.me, { floor: false, from: 0, late: 0, swing: 5.3 });
    let west = 99;
    play.run(0.8, { look: (me) => (west = Math.min(west, me.x)) });
    assert.ok(west > 12.3, `from ${high} m he gets to ${west.toFixed(2)}, inside the wall`);
  }
});

test('when the water leaves him lying on the bottom he stands up there, and not inside the floor', () => {
  for (const [x, z, floorAt] of [
    [12.5, -20.8, 0],
    [12.5, -23, 0],
    [24, -14, -1.5],
  ]) {
    const play = swimmer({ x, z, yaw: Math.PI / 2 });
    Object.assign(play.me, { x, z, base: 1, feet: 1 });
    play.down('w', 'c');
    play.run(1.2);
    for (let level = FULL; level > floorAt - 0.5; level -= 2.3 / 60) {
      uniforms.uWater.value = level;
      play.run(1 / 60);
    }
    play.up('w', 'c');
    play.run(0.5);
    const { me } = play;
    assert.ok(me.x > 11.9 && me.z > -23.3, `he is out at ${me.x.toFixed(2)}, ${me.z.toFixed(2)}`);
    near(me.base, play.walk.ground(me.x, me.z, me.base + 0.1), 0.02, 'his feet and the ground');
  }
  uniforms.uWater.value = DRY;
});

test('lying flat on the bottom he can leap out of shallow water, and not through the floor', () => {
  const play = swimmer({ x: 12.6, z: -21, yaw: Math.PI / 2 });
  Object.assign(play.me, { x: 12.6, z: -21, base: 1, feet: 1 });
  uniforms.uWater.value = 1.1;
  play.down('w', 'c');
  play.run(1.2);
  play.up('w', 'c');
  play.run(0.2);
  assert.ok(play.me.base < -0.1, `he lies at ${play.me.base.toFixed(2)}`);
  play.down(' ');
  let moved = 0;
  let [x, z] = [play.me.x, play.me.z];
  play.run(1.5, {
    look: (me) => {
      moved = Math.max(moved, Math.hypot(me.x - x, me.z - z));
      [x, z] = [me.x, me.z];
    },
  });
  uniforms.uWater.value = DRY;
  assert.ok(moved < 0.15, `pushed aside by ${moved.toFixed(2)} m`);
  assert.ok(play.me.base > -0.05 && play.me.x > 11.9, `he is at ${play.me.base.toFixed(2)}`);
});

/* ---------- in the water ---------- */

test('a shelf over his head stops him on the way up, and he can swim out from under it', () => {
  /* the shelves on the north wall of Will It Sink are at 2.5 m */
  const play = swimmer({ x: 28.6, z: -23, yaw: 0 });
  Object.assign(play.me, { x: 28.6, z: -23, base: -0.5, feet: -0.5 });
  play.down(' ');
  let [top, moved] = [-9, 0];
  play.run(3, {
    look: (me) => {
      top = Math.max(top, me.base);
      moved = Math.max(moved, Math.hypot(me.x - 28.6, me.z + 23));
    },
  });
  assert.ok(top + 1.62 < 2.54, `his head is at ${(top + 1.62).toFixed(2)}, in the shelf`);
  assert.ok(moved < 0.1, `pushed aside by ${moved.toFixed(2)} m`);
  play.me.yaw = Math.PI;
  play.down('w');
  assert.ok(
    play.run(3, { until: (me) => me.z > -21.5 && me.base > 1.5 }),
    'he does not get out from under it',
  );
});

const FULL = TANK.full;
const swimmer = (more) => player({ x: 20, z: -14.6, yaw: 0, water: FULL, ...more });

test('near the surface he floats up until his head is out. Further down he hangs where he is', () => {
  const play = swimmer();
  play.me.base = play.me.feet = FULL - 1.12 - 0.9;
  play.run(4);
  assert.ok(play.me.swims);
  near(play.me.base + 1.12, FULL, 0.12, 'his chin and the surface');
  assert.ok(play.pace < 0.05);

  const deep = swimmer();
  deep.me.base = deep.me.feet = 1;
  deep.run(4);
  near(deep.me.base, 1, 0.15, 'the height he hangs at');
});

test('he swims where you look, also down, and along the surface while you look ahead', () => {
  const flat = swimmer({ x: 15, z: -20, yaw: -Math.PI / 2, pitch: -0.15 });
  flat.me.base = flat.me.feet = FULL - 1.12;
  flat.down('w');
  flat.run(2);
  near(flat.me.base + 1.12, FULL, 0.2, 'he dives by himself');
  assert.ok(flat.pace > 1.8 && flat.pace < 2.8, `${flat.pace.toFixed(1)} m per second`);

  const dive = swimmer({ x: 15, z: -20, yaw: -Math.PI / 2, pitch: -0.9 });
  dive.me.base = dive.me.feet = FULL - 1.12;
  dive.down('w');
  dive.run(2);
  assert.ok(dive.me.base < FULL - 3, `only ${(FULL - 1.12 - dive.me.base).toFixed(1)} m down`);
  dive.me.pitch = 0.9;
  const { base } = dive.me;
  dive.run(1);
  assert.ok(dive.me.base > base + 0.8, 'and up again');
});

test('while the room fills up, a swimmer stays on top of the water', () => {
  const play = player({ x: 13.5, z: -22, yaw: -Math.PI / 2, water: 1.3 });
  play.down('w');
  for (let level = 1.3; level < FULL; level += 0.92 / 60) {
    uniforms.uWater.value = level;
    play.run(1 / 60);
  }
  near(play.me.base + 1.12, FULL, 0.25, 'his chin and the surface');
});

test('Space brings him up and C takes him down', () => {
  const play = swimmer();
  play.me.base = play.me.feet = 0;
  play.down('c');
  play.run(1);
  assert.ok(play.me.base < -1, `C: ${play.me.base.toFixed(1)}`);
  play.up('c');
  play.down(' ');
  const { base } = play.me;
  play.run(1);
  assert.ok(play.me.base > base + 1, `Space: only ${(play.me.base - base).toFixed(1)} m`);
});

test('from the surface he leaps out of the water', () => {
  const play = swimmer();
  play.me.base = play.me.feet = FULL - 1.12;
  play.run(0.5);
  play.down(' ');
  let top = -9;
  play.run(0.7, { look: (me) => (top = Math.max(top, me.base)) });
  assert.ok(top > FULL - 1.12 + 0.45, `${(top - FULL + 1.12).toFixed(2)} m`);
  play.up(' ');
  play.run(3);
  near(play.me.base + 1.12, FULL, 0.12, 'and floats again');
});

test('the water is told when he leaps out of it, and when he falls back in', () => {
  const play = swimmer();
  play.me.base = play.me.feet = FULL - 1.12;
  play.run(0.5);
  const told = [];
  play.walk.tell = (what, hard) => told.push([what, hard]);
  play.down(' ');
  play.run(0.05);
  play.up(' ');
  play.run(1);
  assert.deepEqual(
    told.map(([what]) => what),
    ['leap', 'splash'],
  );
  assert.ok(told[1][1] > 1 && told[1][1] < 5, `at ${told[1][1]} m per second`);
});

test('water carries him on for a while, and slows him down', () => {
  const play = swimmer({ x: 15, z: -20, yaw: -Math.PI / 2 });
  play.me.base = play.me.feet = 0;
  play.down('w');
  play.run(1.5);
  const [{ x }, fast] = [{ ...play.me }, play.pace];
  play.up('w');
  play.run(1);
  assert.ok(play.me.x - x > 0.7, `glides only ${(play.me.x - x).toFixed(2)} m`);
  assert.ok(play.pace < fast * 0.6, 'without getting slower');
  play.run(3);
  assert.ok(play.pace < 0.15);
});

test('he falls into deep water, goes under, and comes up again', () => {
  const play = swimmer();
  Object.assign(play.me, { base: 6, feet: 6, swims: false, floor: false });
  let least = 9;
  play.run(1.2, { look: (me) => (least = Math.min(least, me.base)) });
  assert.ok(least < FULL - 1.12 - 0.6, `only ${(FULL - 1.12 - least).toFixed(1)} m under`);
  assert.ok(least > WELL.floor - 0.6);
  play.run(4);
  near(play.me.base + 1.12, FULL, 0.15, 'his chin and the surface');
});

test('rising water lifts him off his feet and closes over him, and sets him down again when it goes', () => {
  const play = player({ x: 14, z: -11.6, water: TANK.low });
  let jerk = 0;
  let before = play.me.feet;
  const look = (me, dt) => {
    jerk = Math.max(jerk, Math.abs(me.feet - before) / dt);
    before = me.feet;
  };
  for (let level = TANK.low; level < FULL; level += 0.92 / 60) {
    uniforms.uWater.value = level;
    play.run(1 / 60, { look });
  }
  assert.ok(play.me.swims && play.me.base > 0.3, `at ${play.me.base.toFixed(1)} m`);
  assert.ok(FULL - play.me.base > 2.8, 'he is not under water');
  for (let level = FULL; level > TANK.low; level -= 2.3 / 60) {
    uniforms.uWater.value = level;
    play.run(1 / 60, { look });
  }
  play.run(1);
  assert.ok(play.me.floor && !play.me.swims);
  near(play.me.base, 0, 0.3, 'back on the floor');
  assert.ok(jerk < 5, `${jerk.toFixed(1)} m per second`);
});

/* ---------- whatever you do ---------- */

/* how far a body reaches into a wall */
function insideWall(x, y, z) {
  let worst = 0;
  for (const [cx, cz, hx, hz, y0, y1, yaw, , , , , , solid] of floor.boxes) {
    if (!solid || y1 < y + 0.62 || y0 > y + 1.3) continue;
    const [c, s, dx, dz] = [Math.cos(yaw), Math.sin(yaw), x - cx, z - cz];
    worst = Math.max(worst, Math.min(hx - Math.abs(dx * c - dz * s), hz - Math.abs(dx * s + dz * c)));
  }
  return worst;
}

test('whatever you press, he stays inside, out of the walls and the sculptures, and he can always go on', () => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const names = ['w', 'a', 's', 'd', ' ', 'c', 'Shift', 'ArrowLeft', 'ArrowRight'];
  for (const room of rooms) {
    const flooded = room.id === 'will-it-sink';
    for (const water of flooded ? [DRY, 0.5, FULL] : [DRY]) {
      const play = player({ x: room.camera[0], z: room.camera[2], yaw: random() * 6, water });
      const { me, walk } = play;
      const held = new Set();
      for (let i = 0; i < 260; i++) {
        me.looks = random() < 0.7;
        for (const name of names) {
          const often = name === 'w' ? 0.75 : name === ' ' ? 0.4 : 0.22;
          const on = random() < often;
          if (on && !held.has(name)) play.down(name);
          if (!on && held.has(name)) play.up(name);
          held[on ? 'add' : 'delete'](name);
        }
        me.yaw += (random() - 0.5) * 2.4;
        me.pitch = (random() - 0.5) * 1.6;
        play.run(0.25 + random() * 0.4, {
          fps: [24, 60, 60, 120][Math.floor(random() * 4)],
          look: () => {
            const { x, z, base } = me;
            const at = `${room.id}: ${x.toFixed(2)}, ${base.toFixed(2)}, ${z.toFixed(2)}`;
            assert.ok([x, z, base, me.feet, me.vx, me.vy, me.vz, me.turn].every(Number.isFinite), at);
            assert.ok(Math.abs(x) < 35.5 && z > -23.5 && z < 26.9, `outside at ${at}`);
            assert.ok(base > -2.7 && base < 5.5, `height at ${at}`);
            assert.ok(
              insideWall(x, base, z) < 0.03,
              `${insideWall(x, base, z).toFixed(2)} m inside a wall at ${at}`,
            );
            for (const { id, shape, stage } of rooms) {
              /* the car hangs in the water: below it and above it there is room */
              if (shape === null || (id === 'will-it-sink' && (me.swims || base > 2.2))) continue;
              const far = Math.hypot(x - stage[0], z - stage[2]);
              assert.ok(far > 3.2, `${far.toFixed(2)} m from the middle of ${id}: ${at}`);
            }
          },
        });
      }
      /* let go, and try to walk away in some direction */
      for (const name of held) play.up(name);
      walk.held.clear();
      me.looks = true;
      play.run(3);
      const from = { x: me.x, z: me.z, base: me.base, turn: me.turn };
      const most = Math.max(
        ...Array.from({ length: 8 }, (_, k) => {
          Object.assign(me, from, { feet: from.base, vx: 0, vy: 0, vz: 0, yaw: (k * Math.PI) / 4, pitch: 0 });
          play.down('w', ' ');
          play.run(1.2);
          play.up('w', ' ');
          return Math.hypot(me.x - from.x, me.z - from.z);
        }),
      );
      assert.ok(
        most > 1.5,
        `${room.id}: stuck at ${from.x.toFixed(2)}, ${from.base.toFixed(2)}, ${from.z.toFixed(2)}`,
      );
    }
  }
  uniforms.uWater.value = DRY;
});

test('there is glass in the windows, also at the height where he swims', () => {
  for (const [name, x, z, yaw, out] of [
    ['the big window over the water', 32.6, -21.5, 0, (me) => me.z < -23.3],
    ['the window in the east', 33.9, -14.6, -Math.PI / 2, (me) => me.x > 35.35],
  ]) {
    const play = swimmer({ x, z, yaw });
    play.me.base = play.me.feet = FULL - 1.12;
    play.down('w', 'Shift');
    play.run(4);
    assert.ok(!out(play.me), `${name}: he is out at ${play.me.x.toFixed(1)}, ${play.me.z.toFixed(1)}`);
  }
  for (const x of [-29.6, -23.9, -0.8, 5]) {
    const play = player({ x, z: -21.8, yaw: 0 });
    play.down('w', 'Shift');
    for (let i = 0; i < 5; i++) {
      play.down(' ');
      play.run(0.6);
      play.up(' ');
      play.run(0.1);
    }
    assert.ok(play.me.z > -23.3, `the slit at ${x}: he is out at ${play.me.z.toFixed(1)}`);
  }
});

/* ---------- into the picture ---------- */

test('he steps into the picture in front of you, on free ground, and you can see him', () => {
  for (const { id, camera, look } of rooms) {
    uniforms.uWater.value = DRY;
    const walk = createWalk(floor.boxes);
    const yaw = Math.atan2(camera[0] - look[0], camera[2] - look[2]);
    walk.meet({ eye: { x: camera[0], y: camera[1], z: camera[2] }, yaw, pitch: 0 });
    const { me } = walk;
    const [dx, dz] = [me.x - camera[0], me.z - camera[2]];
    const ahead = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
    assert.ok(ahead > 1.4 && ahead < 3.2, `${id}: ${ahead.toFixed(1)} m ahead`);
    assert.ok(turnOf(me.turn, yaw) < 0.01, `${id}: he looks the other way`);
    assert.ok(insideWall(me.x, me.base, me.z) < 0.01, `${id}: inside a wall`);
  }
});

test('on a French keyboard the four keys are in the same place', () => {
  const play = player();
  for (const [code, letter, way] of [
    ['KeyW', 'z', (me) => -me.vz],
    ['KeyS', 's', (me) => me.vz],
    ['KeyA', 'q', (me) => -me.vx],
    ['KeyD', 'd', (me) => me.vx],
  ]) {
    assert.ok(isWalkingKey({ ...key(letter), code }));
    play.walk.press({ ...key(letter), code });
    play.run(0.6);
    assert.ok(way(play.me) > 3, `${code} with a ${letter} on it`);
    play.walk.release({ key: letter, code });
    play.run(0.6);
  }
});

test('the space bar scrolls the page until you are on foot', () => {
  assert.ok(isWalkingKey(key('w')) && isWalkingKey(key('ArrowUp')));
  assert.ok(!isWalkingKey(key(' ')) && !isWalkingKey(key('c')) && !isWalkingKey(key('Shift')));
  assert.ok([' ', 'c', 'Shift', 'w'].every((name) => isWalkingKey(key(name), true)));
  assert.ok(!isWalkingKey({ ...key('c'), metaKey: true }, true), 'copying still works');
});
