// Puts everything together: loading, the opening, riding and walking, and the frame loop.
import * as THREE from 'three';
import { createCamera } from './camera.js';
import { still, touch } from './device.js';
import { createDirector, placeOf } from './director.js';
import { createFlights } from './flight.js';
import { carAt, createFlood, GATES, onRide } from './flood.js';
import { createLook } from './look.js';
import { gate } from './opening/gate.js';
import { createOpening } from './opening/opening.js';
import { createQuality } from './quality.js';
import { createRide } from './ride.js';
import { indexOf, looks, roomAt, rooms } from './rooms.js';
import { buildAir } from './scene/air.js';
import { buildBits } from './scene/bits.js';
import { buildBuilding, dustSize } from './scene/building.js';
import { buildCharacter } from './scene/character.js';
import { buildCity, total } from './scene/city.js';
import { buildFluid, HALF } from './scene/fluid.js';
import { buildFrames } from './scene/frames.js';
import { buildGates } from './scene/gates.js';
import { floorMarks, wallWords } from './scene/marks.js';
import { buildMini } from './scene/mini.js';
import { buildModel } from './scene/model.js';
import { buildParticles } from './scene/particles.js';
import { buildPost } from './scene/post.js';
import { buildPosters } from './scene/posters.js';
import { buildResume } from './scene/resume.js';
import { buildRobot } from './scene/robot.js';
import { airPlane, clamp, ease, lerp, smooth, TANK, uniforms, vec3, WELL } from './scene/shared.js';
import { build, pacing, ready } from './scene/shapes.js';
import { skyLight } from './scene/sky.js';
import { buildTorch } from './scene/torch.js';
import { buildWater } from './scene/water.js';
import { createScroll } from './scroll.js';
import { createSight } from './sight.js';
import { SEAT } from './table.js';
import { createBlink } from './ui/blink.js';
import { createDot } from './ui/dot.js';
import { decode } from './ui/labels.js';
import { createMap } from './ui/map.js';
import { showPlainPage } from './ui/plain.js';
import { showPointer, showSpeed, startClock, toggleSpeed } from './ui/readouts.js';
import { createResume } from './ui/resume.js';
import { createWheel } from './ui/wheel.js';
import { createWalk, isWalkingKey } from './walk.js';
import concreteUrl from './assets/floor/concrete.webp';
import floorUrl from './assets/floor/floor.json?url';
import glowUrl from './assets/floor/light-glow.webp';
import lampsUrl from './assets/floor/light-lamps.webp';
import skyUrl from './assets/floor/light-sky.webp';

const LAST = rooms.length - 1;
const ROUND = rooms.length; // positions on the ride before it starts again
const ABOUT = indexOf('about');
const FLOOD = indexOf('will-it-sink');
const NYAYA = indexOf('nyaya-setu');
const FAR = 1.3; // rooms
const SOON = 0.5; // seconds

const all = (query) => [...document.querySelectorAll(query)];
const elements = all('section');
const panels = elements.map((el) => el.firstElementChild);
const links = all('header nav a');
const view = { width: innerWidth, height: innerHeight, ratio: 1, sharp: 1 }; // sharp: the ratio of the mini map

/* ---------- loading ---------- */

gate.load(0.3); // this file has arrived, and Three.js with it

function giveUp(message, error) {
  showPlainPage(message);
  throw error;
}

function createRenderer() {
  try {
    const canvas = document.querySelector('#gl');
    return new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
  } catch (error) {
    return giveUp('This browser cannot draw the 3D floor. The projects are below.', error);
  }
}

async function loadFloor() {
  let arrived = 0;
  const count = (thing) => {
    gate.load(0.3 + (++arrived / 6) * 0.42);
    return thing;
  };
  const loadTexture = async (url) => {
    const texture = await new THREE.TextureLoader().loadAsync(url);
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    return count(texture);
  };
  const [floor, sky, lamps, glow, concrete, robot] = await Promise.all([
    fetch(floorUrl)
      .then((answer) => answer.json())
      .then(count),
    ...[skyUrl, lampsUrl, glowUrl, concreteUrl].map(loadTexture),
    buildRobot().then(count),
  ]);
  return { floor, sky, lamps, glow, concrete, robot };
}

const renderer = createRenderer();
renderer.setClearColor(0x000102, 1);
document.body.classList.replace('flat', 'live');
panels[0].classList.add('on');

const baked = await loadFloor().catch((error) =>
  giveUp('The 3D floor did not load. Refresh to try again, or read on below.', error),
);
/* some sculptures contain words, so the fonts have to be there first. Do not wait forever for them */
await Promise.race([
  Promise.all([
    document.fonts.load('700 60px "Geist Mono"', 'SAY HI #115'),
    document.fonts.load('900 60px "Geist Mono"', '5 APPS 1 PERSON 24 HOURS'),
  ]),
  new Promise((done) => setTimeout(done, 2500)),
]).catch(() => {});
gate.load(0.8);
await build(rooms[0].shape, true);
gate.load(0.88);

const scene = new THREE.Scene();
const { floor, robot } = baked;
const frames = buildFrames(scene);
const building = buildBuilding(scene, renderer, {
  ...baked,
  paint: wallWords(),
  marks: floorMarks(),
  frames,
});
const box = buildAir(scene, floor, baked.concrete, dustSize);
const particles = buildParticles(scene, renderer);
const inTheAir = [...box.air, particles.rain]; // drawn before or after the water of the stepwell, see scene/water.js
const torch = buildTorch(renderer);
torch.casters.add(particles.shade);
const water = buildWater(scene, renderer, building, floor);
const gates = buildGates(scene);
const city = buildCity(scene, torch);
document.querySelector('#year').textContent = `${total} contributions, one tower a day`;
const posters = buildPosters(scene, renderer);
const paper = buildResume(scene, renderer);
robot.enter?.(scene, renderer);
const fluid = buildFluid(renderer);
gate.load(0.94);

const ride = createRide(floor.loop, rooms);
/* where the ride goes through the two doors of the stepwell */
const DOORS = [
  ride.crossing(FLOOD - 1, (x) => x > GATES[0].x) - FLOOD,
  ride.crossing(FLOOD, (x, z) => z > GATES[1].z) - FLOOD,
];
const walk = createWalk(floor.boxes);
const sees = createSight(floor.boxes);
const rig = createCamera(ride, walk, floor.boxes);
const { camera } = rig;
const bits = buildBits(scene, dustSize);
walk.tell = (what, hard, side) => bits.tell(what, hard, { m: walk.me, side, push: water.push });
const character = buildCharacter(scene, renderer, { concrete: baked.concrete, frames, tell: walk.tell });
const waterPass = water.pass(camera);
const model = buildModel(floor, building, (small) =>
  [
    particles.points,
    city.mesh,
    posters.meshes[0],
    paper.sheet,
    walk.me.on ? character.mesh : null,
    small && Math.hypot(camera.position.x, camera.position.z) > 34 ? null : robot.group,
  ].filter(Boolean),
);
const mini = buildMini(renderer, model);
const blink = createBlink(document.querySelector('#shutter'));
const map = createMap({
  model,
  view,
  blink: blink.start,
  canOpen: () => opening.arrived && !resume.open,
  travel(index) {
    if (walk.me.on) stopWalking();
    scrollTo({ top: scroll.offsetOf(index), behavior: 'instant' });
    arrive();
  },
});
const beads = () => ({ shown: director.shown, busy: particles.busy });
const modelPass = model.pass(map.camera, beads);
const post = buildPost(renderer, scene, camera, waterPass, modelPass);
particles.start(looks[0], placeOf(rooms[0]));

/* let the graphics card prepare everything now, also what comes much later. Otherwise the ride would stop for it */
renderer.setRenderTarget(building.mirror);
for (const stage of [scene, model.scene]) renderer.compile(stage, camera);
renderer.setRenderTarget(null);

/* ---------- state ---------- */

const scroll = createScroll(
  elements,
  rooms.map(({ stay }) => stay ?? 0.2),
);
const wheel = createWheel(
  document.querySelector('#wheel'),
  rooms.map(({ name }) => name),
  scroll,
);

let time = 0; // seconds; stands still with reduced motion
let dark = 0; // the round room: 0 lit, 1 dark
let level = 0; // height of the surface that reflects
let corner = null; // where the mini map is on the page
let odd = false; // every other frame
let owed = 0; // time the fluid still has to catch up with

/* ---------- size and sharpness ---------- */

const quality = createQuality({ touch, onChange: resize, onReading: showSpeed });

function resize() {
  view.width = innerWidth;
  view.height = innerHeight;
  view.ratio = quality.pixelRatio(view.width, view.height);
  view.sharp = Math.min(devicePixelRatio || 1, 2);
  scroll.measure();
  renderer.setPixelRatio(view.ratio);
  renderer.setSize(view.width, view.height, false);
  post.composer.setPixelRatio(view.ratio);
  post.composer.setSize(view.width, view.height);
  building.resize(view.width * view.ratio, view.height * view.ratio);
  camera.aspect = view.width / view.height;
  quality.restart();
}
addEventListener('resize', resize);
resize();

let position = scroll.settled(scroll.position()); // the camera's place on the ride
const flood = createFlood();

/* ---------- words ---------- */

function showRoom(index) {
  panels.forEach((panel, i) => panel.classList.toggle('on', i === index));
  const room = rooms[index];
  for (const link of links) {
    if (room && link.hash === `#${room.id}`) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  if (!room) return;
  pacing.slice = ready(room.shape ?? 0) ? 2.5 : 9;
  document.documentElement.style.setProperty('--spot', room.ink);
  panels[index].querySelectorAll('h2, .tags span, dd').forEach(decode);
}

/* ---------- opening ---------- */

const opening = createOpening({
  landingHeight: () => (0.5 - vec3(0, 0.1, 0).project(camera).y / 2) * view.height,
  onArrive() {
    quality.ignoreFrames(40);
    showRoom(director.labelled);
    if (location.hash === '#resume') resume.show(false);
    if (!touch) character.load(); // a phone gets him when somebody walks there with a keyboard
    all('header .link, header .btn').forEach(decode);
  },
});
const director = createDirector({
  particles,
  flights: createFlights(floor, rooms),
  opening,
  onRoom: showRoom,
  seen: canSee,
});

/* ---------- links to a room ---------- */

history.scrollRestoration = 'manual';
const roomFromUrl = () => {
  const id = location.hash === '#resume' ? 'line' : location.hash.slice(1);
  return rooms.findIndex((room) => room.id === id);
};
const linked = roomFromUrl() > 0; // the visitor followed a link to a project, so skip the show
scrollTo({ top: linked ? scroll.offsetOf(roomFromUrl()) : 0, behavior: 'instant' });
position = scroll.settled(scroll.position());
addEventListener('popstate', () => {
  if (!resume.travelled()) goTo(Math.max(0, roomFromUrl()));
});

/* a neighbour is close enough to ride to. For the others the camera blinks, see followScroll */
function goTo(index) {
  if (walk.me.on) stopWalking();
  const close = Math.abs(index - position) < FAR && !still;
  scrollTo({ top: scroll.offsetOf(index), behavior: close ? 'smooth' : 'instant' });
}
document.addEventListener('click', (e) => {
  const link = e.target.closest?.('a[href^="#"]');
  const index = link ? rooms.findIndex(({ id }) => link.hash === `#${id}`) : -1;
  if (index < 0 || e.defaultPrevented || !opening.arrived) return;
  e.preventDefault();
  history.pushState(null, '', link.hash);
  goTo(index);
});

/* ---------- walking ---------- */

function startWalking() {
  rig.from();
  walk.meet(rig.pose);
  character.load();
  document.activeElement?.blur?.(); // or the space bar would press the last button again
  document.body.classList.add('walking');
}

/* carry on with the ride from the nearest place on it */
function stopWalking() {
  rig.from();
  position = ride.nearest(walk.me.x, walk.me.z);
  walk.stop();
  document.body.classList.remove('walking');
  scrollTo({ top: scroll.offsetOf(scroll.unsettled(position)), behavior: 'instant' });
}

addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) toggleSpeed();
  if (!opening.arrived || map.open) return;
  if (e.key.toLowerCase() === 'e' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    /* without a cursor nobody can click the button of the room */
    if (look.on && !paper.near) panels[director.labelled]?.querySelector('.go .btn')?.click();
    else resume.toggle();
  }
  if (resume.open) return;
  if (e.key === 'Escape' && walk.me.on && !look.escape()) stopWalking();
  if (!isWalkingKey(e, walk.me.on)) return;
  if (e.key === ' ' && e.target.closest?.('a, button')) document.activeElement.blur(); // it is for jumping now
  e.preventDefault();
  if (!walk.me.on) startWalking();
  walk.press(e);
});
addEventListener('keyup', (e) => {
  if (!e.key || !isWalkingKey(e, walk.me.on)) return;
  if (walk.me.on && !resume.open && !map.open) e.preventDefault();
  walk.release(e);
});
addEventListener('blur', () => walk.held.clear());
for (const name of ['wheel', 'touchmove']) {
  addEventListener(
    name,
    (e) => {
      if (!walk.me.on || map.open || resume.open) return;
      if (name === 'wheel' && look.on && !look.scrolled(e)) return;
      stopWalking();
    },
    { passive: true },
  );
}

/* ---------- the resume ---------- */

let before = null; // where the visitor was when they asked for it
const resume = createResume({
  paper,
  camera,
  view,
  blink: blink.start,
  canOpen: () => opening.arrived && !map.open,
  /* to the table */
  come() {
    const { me } = walk;
    before = { on: me.on, x: me.x, z: me.z, yaw: me.yaw, pitch: me.pitch, turn: me.turn };
    Object.assign(before, { base: me.base, feet: me.feet, floor: me.floor, swims: me.swims });
    if (!me.on) startWalking();
    const { x, z, yaw, pitch } = SEAT;
    walk.start({ eye: { x, y: 0, z }, yaw, pitch });
    paper.call();
    rig.cut();
  },
  leave() {
    if (before.on) Object.assign(walk.me, before);
    else {
      walk.stop();
      document.body.classList.remove('walking');
      position = scroll.settled(scroll.position());
      if (still) position = Math.round(position) % ROUND;
    }
    rig.cut();
  },
});

/* ---------- pointer ---------- */

const pointer = { x: 0, y: 0, slowX: 0, slowY: 0, seen: 0, moved: 0, used: false, drag: null, at: vec3() };
const sheetCentre = vec3(0, 3.1, 0); // the invisible sheet of air that the pointer stirs
const ray = new THREE.Raycaster();
const spot = new THREE.Vector2();
const hit = vec3();
const aside = vec3();

/* while you walk, a click hides the cursor and the mouse turns you */
const look = createLook({
  canvas: renderer.domElement,
  walk,
  pointer,
  pose: rig.view,
  busy: () => map.open || resume.open,
});
const dot = createDot(look);

function aimRay() {
  spot.set(pointer.x, pointer.y);
  ray.setFromCamera(spot, camera);
}

addEventListener(
  'pointermove',
  (e) => {
    if (wheel.held) return;
    const now = performance.now();
    pointer.moved = now;
    if (look.on) look.move(e);
    const across = look.on ? 0.5 : e.clientX / view.width;
    const down = look.on ? 0.5 : e.clientY / view.height;
    showPointer(across, down);
    pointer.x = across * 2 - 1;
    pointer.y = 1 - down * 2;
    pointer.used = true;
    if (pointer.drag && walk.me.on && !look.on) {
      walk.look(
        ((e.clientX - pointer.drag.x) / view.height) * -2.1,
        ((e.clientY - pointer.drag.y) / view.height) * -1.5,
      );
      pointer.drag = { x: e.clientX, y: e.clientY };
      return;
    }

    /* where that is on the sheet, from 0 to 1 */
    aimRay();
    camera.getWorldDirection(aside);
    const far =
      hit.copy(sheetCentre).sub(camera.position).dot(aside) / Math.max(ray.ray.direction.dot(aside), 0.1);
    if (far < 0.5 || far > 40) return;
    ray.ray.at(far, hit);
    pointer.at.copy(hit);
    hit.sub(sheetCentre);
    const x = hit.dot(airPlane.uRt.value) / (2 * HALF[0]) + 0.5;
    const y = hit.dot(airPlane.uUp.value) / (2 * HALF[1]) + 0.5;

    const air = fluid.pointer;
    const gap = Math.max(4, now - pointer.seen) / 1000;
    if (gap < 0.2) {
      /* a glance across a sculpture must not blow it away. Up close you can still play with it */
      const force = look.on ? Math.min(0.4, 0.9 / far) : 0.4;
      air.vx += (((x - air.x) * 2 * HALF[0]) / gap) * force;
      air.vy += (((y - air.y) * 2 * HALF[1]) / gap) * force;
    }
    air.x = x;
    air.y = y;
    pointer.seen = now;
  },
  { passive: true },
);
addEventListener('pointerdown', (e) => {
  if (e.button || e.target.closest?.('a, button, #wheel, dialog')) return;
  pointer.drag = { x: e.clientX, y: e.clientY };
  pointer.down = { x: e.clientX, y: e.clientY };
});
addEventListener('pointerup', (e) => {
  pointer.drag = null;
  if (!pointer.down || Math.hypot(e.clientX - pointer.down.x, e.clientY - pointer.down.y) > 6) return;
  pointer.down = null;
  if (!opening.arrived) return;
  if (paper.under) resume.show();
  else if (posters.under) goTo(indexOf(posters.under));
  else if (walk.me.on && e.pointerType === 'mouse') dot.start(e);
});

/* ---------- one frame ---------- */

/* where the visitor is: on foot not the camera, but the character in front of it */
const visitor = vec3();
function findVisitor() {
  const { me } = walk;
  if (me.on) visitor.set(me.x, me.feet + 1.26, me.z);
  else visitor.copy(camera.position);
}

/* the opening, in seconds after the drop lands: lines run out, the building turns solid, the robot wakes up and prints */
function updateOpening(dt) {
  opening.step(dt);
  const t = Math.max(opening.time, 0);
  const solid = Math.max(0, t - 0.85);
  uniforms.uHold.value = opening.hold;
  if (!director.replaying) uniforms.uHit.value = opening.time;
  uniforms.uDraw.value = t * 11 + t * t * 9;
  uniforms.uWave.value = solid ? Math.min(100, solid * 8 + solid * solid * 10) : -4;
  uniforms.uVoid.value = 1 - smooth(1.3, 2.4, t);
  uniforms.uHead.value = clamp((t - 1.75) / 0.7);
  if (!director.replaying) uniforms.uPrint.value = 1 - smooth(6.4, 8.2, t);
  uniforms.uRip.value += dt * (opening.released ? 1 : 1.3 - 7 * opening.hold);
}

/* in another room, while the picture is black: nobody sees it, so there is no need to glide there */
function arrive() {
  position = scroll.settled(scroll.position());
  if (still) position = Math.round(position) % ROUND;
  rig.cut();
  moveCamera(0); // so that the beads know what you are going to see
  director.jump(Math.round(position) % ROUND, position);
}

/* follow the scroll. Behind the last room the way leads back to the first one */
function followScroll(dt) {
  let now = scroll.position();
  let goal = scroll.settled(now);
  if (goal >= ROUND - 0.002 && !still && opening.arrived) {
    scrollTo({ top: 0, behavior: 'instant' });
    position -= ROUND;
    director.wrap(ROUND);
    now = goal = 0;
  }
  if (still) goal = Math.round(goal) % ROUND;
  wheel.update(now, director.speed);

  /* a jump to a room far away: a short dip to black instead of a dash through walls */
  if (!blink.running && !wheel.held && Math.abs(goal - position) > (still ? 0.5 : FAR)) blink.start(arrive);
  if (blink.closing) return;
  director.ride(dt, now, goal);
  position = ease(position, goal, 5.2, dt);
  if (Math.abs(goal - position) < 0.0004) position = goal;
}

function walkAround(dt) {
  if (map.open || resume.open) walk.held.clear(); // he waits until you are back
  walk.step(dt);
  const { x, z } = walk.me;
  const room = roomAt(x, z);
  const [sx, , sz] = rooms[room].stage;
  /* at the table the sheet says it all */
  const near = Math.hypot(sx - x, sz - z) < (room === FLOOD ? 13 : 9.5) && !paper.near;
  director.walk(room, near, headingFor(room));
  position = ride.nearest(x, z);
  wheel.update(position, 0);
}

/* the room behind the door that you are about to go through. The beads fly ahead of you */
function headingFor(room) {
  const { x, z, vx, vz } = walk.me;
  const soon = { x: x + vx * SOON, y: visitor.y, z: z + vz * SOON };
  const next = roomAt(soon.x, soon.z);
  return next !== room && sees(visitor, soon) ? next : room;
}

/* which room the visitor is in, as a share from 0 to 1 */
function inside(index, before, after) {
  if (walk.me.on) return roomAt(walk.me.x, walk.me.z) === index ? 1 : 0;
  return position > index - before && position < index + after ? 1 : 0;
}

const held = { yaw: 0, pitch: 0, on: 0 }; // the torch in his hand
function updateLight(dt) {
  skyLight(uniforms.uSky.value);
  uniforms.uEyes.value = ease(uniforms.uEyes.value, walk.me.on ? 1 : 0, 1.6, dt);

  /* lights out in the round room, one bank of lamps after the other. They come back when you leave */
  const goal = inside(ABOUT, 0.42, 0.36);
  dark = clamp(dark + (goal ? dt / 2.1 : -dt / 1.5));
  uniforms.uDark.value = smooth(0, 1, dark);
  const on = smooth(0.35, 0.8, dark);
  if (on > 0.002 || uniforms.uTorch.value > 0.002) {
    /* it follows the pointer. On a phone it wanders by itself until a finger shows it where to go */
    if (pointer.used && (!touch || performance.now() - pointer.moved < 3500)) spot.set(pointer.x, pointer.y);
    else spot.set(Math.sin(time * 0.43) * 0.5 + 0.16, Math.sin(time * 0.61 + 1) * 0.34 + 0.08);
    ray.setFromCamera(spot, camera);
    if (walk.me.on && character.shows) {
      /* he holds it in his right hand, and points at whatever is under the pointer */
      const far = 30 * sees.reach(camera.position, ray.ray.at(30, aside));
      ray.ray.at(Math.max(far, 4.5), aside);
      character.where('beam', hit);
      const [dx, dy, dz] = [aside.x - visitor.x, aside.y - visitor.y + 0.3, aside.z - visitor.z];
      Object.assign(held, { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), on });
    } else {
      /* held to the side, so that you can see the shadows. Closer when you walk, or it could end up inside a wall */
      const arm = walk.me.on ? 0.3 : 1;
      hit
        .copy(camera.position)
        .addScaledVector(airPlane.uRt.value, 0.85 * arm)
        .addScaledVector(airPlane.uUp.value, -0.5 * arm);
      ray.ray.at(11, aside);
      held.on = 0;
    }
    torch.step(hit, aside, on, dt);
  } else held.on = 0;
  /* standing still, he turns to where he points */
  walk.me.aims = held.on > 0.5 ? held.yaw : null;
}

/* the frames around the doors. A door that is shut has a dim one, and in the dark room a little light is enough */
function updateFrames(dt) {
  const riding = !walk.me.on;
  const { x, z } = visitor;
  /* on the ride the names are only there between two stops, where they do not get in the way of the words */
  const index = position % ROUND;
  const named = riding ? smooth(0.1, 0.3, Math.abs(index - Math.round(index))) : 1;
  frames.step(dt, visitor, named, ({ room, to, from }) => {
    const shut = room === FLOOD || to === FLOOD ? 1 - flood.open : 0;
    const dim = (1 - 0.7 * shut) * (room === ABOUT ? 1 - 0.5 * uniforms.uDark.value : 1);
    return riding ? dim * lerp(0.2, 0.7, smooth(2, 8, from(x, z))) : dim;
  });
}

/* the stepwell floods while you are there, by itself, and faster if you scroll. The water is gone before a door opens */
const inTank = ({ x, z }) => x > TANK.x0 && x < TANK.x1 && z > TANK.z0 && z < TANK.z1;
function updateWater(dt) {
  const rules = walk.me.on
    ? { inside: inTank(visitor), walking: walk.me.going }
    : onRide(position - FLOOD, scroll.position() - FLOOD, DOORS);
  if (still) rules.inside = false;
  flood.step(dt, { ...rules, eye: visitor });
  walk.gate = flood.open;

  uniforms.uWater.value = flood.level;
  uniforms.uStirred.value = flood.rising;
  /* the lamps under water flicker on */
  const lamps = smooth(-0.7, 0.5, flood.level);
  uniforms.uPool.value = lamps * (lamps < 0.6 ? 0.75 + 0.25 * Math.sin(time * 47) : 1);
  uniforms.uDamp.value = Math.max(flood.level, uniforms.uDamp.value - dt * 0.16);
  flood.spill.forEach(({ far, wet: k }, i) => {
    uniforms.uSpill.value.setComponent(i * 2, far);
    uniforms.uSpill.value.setComponent(i * 2 + 1, k);
  });
  const under = inTank(camera.position) && camera.position.y < flood.level;
  if (uniforms.uDive.value && !under) post.lens.value = 1;
  else post.lens.value = under ? 0 : Math.max(0, post.lens.value - dt / 3.2);
  uniforms.uDive.value = under ? 1 : 0;
}

let swim = 0; // how far the camera has swum out into the flooded stepwell
let beside = 0; // how much room the words get beside the sculpture, or beside the character
function moveCamera(dt) {
  const follow = Math.min(1, dt * 2.6);
  pointer.slowX += (pointer.x - pointer.slowX) * follow;
  pointer.slowY += (pointer.y - pointer.slowY) * follow;

  /* swim out as the water rises, and back when it falls */
  const out = smooth(0.42, 0, Math.abs(position - FLOOD)) * smooth(0.36, 0.98, flood.full);
  swim = ease(swim, out, 2.6, dt);

  const t = Math.max(opening.time, 0);
  const away = 1 - smooth(0.2, 3.6, t); // 1 during the opening, 0 once inside
  const index = position % ROUND;
  const edge = Math.min(index, 1) * (1 - smooth(LAST - 1, LAST, index)); // no words beside the first and the last sculpture
  const ending = smooth(LAST - 1, LAST, index) * (1 - smooth(LAST + 0.1, LAST + 0.5, index));
  const side = walk.me.on ? 0 : smooth(0, 1, edge) * smooth(0.5, 0.2, Math.abs(index - Math.round(index)));
  const words = walk.me.on ? (director.labelled > 0 && director.labelled < LAST ? 0.5 : 0) : side;
  beside = dt ? ease(beside, words, walk.me.on ? 2.4 : 6, dt) : words;
  const { wide, zoom } = rig.step(dt, {
    position,
    pointer,
    time,
    view,
    swim,
    words: beside,
    narrowWords: (0.08 + 0.05 * side) * (1 - away) * (walk.me.on ? 0 : 1),
    away,
    reading: resume.open,
  });
  post.text.set(wide ? Math.max(side, ending) : 0, (wide ? 0.15 : 1) * (1 - away) * (walk.me.on ? 0.4 : 1));

  airPlane.uRt.value.setFromMatrixColumn(camera.matrixWorld, 0);
  airPlane.uUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
  if (!opening.released) {
    /* the drop on the button hangs in front of the drop in the hall */
    const distance = camera.position.z;
    uniforms.uDropY.value = 3.15 - (30 / view.height) * 2 * zoom * distance;
  }
  particles.u.uSz.value = dustSize.value = (view.ratio * view.height) / zoom;
  const [sx, sy, sz] = rooms[director.shown].stage;
  sheetCentre.set(sx, (director.shown === FLOOD ? carAt(uniforms.uWater.value) : sy) + 3.1, sz);
  /* on the floor plan all sculptures face the same way, straight out of the page */
  if (map.showing) map.camera.getWorldDirection(aside).multiplyScalar(-1e5);
  particles.face(map.showing ? aside : camera.position, dt);
}

/* light up the invisible box where the pointer presses beads against it */
const touched = vec3();
function pressBox(dt) {
  const air = fluid.pointer;
  const { turn } = placeOf(rooms[director.shown]);
  touched
    .set(0, 3.1, 0)
    .addScaledVector(airPlane.uRt.value, (air.x - 0.5) * 2 * HALF[0])
    .addScaledVector(airPlane.uUp.value, (air.y - 0.5) * 2 * HALF[1])
    .applyAxisAngle(aside.set(0, 1, 0), -turn);
  const out = Math.max(Math.abs(touched.x), Math.abs(touched.z));
  const nearWall = smooth(1.6, 2.9, out) * (1 - smooth(4.2, 5.6, out));
  let push = particles.busy ? 0 : Math.min(1, Math.hypot(air.vx, air.vy) / 7) * nearWall * director.form;

  /* and where a visitor walks into it */
  const { x, z, hard } = walk.touched;
  const bump = walk.me.on && director.form && !particles.busy ? hard * 0.9 : 0;
  if (bump > push) {
    push = bump;
    const [sx, , sz] = rooms[director.shown].stage;
    touched.set(x - sx, 1.5, z - sz).applyAxisAngle(aside.set(0, 1, 0), -turn);
    if (Math.max(Math.abs(touched.x), Math.abs(touched.z)) > 3.8) push = 0; // it was something else
  }

  const { press, glass, touchAt } = box;
  if (push > press.value) press.value = lerp(press.value, push, Math.min(1, dt * 12));
  else press.value *= Math.exp(-dt * 2.4);
  if (push > 0.05)
    touchAt.value.set(clamp(touched.x, -3, 3), clamp(touched.y, 0.4, 6.2), clamp(touched.z, -3, 3));
  glass.position.copy(sheetCentre).setY(sheetCentre.y - 3.1);
  glass.rotation.y = turn;
  glass.visible = press.value > 0.01;
}

function updateRain() {
  const { uRainAt, uRain, uRainWide } = particles.shower;
  const here = roomAt(visitor.x, visitor.z);
  const quiet = ['start', 'about', 'line'].includes(rooms[here].id);
  uRainAt.value.set(...rooms[here].stage);
  uRain.value = quiet || still ? 0 : (here === FLOOD ? 1.2 + 1.3 * flood.rising : 1) * uniforms.uHead.value;
  uRainWide.value = here === FLOOD ? 3.2 : 1;
  particles.rain.visible = uRain.value > 0;
}

/* the lift for the sculpture that floats, and room for whoever walks through the beads */
function placeBeads() {
  const { uStageB, uStageA, uBoxA, uBoxB, uWalker, uFlood } = particles.sim;
  const height = carAt(uniforms.uWater.value);
  if (director.shown === FLOOD) uStageB.value.y = uBoxB.value.y = height;
  else if (Math.abs(uStageA.value.x - rooms[FLOOD].stage[0]) < 0.1) uStageA.value.y = uBoxA.value.y = height;
  uFlood.value = smooth(-0.9, 0.9, uniforms.uWater.value);
  uWalker.value.set(visitor.x, visitor.y - 0.3, visitor.z, walk.me.on ? 1 : 0);
}

/* the character. He puts his hood up where it rains, and takes it off when he is away from there */
let rained = false;
function moveCharacter(dt) {
  const { me } = walk;
  const room = roomAt(me.x, me.z);
  const [x, , z] = rooms[room].stage;
  const metres = Math.hypot(me.x - x, me.z - z);
  const under = me.swims && me.sunk > 0.4; // there it does not matter any more
  if (!under) rained = particles.shower.uRain.value > 0 && metres < (rained ? 9 : 7);
  character.step(dt, {
    ...{ m: me, here: me.on, room, camera, time },
    close: me.on ? rig.close : 1,
    ground: walk.ground,
    gaze: rig.view,
    rain: rained,
    light: held,
  });
}

function update(dt) {
  if (!still) time += dt;
  uniforms.uT.value = time;
  updateOpening(dt);
  look.step(dt);
  if (walk.me.on) walkAround(dt);
  else followScroll(dt);
  director.step(dt, time);
  moveCamera(dt);
  findVisitor();
  moveCharacter(dt);
  bits.step(dt, { m: walk.me, on: walk.me.on });
  updateLight(dt);
  updateWater(dt);
  updateFrames(dt);
  pressBox(dt);
  updateRain();
  placeBeads();
  aimRay();
  posters.step(dt, {
    time,
    camera,
    ray,
    active: opening.arrived && pointer.used && !map.open,
    visible: position > FLOOD + 0.25 && position < FLOOD + 2.4,
    sees,
  });
  paper.step(dt, {
    time,
    eye: visitor,
    viewer: camera.position,
    ray,
    walking: walk.me.on && walk.me.stood < 0.5, // whoever climbs onto the table has it lying at his feet
    active: opening.arrived && pointer.used && !map.open && !resume.open,
    visible: camera.position.x > -6 && camera.position.distanceTo(paper.sheet.position) < 30,
    sees,
  });
  resume.step(dt, !map.open);
  dot.step(paper.near, walk.me.swims);
  document.body.classList.toggle('pointing', posters.under !== null || paper.under);
  city.step(dt, { time, dark: uniforms.uDark.value, near: Math.abs(position - ABOUT) < 1 });
  robot.step(dt, {
    time,
    form: director.form,
    opening: opening.time,
    sim: particles.sim,
    shown: director.shown,
    pointerAt: pointer.used && director.shown === 0 ? pointer.at : null,
    pointerAge: (performance.now() - pointer.seen) / 1000,
    visitor: walk.me.on ? visitor : null,
    visible: Math.min(position, ROUND - position) < 0.95 || camera.position.length() < 19,
    hide: [particles.points, particles.rain, box.glass, ...water.meshes, ...water.spouts.parts],
  });
  blink.step(dt);
  const { x, z } = visitor;
  const you = { x, z, yaw: rig.pose.yaw, room: roomAt(x, z) };
  if (walk.me.on || mini.visible) corner = map.window();
  mini.step(dt, { ...you, on: walk.me.on && !map.open && !resume.open, rect: corner });
  map.step(dt, you, mini.visible ? mini.camera : null);
}

/* whether a box is in the picture */
const tank = new THREE.Box3(
  vec3(TANK.x0 - 0.7, WELL.floor, TANK.z0),
  vec3(TANK.x1, TANK.full + 1, TANK.z1 + 0.7),
);
const frustum = new THREE.Frustum();
const lens = new THREE.Matrix4();
const looking = () =>
  frustum.setFromProjectionMatrix(lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
const inView = (space) => looking().intersectsBox(space);

/* whether something is in the picture, and no wall hides all of it: its middle, and metres to its edge */
const ball = new THREE.Sphere();
const edge = vec3();
function canSee(middle, wide) {
  if (!looking().intersectsSphere(ball.set(middle, wide))) return false;
  return [0, 1, -1].some((k) =>
    sees(camera.position, edge.copy(middle).addScaledVector(airPlane.uRt.value, k * wide)),
  );
}

/* on fast screens the air and the reflection take turns, so each frame does less */
const takesTurns = () => quality.rate > 90;

function simulate(dt) {
  odd = !odd;
  owed += dt;
  if (!still && (!takesTurns() || odd)) {
    fluid.step(Math.min(owed, 0.033), time);
    owed = 0;
  }
  particles.sim.tFlow.value = fluid.field;
  particles.step(clamp(dt, 0.001, 0.033));
  const visible = (Math.abs(position - FLOOD) < 1.2 && inView(tank)) || warm < WARM_UP;
  const { x, z } = camera.position;
  const here = roomAt(x, z) === FLOOD;
  water.step(dt, {
    time,
    ray,
    flood,
    open: inTank(visitor) && flood.waited > 0.4 && !flood.leaving,
    walker: walk.me.on ? walk.me : null,
    visible,
    over: here ? inTheAir : [],
  });
  waterPass.enabled = water.visible;
  gates.step(flood.open, visible);
}

/* which surface mirrors: the floor, the pool under the bridge, or the water in the well */
function mirrorLevel(dt) {
  const { x, z } = camera.position;
  const room = roomAt(x, z);
  const want = room === FLOOD ? uniforms.uWater.value : room === NYAYA ? -0.3 : 0;
  level = room === FLOOD || Math.abs(want - level) > 0.6 ? want : ease(level, want, 4, dt);
  return level;
}
const unseen = [
  particles.points,
  particles.rain,
  box.glass,
  ...water.meshes,
  ...water.spouts.parts,
  ...bits.parts,
]; // by the character
const hidden = [...building.grounds, ...water.meshes, box.glass];
const hiddenBelow = [...water.meshes, ...water.spouts.parts, box.glass, particles.rain];
const half = {
  before() {
    particles.half(true);
  },
  after() {
    particles.half(false);
  },
};

function draw(dt) {
  post.world.enabled = !map.showing;
  modelPass.enabled = map.showing;
  if (map.showing) {
    waterPass.enabled = false;
    post.text.set(0, 0);
    post.composer.render(dt);
    return;
  }
  if (!takesTurns() || odd) character.lookAround(unseen);
  if (!takesTurns() || !odd) {
    const under = uniforms.uDive.value > 0.5;
    building.reflect(camera, mirrorLevel(dt), under ? hiddenBelow : hidden, half.before, half.after, under);
  }
  post.composer.render(dt);
  if (mini.visible) mini.draw(beads(), corner, view, !takesTurns() || odd);
}

function frame(dt) {
  update(dt);
  simulate(dt);
  draw(dt);
}

/* ---------- go ---------- */

/* prepare the other sculptures in the background, the one being asked for first */
async function buildTheRest() {
  const shapes = rooms.map(({ shape }) => shape).filter((shape) => shape !== null);
  for (;;) {
    const next = [rooms[director.wanted].shape, ...shapes].find((shape) => shape !== null && !ready(shape));
    if (next === undefined) {
      map.paint(renderer, beads()); // now with a sculpture in every room
      /* without the picture the sheet stays blank, and the page is still there */
      paper.load().catch(() => {});
      if (!touch) resume.load(); // so that it opens at once. A phone gets it when it asks for it
      return;
    }
    const { p, n } = await build(next);
    renderer.initTexture(p);
    renderer.initTexture(n);
  }
}

const WARM_UP = 4; // frames drawn behind the black, so nothing stutters later
let warm = 0;
let last = 0;
let rest = false;

function loop(now) {
  requestAnimationFrame(loop);
  if (quality.halved && (rest = !rest)) return;
  const gap = now - last;
  last = now;
  if (document.hidden) {
    quality.restart();
    return;
  }
  if (!gate.opened && !opening.arrived && warm >= WARM_UP) return; // the black screen is still up

  /* Adjust the sharpness before drawing, because a new size wipes the canvas. Leave it alone while the show is running
     and while a sculpture is being prepared in a hurry: frames are slower then for another reason */
  const usual = (opening.time < 0 || opening.arrived) && pacing.slice < 3;
  if (usual) quality.sample(now, gap);
  else quality.restart();

  frame(clamp(gap / 1000, 0, 0.05));
  if (warm < WARM_UP && ++warm === WARM_UP) {
    map.paint(renderer, beads());
    gate.load(1);
    if (still || linked) opening.skip();
  }
}

startClock();
buildTheRest();
if (import.meta.env.DEV && location.hash === '#by-hand') {
  /* for pictures and tests: the frames are asked for one by one */
  warm = WARM_UP;
  Object.assign(window, {
    THREE,
    scene,
    camera,
    renderer,
    building,
    frames,
    particles,
    uniforms,
    rooms,
    looks,
    ride,
    walk,
    rig,
    director,
    water,
    city,
    posters,
    paper,
    resume,
    robot,
    character,
    post,
    frame,
    opening,
    gate,
    scroll,
    map,
    fluid,
    pointer,
    view,
    resize,
    flood,
    waterPass,
    model,
    mini,
    look,
    modelPass,
    built: ready,
    ready: true,
  });
  window.position_ = () => position;
} else requestAnimationFrame(loop);
