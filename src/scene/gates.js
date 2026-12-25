// The two doors of the stepwell: thick panes of glass that slide out of the walls before the water gets there.
import * as THREE from 'three';
import { GATES } from '../flood.js';
import { GLSL, uniforms } from './shared.js';

const THICK = 0.09;

export function buildGates(scene) {
  const P = [];
  const N = [];
  const Q = [];
  const K = [];
  const I = [];
  /* a block between two corners, in metres from the middle of the door: along it, up, and through it */
  const block = (gate, leaf, [a0, y0, t0], [a1, y1, t1], kind) => {
    const [ox, oz] = GATES[gate].out;
    const put = (a, y, t) => [
      GATES[gate].x + a * Math.abs(oz) + t * ox,
      y,
      GATES[gate].z + a * Math.abs(ox) + t * oz,
    ];
    const corner = (i, j, k) => [i ? a1 : a0, j ? y1 : y0, k ? t1 : t0];
    for (const [axis, side] of [
      [0, 0],
      [0, 1],
      [1, 1],
      [2, 0],
      [2, 1],
    ]) {
      const first = P.length / 3;
      const n = [0, 0, 0];
      n[axis] = side ? 1 : -1;
      for (const [u, v] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const c = axis === 0 ? corner(side, u, v) : axis === 1 ? corner(u, side, v) : corner(u, v, side);
        P.push(...put(...c));
        const m = put(...n).map((q, i) => q - put(0, 0, 0)[i]);
        N.push(...m);
        Q.push(c[0], c[1], gate, leaf);
        K.push(kind);
      }
      I.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  };
  GATES.forEach(({ half, high }, gate) => {
    for (const leaf of [-1, 1]) {
      const [near, far] = [0.004 * leaf, (half + 0.12) * leaf];
      const t = THICK / 2;
      block(gate, leaf, [near, 0, -t], [far, high + 0.02, t], 0); // the pane
      block(gate, leaf, [near, 0, -t - 0.03], [near + 0.07 * leaf, high + 0.02, t + 0.03], 1); // steel where the two meet
      block(gate, leaf, [near, 0, -t - 0.03], [far, 0.1, t + 0.03], 1); // and along the floor
    }
  });
  const g = new THREE.BufferGeometry();
  for (const [name, list, size] of [
    ['position', P, 3],
    ['normal', N, 3],
    ['q', Q, 4],
    ['kind', K, 1],
  ])
    g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  g.setIndex(I);
  const own = { uOpen: { value: 1 } };
  const vertexShader = /* glsl */ `
    attribute vec4 q;
    attribute float kind;
    uniform float uOpen;
    varying vec3 w, n;
    varying vec2 s;
    flat varying float k;
    void main() {
      w = position;
      // each half slides into the wall on its side
      float wide = q.z < .5 ? ${GATES[0].half.toFixed(2)} : ${GATES[1].half.toFixed(2)};
      vec3 along = q.z < .5 ? vec3(0., 0., 1.) : vec3(1., 0., 0.);
      w += along * q.w * uOpen * (wide + .02);
      n = normal;
      s = q.xy;
      k = kind;
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
    }
  `;
  const make = (steel) =>
    new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, ...own },
        side: THREE.DoubleSide,
        ...(steel
          ? {}
          : {
              transparent: true,
              depthWrite: false,
              premultipliedAlpha: true,
              blending: THREE.CustomBlending,
              blendSrc: THREE.OneFactor,
              blendDst: THREE.OneMinusSrcAlphaFactor,
            }),
        vertexShader,
        fragmentShader:
          GLSL +
          (steel
            ? /* glsl */ `
          varying vec3 w, n;
          varying vec2 s;
          flat varying float k;
          void main() {
            if (k < .5) discard;
            vec3 eye = normalize(cameraPosition - w), m = normalize(n);
            m *= sign(dot(m, eye) + 1e-4);
            float rim = pow(1. - max(dot(m, eye), 0.), 3.);
            float deep = uWater - w.y, wet = inTank(w) * step(0., deep);
            vec3 E = uSky * .05 * (.5 + .5 * m.y) + inkAt(w.xz) * .5 + uLamp * .05 * exp(-max(${GATES[0].high.toFixed(1)} - w.y, 0.) * .5);
            E += wet * (fromAbove(deep) * 1.2 + poolLight(w, m));
            vec3 c = vec3(.16, .17, .19) * E * (1. + 2.5 * rim);
            gl_FragColor = vec4(mix(throughWater(c, w), fogCol(w), fogAmt(w) * .7), 1.);
          }
        `
            : /* glsl */ `
          varying vec3 w, n;
          varying vec2 s;
          flat varying float k;
          void main() {
            if (k > .5) discard;
            vec3 eye = normalize(cameraPosition - w), m = normalize(n);
            m *= sign(dot(m, eye) + 1e-4);
            float facing = max(dot(m, eye), 0.), fres = .04 + .96 * pow(1. - facing, 5.);
            // what a pane reflects: the lamp above the door, and a soft streak of the windows
            float lamp = exp(-sq((w.y - ${(GATES[0].high - 0.5).toFixed(2)}) / .5)) * .5 + .04;
            vec3 c = (uLamp * .10 * lamp + uSky * .035 + inkAt(w.xz) * .25) * fres * 2.2;
            // drops that run down on the wet side, and the edge of the pane is green
            float edge = smoothstep(.985, 1., abs(m.x * m.z) + (1. - facing) * .0);
            c += vec3(.010, .030, .026) * edge;
            float sine = 1.77 * (1. - facing * facing), seal = 0.;
            if (uDive > .5) {
              // under water a pane is a mirror as soon as you look at it from the side
              seal = smoothstep(.62, 1.08, sine);
              vec3 back = reflect(-eye, m);
              c = mix(c * veil(w), throughWater(waterGlow(back, vec2(0., 11.)) * 1.3 + fromAbove(uWater - w.y) * vec3(.16, .24, .26) * (.5 + caustic(w + back * 3., 2.4)), w), seal);
              fres = max(fres, seal * 1.8);
            }
            float line = exp(-sq((w.y - uWater) / .018)) * step(0., uWater);
            c += (uSky * .08 + uInks[4] * 1.4) * line * .7;
            gl_FragColor = vec4(c, clamp(fres * .5 + .03 + line * .3, 0., .92));
          }
        `),
      }),
    );
  const [pane, steel] = [make(false), make(true)];
  pane.renderOrder = 1;
  const parts = [steel, pane];
  parts.forEach((part) => {
    part.frustumCulled = false;
    scene.add(part);
  });
  return {
    parts,
    step(open, visible) {
      own.uOpen.value = open;
      parts.forEach((part) => (part.visible = visible && open < 0.999));
    },
  };
}
