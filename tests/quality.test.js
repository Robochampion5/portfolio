// Plays made-up machines, frame by frame, against the code that trades sharpness for speed.
import assert from 'node:assert/strict';
import test from 'node:test';

const WIDTH = 1440;
const HEIGHT = 800;
let visits = 0;

/* One visit. `period` is how often the browser allows a frame, `chip` how long the graphics chip needs for one at full
   sharpness, and `processor` how long the main thread needs. All in ms, as a function of the seconds since the start */
async function visit({ period, chip = () => 3, processor = () => 2, seconds = 60, hiccups = 0.003 }) {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  let waiting = [];
  globalThis.requestAnimationFrame = (callback) => waiting.push(callback);
  globalThis.devicePixelRatio = 2;
  const { createQuality } = await import(`../src/quality.js?visit=${++visits}`);

  /* light frames while the page loads, which is when the refresh rate is measured */
  let now = 0;
  for (let i = 0; i < 50; i++) {
    now += period(0);
    waiting.splice(0).forEach((callback) => callback(now));
  }

  const begin = now;
  const full = Math.sqrt(3.6e6 / (WIDTH * HEIGHT)); // pixel ratio at 60 Hz, which `chip` is meant for
  let ratio = 0;
  let changes = 0;
  const quality = createQuality({
    touch: false,
    onReading() {},
    onChange() {
      changes++;
      ratio = quality.pixelRatio(WIDTH, HEIGHT);
      quality.restart();
    },
  });
  ratio = quality.pixelRatio(WIDTH, HEIGHT);
  const sharpness = () =>
    ratio / Math.min(2, Math.sqrt((quality.rate > 90 ? 2.3e6 : 3.6e6) / (WIDTH * HEIGHT)));

  const frames = [];
  let done = [now, now]; // when the chip finished the last two frames. It works on one while the next is prepared
  let last = now;
  let rest = false;
  while (now - begin < seconds * 1000) {
    const at = (now - begin) / 1000;
    let free = done[1];
    let ready = now;
    if (!quality.halved || !(rest = !rest)) {
      quality.sample(now, now - last);
      frames.push({ at, gap: now - last, sharp: sharpness() });
      last = now;
      const work = chip(at) * (0.15 + 0.85 * (ratio / full) ** 2) * (0.95 + random() * 0.1);
      ready += processor(at) + (random() < hiccups ? 20 : 0);
      done = [done[1], Math.max(now, done[1]) + work];
      free = done[0];
    }
    const refresh = period(at);
    now += refresh * Math.max(1, Math.ceil((Math.max(ready, free) - now) / refresh - 0.05));
  }

  const end = frames.filter(({ at }) => at > seconds - 8);
  return {
    fps: (1000 * end.length) / end.reduce((sum, { gap }) => sum + gap, 0),
    sharp: end.at(-1).sharp,
    soft: frames.reduce((sum, { gap, sharp }) => sum + (sharp < 0.97 ? gap : 0), 0) / 1000,
    changes,
  };
}

const hz = (rate) => () => 1000 / rate;
const near = (value, target) =>
  assert.ok(Math.abs(value / target - 1) < 0.05, `${value} is not about ${target}`);

test('a fast machine is left alone', async () => {
  for (const rate of [60, 75, 120, 144]) {
    const result = await visit({ period: hz(rate) });
    near(result.fps, rate);
    assert.equal(result.changes, 0);
  }
});

test('a few hiccups on a fast screen do not matter', async () => {
  const result = await visit({ period: hz(144), hiccups: 0.01, seconds: 150 });
  assert.equal(result.sharp, 1);
  assert.ok(result.changes <= 4, `${result.changes} changes`);
});

test('a battery saver does not blur the picture', async () => {
  const result = await visit({ period: hz(30) });
  near(result.fps, 30);
  assert.equal(result.sharp, 1);
  assert.ok(result.soft < 2, `soft for ${result.soft} s`);
});

test('a 120 Hz screen that is held at 60 runs at 60, and at 120 once it is free', async () => {
  const held = await visit({ period: (t) => 1000 / (t < 5 ? 120 : 60) });
  near(held.fps, 60);
  assert.equal(held.sharp, 1);
  const freed = await visit({ period: (t) => 1000 / (t > 5 && t < 30 ? 60 : 120) });
  near(freed.fps, 120);
  assert.equal(freed.sharp, 1);
});

test('a screen that keeps changing its rate does not blur the picture each time', async () => {
  const result = await visit({ period: (t) => 1000 / (t % 10 < 4 ? 120 : 60), seconds: 120 });
  assert.ok(result.soft < 2, `soft for ${result.soft} s`);
});

test('a page that was asleep comes back as it was', async () => {
  const result = await visit({ period: (t) => (t > 5 && t < 185 ? 1000 : 1000 / 60), seconds: 220 });
  near(result.fps, 60);
  assert.equal(result.changes, 0);
});

test('the picture recovers after something else kept the machine busy', async () => {
  const chip = await visit({ period: hz(60), chip: (t) => (t > 10 && t < 30 ? 40 : 6), seconds: 120 });
  near(chip.fps, 60);
  assert.equal(chip.sharp, 1);
  const processor = await visit({ period: hz(120), processor: (t) => (t < 4 ? 12 : 2) });
  near(processor.fps, 120);
  assert.equal(processor.sharp, 1);
});

test('a slow chip gets a softer picture on time, and few changes', async () => {
  const result = await visit({ period: hz(60), chip: () => 24, seconds: 150 });
  near(result.fps, 60);
  assert.ok(result.sharp > 0.65 && result.sharp < 0.9, `${result.sharp} sharp`);
  assert.ok(result.changes <= 20, `${result.changes} changes`);
});

test('a fast screen with a slow chip settles for an even half of its rate', async () => {
  const result = await visit({ period: hz(120), chip: () => 32, seconds: 150 });
  near(result.fps, 60);
});
