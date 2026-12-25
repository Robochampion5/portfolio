// Natural water: small waves that travel at their true speed, and the light they focus on whatever lies below.
// Both live in textures that can be laid side by side without a seam.
import * as THREE from 'three';
import { touch } from '../device.js';
import { uniforms } from './shared.js';

const SIZE = touch ? 128 : 256; // pixels of the wave texture
const LIGHT = touch ? 192 : 448; // and of the light
const GRID = touch ? 90 : 190; // the sheet of light rays
const COUNT = 30; // waves
export const TILE = 4.6; // metres

/* waves fit the tile a whole number of times. Long ones are high, short ones are quick and flat */
function spectrum() {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const waves = [];
  while (waves.length < COUNT) {
    const size = 1.6 + 21 * (waves.length / COUNT) ** 1.7 + random();
    const turn = random() * Math.PI * 2;
    const [kx, kz] = [Math.round(Math.cos(turn) * size), Math.round(Math.sin(turn) * size)];
    if (!kx && !kz) continue;
    const k = (2 * Math.PI * Math.hypot(kx, kz)) / TILE; // radians per metre
    const pace = Math.sqrt(9.81 * k + 7.4e-5 * k ** 3); // gravity, and surface tension for the smallest
    waves.push({ k: new THREE.Vector4(kx, kz, 0.056 / k ** 1.12, random() * 6.28), pace });
  }
  return waves;
}

export function buildWaves(renderer) {
  const target = (size) => {
    const t = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
    });
    t.texture.anisotropy = 4;
    return t;
  };
  const waves = target(SIZE);
  const light = target(LIGHT);
  uniforms.tWaves.value = waves.texture;
  uniforms.tCaustic.value = light.texture;

  const all = spectrum();
  const own = {
    uWaves: { value: all.map(({ k }) => k) },
    uPhase: { value: all.map(() => 0) },
    uChop: { value: 1 },
    tWaves: { value: waves.texture },
  };
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const flat = { depthTest: false, depthWrite: false, uniforms: own };

  /* slope in x and z, height */
  const field = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      ...flat,
      blending: THREE.NoBlending,
      vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform vec4 uWaves[${COUNT}];
        uniform float uPhase[${COUNT}], uChop;
        varying vec2 u;
        void main() {
          vec3 s = vec3(0.);
          for (int i = 0; i < ${COUNT}; i++) {
            vec4 w = uWaves[i];
            float a = 6.2831853 * dot(w.xy, u) + w.w - uPhase[i], c = cos(a);
            // crests are sharper than troughs
            s += vec3(w.xy * (6.2831853 / ${TILE.toFixed(2)}) * c * (1. + .45 * sin(a)), sin(a)) * w.z;
          }
          gl_FragColor = vec4(s * uChop, 1.);
        }
      `,
    }),
  );
  field.frustumCulled = false;

  /* a sheet of light that the waves bend: where it is squeezed together it is bright */
  const g = new THREE.PlaneGeometry(1.4, 1.4, GRID, GRID);
  const rays = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      ...flat,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform sampler2D tWaves;
        varying float k;
        const float e = ${(1.5 / SIZE).toFixed(6)}, D = .25 * 1.75; // bend per slope, times the depth it is sharpest at
        vec2 slope(vec2 p) {
          return textureLod(tWaves, p, 0.).xy;
        }
        void main() {
          vec2 p = position.xy + .5, a = slope(p + vec2(e, 0.)), b = slope(p - vec2(e, 0.)), c = slope(p + vec2(0., e)), d = slope(p - vec2(0., e));
          vec2 x = (a - b) / (2. * e * ${TILE.toFixed(2)}), z = (c - d) / (2. * e * ${TILE.toFixed(2)});
          float area = (1. - D * x.x) * (1. - D * z.y) - D * D * x.y * z.x;
          k = min(1. / max(abs(area), .055), 14.);
          vec2 q = p - (a + b + c + d) * .25 * D / ${TILE.toFixed(2)};
          gl_Position = vec4(q * 2. - 1., 0., 1.);
        }
      `,
      fragmentShader: 'varying float k; void main() { gl_FragColor = vec4(vec3(k), 1.); }',
    }),
  );
  rays.frustumCulled = false;
  const [first, second] = [new THREE.Scene(), new THREE.Scene()];
  first.add(field);
  second.add(rays);

  let time = 0;
  return {
    /* chop: how rough the water is. 1 is a calm pool */
    step(dt, chop) {
      time += dt;
      all.forEach(({ pace }, i) => {
        own.uPhase.value[i] = (pace * time) % 6.2831853;
      });
      own.uChop.value = chop;
      const clear = renderer.getClearAlpha();
      renderer.setRenderTarget(waves);
      renderer.render(first, camera);
      renderer.setClearAlpha(0);
      renderer.setRenderTarget(light);
      renderer.clear();
      renderer.render(second, camera);
      renderer.setRenderTarget(null);
      renderer.setClearAlpha(clear);
    },
  };
}
