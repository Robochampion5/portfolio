// Puts everything together: loading, the opening, scroll, camera and the frame loop.
import * as THREE from 'three';
import { still, touch } from './device.js';
import { gate } from './opening/gate.js';
import { createOpening } from './opening/opening.js';
import { createQuality } from './quality.js';
import { buildFluid, HALF } from './scene/fluid.js';
import { buildParticles } from './scene/particles.js';
import { buildPost } from './scene/post.js';
import { buildRoom } from './scene/room.js';
import { airPlane, clamp, lerp, smooth, uniforms, vec3 } from './scene/shared.js';
import { build, pacing, ready } from './scene/shapes.js';
import { createScroll } from './scroll.js';
import { looks, sections } from './sections.js';
import { decode } from './ui/labels.js';
import { showPlainPage } from './ui/plain.js';
import { showPointer, showSpeed, startClock, toggleSpeed } from './ui/readouts.js';
import { createWheel } from './ui/wheel.js';
import concreteUrl from './assets/room/concrete.webp';
import glowUrl from './assets/room/light-glow.webp';
import lightUrl from './assets/room/light-room.webp';
import roomUrl from './assets/room/room.json?url';

const LAST = sections.length - 1;
const all = (query) => [...document.querySelectorAll(query)];
const elements = all('section');
const panels = elements.map((el) => el.firstElementChild);
const links = all('header nav a');

/* ---------- loading ---------- */

gate.load(0.34); // this file has arrived, and Three.js with it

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
    return giveUp('This browser cannot draw the 3D room. The projects are below.', error);
  }
}

async function loadRoom() {
  let arrived = 0;
  const count = (thing) => {
    gate.load(0.34 + (++arrived / 4) * 0.42);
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
  const [room, lightRoom, lightGlow, concrete] = await Promise.all([
    fetch(roomUrl)
      .then((answer) => answer.json())
      .then(count),
    loadTexture(lightUrl),
    loadTexture(glowUrl),
    loadTexture(concreteUrl),
  ]);
  return { room, lightRoom, lightGlow, concrete };
}

const renderer = createRenderer();
renderer.setClearColor(0x000102, 1);
document.body.classList.replace('flat', 'live');
panels[0].classList.add('on');

const baked = await loadRoom().catch((error) =>
  giveUp('The 3D room did not load. Refresh to try again, or read on below.', error),
);
/* some sculptures contain words, so the font has to be there first. Do not wait forever for it */
await Promise.race([
  document.fonts.load('700 60px "Geist Mono"', 'SAY HI #115'),
  new Promise((done) => setTimeout(done, 2500)),
]).catch(() => {});
gate.load(0.82);
await build(sections[0].shape, true);
gate.load(0.9);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 60);
const room = buildRoom(scene, renderer, baked);
const particles = buildParticles(scene, renderer);
const fluid = buildFluid(renderer);
const post = buildPost(renderer, scene, camera);
particles.start(looks[0]);
uniforms.uInk.value.copy(looks[0].ink);

/* ---------- state ---------- */

const scroll = createScroll(elements);
const wheel = createWheel(
  document.querySelector('#wheel'),
  sections.map((section) => section.name),
  scroll,
);

let time = 0; // seconds; stands still with reduced motion
let shown = 0; // the section whose sculpture is on show
let wanted = 0; // the section the scroll position asks for
let labelled = 0; // the section whose words are on show
let shape = sections[0].shape; // the sculpture on show
let since = 99; // seconds since the last change of sculpture
let pulse = 99; // radius of the ring of light that change sent out
let form = 0; // how much of the first sculpture has been printed
let speed = 0; // scroll speed, in sections per second
let passing = false; // scrolling too fast to stop at every section
let odd = false; // every other frame
let owed = 0; // time the fluid still has to catch up with

/* ---------- size and sharpness ---------- */

const view = { width: 1, height: 1, ratio: 1 };
const quality = createQuality({ touch, onChange: resize, onReading: showSpeed });

function resize() {
  view.width = innerWidth;
  view.height = innerHeight;
  view.ratio = quality.pixelRatio(view.width, view.height);
  scroll.measure();
  renderer.setPixelRatio(view.ratio);
  renderer.setSize(view.width, view.height, false);
  post.composer.setPixelRatio(view.ratio);
  post.composer.setSize(view.width, view.height);
  room.resize(view.width * view.ratio, view.height * view.ratio);
  camera.aspect = view.width / view.height;
  quality.restart();
}
addEventListener('resize', resize);
resize();

let position = scroll.settled(scroll.position()); // the camera's place on the way from section to section
let goalBefore = position;
let positionBefore = scroll.position();

/* ---------- words ---------- */

function label(index) {
  labelled = index;
  const { id, ink, shape: next } = sections[index];
  pacing.slice = ready(next) ? 2.5 : 9;
  document.documentElement.style.setProperty('--spot', ink);
  panels.forEach((panel, i) => panel.classList.toggle('on', i === index));
  for (const link of links) {
    if (link.hash === `#${id}`) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  panels[index].querySelectorAll('h2, .tags span, dd').forEach(decode);
}

/* ---------- opening ---------- */

const opening = createOpening({
  landingHeight: () => (0.5 - vec3(0, 0.1, 0).project(camera).y / 2) * view.height,
  onArrive() {
    quality.ignoreFrames(40);
    label(labelled);
    all('header .link, header .btn').forEach(decode);
  },
});

/* ---------- links to a section ---------- */

history.scrollRestoration = 'manual';
const sectionFromUrl = () => sections.findIndex(({ id }) => location.hash === `#${id}`);
const linked = sectionFromUrl() > 0; // the visitor followed a link to a project, so skip the show
scrollTo({ top: linked ? scroll.offsetOf(sectionFromUrl()) : 0, behavior: 'instant' });
addEventListener('popstate', () => {
  scrollTo({ top: scroll.offsetOf(Math.max(0, sectionFromUrl())), behavior: 'instant' });
});

/* ---------- pointer ---------- */

const pointer = { x: 0, y: 0, slowX: 0, slowY: 0, seen: 0 };
const sheetCentre = vec3(0, 3.1, 0); // the invisible sheet of air that the pointer stirs
const lookAt = vec3(0, 3, 0);

addEventListener(
  'pointermove',
  (e) => {
    if (wheel.held) return;
    const across = e.clientX / view.width;
    const down = e.clientY / view.height;
    showPointer(across, down);
    pointer.x = across * 2 - 1;
    pointer.y = 1 - down * 2;

    /* where that is on the sheet, from 0 to 1 */
    const offset = camera.view?.enabled ? camera.view : { offsetX: 0, offsetY: 0 };
    const half = Math.tan((camera.fov * Math.PI) / 360) * camera.position.distanceTo(sheetCentre);
    const metresX = (across - 0.5 + offset.offsetX / view.width) * 2 * half * camera.aspect;
    const metresY = (0.5 - down - offset.offsetY / view.height) * 2 * half + lookAt.y - sheetCentre.y;
    const x = metresX / (2 * HALF[0]) + 0.5;
    const y = metresY / (2 * HALF[1]) + 0.5;

    const air = fluid.pointer;
    const now = performance.now();
    const gap = Math.max(4, now - pointer.seen) / 1000;
    if (gap < 0.2) {
      air.vx += (((x - air.x) * 2 * HALF[0]) / gap) * 0.4;
      air.vy += (((y - air.y) * 2 * HALF[1]) / gap) * 0.4;
    }
    air.x = x;
    air.y = y;
    pointer.seen = now;
  },
  { passive: true },
);

addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) toggleSpeed();
});

/* ---------- one frame ---------- */

/* the opening, in seconds after the drop lands: lines run out, the room turns solid, the head lights up, the beads are printed */
function updateOpening(dt) {
  opening.step(dt);
  const t = Math.max(opening.time, 0);
  const solid = Math.max(0, t - 0.85);
  uniforms.uHit.value = opening.time;
  uniforms.uHold.value = opening.hold;
  uniforms.uDraw.value = t * 11 + t * t * 9;
  uniforms.uWave.value = solid ? Math.min(60, solid * 8 + solid * solid * 10) : -4;
  uniforms.uVoid.value = 1 - smooth(1.3, 2.4, t);
  uniforms.uHead.value = clamp((t - 1.75) / 0.7);
  uniforms.uPrint.value = 1 - smooth(4.2, 6, t);
  uniforms.uRip.value += dt * (opening.released ? 1 : 1.3 - 7 * opening.hold);
  form = clamp((t - 2) / 1.5);
}

/* the beads set off as soon as you start leaving a section, in either direction */
function chooseSculpture(dt) {
  const now = scroll.position();
  const goal = scroll.settled(now);
  const from = Math.min(Math.floor(goal), LAST - 1);
  const part = goal - from;
  speed += (Math.abs(now - positionBefore) / Math.max(dt, 0.004) - speed) * Math.min(1, dt * 9);
  positionBefore = now;
  wheel.update(now, speed);

  const resting = speed < 0.05 && Math.abs(goal - Math.round(goal)) < 0.02;
  if (speed > 3.2) {
    passing = true;
  } else if (passing || resting) {
    passing = false; // a long jump settles where it ends
    wanted = Math.round(goal);
  } else if (goal > goalBefore + 1e-5 && part > 0.28) wanted = from + 1;
  else if (goal < goalBefore - 1e-5 && part < 0.72) wanted = from;
  else if (wanted < from || wanted > from + 1) wanted = Math.round(goal);
  goalBefore = goal;

  if (wanted !== labelled) label(wanted);
  const next = sections[wanted].shape;
  if (next !== shape && opening.arrived && particles.show(next, looks[wanted])) {
    shape = next;
    shown = wanted;
    since = 0;
    pulse = 1;
    pacing.slice = 2.5;
  }
  since += dt;
  pulse += dt * (5 + pulse * 0.7);

  position += (goal - position) * (1 - Math.exp(-dt * 5.5));
  if (Math.abs(goal - position) < 0.0004) position = goal;
}

function updateLight(dt) {
  const firm = smooth(1.5, 2.8, Math.max(opening.time, 0));
  uniforms.uInk.value.lerp(looks[shown].ink, 1 - Math.exp(-dt * 3.2));
  uniforms.uPulse.value = pulse;
  uniforms.uFlash.value = still ? 0 : smooth(0, 0.25, since) * Math.exp(-since * 1.7) * 0.1;
  uniforms.uDip.value = still ? 0 : smooth(0, 0.12, since) * (1 - smooth(0.4, 1.6, since));
  uniforms.uGlow.value = (0.05 * firm + 0.15 * form) * (1 + 0.12 * Math.sin(time * 1.7));
}

/* orbit from section to section, step back on narrow screens, drift with the pointer */
function moveCamera(dt) {
  const { width, height } = view;
  const t = Math.max(opening.time, 0);
  const away = 1 - smooth(0.2, 3.6, t); // 1 during the opening, 0 once inside
  const tall = clamp(1.25 / (width / height), 1, 2.3);
  const wide = width / height > 1.15;
  const index = Math.min(LAST - 1, Math.floor(position));
  const part = smooth(0, 1, position - index);
  const a = sections[index];
  const b = sections[index + 1];

  let angle = (lerp(a.camera[0], b.camera[0], part) * Math.PI) / 180;
  let distance = Math.min(14.6, lerp(a.camera[1], b.camera[1], part) * (1 + (tall - 1) * 0.5));
  let height3d = lerp(a.camera[2], b.camera[2], part);
  lookAt.set(0, lerp(a.lookAt, b.lookAt, part), 0);
  uniforms.uFace.value = angle;

  const follow = Math.min(1, dt * 2.6);
  pointer.slowX += (pointer.x - pointer.slowX) * follow;
  pointer.slowY += (pointer.y - pointer.slowY) * follow;
  if (!still) {
    const jolt = opening.time > 0 ? Math.exp(-t * 5) * Math.sin(t * 46) * 0.07 : 0; // when the drop lands
    angle += pointer.slowX * 0.095 + Math.sin(time * 0.21) * 0.022;
    height3d += pointer.slowY * 0.42 + Math.sin(time * 0.27) * 0.09 + jolt;
    distance += Math.min(15.4 - distance, away * (1.3 - 0.9 * smooth(0, 1, opening.hold)));
    distance += Math.sin(time * 0.17) * 0.12;
  }

  camera.fov = 40 + (tall - 1) * 18;
  camera.position.set(Math.sin(angle) * distance, Math.max(0.7, height3d), Math.cos(angle) * distance);
  camera.lookAt(lookAt);

  /* leave room for the words: beside the sculpture on wide screens, below it on narrow ones */
  const ending = smooth(LAST - 1, LAST, position);
  const side = smooth(0, 1, Math.min(position, 1)) * (1 - ending);
  const shiftX = wide ? -0.12 * side : 0;
  const shiftY = wide ? 0 : (0.08 + 0.05 * side) * (1 - away);
  camera.setViewOffset(width, height, shiftX * width, shiftY * height, width, height);
  camera.updateMatrixWorld();
  post.text.set(wide ? Math.max(side, ending) : 0, (wide ? 0.15 : 1) * (1 - away));

  const zoom = Math.tan((camera.fov * Math.PI) / 360);
  if (!opening.released) uniforms.uDropY.value = lookAt.y - (30 / height) * 2 * zoom * distance;
  airPlane.uRt.value.setFromMatrixColumn(camera.matrixWorld, 0);
  airPlane.uUp.value.setFromMatrixColumn(camera.matrixWorld, 1);
  particles.u.uSz.value = room.dustSize.value = (view.ratio * height) / zoom;
}

/* light up the invisible box where the pointer presses beads against it */
const touched = vec3();
function pressGlass(dt) {
  const air = fluid.pointer;
  touched
    .copy(sheetCentre)
    .addScaledVector(airPlane.uRt.value, (air.x - 0.5) * 2 * HALF[0])
    .addScaledVector(airPlane.uUp.value, (air.y - 0.5) * 2 * HALF[1]);
  const out = Math.max(Math.abs(touched.x), Math.abs(touched.z));
  const nearWall = smooth(1.6, 2.9, out) * (1 - smooth(4.2, 5.6, out));
  const push = Math.min(1, Math.hypot(air.vx, air.vy) / 7) * nearWall * form;

  const press = room.press;
  if (push > press.value) press.value = lerp(press.value, push, Math.min(1, dt * 12));
  else press.value *= Math.exp(-dt * 2.4);
  if (push > 0.05) {
    room.touchAt.value.set(clamp(touched.x, -3, 3), clamp(touched.y, 0.4, 6.2), clamp(touched.z, -3, 3));
  }
  room.glass.visible = press.value > 0.01;
}

function update(dt) {
  if (!still) time += dt;
  uniforms.uT.value = time;
  updateOpening(dt);
  chooseSculpture(dt);
  updateLight(dt);
  moveCamera(dt);
  pressGlass(dt);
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
  particles.sim.uForm.value = still ? 1 : form;
  particles.step(clamp(dt, 0.001, 0.033));
}

function draw(dt) {
  if (!takesTurns() || !odd) room.reflect(camera, lookAt, particles);
  post.composer.render(dt);
}

function frame(dt) {
  update(dt);
  simulate(dt);
  draw(dt);
}

/* ---------- go ---------- */

/* prepare the other sculptures in the background, the one being asked for first */
async function buildTheRest() {
  for (;;) {
    const next = [sections[wanted], ...sections].find((section) => !ready(section.shape));
    if (!next) return;
    const { p, n } = await build(next.shape);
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
    gate.load(1);
    if (still || linked) opening.skip();
  }
}

startClock();
buildTheRest();
requestAnimationFrame(loop);
