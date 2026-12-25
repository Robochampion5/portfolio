// Five prints hung up to dry. They are cloth: they sway in the draught, when you rush past, and when you touch them.
import * as THREE from 'three';
import { still, touch } from '../device.js';
import { RATIO, drawPrints, printIds } from './poster-art.js';
import { GLSL, clamp, ease, uniforms, vec3 } from './shared.js';

/* the line hangs in front of a bowed wall. The same numbers as in tools/bake/floor.py */
const BOW = { x: 9, z: 2.2, radius: 22.26 };
const POST = 24; // degrees: where the two posts stand
const HIGH = 4.46;
const [WIDE, TALL] = [2.5, 2.5 * RATIO];
const SPACING = 8.7; // degrees between two prints
const [NX, NY] = [11, 15];
const COUNT = NX * NY;
const STEP = 1 / 90; // seconds
const rad = Math.PI / 180;

/* how far the line hangs down at an angle */
const sag = (degrees) => HIGH - 0.02 - 0.17 * (1 - (degrees / POST) ** 2);
const onLine = (degrees, out = 0) => [
  BOW.x + (BOW.radius + out) * Math.cos(degrees * rad),
  sag(degrees),
  BOW.z + (BOW.radius + out) * Math.sin(degrees * rad),
];

function cloth(centre) {
  const now = new Float32Array(COUNT * 3);
  const before = new Float32Array(COUNT * 3);
  const loose = new Float32Array(COUNT).fill(1); // 0 where a peg holds it
  const half = WIDE / 2 / (BOW.radius * rad);
  /* the prints face the way you come from, so left on the print is north */
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const [x, y, z] = onLine(centre + (i / (NX - 1) - 0.5) * 2 * half);
      now.set([x - 0.05 * Math.sin(j * 0.5), y - 0.05 - (j / (NY - 1)) * TALL, z], (j * NX + i) * 3);
    }
  }
  before.set(now);
  for (const i of [1, 2, NX - 3, NX - 2]) loose[i] = 0;
  const links = [];
  const link = (a, b, stiff) => {
    const [p, q] = [a * 3, b * 3];
    links.push([a, b, Math.hypot(now[p] - now[q], now[p + 1] - now[q + 1], now[p + 2] - now[q + 2]), stiff]);
  };
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const k = j * NX + i;
      if (i < NX - 1) link(k, k + 1, 1);
      if (j < NY - 1) link(k, k + NX, 1);
      if (i < NX - 1 && j < NY - 1) {
        link(k, k + NX + 1, 0.6);
        link(k + 1, k + NX, 0.6);
      }
      /* paper does not like to fold */
      if (i < NX - 2) link(k, k + 2, 0.35);
      if (j < NY - 2) link(k, k + 2 * NX, 0.22);
    }
  }
  const [x, , z] = onLine(centre);
  const face = vec3(BOW.x - x, 0, BOW.z - z).normalize(); // towards the visitor
  return {
    centre,
    now,
    before,
    loose,
    links,
    face,
    middle: vec3(x, sag(centre) - TALL / 2, z),
    lift: 0,
    phase: Math.random() * 9,
  };
}

export function buildPosters(scene, renderer) {
  const sheets = printIds.map((_, i) => cloth((i - 2) * SPACING));
  const texture = new THREE.CanvasTexture(drawPrints(touch ? 420 : 760));
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  /* one mesh for all five */
  const place = new Float32Array(sheets.length * COUNT * 3);
  const normal = new Float32Array(place.length);
  const st = [];
  const which = [];
  const index = [];
  sheets.forEach((_, s) => {
    for (let j = 0; j < NY; j++) {
      for (let i = 0; i < NX; i++) {
        st.push(i / (NX - 1), 1 - j / (NY - 1));
        which.push(s);
        if (i === NX - 1 || j === NY - 1) continue;
        const k = s * COUNT + j * NX + i;
        index.push(k, k + NX, k + 1, k + 1, k + NX, k + NX + 1);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(place, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('st', new THREE.Float32BufferAttribute(st, 2));
  g.setAttribute('which', new THREE.Float32BufferAttribute(which, 1));
  g.setIndex(index);
  const own = { tPrints: { value: texture }, uLift: { value: sheets.map(() => 0) } };
  const prints = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec2 st;
        attribute float which;
        varying vec3 w, n;
        varying vec2 s;
        flat varying int k;
        void main() {
          w = position;
          n = normal;
          s = st;
          k = int(which + .5);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform sampler2D tPrints;
        uniform float uLift[${sheets.length}];
        varying vec3 w, n;
        varying vec2 s;
        flat varying int k;
        void main() {
          vec3 m = normalize(n + 1e-5), eye = normalize(cameraPosition - w);
          // the print is on the side that faces away from the wall
          bool front = dot(m, vec3(${BOW.x.toFixed(1)}, w.y, ${BOW.z.toFixed(1)}) - w) > 0. ? dot(m, eye) > 0. : dot(m, eye) < 0.;
          vec3 ink = texture2D(tPrints, vec2((float(k) + clamp(s.x, .004, .996)) / ${sheets.length.toFixed(1)}, s.y)).rgb;
          vec3 to = normalize(vec3(${BOW.x.toFixed(1)} - w.x, 0., ${BOW.z.toFixed(1)} - w.z)); // from the wall into the room
          vec3 q = dot(m, to) > 0. ? m : -m;
          // a lamp above in front, daylight from the slot in the roof, and the lamps at the foot of the wall that shine through
          float above = max(dot(q, normalize(to * 2.2 + vec3(0., 1.9, 0.))), 0.), low = exp(-max(w.y - .2, 0.) * .62);
          vec3 fronts = vec3(1., .86, .68) * (.05 + .34 * above * smoothstep(-.4, 3.6, w.y)) + uSky * .055 * (.4 + above) + uLamp * .10 * low;
          vec3 behind = uLamp * (.10 + 1.05 * low) * (.6 + .4 * abs(dot(m, vec3(0., 1., 0.))));
          vec3 c = front ? ink * (fronts + behind * .26 + swarmOn(w, q) + torchOn(w, q)) * (1. + .55 * uLift[k])
            : mix(vec3(.55, .53, .48), ink, .22) * (behind * .7 + uSky * .02);
          c += vec3(1., .9, .8) * .02 * uLift[k] * step(.5, float(front)) * smoothstep(.02, .0, min(min(s.x, 1. - s.x), min(s.y, 1. - s.y)));
          gl_FragColor = vec4(mix(c * lit(w) * uLight, fogCol(w), fogAmt(w)), 1.);
        }
      `,
    }),
  );
  prints.frustumCulled = false;
  scene.add(prints);

  /* the line itself, and wooden pegs */
  const solid = [];
  const part = (geometry, at, turn, colour) => {
    geometry.applyMatrix4(new THREE.Matrix4().makeRotationY(-turn));
    geometry.translate(...at);
    const n = geometry.getAttribute('position').count;
    geometry.setAttribute(
      'tint',
      new THREE.Float32BufferAttribute(Array.from({ length: n }, () => colour).flat(), 3),
    );
    solid.push(geometry);
  };
  for (let k = 0; k < 48; k++) {
    const [a, b] = [-POST + k, -POST + k + 1].map((d) => vec3(...onLine(d)));
    const wire = new THREE.CylinderGeometry(0.008, 0.008, a.distanceTo(b), 5, 1, true);
    wire.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(vec3(0, 1, 0), b.clone().sub(a).normalize()),
    );
    wire.translate(...a.add(b).multiplyScalar(0.5));
    part(wire, [0, 0, 0], 0, [0.16, 0.16, 0.17]);
  }
  sheets.forEach(({ centre, now }) => {
    for (const i of [1.5, NX - 2.5]) {
      const k = Math.floor(i) * 3;
      part(
        new THREE.BoxGeometry(0.075, 0.2, 0.05),
        [(now[k] + now[k + 3]) / 2, sag(centre) + 0.01, (now[k + 2] + now[k + 5]) / 2],
        centre * rad,
        [0.42, 0.27, 0.14],
      );
    }
  });
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'tint']) {
    merged.setAttribute(
      name,
      new THREE.Float32BufferAttribute(
        solid.flatMap((s) => [...s.toNonIndexed().getAttribute(name).array]),
        3,
      ),
    );
  }
  const pegs = new THREE.Mesh(
    merged,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader:
        'attribute vec3 tint; varying vec3 w, n, c; void main() { w = position; n = normal; c = tint; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }',
      fragmentShader:
        GLSL +
        /* glsl */ `
        varying vec3 w, n, c;
        void main() {
          vec3 m = normalize(n), E = vec3(1., .86, .68) * (.05 + .22 * max(m.y * .6 - m.x * .7, 0.)) + uSky * .06 * (.5 + .5 * m.y) + swarmOn(w, m);
          gl_FragColor = vec4(mix(c * E * lit(w), fogCol(w), fogAmt(w)), 1.);
        }
      `,
    }),
  );
  pegs.frustumCulled = false;
  scene.add(pegs);

  /* ---------- movement ---------- */
  const eyeBefore = vec3(NaN);
  const eyeSpeed = vec3();
  const force = vec3();
  const finger = vec3();
  const fingerBefore = vec3(NaN);
  const stir = vec3();
  const plane = new THREE.Plane();
  const wind = vec3();
  let owed = 0;

  /* a ball around the whole line */
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const all = {
    ball: new THREE.Sphere(vec3(BOW.x + BOW.radius - 1, 2.5, BOW.z), 10.5),
    intersectsFrustum(camera) {
      frustum.setFromProjectionMatrix(
        view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      return frustum.intersectsSphere(all.ball);
    },
  };

  function blow(sheet, time, eye, passing) {
    const { now, before, loose, links, face, middle, lift, phase } = sheet;
    /* the draught in the room: slow, and different for every print */
    const slow = Math.sin(time * 0.62 + phase) + 0.6 * Math.sin(time * 1.13 + phase * 2.1);
    wind.copy(face).multiplyScalar(0.55 * slow);
    /* someone rushes past: the air follows them */
    const near = Math.exp(-((eye.distanceTo(middle) / 6) ** 2));
    wind.addScaledVector(eyeSpeed, 0.9 * near);
    /* so do the beads */
    const { uSwarm } = uniforms;
    if (passing) {
      force.set(uSwarm.value.x, uSwarm.value.y, uSwarm.value.z).sub(middle);
      const far = force.length();
      wind.addScaledVector(force.normalize(), 16 * Math.exp(-((far / 5.5) ** 2)));
    }
    wind.addScaledVector(face, lift * 1.5);

    for (let k = 0; k < COUNT; k++) {
      if (!loose[k]) continue;
      const p = k * 3;
      const [x, y, z] = [now[p], now[p + 1], now[p + 2]];
      const flutter = Math.sin(time * 2.7 + x * 1.7 + y * 2.3 + z * 1.9 + phase) * 0.35 + 0.75;
      let [ax, ay, az] = [wind.x * flutter, wind.y * flutter - 9.8, wind.z * flutter];
      const fx = x - finger.x;
      const fy = y - finger.y;
      const fz = z - finger.z;
      const d = fx * fx + fy * fy + fz * fz;
      if (d < 1.4) {
        const push = Math.exp(-d * 3.2);
        ax += stir.x * push;
        ay += stir.y * push;
        az += stir.z * push;
      }
      const damp = 0.9885;
      const nx = x + (x - before[p]) * damp + ax * STEP * STEP;
      const ny = y + (y - before[p + 1]) * damp + ay * STEP * STEP;
      const nz = z + (z - before[p + 2]) * damp + az * STEP * STEP;
      before[p] = x;
      before[p + 1] = y;
      before[p + 2] = z;
      now[p] = nx;
      now[p + 1] = ny;
      now[p + 2] = nz;
    }
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < links.length; i++) {
        const [a, b, rest, stiff] = links[i];
        const [wa, wb] = [loose[a], loose[b]];
        if (wa + wb === 0) continue;
        const [p, q] = [a * 3, b * 3];
        const dx = now[q] - now[p];
        const dy = now[q + 1] - now[p + 1];
        const dz = now[q + 2] - now[p + 2];
        const long = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const k = (((long - rest) / long) * stiff) / (wa + wb);
        now[p] += dx * k * wa;
        now[p + 1] += dy * k * wa;
        now[p + 2] += dz * k * wa;
        now[q] -= dx * k * wb;
        now[q + 1] -= dy * k * wb;
        now[q + 2] -= dz * k * wb;
      }
    }
    /* the wall is behind them */
    for (let k = 0; k < COUNT; k++) {
      const p = k * 3;
      const [x, z] = [now[p] - BOW.x, now[p + 2] - BOW.z];
      const r = Math.hypot(x, z);
      if (r > BOW.radius + 0.62) {
        const s = (BOW.radius + 0.62) / r;
        now[p] = BOW.x + x * s;
        now[p + 2] = BOW.z + z * s;
      }
    }
  }

  function write() {
    sheets.forEach(({ now }, s) => place.set(now, s * COUNT * 3));
    g.getAttribute('position').needsUpdate = true;
    /* normals from the neighbours */
    sheets.forEach(({ now }, s) => {
      for (let j = 0; j < NY; j++) {
        for (let i = 0; i < NX; i++) {
          const at = (a, b) => (clamp(b, 0, NY - 1) * NX + clamp(a, 0, NX - 1)) * 3;
          const [l, r, u, d] = [at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, j + 1)];
          const [ax, ay, az] = [now[r] - now[l], now[r + 1] - now[l + 1], now[r + 2] - now[l + 2]];
          const [bx, by, bz] = [now[u] - now[d], now[u + 1] - now[d + 1], now[u + 2] - now[d + 2]];
          const [x, y, z] = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
          const long = Math.hypot(x, y, z) || 1;
          normal.set([x / long, y / long, z / long], (s * COUNT + j * NX + i) * 3);
        }
      }
    });
    g.getAttribute('normal').needsUpdate = true;
  }

  /* let them settle before anyone sees them */
  finger.set(0, -99, 0);
  for (let i = 0; i < 160; i++) sheets.forEach((sheet) => blow(sheet, i * STEP, finger, false));
  write();

  const posters = {
    meshes: [prints, pegs],
    under: null, // the room of the print under the pointer
    /* sees: whether nothing stands between two places */
    step(dt, { time, camera, ray, active, visible, sees }) {
      /* they rest while nobody can see them */
      const seen = visible && all.intersectsFrustum(camera);
      prints.visible = pegs.visible = visible;
      posters.under = null;
      if (!seen) {
        eyeBefore.set(NaN, NaN, NaN);
        return;
      }
      if (Number.isNaN(eyeBefore.x)) eyeBefore.copy(camera.position);
      eyeSpeed.lerp(
        force.copy(camera.position).sub(eyeBefore).divideScalar(Math.max(dt, 0.004)).clampLength(0, 9),
        0.35,
      );
      eyeBefore.copy(camera.position);

      /* the print under the pointer lifts a little, and moves with it */
      let best = -1;
      stir.set(0, 0, 0);
      if (active) {
        let least = 30;
        sheets.forEach(({ middle, face }, i) => {
          plane.setFromNormalAndCoplanarPoint(face, middle);
          const hit = ray.ray.intersectPlane(plane, force);
          if (!hit) return;
          const across = (hit.x - middle.x) * -face.z + (hit.z - middle.z) * face.x;
          const far = hit.distanceTo(camera.position);
          const on = Math.abs(across) < WIDE / 2 && Math.abs(hit.y - middle.y) < TALL / 2;
          if (on && far < least && sees(camera.position, hit)) {
            least = far;
            best = i;
            finger.copy(hit);
          }
        });
        if (best >= 0 && !Number.isNaN(fingerBefore.x)) {
          stir
            .copy(finger)
            .sub(fingerBefore)
            .divideScalar(Math.max(dt, 0.004))
            .clampLength(0, 14)
            .multiplyScalar(2.6);
          stir.addScaledVector(sheets[best].face, -stir.length() * 0.8);
        }
      }
      if (best < 0) {
        finger.set(0, -99, 0);
        fingerBefore.set(NaN, NaN, NaN);
      } else {
        fingerBefore.copy(finger);
        posters.under = printIds[best];
      }
      sheets.forEach((sheet, i) => {
        sheet.lift = ease(sheet.lift, i === best ? 1 : 0, 7, dt);
        own.uLift.value[i] = sheet.lift;
      });
      if (still) return;
      owed = Math.min(owed + dt, 0.05);
      const passing = uniforms.uSwarm.value.w > 0.01;
      while (owed > STEP) {
        owed -= STEP;
        sheets.forEach((sheet) => blow(sheet, time, camera.position, passing));
      }
      write();
    },
  };
  return posters;
}
