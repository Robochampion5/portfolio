// The small things that fly when the visitor moves: pixels in the inks of his soles, drops of water, and bubbles.
import * as THREE from 'three';
import { still, touch } from '../device.js';
import { GLSL, TANK, WET, clamp, uniforms } from './shared.js';

const CUBES = touch ? 50 : 130;
const BUBBLES = touch ? 60 : 170;
const DROP = 4; // the ink of water, the others are cyan, magenta, yellow and white
const STEPS = uniforms.uSteps.value;

/* a fixed number of things. A new one takes the place of the oldest */
function crowd(count) {
  const all = Array.from({ length: count }, () => ({ age: 9, life: 0 }));
  let next = 0;
  return {
    all,
    get busy() {
      return all.some(({ age, life }) => age < life);
    },
    add(thing) {
      Object.assign(all[next], { age: 0, ...thing });
      next = (next + 1) % count;
    },
  };
}
const { random, PI, sin, cos } = Math;
const between = (a, b) => a + (b - a) * random();

export function buildBits(scene, dust) {
  /* ---------- cubes ---------- */
  const cubes = crowd(CUBES);
  const g = new THREE.InstancedBufferGeometry();
  const box = new THREE.BoxGeometry(1, 1, 1);
  g.setIndex(box.index);
  g.setAttribute('position', box.attributes.position);
  g.setAttribute('normal', box.attributes.normal);
  const list = (count, size) => new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
  const [spot, turn, ink] = [list(CUBES, 4), list(CUBES, 4), list(CUBES, 1)];
  g.setAttribute('spot', spot);
  g.setAttribute('turn', turn);
  g.setAttribute('ink', ink);
  const pixels = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 spot, turn;
        attribute float ink;
        varying vec3 w, n;
        flat varying int m;
        vec3 spin(vec3 p) {
          float c = cos(turn.w), s = sin(turn.w);
          return p * c + cross(turn.xyz, p) * s + turn.xyz * dot(turn.xyz, p) * (1. - c);
        }
        void main() {
          w = spot.xyz + spin(position) * spot.w;
          n = spin(normal);
          m = int(ink + .5);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        const vec3 INKS[5] = vec3[5](vec3(.006, .48, .83), vec3(1., .028, .26), vec3(1., .54, .027), vec3(.83, .82, .77), vec3(.42, .62, .86));
        varying vec3 w, n;
        flat varying int m;
        void main() {
          vec3 q = normalize(n), v = normalize(cameraPosition - w),
            light = (uSky * .10 + inkAt(w.xz) * .8 + vec3(.10, .11, .13)) * (.55 + .45 * q.y + .25 * max(dot(q, v), 0.)) * mix(.35, 1., blackout(w))
              + torchOn(w, q) + swarmOn(w, q);
          if (m == ${DROP}) light = light * 1.7 + .10 + pow(1. - abs(dot(q, v)), 2.) * .3;
          gl_FragColor = vec4(mix(throughWater(INKS[m] * light, w), fogCol(w), fogAmt(w)), 1.);
        }
      `,
    }),
  );
  pixels.frustumCulled = false;
  pixels.visible = false;
  scene.add(pixels);

  /* ---------- bubbles ---------- */
  const air = crowd(BUBBLES);
  const bg = new THREE.BufferGeometry();
  const place = new THREE.BufferAttribute(new Float32Array(BUBBLES * 3), 3);
  const size = new THREE.BufferAttribute(new Float32Array(BUBBLES), 1);
  bg.setAttribute('position', place);
  bg.setAttribute('size', size);
  const bubbles = new THREE.Points(
    bg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uSz: dust },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader:
        GLSL +
        /* glsl */ `
        attribute float size;
        uniform float uSz;
        varying vec3 c;
        varying float big;
        void main() {
          c = (fromAbove(uWater - position.y) * 2.2 + poolLight(position, vec3(0.)) * 1.1) * veil(position);
          vec4 q = viewMatrix * vec4(position, 1.);
          gl_Position = size <= 0. ? vec4(0., 0., 9., 1.) : projectionMatrix * q;
          gl_PointSize = clamp(uSz * size / -q.z, 1., 30.);
          big = smoothstep(3., 8., gl_PointSize);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 c;
        varying float big;
        void main() {
          vec2 q = gl_PointCoord * 2. - 1.;
          float r = length(q);
          if (r > 1.) discard;
          float ring = smoothstep(.55, .92, r) * smoothstep(1., .92, r), glint = smoothstep(.34, .0, distance(q, vec2(-.32, -.42)));
          gl_FragColor = vec4(c * mix(1. - r * r, ring * .8 + glint * 1.5 + .10, big), 1.);
        }
      `,
    }),
  );
  bubbles.frustumCulled = false;
  bubbles.renderOrder = 6;
  bubbles.layers.set(WET);
  bubbles.visible = false;
  scene.add(bubbles);

  /* ---------- where they come from ---------- */
  /* x, y, z: the middle. ring: how far from it. out and up: metres per second. along: what they carry on with */
  function throwUp(
    count,
    { x, y, z, floor = y, ring = 0.15, out, up, along = [0, 0], big, life, water = false },
  ) {
    for (let i = 0; i < count; i++) {
      const a = random() * 2 * PI;
      const far = between(0.35, 1);
      cubes.add({
        x: x + cos(a) * ring * far,
        y: y + 0.02,
        z: z + sin(a) * ring * far,
        vx: cos(a) * out * far + along[0],
        vy: between(0.35, 1) * up,
        vz: sin(a) * out * far + along[1],
        floor,
        size: between(0.55, 1) * big,
        life: between(0.7, 1) * life,
        axis: [random() - 0.5, random() - 0.5, random() - 0.5],
        spin: between(-14, 14),
        ink: water ? DROP : Math.floor(random() * 3.4),
        water,
      });
    }
  }
  function blow(count, { x, y, z, wide, along = [0, 0, 0], big = 0.03 }) {
    for (let i = 0; i < count; i++)
      air.add({
        x: x + between(-wide, wide),
        y: y + between(-wide, wide),
        z: z + between(-wide, wide),
        vx: along[0] + between(-0.25, 0.25),
        vy: along[1],
        vz: along[2] + between(-0.25, 0.25),
        size: big * between(0.25, 1) ** 1.5,
        life: between(1.2, 3.5),
        phase: random() * 7,
      });
  }

  /* rings on the wet floor */
  let ring = 0;
  function ripple(x, z, hard) {
    STEPS[ring].set(x, z, 0, hard);
    ring = (ring + 1) % STEPS.length;
  }

  let owed = 0;
  return {
    parts: [pixels, bubbles],

    /*
      what   jump, land, step, stroke, leap out of the water or splash into it
      hard   how hard, as walk.js and moves.js count it
      m      the body, see walk.js
      side   1 for the left foot, -1 for the right one
      push   gives the water in the stepwell a push: x, z, metres, how hard
    */
    tell(what, hard, { m, side = 0, push }) {
      if (still) return;
      const [s, c] = [sin(m.turn), cos(m.turn)];
      const wades = m.wade > 0.02 && !m.swims;
      const foot = { x: m.x - side * 0.1 * c, y: m.base, z: m.z + side * 0.1 * s };
      const level = uniforms.uWater.value;
      if (what === 'splash') {
        const k = clamp((hard - 0.5) / 6);
        const at = { x: m.x, y: level, z: m.z, ring: 0.38, water: true };
        throwUp(22 + 46 * k, { ...at, out: 1.1 + 1.6 * k, up: 2.4 + 3 * k, big: 0.04, life: 1.2 });
        blow(18 + 50 * k, { x: m.x, y: level - 0.7, z: m.z, wide: 0.4, along: [0, -0.8 - k, 0], big: 0.045 });
        push(m.x, m.z, 0.62, -0.1 - 0.3 * k);
      } else if (what === 'leap') {
        const at = { x: m.x, y: level, z: m.z, ring: 0.36, water: true };
        throwUp(28, { ...at, out: 1, up: 3.2, along: [m.vx * 0.4, m.vz * 0.4], big: 0.036, life: 1.1 });
        push(m.x, m.z, 0.5, -0.16);
      } else if (what === 'stroke') {
        const at = { x: m.x - s * 0.5 * side, y: m.feet + 0.7, z: m.z - c * 0.5 * side };
        if (m.sunk > 0.3) {
          blow(5 + 5 * hard, { ...at, wide: 0.16, along: [m.vx * 0.3, 0, m.vz * 0.3] });
          return;
        }
        throwUp(4 + 5 * hard, {
          ...at,
          y: level,
          ring: 0.1,
          out: 0.5,
          up: 1.2 + 0.8 * hard,
          big: 0.022,
          life: 0.7,
          water: true,
        });
        push(at.x, at.z, 0.3, -0.05 - 0.05 * hard);
      } else if (wades) {
        const k = what === 'land' ? clamp(hard / 7) : 0.25 + 0.4 * hard;
        const at = { ...foot, y: level, ring: 0.12, along: [m.vx * 0.3, m.vz * 0.3], water: true };
        throwUp(3 + 16 * k, { ...at, out: 0.6 + k, up: 1 + 2 * k, big: 0.024, life: 0.8 });
        push(foot.x, foot.z, 0.3 + 0.2 * k, -0.05 - 0.14 * k);
      } else if (what === 'land') {
        const k = clamp((hard - 2) / 8);
        throwUp(4 + 14 * k, {
          ...foot,
          ring: 0.2,
          out: 0.7 + 1.3 * k,
          up: 0.7 + 1.3 * k,
          big: 0.03,
          life: 0.75,
        });
        ripple(m.x, m.z, 0.6 + 0.7 * k);
      } else if (what === 'jump') {
        throwUp(4 + 3 * hard, {
          ...foot,
          out: 0.6,
          up: 0.8,
          along: [m.vx * 0.12, m.vz * 0.12],
          big: 0.024,
          life: 0.55,
        });
        ripple(m.x, m.z, 0.6);
      } else if (what === 'step') {
        ripple(foot.x - s * 0.2, foot.z - c * 0.2, 0.25 + 0.45 * hard);
        if (hard > 0.75)
          throwUp(2, {
            ...foot,
            ring: 0.05,
            out: 0.25,
            up: 1,
            along: [s * 0.5, c * 0.5],
            big: 0.022,
            life: 0.5,
          });
      }
    },

    step(dt, { m, on }) {
      for (const step of STEPS) step.z = Math.min(9, step.z + dt);
      if (still) return;
      /* braking hard, his soles leave a trail */
      owed = on && m.skid > 0.25 && !m.wade ? owed + dt * 55 * m.skid : 0;
      while (owed > 1) {
        owed--;
        const ahead = 0.25 / Math.max(0.5, Math.hypot(m.vx, m.vz));
        const from = { x: m.x + m.vx * ahead, y: m.base, z: m.z + m.vz * ahead };
        const along = [m.vx * 0.45, m.vz * 0.45];
        throwUp(1, { ...from, ring: 0.16, out: 0.4, up: 1.3, along, big: 0.026, life: 0.6 });
      }

      const level = uniforms.uWater.value;
      const inTank = (q) => q.x > TANK.x0 && q.x < TANK.x1 && q.z > TANK.z0 && q.z < TANK.z1;
      pixels.visible = cubes.busy;
      if (pixels.visible) {
        cubes.all.forEach((q, i) => {
          q.age += dt;
          if (q.age >= q.life) {
            spot.setW(i, 0);
            return;
          }
          q.vy -= 9.8 * dt;
          q.x += q.vx * dt;
          q.y += q.vy * dt;
          q.z += q.vz * dt;
          if (q.water) {
            if (q.vy < 0 && (inTank(q) ? q.y < Math.max(level, q.floor) : q.y < q.floor)) q.age = q.life;
          } else if (q.y < q.floor + q.size / 2) {
            /* it bounces a little, and slides to a stop */
            q.y = q.floor + q.size / 2;
            q.vy = Math.abs(q.vy) > 0.5 ? Math.abs(q.vy) * 0.38 : 0;
            q.vx *= 0.6;
            q.vz *= 0.6;
            q.spin *= 0.4;
          }
          const left = 1 - q.age / q.life;
          const long = Math.hypot(...q.axis) || 1;
          spot.setXYZW(i, q.x, q.y, q.z, q.size * clamp(left * 3));
          turn.setXYZW(i, ...q.axis.map((v) => v / long), q.spin * q.age);
          ink.setX(i, q.ink);
        });
        spot.needsUpdate = turn.needsUpdate = ink.needsUpdate = true;
      }

      const under = uniforms.uDive.value > 0.5;
      const some = air.busy;
      bubbles.visible = under && some;
      if (some) {
        const drag = Math.exp(-2.4 * dt);
        air.all.forEach((q, i) => {
          q.age += dt;
          const gone = q.age >= q.life || q.y > level - 0.03;
          if (gone) q.age = q.life;
          else {
            const rise = 0.35 + 9 * q.size;
            q.vx *= drag;
            q.vz *= drag;
            q.vy = rise + (q.vy - rise) * drag;
            q.x += (q.vx + 0.12 * sin(q.age * 9 + q.phase)) * dt;
            q.y += q.vy * dt;
            q.z += (q.vz + 0.12 * cos(q.age * 8 + q.phase)) * dt;
          }
          place.setXYZ(i, q.x ?? 0, q.y ?? 0, q.z ?? 0);
          size.setX(i, gone ? 0 : q.size * clamp((q.life - q.age) * 4));
        });
        place.needsUpdate = size.needsUpdate = true;
      }
    },
  };
}
