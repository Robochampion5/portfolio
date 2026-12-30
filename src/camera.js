// Where the camera is: riding along with the scroll, or behind the visitor on foot. It moves smoothly from one to the other.
import * as THREE from 'three';
import { still } from './device.js';
import { carAt } from './flood.js';
import { withGlass } from './glass.js';
import { rooms } from './rooms.js';
import { clamp, ease, lerp, smooth, TANK, uniforms, vec3 } from './scene/shared.js';
import { createSight } from './sight.js';

const BLEND = 1; // seconds to change between riding and walking
/* under water on the ride: the camera swims here, and has the car in the middle */
const SWIM = { eye: vec3(19.6, 0.62, -13.8), yaw: -0.969, pitch: 0.075, fov: 52 };

/* on foot, in metres. The camera hangs on an arm that begins at his right shoulder */
const BACK = 3.6; // how long it is
const SIDE = 0.62;
const HEAD = 1.45; // above his feet, where it turns
const REST = -0.16; // radians it looks down
const SKIN = 0.2; // around the camera, so that it does not look into a wall
const NEAREST = 1; // metres. A sculpture does not push it closer than that
const EYE = 1.65; // through his eyes, at the table
const LENS = [52, 57]; // degrees, walking and running
const SURFACE = 0.32; // metres: the camera is either above the water or below it
const near = (a, b) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a));

export function createCamera(ride, walk, boxes) {
  const camera = new THREE.PerspectiveCamera(42, 1, 0.08, 90);
  camera.rotation.order = 'YXZ';
  const pose = { eye: vec3(), yaw: 0, pitch: 0, fov: 42 };
  const old = { eye: vec3(), yaw: 0, pitch: 0, fov: 42 };
  const view_ = { yaw: 0, pitch: 0 }; // the same, as the visitor counts it
  const forward = vec3();
  const right = vec3();
  let since = 99; // seconds since the last change between riding and walking

  /* ---------- behind him ---------- */
  /* thin things, like a lamp or a sheet of paper, do not count */
  const { reach, clear, only } = createSight(
    withGlass(boxes).filter(([, , wide, deep, low, high]) => Math.min(wide, deep, (high - low) / 2) > 0.05),
  );
  const around = { x: 1e9, z: 1e9 };
  const me = walk.me;
  const at = vec3(); // where he is, but a little later and calmer
  const from = vec3();
  const to = vec3();
  const start = vec3();
  const eye = vec3();
  let fresh = true; // nothing to move on from
  let arm = BACK;
  let out = SIDE;
  let lens = LENS[0];
  let eyes = 0; // 1 while you look through his eyes
  let dived = false;
  let shift = 0; // metres up or down, because of the water
  let close = 1;
  let bump = 0;
  let bumping = 0;
  let hit = 0;

  /* metres that the arm can be long when it points along some direction */
  const free = (yaw, pitch, wide = 0, high = 0) => {
    const [s, c, flat] = [Math.sin(yaw), Math.cos(yaw), Math.cos(pitch)];
    const long = BACK + SKIN;
    start.set(from.x + c * wide * 0.8, from.y + high * 0.8, from.z - s * wide * 0.8);
    to.set(
      from.x + s * flat * long + c * wide,
      from.y - Math.sin(pitch) * long + high,
      from.z + c * flat * long - s * wide,
    );
    return reach(start, to) * long - SKIN;
  };
  /* the same for the sculptures: they are round enough */
  function untilBeads(yaw, pitch) {
    let least = BACK;
    const flat = Math.cos(pitch);
    const [dx, dy, dz] = [Math.sin(yaw) * flat, -Math.sin(pitch), Math.cos(yaw) * flat];
    for (const { id, shape, stage } of rooms) {
      if (shape === null) continue;
      const [x, z] = [from.x - stage[0], from.z - stage[2]];
      if (Math.hypot(x, z) > 8) continue;
      /* the car hangs in the water like a ball, the others stand there like a column */
      const car = id === 'will-it-sink';
      const y = car ? from.y - carAt(uniforms.uWater.value) - 1.74 : 0;
      const dy_ = car ? dy : 0;
      const wide = car ? 2.7 : 2.95;
      const a = dx * dx + dy_ * dy_ + dz * dz;
      const b = x * dx + y * dy_ + z * dz;
      const inside = b * b - a * (x * x + y * y + z * z - wide * wide);
      if (inside > 0 && b < 0) least = Math.min(least, Math.max(0, (-b - Math.sqrt(inside)) / a));
    }
    return Math.max(least, NEAREST);
  }

  function follow(dt, { pointer, reading }) {
    const pace = Math.hypot(me.vx, me.vz);
    if (Math.hypot(me.x - around.x, me.z - around.z) > 1) {
      Object.assign(around, { x: me.x, z: me.z });
      only(me.x, me.z, BACK + SIDE + 2);
    }
    view_.yaw = me.yaw - pointer.slowX * 0.16;
    view_.pitch = me.pitch + pointer.slowY * 0.1;
    const yaw = view_.yaw;
    const pitch = clamp(view_.pitch + REST, -1.32, 1.05);

    /* he is not nailed to the picture: it follows him with a little weight, and in a jump he goes up more than it does */
    const calm = me.floor || me.climb ? 8 : me.swims ? 6 : me.feet > at.y ? 1.5 : 9;
    at.x = ease(at.x, me.x, 15, dt);
    at.z = ease(at.z, me.z, 15, dt);
    at.y = clamp(ease(at.y, me.feet, calm, dt), me.feet - 1.6, me.feet + 1);
    if (me.hit > hit + 0.5 && !still) bumping = -Math.min(1.1, me.hit * 0.085);
    hit = me.hit;
    const parts = Math.ceil(dt / 0.01);
    for (let i = 0; i < parts; i++) {
      bumping += ((-190 * bump - 17 * bumping) * dt) / parts;
      bump += (bumping * dt) / parts;
    }
    if (fresh) {
      at.set(me.x, me.feet, me.z);
      bump = bumping = 0;
    }

    /* from his head to his shoulder, and from there back */
    const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
    from.set(at.x, at.y + HEAD, at.z);
    start.set(me.x, me.feet + HEAD, me.z);
    if ([0, -SKIN, SKIN].some((k) => reach(start, to.set(from.x + c * k, from.y, from.z - s * k)) < 1))
      from.copy(start);
    to.set(from.x + c * (SIDE + SKIN), from.y, from.z - s * (SIDE + SKIN));
    const side = Math.max(0, reach(from, to) * (SIDE + SKIN) - SKIN);
    out = fresh || side < out ? side : ease(out, side, 4, dt);
    from.x += c * out;
    from.z -= s * out;

    let long = Math.min(
      free(yaw, pitch),
      free(yaw, pitch, SKIN),
      free(yaw, pitch, -SKIN),
      free(yaw, pitch, 0, SKIN),
      free(yaw, pitch, 0, -SKIN),
    );
    /* a wall beside the arm already makes it shorter, so it does not have to jump when you turn */
    for (const [turn, more] of [
      [0.16, 0.35],
      [0.36, 1.1],
      [0.6, 2],
    ])
      long = Math.min(long, free(yaw + turn, pitch) + more, free(yaw - turn, pitch) + more);
    long = clamp(Math.min(long, untilBeads(yaw, pitch)), 0.05, BACK);
    arm = fresh || long < arm ? long : ease(arm, long, 3.4, dt);

    const flat = Math.cos(pitch);
    eye.set(from.x + s * flat * arm, from.y - Math.sin(pitch) * arm, from.z + c * flat * arm);

    /* when there is little room it looks over his head */
    const tight = smooth(1.9, 0.7, arm);
    if (tight > 0) {
      to.copy(eye).y += 0.42 * tight + SKIN;
      eye.y += Math.max(0, reach(eye, to) * (0.42 * tight + SKIN) - SKIN);
    }

    /* it is either above the water or below it, like him */
    const level = uniforms.uWater.value;
    const wet = eye.x > TANK.x0 && eye.x < TANK.x1 && eye.z > TANK.z0 && eye.z < TANK.z1;
    dived = me.swims && me.sunk > (dived ? 0.35 : 0.6);
    let want = 0;
    if (wet && dived) want = Math.min(0, level - SURFACE - eye.y);
    else if (wet && me.swims) want = Math.max(0, level + SURFACE - eye.y);
    shift = fresh ? want : ease(shift, want, 9, dt);
    let nod = 0; // it moves up or down for that, and still looks at him
    if (Math.abs(shift) > 1e-3) {
      to.copy(eye).y += shift + Math.sign(shift) * SKIN;
      const room = reach(eye, to) * (Math.abs(shift) + SKIN) - SKIN;
      const across = Math.max(0.4, Math.hypot(eye.x - from.x, eye.z - from.z));
      nod = Math.atan2(eye.y - from.y, across);
      eye.y += Math.sign(shift) * clamp(room, 0, Math.abs(shift));
      nod -= Math.atan2(eye.y - from.y, across);
    }
    eye.y += bump * smooth(0.4, 1.2, arm);
    clear(eye, 0.14); // the lens cuts off what is closer than 8 cm, so it would look right through a wall

    lens = ease(lens, still ? LENS[0] : lerp(...LENS, smooth(3.8, 6, pace)), fresh ? 1e3 : 3, dt);
    eyes = fresh ? (reading ? 1 : 0) : ease(eyes, reading ? 1 : 0, 7, dt);
    if (reading && eyes > 0.9985) eyes = 1;
    fresh = false;

    pose.eye.copy(eye).lerp(to.set(me.x, me.feet + EYE, me.z), eyes);
    pose.yaw = lerp(yaw, me.yaw, eyes);
    pose.pitch = lerp(clamp(pitch - 0.12 * tight + nod, -1.4, 1.4), me.pitch, eyes);
    pose.fov = lerp(lens, LENS[0], eyes);
    /* too close to see him well */
    const gap = Math.hypot(pose.eye.x - me.x, (pose.eye.y - me.feet - 1.15) * 0.8, pose.eye.z - me.z);
    close = smooth(0.42, 0.85, gap) * smooth(0.75, 0.3, eyes);
  }

  return {
    camera,
    pose,
    view: view_,
    /* how much of him shows, from 0 to 1 */
    get close() {
      return close;
    },
    /* keep the present view and move on from there */
    from() {
      old.eye.copy(pose.eye);
      Object.assign(old, { yaw: pose.yaw, pitch: pose.pitch, fov: pose.fov });
      since = 0;
      fresh = true;
    },
    cut() {
      since = 99;
      fresh = true;
    },

    /*
      position  on the ride
      pointer   slowX and slowY, from -1 to 1
      swim      how far the camera has swum out into the flooded stepwell, 0 to 1
      words     how much room to leave beside the sculpture, 0 to 1
      reading   on foot: whether you look through his eyes
    */
    step(dt, { position, pointer, time, view, swim, words, narrowWords, away, reading = false }) {
      since += dt;
      const { width, height } = view;
      const tall = clamp(1.25 / (width / height), 1, 2.6); // above 1 on narrow screens
      const wide = width / height > 1.15;

      if (walk.me.on) follow(dt, { pointer, reading });
      else {
        const spot = ride.at(position);
        pose.eye.copy(spot.eye).lerp(SWIM.eye, swim);
        pose.yaw = lerp(spot.yaw, near(spot.yaw, SWIM.yaw), swim);
        pose.pitch = lerp(spot.pitch, SWIM.pitch, swim);
        /* a narrow screen needs a wider lens, or the sculpture does not fit */
        const half = Math.tan((lerp(spot.fov, SWIM.fov, swim) * Math.PI) / 360);
        pose.fov = (Math.atan(half * Math.min(1.95, 1 + (tall - 1) * 0.72)) * 360) / Math.PI;
        forward.set(-Math.sin(pose.yaw), 0, -Math.cos(pose.yaw));
        right.set(-forward.z, 0, forward.x);
        if (!still) {
          const jolt =
            uniforms.uHit.value > 0
              ? Math.exp(-uniforms.uHit.value * 5) * Math.sin(uniforms.uHit.value * 46) * 0.07
              : 0;
          pose.eye.addScaledVector(right, pointer.slowX * 0.5 + Math.sin(time * 0.21) * 0.12);
          pose.eye.addScaledVector(forward, -away * 1.4 + Math.sin(time * 0.17) * 0.08);
          pose.eye.y += pointer.slowY * 0.26 + Math.sin(time * 0.27) * 0.06 + jolt;
          pose.yaw += pointer.slowX * 0.045 + Math.sin(time * 0.21) * 0.01;
          pose.pitch -= pointer.slowY * 0.022;
        }
      }

      if (since < BLEND) {
        const k = smooth(0, BLEND, since);
        pose.eye.lerpVectors(old.eye, pose.eye, k);
        pose.yaw = lerp(old.yaw, near(old.yaw, pose.yaw), k);
        pose.pitch = lerp(old.pitch, pose.pitch, k);
        pose.fov = lerp(old.fov, pose.fov, k);
      }

      camera.fov = pose.fov;
      camera.position.copy(pose.eye);
      camera.rotation.set(pose.pitch, pose.yaw, 0);
      /* leave room for the words: beside the sculpture on wide screens, below it on narrow ones */
      camera.setViewOffset(
        width,
        height,
        wide ? -0.12 * words * width : 0,
        wide ? 0 : narrowWords * height,
        width,
        height,
      );
      camera.updateMatrixWorld();
      return { tall, wide, zoom: Math.tan((camera.fov * Math.PI) / 360) };
    },
  };
}
