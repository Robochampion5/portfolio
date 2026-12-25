// The mini map: the model of the floor in a corner of the picture, turned so that up is where you look.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FILM } from './model.js';
import { ease, vec3 } from './shared.js';

const LENS = 26; // degrees
const FAR = 52; // metres from the camera to the visitor
const TILT = (57 * Math.PI) / 180; // how steep it looks down
const AHEAD = 5.5; // metres: more room in front of you than behind you

export function buildMini(renderer, model) {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const camera = new THREE.PerspectiveCamera(LENS, 1, 10, 120);
  const at = vec3();
  const middle = vec3();
  const quad = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: {
        t: { value: target.texture },
        uShow: { value: 0 },
        uShape: { value: new THREE.Vector2(1, 1) },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D t;
        uniform float uShow;
        uniform vec2 uShape; // the size in CSS pixels
        varying vec2 u;
        ${FILM}
        void main() {
          vec4 c = texture2D(t, u);
          // it fades out towards the edges instead of ending in a frame
          vec2 q = abs(u - .5) * uShape, room = uShape * .5 - q;
          float edge = smoothstep(0., 34., min(room.x, room.y) - 14. * smoothstep(.2, 1., length(q / uShape * 2.) - .55));
          c = vec4(film(c.rgb * 1.25), c.a) * edge;
          // and the room behind it gets darker, so that the two do not mix
          float shade = .62 * smoothstep(1.02, .45, length(q / uShape * 2.));
          gl_FragColor = (c + vec4(0., 0., 0., shade) * (1. - c.a)) * uShow;
        }
      `,
    }),
  );
  const { uShow, uShape } = quad.material.uniforms;
  const full = new THREE.Vector4();
  let turn = null;

  return {
    camera,
    /* you: x, z and yaw. rect: where it goes, in CSS pixels. ratio: device pixels per CSS pixel */
    step(dt, { x, z, yaw, on, rect }) {
      uShow.value = ease(uShow.value, on ? 1 : 0, on ? 5 : 9, dt);
      if (!on && uShow.value < 0.004) {
        uShow.value = 0;
        turn = null;
        return;
      }
      turn =
        turn === null
          ? yaw
          : ease(turn, turn + Math.atan2(Math.sin(yaw - turn), Math.cos(yaw - turn)), 6.5, dt);
      at.set(-Math.sin(turn), 0, -Math.cos(turn));
      middle.set(x, 0.8, z).addScaledVector(at, AHEAD);
      camera.position.copy(middle).addScaledVector(at, -FAR * Math.cos(TILT));
      camera.position.y += FAR * Math.sin(TILT);
      camera.lookAt(middle);
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      uShape.value.set(rect.width, rect.height);
    },
    get visible() {
      return uShow.value > 0;
    },
    /* fresh: draw the model again, or show the last picture of it once more */
    draw(options, rect, view, fresh) {
      const [w, h] = [Math.round(rect.width * view.sharp), Math.round(rect.height * view.sharp)];
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      if (fresh) model.draw(renderer, target, camera, { ...options, height: h, small: true });
      renderer.getViewport(full);
      renderer.setRenderTarget(null);
      renderer.setViewport(rect.left, view.height - rect.bottom, rect.width, rect.height);
      const { autoClear } = renderer;
      renderer.autoClear = false;
      quad.render(renderer);
      renderer.autoClear = autoClear;
      renderer.setViewport(full);
    },
  };
}
