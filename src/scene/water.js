// The water in the stepwell: a surface with natural waves, moved by everything that touches it, seen from above and from below.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { still, touch } from '../device.js';
import { GLSL, POOL_LAMPS, TANK, WELL, WET, clamp, uniforms, vec3 } from './shared.js';
import { LIP, SPOUTS, buildSpouts } from './spouts.js';
import { buildWaves } from './waves.js';

const GRID = touch ? [220, 122] : [440, 244];
const WIDE = TANK.x1 - TANK.x0;
const DEEP = TANK.z1 - TANK.z0;
const DROPS = 5; // new ripples per step, at most
const f = (n) => n.toFixed(3);

/* height of the ground under the water. Inside each square you stand on the depth that is written on the next one */
const bottom = (well) => /* glsl */ `
  float ground(vec2 p) {
    float y = 0.;
    ${well.map(([x0, x1, z0, z1], i) => `if (p.x > ${f(x0)} && p.x < ${f(x1)} && p.y > ${f(z0)} && p.y < ${f(z1)}) y = ${f(well[i + 1]?.[4] ?? WELL.floor)};`).join('\n    ')}
    return y;
  }
`;

/* foam: the walls between bubbles, large and small, on a tile without seams */
function foamTexture() {
  const size = 256;
  const data = new Uint8Array(size * size * 2);
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  [9, 23].forEach((cells, channel) => {
    const dots = Array.from({ length: cells * cells }, () => [random(), random()]);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [u, v] = [(x / size) * cells, (y / size) * cells];
        let [one, two] = [9, 9];
        for (let j = -1; j < 2; j++) {
          for (let i = -1; i < 2; i++) {
            const [a, b] = [Math.floor(u) + i, Math.floor(v) + j];
            const dot = dots[((b + cells) % cells) * cells + ((a + cells) % cells)];
            const far = Math.hypot(a + dot[0] - u, b + dot[1] - v);
            if (far < one) [one, two] = [far, one];
            else if (far < two) two = far;
          }
        }
        data[(y * size + x) * 2 + channel] = 255 * clamp(1 - (two - one) * 2.1);
      }
    }
  });
  const t = new THREE.DataTexture(data, size, size, THREE.RGFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/* round lamps in the walls, like in a swimming pool. Their light is worked out in shared.js */
function buildLamps(scene) {
  const g = new THREE.CircleGeometry(0.2, 40);
  const lamps = new THREE.InstancedMesh(
    g,
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 q;
        varying vec3 w;
        void main() {
          q = position.xy / .2;
          w = (instanceMatrix * vec4(position, 1.)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        varying vec2 q;
        varying vec3 w;
        void main() {
          float r = length(q), rim = smoothstep(.78, .82, r) * smoothstep(1., .96, r), glass = smoothstep(.80, .74, r),
            ribs = .75 + .25 * cos(q.x * 42.);
          vec3 c = vec3(.07, .075, .085) * (uSky * .12 + inkAt(w.xz) * 1.2 + uLamp * .03) * (rim * 2.2 + glass * .35 * ribs);
          c += vec3(.80, .97, 1.) * uPool * (glass * mix(ribs, 1., .5) * (1.6 + 4.5 * exp(-r * r * 3.)) + rim * .6);
          gl_FragColor = vec4(throughWater(c, w) * lit(w), 1.);
        }
      `,
    }),
    POOL_LAMPS.length,
  );
  const spot = new THREE.Object3D();
  POOL_LAMPS.forEach(([x, y, z, a, b], i) => {
    spot.position.set(x, y, z);
    spot.rotation.y = Math.atan2(a, b);
    spot.updateMatrix();
    lamps.setMatrixAt(i, spot.matrix);
  });
  lamps.frustumCulled = false;
  scene.add(lamps);
}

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
  const waves = buildWaves(renderer);

  /* ---------- everything that disturbs it: height and speed on a grid ---------- */
  const s = {
    tH: { value: null },
    uSpots: { value: Array.from({ length: DROPS + 5 }, () => new THREE.Vector4()) }, // x, z, radius, push
    uStir: { value: new THREE.Vector4() }, // the line the pointer or the visitor went along
    uStirBy: { value: 0 },
    uT: uniforms.uT,
    uFlow: { value: 0 },
    uRush: { value: 0 },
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
        uniform float uStirBy, uT, uFlow, uRush;
        varying vec2 u;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
        }
        void main() {
          vec2 e = 1. / vec2(${GRID.map((n) => n.toFixed(1))});
          vec4 c = texture2D(tH, u);
          float around = texture2D(tH, u + vec2(e.x, 0.)).r + texture2D(tH, u - vec2(e.x, 0.)).r
            + texture2D(tH, u + vec2(0., e.y)).r + texture2D(tH, u - vec2(0., e.y)).r;
          float v = (c.g + (around * .25 - c.r) * .62) * .991, h = (c.r + v) * .9985;
          vec2 p = vec2(${f(TANK.x0)}, ${f(TANK.z0)}) + u * vec2(${f(WIDE)}, ${f(DEEP)});
          float foam = c.b * mix(.984, .994, uRush);
          for (int i = 0; i < ${DROPS + 5}; i++) {
            vec4 q = uSpots[i];
            if (q.w == 0.) continue;
            float d = length(p - q.xy) / q.z;
            v += q.w * exp(-d * d * 3.) * (1. - 1.6 * d * d);
            if (q.z > .5 && q.z < 1.) foam += .14 * uFlow * exp(-d * d * 1.8);
          }
          if (uStirBy > .001) {
            vec2 a = uStir.xy, b = uStir.zw - a;
            float k = clamp(dot(p - a, b) / (dot(b, b) + 1e-5), 0., 1.), d = length(p - a - b * k) / .42;
            v -= uStirBy * exp(-d * d) * .055;
            foam += uStirBy * exp(-d * d * 2.) * .05;
          }
          // the rush of the water: it boils a little everywhere, and leaves foam
          if (uRush > .01) {
            vec2 id = floor(p * 1.7 + vec2(uT * 1.3, -uT)), q = fract(p * 1.7 + vec2(uT * 1.3, -uT)) - .5;
            float pick = hash(id + floor(uT * 6.));
            v += uRush * step(.86, pick) * (pick - .93) * .55 * exp(-dot(q, q) * 14.);
            foam += uRush * step(.9, pick) * .035 * exp(-dot(q, q) * 9.);
          }
          // foam drifts, and spreads out in swirls
          vec2 swirl = vec2(sin(p.y * 1.3 + uT * .5) + sin(p.y * .6 - uT * .3), sin(p.x * 1.1 - uT * .4) + sin(p.x * .7 + uT * .35)) * .0009;
          foam = mix(foam, texture2D(tH, u - swirl - vec2(0., .0006)).b, .5);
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
  const behind = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    depthBuffer: false,
  }); // everything else in the picture
  const w = {
    ...uniforms,
    tH: s.tH,
    tR: building.own.tR,
    uRM: building.own.uRM,
    tBehind: { value: behind.texture },
    tFoam: { value: foamTexture() },
    uView: { value: new THREE.Matrix4() },
  };
  const g = new THREE.PlaneGeometry(WIDE, DEEP);
  g.rotateX(-Math.PI / 2);
  g.translate((TANK.x0 + TANK.x1) / 2, 0, (TANK.z0 + TANK.z1) / 2);
  const surface = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: w,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uWater;
        uniform mat4 uRM;
        varying vec3 w;
        varying vec4 vR, vS;
        void main() {
          w = vec3(position.x, uWater, position.z);
          vR = uRM * vec4(w, 1.);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
          vS = gl_Position;
        }
      `,
      fragmentShader:
        GLSL +
        bottom(floor.well) +
        /* glsl */ `
        uniform sampler2D tH, tR, tBehind, tFoam;
        uniform mat4 uView;
        varying vec3 w;
        varying vec4 vR, vS;
        vec3 seen(vec2 uv, float lod) {
          return textureLod(tBehind, clamp(uv, .003, .997), lod).rgb;
        }
        void main() {
          vec2 p = w.xz, u = (p - vec2(${f(TANK.x0)}, ${f(TANK.z0)})) / vec2(${f(WIDE)}, ${f(DEEP)}), e = 1. / vec2(${GRID.map((n) => n.toFixed(1))});
          vec4 c = texture2D(tH, u);
          vec2 slope = vec2(texture2D(tH, u + vec2(e.x, 0.)).r - texture2D(tH, u - vec2(e.x, 0.)).r,
            texture2D(tH, u + vec2(0., e.y)).r - texture2D(tH, u - vec2(0., e.y)).r) * 2.6;
          // the natural waves, at three sizes that are turned against each other so that nothing repeats
          mat2 a = mat2(.788, .616, -.616, .788), b = mat2(.391, -.920, .920, .391);
          slope += texture2D(tWaves, p / 4.6).xy * .62 + texture2D(tWaves, a * p / 8.3 + .37).xy * a * .55 + texture2D(tWaves, b * p / 2.3 + .71).xy * b * .34;
          vec3 eye = cameraPosition - w, n = normalize(vec3(-slope.x, 1., -slope.y));
          float far = length(eye);
          eye /= far;
          vec2 here = vS.xy / vS.w * .5 + .5, mirror = vR.xy / vR.w;
          vec3 view = (viewMatrix * vec4(n, 0.)).xyz, flat_ = (viewMatrix * vec4(0., 1., 0., 0.)).xyz;
          vec2 tilt = view.xy - flat_.xy;

          // foam: bubbles where it is thin, a blanket where it is thick
          float amount = c.b, deep = uWater - ground(p), shore = 0.;
          for (int i = 0; i < 4; i++) {
            vec2 o = vec2(float(i & 1), float(i >> 1)) * 2. - 1.;
            shore += step(uWater, ground(p + o * (.09 + .5 * abs(c.r) + .03 * slope.x)) + .002);
          }
          vec2 rim = min(p - vec2(${f(TANK.x0)}, ${f(TANK.z0)}), vec2(${f(TANK.x1)}, ${f(TANK.z1)}) - p);
          shore = max(min(shore, 1.) * step(.02, deep), smoothstep(.16, .0, min(rim.x, rim.y) - slope.y * .05) * .7);
          vec2 q = p + slope * .16 + c.r * .4;
          float cells = texture2D(tFoam, q * .43 + uT * .004).r * .62 + texture2D(tFoam, q * .71 - uT * .003).g * .55;
          float foam = smoothstep(1. - amount * .95, 1.45 - amount * .9, cells) * smoothstep(.02, .25, amount);
          foam = max(foam, shore * (.18 + .5 * uStirred) * smoothstep(.35, .95, cells));

          vec3 col;
          if (cameraPosition.y > uWater) {
            // from above: the room mirrored, and the bottom bent by the waves
            float facing = max(dot(n, eye), 0.), fres = .020 + .980 * pow(1. - facing, 5.), sunk = clamp(deep / (far * .32 + .6), 0., 1.);
            vec2 at = clamp(mirror + tilt * vec2(.30, .42), .002, .998);
            float blur = smoothstep(3., 15., far) * 1.6;
            vec3 R = textureLod(tR, at, blur).rgb * .7 + textureLod(tR, at + tilt * .06, blur + 1.6).rgb * .3;
            col = mix(seen(here + tilt * vec2(.20, .20) * sunk, .4 * uStirred), R * 1.12, fres);
            // crests catch the light of the windows
            col += (uSky * .10 + inkAt(p) * .7) * pow(max(slope.x * .6 - slope.y * .9, 0.), 1.5) * .9 / (1. + far * .10);
          } else {
            // from below: a round window to the world above, and around it a mirror
            float facing = max(dot(n, -eye), 0.), sine = 1.77 * (1. - facing * facing), cosine = sqrt(max(1. - sine, 0.)),
              fres = sine > .999 ? 1. : mix(.020 + .980 * pow(1. - cosine, 5.), 1., smoothstep(.97, 1., sine));
            vec3 out_ = refract(-eye, -n, 1.33);
            vec4 to = uView * vec4(w + (sine < 1. ? out_ : -eye) * 2.6, 1.);
            vec3 T = seen(mix(here + tilt * .16, to.xy / to.w * .5 + .5, .55 * step(.01, to.w)), .3);
            vec2 at = mirror + tilt * vec2(.34, .46);
            // where the mirror has no picture there is only blue
            float blank = smoothstep(.47, .53, max(abs(at.x - .5), abs(at.y - .5)));
            vec3 R = mix(textureLod(tR, clamp(at, .002, .998), .4 + uStirred).rgb, waterGlow(reflect(-eye, -n), vec2(0., 9.)) * 1.6, blank)
              * dimmed(far) + waterGlow(-eye, vec2(0., far));
            col = mix(T * 1.12, R, fres);
            // the light that is about to come in glitters along the rim of the window
            col += (uSky * .16 + uInks[4] * 1.2 + vec3(.03, .04, .045)) * smoothstep(.72, 1.02, sine) * smoothstep(1.35, 1.02, sine) * dimmed(far) * .34;
          }
          vec3 light = uSky * .15 + uInks[4] * 1.25 + vec3(.03, .035, .04) + uLamp * .03 + swarmOn(w, vec3(0., 1., 0.));
          col = mix(col, light * (.30 + .34 * cells) * (cameraPosition.y > uWater ? vec3(1.) : dimmed(far) * .7), clamp(foam, 0., 1.) * .80);
          gl_FragColor = vec4(mix(mix(col, fogCol(w), fogAmt(w) * step(uWater, cameraPosition.y)), vec3(0.), 1. - lit(w)), 1.);
        }
      `,
    }),
  );
  surface.frustumCulled = false;
  surface.renderOrder = 2;
  surface.layers.set(WET);
  scene.add(surface);

  const spouts = buildSpouts(scene, building);
  buildLamps(scene);

  /* ---------- drawing it: first a copy of the picture so far, then the water over it ---------- */
  const copy = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { t: { value: null } },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader:
        'uniform sampler2D t; varying vec2 u; void main() { gl_FragColor = vec4(min(texture2D(t, u).rgb, 40.), 1.); }',
    }),
  );
  class WaterPass extends Pass {
    constructor(camera) {
      super();
      this.camera = camera;
      this.needsSwap = false;
      this.enabled = false;
    }
    setSize(width, height) {
      behind.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    }
    render(renderer_, writeBuffer, readBuffer) {
      copy.material.uniforms.t.value = readBuffer.texture;
      renderer_.setRenderTarget(behind);
      copy.render(renderer_);
      const { autoClear } = renderer_;
      renderer_.autoClear = false;
      renderer_.setRenderTarget(readBuffer);
      w.uView.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      this.camera.layers.set(WET);
      renderer_.render(scene, this.camera);
      this.camera.layers.set(0);
      renderer_.autoClear = autoClear;
    }
  }

  /* ---------- every frame ---------- */
  const plane = new THREE.Plane(vec3(0, 1, 0), 0);
  const hit = vec3();
  const was = new THREE.Vector2(NaN, NaN);
  const pushes = []; // of whoever falls into it: x, z, metres, how hard
  let owed = 0;
  let chop = 1;
  const water = {
    meshes: [surface],
    spouts,
    pass: (camera) => new WaterPass(camera),
    get visible() {
      return surface.visible;
    },
    push(...what) {
      if (pushes.length < 9) pushes.push(what, what, what);
    },
    /*
      flood    see flood.js
      open     whether the spouts run
      walker   the visitor, when on foot
      visible  whether anyone can see it
      over     things that hang in the air of this room. They are drawn before or after the water, depending on where you are
    */
    step(dt, { time, ray, flood, open, walker, visible, over }) {
      surface.visible = visible;
      const under = uniforms.uDive.value > 0.5;
      over.forEach((thing) => thing.layers.set(visible && !under ? WET : 0));
      spouts.step(dt, { flood, open, visible, under });
      if (!visible) return;
      chop += (0.72 + 1.5 * flood.rising - chop) * Math.min(1, dt * 1.6);
      waves.step(still ? 0 : dt, chop);
      if (still) return;

      owed = Math.min(owed + dt, 0.05);
      const falling = Math.sqrt(Math.max(LIP.y - uniforms.uWater.value, 0.05) / 4.9);
      const above = uniforms.uWater.value < LIP.y;
      while (owed > 1 / 60) {
        owed -= 1 / 60;
        s.uSpots.value.forEach((spot, i) => {
          if (i < DROPS) {
            /* rain */
            if (Math.random() < 0.35 + 0.65 * flood.full)
              spot.set(
                TANK.x0 + Math.random() * WIDE,
                TANK.z0 + Math.random() * DEEP,
                0.16 + Math.random() * 0.1,
                -0.11 - Math.random() * 0.1,
              );
            else spot.w = 0;
          } else if (i < DROPS + 3) {
            const x = SPOUTS[i - DROPS];
            const shake = Math.sin(time * 31 + i * 2) * 0.5 + Math.sin(time * 47 + i) * 0.5;
            spot.set(
              x + shake * 0.2,
              LIP.z + (above ? LIP.push * falling : 1.1) + Math.sin(time * 39 + i) * 0.1,
              0.62,
              spouts.since > falling ? (-0.05 + shake * (above ? 0.1 : 0.06)) * spouts.flow : 0,
            );
          } else if (i === DROPS + 3)
            spot.set(26, -18.2, 1.7, Math.sin(time * 1.9) * 0.0035 * Math.min(1, flood.full * 3)); // the car bobs
          else if (pushes.length) spot.set(...pushes.shift());
          else spot.w = 0;
        });
        s.uFlow.value = spouts.flow;
        s.uRush.value = flood.rising;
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
        walker && walker.x > TANK.x0 ? hit.set(walker.x, 0, walker.z) : ray.ray.intersectPlane(plane, hit);
      const wading = !walker || Math.abs(walker.base + 1.1 - uniforms.uWater.value) < 1;
      if (at && wading && at.x > TANK.x0 && at.x < TANK.x1 && at.z > TANK.z0 && at.z < TANK.z1) {
        const gone = Math.hypot(at.x - was.x, at.z - was.y);
        if (gone < 4 && gone > 0.004) {
          s.uStir.value.set(was.x, was.y, at.x, at.z);
          s.uStirBy.value = clamp((gone / Math.max(dt, 0.004)) * 0.16, 0, walker ? 1.4 : 1);
        }
        was.set(at.x, at.z);
      } else was.set(NaN, NaN);
    },
  };
  return water;
}
