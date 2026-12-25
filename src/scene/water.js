// The water in the stepwell: a small wave simulation, a surface that mirrors the room, and three spouts that fill it.
import * as THREE from 'three';
import { still, touch } from '../device.js';
import { GLSL, WELL, clamp, ease, uniforms, vec3 } from './shared.js';

const GRID = touch ? [192, 100] : [384, 200];
const WIDE = WELL.x1 - WELL.x0;
const DEEP = WELL.z1 - WELL.z0;
const SPOUTS = [18.6, 24.4, 28.6];
const LIP = { y: 2.78, z: -22.52, push: 1.75 }; // where the water leaves the spouts, and how fast
const DROPS = 5; // new ripples per step, at most
const f = (n) => n.toFixed(3);
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const attr = (g, name, a, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));

/* height of the ground under the water. Inside each square you stand on the depth that is written on the next one */
const bottom = (well) => /* glsl */ `
  float ground(vec2 p) {
    float y = 0.;
    ${well.map(([x0, x1, z0, z1], i) => `if (p.x > ${f(x0)} && p.x < ${f(x1)} && p.y > ${f(z0)} && p.y < ${f(z1)}) y = ${f(well[i + 1]?.[4] ?? WELL.floor)};`).join('\n    ')}
    return y;
  }
`;

export function buildWater(scene, renderer, building, floor) {
  const store = () =>
    new THREE.WebGLRenderTarget(...GRID, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
  let [now, next] = [store(), store()];

  /* ---------- the waves: height and speed on a grid ---------- */
  const s = {
    tH: { value: null },
    uSpots: { value: Array.from({ length: DROPS + 5 }, () => new THREE.Vector4()) }, // x, z, radius, push
    uStir: { value: new THREE.Vector4() }, // the line the pointer or the visitor went along
    uStirBy: { value: 0 },
    uT: uniforms.uT,
    uFlow: { value: 0 },
  };
  const world = new THREE.Scene();
  const eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: s,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tH;
        uniform vec4 uSpots[${DROPS + 5}], uStir;
        uniform float uStirBy, uT, uFlow;
        varying vec2 u;
        void main() {
          vec2 e = 1. / vec2(${GRID.map((n) => n.toFixed(1))});
          vec4 c = texture2D(tH, u);
          float around = texture2D(tH, u + vec2(e.x, 0.)).r + texture2D(tH, u - vec2(e.x, 0.)).r
            + texture2D(tH, u + vec2(0., e.y)).r + texture2D(tH, u - vec2(0., e.y)).r;
          float v = (c.g + (around * .25 - c.r) * .62) * .991, h = (c.r + v) * .9985;
          vec2 p = vec2(${f(WELL.x0)}, ${f(WELL.z0)}) + u * vec2(${f(WIDE)}, ${f(DEEP)});
          float foam = c.b * .984;
          for (int i = 0; i < ${DROPS + 5}; i++) {
            vec4 q = uSpots[i];
            if (q.w == 0.) continue;
            float d = length(p - q.xy) / q.z;
            v += q.w * exp(-d * d * 3.) * (1. - 1.6 * d * d);
            if (q.z > .5 && q.z < 1.) foam += .10 * uFlow * exp(-d * d * 2.2);
          }
          if (uStirBy > .001) {
            vec2 a = uStir.xy, b = uStir.zw - a;
            float k = clamp(dot(p - a, b) / (dot(b, b) + 1e-5), 0., 1.), d = length(p - a - b * k) / .42;
            v -= uStirBy * exp(-d * d) * .055;
            foam += uStirBy * exp(-d * d * 2.) * .05;
          }
          // foam drifts away from the spouts
          foam = mix(foam, texture2D(tH, u - vec2(.0, .0011)).b, .5);
          gl_FragColor = vec4(clamp(h, -.6, .6), clamp(v, -.5, .5), clamp(foam, 0., 1.), 1.);
        }
      `,
    }),
  );
  quad.frustumCulled = false;
  world.add(quad);
  for (const target of [now, next]) {
    renderer.setRenderTarget(target);
    renderer.clear();
  }
  renderer.setRenderTarget(null);

  /* ---------- the surface ---------- */
  const w = {
    ...uniforms,
    tH: s.tH,
    tR: building.own.tR,
    tC: building.own.tC,
    uRM: building.own.uRM,
  };
  const g = new THREE.PlaneGeometry(WIDE, DEEP);
  g.rotateX(-Math.PI / 2);
  g.translate((WELL.x0 + WELL.x1) / 2, 0, (WELL.z0 + WELL.z1) / 2);
  const surface = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: w,
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uWater;
        uniform mat4 uRM;
        varying vec3 w;
        varying vec4 vR;
        void main() {
          w = vec3(position.x, uWater, position.z);
          vR = uRM * vec4(w, 1.);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        bottom(floor.well) +
        /* glsl */ `
        uniform sampler2D tH, tR, tC;
        varying vec3 w;
        varying vec4 vR;
        void main() {
          vec2 u = (w.xz - vec2(${f(WELL.x0)}, ${f(WELL.z0)})) / vec2(${f(WIDE)}, ${f(DEEP)}), e = 1. / vec2(${GRID.map((n) => n.toFixed(1))});
          vec4 c = texture2D(tH, u);
          vec2 slope = vec2(texture2D(tH, u + vec2(e.x, 0.)).r - texture2D(tH, u - vec2(e.x, 0.)).r,
            texture2D(tH, u + vec2(0., e.y)).r - texture2D(tH, u - vec2(0., e.y)).r) * 2.6;
          vec3 eye = cameraPosition - w;
          float far = length(eye);
          eye /= far;
          // small wind waves on top of the simulated ones, calmer in the distance
          vec2 p = w.xz;
          float calm = 1. / (1. + far * .10);
          slope += (vec2(texture2D(tC, p * .23 + vec2(uT * .021, uT * .013)).r, texture2D(tC, p * .23 + vec2(-uT * .017, uT * .019) + .5).r) - .62) * .34 * calm;
          slope += (vec2(texture2D(tC, p * .71 + vec2(-uT * .045, uT * .031)).r, texture2D(tC, p * .71 + vec2(uT * .039, -uT * .028) + .3).r) - .62) * .17 * calm;
          vec3 n = normalize(vec3(-slope.x, 1., -slope.y));
          float facing = abs(dot(n, eye)), fres = .025 + .975 * pow(1. - facing, 4.2);
          vec3 view = (viewMatrix * vec4(n, 0.)).xyz;
          vec2 uv = vR.xy / vR.w + view.xy * vec2(.085, .13) - vec2(0., (viewMatrix * vec4(0., 1., 0., 0.)).y * .13);
          uv = clamp(uv, .002, .998);
          vec3 R = textureLod(tR, uv, 0.).rgb * .55 + textureLod(tR, uv + n.xz * .012, 1.).rgb * .30 + textureLod(tR, uv, 3.).rgb * .15;
          vec3 ink = inkAt(w.xz);
          // foam where the water touches the steps, and around the spouts
          float deep = uWater + c.r * .12 - ground(w.xz), grain = texture2D(tC, p * .55 + slope * .12 + uT * .008).r * texture2D(tC, p * 1.3 - uT * .01).r * 2.4,
            shore = 0.;
          for (int i = 0; i < 4; i++) {
            vec2 o = vec2(float(i & 1), float(i >> 1)) * 2. - 1.;
            shore += step(uWater, ground(w.xz + o * (.10 + .10 * grain + c.r * .3)) + .002);
          }
          shore = min(shore, 1.) * step(.02, deep);
          float foam = clamp(shore * (.25 + .75 * grain) * .55 + smoothstep(.12, .85, c.b * (.35 + grain)) * .8, 0., 1.);
          vec3 A = uSky * .16 + ink * 1.5 + uLamp * .03 + swarmOn(w, vec3(0., 1., 0.)) + torchOn(w, vec3(0., 1., 0.));
          vec3 col = R * fres * 1.45;
          // crests catch the light of the windows
          col += (uSky * .10 + ink * .7) * pow(max(slope.x * .6 - slope.y * .9, 0.), 1.5) * 1.6 * calm;
          col += A * foam * .52;
          // light scattered by the water itself
          col += (ink * .040 + vec3(.0004, .0010, .0020)) * (1. - fres);
          float alpha = clamp(fres * .94 + foam * .7 + .06, 0., 1.);
          col = mix(col, fogCol(w) * alpha, fogAmt(w)) * lit(w);
          gl_FragColor = vec4(col, alpha * lit(w));
        }
      `,
    }),
  );
  surface.frustumCulled = false;
  surface.renderOrder = 2;
  scene.add(surface);

  /* ---------- the spouts: a sheet of water in an arc ---------- */
  const flow = { value: 0 }; // 0 closed, 1 open
  const front = { value: 0 }; // seconds since they opened, so the first water falls down
  const [LONG, ROUND] = [26, 12];
  const S = [];
  const A = [];
  const I = [];
  SPOUTS.forEach((x, k) => {
    const first = S.length / 4;
    for (let i = 0; i <= LONG; i++) {
      for (let j = 0; j <= ROUND; j++) {
        S.push(i / LONG, j / ROUND, x, k);
        A.push(0, 0, 0);
      }
    }
    for (let i = 0; i < LONG; i++) {
      for (let j = 0; j < ROUND; j++) {
        const a = first + i * (ROUND + 1) + j;
        I.push(a, a + 1, a + ROUND + 2, a, a + ROUND + 2, a + ROUND + 1);
      }
    }
  });
  const jets = new THREE.BufferGeometry();
  attr(jets, 'position', A, 3);
  attr(jets, 'q', S, 4);
  jets.setIndex(I);
  const FALL = /* glsl */ `
    // seconds of falling down to the water
    float fallTime() {
      return sqrt(max(${f(LIP.y)} - max(uWater, ${f(WELL.floor)}), .1) / 4.9);
    }
  `;
  const spout = new THREE.Mesh(
    jets,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, tC: building.own.tC, uFlow: flow, uFront: front },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader:
        GLSL +
        FALL +
        /* glsl */ `
        attribute vec4 q;
        uniform float uFlow;
        varying vec3 w, n;
        varying vec3 s;
        void main() {
          float t = q.x * fallTime(), a = q.y * 6.2832, thin = 1. / (1. + t * 2.2);
          vec3 c = vec3(q.z, ${f(LIP.y)} - 4.9 * t * t, ${f(LIP.z)} + ${f(LIP.push)} * t);
          float wob = sin(t * 13. - uT * 17. + q.w * 2.) * .018 * t + sin(a * 3. + t * 21. - uT * 23.) * .020 * t;
          vec2 r = vec2(.34 * mix(1., .60, smoothstep(0., .9, t)) + .05 * t, .062 * (.6 + .4 * thin) + .05 * t) * (.35 + .65 * uFlow) + wob;
          vec3 along = normalize(vec3(0., -9.8 * t, ${f(LIP.push)})), back = normalize(cross(along, vec3(1., 0., 0.)));
          n = normalize(vec3(cos(a) / r.x, 0., 0.) + back * sin(a) / r.y);
          w = c + vec3(cos(a) * r.x, 0., 0.) + back * sin(a) * r.y;
          s = vec3(q.y, t, q.w);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform sampler2D tC;
        uniform float uFlow, uFront;
        varying vec3 w, n, s;
        void main() {
          if (uFlow < .01 || s.y > uFront) discard;
          vec3 eye = normalize(cameraPosition - w), m = normalize(n);
          float side = abs(dot(m, eye)), y = s.y * 1.1 - uT * 1.55;
          float streak = texture2D(tC, vec2(s.x * 1.4 + s.z * .3, y * .16)).r * .6 + texture2D(tC, vec2(s.x * 3.7, y * .33 + .2)).r * .4;
          float torn = smoothstep(.52 + .16 * s.y, .80, streak + .10 * (1. - s.y)), rim = pow(1. - side, 3.2);
          vec3 A = uSky * .13 + inkAt(w.xz) * 1.5 + uLamp * .02;
          vec3 col = A * (rim * .75 + torn * torn * (.35 + .75 * s.y) + .035);
          float alpha = clamp(torn * .34 + rim * .30 + .05, 0., .8) * mix(.6, 1., uFlow);
          float edge = smoothstep(uFront, uFront - .08, s.y);
          gl_FragColor = vec4(col * edge * uFlow, alpha * edge * uFlow) * lit(w);
        }
      `,
    }),
  );
  spout.frustumCulled = false;
  spout.renderOrder = 3;
  scene.add(spout);

  /* spray where they hit */
  const n = touch ? 70 : 170;
  const D = [];
  for (let k = 0; k < SPOUTS.length; k++)
    for (let i = 0; i < n; i++) D.push(Math.random(), Math.random(), Math.random(), SPOUTS[k]);
  const sg = new THREE.BufferGeometry();
  attr(sg, 'position', new Array((D.length / 4) * 3).fill(0), 3);
  attr(sg, 'q', D, 4);
  const spray = new THREE.Points(
    sg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uFlow: flow, uFront: front, uSz: building.dust },
      ...additive,
      vertexShader:
        GLSL +
        FALL +
        /* glsl */ `
        attribute vec4 q;
        uniform float uFlow, uFront, uSz;
        varying vec3 c;
        void main() {
          float T = .62, x = fract(uT / T + q.x), t = x * T, a = fract(q.y * 7.7 + floor(uT / T + q.x) * .618) * 6.2832, v = .4 + 1.3 * q.z, land = fallTime();
          vec3 p = vec3(q.w, max(uWater, ${f(WELL.floor)}) + (1.2 + 2.1 * q.y) * t - 4.9 * t * t, ${f(LIP.z)} + ${f(LIP.push)} * land);
          p.xz += vec2(cos(a), sin(a)) * v * t + vec2(q.z - .5, q.x - .5) * vec2(.55, .18);
          float on = step(land, uFront) * uFlow * step(max(uWater, ${f(WELL.floor)}), p.y + .01);
          c = (uSky * .16 + inkAt(p.xz) * 2.2) * (1. - x) * on * (.3 + .7 * q.y) * lit(p);
          vec4 m = viewMatrix * vec4(p, 1.);
          gl_Position = on < .01 ? vec4(0., 0., 9., 1.) : projectionMatrix * m;
          gl_PointSize = clamp(uSz * (.012 + .016 * q.z) / -m.z, 1., 9.);
        }
      `,
      fragmentShader:
        'varying vec3 c; void main() { gl_FragColor = vec4(c * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.); }',
    }),
  );
  spray.frustumCulled = false;
  spray.renderOrder = 4;
  scene.add(spray);

  /* ---------- every frame ---------- */
  const plane = new THREE.Plane(vec3(0, 1, 0), 0);
  const hit = vec3();
  const was = new THREE.Vector2(NaN, NaN);
  let owed = 0;
  return {
    meshes: [surface],
    get wet() {
      return uniforms.uWater.value > WELL.floor;
    },
    step(dt, { time, ray, flood, open, walker, visible }) {
      surface.visible = spray.visible = visible && uniforms.uWater.value > WELL.floor;
      spout.visible = visible && flow.value > 0.01;
      spray.visible &&= spout.visible;
      flow.value = ease(flow.value, open ? 1 - 0.45 * clamp((flood - 0.9) * 10) : 0, open ? 2.2 : 1.4, dt);
      front.value = flow.value > 0.01 ? front.value + dt : 0;
      if (!surface.visible || still) return;

      owed = Math.min(owed + dt, 0.05);
      const falling = Math.sqrt((LIP.y - uniforms.uWater.value) / 4.9);
      while (owed > 1 / 60) {
        owed -= 1 / 60;
        s.uSpots.value.forEach((spot, i) => {
          if (i < DROPS) {
            /* rain */
            const hard = 0.35 + 0.65 * flood;
            if (Math.random() < hard)
              spot.set(
                WELL.x0 + Math.random() * WIDE,
                WELL.z0 + Math.random() * DEEP,
                0.16 + Math.random() * 0.1,
                -0.11 - Math.random() * 0.1,
              );
            else spot.w = 0;
          } else if (i < DROPS + 3) {
            const x = SPOUTS[i - DROPS];
            const shake = Math.sin(time * 31 + i * 2) * 0.5 + Math.sin(time * 47 + i) * 0.5;
            spot.set(
              x + shake * 0.16,
              LIP.z + LIP.push * falling + Math.sin(time * 39 + i) * 0.08,
              0.55,
              front.value > falling ? (-0.05 + shake * 0.085) * flow.value : 0,
            );
          } else if (i === DROPS + 3)
            spot.set(26, -18.2, 1.7, Math.sin(time * 1.9) * 0.0035 * flood); // the car bobs
          else spot.w = 0;
        });
        s.uFlow.value = flow.value;
        s.tH.value = now.texture;
        renderer.setRenderTarget(next);
        renderer.render(world, eye);
        [now, next] = [next, now];
        s.uStirBy.value = 0;
      }
      renderer.setRenderTarget(null);
      s.tH.value = now.texture;

      /* the pointer, or whoever wades through, pushes the water */
      plane.constant = -uniforms.uWater.value;
      const at =
        walker && walker.x > WELL.x0 ? hit.set(walker.x, 0, walker.z) : ray.ray.intersectPlane(plane, hit);
      if (at && at.x > WELL.x0 && at.x < WELL.x1 && at.z > WELL.z0 && at.z < WELL.z1) {
        const gone = Math.hypot(at.x - was.x, at.z - was.y);
        if (gone < 4 && gone > 0.004) {
          s.uStir.value.set(was.x, was.y, at.x, at.z);
          s.uStirBy.value = clamp((gone / Math.max(dt, 0.004)) * 0.16, 0, walker ? 1.4 : 1);
        }
        was.set(at.x, at.z);
      } else was.set(NaN, NaN);
    },
  };
}
