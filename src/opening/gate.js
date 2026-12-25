// The opening screen: print marks around an empty sheet, and a drop of ink drawn in dots.
// It does not use the 3D library, so it can appear at once.
import { still, touch } from '../device.js';

const TAU = Math.PI * 2;
const WIDTH = 220; // canvas size, in CSS pixels
const HEIGHT = 300;
const CENTRE = { x: WIDTH / 2, y: HEIGHT / 2 };
const RADIUS = 40; // of the drop
const TALL = 1.36; // half its height, in radii
const RINGS = 28;
const FALL = 0.56; // seconds
const PLATES = [
  // cyan, magenta and yellow add up to white. The numbers are the direction each one slides in
  ['#00aeef', -1, 0],
  ['#ec008c', 0.5, 0.8],
  ['#ffe100', 0.5, -0.8],
];

const $ = (query) => document.querySelector(query);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => x * x * (3 - 2 * x);

const box = $('#gate');
const canvas = $('#drop');
const pen = canvas.getContext('2d');
const ask = $('#ask');
const hint = $('#or');

/* rings of dots from the round bottom up to the tip; every fourth ring and every eighth of a turn is a brighter line */
const dots = [];
for (let i = 1; i <= RINGS; i++) {
  const angle = Math.PI * (1 - i / RINGS);
  const radius = Math.max(0, RADIUS * 1.45 * Math.sin(angle) * Math.sin(angle / 2) ** 1.6);
  const count = Math.max(1, Math.round((radius * TAU) / 5.4 / 8) * 8);
  for (let j = 0; j < count; j++) {
    dots.push({
      radius,
      y: RADIUS * TALL * Math.cos(angle),
      turn: (j / count) * TAU,
      height: (Math.cos(angle) + 1) / 2, // 0 at the bottom, 1 at the tip
      line: i % 4 === 0 || j % (count / 8) === 0,
      chance: Math.random(),
      sparkle: Math.random() > 0.985,
    });
  }
}

let time = 0;
let last = 0;
let target = 0; // how much has really loaded
let shown = 0; // how much the drop shows
let hold = 0;
let fall = null;
let live = true;
let opened = false;

let density = 1;
function fit() {
  density = Math.min(devicePixelRatio || 1, 3);
  canvas.width = WIDTH * density;
  canvas.height = HEIGHT * density;
}
fit();
addEventListener('resize', fit);

function drawDrop() {
  pen.setTransform(density, 0, 0, density, 0, 0);
  pen.clearRect(0, 0, WIDTH, HEIGHT);
  pen.globalCompositeOperation = 'lighter';
  pen.fillStyle = '#eef3ff';

  const spin = time * 0.42 + hold * hold * 2.4;
  const tilt = { cos: Math.cos(0.3), sin: Math.sin(0.3) };
  const pull = ease(hold); // the drop stretches as it gets heavy
  const breath = 1 + 0.012 * Math.sin(time * 1.7);
  const band = ((time * 0.3) % 1.5) - 0.2; // a band of light that climbs the drop
  const snap = (v) => Math.round(v * density) / density;
  const ink = [];

  for (const dot of dots) {
    const due = dot.height * 0.9 + dot.chance * 0.1;
    if (due > shown) continue;

    const neck = 1 - 0.34 * pull * clamp((dot.height - 0.5) * 2);
    const x = dot.radius * neck * Math.cos(dot.turn + spin) * breath;
    const z = dot.radius * neck * Math.sin(dot.turn + spin);
    const y = dot.y * breath + RADIUS * 0.62 * pull * dot.height ** 3;
    const near = ((y * tilt.sin + z * tilt.cos) / RADIUS) * 0.5 + 0.5;
    const px = CENTRE.x + x;
    const py = CENTRE.y - (y * tilt.cos - z * tilt.sin);

    const slosh = 0.02 * Math.sin(dot.turn * 2 + time * 5.2) + 0.012 * Math.sin(dot.turn * 3 - time * 3.9);
    const level = hold * 1.06 - 0.03 + slosh * clamp(hold * 9);
    if (hold > 0.001 && dot.height < level) {
      ink.push({ px, py, light: dot.height > level - 0.035 ? 1 : 0.3 + 0.62 * near });
      continue;
    }

    let light = dot.line ? 0.16 + 0.5 * near : 0.035 + 0.13 * near;
    light += 0.9 * clamp(1 - (shown - due) * 8); // new dots flash
    light += 0.55 * near * clamp(1 - Math.abs(dot.height - band) * 11);
    if (dot.sparkle) light += 0.8 * Math.max(0, Math.sin(time * 2.2 + dot.chance * 40)) ** 6;
    const size = light > 0.7 ? 2 : 1.5;
    pen.globalAlpha = Math.min(1, light);
    pen.fillRect(snap(px - size / 2), snap(py - size / 2), size, size);
  }

  /* the ink itself: three printing plates that slide further apart the longer you hold */
  if (ink.length) {
    const apart = 0.35 + 2.7 * hold * hold;
    const shake = Math.max(0, hold - 0.55) * 3.2;
    const jitter = () => (Math.random() - 0.5) * shake;
    for (const [colour, dx, dy] of PLATES) {
      pen.fillStyle = colour;
      for (const { px, py, light } of ink) {
        pen.globalAlpha = light;
        pen.fillRect(px - 1 + dx * apart + jitter(), py - 1 + dy * apart + jitter(), 2, 2);
      }
    }
  }
  pen.globalAlpha = 1;
}

const HOLD = 'Hold to deploy';
const HINT = touch ? 'Press anywhere' : 'Or hold space';
let typing = 0;

/* a line that types itself */
function type(el, text, then) {
  const mine = ++typing;
  let n = 0;
  el.textContent = '';
  el.classList.add('typing');
  (function next() {
    if (mine !== typing) return; // interrupted, because someone is already holding
    el.textContent = text.slice(0, ++n);
    if (n < text.length) setTimeout(next, 34);
    else then?.();
  })();
}

function open() {
  opened = true;
  shown = 2;
  box.dataset.state = 'open';
  setTimeout(() => {
    if (!hold) type(ask, HOLD, () => type(hint, HINT));
  }, 750);
}

/* loading is shipping: every part of it has the name of a step on the way to production */
const STAGES = ['Staging', 'Committing', 'Pushing', 'Reviewing', 'Merging'];
const GLYPHS = 'abcdef0123456789';
const percent = (part) => `${String(Math.round(part * 100)).padStart(3, '0')}%`;
let step = -1; // the stage on show
let since = 0; // when it came
function stage(part) {
  const next = Math.min(STAGES.length - 1, Math.floor(part * STAGES.length));
  if (next !== step) [step, since] = [next, time];
  /* a new word starts as a hash, and is readable a moment later */
  const clear = still ? 99 : Math.floor((time - since) / 0.028);
  return [...STAGES[step]]
    .map((c, i) => (i < clear ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
    .join('');
}

function showLoading(dt) {
  target = Math.max(target, Math.min(0.3, time * 0.11)); // creep forward until the first real news
  shown = Math.min(target, shown + dt * 0.52);
  ask.textContent = `${stage(shown)} ${percent(shown)}`;
  document.documentElement.style.setProperty('--load', shown.toFixed(3));
  if (shown >= 0.999) open();
}

function showFall(dt) {
  fall.time += dt;
  const part = clamp(fall.time / FALL);
  const way = Math.max(0, (part - 0.1) / 0.9) ** 2;
  canvas.style.transform = `translateY(${(fall.distance * way).toFixed(1)}px) scale(${1 - 0.24 * way}, ${1 + 0.42 * way})`;
  if (part < 1) return;
  canvas.style.visibility = 'hidden';
  fall.landed();
  fall = null;
}

function loop(now) {
  if (!live) return;
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  time += dt;
  if (!opened) showLoading(dt);
  if (fall) showFall(dt);
  if (!still || !opened) drawDrop();
}
requestAnimationFrame(loop);

export const gate = {
  get opened() {
    return opened;
  },
  /* 0 to 1: how much has loaded. The screen opens at 1 */
  load(part) {
    target = Math.max(target, part);
  },
  /* 0 to 1: how full the drop is */
  hold(part) {
    if (part === hold) return;
    hold = part;
    if (!opened || fall) return;
    typing++;
    hint.textContent = HINT;
    ask.textContent = part > 0 ? `Deploying ${percent(part)}` : HOLD;
    hint.style.opacity = Math.max(0, 1 - part * 4);
  },
  /* lets go of the drop. Resolves when it reaches the given height on the page, in pixels */
  fall(height) {
    box.dataset.state = 'gone';
    ask.style.opacity = hint.style.opacity = 0;
    const bottom = canvas.getBoundingClientRect().top + CENTRE.y + RADIUS;
    return new Promise((landed) => {
      fall = { time: 0, distance: Math.max(60, height - bottom), landed };
    });
  },
  end() {
    live = false;
    box.remove();
  },
};
