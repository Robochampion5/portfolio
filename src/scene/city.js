// A year on GitHub as a city around the round pool: one tower per day, and roughly one lit window per contribution.
import * as THREE from 'three';
import year from '../assets/github-year.json';
import { GLSL, ROUND, ease, uniforms } from './shared.js';

const DAY = 7;
const WEEKS = Math.ceil(year.counts.length / DAY);
const [GATE_FROM, GATE_TO] = [345, 15]; // degrees: the way in from the hall stays open
const TODAY = 239; // where the newest week stands, beside the way out. Older weeks follow round the pool
const WIDTH = 0.235;

/* a week further back is a step further round, with a jump over the gate */
const STEP = (360 - (GATE_TO + 360 - GATE_FROM)) / WEEKS;
export function angleOf(week) {
  const back = (WEEKS - 1 - week + 0.5) * STEP;
  const angle = TODAY + back;
  return angle < GATE_FROM ? angle : angle + (GATE_TO + 360 - GATE_FROM);
}
export const radiusOf = (day) => 4.08 + day * 0.375;
export const total = year.counts.reduce((a, b) => a + b, 0);
export const start = new Date(`${year.start}T00:00:00Z`);

const BODY = /* glsl */ `
  attribute vec4 spot; // x, z, angle, height
  attribute vec3 who; // contributions, place in the year from 0 to 1, a random number
  uniform float uGrow;
  // the year builds up day by day
  vec3 stand(vec3 p, out vec3 n) {
    float up = smoothstep(0., 1., clamp((uGrow * 1.55 - who.y) / .55, 0., 1.));
    // it overshoots a little, like something with weight
    up *= 1. + .16 * sin(up * 3.1416);
    float slim = 1. - .20 * step(.62, p.y) * step(.9, spot.w), c = cos(spot.z), s = sin(spot.z);
    vec3 q = vec3(p.x * ${WIDTH.toFixed(3)} * slim, p.y * max(spot.w * up, .012), p.z * ${WIDTH.toFixed(3)} * slim);
    n = vec3(normal.x * c + normal.z * s, normal.y, -normal.x * s + normal.z * c);
    return vec3(spot.x + q.x * c + q.z * s, q.y, spot.y - q.x * s + q.z * c);
  }
`;

/* a tower with a step in it: the upper part of the tall ones is a little slimmer */
function tower() {
  const P = [];
  const N = [];
  const I = [];
  const face = (corners, normal) => {
    const first = P.length / 3;
    corners.forEach((c) => {
      P.push(...c);
      N.push(...normal);
    });
    I.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  for (const [low, high] of [
    [0, 0.619],
    [0.621, 1],
  ]) {
    face(
      [
        [-0.5, low, 0.5],
        [0.5, low, 0.5],
        [0.5, high, 0.5],
        [-0.5, high, 0.5],
      ],
      [0, 0, 1],
    );
    face(
      [
        [0.5, low, -0.5],
        [-0.5, low, -0.5],
        [-0.5, high, -0.5],
        [0.5, high, -0.5],
      ],
      [0, 0, -1],
    );
    face(
      [
        [0.5, low, 0.5],
        [0.5, low, -0.5],
        [0.5, high, -0.5],
        [0.5, high, 0.5],
      ],
      [1, 0, 0],
    );
    face(
      [
        [-0.5, low, -0.5],
        [-0.5, low, 0.5],
        [-0.5, high, 0.5],
        [-0.5, high, -0.5],
      ],
      [-1, 0, 0],
    );
    face(
      [
        [-0.5, high, 0.5],
        [0.5, high, 0.5],
        [0.5, high, -0.5],
        [-0.5, high, -0.5],
      ],
      [0, 1, 0],
    );
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}

export function buildCity(scene, torch) {
  const spots = [];
  const who = [];
  year.counts.forEach((count, i) => {
    const angle = (angleOf(Math.floor(i / DAY)) * Math.PI) / 180;
    const r = radiusOf(i % DAY);
    spots.push(
      ROUND.x + r * Math.cos(angle),
      ROUND.z + r * Math.sin(angle),
      -angle,
      count ? 0.16 + 0.178 * Math.sqrt(count) : 0.035,
    );
    who.push(count, i / year.counts.length, Math.random());
  });
  const g = tower();
  g.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
  g.setAttribute('who', new THREE.InstancedBufferAttribute(new Float32Array(who), 3));

  const own = { uGrow: { value: 0 } };
  const city = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      vertexShader: /* glsl */ `
        ${BODY}
        varying vec3 w, n, l;
        flat varying vec3 a;
        varying float h;
        void main() {
          w = stand(position, n);
          l = vec3(abs(normal.x) > .5 ? position.z : position.x, w.y, position.y);
          a = who;
          h = spot.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform float uGrow;
        varying vec3 w, n, l;
        flat varying vec3 a;
        varying float h;
        void main() {
          vec3 m = normalize(n), ink = inkAt(w.xz);
          float out_ = blackout(w), up = .5 + .5 * m.y, deep = smoothstep(0., .5, w.y);
          vec3 base = mix(vec3(.17, .175, .19), vec3(.30, .34, .40), step(.5, a.x)) * (.85 + .3 * a.z);
          vec3 E = (uSky * .055 * up + uLamp * .030 * (1. - deep) + ink * .55 * (.4 + .6 * up)) * out_ + ink * .10 * up;
          E *= .35 + .65 * deep + step(.9, m.y) * .4;
          vec3 c = base * (E + torchOn(w, m) + swarmOn(w, m));
          // windows: four across, one row every seven centimetres
          if (a.x > .5 && abs(m.y) < .5) {
            vec2 q = vec2((l.x + .5) * 4., l.y / .072), id = floor(q), f = fract(q) - .5;
            float rows = floor(h / .072), chance = clamp(a.x / (rows * 16.) * 1.1, .10, .85);
            float side = floor(dot(m.xz, vec2(3., 7.)) + 20.), pick = hash(id + a.z * 91. + side * 3.3);
            float open = step(pick, chance), pane = smoothstep(.36, .22, abs(f.x)) * smoothstep(.38, .24, abs(f.y));
            float blink = .75 + .25 * sin(uT * (.4 + pick * 9.) + pick * 60.);
            vec3 glow = mix(vec3(1., .62, .24), ink * 6. + vec3(.05, .18, .24), step(.42, fract(pick * 17.)));
            float far = distance(w, cameraPosition);
            c += glow * open * mix(pane, .34, smoothstep(6., 15., far)) * blink * (.05 + .20 * uDark) * smoothstep(.75, 1., uGrow);
          }
          // the tops catch a line of light
          c += (ink * .9 + uSky * .02) * smoothstep(.02, .0, h * uGrow - l.y) * .10 * step(.5, a.x);
          gl_FragColor = vec4(mix(c * lit(w), fogCol(w), fogAmt(w)), 1.);
        }
      `,
    }),
  );
  city.frustumCulled = false;
  scene.add(city);

  /* the same towers for the torch, so that they throw shadows on the wall */
  const shade = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: own,
      vertexShader: `${BODY} void main() { vec3 n; gl_Position = projectionMatrix * viewMatrix * vec4(stand(position, n), 1.); }`,
      fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
      side: THREE.DoubleSide,
    }),
  );
  shade.frustumCulled = false;
  torch.casters.add(shade);

  return {
    mesh: city,
    grown: own.uGrow,
    /* it rises as the lights go out, and lies low while they are on */
    step(dt, { dark, near }) {
      own.uGrow.value = ease(own.uGrow.value, 0.12 + 0.88 * dark, dark > own.uGrow.value ? 1.5 : 2.2, dt);
      city.visible = near;
    },
  };
}
