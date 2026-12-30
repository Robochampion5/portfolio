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
/* the room around the stepwell. It can fill up like a tank. The same numbers as in tools/bake/floor.py */
export const TANK = { x0: 12.1, x1: 35.35, z0: -23.3, z1: -10.3, low: -1.55, full: 4.25 };
export const LIMBS = 10; // parts of the character that throw a shadow, see scene/character.js
export const WET = 1; // the layer of things that are drawn in front of the water, see scene/water.js
/* lamps in its walls, for when it is under water: x, y, z, and the way they shine */
export const POOL_LAMPS = [
  [14.6, 0.85, -23.26, 0, 1],
  [21.6, 0.85, -23.26, 0, 1],
  [30.6, 0.85, -23.26, 0, 1],
  [35.31, 0.85, -18.6, -1, 0],
  [33.2, 0.85, -10.34, 0, -1],
  [20.2, 0.85, -10.34, 0, -1],
];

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
  uDropY: { value: 2.5 }, // height of the drop in the room
  uPulse: { value: 99 }, // radius of the ring sent out when the beads arrive
  uPulseAt: { value: vec3() }, // where that ring starts
  uFlash: { value: 0 }, // extra light while the beads are in flight
  uLight: { value: 1 },
  uWire: { value: 1 },
  uFog: { value: 1 },
  uModel: { value: 0 }, // 1 while the model of the floor is being drawn, see scene/model.js

  uInks: { value: Array.from({ length: 9 }, () => new THREE.Color()) }, // light of each room's sculpture
  uSky: { value: new THREE.Color() }, // daylight or moonlight, by the clock in Bangalore
  uLamp: { value: new THREE.Color(1, 0.385, 0.105) },

  uEyes: { value: 0 }, // 1 once your eyes are used to the dark, because you walk around in it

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

  uBody: { value: new THREE.Vector4() }, // the character: where he stands, and 1 when he is there
  uLimbA: { value: Array.from({ length: LIMBS }, () => new THREE.Vector4()) }, // both ends of his limbs, and how thick they are
  uLimbB: { value: Array.from({ length: LIMBS }, () => new THREE.Vector4()) },
  uBodyLamp: { value: vec3(0, 3.2, 0) }, // the light that throws his shadow
  uSteps: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 9, 0)) }, // his last steps: x, z, seconds ago, how hard

  uWater: { value: WELL.floor - 0.2 }, // height of the water in the stepwell
  uPool: { value: 0 }, // its lamps, off or on
  uDamp: { value: WELL.floor }, // how high its walls are still wet
  uStirred: { value: 0 }, // how much air the water carries: 0 calm, 1 while it rushes in
  uDive: { value: 0 }, // 1 while the camera is under water
  uSpill: { value: new THREE.Vector4() }, // water that got out through the two doors: how far, and how wet, west then south
  tWaves: { value: null }, // slope in x and z, and height, of a sheet of natural waves
  tCaustic: { value: null }, // the light those waves focus
};
/* the invisible sheet the fluid lives on: it always faces the camera */
export const airPlane = { uRt: { value: vec3(1, 0, 0) }, uUp: { value: vec3(0, 1, 0) } };

const v = (n) => n.toFixed(2);

export const GLSL = /* glsl */ `
  uniform float uT, uWave, uPulse, uFlash, uLight, uWire, uFog, uDraw, uVoid, uHold, uHit, uRip, uHead, uPrint, uDark,
    uTorch, uWater, uArm, uPool, uDamp, uStirred, uDive, uModel, uEyes;
  uniform vec3 uSky, uLamp, uTorchAt, uTorchTo, uPulseAt, uSwarmInk, uInks[9];
  uniform vec4 uSwarm, uSpill;
  uniform mat4 uTorchView, uArmView;
  uniform sampler2D tWaves, tCaustic;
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

  /* ---------- the water in the stepwell, and in the whole room when it floods ---------- */
  const vec3 TANK_LOW = vec3(${v(TANK.x0 - 0.25)}, -2.7, ${v(TANK.z0 - 0.02)}), TANK_HIGH = vec3(${v(TANK.x1 + 0.02)}, 9., ${v(TANK.z1 + 0.25)});
  float inTank(vec3 w) {
    return step(TANK_LOW.x, w.x) * step(w.x, TANK_HIGH.x) * step(TANK_LOW.z, w.z) * step(w.z, TANK_HIGH.z);
  }
  // the stretch of water between the eye and a point: where it begins and where it ends
  vec2 dive(vec3 w) {
    if (uWater < ${v(WELL.floor)}) return vec2(0.);
    vec3 d = w - cameraPosition;
    float far = length(d);
    d /= far;
    d = mix(d, vec3(1e-5), lessThan(abs(d), vec3(1e-5)));
    vec3 a = (TANK_LOW - cameraPosition) / d, b = (vec3(TANK_HIGH.x, uWater, TANK_HIGH.z) - cameraPosition) / d, lo = min(a, b), hi = max(a, b);
    float from = max(max(lo.x, lo.y), max(lo.z, 0.)), to = min(min(hi.x, hi.y), min(hi.z, far));
    return to > from ? vec2(from, to) : vec2(0.);
  }
  // water swallows red first, and blue last
  const vec3 SWALLOW = vec3(.150, .066, .042);
  vec3 dimmed(float metres) {
    return exp(-metres * SWALLOW * (1. + .8 * uStirred));
  }
  // light focused by the waves. The light falls in at an angle, and further down it gets softer
  float caustic(vec3 w, float deep) {
    vec2 p = w.xz + vec2(.38, .26) * w.y;
    float soft = clamp(abs(deep - 1.6) * .45, 0., 3.2);
    float a = textureLod(tCaustic, p / 4.6, soft).r, b = textureLod(tCaustic, mat2(.788, .616, -.616, .788) * p / 6.7 + vec2(.31, .74), soft + .3).r;
    return a * b;
  }
  // how much daylight reaches a point under water, from the roof and through the waves
  vec3 fromAbove(float deep) {
    return (uSky * .042 + uInks[4] * .42 + vec3(.009, .024, .028)) * exp(-max(deep, 0.) * vec3(.34, .14, .10));
  }
  // the lamps in the walls. n may be zero for things that catch light from anywhere
  vec3 poolLight(vec3 w, vec3 n) {
    if (uPool < .002) return vec3(0.);
    vec3 sum = vec3(0.);
    ${POOL_LAMPS.map(
      ([x, y, z, a, b]) => `{
      vec3 d = vec3(${v(x + a * 0.25)}, ${v(y)}, ${v(z + b * 0.25)}) - w;
      float q = dot(d, d), far = sqrt(q), face = dot(n, n) < .1 ? .55 : .18 + .82 * max(dot(n, d) / far, 0.);
      sum += dimmed(far) * face * (.35 + .65 * smoothstep(-.1, .7, dot(-d, vec3(${v(a)}, 0., ${v(b)})) / far)) / (q + .5);
    }`,
    ).join('\n    ')}
    return sum * vec3(.62, .92, 1.) * uPool * 3.6;
  }
  // the colour the water itself adds along a ray, and the halos of its lamps
  vec3 waterGlow(vec3 d, vec2 way) {
    float metres = way.y - way.x, y0 = cameraPosition.y + d.y * way.x, y1 = cameraPosition.y + d.y * way.y;
    vec3 gain = 1. - exp(-metres * vec3(.10, .115, .13)),
      c = (fromAbove((uWater - y0) * 2.) + fromAbove((uWater - y1) * 2.)) * vec3(.018, .078, .070) * gain;
    if (uPool > .002) {
      ${POOL_LAMPS.map(
        ([x, y, z, a, b]) => `{
        vec3 e = vec3(${v(x + a * 0.12)}, ${v(y)}, ${v(z + b * 0.12)}) - cameraPosition;
        float t = dot(e, d), h = sqrt(max(dot(e, e) - t * t, 0.) + .012);
        c += (atan((way.y - t) / h) - atan((way.x - t) / h)) / h * dimmed(max(t - way.x, 0.) * 1.3) * uPool * vec3(.0060, .0125, .0150);
      }`,
      ).join('\n      ')}
    }
    return c * (1. + .6 * uStirred);
  }
  // how much of a light gets through the water to the eye
  vec3 veil(vec3 w) {
    vec2 way = dive(w);
    return dimmed(way.y - way.x);
  }
  // a colour seen through the water. Leaves it alone when there is none in between
  vec3 throughWater(vec3 c, vec3 w) {
    vec2 way = dive(w);
    if (way.y <= way.x) return c;
    return c * dimmed(way.y - way.x) + waterGlow(normalize(w - cameraPosition), way);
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
/* the shadow of the character. Every limb is a round rod, so this can be worked out for every point, and it is soft by itself */
export const BODY_SHADE = /* glsl */ `
  uniform vec4 uBody, uLimbA[${LIMBS}], uLimbB[${LIMBS}];
  uniform vec3 uBodyLamp;
  // x: what is left of the light from all sides, y: of the light from the sculpture
  vec2 bodyShade(vec3 w, vec3 n) {
    vec3 to = uBody.xyz - w;
    float far = dot(to, to);
    if (uBody.w < .01 || far > 26.) return vec2(1.);
    vec3 l = normalize(uBodyLamp - w);
    // most of the floor is neither right beside him nor behind him. That is quickly said, and saves a lot of work
    float ahead = dot(to, l);
    if (far > 3.6 && (ahead < 0. || far - ahead * ahead > 2.6)) return vec2(1.);
    float open = 1., lamp = 1.;
    for (int i = 0; i < ${LIMBS}; i++) {
      vec3 a = uLimbA[i].xyz - w, ab = uLimbB[i].xyz - uLimbA[i].xyz;
      float r = uLimbA[i].w, bb = dot(ab, ab) + 1e-5, along = dot(a, ab);
      // from all sides: the nearest point of the limb counts as a ball
      vec3 c = a + ab * clamp(-along / bb, 0., 1.);
      float q = max(dot(c, c), r * r);
      open *= 1. - min(max(dot(n, c), 0.) * r * r * 1.5 / (q * sqrt(q)), .85);
      // from the sculpture: how close the way to it comes to the limb. Further away the shadow gets softer
      float bl = dot(ab, l);
      vec3 e = a + ab * clamp((bl * dot(a, l) - along) / max(bb - bl * bl, 1e-4), 0., 1.);
      float t = dot(e, l);
      if (t > 0.) lamp = min(lamp, smoothstep(-.7, 1., (length(e - l * t) - r) / (.02 + .13 * t)));
    }
    open = mix(open, 1., smoothstep(2.2, 3.6, far));
    return mix(vec2(1.), vec2(open, lamp), uBody.w * smoothstep(26., 16., far));
  }
`;
/* how glossy things shine, for fragment shaders */
export const GLOSS = /* glsl */ `
  vec2 split(float rough, float nv) { // Karis' fit for the reflections of a rough surface
    vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
    float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
    return vec2(-1.04, 1.04) * a + r.zw;
  }
  float shine(vec3 n, vec3 h, float rough) {
    float a = rough * rough, d = sq(max(dot(n, h), 0.)) * (a * a - 1.) + 1.;
    return a * a / (3.1416 * d * d);
  }
`;
/* for fragment shaders that have a lamp of their own */
export const LAMP_LINE = /* glsl */ `
  // what a thin straight lamp from a to b gives to a surface at 0, 0, 0
  float lampLine(vec3 a, vec3 b, vec3 n) {
    vec3 d = b - a;
    float size = length(d);
    d /= size;
    float s = dot(a, d), t = s + size;
    vec3 h = a - d * s;
    float hh = dot(h, h) + .035, r = sqrt(hh + s * s), q = sqrt(hh + t * t);
    return max(dot(n, h) / hh * (t / q - s / r) + dot(n, d) * (1. / r - 1. / q), 0.);
  }
`;
export const worldVertex = /* glsl */ `
  varying vec3 w;
  void main() {
    w = (modelMatrix * vec4(position, 1.)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
  }
`;
