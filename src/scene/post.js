// Post-processing: bloom, then a filmic colour grade with vignette, chromatic aberration and grain.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { touch } from '../device.js';
import { uniforms } from './shared.js';

export function buildPost(renderer, scene, cam, water, model) {
  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: touch ? 0 : 4 }),
  );
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.6, 0.62); // strength, radius, threshold
  const full = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => full(w / 2, h / 2); // glow is soft, so half size is enough
  const grade = new ShaderPass(
    new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uT: uniforms.uT,
        uDive: uniforms.uDive,
        uLens: { value: 0 },
        k: { value: 1 },
        uText: { value: new THREE.Vector2() },
      },
      vertexShader: /* glsl */ `
      varying vec2 u;
      void main() {
        u = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
      fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uT, uDive, uLens, k;
      uniform vec2 uText;
      varying vec2 u;
      vec3 aces(vec3 x) {
        return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
      }
      float grain(vec2 p) {
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
      }
      // drops that run down the lens after a dive
      vec2 drops(vec2 p) {
        vec2 off = vec2(0.);
        for (int i = 0; i < 2; i++) {
          vec2 q = p * vec2(16., 7.) * (1. + float(i) * .9), id = vec2(floor(q.x), 0.);
          q.y += uT * (.25 + .9 * grain(id + float(i))) + grain(id + 5.) * 7.;
          id = floor(q);
          vec2 f = fract(q) - .5 - (vec2(grain(id), grain(id + 3.)) - .5) * .5;
          float size = .10 + .22 * grain(id + 7.), near = length(f * vec2(1., .72 + .28 * step(f.y, 0.)));
          off += f * smoothstep(size, size * .3, near) * step(grain(id + 11.), .55 * uLens);
        }
        return off;
      }
      void main() {
        vec2 d = u - .5, at = u;
        float r = dot(d, d);
        if (uDive > .5) at += vec2(sin(u.y * 19. + uT * 1.7) + sin(u.y * 41. - uT * 2.3) * .4, cos(u.x * 23. + uT * 1.4)) * .0011;
        if (uLens > .01) at -= drops(u) * .09;
        float split = (.010 + .003 * uDive) * k;
        vec3 c = vec3(texture2D(tDiffuse, at - d * r * split).r, texture2D(tDiffuse, at).g,
          texture2D(tDiffuse, at + d * r * split).b);
        // keep lamps orange instead of clipping to yellow
        vec3 x = c * 1.5;
        float m = max(max(x.r, x.g), max(x.b, 1e-4));
        c = mix(c, mix(aces(x), x / m * aces(vec3(m)), .55), k);
        c *= 1. - k * smoothstep(.06, .58, r) * .86;
        // calm the picture behind the words
        c *= 1. - .62 * uText.x * smoothstep(.52, .05, u.x) * smoothstep(.72, .15, u.y);
        c *= 1. - .78 * uText.y * smoothstep(.50, .22, u.y);
        float l = dot(c, vec3(.3, .6, .1));
        c = mix(c, c * mix(vec3(.90, .98, 1.12), vec3(1.05, 1., .95), smoothstep(0., .45, l)), k);
        c = mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
        gl_FragColor = vec4(c + (grain(gl_FragCoord.xy + fract(uT) * 91.) - .5) * (.004 + .028 * k),
          1.);
      }
    `,
    }),
  );
  const world = new RenderPass(scene, cam);
  for (const pass of [world, water, model]) composer.addPass(pass);
  composer.addPass(bloom);
  composer.addPass(grade);
  return {
    composer,
    world,
    bloom,
    grade: grade.uniforms.k,
    text: grade.uniforms.uText.value,
    lens: grade.uniforms.uLens, // drops on it, from 1 to 0
  };
}
