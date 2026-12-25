// What fills the stepwell: three spouts of water in an arc, the spray where they hit, and the air they drag down with them.
import * as THREE from 'three';
import { touch } from '../device.js';
import { GLSL, TANK, WELL, WET, clamp, ease, uniforms } from './shared.js';

export const SPOUTS = [18.6, 24.4, 28.6];
export const LIP = { y: 2.78, z: -22.52, push: 2.1 }; // where the water leaves the spouts, and how fast
const f = (n) => n.toFixed(3);
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const attr = (g, name, a, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));

const FALL = /* glsl */ `
  float surfaceY() {
    return max(uWater, ${f(WELL.floor)});
  }
  // seconds of falling down to the water
  float fallTime() {
    return sqrt(max(${f(LIP.y)} - surfaceY(), .02) / 4.9);
  }
`;

export function buildSpouts(scene, building) {
  const flow = { value: 0 }; // 0 closed, 1 open
  const front = { value: 0 }; // seconds since they opened, so the first water falls down

  /* ---------- the jets: a sheet of water in an arc ---------- */
  const [LONG, ROUND] = [30, 14];
  const S = [];
  const A = [];
  const I = [];
  SPOUTS.forEach((x, k) => {
    const first = S.length / 4;
    for (let i = 0; i <= LONG; i++) {
      for (let j = 0; j <= ROUND; j++) {
        S.push(i / LONG, j / ROUND, x, k);
        A.push(0, 0, 0);
      }
    }
    for (let i = 0; i < LONG; i++) {
      for (let j = 0; j < ROUND; j++) {
        const a = first + i * (ROUND + 1) + j;
        I.push(a, a + 1, a + ROUND + 2, a, a + ROUND + 2, a + ROUND + 1);
      }
    }
  });
  const jets = new THREE.BufferGeometry();
  attr(jets, 'position', A, 3);
  attr(jets, 'q', S, 4);
  jets.setIndex(I);
  const jet = new THREE.Mesh(
    jets,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, tC: building.own.tC, uFlow: flow, uFront: front },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader:
        GLSL +
        FALL +
        /* glsl */ `
        attribute vec4 q;
        uniform float uFlow;
        varying vec3 w, n;
        varying vec3 s;
        void main() {
          float t = q.x * fallTime(), a = q.y * 6.2832, thin = 1. / (1. + t * 2.2);
          vec3 c = vec3(q.z, ${f(LIP.y)} - 4.9 * t * t, ${f(LIP.z)} + ${f(LIP.push)} * t);
          float wob = sin(t * 13. - uT * 17. + q.w * 2.) * .022 * t + sin(a * 3. + t * 21. - uT * 23.) * .026 * t + sin(a * 7. - t * 31. + uT * 29.) * .012 * t;
          vec2 r = vec2(.40 * mix(1., .72, smoothstep(0., .9, t)) + .07 * t, .085 * (.6 + .4 * thin) + .08 * t) * (.30 + .70 * uFlow) + wob;
          vec3 along = normalize(vec3(0., -9.8 * t, ${f(LIP.push)})), back = normalize(cross(along, vec3(1., 0., 0.)));
          n = normalize(vec3(cos(a) / r.x, 0., 0.) + back * sin(a) / r.y);
          w = c + vec3(cos(a) * r.x, 0., 0.) + back * sin(a) * r.y;
          s = vec3(q.y, t, q.w);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform sampler2D tC;
        uniform float uFlow, uFront;
        varying vec3 w, n, s;
        void main() {
          if (uFlow < .01 || s.y > uFront || w.y < uWater - .04) discard;
          vec3 eye = normalize(cameraPosition - w), m = normalize(n);
          float side = abs(dot(m, eye)), y = s.y * 1.1 - uT * 1.75;
          // water that tears into strands as it falls, with air in it
          float streak = texture2D(tC, vec2(s.x * 1.4 + s.z * .3, y * .16)).r * .5 + texture2D(tC, vec2(s.x * 3.7, y * .33 + .2)).r * .3 + texture2D(tC, vec2(s.x * 9., y * .9 + .6)).r * .2;
          float torn = smoothstep(.54 - .16 * s.y, .78 - .08 * s.y, streak), rim = pow(1. - side, 3.);
          vec3 A = uSky * .15 + uInks[4] * 1.5 + uLamp * .03 + vec3(.02, .025, .03);
          vec3 col = A * (rim * .70 + torn * torn * (.45 + .75 * s.y) + .04);
          float alpha = clamp(torn * .46 + rim * .30 + .06, 0., .88) * mix(.6, 1., uFlow);
          float edge = smoothstep(uFront, uFront - .08, s.y) * smoothstep(uWater - .04, uWater + .05, w.y);
          gl_FragColor = vec4(col * veil(w) * edge * uFlow, alpha * edge * uFlow) * lit(w);
        }
      `,
    }),
  );

  /* ---------- the spray where they hit ---------- */
  const n = touch ? 110 : 320;
  const D = [];
  for (let k = 0; k < SPOUTS.length; k++)
    for (let i = 0; i < n; i++) D.push(Math.random(), Math.random(), Math.random(), SPOUTS[k]);
  const sg = new THREE.BufferGeometry();
  attr(sg, 'position', new Array((D.length / 4) * 3).fill(0), 3);
  attr(sg, 'q', D, 4);
  const spray = new THREE.Points(
    sg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uFlow: flow, uFront: front, uSz: building.dust },
      ...additive,
      vertexShader:
        GLSL +
        FALL +
        /* glsl */ `
        attribute vec4 q;
        uniform float uFlow, uFront, uSz;
        varying vec3 c;
        void main() {
          float T = .70, x = fract(uT / T + q.x), t = x * T, a = fract(q.y * 7.7 + floor(uT / T + q.x) * .618) * 6.2832, v = .4 + 1.6 * q.z, land = fallTime();
          vec3 p = vec3(q.w, surfaceY() + (1.2 + 2.4 * q.y) * t - 4.9 * t * t, ${f(LIP.z)} + ${f(LIP.push)} * land);
          p.xz += vec2(cos(a), sin(a)) * v * t + vec2(q.z - .5, q.x - .5) * vec2(.7, .24);
          float on = step(land, uFront) * uFlow * step(surfaceY(), p.y + .01) * smoothstep(.02, .3, land);
          c = (uSky * .16 + uInks[4] * 2.2 + vec3(.02)) * (1. - x) * on * (.3 + .7 * q.y) * lit(p) * veil(p);
          vec4 m = viewMatrix * vec4(p, 1.);
          gl_Position = on < .01 ? vec4(0., 0., 9., 1.) : projectionMatrix * m;
          gl_PointSize = clamp(uSz * (.010 + .020 * q.z * q.z) / -m.z, 1., 10.);
        }
      `,
      fragmentShader:
        'varying vec3 c; void main() { gl_FragColor = vec4(c * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.); }',
    }),
  );

  /* ---------- air under water: clouds of bubbles below the jets, and single ones that rise everywhere ---------- */
  const many = touch ? 500 : 1500;
  const B = [];
  for (let i = 0; i < many; i++) B.push(Math.random(), Math.random(), Math.random(), i % 5);
  const bg = new THREE.BufferGeometry();
  attr(bg, 'position', new Array(many * 3).fill(0), 3);
  attr(bg, 'q', B, 4);
  const bubbles = new THREE.Points(
    bg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uFlow: flow, uSz: building.dust },
      ...additive,
      vertexShader:
        GLSL +
        FALL +
        /* glsl */ `
        attribute vec4 q;
        uniform float uFlow, uSz;
        varying vec3 c;
        varying float big;
        void main() {
          bool plume = q.w < 2.5; // three of five belong to a jet
          float top = surfaceY(), size = q.z * q.z, speed = .28 + .62 * sqrt(size), depth = plume ? min(1.1 + 1.6 * q.y, top + 1.9) : top + 1.9,
            T = depth / speed, x = fract(uT / T + q.x), up = x * depth, k = floor(uT / T + q.x);
          vec2 seed = vec2(hash(vec2(q.x * 77., k)), hash(vec2(k, q.y * 91.)));
          vec3 p;
          if (plume) {
            // dragged down in a cone, then they rise and spread
            float a = seed.x * 6.2832, r = sqrt(seed.y) * (.22 + .85 * (1. - x));
            p = vec3(q.w < .5 ? ${f(SPOUTS[0])} : q.w < 1.5 ? ${f(SPOUTS[1])} : ${f(SPOUTS[2])}, top - depth * (1. - x) , ${f(LIP.z)} + ${f(LIP.push)} * max(fallTime(), .45));
            p.xz += vec2(cos(a), sin(a) * .8) * r;
          } else p = vec3(mix(${f(TANK.x0 + 0.4)}, ${f(TANK.x1 - 0.4)}, seed.x), top - depth + up, mix(${f(TANK.z0 + 0.4)}, ${f(TANK.z1 - 0.4)}, seed.y));
          p.xz += vec2(sin(up * 7. + q.x * 40.), cos(up * 6. + q.y * 40.)) * .035;
          float on = (plume ? uFlow : .25 + .75 * uStirred) * smoothstep(0., .06, x) * step(p.y, top - .02);
          c = (fromAbove(top - p.y) * 2.2 + poolLight(p, vec3(0.)) * 1.1) * veil(p) * on * (.5 + .7 * q.y);
          vec4 m = viewMatrix * vec4(p, 1.);
          gl_Position = on < .01 || p.y < ${f(WELL.floor)} ? vec4(0., 0., 9., 1.) : projectionMatrix * m;
          gl_PointSize = clamp(uSz * (.007 + .030 * size) / -m.z, 1., 26.);
          big = smoothstep(3., 8., gl_PointSize);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 c;
        varying float big;
        void main() {
          vec2 q = gl_PointCoord * 2. - 1.;
          float r = length(q);
          if (r > 1.) discard;
          // a bright rim, and a glint on the side the light comes from
          float ring = smoothstep(.55, .92, r) * smoothstep(1., .92, r), glint = smoothstep(.34, .0, distance(q, vec2(-.32, -.42)));
          gl_FragColor = vec4(c * mix(1. - r * r, ring * .8 + glint * 1.5 + .10, big), 1.);
        }
      `,
    }),
  );

  const parts = [jet, spray, bubbles];
  parts.forEach((part, i) => {
    part.frustumCulled = false;
    part.renderOrder = 3 + i;
    scene.add(part);
  });

  return {
    parts,
    get flow() {
      return flow.value;
    },
    get since() {
      return front.value;
    },
    /* what is above the water is drawn before it when you are below, and after it when you are not */
    step(dt, { flood, open, visible, under }) {
      flow.value = ease(
        flow.value,
        open ? 1 - 0.4 * clamp((flood.full - 0.96) * 25) : 0,
        open ? 2.2 : 1.6,
        dt,
      );
      front.value = flow.value > 0.01 ? front.value + dt : 0;
      const wet = uniforms.uWater.value > WELL.floor;
      jet.visible = visible && flow.value > 0.01 && uniforms.uWater.value < LIP.y + 0.02;
      spray.visible = jet.visible && wet;
      bubbles.visible = visible && wet && under;
      jet.layers.set(under ? 0 : WET);
      spray.layers.set(under ? 0 : WET);
      bubbles.layers.set(WET);
    },
  };
}
