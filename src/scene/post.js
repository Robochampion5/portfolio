// Post-processing: bloom, then a filmic colour grade with vignette, chromatic aberration and grain.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { touch } from '../device.js';
import { uniforms } from './shared.js';

export function buildPost(renderer, scene, cam) {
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
      uniform float uT, k;
      uniform vec2 uText;
      varying vec2 u;
      vec3 aces(vec3 x) {
        return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
      }
      float grain(vec2 p) {
        return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
      }
      void main() {
        vec2 d = u - .5;
        float r = dot(d, d);
        vec3 c = vec3(texture2D(tDiffuse, u - d * r * .010 * k).r, texture2D(tDiffuse, u).g,
          texture2D(tDiffuse, u + d * r * .010 * k).b);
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
  composer.addPass(new RenderPass(scene, cam));
  composer.addPass(bloom);
  composer.addPass(grade);
  return { composer, bloom, grade: grade.uniforms.k, text: grade.uniforms.uText.value };
}
