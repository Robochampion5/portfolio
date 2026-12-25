// Where the camera is: riding along with the scroll, or walking. It moves smoothly from one to the other.
import * as THREE from 'three';
import { still } from './device.js';
import { clamp, lerp, smooth, uniforms, vec3 } from './scene/shared.js';

const BLEND = 1.25; // seconds to change between riding and walking
const near = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function createCamera(ride, walk) {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.08, 90);
  camera.rotation.order = 'YXZ';
  const pose = { eye: vec3(), yaw: 0, pitch: 0, fov: 42 };
  const old = { eye: vec3(), yaw: 0, pitch: 0, fov: 42 };
  const forward = vec3();
  const right = vec3();
  let since = 99; // seconds since the last change between riding and walking

  return {
    camera,
    pose,
    /* keep the present view and move on from there */
    from() {
      old.eye.copy(pose.eye);
      Object.assign(old, { yaw: pose.yaw, pitch: pose.pitch, fov: pose.fov });
      since = 0;
    },
    cut() {
      since = 99;
    },

    /*
      position  on the ride
      pointer   slowX and slowY, from -1 to 1
      extra     { up, back, look }: metres and radians that a room adds, such as going down to the water
      words     how much room to leave beside the sculpture, 0 to 1
    */
    step(dt, { position, pointer, time, view, extra, words, narrowWords, away }) {
      since += dt;
      const { width, height } = view;
      const tall = clamp(1.25 / (width / height), 1, 2.6); // above 1 on narrow screens
      const wide = width / height > 1.15;

      if (walk.me.on) {
        const { me } = walk;
        pose.eye.set(me.x, me.feet + me.eye + me.bob, me.z);
        pose.yaw = me.yaw - pointer.slowX * 0.16;
        pose.pitch = me.pitch + pointer.slowY * 0.1;
        pose.fov = 52;
      } else {
        const at = ride.at(position);
        pose.eye.copy(at.eye);
        pose.yaw = at.yaw;
        pose.pitch = at.pitch + extra.look;
        /* a narrow screen needs a wider lens, or the sculpture does not fit */
        const half = Math.tan((at.fov * Math.PI) / 360);
        pose.fov = (Math.atan(half * Math.min(1.95, 1 + (tall - 1) * 0.72)) * 360) / Math.PI;
        forward.set(-Math.sin(pose.yaw), 0, -Math.cos(pose.yaw));
        right.set(-forward.z, 0, forward.x);
        pose.eye.y += extra.up;
        if (!still) {
          const jolt =
            uniforms.uHit.value > 0
              ? Math.exp(-uniforms.uHit.value * 5) * Math.sin(uniforms.uHit.value * 46) * 0.07
              : 0;
          pose.eye.addScaledVector(right, pointer.slowX * 0.5 + Math.sin(time * 0.21) * 0.12);
          pose.eye.addScaledVector(forward, -away * 1.4 + Math.sin(time * 0.17) * 0.08);
          pose.eye.y += pointer.slowY * 0.26 + Math.sin(time * 0.27) * 0.06 + jolt;
          pose.yaw += pointer.slowX * 0.045 + Math.sin(time * 0.21) * 0.01;
          pose.pitch -= pointer.slowY * 0.022;
        }
      }

      if (since < BLEND) {
        const k = smooth(0, BLEND, since);
        pose.eye.lerpVectors(old.eye, pose.eye, k);
        pose.yaw = lerp(old.yaw, near(old.yaw, pose.yaw), k);
        pose.pitch = lerp(old.pitch, pose.pitch, k);
        pose.fov = lerp(old.fov, pose.fov, k);
      }

      camera.fov = pose.fov;
      camera.position.copy(pose.eye);
      camera.rotation.set(pose.pitch, pose.yaw, 0);
      /* leave room for the words: beside the sculpture on wide screens, below it on narrow ones */
      camera.setViewOffset(
        width,
        height,
        wide ? -0.12 * words * width : 0,
        wide ? 0 : narrowWords * height,
        width,
        height,
      );
      camera.updateMatrixWorld();
      return { tall, wide, zoom: Math.tan((camera.fov * Math.PI) / 360) };
    },
  };
}
