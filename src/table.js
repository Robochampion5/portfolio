// The table in the drying line, and my resume on it: where the sheet lies, how it rises to meet you, and how it gets into your hands.
import * as THREE from 'three';
import { lerp, smooth, vec3 } from './scene/shared.js';

/* metres, the same numbers as in tools/bake/floor.py */
export const TABLE = { x: 17.3, z: 2.1, wide: 1.4, long: 3.4, high: 0.82 };
export const LAMP = { x: 17.3, y: 2.99, from: 0.6, to: 3.6 };
export const SPOT = vec3(17.3, TABLE.high + 0.004, 2.95); // the middle of the sheet
export const SHEET = { wide: 0.8, high: (0.8 * 297) / 210 };
/* where you stand when you ask for the resume from somewhere else: the prints hang behind it */
export const SEAT = { x: 14.5, z: 2.95, yaw: -Math.PI / 2, pitch: -0.1 };

const UP = vec3(0, 1, 0);
const RIGHT = vec3(1, 0, 0);
const tilt = new THREE.Quaternion();

/* angle: the way to the visitor. rise: 0 flat on the table, 1 up in the air and leaning back, like on a music stand */
export function pose(target, { angle, rise, lift = 0 }) {
  target.quaternion.setFromAxisAngle(UP, angle);
  target.quaternion.multiply(
    tilt.setFromAxisAngle(RIGHT, lerp(-Math.PI / 2, -Math.PI / 5, rise) + lift * 0.09),
  );
  target.position.copy(SPOT);
  target.position.y += rise * 0.55 + lift * 0.05;
  return target;
}

/* where the sheet has to be so that it covers a box on the page exactly. box: left, top and width in pixels */
export function inHand(target, { camera, view, box }) {
  const m = camera.projectionMatrix.elements;
  const far = (SHEET.wide * m[0] * view.width) / (2 * box.width);
  const across = ((box.left + box.width / 2) / view.width) * 2 - 1;
  const up = 1 - ((box.top + (box.width / SHEET.wide) * (SHEET.high / 2)) / view.height) * 2;
  target.position.set(((across + m[8]) * far) / m[0], ((up + m[9]) * far) / m[5], -far);
  target.position.applyMatrix4(camera.matrixWorld);
  target.quaternion.setFromRotationMatrix(camera.matrixWorld);
  return target;
}

const inAir = { position: vec3(), quaternion: new THREE.Quaternion() };
const bow = vec3();
/* on the way from a to b, k from 0 to 1: first it turns to you, then it comes, in a low arc */
export function between(a, b, k) {
  const s = smooth(0, 1, k);
  inAir.quaternion.slerpQuaternions(a.quaternion, b.quaternion, smooth(0, 0.82, k));
  inAir.position.lerpVectors(a.position, b.position, s);
  inAir.position.addScaledVector(bow.set(0, 1, 0), 0.16 * Math.sin(Math.PI * s));
  return inAir;
}

const clip = new THREE.Matrix4();
const local = new THREE.Matrix4();
const pixels = new THREE.Matrix4();
/* the same place as a CSS transform for that box. It turns around its top left corner */
export function asTransform({ position, quaternion }, { camera, view, box }) {
  const { left, top, width } = box;
  const metre = SHEET.wide / width; // metres per pixel
  local.compose(position, quaternion, vec3(1, 1, 1));
  clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(local);
  /* from pixels of the box to metres on the sheet */
  clip.multiply(
    local.set(metre, 0, 0, -SHEET.wide / 2, 0, -metre, 0, SHEET.high / 2, 0, 0, 1, 0, 0, 0, 0, 1),
  );
  /* and from what the camera sees to pixels of the page */
  pixels.set(
    view.width / 2,
    0,
    0,
    view.width / 2 - left,
    0,
    -view.height / 2,
    0,
    view.height / 2 - top,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    1,
  );
  const e = pixels.multiply(clip).elements;
  return e.map((v) => v / e[15]);
}
