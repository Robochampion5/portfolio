// The building as a model on a table: cut open above the doorsteps and seen from outside, with everything in it that moves.
// The mini map and the index show it.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { touch } from '../device.js';
import { STOPS } from '../flight.js';
import { indexOf, looks, roomAt, rooms } from '../rooms.js';
import { DOORS, ROOMS, WAYS } from '../ui/plan.js';
import { sideOf } from './building.js';
import { MOTION } from './particles.js';
import { SIDE, ready } from './shapes.js';
import { GLSL, TANK, uniforms, vec3 } from './shared.js';

export const CUT = 2.7; // metres above the floor
/* from light to the colours of a screen, the same way as in post.js */
export const FILM = /* glsl */ `
  vec3 film(vec3 x) {
    x = clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.);
    return mix(x * 12.92, 1.055 * pow(max(x, 0.), vec3(1. / 2.4)) - .055, step(.0031308, x));
  }
`;
const BLOCK = [-35.95, 35.95, -23.9, 27.3, -3.1]; // the outside: west, east, north, south, bottom
const DOTS = touch ? 3000 : 9000; // beads in each of the small sculptures
const attr = (g, name, a, size) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, size));

/* what a surface is, in the attribute "kind" */
const [ROOM, INK, CAP, OUTSIDE, LINE, DOOR, ROUTE] = [0, 1, 2, 3, 4, 5, 6];
const POOL = 7; // the material of the black water, see tools/bake/floor.py

function buildGeometry(floor) {
  const [P, N, L, A, K, I] = [[], [], [], [], [], []];
  const quad = (points, normal, lights, colour, kind, room) => {
    const first = P.length / 3;
    points.forEach((p, i) => {
      P.push(...p);
      N.push(...normal);
      L.push(...(lights?.[i] ?? [0, 0]));
      A.push(...colour);
      K.push(kind, room);
    });
    const e = vec3(...points[1]).sub(vec3(...points[0]));
    const f = vec3(...points[3]).sub(vec3(...points[0]));
    const order = e.cross(f).dot(vec3(...normal)) < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    I.push(...order.map((k) => first + k));
  };
  /* what stands in the way at the height of the cut */
  const walls = floor.boxes
    .filter(([, , , , y0, y1]) => y0 < CUT - 0.05 && y1 > CUT)
    .map(([cx, cz, hx, hz, , , yaw]) => ({ cx, cz, hx, hz, c: Math.cos(yaw), s: Math.sin(yaw) }));
  const inWall = (x, z) =>
    walls.some(({ cx, cz, hx, hz, c, s }) => {
      const [dx, dz] = [x - cx, z - cz];
      return Math.abs(dx * c - dz * s) < hx && Math.abs(dx * s + dz * c) < hz;
    });

  for (const face of floor.faces) {
    const { axis, normal, colour, mat, corner } = sideOf(floor, face);
    if (face[1] === 3) continue; // ceilings
    const [foot, head] = [corner(0, 0).p[1], corner(0, 1).p[1]];
    if (axis === 1 ? foot > CUT : foot > CUT - 0.05) continue;
    const [x, , z] = corner(0.5, 0.5).p;
    if (
      axis !== 1 &&
      (x < BLOCK[0] + 0.05 || x > BLOCK[1] - 0.05 || z < BLOCK[2] + 0.05 || z > BLOCK[3] - 0.05)
    )
      continue;
    const top = axis === 1 ? 1 : Math.min(1, (CUT - foot) / (head - foot));
    const corners = [corner(0, 0), corner(1, 0), corner(1, top), corner(0, top)];
    const middle = [0, 2].map((k) => (corners[0].p[k] + corners[2].p[k]) / 2 + normal[k] * 0.35);
    const room = roomAt(...middle);
    quad(
      corners.map(({ p }) => p),
      normal,
      corners.map(({ light }) => light),
      colour,
      mat === POOL && axis === 1 ? INK : ROOM,
      room,
    );
    if (axis === 1 || head <= CUT) continue;

    /* the line where the wall was cut. Leave out what runs through another wall */
    const [a, b] = [corners[3].p, corners[2].p];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.25));
    const at = (k) => [a[0] + ((b[0] - a[0]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n];
    let from = -1;
    for (let k = 0; k <= n; k++) {
      const [x, z] = at(k + 0.5);
      const free = k < n && !inWall(x + normal[0] * 0.03, z + normal[2] * 0.03);
      if (free && from < 0) from = k;
      if (free || from < 0) continue;
      const [p, q] = [at(from), at(k)];
      const wide = 0.1;
      quad(
        [
          [p[0], CUT + 0.02, p[1]],
          [q[0], CUT + 0.02, q[1]],
          [q[0] - normal[0] * wide, CUT + 0.02, q[1] - normal[2] * wide],
          [p[0] - normal[0] * wide, CUT + 0.02, p[1] - normal[2] * wide],
        ],
        [0, 1, 0],
        null,
        [1, 1, 1],
        LINE,
        room,
      );
      from = -1;
    }
  }
  for (const { cx, cz, hx, hz, c, s } of walls) {
    quad(
      [
        [-hx, -hz],
        [hx, -hz],
        [hx, hz],
        [-hx, hz],
      ].map(([u, w]) => [cx + u * c + w * s, CUT, cz - u * s + w * c]),
      [0, 1, 0],
      null,
      [1, 1, 1],
      CAP,
      roomAt(cx, cz),
    );
  }
  const [w, e, n, s, low] = BLOCK;
  for (const [x0, z0, x1, z1, nx, nz] of [
    [w, n, e, n, 0, -1],
    [w, s, e, s, 0, 1],
    [w, n, w, s, -1, 0],
    [e, n, e, s, 1, 0],
  ]) {
    const up = [nx, 0, nz];
    quad(
      [
        [x0, low, z0],
        [x1, low, z1],
        [x1, CUT, z1],
        [x0, CUT, z0],
      ],
      up,
      null,
      [1, 1, 1],
      OUTSIDE,
      0,
    );
    quad(
      [
        [x0, CUT, z0],
        [x1, CUT, z1],
        [x1 - nx * 0.1, CUT, z1 - nz * 0.1],
        [x0 - nx * 0.1, CUT, z0 - nz * 0.1],
      ].map(([x, y, z]) => [x, y + 0.02, z]),
      [0, 1, 0],
      null,
      [1, 1, 1],
      LINE,
      9,
    );
  }
  /* a strip on the floor. The numbers in "lights" run across it, for the soft edges. A door has two rooms instead of a colour */
  const strip = ([x0, z0], [x1, z1], wide, y, kind, colour = [1, 1, 1]) => {
    const long = Math.hypot(x1 - x0, z1 - z0);
    const [nx, nz] = [((z1 - z0) / long) * wide, (-(x1 - x0) / long) * wide];
    quad(
      [
        [x0 - nx, y, z0 - nz],
        [x1 - nx, y, z1 - nz],
        [x1 + nx, y, z1 + nz],
        [x0 + nx, y, z0 + nz],
      ],
      [0, 1, 0],
      [
        [0, -1],
        [long, -1],
        [long, 1],
        [0, 1],
      ],
      colour,
      kind,
      9,
    );
  };
  /* like the frames in the building, each side of a door has the colour of the room it leads to */
  for (const [x0, z0, x1, z1, ...ids] of DOORS) {
    const [one, other] = ids.map(indexOf);
    const beside = (side) => {
      const k = (1.2 * side) / Math.hypot(x1 - x0, z1 - z0);
      return roomAt((x0 + x1) / 2 + (z1 - z0) * k, (z0 + z1) / 2 - (x1 - x0) * k);
    };
    const turned = beside(1) === one || beside(-1) === other;
    strip([x0, z0], [x1, z1], 0.62, 0.03, DOOR, turned ? [one, other, 0] : [other, one, 0]);
  }
  /* the way the ride takes, as a dotted line */
  const way = new THREE.CatmullRomCurve3(
    floor.loop.map(([x, z]) => vec3(x, 0, z)),
    true,
    'centripetal',
  );
  const dashes = Math.round(way.getLength() / 1.1);
  for (let i = 0; i < dashes; i++) {
    const [a, b] = [way.getPointAt(i / dashes), way.getPointAt((i + 0.42) / dashes)];
    strip([a.x, a.z], [b.x, b.z], 0.06, 0.045, ROUTE);
  }

  const g = new THREE.BufferGeometry();
  attr(g, 'position', P, 3);
  attr(g, 'normal', N, 3);
  attr(g, 'lm', L, 2);
  attr(g, 'alb', A, 3);
  attr(g, 'kind', K, 2);
  g.setIndex(I);
  return g;
}

/* the solid parts between the rooms, as a picture: white where nobody can go */
function massTexture() {
  const [w, e, n, s] = BLOCK;
  const canvas = document.createElement('canvas');
  const scale = 26;
  [canvas.width, canvas.height] = [(e - w) * scale, (s - n) * scale];
  const pen = canvas.getContext('2d');
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = pen.strokeStyle = '#fff';
  pen.fillRect(2, 2, canvas.width - 4, canvas.height - 4);
  pen.setTransform(scale, 0, 0, scale, -w * scale, -n * scale);
  pen.fillStyle = pen.strokeStyle = '#000';
  pen.lineWidth = 0.34;
  for (const d of [WAYS, ...ROOMS.map(({ shape }) => shape)]) {
    const path = new Path2D(d);
    pen.fill(path);
    pen.stroke(path);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

export function buildModel(floor, building, live) {
  const scene = new THREE.Scene();
  const own = {
    tS: building.own.tS,
    tL: building.own.tL,
    tG: building.own.tG,
    tC: building.own.tC,
    tMarks: building.own.tMarks,
    uMax: building.own.uMax,
    uSheet: building.own.uSheet,
    tMass: { value: massTexture() },
    uRoomInk: { value: looks.map(({ ink }) => ink) },
    uHere: { value: new Float32Array(9) }, // how much each room is lit up, because you are there or point at it
    uYou: { value: new THREE.Vector4() }, // where you are: x, z, and the way you look
    uClose: { value: 0 }, // 0 for the index, 1 for the mini map
  };

  const body = new THREE.Mesh(
    buildGeometry(floor),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      vertexShader: /* glsl */ `
        attribute vec2 lm, kind;
        attribute vec3 alb;
        varying vec2 vL;
        varying vec3 w, n, a;
        flat varying float k, r;
        void main() {
          vL = lm;
          w = position;
          n = normal;
          a = alb;
          k = kind.x;
          r = kind.y;
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform sampler2D tS, tL, tG, tC, tMarks;
        uniform vec3 uMax, uRoomInk[9];
        uniform vec4 uSheet, uYou;
        uniform float uHere[9], uClose;
        varying vec2 vL;
        varying vec3 w, n, a;
        flat varying float k, r;
        void main() {
          int id = int(min(r, 8.) + .5);
          float here = r > 8.5 ? 0. : uHere[id];
          vec3 ink = uRoomInk[id], c;
          if (k > 5.5) c = vec3(.16, .19, .25);
          else if (k > 4.5) {
            vec3 to = uRoomInk[int((vL.y < 0. ? a.x : a.y) + .5)];
            c = (to * .85 + .05) * (.12 + .88 * exp(-sq((abs(vL.y) - .45) * 3.))) * smoothstep(1., .75, abs(vL.y)) * smoothstep(.0, .12, abs(vL.y));
          }
          else if (k > 3.5) c = r > 8.5 ? vec3(.10, .13, .18) : mix(vec3(.17, .21, .29), ink * 1.5 + .10, .25 + .75 * here) * (1. + 1.6 * here);
          else if (k > 2.5) c = vec3(.010, .0125, .017) * smoothstep(${BLOCK[4].toFixed(1)}, ${CUT.toFixed(1)}, w.y);
          else if (k > 1.5) c = vec3(.0125, .0155, .021);
          else {
            float S = texture2D(tS, vL).r, L = texture2D(tL, vL).r, G = texture2D(tG, vL).r;
            S *= S * uMax.x;
            L *= L * uMax.y;
            G *= G * uMax.z;
            float grain = .75 + .4 * texture2D(tC, w.xz * .11 + w.y * .1).r;
            vec3 base = a * grain * (k > .5 ? .22 : 1.);
            if (n.y > .5 && k < .5) {
              float mark = texture2D(tMarks, (w.xz - uSheet.xy) / uSheet.zw).r;
              base = mix(base, vec3(.55), mark * .6);
              // slabs of two metres
              vec2 q = abs(fract(w.xz / 2. - .5) - .5), d = fwidth(w.xz / 2.);
              base *= 1. - .35 * max(smoothstep(.012 + d.x, .012, q.x), smoothstep(.012 + d.y, .012, q.y)) * clamp(.03 / max(d.x, d.y), 0., 1.);
            }
            // the real light of the building, and each room filled with its own colour
            vec3 E = (vec3(.9, 1., 1.2) * min(S, 1.6) * .16 + uLamp * L * .62) + ink * (.10 + 1.15 * G) * (.85 + 1.9 * here) + vec3(.010, .012, .016);
            c = base * E * 1.7;
            c *= .55 + .45 * smoothstep(-2.2, 1.4, w.y);
          }
          gl_FragColor = vec4(c, 1.);
        }
      `,
    }),
  );
  body.frustumCulled = false;
  scene.add(body);

  /* the mass between the rooms */
  const [west, east, north, south] = BLOCK;
  const lid = new THREE.PlaneGeometry(east - west, south - north);
  lid.rotateX(-Math.PI / 2);
  lid.translate((west + east) / 2, CUT - 0.012, (north + south) / 2);
  const mass = new THREE.Mesh(
    lid,
    new THREE.ShaderMaterial({
      uniforms: own,
      vertexShader:
        'varying vec2 u; void main() { u = vec2(uv.x, 1. - uv.y); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tMass;
        varying vec2 u;
        void main() {
          if (texture2D(tMass, u).r < .5) discard;
          gl_FragColor = vec4(.0125, .0155, .021, 1.);
        }
      `,
    }),
  );
  scene.add(mass);

  /* the water */
  const pool = new THREE.PlaneGeometry(TANK.x1 - TANK.x0, TANK.z1 - TANK.z0);
  pool.rotateX(-Math.PI / 2);
  pool.translate((TANK.x0 + TANK.x1) / 2, 0, (TANK.z0 + TANK.z1) / 2);
  const water = new THREE.Mesh(
    pool,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      transparent: true,
      depthWrite: false, // so that the car shows through
      vertexShader: /* glsl */ `
        uniform float uWater;
        varying vec3 w;
        void main() {
          w = vec3(position.x, min(uWater, ${(CUT - 0.1).toFixed(2)}), position.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        /* glsl */ `
        uniform vec3 uRoomInk[9];
        varying vec3 w;
        void main() {
          float net = texture2D(tCaustic, w.xz / 9.2).r;
          vec2 slope = texture2D(tWaves, w.xz / 7.).xy;
          float glint = pow(max(dot(normalize(vec3(-slope.x, 1., -slope.y) * vec3(3., 1., 3.)), normalize(vec3(.35, .8, -.5))), 0.), 24.);
          vec3 c = uRoomInk[4] * .16 + vec3(.004, .030, .044) + vec3(.05, .13, .18) * min(net, 3.) * .5 + vec3(.6, .8, 1.) * glint * .10;
          gl_FragColor = vec4(c, .74);
        }
      `,
    }),
  );
  water.renderOrder = 2;
  scene.add(water);

  /* ---------- the sculptures that nobody is looking at right now, small and in motion ---------- */
  const dots = new THREE.BufferGeometry();
  attr(dots, 'position', new Array(DOTS * 3).fill(0), 3);
  const size = { value: 1 };
  const figures = rooms.map(({ shape, stage }, i) => {
    if (shape === null) return null;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        tA: { value: null },
        tN: { value: null },
        uStop: { value: shape },
        uStage: { value: vec3(...stage) },
        uInk: { value: looks[i].ink },
        uPaper: { value: looks[i].paper },
        uSize: size,
        uGlow: { value: 1 },
        /* these belong to flying and printing. Nothing here does either */
        uNozzle: { value: vec3() },
        uNozzleTo: { value: vec3() },
        uRoute: { value: Array.from({ length: STOPS }, () => vec3()) },
        uAcross: { value: new THREE.Vector2() },
        uFlood: { value: 0 },
      },
      vertexShader:
        GLSL +
        MOTION +
        /* glsl */ `
        uniform sampler2D tA, tN;
        uniform vec3 uStage;
        uniform vec3 uInk, uPaper;
        uniform float uStop, uSize, uGlow;
        varying vec3 c;
        void main() {
          int i = (gl_VertexID * ${Math.floor((SIDE * SIDE) / DOTS)}) % ${SIDE * SIDE};
          ivec2 id = ivec2(i % ${SIDE}, i / ${SIDE});
          vec4 q = texelFetch(tA, id, 0), m = texelFetch(tN, id, 0);
          // seen from above they all stand straight on the page
          vec3 n = m.xyz, p = onStage(pose(q, n, uStop, uT), vec4(uStage, atan(viewMatrix[0][2], viewMatrix[2][2])));
          n = normalize(n);
          float k = m.w;
          vec3 base = k < .5 ? uPaper : k < 1.5 ? uInk : k < 2.5 ? vec3(.02, .50, .92) : k < 3.5 ? vec3(.92, .05, .34) : k < 4.5 ? vec3(1., .66, .05) : k < 5.5 ? vec3(.018, .022, .034) : vec3(.35, .42, .62);
          c = base * (.10 + .62 * max(n.y * .8 + .2, 0.)) * uGlow;
          vec4 v = viewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * v;
          gl_PointSize = clamp(uSize * .062 / -v.z, 1., 9.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 c;
        void main() {
          if (length(gl_PointCoord - .5) > .5) discard;
          gl_FragColor = vec4(c, 1.);
        }
      `,
    });
    const points = new THREE.Points(dots, material);
    points.frustumCulled = false;
    scene.add(points);
    return points;
  });

  /* shows the model instead of the building itself */
  class ModelPass extends Pass {
    constructor(camera, options) {
      super();
      this.camera = camera;
      this.options = options;
      this.needsSwap = false;
      this.enabled = false;
    }
    setSize(width, height) {
      this.height = height;
    }
    render(renderer, writeBuffer, readBuffer) {
      model.draw(renderer, readBuffer, this.camera, { ...this.options(), height: this.height, small: false });
    }
  }

  /* for photograph(): upside down, because that is how pictures are read back */
  const developing = new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { t: { value: null } },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader:
        'varying vec2 u; void main() { u = vec2(uv.x, 1. - uv.y); gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        uniform sampler2D t;
        varying vec2 u;
        ${FILM}
        void main() {
          vec4 c = texture2D(t, u);
          gl_FragColor = vec4(film(c.rgb / max(c.a, .01) * 1.6), c.a);
        }
      `,
    }),
  );

  const model = {
    scene,
    own,
    pass: (camera, options) => new ModelPass(camera, options),
    /* a picture to put on the page */
    photograph(renderer, camera, width, height, options) {
      const large = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples: 4 });
      const print = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
      model.draw(renderer, large, camera, { ...options, height, small: true });
      developing.material.uniforms.t.value = large.texture;
      renderer.setRenderTarget(print);
      developing.render(renderer);
      const pixels = new Uint8ClampedArray(width * height * 4);
      renderer.readRenderTargetPixels(print, 0, 0, width, height, new Uint8Array(pixels.buffer));
      renderer.setRenderTarget(null);
      large.dispose();
      print.dispose();
      return new ImageData(pixels, width, height);
    },
    /*
      camera   where to look from
      height   of the picture, in pixels
      shown    the room that has the real beads in it
      busy     whether they are on their way
      small    true for the mini map, which leaves out what is too small to see
    */
    draw(renderer, target, camera, { height, shown, busy, small }) {
      size.value = height / Math.tan((camera.fov * Math.PI) / 360);
      figures.forEach((points, i) => {
        if (!points) return;
        points.geometry.setDrawRange(0, small ? DOTS / 3 : DOTS);
        const { p, n } = ready(rooms[i].shape) || {};
        points.visible = Boolean(p) && (i !== shown || busy);
        points.material.uniforms.tA.value = p ?? null;
        points.material.uniforms.tN.value = n ?? null;
      });
      const usual = [uniforms.uFog.value, uniforms.uDark.value];
      [uniforms.uFog.value, uniforms.uDark.value, uniforms.uModel.value] = [0, 0, 1];
      const { autoClear } = renderer;
      const alpha = renderer.getClearAlpha();
      renderer.autoClear = false;
      renderer.setRenderTarget(target);
      renderer.setClearAlpha(0); // nothing around it
      renderer.clear();
      renderer.setClearAlpha(alpha);
      renderer.render(scene, camera);
      live(small).forEach((thing) => {
        const { visible } = thing;
        thing.visible = true;
        renderer.render(thing, camera);
        thing.visible = visible;
      });
      renderer.setRenderTarget(null);
      renderer.autoClear = autoClear;
      [uniforms.uFog.value, uniforms.uDark.value] = usual;
      uniforms.uModel.value = 0;
    },
  };
  return model;
}
