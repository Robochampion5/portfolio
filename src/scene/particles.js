// GPU particle simulation: every bead keeps its own position, speed and heat in textures, updated on the graphics card each frame.
import * as THREE from 'three';
import { still, touch } from '../device.js';
import { HALF } from './fluid.js';
import { GLSL, NOZZLES, PITCH, airPlane, uniforms } from './shared.js';
import { COUNT, SIDE, randoms, ready } from './shapes.js';
const SIZE = `vec2(${(HALF[0] * 2).toFixed(2)}, ${(HALF[1] * 2).toFixed(2)})`;

/* where each bead belongs: every sculpture's own movement */
const MOTION = /* glsl */ `
  const float TAU = 6.2831853;
  float sq(float x) {
    return x * x;
  }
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
  const float PITCH = ${PITCH}, REACH = ${(((NOZZLES - 1) / 2) * PITCH).toFixed(3)};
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
  vec4 script(vec4 R, vec3 goal, float t, float held, float top, float s) {
    if (s < 0.) return rise(R, t, held, top);
    if (s < 1.96) return crown(R, s);
    // then hidden inside the print head, above its place
    vec2 hole = clamp(floor(goal.xz / PITCH + .5) * PITCH, -REACH, REACH);
    return vec4(hole.x, 6.42, hole.y, 0.);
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
      turn = uFace * .85 + sin(t * .30) * .60;
    }
    else if (stop > 5.5) {
      p.z += sin(p.x * 1.3 + t * .9) * .06;
      turn = sin(t * .5) * .14;
    }
    else if (stop < 1.5) {
      float a = sin(t * .8) * .13;
      turn = sin(t * .31) * .5;
      if (k > .5 && k < 1.5) {
        p.xy = rot(a) * (p.xy - vec2(0., 4.5)) + vec2(0., 4.5);
        n.xy = rot(a) * n.xy;
      } else if (k > 1.5) {
        float s = k < 2.5 ? -1. : 1.;
        p.xy += rot(a) * vec2(s * 1.95, 0.) - vec2(s * 1.95, 0.);
      }
    }
    else if (stop < 2.5) {
      turn = sin(t * .25) * .3;
      if (k > .5 && k < 3.5) {
        p.y += sin(t * 1.15 + k * 2.1) * .07;
        p.z += sin(t * .8 + k) * .05;
      }
    }
    else if (stop < 3.5) {
      turn = sin(t * .27) * .5;
      float s1 = p.x * 2.1 + t * 1.5, s2 = p.z * 2.8 - t * 1.15 + p.x,
        w = .24 + .24 * sin(t * .35) + sin(s1) * .055 + sin(s2) * .045;
      if (k > 1.5) p.y = .8 + (p.y - .8) * (.75 + w) / .75;
      else if (k > .5) {
        p.y += w;
        n = normalize(vec3(-cos(s1) * .1155 - cos(s2) * .045, .30, -cos(s2) * .126));
      } else {
        p.y += sin(t * .9) * .03;
        p.xy = rot(sin(t * .7) * .018) * p.xy;
      }
    }
    else if (stop < 4.5) {
      turn = sin(t * .24) * .3;
      if (k > .5) p.y += abs(sin(t * 1.7)) * .28;
    }
    else turn = sin(t * .28) * .34;
    p.xz = rot(turn) * p.xz;
    n.xz = rot(turn) * n.xz;
    p.y -= .3;
    return p;
  }
`;

export function buildParticles(scene, renderer) {
  const type = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType,
    first = ready(0),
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
    uFace: uniforms.uFace,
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
      uniform sampler2D tPos, tVel, tRnd, tA, tB, tNA, tNB, tFlow;
      uniform float uT, uDt, uInit, uSnap, uForm, uSince, uStopA, uStopB, uNoise, uFluid, uHold, uHit,
        uDropY, uPrint, uFace;
      uniform vec3 uRt, uUp;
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
          // the change sweeps across the sculpture
          float delay = .46
            * clamp(.5 - (uStopA < .5 ? cos(qa.x) * 1.8 : uStopA > 6.5 ? trefoil(qa.x).x : qa.x) * .2,
            0., 1.) + .24 * R.x;
          bool gone = uSince > delay;
          float stop = gone ? uStopB : uStopA;
          vec4 q = gone ? qb : qa;
          vec3 n = gone ? texelFetch(tNB, id, 0).xyz : texelFetch(tNA, id, 0).xyz, n2 = n;
          vec3 goal = pose(q, n, stop, uT), was = pose(q, n2, stop, uT - uDt);
          // printed from the top down
          float waiting = step(uForm,
            .004 + .98 * (.14 * R.w + .86 * clamp((6. - goal.y) / 5.3, 0., 1.))) * step(formed, .0005);
          vec4 plan = vec4(0.);
          if (waiting > .5) {
            plan = script(R, goal, uT, uHold, uDropY, uHit);
            goal = was = plan.xyz;
          }
          // how fast its place is moving
          vec3 pull = (goal - was) / max(uDt, .001);
          pull *= step(length(pull), 12.);
          // a few float off the surface
          float drift = step(.93, R.z) * (1. - waiting) * step(q.w, 3.5);
          goal += drift * grip(stop)
            * (n * (.03 + .42 * sq(fract(R.z * 57.))) + curl(goal * .6 + R.xyz, uT) * .16);
          if (uInit > .5) {
            p = goal;
            v = vec3(0.);
            heat = 0.;
            formed = 0.;
          }
          vec3 d = goal - p;
          float dist = length(d), far = smoothstep(.35, 1.7, dist) * (1. - waiting);
          // steer home, each bead with its own top speed
          vec3 want = pull + d * min(mix(7.5, 3., drift), mix(4.4, 8., R.y) / (dist + .001));
          // fly in arcs
          want += far * uNoise * (1. - .8 * uPrint)
            * (vec3(-p.z, 0., p.x) * 1.25 + curl(p * .55 + R.x, uT) * 2.8
            + vec3(0., 1.9 * (R.z - .30), 0.));
          // the fluid carries it
          vec3 rel = p - vec3(0., 3.1, 0.);
          vec2 flow = texture(tFlow, vec2(dot(rel, uRt), dot(rel, uUp)) / ${SIZE} + .5).xy * uFluid;
          want += (uRt * flow.x + uUp * flow.y) * (.55 + .95 * R.x + drift) * grip(stop)
            + curl(p * 1.4, uT * 1.5) * .05 * uNoise;
          v += (want - v) * (1. - exp(-uDt * mix(8., 15., R.y)));
          p += v * uDt;
          // the invisible box: beads stop at the glass and slide along it
          vec3 inside = clamp(p, vec3(-3., .06, -3.), vec3(3., 6.25, 3.)),
            wall = step(1e-5, abs(p - inside));
          p = inside;
          v -= v * wall * 1.12;
          // commits travelling up the branches
          float speed = length(v - pull);
          float spark = 0.;
          if (stop > 4.5 && stop < 5.5 && q.w > .5 && q.w < 3.5) {
            vec2 y = q.w < 1.5 ? vec2(1.5, 3.4) : q.w < 2.5 ? vec2(2.4, 4.9) : vec2(.9, 5.6);
            spark = .85 * exp(-sq((q.y - mix(y.x, y.y, fract(uT * .24 + q.w * .37))) / .15));
          }
          // fast beads turn cream
          heat = max(heat * exp(-uDt * 3.),
            max(max(smoothstep(.9, 4.6, speed), spark),
            .80 * smoothstep(.22, 1.0, length(flow)) * min(1., grip(stop) + .2)));
          formed += (1. - waiting - formed) * (1. - exp(-uDt * 3.));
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
            v = vec3(0., -2.5, 0.);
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
      uniform vec3 uInkA, uInkB, uPaperA, uPaperB;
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
        float head = 1. / (1. + sq(max(6.5 - p.y, 0.)) * .10);
        float top = max(dot(n, normalize(vec3(-.24, .80, .55))), 0.),
          rim = pow(max(1. - abs(dot(n, eye)), 0.), 3.);
        vec3 c = base * (.022 + 1.55 * head * (.08 + .92 * top * top))
          + mix(base, vec3(1., .40, .12), .7) * rim * max(-n.y + .25, 0.) * .06;
        c *= .70 + .55 * R.y;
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
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 6), 3));
  rg.setAttribute('drop', new THREE.Float32BufferAttribute(D, 4));
  rg.setAttribute('end', new THREE.Float32BufferAttribute(E, 1));
  const rain = new THREE.LineSegments(
    rg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...airPlane, tFlow: s.tFlow, uFluid: s.uFluid, uForm: s.uForm },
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
      uniform float uFluid, uForm;
      varying float k;
      void main() {
        float f = fract(drop.z + uT * (.30 + .20 * drop.w));
        vec3 p = vec3(drop.x, max(6.5 - 6.46 * f * f + end * (.03 + .17 * f), .04), drop.y),
          rel = p - vec3(0., 3.1, 0.);
        vec2 flow = texture2D(tFlow, vec2(dot(rel, uRt), dot(rel, uUp)) / ${SIZE} + .5).xy * uFluid;
        p += (uRt * flow.x + uUp * flow.y) * .13;
        k = (1. - end) * (.10 + .42 * step(.86, drop.w) + .25 * min(length(flow) * .25, 1.))
          * smoothstep(0., .06, f) * smoothstep(.2, .7, uForm);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }
    `,
      fragmentShader:
        GLSL +
        /* glsl */ `
      varying float k;
      void main() {
        gl_FragColor = vec4(mix(vec3(.55, .72, 1.), uInk, .35) * k * .55, 1.);
      }
    `,
    }),
  );
  rain.frustumCulled = false;
  scene.add(rain);

  let shown = 0;
  return {
    points,
    rain,
    u,
    sim: s,
    /* the look of the very first sculpture */
    start(look) {
      this.dress(look);
      u.uInkA.value.copy(look.ink);
      u.uPaperA.value.copy(look.paper);
      u.uBeadA.value = u.uBeadB.value;
    },
    /* send the beads to another sculpture; returns false until it has been prepared */
    show(i, look) {
      const d = ready(i);
      if (!d) return false;
      tex.tA.value = tex.tB.value;
      tex.tNA.value = tex.tNB.value;
      tex.tB.value = d.p;
      tex.tNB.value = d.n;
      s.uStopA.value = shown;
      s.uStopB.value = shown = i;
      s.uSince.value = 0;
      u.uInkA.value.copy(u.uInkB.value);
      u.uPaperA.value.copy(u.uPaperB.value);
      u.uBeadA.value = u.uBeadB.value;
      this.dress(look);
      return true;
    },
    dress(look) {
      u.uInkB.value.copy(look.ink);
      u.uPaperB.value.copy(look.paper);
      u.uBeadB.value = look.bead * (touch ? 1.6 : 1);
    },
    step(dt) {
      s.uDt.value = dt;
      s.uSince.value += dt;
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
