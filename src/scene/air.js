// What hangs in the air: mist, light falling in through the windows, dust, and the invisible box the beads are kept in.
import * as THREE from 'three';
import { touch } from '../device.js';
import { rooms } from '../rooms.js';
import { GLSL, uniforms, vec3, worldVertex } from './shared.js';

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const attr = (g, name, a, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));

/* soft clouds that always face you: low ones around each stage, and a lit one under every print head */
function buildMist(scene, concrete) {
  const cards = [];
  for (const { id, stage } of rooms) {
    const [x, y, z] = stage;
    if (id === 'will-it-sink') {
      cards.push([x, 5.4, z, 9, 0.5, 0.6]);
      continue;
    }
    cards.push([x - 2.6, y + 0.9, z - 2.2, 9, 0.75, 0.15], [x + 2.9, y + 0.7, z + 1.4, 8, 0.65, 0.15]);
    if (id !== 'line') cards.push([x, 5.2, z, 7.5, 0.6, 0.9]);
  }
  const g = new THREE.InstancedBufferGeometry();
  attr(g, 'position', [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3);
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute(
    'spot',
    new THREE.InstancedBufferAttribute(new Float32Array(cards.flatMap((c) => c.slice(0, 4))), 4),
  );
  g.setAttribute(
    'tint',
    new THREE.InstancedBufferAttribute(new Float32Array(cards.flatMap((c) => c.slice(4))), 2),
  );
  const mist = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, tC: { value: concrete } },
      ...additive,
      vertexShader:
        GLSL +
        /* glsl */ `
        attribute vec4 spot;
        attribute vec2 tint;
        varying vec2 q, o;
        varying vec3 c;
        void main() {
          q = position.xy;
          o = spot.xz;
          vec4 v = viewMatrix * vec4(spot.xyz, 1.);
          float far = -v.z;
          v.xy += position.xy * spot.w * vec2(1., .55) * .5;
          vec3 ink = inkAt(spot.xz);
          float seen = smoothstep(2.5, 6., far) * smoothstep(26., 16., far) * lit(spot.xyz);
          c = (mix(uSky * .006, ink * .075, .75) + uLamp * .0022 * (1. - tint.y)) * tint.x * seen * blackout(spot.xyz);
          gl_Position = seen < .001 ? vec4(0., 0., 9., 1.) : projectionMatrix * v;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tC;
        uniform float uT;
        varying vec2 q, o;
        varying vec3 c;
        void main() {
          float a = max(1. - dot(q, q), 0.), n = texture2D(tC, q * .16 + o * .13 + vec2(uT * .006, -uT * .004)).r
            * texture2D(tC, q * .31 + o * .07 - vec2(uT * .009, uT * .003)).r;
          gl_FragColor = vec4(c * a * a * smoothstep(.12, .62, n) * 1.6, 1.);
        }
      `,
    }),
  );
  mist.frustumCulled = false;
  scene.add(mist);
  return mist;
}

/* two crossed sheets of light behind every window, and under every skylight */
function buildBeams(scene, floor, concrete) {
  const P = [];
  const Q = [];
  const N = [];
  const I = [];
  const sheet = (a, b, d, strength) => {
    const n = b.clone().sub(a).cross(d).normalize();
    const first = P.length / 3;
    for (const [base, along] of [
      [a, 0],
      [b, 0],
      [b, 1],
      [a, 1],
    ]) {
      const p = base.clone().addScaledVector(d, along);
      P.push(p.x, p.y, p.z);
      Q.push(base === a ? 0 : 1, along, strength);
      N.push(n.x, n.y, n.z);
    }
    I.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  for (const [ox, oy, oz, ux, uy, uz, vx, vy, vz, , group] of floor.lamps) {
    if (group !== 0) continue;
    const [o, u, v] = [vec3(ox, oy, oz), vec3(ux, uy, uz), vec3(vx, vy, vz)];
    const middle = (e) => o.clone().addScaledVector(e, 0.5);
    if (Math.abs(uy) + Math.abs(vy) < 1e-6) {
      const down = vec3(0.6, -Math.max(oy - 0.2, 1), 0.4);
      sheet(middle(v), middle(v).add(u), down, 0.5);
      sheet(middle(u), middle(u).add(v), down, 0.5);
      continue;
    }
    /* light from a window falls into the building */
    const inwards = u.clone().cross(v).setY(0).normalize();
    if (inwards.dot(middle(u).add(v).negate().setY(0)) < 0) inwards.negate();
    const fall = inwards.multiplyScalar(4.2).setY(-2.4);
    const [up, across] = Math.abs(vy) > Math.abs(uy) ? [v, u] : [u, v];
    for (const k of [0.25, 0.75]) {
      const at = o.clone().addScaledVector(across, k);
      sheet(at, at.clone().add(up), fall, 0.55);
    }
  }
  const g = new THREE.BufferGeometry();
  attr(g, 'position', P, 3);
  attr(g, 'normal', N, 3);
  attr(g, 'q', Q, 3);
  g.setIndex(I);
  const beams = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, tC: { value: concrete } },
      side: THREE.DoubleSide,
      ...additive,
      vertexShader: /* glsl */ `
        attribute vec3 q;
        varying vec3 s, w, n;
        void main() {
          s = q;
          w = position;
          n = normal;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform sampler2D tC;
        varying vec3 s, w, n;
        void main() {
          vec3 eye = cameraPosition - w;
          float far = length(eye), side = smoothstep(.03, .5, abs(dot(n, eye / far))), edge = smoothstep(0., .22, s.x) * smoothstep(1., .78, s.x);
          float smoke = texture2D(tC, vec2(w.x + w.z, w.y) * .10 + vec2(uT * .006, uT * .004)).r;
          float k = side * edge * sq(1. - s.y) * smoothstep(0., .05, s.y) * s.z * smoothstep(1.2, 4., far) * (.35 + 1.3 * smoke) * lit(w) * blackout(w);
          gl_FragColor = vec4(uSky * .0125 * k * uLight * (1. - fogAmt(w)) * veil(w), 1.);
        }
      `,
    }),
  );
  beams.frustumCulled = false;
  scene.add(beams);
  return beams;
}

/* dust: one small cloud that you never leave, because it wraps around you */
function buildDust(scene, size) {
  const n = touch ? 260 : 620;
  const g = new THREE.BufferGeometry();
  attr(
    g,
    'position',
    Array.from({ length: n * 3 }, () => Math.random()),
    3,
  );
  const dust = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSz: size },
      ...additive,
      vertexShader:
        GLSL +
        /* glsl */ `
        uniform float uSz;
        varying vec3 c;
        void main() {
          vec3 size = vec3(20., 7., 20.), f = position * 57.3;
          vec3 p = position * size + vec3(sin(uT * .11 + f.x), sin(uT * .07 + f.y) * .5 - uT * .02, cos(uT * .09 + f.z)) * .8;
          p.xz = cameraPosition.xz + mod(p.xz - cameraPosition.xz, size.xz) - size.xz * .5;
          p.y = mod(p.y, size.y);
          vec4 v = viewMatrix * vec4(p, 1.);
          float far = -v.z, edge = smoothstep(10., 6., length(p.xz - cameraPosition.xz)) * smoothstep(.6, 1.6, far);
          vec3 light = uSky * .10 * blackout(p) + inkAt(p.xz) * 1.1 + uLamp * .03 * blackout(p) + torchOn(p, vec3(0.)) * .55 + swarmOn(p, vec3(0.));
          // under water it is whatever floats there
          float wet = inTank(p) * step(p.y, uWater);
          light += wet * (fromAbove(uWater - p.y) * (.4 + caustic(p, 1.6)) * 1.5 + poolLight(p, vec3(0.)) * .7);
          c = light * edge * lit(p) * (.4 + .6 * sin(uT * .7 + f.x * 3.)) * veil(p);
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(uSz * (.006 + .005 * wet) * (.6 + position.x) / far, 1., 5.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 c;
        void main() {
          gl_FragColor = vec4(c * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.);
        }
      `,
    }),
  );
  dust.frustumCulled = false;
  scene.add(dust);
  return dust;
}

/* the invisible box lights up where beads are pressed against it */
function buildGlass(scene) {
  const own = { uPress: { value: 0 }, uTouch: { value: vec3() } };
  const g = new THREE.BoxGeometry(6, 6.2, 6);
  g.translate(0, 3.15, 0);
  const glass = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      side: THREE.DoubleSide,
      ...additive,
      vertexShader: worldVertex
        .replace('varying vec3 w;', 'varying vec3 w, l, n;')
        .replace('void main() {', 'void main() { l = position; n = normal;'),
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform float uPress;
        uniform vec3 uTouch;
        varying vec3 w, l, n;
        void main() {
          vec2 p = abs(n.x) > .5 ? l.zy : abs(n.y) > .5 ? l.xz : l.xy;
          // close up the dots are smaller, and fewer of them light up
          float close = smoothstep(2.6, 1.3, distance(w, cameraPosition)), near = exp(-sq(distance(l, uTouch) / mix(1.15, .19, close))),
            dots = mix(smoothstep(.20, .13, length(fract(p / .125) - .5)), smoothstep(.20, .13, length(fract(p / .0083) - .5)) * .7, close);
          vec3 e = vec3(3., 3.1, 3.) - abs(l - vec3(0., 3.15, 0.));
          float edge = 1. - smoothstep(.0, .03, min(max(e.x, e.y), min(max(e.y, e.z), max(e.x, e.z))));
          gl_FragColor = vec4(mix(vec3(.45, .62, 1.), inkAt(w.xz) * 5., .4) * uPress * near * (dots * .34 + edge * .5 + .02), 1.);
        }
      `,
    }),
  );
  glass.visible = false;
  scene.add(glass);
  return { glass, press: own.uPress, touchAt: own.uTouch };
}

export function buildAir(scene, floor, concrete, size) {
  const air = [buildMist(scene, concrete), buildBeams(scene, floor, concrete), buildDust(scene, size)];
  return { air, ...buildGlass(scene) };
}
