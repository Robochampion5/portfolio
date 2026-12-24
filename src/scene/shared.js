// Small helpers, plus the uniforms and shader code that every material shares.
import * as THREE from 'three';

export const vec3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  x = clamp((x - a) / (b - a));
  return x * x * (3 - 2 * x);
};
export const lerp = (a, b, t) => a + (b - a) * t;

/* the print head's grid */
export const NOZZLES = 19;
export const PITCH = 0.165;

export const uniforms = {
  uT: { value: 0 }, // seconds
  uWave: { value: -4 }, // radius of the solid room in the opening
  uDraw: { value: 0 }, // radius of the drawn lines, which run ahead of it
  uVoid: { value: 1 }, // 1 while there is only darkness and a dotted floor
  uHold: { value: 0 }, // how far the button has been held
  uHit: { value: -1 }, // seconds since the drop hit the ink
  uRip: { value: 0 }, // phase of the slow rings on the dotted floor
  uHead: { value: 0 }, // the print head switching on
  uPrint: { value: 0 }, // extra light on freshly printed beads, opening only
  uFace: { value: 0 }, // the camera's angle around the room
  uDropY: { value: 2.5 }, // height of the drop in the room
  uPulse: { value: 99 }, // radius of the ring sent out at each new project
  uInk: { value: new THREE.Color() }, // colour of the current project
  uGlow: { value: 0 }, // how strongly the sculpture lights the room
  uFlash: { value: 0 }, // extra light while the beads are in flight
  uDip: { value: 0 }, // the room dims for a moment at every change
  uLight: { value: 1 },
  uWire: { value: 1 },
  uFog: { value: 1 },
};
/* the invisible sheet the fluid lives on: it always faces the camera */
export const airPlane = { uRt: { value: vec3(1, 0, 0) }, uUp: { value: vec3(0, 1, 0) } };

export const GLSL = /* glsl */ `
  uniform float uT, uWave, uPulse, uGlow, uFlash, uDip, uLight, uWire, uFog, uDraw, uVoid, uHold, uHit,
    uRip, uHead, uPrint;
  uniform vec3 uInk;
  float sq(float x) {
    return x * x;
  }
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
  }
  float reach(vec3 w) {
    return length(w - vec3(0., 2., 0.));
  }
  float lit(vec3 w) {
    return smoothstep(uWave, uWave - 5., reach(w)) * (1. - .58 * uDip);
  }
  float cell(vec3 w) {
    vec3 g = floor(w * 4.5 + .013);
    return hash(g.xy + g.z * 17.31);
  }
  // metres since the solid front went by, in 22 cm pixels
  float passed(vec3 w) {
    return uWave - reach(w) - cell(w) * 2.3;
  }
  float fogAmt(vec3 w) {
    return (1. - exp(-max(length(w - cameraPosition) - 8., 0.) * .034)) * uFog;
  }
  vec3 fogCol(vec3 w) {
    return mix(vec3(.0010, .0015, .0028), vec3(.0034, .0050, .0085), smoothstep(0., 10., w.y));
  }
`;
export const worldVertex = /* glsl */ `
  varying vec3 w;
  void main() {
    w = (modelMatrix * vec4(position, 1.)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
  }
`;
