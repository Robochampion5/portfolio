// The visitor as a character: a student in a hoodie, with headphones. He was modelled in tools/character/builder.mjs, moves as
// in moves.js, and gets his light from the room he is in.
import * as THREE from 'three';
import { touch } from '../device.js';
import { createMoves } from '../moves.js';
import { rooms } from '../rooms.js';
import { FRAMES } from './building.js';
import { fetchPack } from './pack.js';
import { GLOSS, GLSL, LIMBS, clamp, uniforms, vec3 } from './shared.js';
import { GAP, OFF } from '../exits.js';
import builderUrl from '../assets/character/builder.bin?url';

const LOOK = touch ? 32 : 64; // pixels of each side of the picture he takes of his surroundings
const DRYING = 14; // seconds

/* what throws his shadow: from one joint to another one, in metres from there, and how thick it is */
const BODY = [
  ['hips', [0, 0, 0], 'chest', [0, 0.32, 0], 0.17],
  ['head', [0, 0.17, 0], 'head', [0, 0.29, 0], 0.24],
  ['armL', [0, 0, 0], 'handL', [0, -0.05, 0], 0.075],
  ['armR', [0, 0, 0], 'handR', [0, -0.05, 0], 0.075],
  ['legL', [0, 0, 0], 'shinL', [0, 0, 0], 0.09],
  ['legR', [0, 0, 0], 'shinR', [0, 0, 0], 0.09],
  ['shinL', [0, 0, 0], 'footL', [0, 0, 0], 0.08],
  ['shinR', [0, 0, 0], 'footR', [0, 0, 0], 0.08],
  ['footL', [0, -0.03, -0.04], 'footL', [0, -0.05, 0.13], 0.06],
  ['footR', [0, -0.03, -0.04], 'footR', [0, -0.05, 0.13], 0.06],
];

const VERTEX = /* glsl */ `
  attribute vec4 place, facing;
  uniform mat4 uJoints[JOINTS];
  uniform float uLimit;
  varying vec3 w, n, l, r;
  varying float ao;
  flat varying int m;
  void main() {
    int code = int(place.w + .5), joint = code / 64;
    m = code - joint * 64;
    l = place.xyz / 32767. * uLimit; // on its own joint, where the pattern of the cloth stays put
    r = facing.xyz;
    w = (uJoints[joint] * vec4(l, 1.)).xyz;
    n = mat3(uJoints[joint]) * facing.xyz;
    ao = max(facing.w, 0.);
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
  }
`;

const FRAGMENT =
  GLSL +
  GLOSS +
  FRAMES +
  /* glsl */ `
  uniform samplerCube tEnv;
  uniform sampler2D tC;
  uniform vec4 uPaint[SURFACES], uKind[SURFACES]; // colour and roughness; metal, lacquer, nap of the cloth, pattern
  uniform vec3 uKey, uEdge, uKeyInk, uEdgeInk, uGlowAt, uGlowInk;
  uniform float uHere, uWet, uCowl, uClose;
  varying vec3 w, n, l, r;
  varying float ao;
  flat varying int m;

  // dents in a surface, from its height. Nothing has to be unwrapped for it
  vec3 dent(vec3 q, float h, float k) {
    vec3 dx = dFdx(w), dy = dFdy(w), a = cross(dy, q), b = cross(q, dx);
    float d = dot(dx, a);
    return normalize(abs(d) * q - k * sign(d) * (dFdx(h) * a + dFdy(h) * b));
  }
  // soft hills, from 0 to 1, about one for each unit
  float hills(vec3 p) {
    vec3 i = floor(p), f = p - i;
    f = f * f * f * (f * (f * 6. - 15.) + 10.);
    vec2 a = i.xy + i.z * 17.31, b = a + 17.31;
    return mix(
      mix(mix(hash(a), hash(a + vec2(1., 0.)), f.x), mix(hash(a + vec2(0., 1.)), hash(a + 1.), f.x), f.y),
      mix(mix(hash(b), hash(b + vec2(1., 0.)), f.x), mix(hash(b + vec2(0., 1.)), hash(b + 1.), f.x), f.y), f.z);
  }
  // how high the folds of the cloth are, in metres
  float folds(vec3 p) {
    vec3 bend = vec3(hills(p * 8.), hills(p * 8. + 7.7), 0.);
    float crease = 1. - abs(hills(p * vec3(9., 17., 9.) + bend * 2.6) * 2. - 1.);
    return hills(p * vec3(8., 12., 8.) + bend * 1.7 + 3.1) * .013 + crease * crease * .0045;
  }
  // what a lamp does on this surface. d: the way to it
  vec3 lamp(vec3 q, vec3 v, vec3 d, vec3 base, vec3 f0, float rough, float coat, float hidden, float wrap) {
    float nl = dot(q, d), soft = max((nl + wrap) / (1. + wrap), 0.);
    vec3 h = normalize(d + v), f = f0 + (1. - f0) * pow(1. - clamp(dot(h, v), 0., 1.), 5.);
    return base * soft * .32 + (f * shine(q, h, rough) * .25 + coat * .04 * shine(q, h, .2) * .3) * max(nl, 0.) * hidden;
  }
  void main() {
    // he is put together out of small cubes, and taken apart again
    if (uHere < 1.) {
      vec3 cube = floor(l * 46.);
      float turn = hash(cube.xy + cube.z * 7.31);
      if (turn > uHere * 1.02) discard;
    }
    // right in front of the camera he makes way
    if (uClose < 1. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > uClose) discard;

    vec4 paint = uPaint[m], kind = uKind[m];
    vec3 base = paint.rgb, q = normalize(n), v = normalize(cameraPosition - w), a = abs(r);
    float rough = paint.a, far = distance(w, cameraPosition);
    int pattern = int(kind.w + .5);
    vec2 cloth = a.y > max(a.x, a.z) ? l.xz : a.x > a.z ? l.zy : l.xy;
    if (pattern == 1) {
      // soft folds, and from close up the twill
      q = dent(q, folds(l + float(m) * .37), 1.);
      float weave = sin((cloth.x + cloth.y) * 1200.) * smoothstep(1.7, .7, far);
      base *= 1. + .10 * weave;
    } else if (pattern == 2) {
      float ribs = sin(cloth.x * 552.) * smoothstep(5., 2., far);
      q = normalize(q + (a.y > .8 ? vec3(0.) : normalize(cross(q, vec3(0., 1., 0.)) + 1e-4)) * ribs * .45);
      base *= 1. + .12 * ribs;
    } else if (pattern == 3) base *= .96 + .08 * texture2D(tC, cloth * 3.).r;
    // wet cloth is darker, and shines
    float wet = uWet * step(.5, kind.w) * step(kind.w, 2.5);
    base *= 1. - .48 * wet;
    rough = mix(rough, .34, wet * .8);

    // under the hood there is less light, and none from above
    float lid = uCowl * (m == HAIR ? 1. : m == SKIN ? step(0., l.y) : 0.),
      shade = ao * mix(1., smoothstep(-.02, .15, l.z) * (1. - .85 * smoothstep(.1, .8, r.y)), lid);
    float nv = clamp(dot(q, v), .001, 1.), hidden = clamp(shade * 1.15 + sq(nv + shade) * .4 - .2, 0., 1.);
    vec3 f0 = mix(vec3(.04), base, kind.x), body = base * (1. - kind.x);
    vec2 s = split(rough, nv);
    vec3 around = textureLod(tEnv, q, 4.4).rgb, mirror = textureLod(tEnv, reflect(-v, q), rough * 5.5).rgb;
    vec3 c = body * around * 1.9 * shade + mirror * (f0 * s.x + s.y) * hidden * 1.5;
    float skin = kind.y * (.04 + .96 * pow(1. - nv, 5.));
    c = c * (1. - skin) + textureLod(tEnv, reflect(-v, q), 1.).rgb * skin * hidden * 1.4;

    // one lamp over your shoulder and one behind him, so that he always stands out. With the lights out they are dim
    float lights = blackout(w);
    c += lamp(q, v, uKey, body, f0, rough, kind.y, hidden, .35) * uKeyInk * mix(shade, 1., .3) * mix(.3, 1., lights);
    c += lamp(q, v, uEdge, body, f0, rough, kind.y, hidden, .1) * uEdgeInk * mix(shade, 1., .25) * (1. - .85 * lid) * mix(.6, 1., lights);
    // the sculpture
    vec3 d = uGlowAt - w;
    float metres = dot(d, d);
    c += lamp(q, v, d / sqrt(metres), body, f0, min(rough + .2, 1.), kind.y, hidden, .4) * uGlowInk * 6. / (6. + metres) * mix(shade, 1., .3);
    // the frames of the doors, the torch, and the beads that fly past
    c += body * shade * (framesOn(w, q) * .42 + torchOn(w, q) + swarmOn(w, q));
    // the nap of the cloth catches light at the edges
    float edge = pow(1. - nv, 3.);
    c += (kind.z * .8 + .06) * mix(base, vec3(dot(base, vec3(.33))), .3) * edge * shade * (around * 3. + uEdgeInk * .10) * (.6 + .4 * q.y);
    if (pattern == 4) c = m == LAMP ? base * 2.2 + c * .3 : m == BULB ? base * 9. : m == GLINT ? base * .5 + c * .3 : c + base * .05;
    // light goes a little way into skin, and comes out warmer
    if (m == SKIN) c += base * vec3(1., .42, .28) * (.10 + .9 * max(dot(q, uKey) * .5 + .5, 0.)) * uKeyInk * .085 * (1.2 - shade * .5);

    if (uModel > .5) {
      gl_FragColor = vec4(base * (.35 + .75 * max(q.y * .7 + q.z * .5, 0.)) + base * .15, 1.);
      return;
    }
    // under water the light loses its red, and the waves draw their net on him
    float deep = (uWater - w.y) * inTank(w);
    if (deep > 0.) c = c * exp(-deep * vec3(.34, .10, .06)) * .75
      + base * shade * (fromAbove(deep) * (.34 + caustic(w, deep) * 1.25) * (.30 + .70 * max(q.y, 0.)) * 1.5 + poolLight(w, q));
    // each cube lights up as it finds its place
    if (uHere < 1.) c += vec3(.46, .72, 1.) * (1. - uHere) * .8;
    vec2 way = dive(w);
    if (way.y > way.x) c = throughWater(c, w);
    else c = mix(c, fogCol(w), fogAmt(w));
    gl_FragColor = vec4(c, 1.);
  }
`;

/*
  concrete  the picture of rough concrete. Its bumps are good for folds in cloth too
  frames    the frames of the doors, for their light
*/
export function buildCharacter(scene, renderer, { concrete, frames, tell }) {
  const place = new THREE.Group(); // where he stands, and the way he faces
  const root = new THREE.Group();
  place.add(root);
  place.visible = false;

  /* a small picture of everything around him. One side of it is taken again in every frame */
  const target = new THREE.WebGLCubeRenderTarget(LOOK, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cube = new THREE.CubeCamera(0.25, 40, target);
  let side = 0;

  const [set] = frames.sets;
  const own = {
    tEnv: { value: target.texture },
    tC: { value: concrete },
    uJoints: { value: [] },
    uLimit: { value: 1 },
    uPaint: { value: [] },
    uKind: { value: [] },
    /* the two lamps that go along with him: the way to them, and their light */
    uKey: { value: vec3(0, 1, 0) },
    uEdge: { value: vec3(0, 1, 0) },
    uKeyInk: { value: new THREE.Color(1.3, 1.14, 0.98) },
    uEdgeInk: { value: new THREE.Color(0.42, 0.6, 1.25) },
    uGlowAt: { value: vec3() },
    uGlowInk: { value: new THREE.Color() },
    uHere: { value: 0 }, // 0 nobody, 1 all of him
    uClose: { value: 1 }, // less when the camera gets too close
    uWet: { value: 0 },
    uCowl: { value: 0 }, // whether the hood is over his head
    uFeet: { value: set.uFeet.value },
    uShine: { value: set.uShine.value },
    uSign: { value: set.uSign.value },
    uNamed: set.uNamed,
  };

  let mesh = null;
  let moves = null;
  let joints = null;
  let loading = null;
  const [a, b, c] = [vec3(), vec3(), vec3()];
  const glow = new THREE.Color();

  async function load() {
    const { head, take } = await fetchPack(builderUrl);
    const g = new THREE.BufferGeometry();
    g.setAttribute('place', new THREE.BufferAttribute(take(Int16Array, head.vertices * 4), 4));
    g.setAttribute('facing', new THREE.BufferAttribute(take(Int8Array, head.vertices * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(take(Uint16Array, head.indices), 1));
    joints = { root };
    for (const [name, parent, x, y, z] of head.joints) {
      joints[name] = new THREE.Group();
      joints[name].position.set(x, y, z);
      (parent < 0 ? root : joints[head.joints[parent][0]]).add(joints[name]);
    }
    const names = head.joints.map(([name]) => name);
    own.uJoints.value = names.map((name) => joints[name].matrixWorld);
    own.uLimit.value = head.limit;
    own.uPaint.value = head.surfaces.map(
      ([red, green, blue, rough]) => new THREE.Vector4(red, green, blue, rough),
    );
    own.uKind.value = head.surfaces.map(([, , , , ...kind]) => new THREE.Vector4(...kind));
    const material = new THREE.ShaderMaterial({
      defines: {
        ...{ JOINTS: names.length, SURFACES: head.surfaces.length, MOST: frames.most, OFF, GAP },
        ...Object.fromEntries(
          ['hair', 'skin', 'lamp', 'glint', 'bulb'].map((name) => [
            name.toUpperCase(),
            head.names.indexOf(name),
          ]),
        ),
      },
      uniforms: { ...uniforms, ...own },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    const body = new THREE.Mesh(g, material);
    body.frustumCulled = false;
    body.visible = false;
    moves = createMoves({ joints, hips: head.hips, tell });
    scene.add(place, body);
    /* the graphics card gets ready for him in the background, for pictures like the ones he will be drawn into */
    renderer.setRenderTarget(target);
    const compiled = renderer.compileAsync(body, new THREE.PerspectiveCamera(), scene);
    renderer.setRenderTarget(null);
    await compiled;
    character.mesh = mesh = body;
  }

  const character = {
    place,
    own,
    mesh: null,
    get ready() {
      return mesh !== null;
    },
    get moves() {
      return moves;
    },
    get shows() {
      return mesh !== null && own.uHere.value > 0;
    },
    /* if it goes wrong, the next one who asks for him tries again */
    load: () =>
      (loading ??= load().catch((error) => {
        loading = null;
        console.warn('The character did not load.', error);
      })),
    /* where a joint is */
    where: (name, out) => joints?.[name].getWorldPosition(out),

    /*
      m       what the body does, see walk.js
      here    whether he is there at all
      room    the one he is in
      camera  whose picture it is
      close   how much of him shows when the camera is near, from 0 to 1
      ...     the rest is for moves.js
    */
    step(dt, { m, here, room, camera, close = 1, ...more }) {
      const { uHere, uWet, uCowl, uClose, uGlowAt, uGlowInk, uKey, uEdge } = own;
      if (here && uHere.value === 0) moves?.reset(m);
      uHere.value = clamp(uHere.value + (here ? dt / 0.42 : -dt / 0.3));
      const shows = mesh !== null && uHere.value > 0;
      if (mesh) mesh.visible = shows && close > 0.01;
      uniforms.uBody.value.set(m.x, m.feet + 0.8, m.z, shows ? uHere.value * close : 0);
      if (!shows) return;

      place.position.set(m.x, m.feet, m.z);
      place.rotation.y = m.turn + Math.PI;
      moves.step(dt, { m, ...more });
      moves.wear();
      place.updateMatrixWorld(true);

      BODY.forEach(([from, p, to, q, thick], i) => {
        joints[from].localToWorld(a.set(...p));
        joints[to].localToWorld(b.set(...q));
        uniforms.uLimbA.value[i].set(a.x, a.y, a.z, thick);
        uniforms.uLimbB.value[i].set(b.x, b.y, b.z, 0);
      });

      /* ---- the light he gets ---- */
      uClose.value = close;
      uCowl.value = moves.hood;
      const under = uniforms.uWater.value - m.base;
      const soaked = m.swims || m.wade > 0.1 ? clamp(under / 1.2) : 0;
      uWet.value = Math.max(
        soaked,
        uWet.value - dt / DRYING,
        more.rain ? Math.min(0.4, uWet.value + dt * 0.08) : 0,
      );
      const [x, y, z] = rooms[room].stage;
      uGlowAt.value.set(x, y + 3.4, z);
      uniforms.uBodyLamp.value.copy(uGlowAt.value);
      uGlowInk.value.lerp(glow.copy(uniforms.uInks.value[room]).multiplyScalar(26), 1 - Math.exp(-5 * dt));
      const { uFeet, uShine, uSign } = frames.sets[room];
      Object.assign(own.uFeet, uFeet);
      Object.assign(own.uShine, uShine);
      Object.assign(own.uSign, uSign);
      /* right, up and away, as you see it */
      a.setFromMatrixColumn(camera.matrixWorld, 0);
      b.setFromMatrixColumn(camera.matrixWorld, 1);
      camera.getWorldDirection(c);
      uKey.value.copy(a).multiplyScalar(0.62).addScaledVector(b, 0.74).addScaledVector(c, -0.5).normalize();
      uEdge.value.copy(a).multiplyScalar(-0.62).addScaledVector(b, 0.55).addScaledVector(c, 0.72).normalize();
    },

    /* look around. hide: what he does not see. all: every side at once */
    lookAround(hide, all = false) {
      if (!mesh?.visible) return;
      cube.position.copy(place.position);
      cube.position.y += 1;
      cube.updateMatrixWorld();
      if (cube.coordinateSystem !== renderer.coordinateSystem) {
        cube.coordinateSystem = renderer.coordinateSystem;
        cube.updateCoordinateSystem();
      }
      const things = [...hide, mesh];
      const seen = things.map((o) => o.visible);
      things.forEach((o) => (o.visible = false));
      const body = uniforms.uBody.value.w;
      uniforms.uBody.value.w = 0;
      for (let i = 0; i < (all ? 6 : 1); i++) {
        renderer.setRenderTarget(target, side);
        renderer.render(scene, cube.children[side]);
        side = (side + 1) % 6;
      }
      renderer.setRenderTarget(null);
      uniforms.uBody.value.w = body;
      things.forEach((o, i) => (o.visible = seen[i]));
    },
  };
  if (BODY.length !== LIMBS) throw new Error('the limbs do not match');
  return character;
}
