// Frames of light around the doors, and the names above them. What they do to the walls and floors around them is in building.js.
import * as THREE from 'three';
import { touch } from '../device.js';
import { brightness, exits, GAP, OFF } from '../exits.js';
import { looks, rooms } from '../rooms.js';
import { clamp, ease, GLSL, lerp, uniforms } from './shared.js';

const TUBE = 0.031; // radius of the light
const RAIL = [0.048, 0.05]; // half the width, and the depth, of the black rail it is mounted on
const LINE = 0.011; // and of the line under a name
const LETTER = 0.44; // size of the letters in metres
const [UNDER, MIDDLE] = [0.3, 0.77]; // metres from the top of the door to that line, and to the middle of the letters
const SPACED = 0.06; // between two letters, as a share of their size

/* rooms without a wall between them share their light */
const SHARED = { line: 'parknear', parknear: 'line' };

/* all names on one picture, one below the other. Returns how wide each one is, as a share of the letter size */
function writeNames() {
  const size = touch ? 96 : 192; // pixels per letter size
  const line = Math.round(size * 1.3);
  const canvas = document.createElement('canvas');
  canvas.width = touch ? 1024 : 2048;
  canvas.height = line * rooms.length;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#000';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#fff';
  pen.font = `600 ${size}px "Geist Mono", monospace`;
  pen.letterSpacing = `${size * SPACED}px`;
  pen.textBaseline = 'middle';
  const margin = size * 0.1;
  const wide = rooms.map(({ name }, i) => {
    const text = `0${i + 1} ${name.toUpperCase()}`;
    pen.fillText(text, margin, line * (i + 0.53));
    return pen.measureText(text).width - size * SPACED;
  });
  const t = new THREE.CanvasTexture(canvas);
  t.format = THREE.RedFormat;
  t.colorSpace = THREE.NoColorSpace;
  t.flipY = false;
  t.anisotropy = 8;
  return {
    texture: t,
    tall: line / size,
    names: wide.map((w, i) => ({
      wide: w / size,
      /* where it is on the picture: left, right, top, bottom */
      box: [0, (w + margin * 2) / canvas.width, i / rooms.length, (i + 1) / rooms.length],
      margin: margin / size,
    })),
  };
}

export function buildFrames(scene) {
  const { texture, tall, names } = writeNames();
  /* the colour of the room behind the door. Pale colours are turned down and dark ones up, so that no door outshines the others */
  const inks = exits.map(({ to }) => {
    const { r, g, b } = looks[to].ink;
    const even = clamp((0.34 / (0.3 * r + 0.6 * g + 0.1 * b)) ** 0.6, 0.6, 1.35);
    return looks[to].ink.clone().multiplyScalar(even);
  });
  const levels = new Float32Array(exits.length);
  const shine = new Float32Array(exits.length); // the same for its light on the walls, which changes less with the distance
  const own = {
    uNamed: { value: 0 }, // how much of the names shows
    uLevels: { value: levels },
    uTints: { value: inks },
    uWalls: { value: exits.map(({ wall }) => new THREE.Vector3(...wall)) },
    tNames: { value: texture },
  };
  const head = /* glsl */ `
    uniform float uNamed, uLevels[${exits.length}];
    uniform vec3 uTints[${exits.length}], uWalls[${exits.length}];
    // how bright it is. From behind the wall nothing shows
    float levelOf(int i) {
      vec3 wall = uWalls[i];
      return uLevels[i] * smoothstep(-.02, .10, dot(cameraPosition.xz, wall.xy) - wall.z);
    }
  `;
  /* an edge that is still smooth after the film has turned everything this bright into white. k: how much of the pixel is covered */
  const edge = /* glsl */ `
    vec3 edge(vec3 c, float k) {
      return c * k / (1. + 1.5 * max(c.r, max(c.g, c.b)) * (1. - k));
    }
  `;

  /* ---------- the tubes: ribbons that always face the camera, shaded as if they were round ---------- */
  const tubes = { from: [], to: [], corner: [], run: [], which: [], index: [] };
  const tube = (index, points, thick) => {
    const step = points.slice(1).map((p, i) => Math.hypot(...p.map((v, k) => v - points[i][k])));
    const long = step.reduce((a, b) => a + b, 0);
    let run = 0;
    step.forEach((length, i) => {
      const first = tubes.which.length;
      for (const [along, across] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        tubes.from.push(...points[i]);
        tubes.to.push(...points[i + 1]);
        tubes.corner.push(along, across);
        tubes.run.push(run, long, thick);
        tubes.which.push(index);
      }
      tubes.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      run += length;
    });
  };

  /* ---------- the letters ---------- */
  const text = { position: [], uv: [], which: [], index: [] };
  const write = ({ index, to, at, high, middle, depth }) => {
    const { wide, box, margin } = names[to];
    const half = (wide / 2) * LETTER;
    tube(
      index,
      [-half, half].map((s) => at(middle + s, high + UNDER, OFF)),
      LINE,
    );
    const parts = depth ? 14 : 1; // on the round wall they follow it
    const first = text.which.length;
    for (let i = 0; i <= parts; i++) {
      const k = i / parts;
      const s = middle + lerp(-half - margin * LETTER, half + margin * LETTER, k);
      for (const up of [0, 1]) {
        text.position.push(...at(s, high + MIDDLE + (up - 0.5) * tall * LETTER, OFF));
        text.uv.push(lerp(box[0], box[1], k), lerp(box[3], box[2], up));
        text.which.push(index);
      }
      if (i < parts) {
        const n = first + i * 2;
        text.index.push(n, n + 2, n + 3, n, n + 3, n + 1);
      }
    }
    return half;
  };

  /* ---------- the rails behind the tubes ---------- */
  const rails = { position: [], which: [], index: [] };
  const rail = ({ index, at, wide, high, depth }) => {
    const [half, thick] = RAIL;
    const [left, right, top] = [-GAP, wide + GAP, high + GAP];
    /* one piece, from its left or lower end to the other: two sides, and the front, which gets most of the light */
    const piece = (s0, y0, s1, y1) => {
      const upright = s0 === s1;
      const spot = (s, y, side, off) => (upright ? at(s + side * half, y, off) : at(s, y + side * half, off));
      for (const [a, i, b, j] of [
        [-1, 0, -1, thick],
        [1, thick, 1, 0],
        [-1, thick, 1, thick],
      ]) {
        const first = rails.which.length;
        for (const corner of [
          spot(s0, y0, a, i),
          spot(s0, y0, b, j),
          spot(s1, y1, b, j),
          spot(s1, y1, a, i),
        ]) {
          rails.position.push(...corner);
          rails.which.push(index + (i === j ? 0.25 : 0));
        }
        rails.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
      }
    };
    piece(left, 0, left, top + half);
    piece(right, 0, right, top + half);
    const bends = depth ? 10 : 1;
    for (let i = 0; i < bends; i++)
      piece(lerp(left, right, i / bends), top, lerp(left, right, (i + 1) / bends), top);
  };

  const halves = exits.map((exit) => {
    if (exit.path) {
      tube(exit.index, exit.path, TUBE);
      rail(exit);
    }
    return exit.hasName ? write(exit) : 0;
  });

  const geometry = (data, sizes) => {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of Object.entries(sizes))
      g.setAttribute(name, new THREE.Float32BufferAttribute(data[name], size));
    g.setIndex(data.index);
    return g;
  };
  const add = (g, material) => {
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };

  add(
    geometry(rails, { position: 3, which: 1 }),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      side: THREE.DoubleSide,
      vertexShader:
        head +
        /* glsl */ `
        attribute float which;
        varying vec3 w;
        flat varying vec3 glow;
        void main() {
          w = position;
          glow = uTints[int(which)] * levelOf(int(which)) * (fract(which) > .1 ? .30 : .05);
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        varying vec3 w;
        flat varying vec3 glow;
        void main() {
          vec3 c = vec3(.030, .032, .037) * (uSky * .1 + inkAt(w.xz) * .8 + uLamp * .1) + glow;
          gl_FragColor = vec4(mix(throughWater(c, w), fogCol(w), fogAmt(w)) * lit(w), 1.);
        }
      `,
    }),
  );

  const light = geometry(tubes, { from: 3, to: 3, corner: 2, run: 3, which: 1 });
  light.setAttribute('position', light.getAttribute('from'));
  add(
    light,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      /* the brighter one wins, so that two pieces can meet in a corner */
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      vertexShader:
        head +
        /* glsl */ `
        attribute vec3 from, to, run;
        attribute vec2 corner;
        attribute float which;
        varying vec3 w;
        flat varying vec3 a, b, r, ink;
        flat varying float level;
        void main() {
          vec3 u = normalize(to - from), p = corner.x < 0. ? from : to, eye = cameraPosition - p;
          float wide = .09 + length(eye) * .0045;
          w = p + (u * corner.x + normalize(cross(u, eye)) * corner.y) * wide;
          a = from;
          b = to;
          r = run;
          ink = uTints[int(which + .5)];
          level = levelOf(int(which + .5)) * (run.z < ${((TUBE + LINE) / 2).toFixed(3)} ? uNamed : 1.);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        edge +
        /* glsl */ `
        varying vec3 w;
        flat varying vec3 a, b, r, ink;
        flat varying float level;
        void main() {
          // how close the line of sight comes to the middle of the tube
          vec3 d = normalize(w - cameraPosition), u = b - a, c = cameraPosition - a;
          float along = length(u);
          u /= along;
          float k = dot(u, d), e = dot(d, c), s = clamp((dot(u, c) - k * e) / max(1. - k * k, 1e-4), 0., along), t = k * s - e,
            off = length(cameraPosition + d * t - a - u * s);
          // now and then a light runs up both sides, and they meet at the top
          float x = r.x + s, up = min(x, r.y - x), behind = mod(uT * 3.4 + ink.g * 40. + r.y * 7., 27.) - up,
            run = r.z > ${((TUBE + LINE) / 2).toFixed(3)} ? smoothstep(-.4, .1, behind) * exp(-max(behind, 0.) * 1.4) * step(.001, uT) : 0.;
          // never thinner than a pixel, or it would flicker from far away
          float pixel = max(length(dFdx(d)), length(dFdy(d))) * t, thick = max(r.z, pixel * .75),
            core = smoothstep(thick + pixel * .7, thick - pixel * .7, off);
          if (core < .002) discard;
          // white in the middle and the pure colour at the rim, like a real one
          float middle = sqrt(max(1. - sq(off / thick), 0.));
          vec3 col = (ink * (2.6 + 5.2 * middle + 9. * run) + .6 * middle * middle + 2.8 * run) * level * mix(r.z / thick, 1., .6);
          // from close up it covers much more of the picture, and would blind you
          col /= 1. + r.z / t * 210.;
          gl_FragColor = vec4(edge(col, core) * lit(w) * uLight * veil(w) * (1. - fogAmt(w) * .55), 1.);
        }
      `,
    }),
  );
  add(
    geometry(text, { position: 3, uv: 2, which: 1 }),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader:
        head +
        /* glsl */ `
        attribute float which;
        varying vec3 w;
        varying vec2 at;
        flat varying vec3 ink;
        flat varying float level;
        void main() {
          w = position;
          at = uv;
          ink = uTints[int(which + .5)];
          level = levelOf(int(which + .5));
          level = (.5 + .5 * level) * step(.001, level) * uNamed;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        edge +
        /* glsl */ `
        uniform sampler2D tNames;
        varying vec3 w;
        varying vec2 at;
        flat varying vec3 ink;
        flat varying float level;
        void main() {
          // sharp from close up too
          vec2 grain = fwidth(at) * vec2(textureSize(tNames, 0));
          float soft = min(max(grain.x, grain.y), 1.) * .5, mask = smoothstep(.5 - soft, .5 + soft, texture2D(tNames, at).r);
          mask *= smoothstep(0., .2, level);
          if (mask < .004) discard;
          vec3 col = (ink * 2.7 + .68) * level;
          gl_FragColor = vec4(edge(col, mask) * lit(w) * uLight * veil(w) * (1. - fogAmt(w) * .55), mask);
        }
      `,
    }),
  );

  /* ---------- the same light, sorted by the room it falls into, for the walls and floors there ---------- */
  const inRoom = rooms.map(({ id }, i) =>
    exits.filter((exit) => exit.rooms.includes(i) || (exit.path && rooms[exit.room].id === SHARED[id])),
  );
  const most = Math.max(...inRoom.map((list) => list.length));
  const none = () => new THREE.Vector4();
  const sets = inRoom.map((list) => ({
    uNamed: own.uNamed,
    uFeet: {
      value: Array.from({ length: most }, (_, i) => (list[i] ? none().fromArray(list[i].feet) : none())),
    },
    uShine: { value: Array.from({ length: most }, (_, i) => none().setW(list[i]?.high ?? 0)) }, // colour, height
    /* the middle of the name, half its width, how far the wall curves away, and whether there is a frame */
    uSign: {
      value: Array.from({ length: most }, (_, i) =>
        list[i]
          ? none().set(list[i].middle, halves[list[i].index], list[i].depth, list[i].path ? 1 : 0)
          : none(),
      ),
    },
  }));

  return {
    most,
    sets,
    levels,
    /* eye: where the camera is. named: how much of the names shows, from 0 to 1. dim: what else changes a frame */
    step(dt, eye, named, dim) {
      own.uNamed.value = ease(own.uNamed.value, named, 3, dt);
      exits.forEach((exit) => {
        const { index } = exit;
        const [near, k] = [brightness(exit.from(eye.x, eye.z)), dim(exit)];
        const step = levels[index] ? 1 - Math.exp(-4 * dt) : 1;
        levels[index] += (near * k - levels[index]) * step;
        shine[index] += (Math.sqrt(near) * k - shine[index]) * step;
      });
      inRoom.forEach((list, i) => {
        list.forEach(({ index }, k) => {
          const { r, g, b } = inks[index];
          Object.assign(sets[i].uShine.value[k], {
            x: r * shine[index],
            y: g * shine[index],
            z: b * shine[index],
          });
        });
      });
    },
  };
}
