// Models the character you walk around as, and writes it for the website: a hoodie with the pixel drop on its back, headphones,
// and soles in three inks.
//
//     node tools/character/builder.mjs    writes src/assets/character/builder.bin
//
// He faces z, y is up, everything is in metres, and the soles are at 0. Every part hangs on a joint. How the joints move is
// in src/moves.js.
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import * as THREE from 'three';
import { block, disc, rope, shell, softShadows } from './shapes.mjs';

const { PI, cos, sin } = Math;

/* ---------- the joints: what each one hangs on, and where ---------- */
const JOINTS = {
  hips: [null, 0, 0, 0],
  chest: ['hips', 0, 0.075, 0],
  head: ['chest', 0, 0.372, 0],
  armL: ['chest', 0.262, 0.315, 0],
  foreL: ['armL', 0, -0.2, 0],
  handL: ['foreL', 0, -0.185, 0],
  armR: ['chest', -0.262, 0.315, 0],
  foreR: ['armR', 0, -0.2, 0],
  handR: ['foreR', 0, -0.185, 0],
  legL: ['hips', 0.105, -0.02, 0],
  shinL: ['legL', 0, -0.235, 0],
  footL: ['shinL', 0, -0.235, 0],
  legR: ['hips', -0.105, -0.02, 0],
  shinR: ['legR', 0, -0.235, 0],
  footR: ['shinR', 0, -0.235, 0],
  /* what is loose */
  mop: ['head', 0, 0.3, -0.02], // his hair, which the hood presses down
  hood: ['chest', 0, 0.36, -0.13], // it hangs down his back
  cowl: ['head', 0, 0.06, -0.1], // the same hood, over his head
  phones: ['head', 0, 0.222, -0.012],
  eyes: ['head', 0, 0.222, 0.198],
  torch: ['handR', 0, -0.058, 0.012], // it points where his arm does
  beam: ['torch', 0, -0.142, 0],
  cordL: ['chest', 0.054, 0.312, 0.156],
  cordR: ['chest', -0.054, 0.312, 0.156],
};
const HIPS = 0.591; // their height above the floor

/* ---------- the surfaces: colour, roughness, metal, lacquer, nap of the cloth, and a pattern ---------- */
const PATTERNS = { plain: 0, cloth: 1, ribs: 2, grain: 3, glow: 4 };
const SURFACES = {
  hoodie: ['#3d4ec6', 0.86, 0, 0, 0.35, 'cloth'],
  ribs: ['#2f3ca8', 0.9, 0, 0, 0.3, 'ribs'],
  lining: ['#1d2464', 0.86, 0, 0, 0.35, 'cloth'],
  jogger: ['#23262f', 0.86, 0, 0, 0.35, 'cloth'],
  joggerRibs: ['#1b1d25', 0.9, 0, 0, 0.2, 'ribs'],
  skin: ['#97664f', 0.52, 0, 0, 0, 'grain'],
  hair: ['#14141b', 0.42, 0, 0.25, 0, 'plain'],
  white: ['#eceae4', 0.42, 0, 0.35, 0, 'plain'],
  print: ['#f3f5f7', 0.5, 0, 0, 0, 'glow'],
  cyan: ['#12b9ea', 0.4, 0, 0.4, 0, 'plain'],
  magenta: ['#ff2f8b', 0.4, 0, 0.4, 0, 'plain'],
  yellow: ['#ffc22e', 0.4, 0, 0.4, 0, 'plain'],
  shell: ['#e9e9ea', 0.22, 0, 0.9, 0, 'plain'],
  cushion: ['#15161a', 0.7, 0, 0, 0, 'grain'],
  steel: ['#c8ccd4', 0.25, 1, 0, 0, 'plain'],
  eye: ['#07080b', 0.12, 0, 1, 0, 'plain'],
  lamp: ['#29c6ff', 0.4, 0, 0, 0, 'glow'],
  glint: ['#ffffff', 0.4, 0, 0, 0, 'glow'],
  lip: ['#53291f', 0.6, 0, 0, 0, 'plain'],
  tube: ['#17181d', 0.32, 1, 0, 0, 'plain'],
  bulb: ['#ffe9c4', 0.4, 0, 0, 0, 'glow'],
};
const names = Object.keys(SURFACES);

/* ---------- a body to hang things on ---------- */
const joints = {};
const body = new THREE.Group();
for (const [name, [parent, x, y, z]] of Object.entries(JOINTS)) {
  joints[name] = new THREE.Group();
  joints[name].position.set(x, y, z);
  (joints[parent] ?? body).add(joints[name]);
}
const parts = [];
/*
  Hangs a shape on a joint. from: the joint that x, y and z are counted from, if that is another one
    bare  no soft shadows on it, thin: and none from it, light: how much light it gets, if that is known
*/
function on(joint, geometry, surface, [x, y, z] = [0, 0, 0], { rx = 0, ry = 0, rz = 0, from = joint, ...more } = {}) {
  const m = new THREE.Mesh(geometry);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  joints[from].add(m);
  body.updateMatrixWorld(true);
  joints[joint].attach(m);
  Object.assign(m.userData, { joint, surface, ...more });
  parts.push(m);
  return m;
}
const both = (make) => {
  make('L', 1);
  make('R', -1);
};

/* ---------- legs ---------- */
on('hips', block(0.375, 0.17, 0.262, { r: 0.045, puff: 0.05 }), 'jogger');
both((side, s) => {
  on(`leg${side}`, block(0.178, 0.285, 0.205, { r: 0.045, puff: 0.06, low: [0.96, 0.95] }), 'jogger', [0, -0.115, 0]);
  on(`shin${side}`, block(0.172, 0.215, 0.192, { r: 0.04, puff: 0.09, low: [0.9, 0.9] }), 'jogger', [0, -0.09, 0]);
  on(`shin${side}`, block(0.146, 0.045, 0.15, { r: 0.014, n: 1 }), 'joggerRibs', [0, -0.2, -0.007]);
  const stripe = block(0.006, 0.05, 0.03, { r: 0.0028, n: 1, most: 1 });
  on(`shin${side}`, stripe, 'cyan', [s * 0.0865, -0.045, 0.02], { thin: true });

  const foot = `foot${side}`;
  const sole = (y, h, surface, w, d) =>
    on(foot, block(w, h, d, { r: 0.0095, n: 1, cell: 0.08 }), surface, [0, y, 0.048]);
  sole(-0.0895, 0.021, 'cyan', 0.194, 0.32);
  sole(-0.069, 0.021, 'magenta', 0.194, 0.32);
  sole(-0.0485, 0.021, 'yellow', 0.194, 0.32);
  sole(-0.0245, 0.03, 'white', 0.19, 0.314);
  on(foot, block(0.174, 0.085, 0.292, { r: 0.034, top: [0.86, 0.74], lean: [0, -0.034] }), 'white', [0, 0.022, 0.046]);
  on(foot, block(0.15, 0.075, 0.13, { r: 0.03 }), 'white', [0, 0.05, -0.028]);
  for (const k of [0.9, 0.62, 0.34]) {
    const lace = block(0.1, 0.011, 0.016, { r: 0.005, n: 1, most: 1 });
    on(foot, lace, 'cushion', [0, -0.0185 + 0.085 * k, 0.1945 - 0.072 * k], { rx: 0.868, bare: true, thin: true });
  }
  on(foot, block(0.1, 0.045, 0.012, { r: 0.005, n: 1, most: 2 }), 'magenta', [0, 0.034, -0.0985], { thin: true });
});

/* ---------- the hoodie ---------- */
on('chest', block(0.445, 0.36, 0.292, { r: 0.07, n: 3, puff: 0.075, top: [0.94, 0.9], low: [0.97, 0.97] }), 'hoodie', [0, 0.185, 0]);
on('chest', block(0.415, 0.058, 0.276, { r: 0.018 }), 'ribs');
on('chest', block(0.265, 0.135, 0.03, { r: 0.013, top: [0.74, 1] }), 'hoodie', [0, 0.092, 0.143]);
on('chest', block(0.31, 0.07, 0.27, { r: 0.03 }), 'lining', [0, 0.353, -0.02]);
on('chest', block(0.33, 0.1, 0.07, { r: 0.03 }), 'hoodie', [0, 0.365, -0.142]); // the nape, for when the hood is up
both((side, s) => {
  const seam = block(0.012, 0.1, 0.012, { r: 0.004, n: 1, most: 1 });
  on('chest', seam, 'lining', [s * 0.112, 0.094, 0.1545], { rz: s * 0.26, thin: true });
  /* the cords of the hood */
  const cord = `cord${side}`;
  const end = s > 0 ? 0.165 : 0.185;
  const way = [
    [s * 0.052, 0.31, 0.158],
    [s * 0.056, 0.27, 0.166],
    [s * 0.059, 0.22, 0.167],
    [s * 0.056, end, 0.164],
  ];
  on(cord, rope(way, 0.0062, { n: 10, around: 6 }), 'print', [0, 0, 0], { from: 'chest', bare: true });
  on(cord, disc(0.0082, 0.03, { r: 0.003, around: 8, turns: 1 }), 'steel', [s * 0.056, end - 0.013, 0.164], { from: 'chest', bare: true, thin: true });
  on('chest', disc(0.012, 0.006, { r: 0.0025, around: 10, hole: 0.0055, turns: 1 }), 'steel', [s * 0.052, 0.312, 0.156], { rx: 1.35, bare: true, thin: true });
});
/* the edge of the hood lies around the neck, the rest hangs down the back */
const edge = [
  [0.05, 0.318, 0.163],
  [0.112, 0.345, 0.142],
  [0.182, 0.378, 0.05],
  [0.188, 0.396, -0.07],
  [0.118, 0.405, -0.16],
  [0, 0.408, -0.182],
];
const mirrored = edge.slice(0, -1).reverse();
on('chest', rope([...edge, ...mirrored.map(([x, y, z]) => [-x, y, z])], 0.047, { n: 44, around: 12 }), 'hoodie');
on('hood', block(0.31, 0.18, 0.115, { r: 0.052, n: 3, puff: 0.16, low: [0.5, 0.55] }), 'hoodie', [0, 0.312, -0.178], { rx: 0.2, from: 'chest' });
on('hood', block(0.006, 0.15, 0.012, { r: 0.0025, n: 1, most: 1 }), 'ribs', [0, 0.315, -0.242], { rx: 0.27, from: 'chest', thin: true });

/* the drop from the browser tab, in pixels, printed thick on the back */
const DROP = [
  '.......##.......',
  '.......##.......',
  '......####......',
  '......####......',
  '.....######.....',
  '.....######.....',
  '....########....',
  '....########....',
  '...##########...',
  '...##########...',
  '...##c#######...',
  '...##c#######...',
  '....#cc#####....',
  '.....######.....',
];
const PIXEL = 0.0128;
/* one flat box for every run of pixels in a row. The gaps between the pixels are drawn on the page */
DROP.forEach((row, y) => {
  for (const { 0: run, index } of row.matchAll(/#+|c+/g)) {
    const bar = block(PIXEL * run.length, PIXEL, 0.012, { r: 0.0012, n: 1, most: 1 });
    const x = -(index + run.length / 2 - 8) * PIXEL;
    const back = -0.1535 - 0.028 * (6.5 - y) * PIXEL;
    on('chest', bar, run[0] === 'c' ? 'lamp' : 'print', [x, 0.119 + (6.5 - y) * PIXEL, back], { rx: -0.028, bare: true, thin: true });
  }
});

/* ---------- arms ---------- */
both((side, s) => {
  on(`arm${side}`, block(0.148, 0.262, 0.168, { r: 0.05, puff: 0.09, low: [0.94, 0.94] }), 'hoodie', [0, -0.082, 0]);
  on(`fore${side}`, block(0.146, 0.19, 0.162, { r: 0.045, puff: 0.12, low: [0.92, 0.92] }), 'hoodie', [0, -0.07, 0]);
  on(`fore${side}`, block(0.118, 0.045, 0.134, { r: 0.014, n: 1 }), 'ribs', [0, -0.176, 0]);
  if (s > 0) {
    /* a watch */
    on('foreL', block(0.126, 0.02, 0.14, { r: 0.006, n: 1 }), 'cushion', [0, -0.158, 0]);
    on('foreL', block(0.012, 0.042, 0.046, { r: 0.005, n: 1, most: 1 }), 'cushion', [0.066, -0.158, 0]);
    on('foreL', block(0.003, 0.03, 0.034, { r: 0.0012, n: 1, most: 1 }), 'lamp', [0.0725, -0.158, 0], { bare: true, thin: true });
  }
  on(`hand${side}`, block(0.098, 0.098, 0.116, { r: 0.032, low: [0.9, 0.92] }), 'skin', [0, -0.052, 0.002]);
  on(`hand${side}`, block(0.034, 0.062, 0.04, { r: 0.015 }), 'skin', [-s * 0.045, -0.044, 0.046], { rx: -0.3, rz: s * -0.25 });
});

/* ---------- the head ---------- */
const FACE = 0.198;
on('head', block(0.15, 0.08, 0.15, { r: 0.03 }), 'skin', [0, 0, -0.005]);
on('head', block(0.45, 0.4, 0.4, { r: 0.075, n: 4, low: [0.93, 0.94] }), 'skin', [0, 0.225, 0]);
on('head', block(0.05, 0.05, 0.034, { r: 0.015 }), 'skin', [0, 0.182, FACE + 0.008]);
both((side, s) => {
  on('eyes', block(0.05, 0.078, 0.014, { r: 0.0068, n: 2, most: 2 }), 'eye', [s * 0.094, 0.222, FACE + 0.0005], { from: 'head', thin: true });
  on('eyes', block(0.0165, 0.0165, 0.004, { r: 0.0018, n: 1, most: 1 }), 'glint', [s * 0.094 + 0.0105, 0.243, FACE + 0.0083], { from: 'head', bare: true, thin: true });
  on('head', block(0.082, 0.02, 0.018, { r: 0.0075, n: 2, most: 2 }), 'hair', [s * 0.096, 0.293, FACE + 0.002], { rz: s * 0.09 });
});
on('head', block(0.05, 0.0125, 0.009, { r: 0.004, n: 1, most: 1 }), 'lip', [0.004, 0.113, FACE - 0.0055], { rx: 0.04, bare: true, thin: true });
on('head', block(0.022, 0.0125, 0.009, { r: 0.004, n: 1, most: 1 }), 'lip', [0.0355, 0.1185, FACE - 0.0055], { rx: 0.04, rz: 0.6, bare: true, thin: true });

/* hair: a cap, and tufts that all lean the same way */
let seed = 41;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
on('mop', block(0.472, 0.15, 0.425, { r: 0.07 }), 'hair', [0, 0.372, -0.012], { from: 'head' });
on('mop', block(0.462, 0.265, 0.1, { r: 0.04 }), 'hair', [0, 0.29, -0.178], { from: 'head' });
both((side, s) => on('head', block(0.05, 0.13, 0.13, { r: 0.018 }), 'hair', [s * 0.215, 0.29, 0.085]));
const tuft = (joint, x, y, z, w, h, d, rx, ry, rz) => {
  const lock = block(w, h, d, { r: 0.016, n: 1, most: 1, top: [0.86, 0.86] });
  on(joint, lock, 'hair', [x, y, z], { rx, ry, rz, from: 'head' });
};
/* the fringe, swept to one side */
[
  [-0.185, 0.36, 0.19, 0.1, 0.115],
  [-0.108, 0.352, 0.206, 0.105, 0.15],
  [-0.022, 0.358, 0.212, 0.105, 0.135],
  [0.062, 0.366, 0.21, 0.1, 0.115],
  [0.14, 0.375, 0.2, 0.095, 0.1],
  [0.2, 0.37, 0.178, 0.075, 0.11],
].forEach(([x, y, z, w, h], i) =>
  tuft('head', x, y, z, w, h, 0.075, PI + 0.22 + 0.05 * (i % 2), 0.04 * (i - 2.5), -0.22 + 0.05 * (i % 3)),
);
for (let i = 0; i < 26; i++) {
  const [a, k] = [i * 2.39996, Math.sqrt((i + 0.5) / 26)];
  const [x, z] = [cos(a) * k * 0.185, sin(a) * k * 0.165 - 0.012];
  const y = 0.437 + 0.028 * (1 - k * k) + 0.012 * random();
  const size = [0.085 + 0.03 * random(), 0.07 + 0.045 * random(), 0.085 + 0.03 * random()];
  const turn = [0.25 * random() + z * 1.6 + 0.2, random() * 0.9 - 0.45, -0.32 - x * 1.5 + 0.25 * (random() - 0.5)];
  tuft('mop', x, y, z, ...size, ...turn);
}
for (let row = 0; row < 3; row++) {
  for (let i = 0; i < 5 - (row % 2); i++) {
    const x = (i - (4 - (row % 2)) / 2) * 0.1;
    const long = 0.12 + 0.03 * random();
    tuft('mop', x, 0.4 - row * 0.068, -0.2 - row * 0.006, 0.1, long, 0.07, PI - 0.2, 0, 0.16 * (random() - 0.5) - x * 0.4);
  }
}
for (const [x, y] of [
  [-0.17, 0.2],
  [-0.085, 0.165],
  [0.005, 0.185],
  [0.09, 0.16],
  [0.17, 0.195],
])
  tuft('mop', x, y, -0.198, 0.094, 0.13, 0.055, PI - 0.12, 0, 0.08 * (random() - 0.5));

/* ---------- headphones ---------- */
const ARC = 11;
for (let i = 0; i <= ARC; i++) {
  const a = (i / ARC) * PI;
  const piece = block(0.034, 0.081, 0.062, { r: 0.011, n: 1, most: 1 });
  on('phones', piece, i === 0 || i === ARC ? 'steel' : 'shell', [cos(a) * 0.262, 0.262 + sin(a) * 0.262, -0.012], { rz: a, from: 'head' });
}
both((side, s) => {
  const o = { rz: (-s * PI) / 2, from: 'head' };
  on('phones', disc(0.082, 0.046, { r: 0.018, around: 24 }), 'cushion', [s * 0.24, 0.222, -0.012], o);
  on('phones', disc(0.088, 0.044, { r: 0.016 }), 'shell', [s * 0.276, 0.222, -0.012], o);
  on('phones', disc(0.062, 0.006, { r: 0.002, hole: 0.05, turns: 1 }), 'lamp', [s * 0.2985, 0.222, -0.012], { ...o, bare: true, thin: true });
  on('phones', disc(0.04, 0.008, { r: 0.003, around: 20, turns: 1 }), 'cushion', [s * 0.2985, 0.222, -0.012], { ...o, bare: true, thin: true });
});

/* ---------- the torch, for the dark room ---------- */
on('torch', disc(0.021, 0.15, { r: 0.004, around: 16, turns: 1 }), 'tube', [0, -0.03, 0], { thin: true });
for (const y of [0, -0.012, -0.024, -0.036])
  on('torch', disc(0.0225, 0.005, { r: 0.002, around: 16, turns: 1 }), 'cushion', [0, y - 0.035, 0], { thin: true, bare: true });
on('torch', disc(0.035, 0.046, { r: 0.008, around: 20, turns: 2 }), 'tube', [0, -0.118, 0], { thin: true });
on('torch', disc(0.0355, 0.004, { r: 0.0015, around: 20, turns: 1 }), 'cyan', [0, -0.108, 0], { thin: true, bare: true });
on('torch', disc(0.028, 0.004, { r: 0.0015, around: 20, turns: 1 }), 'bulb', [0, -0.1405, 0], { thin: true, bare: true });

/* ---------- the hood over his head, for when it rains ---------- */
const [W, H, Q, MID, FRONT] = [0.262, 0.254, 0.15, 0.252, 0.128];
const bend = (cx, cy, from) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = from + (i / 5) * (PI / 2);
    return [cx + cos(a) * Q, MID + cy + sin(a) * Q, FRONT];
  });
const rim = [
  ...bend(W - Q, H - Q, 0),
  ...bend(Q - W, H - Q, PI / 2),
  ...bend(Q - W, Q - H, PI),
  ...bend(W - Q, Q - H, PI * 1.5),
];
/* from the rim to the back of his head: z, the middle, half as wide, half as high, and the corners */
const OUTSIDE = [
  [FRONT, MID, W, H, Q],
  [0.07, 0.256, 0.277, 0.269, 0.155],
  [-0.01, 0.262, 0.287, 0.281, 0.165],
  [-0.1, 0.268, 0.289, 0.289, 0.175],
  [-0.18, 0.269, 0.275, 0.284, 0.18],
  [-0.24, 0.264, 0.244, 0.26, 0.17],
  [-0.284, 0.257, 0.196, 0.217, 0.15],
  [-0.311, 0.25, 0.134, 0.153, 0.11],
  [-0.323, 0.246, 0.062, 0.074, 0.055],
];
const INSIDE = [
  [FRONT, MID, W - 0.006, H - 0.006, Q],
  [0.05, 0.255, 0.252, 0.247, 0.15],
  [-0.05, 0.258, 0.252, 0.247, 0.15],
];
on('cowl', shell(OUTSIDE), 'hoodie', [0, 0, 0], { from: 'head' });
on('cowl', shell(INSIDE, { inside: true }), 'hoodie', [0, 0, 0], { from: 'head', light: 0.3 });
on('cowl', rope(rim, 0.033, { n: 72, around: 10, closed: true }), 'hoodie', [0, 0, 0], { from: 'head' });
const seam = OUTSIDE.slice(1).map(([z, middle, , high]) => [0, middle + high, z]);
const down = OUTSIDE.slice(3).reverse().map(([z, middle, , high]) => [0, middle - high * 0.9, z]);
on('cowl', rope([...seam, [0, 0.246, -0.327], ...down], 0.0055, { n: 48, around: 6 }), 'ribs', [0, 0, 0], { from: 'head', thin: true });

/* ---------- soft shadows, with the arms a little away from the body ---------- */
joints.armL.rotation.z = 0.22;
joints.armR.rotation.z = -0.22;
body.updateMatrixWorld(true);
const isUp = ({ userData }) => userData.joint === 'cowl';
const isDown = ({ userData }) => ['hood', 'phones', 'mop'].includes(userData.joint);
const shade = new Map();
for (const [set, keep] of [
  [parts.filter((m) => !isUp(m)), () => true],
  [parts.filter((m) => !isDown(m)), isUp],
])
  softShadows(set).forEach((light, i) => keep(set[i]) && shade.set(set[i], light));
for (const m of parts) if (m.userData.light) shade.get(m).fill(m.userData.light);

/* ---------- write it down ---------- */
const order = Object.keys(JOINTS);
const LIMIT = 0.75; // metres from a joint: the numbers go up to 32767
const place = [];
const facing = [];
const index = [];
const p = new THREE.Vector3();
for (const m of parts) {
  const { joint, surface } = m.userData;
  const { position, normal } = m.geometry.attributes;
  const first = place.length / 4;
  const light = shade.get(m);
  m.updateMatrix();
  const turn = new THREE.Matrix3().getNormalMatrix(m.matrix);
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(m.matrix);
    if (Math.max(...p.toArray().map(Math.abs)) > LIMIT) throw new Error(`${joint} is larger than the limit`);
    place.push(...p.toArray().map((v) => Math.round((v / LIMIT) * 32767)), order.indexOf(joint) * 64 + names.indexOf(surface));
    p.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
    facing.push(...p.toArray().map((v) => Math.round(v * 127)), Math.round(light[i] * 127));
  }
  for (const k of m.geometry.index.array) index.push(first + k);
}
const linear = (hex) => new THREE.Color(hex).toArray().map((v) => +v.toFixed(4)); // three keeps its colours linear
const head = {
  hips: HIPS,
  limit: LIMIT,
  vertices: place.length / 4,
  indices: index.length,
  joints: order.map((name) => {
    const [parent, ...at] = JOINTS[name];
    return [name, order.indexOf(parent), ...at];
  }),
  names,
  surfaces: names.map((name) => {
    const [colour, ...rest] = SURFACES[name];
    return [...linear(colour), ...rest.slice(0, 4), PATTERNS[rest[4]]];
  }),
};
let text = JSON.stringify(head);
while ((text.length + 4) % 8) text += ' ';
const size = Buffer.alloc(4);
size.writeUInt32LE(text.length);
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const data = Buffer.concat([
  size,
  Buffer.from(text),
  bytes(new Int16Array(place)),
  bytes(new Int8Array(facing)),
  bytes(new Uint16Array(index)),
]);
const folder = new URL('../../src/assets/character/', import.meta.url);
mkdirSync(folder, { recursive: true });
const packed = gzipSync(data, { level: 9 });
writeFileSync(new URL('builder.bin', folder), packed);
console.log(
  `${parts.length} parts, ${head.vertices} vertices, ${index.length / 3} triangles, ${(packed.length / 1024).toFixed(0)} KB`,
);
