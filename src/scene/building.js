// The building: baked light in three layers, wet floors with a live reflection, and lights that run along the edges.
import * as THREE from 'three';
import { touch } from '../device.js';
import { GAP, OFF } from '../exits.js';
import { roomAt, rooms } from '../rooms.js';
import {
  ARM_SHADE,
  BODY_SHADE,
  GLSL,
  LAMP_LINE,
  NOZZLES,
  PITCH,
  ROUND,
  TANK,
  uniforms,
  vec3,
} from './shared.js';

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const attr = (g, name, a, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));
const GROUND = 4;
const POOL = 7;
const ROUND_AT = `${ROUND.x.toFixed(2)}, ${ROUND.z.toFixed(2)}`;

/* trays of ink under the sculptures: 1 square, 2 round. The third number turns them */
const TRAYS = rooms.map(({ id, stage }) => {
  const kind = { start: 1, about: 2, munimji: 1, parknear: 1, 'open-source': 1, contact: 1 }[id] ?? 0;
  return new THREE.Vector4(stage[0], stage[2], id === 'parknear' ? (17 * Math.PI) / 180 : 0, kind);
});

/* one side of a box: its normal, and its corners with their place on the lightmap */
const ALONG = [
  [2, 1],
  [0, 2],
  [0, 1],
];
export function sideOf(floor, [i, side, w, h, px, py]) {
  const [cx, cz, hx, hz, y0, y1, yaw, mat, ...colour] = floor.boxes[i];
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const low = [-hx, y0, -hz];
  const high = [hx, y1, hz];
  const axis = side >> 1;
  const [u, v] = ALONG[axis];
  const local = [0, 0, 0];
  local[axis] = side % 2 ? -1 : 1;
  return {
    axis,
    mat,
    yaw,
    colour: colour.slice(0, 3),
    normal: [local[0] * c + local[2] * s, local[1], -local[0] * s + local[2] * c],
    /* a and d run from 0 to 1 along the side. Upwards, on a wall, is d */
    corner(a, d) {
      const q = [0, 0, 0];
      q[axis] = side % 2 ? low[axis] : high[axis];
      q[u] = low[u] + (high[u] - low[u]) * a;
      q[v] = low[v] + (high[v] - low[v]) * d;
      return {
        q,
        p: [cx + q[0] * c + q[2] * s, q[1], cz - q[0] * s + q[2] * c],
        light: [(px + 0.5 + a * (w - 1)) / floor.w, (py + 0.5 + d * (h - 1)) / floor.h],
        free: q[u],
      };
    },
  };
}

/* every wall that can be seen, one mesh for the ground and one for the rest in each room */
function buildFaces(floor) {
  const parts = new Map();
  for (const face of floor.faces) {
    const { axis, mat, yaw, colour, normal, corner } = sideOf(floor, face);
    const corners = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    const middle = [0, 2].map((k) => (corners[0].p[k] + corners[2].p[k]) / 2 + normal[k] * 0.35);
    const ground = face[1] === 2 && (mat === GROUND || mat === POOL);
    const key = roomAt(...middle) * 2 + ground;
    if (!parts.has(key)) parts.set(key, { P: [], N: [], L: [], G: [], M: [], A: [], I: [] });
    const part = parts.get(key);
    const first = part.P.length / 3;
    for (const { q, p, light, free } of corners) {
      part.P.push(...p);
      part.N.push(...normal);
      part.L.push(...light);
      /* where the grain of the concrete starts: the same for the whole building, except on walls that are turned */
      const turned = Math.abs(yaw) > 1e-3;
      if (axis === 1) part.G.push(...(turned ? [q[0], q[2]] : [p[0], p[2]]));
      else part.G.push(turned ? free + 0.6 : axis === 0 ? p[2] : p[0], p[1]);
      part.M.push(mat);
      part.A.push(...colour);
    }
    const e = vec3(...corners[1].p).sub(vec3(...corners[0].p));
    const f = vec3(...corners[3].p).sub(vec3(...corners[0].p));
    const order = e.cross(f).dot(vec3(...normal)) < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    part.I.push(...order.map((k) => first + k));
  }
  return [...parts].map(([key, part]) => {
    const g = new THREE.BufferGeometry();
    attr(g, 'position', part.P, 3);
    attr(g, 'normal', part.N, 3);
    attr(g, 'lm', part.L, 2);
    attr(g, 'grain', part.G, 2);
    attr(g, 'mat', part.M, 1);
    attr(g, 'alb', part.A, 3);
    g.setIndex(part.I);
    g.computeBoundingSphere();
    return { room: key >> 1, ground: key % 2 === 1, geometry: g };
  });
}

const VERTEX = /* glsl */ `
  attribute vec2 lm, grain;
  attribute float mat;
  attribute vec3 alb;
  varying vec2 vL, vG;
  varying vec3 vW, vN, vA;
  varying float vM;
  varying vec4 vR;
  uniform mat4 uRM;
  void main() {
    vL = lm;
    vG = grain;
    vW = position;
    vN = normal;
    vM = mat;
    vA = alb;
    vR = uRM * vec4(position, 1.);
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
  }
`;

/* the light of the frames around the doors of this room, see scene/frames.js */
export const FRAMES = /* glsl */ `
  uniform vec4 uFeet[MOST], uShine[MOST], uSign[MOST];
  uniform float uNamed;
  ${LAMP_LINE}
  vec3 framesOn(vec3 w, vec3 n) {
    vec3 sum = vec3(0.);
    for (int i = 0; i < MOST; i++) {
      vec4 f = uFeet[i], shine = uShine[i], mark = uSign[i];
      if (shine.w < .1) break;
      // along the wall, up, and away from the wall. A curved wall is made straight first
      vec2 u = f.zw - f.xy, d = w.xz - f.xy;
      float wide = length(u);
      u /= wide;
      float s = dot(d, u), off = dot(d, vec2(-u.y, u.x));
      off += mark.z * (1. - sq(s / wide * 2. - 1.));
      float far = length(vec2(max(max(-s, s - wide), 0.), off));
      if (far > 8. || off < -.6) continue;
      vec3 p = vec3(s, w.y, off), m = vec3(dot(n.xz, u), n.y, dot(n.xz, vec2(-u.y, u.x)));
      float k = 0.;
      if (mark.w > .5) {
        vec3 a = vec3(-GAP, 0., OFF) - p, b = vec3(wide + GAP, 0., OFF) - p, up = vec3(0., shine.w + GAP, 0.);
        k = lampLine(a, a + up, m) + lampLine(b, b + up, m) + lampLine(a + up, b + up, m);
      }
      if (mark.y > .1) {
        vec3 c = vec3(mark.x, shine.w + .7, OFF + .02) - p;
        k += lampLine(c - vec3(mark.y, 0., 0.), c + vec3(mark.y, 0., 0.), m) * .8 * uNamed;
      }
      sum += shine.rgb * k * exp(-far * .32) * smoothstep(8., 5., far) * smoothstep(-.6, -.05, off);
    }
    return sum;
  }
`;

const FRAGMENT =
  GLSL +
  ARM_SHADE +
  BODY_SHADE +
  FRAMES +
  /* glsl */ `
  uniform sampler2D tS, tL, tG, tC, tR, tPaint, tMarks;
  uniform vec3 uMax;
  uniform float uMirror;
  uniform vec4 uTrays[9], uSheet, uSteps[4];
  varying vec2 vL, vG;
  varying vec3 vW, vN, vA;
  varying float vM;
  varying vec4 vR;
  float seam(float x, float s) {
    float f = abs(fract(x - .5) - .5), d = fwidth(x);
    return smoothstep(s + d, s, f) * clamp(s * 3. / d, 0., 1.);
  }
  // the shafts of light that the waves send down through the water
  float shafts(vec3 d, vec2 way) {
    float sum = 0., metres = min(way.y - way.x, 12.),
      start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + uT * 37.);
    for (int i = 0; i < 8; i++) {
      float t = way.x + metres * (float(i) + start) / 8.;
      vec3 p = cameraPosition + d * t;
      float net = textureLod(tCaustic, (p.xz + vec2(.38, .26) * p.y) / 7.7, 3.2).r;
      sum += max(net - .72, 0.) * exp(-(uWater - p.y) * .20 - t * .07);
    }
    return sum * metres / 8.;
  }
  void main() {
    vec3 a = abs(vN), base = vA;
    vec2 p = vG;
    float fine = texture2D(tC, p * .21).r, c = fine * .6 + texture2D(tC, p * .047 + .3).r * .4, tone = c / .62;
    // fake relief
    tone += (fine - texture2D(tC, p * .21 + vec2(-.0035, .005)).r) * 1.3;
    if (vM < .5 || (vM > 5.5 && vM < 6.5)) { // board-cast concrete
      vec2 q = p / vec2(2.4, 1.25), id = floor(q), h = fract(q * vec2(2., 1.)) - .5;
      tone *= .88 + .24 * hash(id + floor(vN.xz * 3.));
      tone *= 1. - .5 * max(seam(q.x, .0020) * step(vM, .5), seam(q.y, .0036));
      if (a.y < .5) {
        tone *= 1. - .55 * smoothstep(.036, .024, length(h * vec2(1.2, 1.25)));
        tone *= mix(1., smoothstep(.32, .72, texture2D(tC, vec2(p.x * .17, p.y * .028)).r), .34);
      }
      tone = mix(tone, tone * tone, .55);
    } else if (vM < 1.5) tone = .75 + .25 * tone; // steel
    else if (vM < 2.5) tone = .92 + .08 * tone; // paper
    else if (vM < 3.5) tone = .35 + texture2D(tC, vec2(p.x * .05, p.y * 1.1)).r * 1.05; // wood
    else if (vM < 4.5) { // ground slabs
      vec2 q = p / 2.;
      tone *= 1. - .55 * max(seam(q.x, .0030), seam(q.y, .0030));
      tone *= .9 + .2 * hash(floor(q));
    }
    // words painted on the round wall: only the torch finds them
    if (vM > 5.5 && vM < 6.5 && dot(vN.xz, vW.xz - vec2(${ROUND_AT})) < 0.) {
      vec2 d = vW.xz - vec2(${ROUND_AT});
      float worn = smoothstep(.40, .56, texture2D(tC, p * .33).r), ink = texture2D(tPaint, vec2(fract(atan(d.y, d.x) / 6.28318), (vW.y - .45) / 5.)).r;
      base = mix(base, vec3(.86, .84, .78), ink * (.35 + .65 * worn) * .9);
    }

    float S = texture2D(tS, vL).r, L = texture2D(tL, vL).r, G = texture2D(tG, vL).r;
    S *= S * uMax.x;
    L *= L * uMax.y;
    G *= G * uMax.z;
    if (max(abs(vW.x), abs(vW.z)) < 13.) S *= mix(1., armShade(vW, 1.), .85);
    // lamps breathe and flicker a little
    float flame = texture2D(tC, vec2((vW.x + vW.z) * .23, vW.y * .10 - uT * .045)).r / .62, out_ = blackout(vW);
    L *= 1. + .16 * sin(uT * 1.1 + vW.z * .55 + vW.x * .8) + .42 * (flame - 1.);
    vec2 body = bodyShade(vW, vN);
    G *= body.x * body.y;
    vec3 A = (uSky * S + uLamp * L) * out_ * body.x, ink = inkAt(vW.xz + vN.xz * 1.7);
    float gone = passed(vW), early = step(uWave, 95.), on = mix(1., smoothstep(0., .8, gone), early),
      lu = dot(A, vec3(.3, .6, .1));
    // dark corners stay dark on the ride. On foot the eyes get used to them
    vec3 E = mix(vec3(.2), A * .54 * (lu + .13 * uEyes) / (lu + .66) * on, uLight) + ink * G * mix(.3, 1., on) * uLight * mix(.30, 1., out_);
    if (uEyes > .01) {
      vec3 near = cameraPosition - vW;
      float q = dot(near, near);
      E += vec3(.85, .95, 1.15) * uEyes * out_ * .021 * (.4 + .6 * max(dot(vN, near) / sqrt(q), 0.)) / (1. + q * .05);
    }
    E += torchOn(vW, vN) + swarmOn(vW, vN) + framesOn(vW, vN) * .52 * on * uLight * body.x;

    #ifdef GROUND_FACE
    // paint on the floor
    float mark = texture2D(tMarks, (vW.xz - uSheet.xy) / uSheet.zw).r * step(vM, 4.5);
    base = mix(base, mix(vec3(.62), normalize(ink + .001) * .8, .45), mark * smoothstep(.34, .52, texture2D(tC, p * .24).r) * .75);
    #endif

    vec3 eye = normalize(cameraPosition - vW);
    float tank = inTank(vW), deep = uWater - vW.y, under = tank * step(0., deep), damp = 0.;
    if (tank > .5) {
      if (under > .5) {
        // the lamps and the daylight lose their red first
        E *= mix(vec3(1.), exp(-deep * vec3(.34, .10, .06)), .8);
        float net = caustic(vW, deep);
        E += fromAbove(deep) * (.30 + net) * (.26 + .74 * max(vN.y, 0.)) * 1.25 * body.x + poolLight(vW, vN) * (.70 + .30 * min(net, 3.)) * body.x;
        tone = mix(tone, .62, .15);
      } else {
        // wet for a while after the water has gone, and light from the waves on the walls and the ceiling
        damp = smoothstep(.10, -.12, vW.y - uDamp + (c - .6) * .9);
        tone *= 1. - .45 * damp;
        vec3 on_ = a.y > .5 ? vW : vec3((vW.x + vW.z) * 1.1, 0., vW.y * .9);
        E += (uSky * .010 + ink * .22 + vec3(.002, .004, .006)) * min(caustic(on_ * .62, 6.8), 2.4) * exp(deep * .42) * (.30 + .30 * uStirred);
      }
    }
    vec3 col = base * tone * E;
    // each pixel of the room flashes as it appears
    if (early > .5 && uWave > 0.) {
      vec3 g = abs(fract(vW * 4.5 + .013) - .5);
      float tile = smoothstep(.5, .44, a.x > .5 ? max(g.y, g.z) : a.y > .5 ? max(g.x, g.z) : max(g.x, g.y));
      float burn = gone > 0. ? exp(-gone * 1.55)
        : exp(gone * 1.3) * .55 * step(.80, hash(floor(vW.xy * 4.5 + .013) + floor(vW.z * 4.5 + .013) * 7.7 + floor(uT * 18.)));
      col += mix(vec3(.46, .72, 1.), ink * 4., .25) * burn * (.35 + .65 * tile) * (.55 + .9 * cell(vW)) * 1.25;
    }

    #ifdef GROUND_FACE
    vec4 T = uTrays[0];
    for (int i = 1; i < 9; i++) if (uTrays[i].w > .5 && distance(vW.xz, uTrays[i].xy) < 5.) T = uTrays[i];
    vec2 q = vW.xz - T.xy;
    float cs = cos(T.z), sn = sin(T.z);
    q = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
    float tray = T.w < 1.5 ? step(max(abs(q.x), abs(q.y)), 2.8) : step(length(q), 3.43), pool = step(6.5, vM), ink_ = max(tray, pool);
    vec2 f = vW.xz;
    float pud = smoothstep(.49, .64, texture2D(tC, f * .031 + .11).r * .72 + texture2D(tC, f * .12).r * .28);
    // what got out of the flooded room, and runs over the floor in front of its two doors
    vec2 west = vec2(${(TANK.x0 - 0.6).toFixed(2)} - vW.x, max(abs(vW.z + 16.8) - 3.1, 0.)), south = vec2(vW.z - ${(TANK.z1 + 0.6).toFixed(2)}, max(abs(vW.x - 28.1) - 2., 0.));
    float rough = texture2D(tC, f * .16).r - .6, run = max(uSpill.y * smoothstep(.12, -.10, length(max(west, 0.)) / max(uSpill.x, .01) - 1. + rough * 1.6) * step(-.5, west.x),
      uSpill.w * smoothstep(.12, -.10, length(max(south, 0.)) / max(uSpill.z, .01) - 1. + rough * 1.6) * step(-.5, south.x)) * step(.02, uSpill.y + uSpill.w);
    float wet = max(max(pud, ink_), max(damp, run)) * (1. - under), up = max(eye.y, 0.), fr = mix(.035, 1., pow(clamp(1. - up, 0., 1.), 4.5));
    vec2 bend = (vec2(texture2D(tC, f * .5).r, texture2D(tC, f * .5 + .5).r) - .6) * mix(.045, .006, wet);
    if (run > .01) bend += (texture2D(tWaves, f * .31 + vec2(0., uT * .02)).xy + texture2D(tWaves, f.yx * .47).xy) * .010 * run;
    float ring = 0.;
    // ripples where pixels land in the ink
    if (ink_ > .5 && fogAmt(vW) < .6) {
      vec2 o0 = pool > .5 ? floor(f / 5.) * 5. + 2.5 : vec2(0.), r0 = pool > .5 ? f - o0 : q;
      for (int i = 0; i < 6; i++) {
        float k = float(i) + hash(o0), t = uT * .42 + k * .143, age = fract(t);
        vec2 o = (vec2(hash(vec2(k, floor(t))), hash(vec2(floor(t), k + 7.))) - .5) * 4.4, d = r0 - o;
        float r = length(d), z = sin((r - age * 1.9) * 26.) * exp(-sq((r - age * 1.9) / .13)) * exp(-age * 3.2) * (1. - .75 * pool);
        bend += d / (r + .01) * z * .030;
        ring += z;
      }
      if (uHit > 0. && uHit < 3. && T.w == uTrays[0].w && T.x == uTrays[0].x) {
        float r = length(q), z = sin((r - uHit * 3.4) * 13.) * exp(-sq((r - uHit * 3.4) / .75)) * exp(-uHit * 1.1);
        bend += q / (r + .01) * z * .10;
        ring += z * 5.;
      }
      bend += vec2(sin(f.y * 5. + uT * .8), sin(f.x * 6. - uT * .7)) * .0012;
    }
    // and where the visitor sets his feet down on wet ground
    for (int i = 0; i < 4; i++) {
      if (uSteps[i].z > 1.3) continue;
      vec2 d = f - uSteps[i].xy;
      float r = length(d), at = .06 + uSteps[i].z * .95,
        z = sin((r - at) * 42.) * exp(-sq((r - at) / .085)) * exp(-uSteps[i].z * 3.4) * uSteps[i].w * smoothstep(.15, .9, wet);
      bend += d / (r + .01) * z * .030;
      ring += z * .35;
    }
    vec2 uv = vR.xy / vR.w;
    float lod = mix(2.4, ink_ > .5 ? 0. : .6, wet), wide = mix(.016, ink_ > .5 ? .0008 : .0035, wet),
      right = exp(-abs(vW.y - uMirror) * 2.4);
    vec3 R = vec3(0.);
    // rough floors smear reflections vertically
    for (int i = 0; i < 6; i++) {
      float k = float(i) - 2.5;
      R += textureLod(tR, uv + bend + vec2(k * .35 * wide * (mod(float(i), 2.) * 2. - 1.), k * wide), lod).rgb / 6.;
    }
    col *= mix(1., ink_ > .5 ? .10 : .42, wet);
    col += R * clamp(fr * mix(1.1, ink_ > .5 ? 3.4 : 2.6, wet) + ink_ * .16, 0., .92) * mix(.55, 1., on) * right * (1. - under) + ink * max(ring, 0.) * .16;
    // the dark before the room: a floor of halftone dots, with slow rings running out from the ink
    if (uVoid > .002) {
      float far = length(f), px = (fwidth(f.x) + fwidth(f.y)) / .22,
        cloud = smoothstep(.50, .70, texture2D(tC, f * .013 + vec2(uT * .0035, -uT * .002)).r);
      float light = (.05 + .95 * cloud) * (.30 + .70 * sq(.5 + .5 * sin(far * 1.7 - uRip))) * smoothstep(13., 3., far)
        + uHold * 1.1 * exp(-sq((far - 4.6) / 1.5));
      float shock = uHit < 0. ? 0. : exp(-sq((far - uHit * 11.) / 1.1)) * exp(-uHit * .9) * 2.6
        + exp(-sq((far - uHit * 6.) / 1.6)) * exp(-uHit * 1.6) * .9;
      float s = clamp(light + shock, 0., 1.), size = .07 + .36 * sqrt(s), d = length(fract(f / .22) - .5), w = clamp(px * .8, .03, .6);
      float dots = mix(smoothstep(size + w, size - w, d), 3.1 * size * size, smoothstep(.35, .9, px));
      col += vec3(.50, .62, .86) * dots * (light * .20 + shock * .95) * uVoid * (1. - on) * (1. - tray) * step(-.01, vW.y);
    }
    #endif
    vec2 way = dive(vW);
    float air = 1.;
    if (way.y > way.x) {
      float far = distance(vW, cameraPosition), metres = way.y - way.x;
      col = col * dimmed(metres) + waterGlow(-eye, way);
      if (uDive > .5) col += (uSky * .10 + uInks[4] * .9 + vec3(.02, .03, .035)) * vec3(.45, .85, 1.) * shafts(-eye, way) * .028;
      air = 1. - clamp(metres / far * 1.2, 0., 1.);
    }
    gl_FragColor = vec4(mix(col, fogCol(vW) * on, fogAmt(vW) * air), 1.);
  }
`;

export function buildBuilding(scene, renderer, { floor, sky, lamps, glow, concrete, paint, marks, frames }) {
  concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping;
  concrete.generateMipmaps = true;
  concrete.minFilter = THREE.LinearMipmapLinearFilter;
  concrete.anisotropy = 8;
  concrete.needsUpdate = true;
  const mirror = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const own = {
    tS: { value: sky },
    tL: { value: lamps },
    tG: { value: glow },
    tC: { value: concrete },
    tR: { value: mirror.texture },
    tPaint: { value: paint },
    tMarks: { value: marks },
    uMax: { value: vec3(...floor.max) },
    uRM: { value: new THREE.Matrix4() },
    uMirror: { value: 0 },
    uTrays: { value: TRAYS },
    uSheet: { value: new THREE.Vector4(-35.35, -23.3, 70.7, 50) },
  };
  /* one for the ground and one for the rest of every room, because each room has its own doors */
  const material = ({ ground, room }) =>
    new THREE.ShaderMaterial({
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      defines: { MOST: frames.most, OFF, GAP, ...(ground ? { GROUND_FACE: 1 } : {}) },
      uniforms: { ...uniforms, ...own, ...frames.sets[room] },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
  const grounds = [];
  for (const part of buildFaces(floor)) {
    const m = new THREE.Mesh(part.geometry, material(part));
    m.name = `${rooms[part.room].id}${part.ground ? ' ground' : ''}`;
    if (part.ground) grounds.push(m);
    scene.add(m);
  }

  buildLamps(scene, floor);
  buildHeads(scene);
  buildEdges(scene, floor);

  /* the reflection: draw everything again from a camera mirrored under a level surface */
  const mcam = new THREE.PerspectiveCamera();
  const at = vec3();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const corner = new THREE.Vector4();
  const scale = touch ? 0.3 : 0.42;
  return {
    mirror,
    own,
    dust: dustSize,
    grounds,
    scale,
    resize: (w, h) => mirror.setSize(Math.ceil(w * scale), Math.ceil(h * scale)),
    /*
      level          height of the surface
      hide           things that must not show in it
      before, after  hooks around the drawing
      below          true to see the underside of a water surface, from under water
    */
    reflect(camera, level, hide, before, after, below = false) {
      mcam.position.copy(camera.position).setY(2 * level - camera.position.y);
      camera.getWorldDirection(at);
      at.setY(-at.y).add(mcam.position);
      mcam.up.set(0, -1, 0);
      mcam.lookAt(at);
      mcam.updateMatrixWorld();
      mcam.projectionMatrix.copy(camera.projectionMatrix);
      own.uMirror.value = level;
      own.uRM.value
        .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(mcam.projectionMatrix)
        .multiply(mcam.matrixWorldInverse);

      /* cut off everything below the surface, by tilting the near plane of the camera onto it (Lengyel) */
      const up = below ? -1 : 1;
      plane.set(at.set(0, up, 0), -level * up + 0.01).applyMatrix4(mcam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const e = mcam.projectionMatrix.elements;
      corner.set(
        (Math.sign(clip.x) + e[8]) / e[0],
        (Math.sign(clip.y) + e[9]) / e[5],
        -1,
        (1 + e[10]) / e[14],
      );
      clip.multiplyScalar(2 / clip.dot(corner));
      e[2] = clip.x;
      e[6] = clip.y;
      e[10] = clip.z + 1;
      e[14] = clip.w;
      mcam.projectionMatrixInverse.copy(mcam.projectionMatrix).invert();

      const seen = hide.map((o) => o.visible);
      hide.forEach((o) => {
        o.visible = false;
      });
      before?.();
      own.tR.value = null; // nothing may look into the mirror while it is being drawn
      renderer.setRenderTarget(mirror);
      renderer.clear();
      renderer.render(scene, mcam);
      renderer.setRenderTarget(null);
      own.tR.value = mirror.texture;
      after?.();
      hide.forEach((o, i) => {
        o.visible = seen[i];
      });
    },
  };
}

/* the lamps, windows and skylights you can see. Their light is already in the lightmaps */
function buildLamps(scene, floor) {
  const P = [];
  const K = [];
  const S = [];
  const I = [];
  for (const [ox, oy, oz, ux, uy, uz, vx, vy, vz, , group] of floor.lamps) {
    const first = P.length / 3;
    const flat = Math.abs(uy) + Math.abs(vy) < 1e-6; // a skylight, when it belongs to the sky
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      P.push(ox + a * ux + b * vx, oy + a * uy + b * vy, oz + a * uz + b * vz);
      S.push(a * Math.hypot(ux, uy, uz), b * Math.hypot(vx, vy, vz));
      K.push(group === 1 ? 0 : flat ? 1 : 2);
    }
    I.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const g = new THREE.BufferGeometry();
  attr(g, 'position', P, 3);
  attr(g, 'st', S, 2);
  attr(g, 'kind', K, 1);
  g.setIndex(I);
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec2 st;
        attribute float kind;
        varying vec2 s;
        varying vec3 w;
        flat varying float k;
        void main() {
          s = st;
          k = kind;
          w = position;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        varying vec2 s;
        varying vec3 w;
        flat varying float k;
        void main() {
          vec3 c = k < .5 ? uLamp * 1.12 * blackout(w) : k < 1.5 ? uSky * .030
            : uSky * .074 * (.30 + .70 * smoothstep(0., 7., w.y)) * smoothstep(.02, .035, abs(fract(w.y / 1.3) - .5));
          gl_FragColor = vec4(throughWater(mix(c * lit(w) * uLight, fogCol(w), fogAmt(w) * .6), w), 1.);
        }
      `,
    }),
  );
  m.frustumCulled = false;
  scene.add(m);
}

/* print heads: a fine grid of nozzles over every stage but the first, where the robot does the work */
export const dustSize = { value: 10 };
function buildHeads(scene) {
  const P = [];
  const D = [];
  for (const { id, stage } of rooms) {
    if (['start', 'about', 'line'].includes(id)) continue;
    for (let i = 0; i < NOZZLES; i++) {
      for (let j = 0; j < NOZZLES; j++) {
        const x = (i - (NOZZLES - 1) / 2) * PITCH;
        const z = (j - (NOZZLES - 1) / 2) * PITCH;
        P.push(stage[0] + x, 6.53, stage[2] + z);
        D.push(i * NOZZLES + j, Math.hypot(x, z));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  attr(g, 'position', P, 3);
  attr(g, 'id', D, 2);
  const m = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSz: dustSize },
      ...additive,
      vertexShader:
        GLSL +
        /* glsl */ `
        attribute vec2 id;
        uniform float uSz;
        varying vec3 c;
        void main() {
          vec3 ink = inkAt(position.xz);
          float f = hash(vec2(id.x, 3.)), k = smoothstep(.35, 1., .5 + .5 * sin(uT * (1.5 + f * 4.) + f * 40.)), live = smoothstep(.02, .16, max(max(ink.r, ink.g), ink.b));
          vec3 t = f < .06 ? vec3(.02, .55, .95) : f < .12 ? vec3(.95, .06, .36) : f < .18 ? vec3(1., .7, .05)
            : mix(vec3(.55, .70, 1.), ink * 5., .45);
          c = t * (.05 + .85 * k) * smoothstep(0., .5, live * 3.2 - id.y) * lit(position);
          vec4 v = viewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(uSz * .011 / -v.z, 1.5, 7.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 c;
        void main() {
          gl_FragColor = vec4(c * smoothstep(.5, .15, length(gl_PointCoord - .5)), 1.);
        }
      `,
    }),
  );
  m.frustumCulled = false;
  scene.add(m);
}

/* the true edges of each box, joined into outlines so a light can run round them without stopping */
function buildEdges(scene, floor) {
  const rows = rooms.map(() => ({ P: [], D: [], E: [] }));
  const seen = new Set(floor.faces.map((f) => f[0]));
  const line = (a, b, from, length, id, closed, hero, room) => {
    const { P, D, E } = rows[room];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(1, Math.ceil(len / 1.2));
    for (let k = 0; k < n; k++) {
      for (const e of [k, k + 1]) {
        P.push(...a.map((v, j) => v + ((b[j] - v) * e) / n));
        D.push(from + (len * e) / n, length);
        E.push(id, closed, hero);
      }
    }
    return from + len;
  };
  const RING = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  floor.boxes.forEach(([cx, cz, hx, hz, y0, y1, yaw, , , , , bright, , room], i) => {
    if (!bright || !seen.has(i)) return;
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const low = [-hx, y0, -hz];
    const high = [hx, y1, hz];
    const d = high.map((v, j) => v - low[j]);
    const a = d.indexOf(Math.min(...d));
    const [u, v] = [(a + 1) % 3, (a + 2) % 3];
    const L = 2 * (d[u] + d[v]);
    const hero = bright === 2 ? 1 : 0;
    const at = (A, [X, Y]) => {
      const q = [0, 0, 0];
      q[a] = A ? high[a] : low[a];
      q[u] = X ? high[u] : low[u];
      q[v] = Y ? high[v] : low[v];
      return [cx + q[0] * c + q[2] * s, q[1], cz - q[0] * s + q[2] * c];
    };
    for (const A of [0, 1]) {
      const id = Math.random();
      let along = 0;
      RING.forEach((k, j) => {
        along = line(at(A, k), at(A, RING[(j + 1) % 4]), along, L, id, 1, hero, room);
      });
    }
    for (const k of RING) line(at(0, k), at(1, k), 0, d[a], Math.random(), 0, hero, room);
  });
  for (const [bright, ...flat] of floor.lines) {
    const points = Array.from({ length: flat.length / 3 }, (_, i) => flat.slice(i * 3, i * 3 + 3));
    const step = points.slice(1).map((p, i) => Math.hypot(...p.map((v, k) => v - points[i][k])));
    const L = step.reduce((a, b) => a + b, 0);
    const closed = Math.hypot(...points[0].map((v, k) => v - points.at(-1)[k])) < 0.01 ? 1 : 0;
    const id = Math.random();
    let along = 0;
    for (let i = 1; i < points.length; i++) {
      along = line(
        points[i - 1],
        points[i],
        along,
        L,
        id,
        closed,
        bright === 2 ? 1 : 0,
        roomAt(points[i][0], points[i][2]),
      );
    }
  }
  for (const [x, z] of [
    [0, 0],
    [-0.66, 0.5],
    [0.83, -0.33],
  ]) {
    line([x, 10.5, z], [x, 0.05, z], 0, 10.45, Math.random(), 0, -1, 0); // ink threads: only their running light shows
  }

  const material = new THREE.ShaderMaterial({
    uniforms,
    ...additive,
    vertexShader: /* glsl */ `
      attribute vec2 run;
      attribute vec3 edge;
      varying vec2 r;
      varying vec3 e, w;
      void main() {
        r = run;
        e = edge;
        w = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader:
      GLSL +
      /* glsl */ `
      varying vec2 r;
      varying vec3 e, w;
      void main() {
        float d = reach(w), front = exp(-sq((d - uWave) / 1.3)) * step(0., uWave) * 1.1
          + exp(-sq((length(w - uPulseAt) - uPulse) / 1.6)) * .80 * smoothstep(34., 12., uPulse),
          dash = .40 + .60 * step(.42, hash(floor((w.xy + w.z) * 1.9)));
        float L = r.y, closed = step(.5, e.y), speed = 1.1 + 1.7 * fract(e.x * 7.7), tail = min(3.6, L * .42 + .5),
          lane = mix(L + tail + 1.5 + 5. * fract(e.x * 3.3), L / max(1., floor(L / 12.)), closed);
        // distance behind the running light
        float t = uT * speed + e.x * 97., gap = closed > .5 ? mod(t - r.x, lane) : mod(t, lane) - r.x;
        float run = gap < 0. ? 0. : smoothstep(0., .45, gap) * pow(max(1. - gap / tail, 0.), 1.4) * step(.16, fract(e.x * 5.1));
        float hero = max(e.z, 0.), k = (front * dash * step(0., e.z) + (.009 + hero * .075 + run * (.21 + .16 * hero)) * step(d, uWave)) * uWire;
        // the blueprint: the pool draws itself while you hold, the rest runs out from the splash
        if (uVoid > .002) {
          float near = step(length(w.xz), 5.), mine = near * step(.01, hero) * step(r.x, uHold * 1.03 * L) * step(.004, uHold),
            pen = near * step(.01, hero) * exp(-sq((r.x / L - uHold * 1.03) * 9.)) * step(.004, uHold) * step(uHit, 0.);
          float edge = uDraw - d - fract(e.x * 13.7) * 1.8, drawn = step(0., edge) * step(0., uHit),
            dots = step(.36, fract(r.x * 3.4 + e.x * 9.));
          k = max(k, max(mine * (.10 + .16 * uHold) + pen * .55, drawn * (.10 + 1.25 * exp(-max(edge, 0.) * .75))) * dots * step(-.5, e.z)
            * smoothstep(1.2, 0., uWave - d));
        }
        // in the dark room the lines are all that is left
        float dark = uDark * inRound(w);
        k *= 1. - .45 * dark;
        vec3 ink = inkAt(w.xz);
        gl_FragColor = vec4(mix(vec3(.58, .76, 1.), ink * 5., .20 + .45 * hero) * k * (1. - fogAmt(w)) * veil(w), 1.);
      }
    `,
  });
  rows.forEach(({ P, D, E }) => {
    if (!P.length) return;
    const g = new THREE.BufferGeometry();
    attr(g, 'position', P, 3);
    attr(g, 'run', D, 2);
    attr(g, 'edge', E, 3);
    g.computeBoundingSphere();
    scene.add(new THREE.LineSegments(g, material));
  });
}
