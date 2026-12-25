// The torch in the round room. It shines from the visitor to the pointer, and whatever stands in the beam throws a shadow.
import * as THREE from 'three';
import { touch } from '../device.js';
import { ease, uniforms, vec3 } from './shared.js';

export function buildTorch(renderer) {
  const size = touch ? 512 : 1024;
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const map = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth });
  renderer.initRenderTarget(map);
  uniforms.tTorch.value = depth;

  const eye = new THREE.PerspectiveCamera(46, 1, 0.5, 26);
  const casters = new THREE.Scene(); // only things that throw a shadow
  const toMap = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const aim = vec3(0, 0, -1);

  return {
    casters,
    /* from: where the torch is held. to: the point it is aimed at. on: 0 to 1. It lags a little, like a hand */
    step(from, to, on, dt) {
      const { uTorch, uTorchAt, uTorchTo, uTorchView } = uniforms;
      uTorch.value = on;
      if (on < 0.002) return;
      aim.copy(to).sub(from).normalize();
      const k = ease(0, 1, 11, dt);
      uTorchTo.value.lerp(aim, k).normalize();
      uTorchAt.value.copy(from);
      eye.position.copy(from);
      eye.lookAt(aim.copy(from).add(uTorchTo.value));
      eye.updateMatrixWorld();
      uTorchView.value.copy(toMap).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);
      renderer.setRenderTarget(map);
      renderer.clear();
      renderer.render(casters, eye);
      renderer.setRenderTarget(null);
    },
  };
}
