// GPU particle simulation: every bead keeps its own position, speed and heat in textures, updated on the graphics card each frame.
// The beads stand together as a sculpture in one room, then fly to the next one through the doors.
import * as THREE from 'three';
import { still, touch } from '../device.js';
import { SWAY, towards, turnBy } from '../facing.js';
import { STOPS } from '../flight.js';
import { HALF } from './fluid.js';
import { GLSL, NOZZLES, PITCH, airPlane, smooth, uniforms, vec3 } from './shared.js';
import { COUNT, SIDE, randoms, ready } from './shapes.js';

export const SWEEPS = 6; // the robot goes across this often to print the first sculpture
const UP = vec3(0, 1, 0);
const SIZE = `vec2(${(HALF[0] * 2).toFixed(2)}, ${(HALF[1] * 2).toFixed(2)})`;

/* where each bead belongs: every sculpture's own movement */
export const MOTION = /* glsl */ `
  uniform vec3 uNozzle, uNozzleTo, uRoute[${STOPS}];
  uniform vec2 uAcross;
  uniform float uFlood;
  const float TAU = 6.2831853, SWAY = ${SWAY};
  mat2 rot(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
  }
  vec3 wavy(vec3 p, float t) {
    return vec3(sin(p.y * 1.7 + t * .5) + sin(p.z * 2.9 - t * .3),
      sin(p.z * 1.9 + t * .4) + sin(p.x * 3.1 + t * .35),
      sin(p.x * 1.6 - t * .45) + sin(p.y * 2.7 + t * .3));
  }
  // curl noise: swirls without clumping
  vec3 curl(vec3 p, float t) {
    const float e = .1;
    vec3 x = wavy(p + vec3(e, 0, 0), t) - wavy(p - vec3(e, 0, 0), t),
      y = wavy(p + vec3(0, e, 0), t) - wavy(p - vec3(0, e, 0), t),
      z = wavy(p + vec3(0, 0, e), t) - wavy(p - vec3(0, 0, e), t);
    return vec3(y.z - z.y, z.x - x.z, x.y - y.x) / (2. * e) * .16;
  }
  // a torus in four dimensions, always turning itself inside out
  vec3 knot(vec2 q, float t) {
    vec4 x = vec4(cos(q.x), sin(q.x), cos(q.y), sin(q.y)) * .70711;
    x.xw = rot(t * .36) * x.xw;
    x.yz = rot(t * .22) * x.yz;
    return x.xyz * 1.66 / (1.30 - x.w);
  }
  vec3 trefoil(float s) {
    return vec3(sin(s) + 2. * sin(2. * s), cos(s) - 2. * cos(2. * s), -1.15 * sin(3. * s)) * .70;
  }
  // the band rolls around the line of the knot, three half turns to a lap
  vec3 band(float s, float v, float t) {
    const float e = .03;
    vec3 a = trefoil(s - e), b = trefoil(s), c = trefoil(s + e), T = normalize(c - a),
      B = normalize(cross(c - b, b - a)), N = cross(B, T);
    float k = s * 1.5 + t * .50;
    return b + (cos(k) * N + sin(k) * B) * v;
  }
  /* beads that are not printed yet follow a script. w = how bright */
  // while you hold: ink spirals up from the pool into the drop
  vec4 rise(vec4 R, float t, float held, float top) {
    // five threads that twist together
    float h = fract(R.y + t * (.20 + .34 * R.x)), lane = floor(R.z * 5.),
      r = mix(2.4 * (.35 + .65 * R.w), .05, pow(h, .42)),
      a = (lane + (R.x - .5) * .55 * (1. - h)) * TAU / 5. + h * 7.5 + t * .9,
      on = step(fract(R.w * 7.31), .055);
    return vec4(cos(a) * r, .1 + (top - .1) * h * h, sin(a) * r,
      on * held * smoothstep(0., .15, h) * (.35 + .65 * h));
  }
  // when it lands: a crown, loose drops, and a jet from the middle
  vec4 crown(vec4 R, float s) {
    float a = R.z * TAU, spike = pow(.5 + .5 * cos(a * 11. + .8 * sin(a * 3.)), 4.), h = R.y,
      fade = exp(-s * .6), g = 4.9 * s * s;
    // the sheet: thin, bright at the rim, tearing open as it rises
    if (R.w < .46) {
      float r = .30 + 2.3 * (1. - exp(-s * 1.8)), y = ((3.7 + 2.5 * spike) * s - g) * h,
        hole = sin(a * 17. + h * 6.) * sin(h * 13. - a * 5. + 2.) - 1.05 + s * 1.5 * h;
      r *= mix(.78, 1.18, h * h);
      r += spike * h * h * h * .34 + (R.x - .5) * .035;
      return vec4(cos(a) * r, y, sin(a) * r,
        fade * (.10 + .30 * h + .60 * pow(h, 9.)) * step(.02, y) * step(hole, 0.));
    }
    // drops torn off the points of the crown
    if (R.w < .60) {
      float n = floor(R.z * 46.),
        b = (floor(fract(n * .618) * 11.) + .5 * (fract(n * .37) - .5)) * TAU / 11.,
        v = 3.2 + 3.6 * fract(n * .731), o = 1.1 + 2.2 * fract(n * .457), q = max(s - .10, 0.),
        size = .030 + .055 * fract(n * .913);
      vec3 c = vec3(cos(b) * (.55 + o * q), .25 + v * q - 4.9 * q * q, sin(b) * (.55 + o * q));
      float u = R.x * 2. - 1., w = sqrt(1. - u * u), k = h * TAU * 3.;
      return vec4(c + vec3(cos(k) * w, u, sin(k) * w) * size,
        fade * 1.1 * step(.10, s) * step(.03, c.y));
    }
    // rings on the ink
    if (R.w < .80) {
      float ring = floor(R.x * 3.), r = s * (4.2 - ring * 1.15) + (h - .5) * .20,
        y = .06 + .10 * exp(-s * 2.) * cos((h - .5) * 3.1);
      return vec4(cos(a) * r, y, sin(a) * r, .55 * exp(-s * 1.9) * step(r, 2.8));
    }
    // the jet
    float u = max(s - .38, 0.), top = 7.7 * u - 4.9 * u * u, y = top * h,
      r = (.03 + .10 * R.x) * (1.25 - .8 * h) * (1. + .45 * sin(h * 30. - s * 10.) * h);
    return vec4(cos(a) * r, y, sin(a) * r, (.20 + .80 * h * h) * step(.02, y));
  }
  vec4 script(vec4 R, float t, float held, float top, float s) {
    if (s < 0.) return rise(R, t, held, top);
    if (s < 1.96) return crown(R, s);
    // then hidden in the nozzle of the robot
    return vec4(uNozzle, 0.);
  }
  // the robot prints in sweeps, like the carriage of a printer: from the bottom up, there and back
  float turnToPrint(vec3 p, vec4 R) {
    float layer = clamp((p.y - .75) / 5.3, 0., .999) * ${SWEEPS.toFixed(1)} + (R.w - .5) * .22, k = max(floor(layer), 0.),
      across = clamp(dot(p.xz, uAcross) / 5.6 + .5, 0., 1.);
    return (k + mix(across, 1. - across, mod(k, 2.))) / ${SWEEPS.toFixed(1)} + R.x * .03;
  }
  vec3 pose(vec4 q, inout vec3 n, float stop, float t) {
    vec3 p = q.xyz;
    float k = q.w, turn = 0.;
    // n also carries how much to grow the bead
    if (stop < .5) {
      vec3 c = knot(q.xy, t), du = knot(q.xy + vec2(.02, 0.), t) - c,
        dv = knot(q.xy + vec2(0., .02), t) - c, m = normalize(cross(du, dv) + 1e-9);
      n = m * clamp(length(du) / .031, .72, 1.75);
      return c + m * q.z * .035 + vec3(0., 3.45, 0.);
    }
    // one knotted band that never stops turning over itself
    if (stop > 6.5) {
      vec3 c = band(q.x, q.y, t),
        m = normalize(cross(band(q.x + .02, q.y, t) - c, band(q.x, q.y + .02, t) - c) + 1e-9);
      mat2 spin = rot(t * .11);
      c.xy = spin * c.xy;
      m.xy = spin * m.xy;
      n = m;
      p = c + m * q.z * .032 + vec3(0., 3.68, 0.);
      turn = sin(t * .30);
    }
    else if (stop > 5.5) {
      p.z += sin(p.x * 1.3 + t * .9) * .06;
      turn = sin(t * .5);
    }
    else if (stop < 1.5) {
      float a = sin(t * .8) * .13;
      turn = sin(t * .31);
      if (k > .5 && k < 1.5) {
        p.xy = rot(a) * (p.xy - vec2(0., 4.5)) + vec2(0., 4.5);
        n.xy = rot(a) * n.xy;
      } else if (k > 1.5) {
        float s = k < 2.5 ? -1. : 1.;
        p.xy += rot(a) * vec2(s * 1.95, 0.) - vec2(s * 1.95, 0.);
      }
    }
    else if (stop < 2.5) {
      turn = sin(t * .25);
      if (k > .5 && k < 3.5) {
        p.y += sin(t * 1.15 + k * 2.1) * .07;
        p.z += sin(t * .8 + k) * .05;
      }
    }
    else if (stop < 3.5) {
      turn = sin(t * .27);
      float s1 = p.x * 2.1 + t * 1.5, s2 = p.z * 2.8 - t * 1.15 + p.x,
        w = .24 + .24 * sin(t * .35) + sin(s1) * .055 + sin(s2) * .045;
      if (k > 1.5) p.y = .8 + (p.y - .8) * (.75 + w) / .75;
      else if (k > .5) {
        p.y += w;
        n = normalize(vec3(-cos(s1) * .1155 - cos(s2) * .045, .30, -cos(s2) * .126));
      } else {
        // it rides the waves
        p.y += sin(t * .9) * (.03 + .05 * uFlood);
        p.xy = rot(sin(t * .7) * (.018 + .035 * uFlood)) * (p.xy - vec2(0., 1.6)) + vec2(0., 1.6);
        p.zy = rot(sin(t * .53 + 1.) * .045 * uFlood) * (p.zy - vec2(0., 1.6)) + vec2(0., 1.6);
      }
      // once there is real water, the beads that stood for it become a ring of eddies round the car
      if (k > .5 && uFlood > .001) {
        float h = fract(sin(dot(q.xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453), g = fract(h * 91.7),
          a = h * TAU + t * (.34 + .10 * g), b = g * TAU * 5. + t * (1.1 + .9 * h) + a * 3., r = .20 + .56 * sqrt(fract(h * 37.3));
        vec3 eddy = vec3((2.24 + r * cos(b)) * cos(a), .62 + r * sin(b) * .95, (2.24 + r * cos(b)) * sin(a));
        p = mix(p, eddy, uFlood);
        n = mix(n, normalize(n) * (.45 + .5 * g), uFlood);
      }
    }
    else if (stop < 4.5) {
      turn = sin(t * .24);
      if (k > .5) p.y += abs(sin(t * 1.7)) * .28;
    }
    else turn = sin(t * .28);
    // it faces you, see onStage, and only sways a little by itself
    p.xz = rot(turn * SWAY) * p.xz;
    n.xz = rot(turn * SWAY) * n.xz;
    p.y -= .3;
    return p;
  }
  // put a sculpture on its stage. w = the way it faces
  vec3 onStage(vec3 p, vec4 stage) {
    p.xz = rot(stage.w) * p.xz;
    return p + stage.xyz;
  }
  // a smooth line through the points of the route
  vec3 route(float s) {
    float x = clamp(s, 0., 1.) * ${(STOPS - 1).toFixed(1)}, i = min(floor(x), ${(STOPS - 2).toFixed(1)}), f = x - i;
    int k = int(i);
    vec3 a = uRoute[max(k - 1, 0)], b = uRoute[k], c = uRoute[k + 1], d = uRoute[min(k + 2, ${STOPS - 1})];
    return .5 * (2. * b + (c - a) * f + (2. * a - 5. * b + 4. * c - d) * f * f + (3. * b - a - 3. * c + d) * f * f * f);
  }
  // all beads together as one drop
  vec3 droplet(vec4 R, float y) {
    float u = R.x * 2. - 1., a = R.z * TAU, r = .50 * pow(R.y, .3333), w = sqrt(1. - u * u);
    vec3 p = vec3(cos(a) * w, u, sin(a) * w) * r;
    if (p.y > 0.) p *= vec3(1. - 1.35 * p.y, 1.7, 1. - 1.35 * p.y);
    return p + vec3(0., y, 0.);
  }
  // on the way: x runs from 0 to 1
  vec3 flight(vec3 from, vec3 to, float x, vec4 R, float t) {
    float s = x * x * (3. - 2. * x);
    vec3 c = route(s), dir = normalize(route(s + .02) - route(s - .02) + 1e-5),
      side = normalize(cross(dir, vec3(0., 1., 0.)) + 1e-5), up = cross(side, dir);
    // several strands that wind around each other
    float strand = floor(R.w * 5.), a = strand * TAU / 5. + s * 8. + t * .6, b = R.w * 5. * TAU + t * 1.7;
    vec3 lane = (side * cos(a) * 1.05 + up * sin(a) * .55) * .72 + (side * cos(b) + up * sin(b)) * .34 * sqrt(R.y);
    lane += curl(c * .30 + R.xyz * .8, t) * .42;
    return mix(mix(from, c + lane, smoothstep(0., .30, x)), to, smoothstep(.74, 1., x));
  }
`;

export function buildParticles(scene, renderer) {
  const type = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType,
    first = ready(0),
    here = { value: new THREE.Vector4() },
    rnd = { value: randoms() };
  const store = () =>
    new THREE.WebGLRenderTarget(SIDE, SIDE, {
      count: 3,
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: false,
    });
  let now = store(),
    next = store(); // three textures each: position + heat, speed + formed, normal + ink blend
  const tex = {
    tA: { value: first.p },
    tB: { value: first.p },
    tNA: { value: first.n },
    tNB: { value: first.n },
  };

  /* the simulation step */
  const s = {
    ...tex,
    tRnd: rnd,
    tPos: { value: null },
    tVel: { value: null },
    tFlow: { value: null },
    uT: uniforms.uT,
    ...airPlane,
    uDt: { value: 0.016 },
    uInit: { value: 1 },
    uSnap: { value: still ? 1 : 0 },
    uForm: { value: 0 },
    uSince: { value: 99 },
    uStopA: { value: 0 },
    uStopB: { value: 0 },
    uNoise: { value: 1 },
    uFluid: { value: 1 },
    uHold: uniforms.uHold,
    uHit: uniforms.uHit,
    uDropY: uniforms.uDropY,
    uPrint: uniforms.uPrint,
    /* the stages it leaves and arrives at: x, floor, z, and the way the sculpture faces */
    uStageA: { value: new THREE.Vector4() },
    uStageB: here,
    uTurned: { value: new THREE.Vector2() }, // how far both have turned since the last frame
    /* the invisible boxes around them, which can stand at another angle */
    uBoxA: { value: new THREE.Vector4() },
    uBoxB: { value: new THREE.Vector4() },
    uRoute: { value: Array.from({ length: STOPS }, () => vec3()) },
    uLong: { value: 0 }, // seconds on the way
    uSpread: { value: 1 }, // how long it takes until the last one sets off
    uHurry: { value: 0 }, // 1 when somebody is waiting for them
    tFrom: { value: null }, // where each bead was when they were called
    uGather: { value: 0 }, // 1 while the beads come together as a drop
    uDropV: { value: 0 }, // its speed
    uWalker: { value: new THREE.Vector4(0, 0, 0, 0) }, // someone walking through the beads, and how much they give way
    uJump: { value: 0 }, // 1 if they all start at the beginning of the route
    uFlood: { value: 0 }, // 1 when the car floats in deep water
    /* the robot */
    uNozzle: { value: vec3(0, 6, 0) },
    uNozzleTo: { value: vec3(0, -1, 0) },
    uAcross: { value: new THREE.Vector2(1, 0) }, // the direction it sweeps in
    uSpray: { value: 0 },
  };
  const world = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: s,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader: /* glsl */ `
      void main() {
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
      fragmentShader:
        /* glsl */ `
      layout(location = 0) out vec4 oPos;
      layout(location = 1) out vec4 oVel;
      layout(location = 2) out vec4 oNrm;
      uniform sampler2D tPos, tVel, tRnd, tA, tB, tNA, tNB, tFlow, tFrom;
      uniform float uT, uDt, uInit, uSnap, uForm, uSince, uStopA, uStopB, uNoise, uFluid, uHold, uHit,
        uDropY, uPrint, uLong, uSpread, uHurry, uJump, uSpray, uGather, uDropV;
      uniform vec2 uTurned;
      uniform vec3 uRt, uUp;
      uniform vec4 uStageA, uStageB, uBoxA, uBoxB, uWalker;
      float sq(float x) {
        return x * x;
      }
    ` +
        MOTION +
        /* glsl */ `
        // lettering holds its shape better
        float grip(float stop) {
          return stop > 5.5 && stop < 6.5 ? .40 : .8;
        }
        void main() {
          ivec2 id = ivec2(gl_FragCoord.xy);
          vec4 P = texelFetch(tPos, id, 0), S = texelFetch(tVel, id, 0), R = texelFetch(tRnd, id, 0),
            qa = texelFetch(tA, id, 0), qb = texelFetch(tB, id, 0);
          vec3 p = P.xyz, v = S.xyz;
          float heat = P.w, formed = S.w;
          // the change sweeps across the sculpture, and stretches out over a long way
          float sweep = clamp(.5 - (uStopA < .5 ? cos(qa.x) * 1.8 : uStopA > 6.5 ? trefoil(qa.x).x : qa.x) * .2, 0., 1.),
            delay = (.46 * sweep + .24 * R.x + step(.01, uLong) * .50 * R.w) * uSpread;
          bool gone = uSince > delay;
          float stop = gone ? uStopB : uStopA;
          vec4 q = gone ? qb : qa, box = gone ? uBoxB : uBoxA;
          vec3 n = gone ? texelFetch(tNB, id, 0).xyz : texelFetch(tNA, id, 0).xyz, n2 = n;
          vec3 goal = pose(q, n, stop, uT), was = pose(q, n2, stop, uT - uDt), still_ = goal;
          vec4 stage = gone ? uStageB : uStageA;
          goal = onStage(goal, stage);
          was = onStage(was, stage);
          n.xz = rot(stage.w) * n.xz;
          if (uGather > .5 && gone) {
            goal = droplet(R, uDropY);
            was = droplet(R, uDropY - uDropV * uDt);
          }
          // on the way through the doors
          float way = gone && uLong > .01 ? (uSince - delay) / uLong : 1., flying = step(way, .9999);
          vec3 from = texelFetch(tFrom, id, 0).xyz;
          if (flying > .5) {
            was = flight(from, was, max(way - uDt / uLong, 0.), R, uT - uDt);
            goal = flight(from, goal, way, R, uT);
          }
          bool around = uJump > .5 && !gone; // still waiting around the corner
          if (around) goal = was = from;
          if (uJump > .5 && uSince < uDt * 1.5) {
            p = from;
            v = vec3(0.);
          }
          // not printed yet
          still_.xz = rot(stage.w) * still_.xz;
          float waiting = step(uForm, .002 + .97 * turnToPrint(still_, R)) * step(formed, .0005) * (1. - uGather);
          vec4 plan = vec4(0.);
          if (waiting > .5) {
            plan = script(R, uT, uHold, uDropY, uHit);
            goal = was = plan.xyz;
          }
          // the sculpture turns towards the visitor, and carries its beads along
          if (flying < .5 && waiting < .5 && !around) {
            mat2 by = rot(gone ? uTurned.y : uTurned.x);
            p.xz = by * (p.xz - stage.xz) + stage.xz;
            v.xz = by * v.xz;
          }
          // how fast its place is moving
          vec3 pull = (goal - was) / max(uDt, .001);
          pull *= step(length(pull), mix(12., 120., flying));
          // a few float off the surface
          float drift = step(.93, R.z) * (1. - waiting) * step(q.w, 3.5) * (1. - flying);
          goal += drift * grip(stop)
            * (n * (.03 + .42 * sq(fract(R.z * 57.))) + curl(goal * .6 + R.xyz, uT) * .16);
          if (uInit > .5) {
            p = goal;
            v = vec3(0.);
            heat = 0.;
            formed = 0.;
          }
          // the robot keeps touching up: now and then a few beads come out of the nozzle again
          float again = fract(uT * .11 + R.x * 7.) - .11 * uDt;
          bool fresh = uSpray > .01 && !gone && again < 0. && fract(R.w * 13.7) < .16 * uSpray && waiting < .5;
          if (fresh) {
            p = uNozzle;
            v = uNozzleTo * 7.;
          }
          vec3 d = goal - p;
          float dist = length(d), far = smoothstep(.35, 1.7, dist) * (1. - waiting) * (1. - flying);
          // steer home, each bead with its own top speed
          float brisk = 1. + uHurry;
          vec3 want = pull + d * min(mix(7.5, 3., drift) * brisk, mix(mix(4.4, 8., R.y), 22., flying) * brisk / (dist + .001));
          // fly in arcs
          vec3 off = p - box.xyz;
          want += far * uNoise * (1. - .8 * uPrint)
            * (vec3(-off.z, 0., off.x) * 1.25 * step(length(off.xz), 5.) + curl(p * .55 + R.x, uT) * 2.8
            + vec3(0., 1.9 * (R.z - .30), 0.));
          // the fluid carries it
          vec3 rel = off - vec3(0., 3.1, 0.);
          vec2 sheet = vec2(dot(rel, uRt), dot(rel, uUp)) / ${SIZE} + .5,
            flow = texture(tFlow, sheet).xy * uFluid * (1. - flying) * step(abs(sheet.x - .5), .5) * step(abs(sheet.y - .5), .5);
          want += (uRt * flow.x + uUp * flow.y) * (.55 + .95 * R.x + drift) * grip(stop)
            + curl(p * 1.4, uT * 1.5) * .05 * uNoise;
          // beads give way to someone who walks through them
          if (uWalker.w > .01) {
            vec3 e = p - uWalker.xyz;
            float near = length(e);
            want += e / (near + .01) * smoothstep(1.5, .35, near) * 9. * uWalker.w;
          }
          v += (want - v) * (1. - exp(-uDt * mix(8., 15., R.y) * brisk));
          p += v * uDt;
          // the invisible box: beads stop at the glass and slide along it. Those still on their way in may pass
          off = p - box.xyz;
          off.xz = rot(-box.w) * off.xz;
          vec3 inside = clamp(off, vec3(-3., .06 - uFlood * 1.4, -3.), vec3(3., 6.25, 3.)), wall = step(1e-5, abs(off - inside));
          if (flying < .5 && distance(off, inside) < .25 && waiting < .5) {
            off = inside;
            off.xz = rot(box.w) * off.xz;
            p = off + box.xyz;
            v.xz = rot(-box.w) * v.xz;
            v -= v * wall * 1.12;
            v.xz = rot(box.w) * v.xz;
          }
          // commits travelling up the branches
          float speed = length(v - pull);
          float spark = 0.;
          if (stop > 4.5 && stop < 5.5 && q.w > .5 && q.w < 3.5) {
            vec2 y = q.w < 1.5 ? vec2(1.5, 3.4) : q.w < 2.5 ? vec2(2.4, 4.9) : vec2(.9, 5.6);
            spark = .85 * exp(-sq((q.y - mix(y.x, y.y, fract(uT * .24 + q.w * .37))) / .15));
          }
          // fast beads turn cream
          heat = max(heat * exp(-uDt * 3.),
            max(max(smoothstep(.9, 4.6, speed) * mix(1., .30, flying), spark),
            .80 * smoothstep(.22, 1.0, length(flow)) * min(1., grip(stop) + .2)));
          heat = max(heat, flying * .22 * smoothstep(0., .1, way));
          formed += (1. - waiting - formed) * (1. - exp(-uDt * 3.));
          if (fresh) formed = .25;
          if (uGather > .5 && gone) {
            formed = way < 1. ? min(formed, 1. - smoothstep(.55, 1., way)) : 0.;
            heat = max(heat, .5 * smoothstep(.5, 1., way));
          }
          if (uSnap > .5) {
            p = goal;
            v = vec3(0.);
            heat = 0.;
            formed = 1.;
          }
          // heat carries the brightness of a scripted bead
          if (waiting > .5 && uSnap < .5) {
            p = plan.xyz;
            heat = plan.w;
            v = uHit > 1.96 ? uNozzleTo * (6. + 4. * R.x) + (R.yzw - .5) * 1.8 : vec3(0., -2.5, 0.);
            formed = 0.;
          }
          oPos = vec4(p, heat);
          oVel = vec4(v, formed);
          oNrm = vec4(n, gone ? clamp((uSince - delay) * 2.2, 0., 1.) : 0.);
        }
      `,
    }),
  );
  quad.frustumCulled = false;
  world.add(quad);

  /* where they all are at the moment they are called: they fly on from there. Around the corner they start as a small cloud */
  const from = new THREE.WebGLRenderTarget(SIDE, SIDE, {
    type,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  s.tFrom.value = from.texture;
  const call = new THREE.Mesh(
    quad.geometry,
    new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { tPos: s.tPos, tRnd: rnd, uRoute: s.uRoute, uJump: s.uJump },
      depthTest: false,
      depthWrite: false,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        layout(location = 0) out vec4 o;
        uniform sampler2D tPos, tRnd;
        uniform vec3 uRoute[${STOPS}];
        uniform float uJump;
        void main() {
          ivec2 id = ivec2(gl_FragCoord.xy);
          o = vec4(uJump > .5 ? uRoute[0] + texelFetch(tRnd, id, 0).xyz - .5 : texelFetch(tPos, id, 0).xyz, 1.);
        }
      `,
    }),
  );
  call.frustumCulled = false;
  const crowd = new THREE.Scene();
  crowd.add(call);

  /* drawing: each bead is a tiny lit ball */
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  const u = {
    ...uniforms,
    tPos: { value: null },
    tVel: { value: null },
    tNrm: { value: null },
    tRnd: rnd,
    tNA: tex.tNA,
    tNB: tex.tNB,
    uSz: { value: 10 },
    uInkA: { value: new THREE.Color() },
    uInkB: { value: new THREE.Color() },
    uPaperA: { value: new THREE.Color() },
    uPaperB: { value: new THREE.Color() },
    /* where the light on them comes from: above, and a little from the visitor's side */
    uKeyA: { value: vec3() },
    uKeyB: { value: vec3() },
    uBeadA: { value: 1 },
    uBeadB: { value: 1 },
  };
  const points = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader:
        GLSL +
        /* glsl */ `
      uniform sampler2D tPos, tVel, tNrm, tRnd, tNA, tNB;
      uniform float uSz, uBeadA, uBeadB;
      uniform vec3 uInkA, uInkB, uPaperA, uPaperB, uKeyA, uKeyB;
      varying vec3 vC;
      varying float vR;
      vec3 inks(float k, vec3 spot, vec3 paper) {
        return k < .5 ? paper : k < 1.5 ? spot : k < 2.5 ? vec3(.02, .50, .92) : k < 3.5
          ? vec3(.92, .05, .34) : k < 4.5 ? vec3(1., .66, .05) : vec3(.018, .022, .034);
      }
      void main() {
        ivec2 id = ivec2(gl_VertexID % ${SIDE}, gl_VertexID / ${SIDE});
        vec4 P = texelFetch(tPos, id, 0), N = texelFetch(tNrm, id, 0), R = texelFetch(tRnd, id, 0);
        float formed = texelFetch(tVel, id, 0).w;
        float grow = max(length(N.xyz), .01);
        vec3 p = P.xyz, n = N.xyz / grow, eye = normalize(cameraPosition - p),
          spot = mix(uInkA, uInkB, N.w),
          base = mix(inks(texelFetch(tNA, id, 0).w, uInkA, uPaperA),
          inks(texelFetch(tNB, id, 0).w, uInkB, uPaperB), N.w);
        n *= dot(n, eye) < 0. ? -1. : 1.;
        // pearl: the colour shifts with the angle
        vec3 film = .5 + .5
          * cos(6.2832 * (vec3(0., .33, .67) + abs(dot(n, eye)) * .85 + p.y * .10 + uT * .02));
        base = mix(base, mix(vec3(.20, .29, .52), film * vec3(.52, .56, .84), .52),
          mix(step(5.5, texelFetch(tNA, id, 0).w), step(5.5, texelFetch(tNB, id, 0).w), N.w));
        // the print head is the lamp: bright on top, dark below
        float head = 1. / (1. + sq(max(6.5 - max(p.y, 1.6), 0.)) * .10), night = uDark * inRound(p);
        float top = max(dot(n, normalize(mix(uKeyA, uKeyB, N.w))), 0.),
          rim = pow(max(1. - abs(dot(n, eye)), 0.), 3.);
        vec3 c = base * (.022 + 1.55 * head * (.08 + .92 * top * top))
          + mix(base, vec3(1., .40, .12), .7) * rim * max(-n.y + .25, 0.) * .06;
        c *= (.70 + .55 * R.y) * (1. - .90 * night);
        c += base * torchOn(p, n) * .8 * night;
        float h = smoothstep(R.x * .72, R.x * .72 + .28, P.w);
        h *= step(.56, fract(R.w * 31.7));
        // some of the fast beads turn a matte cream, each at its own moment
        c = mix(c, vec3(1., .91, .76) * (.09 + .36 * R.y * R.y) * (.42 + .58 * top), h);
        // freshly printed beads are still bright
        c += vec3(.55, .76, 1.) * uPrint * sq(1. - formed) * (.25 + .75 * R.y) * 1.35;
        float wait = step(formed, .0005);
        if (wait > .5) {
          vec3 o = normalize(vec3(p.x, .55, p.z) + 1e-4);
          c = mix(vec3(.50, .74, 1.), uInkB, .25) * P.w
            * (.16 + 1.1 * pow(max(dot(o, normalize(vec3(-.45, .55, .70))), 0.), 2.) + .8
            * pow(max(1. - abs(dot(o, eye)), 0.), 3.)) * (.55 + .75 * R.x);
        }
        vC = c;
        vec4 mv = viewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        float r = .0165 * (.74 + .52 * R.y) * mix(uBeadA, uBeadB, N.w)
          * mix(.62, 1., max(formed, wait * .7)) * mix(1., .70, step(.93, R.z) * step(.7, grow)) * grow;
        float deep = (uWater - p.y) * inTank(p);
        if (deep > 0.) vC = vC * exp(-deep * vec3(.34, .10, .06))
          + base * (fromAbove(deep) * (.30 + caustic(p, deep)) * (.30 + .70 * max(n.y, 0.)) * 1.3 + poolLight(p, n) * .8);
        vec2 way = dive(p);
        if (way.y > way.x) vC = throughWater(vC, p);
        else vC = mix(vC, fogCol(p), fogAmt(p) * .7);
        if (wait > .5 && P.w < .004) gl_Position = vec4(0., 0., 9., 1.);
        gl_PointSize = clamp(uSz * r / -mv.z, 1., 22.);
        vR = smoothstep(2., 4., gl_PointSize);
      }
    `,
      fragmentShader: /* glsl */ `
      varying vec3 vC;
      varying float vR;
      void main() {
        vec2 q = gl_PointCoord * 2. - 1.;
        float r = dot(q, q);
        if (r > 1.) discard;
        vec3 n = vec3(q.x, -q.y, sqrt(1. - r));
        // little ball: light, dark edge, glint
        float l = (.34 + .92 * max(dot(n, vec3(-.28, .74, .61)), 0.))
          * mix(.38, 1., smoothstep(1., .40, r)) + .55
          * pow(max(dot(n, vec3(-.22, .56, .80)), 0.), 26.);
        gl_FragColor = vec4(vC * mix(1., l, vR), 1.);
      }
    `,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = -1;
  scene.add(points);

  /* rain: thin falling streaks from the nozzles */
  const n = touch ? 700 : 1700,
    D = [],
    E = [];
  for (let i = 0; i < n; i++) {
    const c = () => (Math.floor(Math.random() * NOZZLES) - (NOZZLES - 1) / 2) * PITCH,
      x = c(),
      z = c(),
      a = Math.random(),
      b = Math.random();
    for (const e of [0, 1]) {
      D.push(x, z, a, b);
      E.push(e);
    }
  }
  const shower = {
    uRainAt: { value: vec3() }, // the stage it falls on
    uRain: { value: 0 }, // how hard
    uRainWide: { value: 1 }, // over how much ground
  };
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 6), 3));
  rg.setAttribute('drop', new THREE.Float32BufferAttribute(D, 4));
  rg.setAttribute('end', new THREE.Float32BufferAttribute(E, 1));
  const rain = new THREE.LineSegments(
    rg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...airPlane, tFlow: s.tFlow, uFluid: s.uFluid, ...shower },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader:
        GLSL +
        /* glsl */ `
      attribute vec4 drop;
      attribute float end;
      uniform sampler2D tFlow;
      uniform vec3 uRt, uUp;
      uniform vec3 uRainAt;
      uniform float uFluid, uRain, uRainWide;
      varying float k;
      varying vec3 vP;
      void main() {
        float f = fract(drop.z + uT * (.30 + .20 * drop.w));
        // fall from the head down to the stage, or onto the water
        float low = max(uRainAt.y, mix(uRainAt.y, uWater, inTank(uRainAt))), fall = 6.5 - low;
        vec3 p = vec3(uRainAt.x + drop.x * uRainWide, max(6.5 - fall * f * f + end * (.03 + .17 * f * uRainWide), low + .04), uRainAt.z + drop.y * uRainWide),
          rel = p - uRainAt - vec3(0., 3.1, 0.);
        vec2 flow = texture2D(tFlow, vec2(dot(rel, uRt), dot(rel, uUp)) / ${SIZE} + .5).xy * uFluid;
        p += (uRt * flow.x + uUp * flow.y) * .13;
        k = (1. - end) * (.10 + .42 * step(.86, drop.w) + .25 * min(length(flow) * .25, 1.))
          * smoothstep(0., .06, f) * uRain;
        vP = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }
    `,
      fragmentShader:
        GLSL +
        /* glsl */ `
      varying float k;
      varying vec3 vP;
      void main() {
        gl_FragColor = vec4(mix(vec3(.55, .72, 1.), inkAt(vP.xz) * 5., .35) * k * .55 * veil(vP), 1.);
      }
    `,
    }),
  );
  rain.frustumCulled = false;
  scene.add(rain);

  /* the same beads again, seen from the torch, so that they throw a shadow */
  const shade = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms: { tPos: u.tPos },
      vertexShader: /* glsl */ `
        uniform sampler2D tPos;
        void main() {
          vec4 v = viewMatrix * vec4(texelFetch(tPos, ivec2(gl_VertexID % ${SIDE}, gl_VertexID / ${SIDE}), 0).xyz, 1.);
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(${touch ? 26 : 44}. / -v.z, 2., 7.);
        }
      `,
      fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
    }),
  );
  shade.frustumCulled = false;

  let shown = 0;
  let hurry = 0;
  const visitor = vec3(0, 0, 1);
  const put = ({ stage: [x, y, z], turn }) => {
    s.uStageB.value.set(x, y, z, towards(visitor.x - x, visitor.z - z));
    s.uBoxB.value.set(x, y, z, turn);
  };
  return {
    points,
    rain,
    shower,
    shade,
    u,
    sim: s,
    /* every second bead is enough for the reflection */
    half(on) {
      g.setDrawRange(0, on ? COUNT / 2 : Infinity);
      u.uSz.value *= on ? 1.3 : 1 / 1.3;
    },
    get busy() {
      return s.uSince.value < s.uLong.value * 0.9 + 0.7 * s.uSpread.value;
    },
    /* the very first sculpture. place: { stage: [x, floor, z], turn }, where turn is the angle of its invisible box */
    start(look, place) {
      this.dress(look);
      put(place);
      s.uStageA.value.copy(s.uStageB.value);
      s.uBoxA.value.copy(s.uBoxB.value);
      u.uInkA.value.copy(look.ink);
      u.uPaperA.value.copy(look.paper);
      u.uBeadA.value = u.uBeadB.value;
    },
    /* send the beads to another sculpture; returns false until it has been prepared. way: see flight.js */
    show(i, look, place, way) {
      const d = ready(i);
      if (!d) return false;
      tex.tA.value = tex.tB.value;
      tex.tNA.value = tex.tNB.value;
      tex.tB.value = d.p;
      tex.tNB.value = d.n;
      s.uStopA.value = shown;
      s.uStopB.value = shown = i;
      s.uSince.value = 0;
      s.uStageA.value.copy(s.uStageB.value);
      s.uBoxA.value.copy(s.uBoxB.value);
      put(place);
      s.uLong.value = still ? 0 : way.seconds;
      s.uSpread.value = way.spread;
      hurry = way.hurry;
      s.uJump.value = way.jump && !still ? 1 : 0;
      way.points.forEach((p, k) => s.uRoute.value[k].copy(p));
      s.tPos.value = now.textures[0];
      renderer.setRenderTarget(from);
      renderer.render(crowd, cam);
      renderer.setRenderTarget(null);
      u.uInkA.value.copy(u.uInkB.value);
      u.uPaperA.value.copy(u.uPaperB.value);
      u.uBeadA.value = u.uBeadB.value;
      this.dress(look);
      return true;
    },
    /* turn towards the visitor: the sculpture they come to, and the one they leave */
    face(eye, dt) {
      visitor.copy(eye);
      const { uStageA, uStageB, uTurned } = s;
      [uStageA.value, uStageB.value].forEach((stage, i) => {
        const by = turnBy(stage.w, eye.x - stage.x, eye.z - stage.z, dt);
        stage.w += by;
        uTurned.value.setComponent(i, by);
        [u.uKeyA, u.uKeyB][i].value.set(-0.24, 0.8, 0.55).applyAxisAngle(UP, stage.w);
      });
    },
    dress(look) {
      u.uInkB.value.copy(look.ink);
      u.uPaperB.value.copy(look.paper);
      u.uBeadB.value = look.bead * (touch ? 1.6 : 1);
    },
    step(dt) {
      s.uDt.value = dt;
      s.uSince.value += dt;
      /* and once they are there they take it easy again */
      s.uHurry.value = hurry * (1 - smooth(s.uLong.value + 0.8, s.uLong.value + 1.8, s.uSince.value));
      s.tPos.value = now.textures[0];
      s.tVel.value = now.textures[1];
      renderer.setRenderTarget(next);
      renderer.render(world, cam);
      renderer.setRenderTarget(null);
      [now, next] = [next, now];
      u.tPos.value = now.textures[0];
      u.tVel.value = now.textures[1];
      u.tNrm.value = now.textures[2];
      s.uInit.value = 0;
    },
  };
}
