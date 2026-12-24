// The sculptures. Each one is covered in sample points, stored as textures for the simulation.
// pos.w = which moving part a point belongs to. nrm.w = ink: 0 steel, 1 project colour, 2 cyan, 3 magenta, 4 yellow, 5 black, 6 pearl.
import * as THREE from 'three';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';
import { touch } from '../device.js';
import { vec3 } from './shared.js';

export const SIDE = touch ? 192 : 352,
  COUNT = SIDE * SIDE; // one texel per bead
let seed = 7;
export const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const TAU = Math.PI * 2,
  place = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(
      vec3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      vec3(1, 1, 1),
    );
const box = (a, b, c) => new THREE.BoxGeometry(a, b, c),
  cyl = (a, b, h, n = 40) => new THREE.CylinderGeometry(a, b, h, n),
  ball = (r) => new THREE.SphereGeometry(r, 20, 14),
  ring = (r, t) => new THREE.TorusGeometry(r, t, 8, 52);
const mesh = (a) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    return g;
  },
  quad = (a, b, c, d) => mesh([...a, ...b, ...c, ...a, ...c, ...d]);
/* only the sides a visitor can see, so every point counts */
const block = (a, b, c) => {
  const g = box(a, b, c).toNonIndexed(),
    n = g.attributes.normal,
    p = g.attributes.position,
    keep = [];
  for (let i = 0; i < n.count; i++)
    if (n.getX(i) > 0.5 || n.getY(i) > 0.5 || n.getZ(i) > 0.5) keep.push(p.getX(i), p.getY(i), p.getZ(i));
  return mesh(keep);
};
const rod = (a, b, r) => new THREE.TubeGeometry(new THREE.LineCurve3(vec3(...a), vec3(...b)), 6, r, 6);

/* work in short slices so the page keeps its frame rate while sculptures are being prepared */
export const pacing = { slice: 2.5 }; // milliseconds of work between breaks
async function fill(each, quick) {
  let t = performance.now();
  for (let i = 0; i < COUNT; i++) {
    each(i);
    if (!quick && (i & 511) === 511 && performance.now() - t > pacing.slice) {
      await new Promise((r) => setTimeout(r));
      t = performance.now();
    }
  }
}

/* surface sampling: list of [geometry, placement, moving part, ink, density, normal]. A short normal makes smaller beads, for lettering */
const SMALL = [0, 0.27, 0.53];
async function sample(list, quick) {
  const parts = list.map(([g, m, tag = 0, ink = 0, density = 1, face]) => {
    g = g.index ? g.toNonIndexed() : g.clone();
    g.applyMatrix4(m);
    g.computeVertexNormals();
    const p = g.attributes.position,
      a = vec3(),
      b = vec3(),
      c = vec3();
    let area = 0;
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1).sub(a);
      c.fromBufferAttribute(p, i + 2).sub(a);
      area += b.cross(c).length() / 2;
    }
    return {
      s: new MeshSurfaceSampler(new THREE.Mesh(g)).setRandomGenerator(rand).build(),
      w: area * density,
      tag,
      ink,
      face,
    };
  });
  const total = parts.reduce((t, s) => t + s.w, 0),
    pos = new Float32Array(COUNT * 4),
    nrm = new Float32Array(COUNT * 4),
    p = vec3(),
    n = vec3();
  let sum = 0;
  for (const s of parts) s.upTo = sum += s.w / total;
  await fill((i) => {
    const r = rand(),
      s = parts.find((q) => r < q.upTo) || parts[parts.length - 1];
    s.s.sample(p, n);
    if (s.face) n.set(...s.face);
    pos.set([p.x, p.y, p.z, s.tag], i * 4);
    nrm.set([n.x, n.y, n.z, typeof s.ink === 'function' ? s.ink(p) : s.ink], i * 4);
  }, quick);
  return { pos, nrm };
}

/* words, read back from a small canvas: a list of filled cells, scaled so the word is 1 wide */
function letters(lines, size, step) {
  const c = document.createElement('canvas'),
    k = c.getContext('2d', { willReadFrequently: true }),
    font = `700 ${size}px "Geist Mono", ui-monospace, monospace`,
    lh = Math.round(size * 0.92);
  k.font = font;
  c.width = Math.ceil(Math.max(...lines.map((l) => k.measureText(l).width))) + 8;
  c.height = Math.round(lh * lines.length + size * 0.3);
  k.font = font;
  k.fillStyle = '#fff';
  k.textAlign = 'center';
  lines.forEach((l, i) => k.fillText(l, c.width / 2, lh * (i + 1)));
  const d = k.getImageData(0, 0, c.width, c.height).data,
    on = [];
  for (let j = 0; j < c.height; j += step)
    for (let i = 0; i < c.width; i += step) if (d[(j * c.width + i) * 4 + 3] > 127) on.push([i, j]);
  const xs = on.map((o) => o[0]),
    ys = on.map((o) => o[1]),
    x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    w = Math.max(...xs) + step - x0,
    h = Math.max(...ys) + step - y0;
  return { cells: on.map(([i, j]) => [(i - x0) / w - 0.5, (0.5 * h) / w - (j - y0) / w]), cell: step / w };
}
const word = (text, width) => {
  const { cells, cell } = letters([text], 60, 2),
    a = [],
    s = cell * width;
  for (const [u, v] of cells) {
    const x = u * width,
      y = v * width;
    a.push(x, y - s, 0, x + s, y - s, 0, x + s, y, 0, x, y - s, 0, x + s, y, 0, x, y, 0);
  }
  return mesh(a);
};

/* the opening: four linked ribbons on a torus in four dimensions. pos.xy are angles, the shader does the rest */
async function ribbons(quick) {
  const pos = new Float32Array(COUNT * 4),
    nrm = new Float32Array(COUNT * 4),
    N = 4;
  await fill((i) => {
    const a = rand() * TAU,
      lane = Math.floor(rand() * N),
      edge = rand() < 0.16,
      v = edge ? (rand() < 0.5 ? -1 : 1) * (0.292 + rand() * 0.016) : (rand() - 0.5) * 0.58;
    pos.set([a, a + ((lane + v) * TAU) / N, rand() < 0.5 ? -1 : 1, 0], i * 4);
    nrm.set([0, 1, 0, edge ? 0 : 6], i * 4);
  }, quick);
  return { pos, nrm };
}
function scales(quick) {
  // parts: 1 beam, 2 left pan, 3 right pan
  const l = [
    [cyl(1.0, 1.1, 0.12), place(0, 1.06), 0, 0, 1.2],
    [cyl(0.72, 0.82, 0.12), place(0, 1.2), 0, 0, 1.2],
    [cyl(0.42, 0.5, 0.12), place(0, 1.33), 0, 1, 1.4],
    [cyl(0.07, 0.16, 3.0), place(0, 2.88), 0, 0, 2],
    [ball(0.2), place(0, 4.74), 0, 1, 2],
    [ring(0.18, 0.045), place(0, 4.36), 0, 1, 2],
    [rod([-1.95, 4.5, 0], [1.95, 4.5, 0], 0.055), place(), 1, 0, 2.6],
    [ball(0.1), place(-1.95, 4.5), 1, 1, 3],
    [ball(0.1), place(1.95, 4.5), 1, 1, 3],
  ];
  for (const s of [-1, 1]) {
    const t = s < 0 ? 2 : 3,
      x = s * 1.95;
    for (let k = 0; k < 3; k++) {
      const a = k * 2.094 + 0.5;
      l.push([
        rod([x, 4.5, 0], [x + Math.cos(a) * 0.82, 2.7, Math.sin(a) * 0.82], 0.012),
        place(),
        t,
        0,
        3.4,
      ]);
    }
    l.push(
      [
        new THREE.SphereGeometry(0.88, 36, 8, 0, TAU, Math.PI * 0.68, Math.PI * 0.32),
        place(x, 2.98),
        t,
        1,
        1.1,
      ],
      [ring(0.83, 0.028), place(x, 2.7, 0, Math.PI / 2), t, 0, 2.2],
    );
  }
  l.push(
    [box(0.55, 0.1, 0.42), place(-1.95, 2.34), 2, 0, 1.8],
    [box(0.5, 0.1, 0.4), place(-1.93, 2.45, 0, 0, 0.3), 2, 0, 1.8],
    [box(0.52, 0.1, 0.4), place(-1.96, 2.56, 0, 0, -0.2), 2, 0, 1.8],
    [box(0.44, 0.44, 0.44), place(1.95, 2.44, 0, 0, 0.5), 3, 0, 1.6],
  );
  return sample(l, quick);
}
function shop(quick) {
  // a corner shop and its chat. parts: 1 the assistant's message, 2 the customer's
  const l = [
    [box(3, 0.1, 2.2), place(0, 1.05, 0.1), 0, 0, 1],
    [box(2.8, 1.8, 0.06), place(0, 2, -0.88), 0, 0, 1],
    [box(0.06, 1.8, 1.4), place(-1.4, 2, -0.18), 0, 0, 1],
    [box(0.06, 1.8, 1.4), place(1.4, 2, -0.18), 0, 0, 1],
    [
      box(2.4, 0.62, 0.42),
      place(0, 1.41, 0.62),
      0,
      (p) => (p.z > 0.8 && Math.floor((p.x + 5) / 0.24) % 2 ? 1 : 0),
      1.7,
    ],
    [box(2.56, 0.05, 0.54), place(0, 1.75, 0.62), 0, 0, 1.8],
  ];
  for (const [n, y] of [1.6, 2.0, 2.4].entries()) {
    l.push([box(2.7, 0.03, 0.32), place(0, y, -0.7), 0, 0, 1.3]);
    for (let i = 0; i < 9; i++) {
      const h = 0.13 + (0.13 * ((i * 7 + n * 5) % 4)) / 3;
      l.push([
        (i + n) % 3 ? box(0.2, h, 0.2) : cyl(0.09, 0.09, h, 18),
        place(-1.18 + i * 0.295, y + 0.02 + h / 2, -0.66),
        0,
        [4, 0, 3, 2, 1][(i * 3 + n) % 5],
        1.9,
      ]);
    }
  }
  const stripe = (p) => (Math.floor((p.x + 1.7) / 0.34) % 2 ? 0 : 1);
  l.push([
    quad([-1.7, 2.56, 1.3], [1.7, 2.56, 1.3], [1.7, 3.02, -0.1], [-1.7, 3.02, -0.1]),
    place(),
    0,
    stripe,
    2,
  ]);
  for (let i = 0; i < 10; i++)
    l.push([
      new THREE.CircleGeometry(0.17, 14, Math.PI, Math.PI),
      place(-1.53 + i * 0.34, 2.56, 1.3),
      0,
      stripe,
      2.2,
    ]);
  for (const x of [-1.6, 1.6]) l.push([rod([x, 1.1, 1.2], [x, 2.56, 1.26], 0.03), place(), 0, 0, 2.5]);
  l.push(
    [box(2.7, 0.4, 0.07), place(0, 3.24, -0.06), 0, 5, 1.5],
    [word('MUNIMJI', 2.3), place(0, 3.24, 0.0), 4, 0, 11, SMALL],
  );
  const bubble = (w, h, tail) => {
    const s = new THREE.Shape(),
      r = 0.2,
      x = w / 2,
      y = h / 2;
    s.moveTo(-x + r, -y);
    if (tail < 0) {
      s.lineTo(-x + 0.22, -y);
      s.lineTo(-x + 0.1, -y - 0.26);
      s.lineTo(-x + 0.52, -y);
    } else {
      s.lineTo(x - 0.52, -y);
      s.lineTo(x - 0.1, -y - 0.26);
      s.lineTo(x - 0.22, -y);
    }
    s.lineTo(x - r, -y);
    s.absarc(x - r, -y + r, r, -Math.PI / 2, 0);
    s.lineTo(x, y - r);
    s.absarc(x - r, y - r, r, 0, Math.PI / 2);
    s.lineTo(-x + r, y);
    s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI);
    s.lineTo(-x, -y + r);
    s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
    return new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: false, curveSegments: 8 });
  };
  const rupee = [
    'XXXXXXXXX',
    '....XXX..',
    '.....XX..',
    'XXXXXXXXX',
    '.....XX..',
    '....XXX..',
    'XXXXXX...',
    '.XXX.....',
    '..XXX....',
    '...XXX...',
    '....XXX..',
    '.....XXX.',
  ];
  l.push([
    bubble(1.7, 1.25, 1),
    place(0.78, 4.5, 0.25),
    1,
    (p) =>
      p.z > 0.38 &&
      rupee[Math.floor((4.5 + 0.42 - p.y) / 0.07)]?.[Math.floor((p.x - 0.78 + 0.36) / 0.08)] === 'X'
        ? 0
        : 1,
    2,
  ]);
  l.push([
    bubble(1.35, 0.82, -1),
    place(-1.12, 4.12, 0.1),
    2,
    (p) => {
      const v = (4.12 + 0.26 - p.y) / 0.19,
        r = Math.floor(v);
      return p.z > 0.23 && r >= 0 && r < 3 && v - r < 0.5 && p.x > -1.62 && p.x < [-0.62, -0.74, -1.0][r]
        ? 5
        : 0;
    },
    2,
  ]);
  return sample(l, quick);
}
function car(quick) {
  // parts: 1 water surface, 2 the sides of the water
  const outline = new THREE.Shape(
    [
      [-2.05, 0.42],
      [-2.08, 0.82],
      [-1.78, 1],
      [-1.12, 1.07],
      [-0.55, 1.56],
      [0.62, 1.6],
      [1.28, 1.1],
      [2, 0.98],
      [2.1, 0.7],
      [2.05, 0.42],
    ].map((p) => new THREE.Vector2(...p)),
  );
  const g = new THREE.ExtrudeGeometry(outline, {
    depth: 1.5,
    bevelEnabled: true,
    bevelSize: 0.07,
    bevelThickness: 0.12,
    bevelSegments: 3,
  });
  g.translate(0, 1, -0.75);
  const glass = (p) => {
    const y = p.y - 1,
      x = p.x;
    return y > 1.13 &&
      y < 1.5 &&
      x > -0.98 + (y - 1.1) * 1.1 &&
      x < 1.12 - (y - 1.1) * 1.15 &&
      Math.abs(x - 0.05) > 0.045
      ? 5
      : 0;
  };
  const l = [[g, place(), 0, glass, 1.7]];
  for (const x of [-1.25, 1.28])
    for (const z of [-0.8, 0.8])
      l.push(
        [new THREE.TorusGeometry(0.32, 0.1, 10, 34), place(x, 1.42, z), 0, 5, 1.6],
        [cyl(0.19, 0.19, 0.12, 24), place(x, 1.42, z, Math.PI / 2), 0, 0, 2.2],
      );
  for (const z of [-0.5, 0.5])
    l.push(
      [box(0.05, 0.13, 0.32), place(-2.14, 1.75, z), 0, 4, 10],
      [box(0.05, 0.11, 0.3), place(2.16, 1.8, z), 0, 3, 9],
    );
  const top = new THREE.PlaneGeometry(4.8, 3.3);
  top.rotateX(-Math.PI / 2);
  l.push([top, place(0, 1.55), 1, 1, 1.25]);
  for (const [w, x, z, r] of [
    [4.8, 0, 1.65, 0],
    [4.8, 0, -1.65, 0],
    [3.3, 2.4, 0, Math.PI / 2],
    [3.3, -2.4, 0, Math.PI / 2],
  ])
    l.push([new THREE.PlaneGeometry(w, 0.75), place(x, 1.18, z, 0, r), 2, 1, 0.32]);
  return sample(l, quick);
}
function city(quick) {
  // part 1: the pin
  const l = [],
    heights = [
      [2.1, 1.4, 2.5, 1.7],
      [1.6, 0, 0, 1.2],
      [1.0, 0, 0, 1.5],
      [0.5, 0, 0, 0.7],
    ],
    size = 0.86,
    gap = 1.16;
  heights.forEach((r, j) =>
    r.forEach((h, i) => {
      if (!h) return;
      const x = (i - 1.5) * gap,
        z = (j - 1.5) * gap;
      const windows = (p) => {
        // three lit or dark windows to a floor
        if (p.y > 1.05 + h - 0.06) return 0;
        const front = p.z > z + size / 2 - 0.01,
          u = ((front ? p.x - x : p.z - z) / size + 0.5) * 3,
          v = (p.y - 1.05) / 0.3,
          iu = Math.floor(u),
          iv = Math.floor(v);
        return Math.abs(u - iu - 0.5) < 0.3 && Math.abs(v - iv - 0.5) < 0.3
          ? Math.sin(iu * 12.9 + iv * 78.2 + i * 37 + j * 11 + (front ? 0 : 5)) > 0.15
            ? 1
            : 5
          : 0;
      };
      l.push([block(size, h, size), place(x, 1.05 + h / 2, z), 0, windows, 1]);
    }),
  );
  const free = [0.27, 0.98]; // the one empty bay
  for (const z of [-0.42, 0.98]) {
    for (let i = 0; i < 5; i++) l.push([block(0.03, 0.02, 0.74), place(-1.08 + i * 0.54, 1.06, z), 0, 0, 3]);
    for (let i = 0; i < 4; i++) {
      const x = -0.81 + i * 0.54;
      if (Math.abs(x - free[0]) < 0.01 && z === free[1]) continue;
      l.push(
        [block(0.34, 0.13, 0.6), place(x, 1.15, z), 0, 0, 2.4],
        [block(0.29, 0.1, 0.32), place(x, 1.26, z - 0.02), 0, 5, 2.6],
        [block(0.3, 0.04, 0.02), place(x, 1.16, z + 0.3), 0, 4, 9],
      );
    }
  }
  l.push([block(0.46, 0.01, 0.7), place(free[0], 1.06, free[1]), 0, 1, 5]);
  const side = [
    [0, 0],
    [0.1, 0.22],
    [0.24, 0.52],
    [0.4, 0.82],
    [0.47, 1.08],
    [0.44, 1.3],
    [0.32, 1.5],
    [0.14, 1.6],
    [0, 1.62],
  ].map((p) => new THREE.Vector2(...p));
  l.push([
    new THREE.LatheGeometry(side, 40),
    place(free[0], 1.9, free[1]),
    1,
    (p) => (Math.hypot(p.x - free[0], p.y - 2.97) < 0.2 && p.z > free[1] ? 0 : 1),
    2.6,
  ]);
  return sample(l, quick);
}
function merges(quick) {
  // two branches joining a trunk. parts: 1 and 2 the branches, 3 the trunk
  const l = [
      [cyl(0.62, 0.74, 0.12), place(0, 0.96), 0, 0, 1.2],
      [rod([0, 1, 0], [0, 5.35, 0], 0.07), place(), 3, 0, 3],
      [cyl(0.001, 0.19, 0.36, 24), place(0, 5.5), 3, 0, 2.6],
    ],
    ease = (x) => {
      x = Math.min(1, Math.max(0, x));
      return x * x * (3 - 2 * x);
    };
  for (const y of [1.35, 2.05, 3.95]) l.push([ball(0.17), place(0, y), 3, 0, 2]);
  for (const [tag, az, y0, y1, R, name] of [
    [1, 0.3, 1.55, 3.25, 1.2, '#114'],
    [2, Math.PI - 0.3, 2.5, 4.75, 1.3, '#115'],
  ]) {
    const at = (s) =>
        vec3(
          Math.cos(az) * R * ease(s / 0.34) * ease((1 - s) / 0.34),
          y0 + (y1 - y0) * s,
          Math.sin(az) * R * ease(s / 0.34) * ease((1 - s) / 0.34),
        ),
      pts = [];
    for (let i = 0; i <= 24; i++) pts.push(at(i / 24));
    l.push(
      [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 70, 0.062, 10), place(), tag, 1, 3],
      [ball(0.27), place(0, y1), tag, 1, 1.8],
      [ring(0.46, 0.03), place(0, y1, 0, Math.PI / 2), tag, 0, 2.4],
    );
    for (const s of [0.4, 0.6]) l.push([ball(0.17), place(...at(s).toArray()), tag, 1, 2]);
    const side = Math.sign(Math.cos(az));
    l.push([word(name, 1.3), place(side * (R + 0.98), (y0 + y1) / 2, 0.4), 4, 0, 11, SMALL]);
  }
  return sample(l, quick);
}
async function greeting(quick) {
  // printed slightly out of register: white, then cyan, magenta and yellow behind
  const { cells, cell } = letters(['SAY', 'HI'], 150, 2),
    w = 2.7,
    pos = new Float32Array(COUNT * 4),
    nrm = new Float32Array(COUNT * 4),
    plates = [
      [0.56, 0, 0, 0.1, 0],
      [0.72, -0.06, 0.035, -0.1, 2],
      [0.88, 0.06, -0.035, -0.22, 3],
      [1, 0, -0.085, -0.34, 4],
    ];
  await fill((i) => {
    const [u, v] = cells[Math.floor(rand() * cells.length)],
      r = rand(),
      [, dx, dy, z, ink] = plates.find((p) => r < p[0]);
    pos.set(
      [(u + rand() * cell) * w + dx, 3.6 + (v - rand() * cell) * w + dy, z + (rand() - 0.5) * 0.03, 0],
      i * 4,
    );
    nrm.set([0, 0.45, 0.89, ink], i * 4);
  }, quick);
  return { pos, nrm };
}

/* the About page, a sister of the opening shape: one band, slit down the middle and tied in a trefoil knot. pos.xy = place along it and across it */
async function knotted(quick) {
  const pos = new Float32Array(COUNT * 4),
    nrm = new Float32Array(COUNT * 4),
    pace = (s) => Math.sqrt(17 + 8 * Math.cos(3 * s) + 9 * Math.cos(3 * s) ** 2);
  await fill((i) => {
    let s;
    do s = rand() * TAU;
    while (rand() * 5.9 > pace(s)); // even spacing along the knot
    const r = rand(),
      slit = r < 0.1,
      rim = r > 0.89,
      v = slit ? 0.08 + rand() * 0.018 : rim ? 0.47 + rand() * 0.018 : 0.098 + rand() * 0.372;
    pos.set([s, rand() < 0.5 ? -v : v, rand() < 0.5 ? -1 : 1, 0], i * 4);
    nrm.set([0, 0, 1, slit ? 1 : rim ? 0 : 6], i * 4);
  }, quick);
  return { pos, nrm };
}

const makers = [ribbons, scales, shop, car, city, merges, greeting, knotted],
  made = [];
const texture = (a) => {
  const t = new THREE.DataTexture(a, SIDE, SIDE, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
};
export const shapeCount = makers.length,
  ready = (i) => made[i];
export async function build(i, quick) {
  const s = await makers[i](quick);
  return (made[i] = { p: texture(s.pos), n: texture(s.nrm) });
}
export const randoms = () => {
  const a = new Float32Array(COUNT * 4);
  for (let i = 0; i < a.length; i++) a[i] = rand();
  return texture(a);
};
