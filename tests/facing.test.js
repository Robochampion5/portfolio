// Every sculpture shows its front to the visitor, wherever they are and however they get there.
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.matchMedia = () => ({ matches: false });
const { SWAY, towards, turnBy } = await import('../src/facing.js');
const degrees = (radians) => (Math.atan2(Math.sin(radians), Math.cos(radians)) * 180) / Math.PI;

test('it comes round to face you, wherever you stand', () => {
  for (let k = 0; k < 36; k++) {
    const place = (k * Math.PI) / 18;
    const [east, south] = [Math.sin(place) * 6, Math.cos(place) * 6];
    for (const start of [-3, 0, 1.4, 40]) {
      let angle = start;
      for (let i = 0; i < 90; i++) angle += turnBy(angle, east, south, 1 / 60);
      assert.ok(Math.abs(degrees(angle - towards(east, south))) < 0.5, `from ${start} to ${k * 10} degrees`);
    }
  }
});

test('it takes the short way round', () => {
  /* you walk past the back of it, where the angle jumps from half a turn to minus half a turn */
  const [before, after] = [towards(0.1, -5), towards(-0.1, -5)];
  assert.ok(Math.abs(degrees(before - after)) < 3);
  assert.ok(Math.abs(turnBy(before, -0.1, -5, 1 / 60)) < 0.01);
});

test('you never see its side, not even when you run around it as close as you can', () => {
  const run = 3.3 * 1.75; // metres per second
  const near = 3.5; // metres from its middle
  let angle = 0;
  let worst = 0;
  for (let i = 0; i < 1200; i++) {
    const at = (i / 60) * (run / near);
    const [east, south] = [Math.sin(at) * near, Math.cos(at) * near];
    angle += turnBy(angle, east, south, 1 / 60);
    worst = Math.max(worst, Math.abs(degrees(angle - towards(east, south))));
  }
  assert.ok(worst + degrees(SWAY) < 25, `turned away by ${worst.toFixed(0)} degrees`);
});

test('it does not spin when you swim right below it', () => {
  for (const [east, south] of [
    [0, 0],
    [0.2, 0.1],
    [-0.3, 0.2],
  ])
    assert.equal(turnBy(1, east, south, 1 / 60) + 0, 0);
});
