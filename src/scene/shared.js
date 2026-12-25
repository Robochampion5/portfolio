// Small helpers, plus the uniforms and shader code that every material shares.
import * as THREE from 'three';

export const vec3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => {
  x = clamp((x - a) / (b - a));
  return x * x * (3 - 2 * x);
};
export const lerp = (a, b, t) => a + (b - a) * t;
/* move a towards b, equally fast at any frame rate */
export const ease = (a, b, speed, dt) => a + (b - a) * (1 - Math.exp(-speed * dt));

/* the grid of nozzles in the print heads */
export const NOZZLES = 19;
export const PITCH = 0.165;

/* the round room, and the stepwell */
export const ROUND = { x: -23.6, z: 2.2, radius: 8.55 };
export const WELL = { x0: 14.3, x1: 34.7, z0: -22.9, z1: -12.2, floor: -2 };

export const uniforms = {
  uT: { value: 0 }, // seconds
  uWave: { value: -4 }, // radius of the solid room in the opening
  uDraw: { value: 0 }, // radius of the drawn lines, which run ahead of it
  uVoid: { value: 1 }, // 1 while there is only darkness and a dotted floor
  uHold: { value: 0 }, // how far the button has been held
  uHit: { value: -1 }, // seconds since the drop hit the ink
  uRip: { value: 0 }, // phase of the slow rings on the dotted floor
  uHead: { value: 0 }, // the print heads switching on
  uPrint: { value: 0 }, // extra light on freshly printed beads, opening only
  uFace: { value: 0 }, // the camera's angle around the current sculpture
  uDropY: { value: 2.5 }, // height of the drop in the room
  uPulse: { value: 99 }, // radius of the ring sent out when the beads arrive
  uPulseAt: { value: vec3() }, // where that ring starts
  uFlash: { value: 0 }, // extra light while the beads are in flight
  uLight: { value: 1 },
  uWire: { value: 1 },
  uFog: { value: 1 },

  uInks: { value: Array.from({ length: 9 }, () => new THREE.Color()) }, // light of each room's sculpture
  uSky: { value: new THREE.Color() }, // daylight or moonlight, by the clock in Bangalore
  uLamp: { value: new THREE.Color(1, 0.385, 0.105) },

  uSwarm: { value: new THREE.Vector4(0, 0, 0, 0) }, // the beads on their way: where they are, and how much light they give
  uSwarmInk: { value: new THREE.Color() },

  uDark: { value: 0 }, // the round room: 0 lit, 1 lights out
  uTorch: { value: 0 }, // how bright the torch is
  uTorchAt: { value: vec3() },
  uTorchTo: { value: vec3(0, 0, -1) },
  uTorchView: { value: new THREE.Matrix4() }, // world to the torch's shadow map
  tTorch: { value: null },

  uArm: { value: 0 }, // the robot's shadow from the skylight: on or off
  uArmView: { value: new THREE.Matrix4() },
  tArm: { value: null },

  uWater: { value: WELL.floor - 0.2 }, // height of the water in the stepwell
};
/* the invisible sheet the fluid lives on: it always faces the camera */
export const airPlane = { uRt: { value: vec3(1, 0, 0) }, uUp: { value: vec3(0, 1, 0) } };

const v = (n) => n.toFixed(2);

export const GLSL = /* glsl */ `
  uniform float uT, uWave, uPulse, uFlash, uLight, uWire, uFog, uDraw, uVoid, uHold, uHit, uRip, uHead, uPrint, uDark,
    uTorch, uWater, uArm;
  uniform vec3 uSky, uLamp, uTorchAt, uTorchTo, uPulseAt, uSwarmInk, uInks[9];
  uniform vec4 uSwarm;
  uniform mat4 uTorchView, uArmView;
  uniform highp sampler2DShadow tTorch, tArm;
  float sq(float x) {
    return x * x;
  }
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
  }

  /* ---------- the opening: the building appears from the pool outwards ---------- */
  float reach(vec3 w) {
    return length(w - vec3(0., 2., 0.));
  }
  float lit(vec3 w) {
    return smoothstep(uWave, uWave - 5., reach(w));
  }
  float cell(vec3 w) {
    vec3 g = floor(w * 4.5 + .013);
    return hash(g.xy + g.z * 17.31);
  }
  // metres since the solid front went by, in 22 cm pixels
  float passed(vec3 w) {
    return uWave - reach(w) - cell(w) * 2.3;
  }

  /* ---------- distance ---------- */
  float fogAmt(vec3 w) {
    return (1. - exp(-max(length(w - cameraPosition) - 9., 0.) * .030)) * uFog;
  }
  vec3 fogCol(vec3 w) {
    return mix(vec3(.0010, .0015, .0028), vec3(.0034, .0050, .0085), smoothstep(0., 10., w.y)) * (.55 + .45 * uSky);
  }

  /* ---------- the colour of the room at a point, blended in the doorways ---------- */
  vec3 inkAt(vec2 p) {
    float a = smoothstep(-13.4, -10.2, p.x), b = smoothstep(10.2, 13.4, p.x), c = smoothstep(-11.6, -8.4, p.y),
      d = smoothstep(12.8, 16., p.y);
    vec3 north = mix(mix(uInks[2], uInks[3], a), uInks[4], b), middle = mix(mix(uInks[1], uInks[0], a), uInks[5], b),
      south = mix(mix(uInks[8], uInks[7], a), uInks[6], b);
    return mix(mix(north, middle, c), south, d);
  }

  /* ---------- the round room goes dark, one group of lamps after the other ---------- */
  float inRound(vec3 w) {
    return smoothstep(${v(ROUND.radius + 0.9)}, ${v(ROUND.radius + 0.2)}, length(w.xz - vec2(${v(ROUND.x)}, ${v(ROUND.z)})));
  }
  float blackout(vec3 w) {
    vec2 d = w.xz - vec2(${v(ROUND.x)}, ${v(ROUND.z)});
    float turn = fract(atan(d.y, d.x) / 6.2832 + .5), bank = abs(turn - .5) * 2., // from the door round to the far side
      k = smoothstep(0., .16, uDark * 1.16 - floor(bank * 5.) / 5. * .84);
    // each bank flickers as it goes
    k = mix(k, clamp(k + .5 * sin(uT * 61. + floor(turn * 10.) * 4.), 0., 1.), step(.01, k) * step(k, .99));
    return 1. - mix(k, smoothstep(0., 1., uDark), .25) * inRound(w);
  }

  /* ---------- the torch ---------- */
  float torchShade(vec3 w) {
    vec4 s = uTorchView * vec4(w, 1.);
    vec3 q = s.xyz / s.w;
    if (s.w <= 0. || max(abs(q.x - .5), abs(q.y - .5)) > .49) return 1.;
    float sum = 0.;
    for (int i = 0; i < 4; i++) {
      vec2 o = (vec2(float(i & 1), float(i >> 1)) - .5) * .0021;
      sum += texture(tTorch, vec3(q.xy + o, q.z - .0009));
    }
    return sum * .25;
  }
  // light on a surface, before its colour. n may be zero for things that catch light from anywhere
  vec3 torchOn(vec3 w, vec3 n) {
    if (uTorch < .002) return vec3(0.);
    vec3 d = w - uTorchAt;
    float far = length(d);
    d /= far;
    float off = acos(clamp(dot(d, uTorchTo), -1., 1.)) / .30, // 1 at the rim of the beam
      beam = smoothstep(1.02, .80, off) * (.52 + .48 * exp(-sq(off * 2.1))) + .10 * exp(-sq((off - .93) / .05)) // rim of the lens
      + .020 * exp(-off * 1.1); // stray light
    if (beam < .003) return vec3(0.);
    float face = dot(n, n) < .1 ? .6 : max(dot(n, -d), 0.);
    vec3 warm = mix(vec3(1., .93, .80), vec3(1., .74, .46), smoothstep(.72, 1., off));
    return warm * beam * face * uTorch * 26. / (10. + far * far * .51) * mix(1., torchShade(w), step(off, 1.3));
  }

  /* ---------- the beads light up the walls they fly past ---------- */
  vec3 swarmOn(vec3 w, vec3 n) {
    if (uSwarm.w < .002) return vec3(0.);
    vec3 d = uSwarm.xyz - w;
    float far = dot(d, d);
    return uSwarmInk * uSwarm.w * (.25 + .75 * max(dot(n, d) / sqrt(far), 0.)) / (1.1 + far * .55) * exp(-far * .012);
  }

  /* ---------- the water in the stepwell ---------- */
  float inWell(vec3 w) {
    return step(${v(WELL.x0)}, w.x) * step(w.x, ${v(WELL.x1)}) * step(${v(WELL.z0)}, w.z) * step(w.z, ${v(WELL.z1)});
  }
`;
/* the shadow of the robot, for fragment shaders. The skylight is wide, so it is soft */
export const ARM_SHADE = /* glsl */ `
  float armShade(vec3 w, float spread) {
    if (uArm < .5) return 1.;
    vec4 s = uArmView * vec4(w, 1.);
    vec3 q = s.xyz / s.w;
    if (max(abs(q.x - .5), abs(q.y - .5)) > .48) return 1.;
    float sum = 0., turn = hash(gl_FragCoord.xy) * 6.2832;
    for (int i = 0; i < 9; i++) {
      float a = turn + float(i) * 2.39996, r = sqrt((float(i) + .5) / 9.) * .021 * spread;
      sum += texture(tArm, vec3(q.xy + vec2(cos(a), sin(a)) * r, q.z - .0011));
    }
    return mix(1., sum / 9., smoothstep(.48, .40, max(abs(q.x - .5), abs(q.y - .5))));
  }
`;
export const worldVertex = /* glsl */ `
  varying vec3 w;
  void main() {
    w = (modelMatrix * vec4(position, 1.)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
  }
`;
