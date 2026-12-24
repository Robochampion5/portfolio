// The print room: baked lightmaps, wet-floor reflection, lights running along the edges, mist, beams and dust.
import * as THREE from 'three';
import { touch } from '../device.js';
import { GLSL, NOZZLES, PITCH, uniforms, vec3, worldVertex } from './shared.js';

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
const attr = (g, name, a, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));

/* Pixel-art prints for the drying lines: eight 24 x 36 designs in one atlas. */
function printAtlas() {
  const ink = ['#e9e3d5', '#15161a', '#12a5e0', '#e8175f', '#ffbf1f', '#2b3a8c'],
    S = 8;
  const heart = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
  const art = [
    (x, y) => (y > 21 ? ((y + ((x >> 2) & 1)) % 3 ? 2 : 5) : Math.hypot(x - 11.5, y - 14) < 6.6 ? 4 : 3),
    (x, y) => (Math.floor(Math.hypot(x - 2, y - 33) / 4) % 2 ? 1 : 4),
    (x, y) => (Math.hypot((x % 4) - 1.5, (y % 4) - 1.5) < (y - 3) * 0.085 ? 2 : 0),
    (x, y) =>
      (y === 15 || y === 16) && (x === 8 || x === 9 || x === 14 || x === 15)
        ? 1
        : y === 21 && x > 7 && x < 16
          ? x % 2
            ? 1
            : 0
          : x > 4 && x < 19 && y > 10 && y < 25
            ? 0
            : x > 10 && x < 13 && y > 5 && y < 11
              ? 3
              : y > 26 && x > 6 && x < 17
                ? 5
                : 2,
    (x, y) =>
      [3, 4, 2, 5, 1, 0][Math.floor(Math.max(Math.abs(x - 11.5), Math.abs(y - 17.5) * 0.72) / 2.1) % 6],
    (x, y) => (Math.hypot(x - 14, y - 22) < 6 ? 1 : (x + y) % 6 < 3 ? 3 : 0),
    (x, y) => (heart[Math.floor((y - 11) / 2.4)]?.[Math.floor((x - 5) / 2)] === 'X' ? 3 : 1),
    (x, y) => [2, 3, 4, 5, 0, 1, 4, 2, 3][(Math.floor(x / 4) * 5 + Math.floor(y / 4) * 7) % 9],
  ];
  const c = document.createElement('canvas'),
    k = c.getContext('2d');
  c.width = 24 * 8 * S;
  c.height = 36 * S;
  art.forEach((f, i) => {
    for (let y = 0; y < 36; y++)
      for (let x = 0; x < 24; x++) {
        k.fillStyle = ink[x < 2 || x > 21 || y < 2 || y > 33 ? 0 : f(x, y)];
        k.fillRect((i * 24 + x) * S, y * S, S, S);
      }
  });
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.anisotropy = 8;
  return t;
}

export function buildRoom(scene, renderer, { room, lightRoom, lightGlow, concrete }) {
  concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping;
  concrete.generateMipmaps = true;
  concrete.minFilter = THREE.LinearMipmapLinearFilter;
  concrete.anisotropy = 8;
  concrete.needsUpdate = true;
  const prints = printAtlas(),
    mirrorRT = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });

  /* geometry: every visible box face, with a second UV set that points into the lightmap */
  const faces = (keep) => {
    const P = [],
      N = [],
      L = [],
      S = [],
      M = [],
      A = [],
      I = [];
    for (const [i, f, w, h, px, py] of room.faces) {
      if (!keep(i)) continue;
      const b = room.boxes[i],
        a = f >> 1,
        [u, v] = [
          [2, 1],
          [0, 2],
          [0, 1],
        ][a],
        n = [0, 0, 0],
        k = P.length / 3;
      n[a] = f % 2 ? -1 : 1;
      for (const [s, t] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ]) {
        const p = [0, 0, 0];
        p[a] = b[a * 2 + (f % 2 ? 0 : 1)];
        p[u] = b[u * 2 + s];
        p[v] = b[v * 2 + t];
        P.push(...p);
        N.push(...n);
        S.push(s, t);
        L.push((px + 0.5 + s * (w - 1)) / room.w, (py + 0.5 + t * (h - 1)) / room.h);
        M.push(b[6]);
        A.push(b[7], b[8], b[9]);
      }
      const e = [0, 0, 0],
        g = [0, 0, 0];
      e[u] = 1;
      g[v] = 1;
      I.push(
        ...(vec3(...e)
          .cross(vec3(...g))
          .dot(vec3(...n)) < 0
          ? [k, k + 2, k + 1, k, k + 3, k + 2]
          : [k, k + 1, k + 2, k, k + 2, k + 3]),
      );
    }
    const g = new THREE.BufferGeometry();
    attr(g, 'position', P, 3);
    attr(g, 'normal', N, 3);
    attr(g, 'lm', L, 2);
    attr(g, 'st', S, 2);
    attr(g, 'mat', M, 1);
    attr(g, 'alb', A, 3);
    g.setIndex(I);
    return g;
  };
  const material = (floor) =>
    new THREE.ShaderMaterial({
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      defines: floor ? { FLOOR: 1 } : {},
      uniforms: {
        ...uniforms,
        tA: { value: lightRoom },
        tG: { value: lightGlow },
        tC: { value: concrete },
        tP: { value: prints },
        tR: { value: mirrorRT.texture },
        uM: { value: new THREE.Vector2(room.maxRoom, room.maxGlow) },
        uRM: { value: new THREE.Matrix4() },
        uRefl: { value: 1 },
      },
      vertexShader: /* glsl */ `
      attribute vec2 lm, st;
      attribute float mat;
      attribute vec3 alb;
      varying vec2 vL, vS;
      varying vec3 vW, vN, vA;
      varying float vM;
      varying vec4 vR;
      uniform mat4 uRM;
      uniform float uT;
      // prints sway on their lines
      void main() {
        vec3 p = position;
        if (mat > 9.5) {
          float h = abs(normal.y) > .5 ? step(0., normal.y) : st.y;
          p.z += (sin(uT * .8 + p.x * 1.7) * .11 + sin(uT * 1.9 + p.x * .9) * .035) * (1. - h)
            * (1.2 - h);
        }
        vL = lm;
        vS = st;
        vW = p;
        vN = normal;
        vM = mat;
        vA = alb;
        vR = uRM * vec4(p, 1.);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
      }
    `,
      fragmentShader:
        GLSL +
        /* glsl */ `
      uniform sampler2D tA, tG, tC, tP, tR;
      uniform vec2 uM;
      uniform float uRefl;
      varying vec2 vL, vS;
      varying vec3 vW, vN, vA;
      varying float vM;
      varying vec4 vR;
      float seam(float x, float s) {
        float f = abs(fract(x - .5) - .5), d = fwidth(x);
        return smoothstep(s + d, s, f) * clamp(s * 3. / d, 0., 1.);
      }
      void main() {
        vec3 a = abs(vN), base = vA;
        vec2 p = a.x > .5 ? vW.zy : a.y > .5 ? vW.xz : vW.xy;
        float fine = texture2D(tC, p * .21).r, c = fine * .6 + texture2D(tC, p * .047 + .3).r * .4,
          tone = c / .62;
        // fake relief
        tone += (fine - texture2D(tC, p * .21 + vec2(-.0035, .005)).r) * 1.3;
        // board-cast concrete
        if (vM < .5) {
          vec2 q = p / vec2(2.4, 1.25), id = floor(q), h = fract(q * vec2(2., 1.)) - .5;
          tone *= .88 + .24 * hash(id + floor(vN.xy * 3.));
          tone *= 1. - .5 * max(seam(q.x, .0020), seam(q.y, .0036));
          if (a.y < .5) {
            tone *= 1. - .55 * smoothstep(.036, .024, length(h * vec2(1.2, 1.25)));
            tone *= mix(1., smoothstep(.32, .72, texture2D(tC, vec2(p.x * .17, p.y * .028)).r), .34);
          }
          tone = mix(tone, tone * tone, .55);
        } else if (vM < 1.5) tone = .75 + .25 * tone;
        else if (vM < 2.5) tone = .92 + .08 * tone;
        // wood grain
        else if (vM < 3.5) tone = .35 + texture2D(tC, vec2(p.x * .05, p.y * 1.1)).r * 1.05;
        else if (vM < 4.5) {
          vec2 q = p / 2.;
          tone *= 1. - .55 * max(seam(q.x, .0030), seam(q.y, .0030));
          tone *= .9 + .2 * hash(floor(q));
        }
        else if (a.z > .5) {
          vec3 k = texture2D(tP, vec2((vM - 10. + clamp(vS.x, .004, .996)) / 8., vS.y)).rgb;
          base *= pow(k, vec3(2.2));
          tone = 1.15;
        }
        vec3 A = texture2D(tA, vL).rgb;
        A *= A * uM.x;
        float G = texture2D(tG, vL).r;
        G *= G * uM.y;
        float gone = passed(vW), early = step(uWave, 45.),
          on = mix(1. - .58 * uDip, smoothstep(0., .8, gone), early), lu = dot(A, vec3(.3, .6, .1));
        float warm = smoothstep(.1, .75, (A.r - A.b) / (A.r + .02)),
          flame = texture2D(tC, vec2((vW.x + vW.z) * .23, vW.y * .10 - uT * .045)).r / .62;
        // lamps breathe and flicker a little
        A *= 1. + warm * (.16 * sin(uT * 1.1 + vW.z * .55 + vW.x * .8) + .55 * (flame - 1.));
        vec3 E = mix(vec3(.2), A * .54 * lu / (lu + .66) * on, uLight)
          + (uInk * uGlow + mix(uInk, vec3(1., .88, .70), .6) * uFlash) * G * mix(.3, 1., on) * uLight;
        vec3 col = base * tone * E;
        // each pixel of the room flashes as it appears
        if (early > .5 && uWave > 0.) {
          vec3 g = abs(fract(vW * 4.5 + .013) - .5);
          float tile = smoothstep(.5, .44,
            a.x > .5 ? max(g.y, g.z) : a.y > .5 ? max(g.x, g.z) : max(g.x, g.y));
          float burn = gone > 0. ? exp(-gone * 1.55) : exp(gone * 1.3) * .55
            * step(.80, hash(floor(vW.xy * 4.5 + .013) + floor(vW.z * 4.5 + .013) * 7.7
            + floor(uT * 18.)));
          col += mix(vec3(.46, .72, 1.), uInk, .25) * burn * (.35 + .65 * tile) * (.55 + .9 * cell(vW))
            * 1.25;
        }
        #ifdef FLOOR
        float tray = step(max(abs(vW.x), abs(vW.z)), 2.8);
        float pud = smoothstep(.49, .64,
          texture2D(tC, p * .031 + .11).r * .72 + texture2D(tC, p * .12).r * .28);
        float wet = max(pud, tray), up = max(normalize(cameraPosition - vW).y, 0.),
          fr = mix(.035, 1., pow(clamp(1. - up, 0., 1.), 4.5));
        vec2 bend = (vec2(texture2D(tC, p * .5).r, texture2D(tC, p * .5 + .5).r) - .6)
          * mix(.045, .006, wet);
        float ring = 0.;
        // ripples where pixels land in the ink
        if (tray > .5) {
          for (int i = 0; i < 7; i++) {
            float k = float(i), t = uT * .42 + k * .143, age = fract(t);
            vec2 o = (vec2(hash(vec2(k, floor(t))), hash(vec2(floor(t), k + 7.))) - .5) * 4.4;
            vec2 d = p - o;
            float r = length(d),
              z = sin((r - age * 1.9) * 26.) * exp(-sq((r - age * 1.9) / .13)) * exp(-age * 3.2);
            bend += d / (r + .01) * z * .030;
            ring += z;
          }
          if (uHit > 0. && uHit < 3.) {
            float r = length(p),
              z = sin((r - uHit * 3.4) * 13.) * exp(-sq((r - uHit * 3.4) / .75)) * exp(-uHit * 1.1);
            bend += p / (r + .01) * z * .10;
            ring += z * 5.;
          }
          bend += (vec2(sin(p.y * 5. + uT * .8), sin(p.x * 6. - uT * .7))) * .0012;
        }
        vec2 uv = vR.xy / vR.w;
        float lod = mix(2.4, tray > .5 ? 0. : .6, wet),
          wide = mix(.016, tray > .5 ? .0008 : .0035, wet);
        vec3 R = vec3(0.);
        // rough floors smear reflections vertically
        for (int i = 0; i < 6; i++) {
          float k = float(i) - 2.5;
          R += textureLod(tR,
            uv + bend + vec2(k * .35 * wide * (mod(float(i), 2.) * 2. - 1.), k * wide), lod).rgb / 6.;
        }
        col *= mix(1., tray > .5 ? .10 : .42, wet * uRefl);
        col += R * clamp(fr * mix(1.1, tray > .5 ? 3.4 : 2.6, wet) + tray * .16, 0., .92) * uRefl
          * mix(.55, 1., on) + uInk * max(ring, 0.) * .035 * uRefl;
        // the dark before the room: a floor of halftone dots, with slow rings running out from the ink
        if (uVoid > .002) {
          float far = length(p), px = (fwidth(p.x) + fwidth(p.y)) / .22,
            cloud = smoothstep(.50, .70, texture2D(tC, p * .013 + vec2(uT * .0035, -uT * .002)).r);
          float light = (.05 + .95 * cloud) * (.30 + .70 * sq(.5 + .5 * sin(far * 1.7 - uRip)))
            * smoothstep(13., 3., far) + uHold * 1.1 * exp(-sq((far - 4.6) / 1.5));
          float shock = uHit < 0. ? 0. : exp(-sq((far - uHit * 11.) / 1.1)) * exp(-uHit * .9) * 2.6
            + exp(-sq((far - uHit * 6.) / 1.6)) * exp(-uHit * 1.6) * .9;
          float s = clamp(light + shock, 0., 1.), size = .07 + .36 * sqrt(s),
            d = length(fract(p / .22) - .5), w = clamp(px * .8, .03, .6);
          float dots = mix(smoothstep(size + w, size - w, d), 3.1 * size * size,
            smoothstep(.35, .9, px));
          col += vec3(.50, .62, .86) * dots * (light * .20 + shock * .95) * uVoid * (1. - on)
            * (1. - tray);
        }
        #endif
        gl_FragColor = vec4(mix(col, fogCol(vW) * on, fogAmt(vW)), 1.);
      }
    `,
    });
  const floor = new THREE.Mesh(
      faces((i) => i === 0),
      material(true),
    ),
    walls = new THREE.Mesh(
      faces((i) => i > 0),
      material(false),
    );
  scene.add(floor, walls);

  /* the lamps and windows you can see (their light is already in the lightmaps) */
  const lamp = (w, h, pos, rot, c, look = '1.') => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.ShaderMaterial({
          uniforms: { ...uniforms, c: { value: vec3(...c) } },
          vertexShader: worldVertex,
          fragmentShader:
            GLSL +
            /* glsl */ `
      uniform vec3 c;
      varying vec3 w;
      void main() {
        gl_FragColor = vec4(c * ${look} * lit(w) * uLight, 1.);
      }
    `,
        }),
      );
      m.position.set(...pos);
      m.rotation.set(...rot);
      scene.add(m);
    },
    down = [Math.PI / 2, 0, 0],
    upw = [-Math.PI / 2, 0, 0],
    warm = [1.15, 0.4, 0.1];
  lamp(6.8, 6.8, [0, 12.9, -0.2], down, [0.018, 0.028, 0.05]);
  for (const x of [-6.05, 6.05])
    lamp(
      0.62,
      7.9,
      [x, 5, -13.6],
      [0, 0, 0],
      [0.055, 0.092, 0.165],
      '(.22 + .78 * smoothstep(1., 9.5, w.y)) * smoothstep(.02, .035, abs(fract(w.y / 1.3) - .5))',
    ); // moonlit glass with glazing bars
  for (const z of [-10.05, -5.85, -0.45, 3.75]) lamp(0.7, 1, [10.1, 4.69, z], down, warm);
  for (const x of [-6.4, 6.4]) {
    const s = x < 0 ? 1 : -1;
    for (const z of [-9, -3.6, 3.4]) lamp(0.07, 0.8, [x + s * 0.68, 0.262, z], upw, warm);
  }

  /* print head: a fine grid of nozzles */
  const dustSize = { value: 10 };
  {
    const P = [],
      D = [];
    for (let i = 0; i < NOZZLES; i++)
      for (let j = 0; j < NOZZLES; j++) {
        P.push((i - (NOZZLES - 1) / 2) * PITCH, 6.53, (j - (NOZZLES - 1) / 2) * PITCH);
        D.push(i * NOZZLES + j);
      }
    const g = new THREE.BufferGeometry();
    attr(g, 'position', P, 3);
    attr(g, 'id', D, 1);
    const m = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uSz: dustSize },
        ...additive,
        vertexShader:
          GLSL +
          /* glsl */ `
        attribute float id;
        uniform float uSz;
        varying vec3 c;
        void main() {
          float f = hash(vec2(id, 3.)),
            k = smoothstep(.35, 1., .5 + .5 * sin(uT * (1.5 + f * 4.) + f * 40.));
          vec3 t = f < .06 ? vec3(.02, .55, .95) : f < .12 ? vec3(.95, .06, .36) : f < .18
            ? vec3(1., .7, .05) : mix(vec3(.55, .70, 1.), uInk, .45);
          c = t * (.07 + .85 * k) * smoothstep(0., .5, uHead * 2.6 - length(position.xz))
            * (1. + 2.5 * exp(-sq((uHead * 2.6 - length(position.xz) - .3) / .3)) * step(uHead, .999));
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

  /* wireframe: the true edges of each box, joined into outlines so a light can run round them without stopping */
  {
    const P = [],
      D = [],
      E = [],
      used = new Set(room.faces.map((f) => f[0]));
    const line = (a, b, from, L, id, closed, hero) => {
      const len = vec3(...a).distanceTo(vec3(...b)),
        n = Math.max(1, Math.ceil(len / 1.2));
      for (let k = 0; k < n; k++)
        for (const e of [k, k + 1]) {
          P.push(...a.map((v, j) => v + ((b[j] - v) * e) / n));
          D.push(from + (len * e) / n, L);
          E.push(id, closed, hero);
        }
      return from + len;
    };
    room.boxes.forEach((b, i) => {
      if (!used.has(i) || !i || b[6] >= 10 || (b[6] === 3 && b[1] - b[0] < 0.6)) return;
      const lo = [b[0], b[2], b[4]],
        hi = [b[1], b[3], b[5]],
        d = hi.map((v, j) => v - lo[j]),
        a = d.indexOf(Math.min(...d)),
        u = (a + 1) % 3,
        v = (a + 2) % 3,
        ring = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        L = 2 * (d[u] + d[v]);
      const at = (A, [X, Y]) => {
        const p = [0, 0, 0];
        p[a] = A ? hi[a] : lo[a];
        p[u] = X ? hi[u] : lo[u];
        p[v] = Y ? hi[v] : lo[v];
        return p;
      };
      for (const A of [0, 1]) {
        const id = Math.random();
        let along = 0;
        ring.forEach((c, k) => {
          along = line(at(A, c), at(A, ring[(k + 1) % 4]), along, L, id, 1, b[10]);
        });
      }
      for (const c of ring) line(at(0, c), at(1, c), 0, d[a], Math.random(), 0, b[10]);
    });
    for (const [x, z] of [
      [0, 0],
      [-0.66, 0.5],
      [0.83, -0.33],
    ])
      line([x, 6.5, z], [x, 0.05, z], 0, 6.45, Math.random(), 0, -1); // ink threads under the head: only their running light shows
    for (const x of [-3, 3])
      for (const z of [-3, 3]) line([x, 6.3, z], [x, 0.3, z], 0, 6, Math.random(), 0, 0.55); // corners of the invisible box
    const g = new THREE.BufferGeometry();
    attr(g, 'position', P, 3);
    attr(g, 'run', D, 2);
    attr(g, 'edge', E, 3);
    const m = new THREE.LineSegments(
      g,
      new THREE.ShaderMaterial({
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
          float d = reach(w),
            front = exp(-sq((d - uWave) / 1.3)) * step(0., uWave) * 1.1 + exp(-sq((d - uPulse) / 1.6))
            * .95, dash = .40 + .60 * step(.42, hash(floor((w.xy + w.z) * 1.9)));
          float L = r.y, closed = step(.5, e.y), speed = 1.1 + 1.7 * fract(e.x * 7.7),
            tail = min(3.6, L * .42 + .5),
            lane = mix(L + tail + 1.5 + 5. * fract(e.x * 3.3), L / max(1., floor(L / 12.)), closed);
          // distance behind the running light
          float t = uT * speed + e.x * 97., gap = closed > .5 ? mod(t - r.x, lane) : mod(t, lane) - r.x;
          float glow = gap < 0. ? 0. : smoothstep(0., .45, gap) * pow(max(1. - gap / tail, 0.), 1.4)
            * step(.16, fract(e.x * 5.1));
          float hero = max(e.z, 0.),
            k = (front * dash * step(0., e.z) + (.009 + hero * .085 + glow * (.23 + .16 * hero))
            * step(d, uWave)) * uWire;
          // the blueprint: the pool and the head draw themselves while you hold,
          // the rest runs out from the splash
          if (uVoid > .002) {
            float mine = step(.01, hero) * step(r.x, uHold * 1.03 * L) * step(.004, uHold),
              pen = step(.01, hero) * exp(-sq((r.x / L - uHold * 1.03) * 9.)) * step(.004, uHold)
              * step(uHit, 0.);
            float edge = uDraw - d - fract(e.x * 13.7) * 1.8, drawn = step(0., edge) * step(0., uHit),
              dots = step(.36, fract(r.x * 3.4 + e.x * 9.));
            k = max(k, max(mine * (.10 + .16 * uHold) + pen * .55,
              drawn * (.10 + 1.25 * exp(-max(edge, 0.) * .75))) * dots * step(-.5, e.z)
              * smoothstep(1.2, 0., uWave - d));
          }
          if (uLight < .5) k = max(k, .45 * uWire * step(0., e.z));
          gl_FragColor = vec4(mix(vec3(.58, .76, 1.), uInk, .20 + .45 * hero) * k * (1. - fogAmt(w)),
            1.);
        }
      `,
      }),
    );
    m.frustumCulled = false;
    scene.add(m);
  }

  /* the invisible box: a grid of dots appears on the glass only where beads are pressed against it */
  const touchAt = { value: vec3() },
    press = { value: 0 },
    B = 3.02,
    wallQuads = [];
  for (const [a, b] of [
    [
      [-B, -B],
      [B, -B],
    ],
    [
      [B, -B],
      [B, B],
    ],
    [
      [B, B],
      [-B, B],
    ],
    [
      [-B, B],
      [-B, -B],
    ],
  ]) {
    const p = (q, y) => [q[0], y, q[1]];
    wallQuads.push(...p(a, 0.3), ...p(b, 0.3), ...p(b, 6.3), ...p(a, 0.3), ...p(b, 6.3), ...p(a, 6.3));
  }
  const gg = new THREE.BufferGeometry();
  attr(gg, 'position', wallQuads, 3);
  const glass = new THREE.Mesh(
    gg,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, touchAt, press },
      side: THREE.DoubleSide,
      ...additive,
      vertexShader: worldVertex,
      fragmentShader:
        GLSL +
        /* glsl */ `
      uniform vec3 touchAt;
      uniform float press;
      varying vec3 w;
      void main() {
        vec3 d = w - touchAt;
        float near = exp(-dot(d, d) * .9) * press;
        if (near < .004) discard;
        vec2 g = fract((abs(w.x) > 3.01 ? w.zy : w.xy) / .15) - .5;
        gl_FragColor = vec4(mix(vec3(.6, .76, 1.), uInk, .3) * smoothstep(.22, .10, length(g)) * near
          * .30, 1.);
      }
    `,
    }),
  );
  glass.frustumCulled = false;
  scene.add(glass);

  /* light in the air: a few soft cards that turn to face the camera */
  const air = new THREE.Group();
  scene.add(air);
  const card = (geometry, facing, body) => {
    const m = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, tC: { value: concrete } },
        side: THREE.DoubleSide,
        ...additive,
        vertexShader: /* glsl */ `
        attribute vec2 uv2;
        varying vec2 k;
        varying vec3 w, q;
        void main() {
          q = position;
          k = uv2;
          ${facing ? 'vec2 c = normalize(cameraPosition.xz); w = vec3(c.y, 0., -c.x) * position.x + vec3(0., position.y, 0.) + vec3(c.x, 0., c.y) * position.z;' : 'w = position;'} gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
        fragmentShader:
          GLSL +
          /* glsl */ `
        uniform sampler2D tC;
        varying vec2 k;
        varying vec3 w, q;
        void main() {
          ${body}
        }
      `,
      }),
    );
    m.frustumCulled = false;
    air.add(m);
  };
  const plane = (a, b, c, d) => {
    const g = new THREE.BufferGeometry();
    attr(g, 'position', [...a, ...b, ...c, ...d], 3);
    attr(g, 'uv2', [0, 0, 1, 0, 1, 1, 0, 1], 2);
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  };
  const upright = (w, h, z) => plane([-w, 0, z], [w, 0, z], [w, h, z], [-w, h, z]);
  for (const [z, k] of [
    [-2.4, 1],
    [2.3, 0.35],
  ])
    card(
      upright(3.9, 10.4, z),
      true,
      /* glsl */ `
    // the skylight shaft
    float h = q.y / 10.4, wide = mix(3.7, 2.6, h), edge = smoothstep(wide, wide * .3, abs(q.x)),
      n = texture2D(tC, vec2(q.x * .13 + uT * .006, q.y * .011 - uT * .005), 1.5).r * 1.9 - .78;
    float shade = 1. - .6 * smoothstep(2.4, 1.5, abs(q.x)) * smoothstep(7., 6.2, q.y);
    gl_FragColor = vec4(vec3(.020, .030, .052) * ${k.toFixed(2)} * edge * max(n, 0.) * (.12 + .88 * h * h) * shade
      * max(lit(w), uVoid * (.45 + 1.5 * uHold)
      * (1. + 1.4 * exp(-max(uHit, 0.) * 3.) * step(0., uHit))) * uFog, 1.);
  `,
    );
  for (const x of [-6.05, 6.05])
    card(
      plane([x, 1.1, -13], [x + 1.9, 0.02, -6], [x + 2.3, 2.6, -3.5], [x, 8.9, -13]),
      false,
      /* glsl */ `
    // moonlight from the slits
    float far = (q.z + 13.) / 9.5,
      n = texture2D(tC, vec2(q.y * .10 - far * .3, far * .10 + uT * .006), 1.).r * 1.9 - .75;
    gl_FragColor = vec4(vec3(.030, .047, .082) * max(n, 0.) * smoothstep(1., .1, far)
      * smoothstep(0., .35, k.y) * smoothstep(1., .55, k.y) * 1.5 * lit(w) * uFog, 1.);
  `,
    );
  [
    [-4.2, 0.7],
    [-2.4, 1],
    [-0.6, 1.1],
    [1.3, 0.9],
    [3.1, 0.6],
  ].forEach(([z, k], i) =>
    card(
      upright(5.4, 2.6, z),
      true,
      /* glsl */ `
    // mist over the ink
    float t = uT * ${(i % 2 ? -0.01 : 0.013).toFixed(3)},
      n = texture2D(tC, vec2(q.x * .085 + t + ${(i * 0.37).toFixed(2)}, q.y * .13 - uT * .007 + ${(i * 0.21).toFixed(2)}), 3.).r
      * texture2D(tC, vec2(q.x * .16 - t * 1.6 + ${(i * 0.53).toFixed(2)}, q.y * .21 - uT * .012), 2.5).r;
    float body = 1.7 * smoothstep(0., .75, q.y) * exp(-q.y * 1.35) * smoothstep(5.2, 1.2, abs(q.x));
    gl_FragColor = vec4(mix(vec3(.13, .21, .40), uInk * .5, .35) * (1. + 3. * uFlash)
      * smoothstep(.32, .48, n) * body * ${(k * 0.24).toFixed(3)} * max(lit(w), uVoid * (.22 + .5 * uHold)) * uFog, 1.);
  `,
    ),
  );

  /* dust */
  {
    const n = 420,
      p = [];
    for (let i = 0; i < n; i++)
      p.push((Math.random() - 0.5) * 17, Math.random() * 9, (Math.random() - 0.5) * 19 - 2);
    const g = new THREE.BufferGeometry();
    attr(g, 'position', p, 3);
    const m = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uSz: dustSize },
        ...additive,
        vertexShader:
          GLSL +
          /* glsl */ `
        uniform float uSz;
        varying float k;
        void main() {
          vec3 p = position;
          p.x += sin(uT * .13 + p.y * 3.) * .6;
          p.y = mod(p.y + uT * .03 + sin(uT * .2 + p.x) * .2, 9.);
          vec4 v = viewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(uSz * .009 / -v.z, 1., 4.);
          k = (.05 + .30 * smoothstep(5., 0., length(p.xz))) * max(lit(p), uVoid * .8)
            * (.6 + .4 * sin(uT + p.x * 9.)) * uFog * smoothstep(4., 8., -v.z);
        }
      `,
        fragmentShader: /* glsl */ `
        varying float k;
        void main() {
          gl_FragColor = vec4(vec3(.7, .82, 1.) * k * smoothstep(.5, .1, length(gl_PointCoord - .5)),
            1.);
        }
      `,
      }),
    );
    m.frustumCulled = false;
    scene.add(m);
  }

  /* planar reflection: draw the room again from a camera mirrored under the floor */
  const mcam = new THREE.PerspectiveCamera(),
    at = vec3(),
    scale = touch ? 0.3 : 0.42;
  return {
    dustSize,
    glass,
    touchAt,
    press,
    resize: (w, h) => mirrorRT.setSize(Math.ceil(w * scale), Math.ceil(h * scale)),
    reflect(cam, target, px) {
      mcam.position.copy(cam.position).setY(-cam.position.y);
      mcam.up.set(0, -1, 0);
      mcam.lookAt(at.copy(target).setY(-target.y));
      mcam.updateMatrixWorld();
      mcam.projectionMatrix.copy(cam.projectionMatrix);
      mcam.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
      floor.material.uniforms.uRM.value
        .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(mcam.projectionMatrix)
        .multiply(mcam.matrixWorldInverse);
      const size = px.u.uSz.value,
        g = px.points.geometry,
        off = [floor, air, glass];
      off.forEach((o) => {
        o.visible = false;
      });
      px.u.uSz.value = dustSize.value = size * scale * 1.35;
      g.setDrawRange(0, g.attributes.position.count >> 1); // half the beads are plenty in a blurred reflection
      renderer.setRenderTarget(mirrorRT);
      renderer.clear();
      renderer.render(scene, mcam);
      renderer.setRenderTarget(null);
      off.forEach((o) => {
        o.visible = true;
      });
      glass.visible = press.value > 0.01;
      px.u.uSz.value = dustSize.value = size;
      g.setDrawRange(0, Infinity);
    },
  };
}
