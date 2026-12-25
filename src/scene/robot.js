// The robot arm that prints the first sculpture. It was modelled in tools/robot/robot.py; here it learns to move.
import * as THREE from 'three';
import { still, touch } from '../device.js';
import { SWEEPS } from './particles.js';
import { ARM_SHADE, GLSL, clamp, ease, lerp, smooth, uniforms, vec3 } from './shared.js';
import robotUrl from '../assets/robot/robot.bin?url';

const HOME = vec3(5, 0.18, -2.9); // where it stands
const TO_POOL = vec3(-HOME.x, 0, -HOME.z).normalize(); // from the robot to the middle of the pool
const ACROSS = vec3(-TO_POOL.z, 0, TO_POOL.x); // the direction of its sweeps
const FACING = Math.atan2(-TO_POOL.z, TO_POOL.x);
const FAR = HOME.length();
const AWAKE = new THREE.Color(0.58, 0.86, 1.3);
const PARKED = { at: [1.95, 2.55, 0.0], to: [0.35, -0.94, 0.0] }; // forwards, up, sideways

async function load() {
  const answer = await fetch(robotUrl);
  let data = await answer.arrayBuffer();
  const [a, b] = new Uint8Array(data, 0, 2);
  /* some servers unpack it on the way, others do not */
  if (a === 0x1f && b === 0x8b)
    data = await new Response(
      new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer();
  const length = new DataView(data).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length)));
  let at = 4 + length;
  const place = new Int16Array(data, at, head.vertices * 4);
  const normal = new Int8Array(data, (at += head.vertices * 8), head.vertices * 4);
  const index = new Uint16Array(data, at + head.vertices * 4);
  const parts = {};
  for (const { name, start, count, first, vertices } of head.links) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(place.slice(first * 4, (first + vertices) * 4), 4));
    g.setAttribute(
      'facing',
      new THREE.BufferAttribute(normal.slice(first * 4, (first + vertices) * 4), 4, true),
    );
    g.setIndex(new THREE.BufferAttribute(index.slice(start, start + count), 1));
    parts[name] = g;
  }
  return { head, parts };
}

/* paint, worn edges, steel, rubber, lights, three inks, copper, white: colour, roughness, metal, lacquer */
const FINISH = [
  [0.02, 0.0235, 0.031, 0.4, 0, 1],
  [0.105, 0.12, 0.15, 0.3, 0.35, 0.7],
  [0.5, 0.51, 0.54, 0.24, 1, 0],
  [0.007, 0.0075, 0.009, 0.55, 0, 0.15],
  [0, 0, 0, 0.4, 0, 0],
  [0.0, 0.33, 0.62, 0.3, 0, 1],
  [0.62, 0.012, 0.16, 0.3, 0, 1],
  [0.78, 0.42, 0.008, 0.3, 0, 1],
  [0.86, 0.43, 0.24, 0.2, 1, 0],
  [0.42, 0.43, 0.44, 0.45, 0, 0.3],
];

export async function buildRobot() {
  let model;
  try {
    model = await load();
  } catch {
    return { step() {}, meshes: [] }; // the floor is fine without it
  }
  const { head, parts } = model;
  const { scale } = head;

  const own = {
    tEnv: { value: null },
    uStatus: { value: new THREE.Color() },
    uNozzle: { value: vec3() },
    uSpark: { value: 0 }, // light at the nozzle while it prints
    uLimit: { value: head.limit },
    uFinishA: { value: FINISH.map(([r, g, b, rough]) => new THREE.Vector4(r, g, b, rough)) },
    uFinishB: { value: FINISH.map(([, , , , metal, coat]) => new THREE.Vector2(metal, coat)) },
    uShape: { value: Array.from({ length: 4 }, () => vec3()) }, // the loose hose
  };
  const vertexShader = /* glsl */ `
    attribute vec4 facing;
    attribute float material;
    uniform float uLimit;
    varying vec3 w, n, l;
    varying float ao;
    flat varying int m;
    void main() {
      vec3 p = position.xyz / 32767. * uLimit;
      l = p;
      w = (modelMatrix * vec4(p, 1.)).xyz;
      n = mat3(modelMatrix) * facing.xyz;
      ao = facing.w * .5 + .5;
      m = int(material + .5);
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
    }
  `;
  const LIGHT = /* glsl */ `
    ${ARM_SHADE}
    uniform samplerCube tEnv;
    uniform vec3 uStatus, uNozzle;
    uniform float uSpark;
    vec2 split(float rough, float nv) { // Karis' fit for the reflections of a rough surface
      vec4 r = rough * vec4(-1., -.0275, -.572, .022) + vec4(1., .0425, 1.04, -.04);
      float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
      return vec2(-1.04, 1.04) * a + r.zw;
    }
    float shine(vec3 n, vec3 h, float rough) {
      float a = rough * rough, d = sq(max(dot(n, h), 0.)) * (a * a - 1.) + 1.;
      return a * a / (3.1416 * d * d);
    }
    // everything a surface does with the light around it
    vec3 surface(vec3 w, vec3 n, vec3 base, float rough, float metal, float coat, float ao) {
      vec3 v = normalize(cameraPosition - w), f0 = mix(vec3(.04), base, metal), r = reflect(-v, n);
      float nv = clamp(dot(n, v), .001, 1.);
      vec2 s = split(rough, nv);
      float hidden = clamp(ao * 1.15 + sq(nv + ao) * .4 - .2, 0., 1.);
      vec3 around = textureLod(tEnv, n, 5.5).rgb, mirror = textureLod(tEnv, r, rough * 7.).rgb;
      vec3 c = base * (1. - metal) * around * 1.5 * ao + mirror * (f0 * s.x + s.y) * hidden * 1.35;
      float cf = coat * (.04 + .96 * pow(1. - nv, 5.));
      c = c * (1. - cf) + textureLod(tEnv, r, .9).rgb * cf * hidden * 1.2;
      // four lamps: the skylight, the glow around the big wall, the sculpture, and the tip of the nozzle
      float shade = armShade(w + n * .05, 1.);
      for (int i = 0; i < 4; i++) {
        vec3 at = i == 0 ? vec3(-1., 13., 1.) : i == 1 ? vec3(0., 5.2, -11.) : i == 2 ? vec3(0., 3.4, 0.) : uNozzle,
          tint = i == 0 ? uSky * 2.6 * shade : i == 1 ? uLamp * 2.1 : i == 2 ? uInks[0] * 13. : vec3(.62, .82, 1.) * uSpark * .55;
        vec3 d = at - w;
        float far = dot(d, d) + 1e-5;
        d /= sqrt(far);
        float nl = dot(n, d);
        // wide lamps reach a little around the corner
        float wrap = i < 2 ? clamp((nl + .25) / 1.25, 0., 1.) : max(nl, 0.);
        vec3 h = normalize(d + v);
        float fall = i < 2 ? 1. : i == 2 ? 6. / (6. + far) : 1. / (.05 + far);
        float wide = i < 2 ? .22 : i == 2 ? .30 : .04;
        vec3 spec = (f0 + (1. - f0) * pow(1. - clamp(dot(h, v), 0., 1.), 5.)) * shine(n, h, min(rough + wide, 1.)) * .25
          + coat * .04 * shine(n, h, .14 + wide) * .22;
        c += tint * fall * mix(ao, 1., .4) * (base * (1. - metal) * wrap * .32 + spec * max(nl, 0.) * hidden);
      }
      return c;
    }
  `;
  const material = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...own },
    vertexShader,
    fragmentShader:
      GLSL +
      LIGHT +
      /* glsl */ `
      uniform vec4 uFinishA[10];
      uniform vec2 uFinishB[10];
      varying vec3 w, n, l;
      varying float ao;
      flat varying int m;
      void main() {
        float on = smoothstep(0., .8, passed(w));
        if (on < .002) { gl_FragColor = vec4(0., 0., 0., 1.); return; }
        vec4 A = uFinishA[m];
        vec2 B = uFinishB[m];
        vec3 q = normalize(n + 1e-5);
        // the skin of a casting: very fine, only close by
        float close = smoothstep(5., 1.5, distance(w, cameraPosition));
        if (m == 0 && close > 0.) {
          vec3 g = l * 210.;
          q = normalize(q + (vec3(hash(floor(g.xy)), hash(floor(g.yz)), hash(floor(g.zx))) - .5) * .022 * close);
        }
        vec3 c = surface(w, q, A.rgb, A.a, B.x, B.y, ao * ao);
        if (m == 4) c = uStatus * (.75 + .25 * ao);
        if (m > 4 && m < 8) c += A.rgb * (.030 + .10 * uSpark) * (.4 + .6 * abs(dot(q, normalize(cameraPosition - w)))); // the ink glows a little
        if (m == 8) c += vec3(1., .34, .08) * uSpark * .5 * smoothstep(.10, 0., distance(w, uNozzle));
        if (uModel > .5) c = c * 3. + (A.rgb * .5 + .055) * (.18 + .82 * max(q.y * .7 + q.z * .5, 0.)); // small, and in plain light
        c *= on;
        gl_FragColor = vec4(mix(c, fogCol(w), fogAmt(w)), 1.);
      }
    `,
  });

  /* the links, one inside the other */
  const group = new THREE.Group();
  const links = {};
  const meshes = [];
  const shadows = new THREE.Scene();
  const flat = new THREE.ShaderMaterial({
    uniforms: own,
    vertexShader:
      'uniform float uLimit; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xyz / 32767. * uLimit, 1.); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.); }',
    side: THREE.DoubleSide,
  });
  for (const [name, g] of Object.entries(parts)) {
    const place = g.getAttribute('position');
    const kinds = new Float32Array(place.count);
    for (let i = 0; i < place.count; i++) kinds[i] = place.array[i * 4 + 3];
    g.setAttribute('material', new THREE.BufferAttribute(new Uint8Array(kinds), 1));
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    links[name] = mesh;
    meshes.push(mesh);
  }
  const joint = (name, parent, x, y) => {
    parent.add(links[name]);
    links[name].position.set(x, y, 0);
    return links[name];
  };
  group.add(links.base);
  joint('turn', group, 0, head.turn);
  joint('upper', links.turn, ...head.shoulder);
  joint('elbow', links.upper, 0, head.upper);
  joint('fore', links.elbow, 0, head.offset);
  joint('wrist', links.fore, head.fore, 0);
  joint('tool', links.wrist, 0, 0);
  joint('balancer', links.turn, ...head.balancer);
  joint('rod', links.turn, 0, 0);
  group.position.copy(HOME);
  group.rotation.y = FACING;
  group.scale.setScalar(scale);

  /* a hose hangs loosely from the elbow to the tool */
  const HOSE = [40, 9];
  const hg = new THREE.BufferGeometry();
  const HP = [];
  const HI = [];
  for (let i = 0; i <= HOSE[0]; i++) for (let j = 0; j <= HOSE[1]; j++) HP.push(i / HOSE[0], j / HOSE[1], 0);
  for (let i = 0; i < HOSE[0]; i++) {
    for (let j = 0; j < HOSE[1]; j++) {
      const a = i * (HOSE[1] + 1) + j;
      HI.push(a, a + HOSE[1] + 1, a + 1, a + 1, a + HOSE[1] + 1, a + HOSE[1] + 2);
    }
  }
  hg.setAttribute('position', new THREE.Float32BufferAttribute(HP, 3));
  hg.setIndex(HI);
  const BEND = /* glsl */ `
    uniform vec3 uShape[4];
    vec3 bend(float t) {
      float s = 1. - t;
      return uShape[0] * s * s * s + uShape[1] * 3. * s * s * t + uShape[2] * 3. * s * t * t + uShape[3] * t * t * t;
    }
    void tube(vec3 q, out vec3 w, out vec3 n) {
      vec3 c = bend(q.x), d = normalize(bend(min(q.x + .01, 1.)) - bend(max(q.x - .01, 0.))), u = normalize(cross(d, vec3(.31, .12, .94))), v = cross(d, u);
      float a = q.y * 6.2832;
      n = u * cos(a) + v * sin(a);
      w = c + n * .034 * (1. + .16 * step(.5, fract(q.x * 70.)));
    }
  `;
  const hose = new THREE.Mesh(
    hg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      side: THREE.DoubleSide,
      vertexShader: `${BEND} varying vec3 w, n; void main() { tube(position, w, n); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
      fragmentShader:
        GLSL +
        LIGHT +
        /* glsl */ `
        varying vec3 w, n;
        void main() {
          float on = smoothstep(0., .8, passed(w));
          vec3 q = normalize(n + 1e-5);
          gl_FragColor = vec4(mix(surface(w, dot(q, cameraPosition - w) < 0. ? -q : q, vec3(.012, .013, .016), .45, 0., .4, .85) * on, fogCol(w), fogAmt(w)), 1.);
        }
      `,
    }),
  );
  hose.frustumCulled = false;
  meshes.push(hose);

  /* ---------- the joints ---------- */
  const q = { turn: 0, upper: 0, elbow: 0, roll: 0, wrist: 0 };
  const speed = { ...q };
  const goal = { ...q };
  const REACH = Math.hypot(head.fore, head.offset);
  const TILT = Math.atan2(head.offset, head.fore);
  const [SX, SY] = [head.shoulder[0], head.shoulder[1] + head.turn];
  const near = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));

  /* work out the joints for a tip at (x, y, z) that points along (dx, dy, dz): metres in the robot's own frame, x to the pool */
  function solve(x, y, z, dx, dy, dz) {
    const [wx, wy, wz] = [x - dx * head.tool, y - dy * head.tool, z - dz * head.tool];
    const turn = Math.atan2(-wz, wx);
    const r = Math.hypot(wx, wz);
    const [a, b] = [r - SX, wy - SY];
    const long = clamp(Math.hypot(a, b), Math.abs(head.upper - REACH) + 0.15, head.upper + REACH - 0.02);
    const up =
      Math.atan2(b, a) +
      Math.acos(clamp((head.upper ** 2 + long ** 2 - REACH ** 2) / (2 * head.upper * long), -1, 1));
    const [ex, ey] = [SX + Math.cos(up) * head.upper, SY + Math.sin(up) * head.upper];
    const rise = Math.atan2(wy - ey, r - ex) - TILT;
    /* the direction of the tool, seen from the forearm */
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const [hx, hz] = [dx * c - dz * s, dx * s + dz * c];
    const [cr, sr] = [Math.cos(rise), Math.sin(rise)];
    const [fx, fy] = [hx * cr + dy * sr, -hx * sr + dy * cr];
    let bend = Math.acos(clamp(fx, -1, 1));
    let roll = Math.hypot(fy, hz) < 0.03 ? goal.roll : Math.atan2(-hz, -fy);
    /* there are always two ways to bend a wrist. Take the one that is closer to now */
    const other = near(goal.roll, roll + Math.PI);
    roll = near(goal.roll, roll);
    if (
      Math.abs(other - goal.roll) + 0.15 * Math.abs(-bend - goal.wrist) <
      Math.abs(roll - goal.roll) + 0.15 * Math.abs(bend - goal.wrist)
    )
      [roll, bend] = [other, -bend];
    goal.turn = near(goal.turn, turn);
    goal.upper = Math.PI / 2 - up;
    goal.elbow = -rise;
    goal.roll = roll;
    goal.wrist = bend;
  }

  /* heavy joints: they speed up, slow down, and never jump */
  const STIFF = { turn: 9, upper: 9, elbow: 10, roll: 13, wrist: 14 };
  function move(dt, eager) {
    const parts_ = Math.ceil(dt / 0.012);
    const h = dt / parts_;
    for (let i = 0; i < parts_; i++) {
      for (const k in q) {
        const w = STIFF[k] * eager;
        speed[k] += (w * w * (goal[k] - q[k]) - 2 * w * speed[k]) * h;
        q[k] += speed[k] * h;
      }
    }
    links.turn.rotation.y = q.turn;
    links.upper.rotation.z = -q.upper;
    links.elbow.rotation.z = -(q.elbow - q.upper);
    links.fore.rotation.x = q.roll;
    links.wrist.rotation.z = -q.wrist;
    /* the balancer stretches between the turntable and the arm */
    const [bx, by] = head.balancer;
    const [cx, cy] = [Math.cos(-q.upper), Math.sin(-q.upper)];
    const [rx, ry] = [
      head.shoulder[0] + head.crank[0] * cx - head.crank[1] * cy,
      head.shoulder[1] + head.crank[0] * cy + head.crank[1] * cx,
    ];
    const lean = -Math.atan2(rx - bx, ry - by);
    links.balancer.rotation.z = links.rod.rotation.z = lean;
    links.rod.position.set(rx, ry, 0);
  }

  /* ---------- what it does ---------- */
  const tip = vec3();
  const point = vec3();
  const aimAt = vec3();
  const want = { x: PARKED.at[0], y: PARKED.at[1], z: PARKED.at[2], dx: 0, dy: -1, dz: 0 };
  const task = { u: 0.5, y: 3, until: 0, spray: 0, next: 0 };
  const P = own.uShape.value;
  const sway = [vec3(), vec3()];
  let awake = 0;
  let spark = 0;
  let busy = 0; // how much it follows the pointer
  let first = true;
  let odd = true;

  /* stand in front of a point on the sculpture: across from -1 to 1, height in metres */
  function face(across, height, distance) {
    const out = FAR - distance; // metres from the robot
    want.x = out;
    want.y = lerp(1.35, 5.75, clamp((height - 0.8) / 5)) - HOME.y;
    want.z = across * 1.45;
    aimAt.set(FAR, height - HOME.y, across * 2.3);
    const [dx, dy, dz] = [aimAt.x - want.x, aimAt.y - want.y, aimAt.z - want.z];
    const long = Math.hypot(dx, dy, dz);
    Object.assign(want, { dx: dx / long, dy: dy / long, dz: dz / long });
  }

  let shadowCamera = null;
  let shadowMap = null;
  let env = null;
  let sinceEnv = 99;
  let scene_ = null;
  let renderer_ = null;
  const robot = {
    group,
    meshes,
    enter(scene, renderer) {
      scene.add(group, hose);
      [scene_, renderer_] = [scene, renderer];
      const size = touch ? 512 : 1024;
      const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      depth.compareFunction = THREE.LessEqualCompare;
      depth.minFilter = depth.magFilter = THREE.LinearFilter;
      shadowMap = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth });
      renderer.initRenderTarget(shadowMap);
      uniforms.tArm.value = depth;
      shadowCamera = new THREE.PerspectiveCamera(50, 1, 3, 16);
      shadowCamera.position.set(-0.6, 13.2, 0.6);
      shadowCamera.lookAt(3.1, 0, -1.8);
      shadowCamera.updateMatrixWorld();
      uniforms.uArmView.value
        .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(shadowCamera.projectionMatrix)
        .multiply(shadowCamera.matrixWorldInverse);
      const target = new THREE.WebGLCubeRenderTarget(touch ? 64 : 128, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
      });
      env = new THREE.CubeCamera(0.3, 40, target);
      env.position.set(HOME.x - 1.2, 3.6, HOME.z + 0.8);
      own.tEnv.value = target.texture;
    },
    /* a picture of the hall from where it stands, for its reflections */
    lookAround(hide) {
      if (!env) return;
      const all = [...hide, group, hose];
      const seen = all.map((o) => o.visible);
      all.forEach((o) => (o.visible = false));
      env.update(renderer_, scene_);
      all.forEach((o, i) => (o.visible = seen[i]));
      sinceEnv = 0;
    },

    step(dt, { time, form, opening, sim, shown, pointerAt, pointerAge, visitor, visible, hide }) {
      group.visible = hose.visible = visible;
      uniforms.uArm.value = visible ? 1 : 0;
      if (!visible) {
        sim.uSpray.value = 0;
        return;
      }
      sinceEnv += dt;
      if (sinceEnv > 45 && opening > 6) robot.lookAround(hide);

      const here = shown === 0;
      const printing = here && form > 0 && form < 1;
      const up = here && (opening > 1.1 || form > 0) && (form > 0 || opening < 60) ? 1 : 0;
      awake = ease(awake, up, up ? 3.4 : 1.6, dt);

      let eager;
      let spray = 0;
      if (printing) {
        /* sweeps, from the bottom to the top */
        const layer = form * SWEEPS;
        const k = Math.min(SWEEPS - 1, Math.floor(layer));
        const part = smooth(0, 1, layer - k);
        const u = k % 2 ? 1 - part : part;
        face(u * 2 - 1, 0.85 + 5.1 * form, 3.05);
        eager = 1.5;
        task.until = time + 1.2;
      } else if (up && form >= 1) {
        busy = ease(busy, pointerAge < 2.4 && pointerAt ? 1 : 0, 2.2, dt);
        if (time > task.until) {
          /* touch up another place, or rest for a moment */
          task.spray = task.spray ? 0 : 1;
          task.until = time + (task.spray ? 1.6 + Math.random() * 1.6 : 1.2 + Math.random() * 1.8);
          if (!task.spray) Object.assign(task, { u: Math.random() * 1.7 - 0.85, y: 1.6 + Math.random() * 4 });
        }
        const slow = Math.sin(time * 1.3) * 0.16;
        let [u, y] = [task.u + slow, task.y + Math.sin(time * 0.9) * 0.25];
        if (pointerAt) {
          const across = clamp((pointerAt.x * ACROSS.x + pointerAt.z * ACROSS.z) / 2.3, -1.1, 1.1);
          u = lerp(u, across, busy);
          y = lerp(y, clamp(pointerAt.y, 0.8, 5.9), busy);
        }
        face(u, y, 3.25 + Math.sin(time * 0.7) * 0.12);
        spray = Math.max(task.spray * (1 - busy), busy);
        eager = 0.62 + 0.5 * busy;
        /* someone walks up to it: it turns its head */
        if (visitor && visitor.distanceTo(HOME) < 5.6) {
          point.copy(visitor);
          group.worldToLocal(point).multiplyScalar(scale);
          const flatFar = Math.hypot(point.x, point.z);
          const k = Math.min(2.7, flatFar * 0.55) / flatFar;
          [want.x, want.y, want.z] = [point.x * k, clamp(point.y + 0.7, 1.4, 3.4), point.z * k];
          const [dx, dy, dz] = [point.x - want.x, point.y - want.y, point.z - want.z];
          const long = Math.hypot(dx, dy, dz);
          Object.assign(want, { dx: dx / long, dy: dy / long, dz: dz / long });
          spray = 0;
          eager = 0.6;
        }
      } else {
        const breath = Math.sin(time * 0.8) * 0.03;
        Object.assign(want, {
          x: PARKED.at[0],
          y: PARKED.at[1] + breath,
          z: PARKED.at[2],
          dx: PARKED.to[0],
          dy: PARKED.to[1],
          dz: PARKED.to[2],
        });
        eager = up ? 0.9 : 0.42;
        /* stretch before the work starts */
        if (up) face(-1, 0.85, 3.05);
      }
      solve(want.x / scale, want.y / scale, want.z / scale, want.dx, want.dy, want.dz);
      if (first || still) Object.assign(q, goal);
      first = false;
      move(clamp(dt, 0.001, 0.05), eager);
      group.updateMatrixWorld(true);

      tip.set(head.tool, 0, 0).applyMatrix4(links.tool.matrixWorld);
      point.set(1, 0, 0).transformDirection(links.tool.matrixWorld);
      own.uNozzle.value.copy(tip);
      sim.uNozzle.value.copy(tip);
      sim.uNozzleTo.value.copy(point);
      sim.uAcross.value.set(ACROSS.x, ACROSS.z);
      sim.uSpray.value = still ? 0 : ease(sim.uSpray.value, spray, 5, dt);
      spark = ease(spark, printing ? 1 : spray * 0.45, 7, dt);
      own.uSpark.value = spark * (0.85 + 0.15 * Math.sin(time * 37));

      /* the status lights: amber asleep, blue-white awake */
      const flicker = awake > 0.05 && awake < 0.85 ? (Math.sin(time * 53) > 0.1 ? 1 : 0.15) : 1;
      own.uStatus.value
        .setRGB(0.9, 0.3, 0.05)
        .multiplyScalar(0.22 + 0.1 * Math.sin(time * 1.4))
        .lerp(AWAKE, awake)
        .multiplyScalar(1 + 0.4 * spark * awake);
      own.uStatus.value.multiplyScalar(flicker);

      /* the hose lags behind */
      P[0].set(head.hose[0], head.hose[1], 0).applyMatrix4(links.elbow.matrixWorld);
      P[3].set(0.235, 0.105, 0).applyMatrix4(links.tool.matrixWorld);
      aimAt.set(head.hose[0] + 0.25, head.hose[1] + 0.95, 0).applyMatrix4(links.elbow.matrixWorld);
      sway[0].lerp(aimAt, first ? 1 : 1 - Math.exp(-dt * 7));
      aimAt.set(-0.15, 0.95, 0).applyMatrix4(links.tool.matrixWorld);
      aimAt.y += 0.25;
      sway[1].lerp(aimAt, 1 - Math.exp(-dt * 6));
      if (sway[1].distanceTo(aimAt) > 3) [sway[0].copy(P[0]).setY(P[0].y + 1.1), sway[1].copy(aimAt)];
      P[1].copy(sway[0]);
      P[2].copy(sway[1]);

      /* its shadow from the skylight. It is so soft that every other frame is enough */
      if ((odd = !odd)) return;
      shadows.overrideMaterial = flat;
      const parent = group.parent;
      shadows.add(group);
      renderer_.setRenderTarget(shadowMap);
      renderer_.clear();
      renderer_.render(shadows, shadowCamera);
      renderer_.setRenderTarget(null);
      parent.add(group);
    },
  };
  return robot;
}
