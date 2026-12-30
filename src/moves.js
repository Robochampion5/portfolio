// How he moves his joints: standing, running, jumping, climbing and swimming, and everything in between. The feet are put on
// the ground first, and the legs follow, so they never slide. Only numbers, no pictures: those are in scene/character.js.
import * as THREE from 'three';
import { clamp, ease, lerp, smooth } from './scene/shared.js';

const { PI, sin, cos, abs, max, min, hypot, atan2 } = Math;
const TAU = 2 * PI;

/* the body, in metres */
const BONE = 0.235; // from the hip to the knee, and from there to the ankle
const HIP = [0.105, -0.02]; // from the middle of the hips
const ANKLE = 0.1; // above the sole
const BALL = 0.16; // of the foot, in front of the ankle: it rolls over it
const HEEL = 0.08;
const UPPER = 0.2; // the arm
const LOWER = 0.235; // to the middle of the hand

const PACE = 3.3; // metres per second, as in walk.js
const RUN = 6;
const FAST = 38; // radians per second

/* one pose is a row of numbers: three turns for every joint, in radians, and where the hips are, in metres from where they belong */
export const NAMES = [
  ...['root', 'hips', 'chest', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR'],
  ...['legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'],
];
const SLOT = Object.fromEntries(NAMES.map((name, i) => [name, i * 3]));
const AT = NAMES.length * 3;
const SIZE = AT + 3;
const empty = () => new Float64Array(SIZE);
const set = (pose, name, x = 0, y = 0, z = 0) => {
  const i = SLOT[name];
  pose[i] = x;
  pose[i + 1] = y;
  pose[i + 2] = z;
};
const add = (pose, name, x = 0, y = 0, z = 0) => {
  const i = SLOT[name];
  pose[i] += x;
  pose[i + 1] += y;
  pose[i + 2] += z;
};
const at = (pose, x, y, z) => {
  pose[AT] = x;
  pose[AT + 1] = y;
  pose[AT + 2] = z;
};
const blend = (pose, other, k) => {
  if (k <= 0) return;
  for (let i = 0; i < SIZE; i++) pose[i] += (other[i] - pose[i]) * k;
};
/* the same, but every joint takes the short way round: for arms that go all the way round */
const [turnA, turnB, turnE] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Euler()];
const turnInto = (pose, other, k) => {
  if (k <= 0) return;
  for (let i = 0; i < AT; i += 3) {
    turnA.setFromEuler(turnE.set(pose[i], pose[i + 1], pose[i + 2]));
    turnA.slerp(turnB.setFromEuler(turnE.set(other[i], other[i + 1], other[i + 2])), k);
    turnE.setFromQuaternion(turnA);
    pose[i] = turnE.x;
    pose[i + 1] = turnE.y;
    pose[i + 2] = turnE.z;
  }
  for (let i = AT; i < SIZE; i++) pose[i] += (other[i] - pose[i]) * k;
};
/* a pose from a list: { armL: [x, y, z], ... } */
const written = (list) => {
  const pose = empty();
  for (const [name, turn] of Object.entries(list)) {
    if (name === 'at') at(pose, ...turn);
    else set(pose, name, ...turn);
  }
  return pose;
};

/* ---------- poses that he goes through ---------- */

/* a jump on the run, as in the picture: one knee up, the other leg behind, one arm in the air */
const STRIDE = written({
  root: [0.12, 0, 0],
  hips: [0.05, -0.16, 0],
  chest: [0.05, 0.32, 0.03],
  head: [-0.16, -0.12, 0],
  armL: [-2.35, 0.1, 0.35],
  foreL: [-0.5, 0, 0],
  handL: [-0.2, 0, 0],
  armR: [0.85, 0, -0.55],
  foreR: [-0.75, 0, 0],
  legR: [-1.42, 0, -0.05],
  shinR: [1.5, 0, 0],
  footR: [0.3, 0, 0],
  legL: [0.5, 0, 0.05],
  shinL: [0.62, 0, 0],
  footL: [0.55, 0, 0],
});
/* the moment he leaves the ground: stretched from the toes to the hands */
const PUSH = written({
  root: [0.04, 0, 0],
  chest: [-0.08, 0, 0],
  head: [-0.22, 0, 0],
  armL: [-2.5, 0, 0.35],
  armR: [-2.2, 0, -0.35],
  foreL: [-0.3, 0, 0],
  foreR: [-0.4, 0, 0],
  legL: [0.14, 0, 0.05],
  legR: [0.04, 0, -0.05],
  footL: [0.8, 0, 0],
  footR: [0.8, 0, 0],
});
/* the top of a jump on the spot: knees up */
const TUCK = written({
  root: [0.08, 0, 0],
  chest: [0.12, 0, 0],
  head: [-0.02, 0, 0],
  armL: [-1.25, 0, 0.75],
  armR: [-1.25, 0, -0.75],
  foreL: [-0.85, 0, 0],
  foreR: [-0.85, 0, 0],
  legL: [-1.15, 0, 0.12],
  legR: [-0.72, 0, -0.12],
  shinL: [1.35, 0, 0],
  shinR: [1.05, 0, 0],
  footL: [0.35, 0, 0],
  footR: [0.4, 0, 0],
});
/* on the way down: arms out */
const FALL = written({
  root: [-0.04, 0, 0],
  chest: [0.14, 0, 0],
  head: [0.18, 0, 0],
  armL: [-0.35, 0, 1.75],
  armR: [-0.35, 0, -1.75],
  foreL: [-0.45, 0, 0],
  foreR: [-0.45, 0, 0],
  legL: [-0.75, 0, 0.12],
  legR: [-0.3, 0, -0.12],
  shinL: [0.95, 0, 0],
  shinR: [0.55, 0, 0],
  footL: [0.1, 0, 0],
  footR: [0.25, 0, 0],
});
/* and just before he lands: the feet reach for the ground */
const REACH = written({
  root: [0.02, 0, 0],
  chest: [0.06, 0, 0],
  head: [0.24, 0, 0],
  armL: [-0.3, 0, 1.35],
  armR: [-0.3, 0, -1.35],
  foreL: [-0.35, 0, 0],
  foreR: [-0.35, 0, 0],
  legL: [-0.34, 0, 0.1],
  legR: [-0.2, 0, -0.1],
  shinL: [0.32, 0, 0],
  shinR: [0.2, 0, 0],
  footL: [0.12, 0, 0],
  footR: [0.18, 0, 0],
});
/* braking to turn round: he leans back into it. Where the feet are then is in braces() */
const SKID = written({
  at: [0, -0.12, -0.04],
  root: [-0.34, 0, 0],
  hips: [0, 0.3, 0],
  chest: [0.22, 0.22, 0],
  head: [0.16, -0.2, 0],
  armL: [-0.85, 0, 0.95],
  armR: [0.35, 0, -1.1],
  foreL: [-0.6, 0, 0],
  foreR: [-0.7, 0, 0],
});
/* one foot up on a ledge that is not worth a jump */
const STEP_UP = written({
  at: [0, -0.02, 0],
  root: [0.26, 0, 0],
  hips: [0, -0.1, 0],
  chest: [0.08, 0.2, 0],
  head: [-0.22, 0, 0],
  armL: [-0.85, 0, 0.2],
  armR: [0.7, 0, -0.25],
  foreL: [-1.1, 0, 0],
  foreR: [-0.8, 0, 0],
  legR: [-1.3, 0, -0.04],
  shinR: [1.35, 0, 0],
  footR: [-0.1, 0, 0],
  legL: [0.12, 0, 0.04],
  shinL: [0.35, 0, 0],
  footL: [0.4, 0, 0],
});
/* over the edge: one knee is on it already */
const KNEE_UP = written({
  at: [0, -0.16, -0.05],
  root: [0.5, 0, 0],
  hips: [0, -0.12, 0],
  chest: [0.28, 0.1, 0],
  head: [-0.42, 0, 0],
  legR: [-1.75, 0, -0.1],
  shinR: [1.75, 0, 0],
  footR: [-0.1, 0, 0],
  legL: [0.1, 0, 0.05],
  shinL: [0.5, 0, 0],
  footL: [0.6, 0, 0],
});
/* he hangs on the edge */
const HANG = written({
  at: [0, 0, 0],
  root: [-0.06, 0, 0],
  chest: [-0.06, 0, 0],
  head: [-0.4, 0, 0],
  legL: [-0.35, 0, 0.06],
  shinL: [0.75, 0, 0],
  footL: [0.5, 0, 0],
  legR: [0.06, 0, -0.06],
  shinR: [0.4, 0, 0],
  footR: [0.6, 0, 0],
});
/* both hands at the hood, to pull it over his head or off it */
const HOOD = written({
  chest: [0.06, 0, 0],
  head: [0.2, 0, 0],
  armL: [-2.3, 0.35, 0.5],
  foreL: [-1.55, 0, -0.35],
  handL: [-0.3, 0, 0],
  armR: [-2.3, -0.35, -0.5],
  foreR: [-1.55, 0, 0.35],
  handR: [-0.3, 0, 0],
});
const MIRROR = NAMES.map((name) =>
  name.endsWith('L')
    ? SLOT[`${name.slice(0, -1)}R`]
    : name.endsWith('R')
      ? SLOT[`${name.slice(0, -1)}L`]
      : SLOT[name],
);
/* the same with left and right exchanged */
function mirrored(pose) {
  const out = empty();
  MIRROR.forEach((from, i) => {
    out[i * 3] = pose[from];
    out[i * 3 + 1] = -pose[from + 1];
    out[i * 3 + 2] = -pose[from + 2];
  });
  at(out, -pose[AT], pose[AT + 1], pose[AT + 2]);
  return out;
}
const BOTH = (pose) => [pose, mirrored(pose)];
const [STRIDES, TUCKS, FALLS, REACHES, SKIDS, STEPS_UP, KNEES_UP] = [
  ...[STRIDE, TUCK, FALL, REACH, SKID, STEP_UP, KNEE_UP].map(BOTH),
];

/*
  joints  the joints by name, each one on the one it hangs on, as in the model
  hips    their height above the floor
  tell    called when a foot touches the ground: 'step', how hard, and the side. And in the water, when a hand comes down in
          front of him or his feet kick: 'stroke', how hard, and 1 or -1
*/
export function createMoves({ joints, hips: HIPS, tell = () => {} }) {
  const q = {
    root: new THREE.Quaternion(),
    hips: new THREE.Quaternion(),
    all: new THREE.Quaternion(),
    leg: new THREE.Quaternion(),
    shin: new THREE.Quaternion(),
    want: new THREE.Quaternion(),
  };
  const e = new THREE.Euler();
  const hip = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const euler = (pose, name) => e.set(pose[SLOT[name]], pose[SLOT[name] + 1], pose[SLOT[name] + 2], 'XYZ');

  /*
    Puts a foot somewhere, and bends the hip and the knee for it.
      side     1 left, -1 right
      x, y, z  the ankle: from the point between his feet, z to the front
      roll     how far the heel is up, in radians, and out: how far the toes point outwards
  */
  function plant(pose, side, x, y, z, roll, out) {
    const [leg, shin, foot] = side > 0 ? ['legL', 'shinL', 'footL'] : ['legR', 'shinR', 'footR'];
    q.root.setFromEuler(euler(pose, 'root'));
    q.hips.setFromEuler(euler(pose, 'hips'));
    q.all.multiplyQuaternions(q.root, q.hips);
    hip.set(HIP[0] * side, HIP[1], 0).applyQuaternion(q.all);
    /* no knee goes up to the chin */
    aim.set(x - pose[AT] - hip.x, min(-0.17, y - pose[AT + 1] - HIPS - hip.y), z - pose[AT + 2] - hip.z);
    aim.applyQuaternion(q.want.copy(q.all).invert());
    const far = clamp(aim.length(), 0.12, BONE * 2 - 0.0015);
    aim.setLength(far);
    const knee = PI - Math.acos(clamp(1 - (far * far) / (2 * BONE * BONE), -1, 1));
    const lag = atan2(BONE * sin(knee), BONE + BONE * cos(knee));
    const across = Math.asin(clamp(aim.x / (far * cos(lag)), -0.9, 0.9));
    let swing = atan2(aim.z, aim.y) - atan2(-sin(lag), -cos(lag) * cos(across));
    swing = atan2(sin(swing), cos(swing));
    set(pose, leg, swing, 0, across);
    set(pose, shin, knee, 0, 0);
    /* the sole stays level, whatever the leg does */
    q.leg.setFromEuler(e.set(swing, 0, across, 'XYZ'));
    q.shin.setFromEuler(e.set(knee, 0, 0, 'XYZ'));
    q.want.setFromEuler(e.set(roll, out * side, 0, 'YXZ'));
    q.all.multiply(q.leg).multiply(q.shin).invert().multiply(q.want);
    e.setFromQuaternion(q.all, 'XYZ');
    set(pose, foot, e.x, e.y, e.z);
  }

  /* an arm that holds on to something. x, y, z: the hand, as above */
  const shoulder = new THREE.Vector3();
  function hold(pose, side, x, y, z) {
    const [arm, fore, hand] = side > 0 ? ['armL', 'foreL', 'handL'] : ['armR', 'foreR', 'handR'];
    q.root.setFromEuler(euler(pose, 'root'));
    q.hips.setFromEuler(euler(pose, 'hips'));
    q.all.multiplyQuaternions(q.root, q.hips);
    shoulder.set(0, 0.075, 0).applyQuaternion(q.all);
    q.all.multiply(q.want.setFromEuler(euler(pose, 'chest')));
    aim.set(0.262 * side, 0.315, 0).applyQuaternion(q.all);
    shoulder.add(aim);
    aim.set(x - pose[AT] - shoulder.x, y - pose[AT + 1] - HIPS - shoulder.y, z - pose[AT + 2] - shoulder.z);
    aim.applyQuaternion(q.want.copy(q.all).invert());
    const far = clamp(aim.length(), 0.1, UPPER + LOWER - 0.002);
    aim.setLength(far);
    const elbow = PI - Math.acos(clamp((UPPER ** 2 + LOWER ** 2 - far * far) / (2 * UPPER * LOWER), -1, 1));
    /* the elbow bends to the front, so the turns are the other way round than in a knee */
    const lag = atan2(LOWER * sin(elbow), UPPER + LOWER * cos(elbow));
    const across = Math.asin(clamp(aim.x / (far * cos(lag)), -0.95, 0.95));
    let swing = atan2(aim.z, aim.y) - atan2(sin(lag), -cos(lag) * cos(across));
    swing = atan2(sin(swing), cos(swing));
    if (swing > 1.2) swing -= TAU;
    set(pose, arm, swing, 0, across);
    set(pose, fore, -elbow, 0, 0);
    set(pose, hand, -0.4, 0, 0);
  }

  /* ---------- what he remembers from frame to frame ---------- */
  const me = {
    phase: 0, // of his stride: 0 when the left foot touches the ground, 0.5 when the right one does
    run: 0, // from standing to moving
    pace: 0,
    lean: 0, // forward, from speeding up
    bank: 0, // to the side, in a curve
    dip: 0, // how far a landing presses him down, in metres, and how fast
    dipping: 0,
    air: 0,
    skid: 0,
    swim: 0,
    climb: 0,
    under: 0, // swimming below the surface
    crawl: 0, // the phases of both strokes
    frog: 0,
    lie: 0,
    slope: 0,
    side: 0, // which knee comes up in a jump: 0 the right one, 1 the left one
    lead: 0, // the same, but it takes a moment to change
    still: 0, // seconds he has been standing
    shift: 0, // his weight: on the right foot or on the left one
    shiftTo: 0.6,
    until: 3,
    look: [0, 0],
    blink: 2,
    hood: 0, // 0 down, 1 up
    hooding: 0, // his hands are at it
    torch: 0, // whether he holds one
    flap: [0, 0, 0, 0], // the hood on his back: pitch and roll, and how fast they change
    cord: [0, 0, 0, 0],
    lift: [0, 0], // the ground under each foot, compared to where he stands
    hit: 0,
    turn: null,
    vy: 0,
    v: [0, 0],
    random: 1,
    fresh: true, // there is no pose yet
    dt: 0,
  };
  const random = () => (me.random = (me.random * 16807 + 11) % 2147483647) / 2147483647;
  const loop = (p) => p - Math.floor(p);
  const [pose, other, third, fourth] = [empty(), empty(), empty(), empty()];
  /* where both feet are, left and right: x, y and z of the ankle, how far the heel is up, and the toes out. See plant() */
  const feet = { now: [[], []], next: [[], []] };

  /* ---------- standing ---------- */
  function stand(out, time, dt) {
    if ((me.until -= dt) < 0) {
      me.until = 3 + 4 * random();
      me.shiftTo = me.shiftTo > 0 ? -0.5 - 0.5 * random() : 0.5 + 0.5 * random();
    }
    me.shift = ease(me.shift, me.shiftTo, 2.2, dt);
    const s = me.shift;
    const breath = 0.5 + 0.5 * sin(time * 1.7);
    /* after a while the music gets to him */
    const groove = smooth(2.5, 5, me.still);
    const beat = time * 1.9; // beats per second
    const nod = groove * max(0, sin(beat * TAU)) ** 2;
    at(out, 0.022 * s, -0.014 - 0.004 * breath - 0.008 * nod, 0);
    set(out, 'root', 0, 0, 0);
    set(out, 'hips', 0, 0.09 * s, 0.035 * s);
    set(out, 'chest', 0.02 + breath * 0.014 + nod * 0.03, -0.06 * s, -0.05 * s);
    set(out, 'head', -0.02 - breath * 0.01 + nod * 0.13, 0, 0.02 * s);
    set(out, 'armL', 0.05 - nod * 0.03, 0.1, 0.13 + breath * 0.02);
    set(out, 'armR', -0.02 - nod * 0.03, -0.1, -0.13 - breath * 0.02);
    set(out, 'foreL', -0.28 - nod * 0.06, 0, 0);
    set(out, 'foreR', -0.34 - nod * 0.06, 0, 0);
    set(out, 'handL', 0, 0, -0.08);
    set(out, 'handR', 0, 0, 0.08);
    /* one foot taps along */
    const tap = -0.24 * groove * max(0, sin(beat * TAU + 0.6));
    for (const [i, side, z] of [
      [0, 1, 0.03 - 0.02 * s],
      [1, -1, 0.02 * s],
    ]) {
      const up = s * side < 0 ? tap : 0; // the toes of the foot that carries less
      const y = ANKLE * cos(up) - HEEL * sin(up);
      const back = HEEL * cos(up) + ANKLE * sin(up) - HEEL;
      feet.now[i] = [0.128 * side, y + me.lift[i], z + back, up, 0.16];
    }
  }

  /* ---------- walking and running ---------- */
  /* how long the feet stay on the ground: metres in front of the hips and behind them, and the share of the stride */
  function gait(pace) {
    const slow = clamp(pace / PACE);
    const k = clamp((pace - PACE) / (RUN - PACE));
    const front = 0.27 * slow ** 0.7;
    const back = (0.4 + 0.05 * k) * slow ** 0.7;
    const share = lerp(lerp(0.62, 0.42, slow), 0.31, k);
    return { k, slow, front, back, share, long: (front + back) / share }; // long: metres for two steps
  }
  function stride(out, pace) {
    const { k, slow, front, back, share } = gait(pace);
    const p = me.phase;
    const a = p * TAU;
    /* down when a foot takes the weight, up in between */
    const bob = cos(2 * a - 2.2 * share - 1.1);
    at(out, 0.012 * sin(a + 0.6), -(0.052 + 0.02 * k) * slow - 0.012 + (0.017 + 0.012 * k) * slow * bob, 0);
    set(out, 'root', 0.05 * slow + 0.17 * k, 0, 0);
    /* the hips turn with the legs, and the shoulders against them */
    set(out, 'hips', 0.02, -(0.13 + 0.07 * k) * slow * cos(a), 0.04 * slow * sin(a));
    set(out, 'chest', 0.05 + 0.05 * k, (0.3 + 0.14 * k) * slow * cos(a - 0.25), -0.05 * slow * sin(a));
    set(
      out,
      'head',
      -0.08 * slow - 0.16 * k - 0.025 * bob * slow,
      -(0.15 + 0.06 * k) * slow * cos(a - 0.2),
      0.015 * slow * sin(a),
    );
    /* the arms swing against the legs. On the run the elbows are bent, and the hands come up in front */
    const swing = (0.62 + 0.34 * k) * slow;
    for (const [side, L] of [
      ['L', 1],
      ['R', -1],
    ]) {
      const s = L * cos(a - 0.18); // 1 when this arm is all the way back
      set(
        out,
        `arm${side}`,
        swing * s * (s < 0 ? 0.86 : 1) + 0.06 * k,
        L * 0.16 * k * -s,
        L * (0.12 + 0.07 * k + 0.05 * abs(s)),
      );
      set(
        out,
        `fore${side}`,
        -(0.35 + 0.35 * slow + 0.62 * k) - (0.2 + 0.3 * k) * slow * max(0, -s) + 0.12 * k * max(0, s),
        0,
        0,
      );
      set(out, `hand${side}`, -0.1 * slow, 0, L * -0.08);
    }
    feet.next[0] = tread_(p, { k, slow, front, back, share }, 1);
    feet.next[1] = tread_((p + 0.5) % 1, { k, slow, front, back, share }, -1);
  }
  /* one foot. p: 0 when it touches the ground in front, share when it leaves it behind him */
  function tread_(p, { k, slow, front, back, share }, side) {
    const strike = -(0.26 - 0.2 * k) * slow; // the toes are up when the heel comes down
    const off = (0.72 + 0.2 * k) * slow; // and the heel is up when the toes leave
    const x = side * lerp(0.115, 0.085, slow);
    let y;
    let z;
    let roll;
    /* where the ankle is when the foot rolls over the heel or over the ball. from: where it would be on a flat foot */
    const rolled = (angle, from) => {
      const r = angle < 0 ? -HEEL : BALL;
      y = ANKLE * cos(angle) + r * sin(angle);
      z = from + r + ANKLE * sin(angle) - r * cos(angle);
    };
    if (p < share) {
      /* on the ground it moves back exactly as fast as he moves forward */
      const u = p / share;
      roll = u < 0.18 ? strike * (1 - u / 0.18) ** 1.5 : off * clamp((u - 0.5) / 0.5) ** 1.7;
      rolled(roll, front - (front + back) * u);
    } else {
      const w = (p - share) / (1 - share);
      rolled(off, -back);
      const [y0, z0] = [y, z];
      rolled(strike, front);
      const [y1, z1] = [y, z];
      /* it leaves the ground and comes back to it at the speed of the ground */
      const speed = -(front + back) * ((1 - share) / share) * 0.62;
      const [w2, w3] = [w * w, w * w * w];
      z = z0 * (2 * w3 - 3 * w2 + 1) + z1 * (3 * w2 - 2 * w3) + speed * (w3 - 2 * w2 + w + (w3 - w2));
      const high = (0.07 + 0.07 * slow + 0.13 * k) * slow;
      y = lerp(y0, y1, smooth(0, 1, w)) + high * sin(PI * w ** 0.8) ** 1.2;
      roll = lerp(off * (1 + 0.35 * sin(PI * min(1, w * 1.6))), strike, smooth(0.15, 0.95, w));
    }
    return [x, y + me.lift[side > 0 ? 0 : 1], z, roll, 0.05];
  }
  /* braking: one foot far in front, on its heel, the other one below him */
  const braces = () => {
    for (const [i, side, k] of [
      [0, 1, 1 - me.lead],
      [1, -1, me.lead],
    ])
      feet.next[i] = [
        0.13 * side,
        lerp(0.11, 0.13, k) + me.lift[i],
        lerp(-0.02, 0.36, k),
        lerp(0.12, -0.32, k),
        lerp(0.3, 0.1, k),
      ];
  };
  const step = (k) => {
    for (const i of [0, 1]) feet.now[i] = feet.now[i].map((v, n) => v + (feet.next[i][n] - v) * k);
  };

  /* a pose with the left leg first, or the right one, or on the way from one to the other */
  const sided = ([a, b]) => {
    fourth.set(a);
    blend(fourth, b, me.lead);
    return fourth;
  };

  /* ---------- in the air ---------- */
  function fly(out, m, below) {
    const run = clamp((m.swing - 1.5) / 3.5);
    out.set(PUSH);
    /* from stretched to the pose at the top, and from there down to the ground */
    third.set(sided(m.leaps ? TUCKS : FALLS));
    if (m.leaps) blend(third, sided(STRIDES), run);
    blend(out, third, m.leaps ? smooth(0.04, 0.2, m.air) : smooth(0, 0.12, m.air));
    blend(out, sided(FALLS), smooth(1.5, -4.5, m.vy) * 0.85);
    if (m.vy < 0) blend(out, sided(REACHES), smooth(0.75, 0.12, below));
    /* the arms paddle when he falls for long */
    const paddle = smooth(0.7, 1.3, m.air);
    if (paddle > 0) {
      const a = m.air * 13;
      add(out, 'armL', 0.5 * sin(a) * paddle, 0, 0.3 * cos(a) * paddle);
      add(out, 'armR', -0.5 * sin(a) * paddle, 0, 0.3 * cos(a) * paddle);
      add(out, 'legL', 0.4 * sin(a * 0.8) * paddle);
      add(out, 'legR', -0.4 * sin(a * 0.8) * paddle);
    }
  }

  /* ---------- up on something ---------- */
  function climb(out, c, feet) {
    if (c.free) {
      out.set(sided(STEPS_UP));
      return;
    }
    out.set(HANG);
    blend(out, sided(KNEES_UP), smooth(0.3, 0.62, c.k));
    /* both hands on the edge, until he is above it */
    const edge = hypot(c.x1 - c.x0, c.z1 - c.z0) * (0.53 - smooth(0.42, 1, c.k)) + 0.05;
    for (const side of [1, -1]) hold(out, side, 0.2 * side, c.y1 + 0.03 - feet, edge);
  }

  /* ---------- in the water ---------- */
  /* a crawl at the surface. p: one round of both arms */
  function crawl(out, p) {
    const a = p * TAU;
    const arm = (v) => {
      /* once round: forward above the head, down through the water, back along the body, and forward over it again */
      const u = loop(v);
      return u < 0.62
        ? -PI * 0.97 + (u / 0.62) ** 1.25 * PI * 1.07
        : PI * 0.1 + ((u - 0.62) / 0.38) * PI * 0.93;
    };
    const kick = a * 3;
    const [l, r] = [arm(p), arm(p + 0.5)];
    const bend = (v) =>
      v > PI * 0.1 ? -1.1 * sin((v - PI * 0.1) / 0.93) : -0.15 - 0.6 * max(0, sin((v + PI * 0.97) / 1.07));
    set(out, 'root', 0, 0, 0.32 * cos(a));
    set(out, 'hips', -0.03, 0, -0.14 * cos(a));
    set(out, 'chest', -0.12, 0.22 * sin(a), 0);
    set(out, 'head', -0.72, -0.3 * cos(a) * smooth(0.1, 1, sin(a * 0.5) ** 2), 0);
    set(out, 'armL', l, 0, 0.14 + (l > PI * 0.1 ? 0.3 * sin((l - PI * 0.1) / 0.93) : 0));
    set(out, 'armR', r, 0, -0.14 - (r > PI * 0.1 ? 0.3 * sin((r - PI * 0.1) / 0.93) : 0));
    set(out, 'foreL', bend(l), 0, 0);
    set(out, 'foreR', bend(r), 0, 0);
    set(out, 'handL', 0, 0, 0);
    set(out, 'handR', 0, 0, 0);
    set(out, 'legL', 0.12 + 0.3 * sin(kick), 0, 0.03);
    set(out, 'legR', 0.12 - 0.3 * sin(kick), 0, -0.03);
    set(out, 'shinL', 0.22 + 0.24 * sin(kick - 1.1), 0, 0);
    set(out, 'shinR', 0.22 - 0.24 * sin(kick - 1.1), 0, 0);
    set(out, 'footL', 1.1, 0, 0);
    set(out, 'footR', 1.1, 0, 0);
  }
  /* below it like a frog: pull, kick, glide. p: one stroke, which begins with the glide */
  function frog(out, p) {
    const pull = smooth(0.34, 0.6, p) * (1 - smooth(0.62, 0.78, p)); // the arms sweep out and back
    const tuck = smooth(0.56, 0.74, p) * (1 - smooth(0.8, 0.98, p)); // the hands meet below the chin
    const draw = smooth(0.52, 0.76, p) * (1 - smooth(0.78, 0.9, p)); // the knees come up
    const whip = smooth(0.76, 0.86, p) * (1 - smooth(0.88, 1, p)); // and the feet push outwards
    set(out, 'root', -0.1 * pull, 0, 0);
    set(out, 'hips', 0.1 * draw, 0, 0);
    set(out, 'chest', -0.1 - 0.16 * pull, 0, 0);
    set(out, 'head', -0.62 - 0.25 * pull + 0.15 * tuck, 0, 0);
    for (const [side, s] of [
      ['L', 1],
      ['R', -1],
    ]) {
      set(
        out,
        `arm${side}`,
        -3.0 + 0.95 * pull + 1.6 * tuck,
        0,
        s * (0.06 + 1.12 * pull * (1 - tuck) + 0.24 * tuck),
      );
      set(out, `fore${side}`, -0.05 - 0.75 * pull - 1.75 * tuck, 0, s * -0.3 * tuck);
      set(out, `hand${side}`, 0, 0, 0);
      set(out, `leg${side}`, 0.08 - 1.05 * draw, 0, s * (0.03 + 0.5 * draw + 0.42 * whip));
      set(out, `shin${side}`, 0.08 + 1.75 * draw + 0.3 * whip, 0, 0);
      set(out, `foot${side}`, 1.05 - 1.1 * draw - 0.5 * whip, 0, 0);
    }
  }
  /* upright in the water, hardly moving */
  function tread(out, time) {
    const [a, b] = [time * 1.9, time * 2.3];
    set(out, 'root', 0.16, 0, 0);
    set(out, 'hips', 0, 0, 0);
    set(out, 'chest', 0.06, 0.1 * sin(time * 1.3), 0);
    set(out, 'head', -0.18, 0, 0);
    set(out, 'armL', -0.55 + 0.2 * sin(a), 0, 1.0 + 0.25 * sin(a + 0.7));
    set(out, 'armR', -0.55 + 0.2 * sin(a), 0, -1.0 - 0.25 * sin(a + 0.7));
    set(out, 'foreL', -0.5 - 0.15 * sin(a + 1.4), 0, 0);
    set(out, 'foreR', -0.5 - 0.15 * sin(a + 1.4), 0, 0);
    set(out, 'handL', 0, 0, 0);
    set(out, 'handR', 0, 0, 0);
    set(out, 'legL', -0.4 + 0.34 * sin(b), 0, 0.1);
    set(out, 'legR', -0.3 - 0.34 * sin(b), 0, -0.1);
    set(out, 'shinL', 0.72 + 0.25 * sin(b - 1), 0, 0);
    set(out, 'shinR', 0.66 - 0.25 * sin(b - 1), 0, 0);
    set(out, 'footL', 0.6, 0, 0);
    set(out, 'footR', 0.6, 0, 0);
  }
  function swim(out, time) {
    tread(out, time);
    if (me.lie < 0.002) return;
    crawl(third, me.crawl);
    frog(fourth, me.frog); // the other stroke, for below the surface
    turnInto(third, fourth, me.under);
    turnInto(out, third, me.lie);
    /* flat, along the way he swims, and turned about the middle of the body */
    const lie = me.lie;
    const flat = 1.46 * lie - me.slope * lie;
    out[0] += flat;
    out[AT] = 0;
    out[AT + 1] = (0.36 - 0.28 * sin(me.slope)) * lie + 0.02 * sin(time * 1.4) * (1 - lie);
    out[AT + 2] = -0.28 * cos(me.slope) * lie;
  }

  /* ---------- everything together ---------- */
  const [flies, climbs] = [empty(), empty()]; // the last poses in the air and on an edge, so that he gets out of them smoothly
  const short = (angle) => atan2(sin(angle), cos(angle)); // the short way round

  /* the hood on his back and its cords swing behind everything he does */
  function swing(dt, m, pace) {
    const jolt = clamp((m.vy - me.vy) / max(dt, 1e-3), -60, 60); // metres per second, every second
    me.vy = m.vy;
    const beat = sin(me.phase * 2 * TAU) * clamp(pace / RUN) * me.run;
    const wind = clamp(pace / RUN);
    const falls = clamp(-m.vy * 0.07, -0.4, 1) * me.air;
    const [flap, cord] = [me.flap, me.cord];
    const parts = Math.ceil(dt / 0.008);
    const h = dt / parts;
    for (let i = 0; i < parts; i++) {
      flap[2] += (-140 * (flap[0] - falls - 0.08 * wind - 0.13 * beat) - 9 * flap[2] - jolt * 0.35) * h;
      flap[0] = clamp(flap[0] + flap[2] * h, -0.12, 1.1);
      flap[3] += (-120 * (flap[1] - me.bank * 0.8) - 9 * flap[3]) * h;
      flap[1] = clamp(flap[1] + flap[3] * h, -0.5, 0.5);
      const out = -0.1 * wind - 0.3 * beat - falls * 0.9 - 0.5 * me.swim * me.lie;
      cord[2] += (-95 * (cord[0] - out) - 5 * cord[2] + jolt * 0.3) * h;
      cord[0] = clamp(cord[0] + cord[2] * h, -1.6, 0.1);
      cord[3] += (-95 * (cord[1] - me.bank * 1.4) - 5 * cord[3]) * h;
      cord[1] = clamp(cord[1] + cord[3] * h, -0.7, 0.7);
    }
  }

  /* the right arm, stretched out so that its lower half points along a direction */
  const BENT = 0.18; // his elbow, in radians
  const DOWN = new THREE.Vector3(0, -1, 0);
  const [upper, lower, level] = [0, 1, 2].map(() => new THREE.Quaternion());
  lower.setFromEuler(new THREE.Euler(-BENT, 0, 0));
  function point({ yaw, pitch, on }, m) {
    const off = clamp(short(yaw - m.turn), -1.7, 1.2);
    q.all.setFromEuler(euler(pose, 'root'));
    for (const name of ['hips', 'chest']) q.all.multiply(q.want.setFromEuler(euler(pose, name)));
    aim.set(sin(off) * cos(pitch), sin(pitch), cos(off) * cos(pitch)).applyQuaternion(q.all.invert());
    upper.setFromUnitVectors(DOWN, aim).multiply(q.want.copy(lower).invert());
    for (const [name, turn] of [
      ['armR', upper],
      ['foreR', lower],
      ['handR', level],
    ]) {
      e.setFromQuaternion(q.want.setFromEuler(euler(pose, name)).slerp(turn, on), 'XYZ');
      set(pose, name, e.x, e.y, e.z);
    }
  }

  const moves = {
    pose,
    gait,
    get phase() {
      return me.phase;
    },
    get hood() {
      return me.hood;
    },
    /* begin with a fresh pose, without anything left over from before */
    reset(m) {
      Object.assign(me, { run: 0, pace: 0, lean: 0, bank: 0, dip: 0, dipping: 0, air: 0, skid: 0, climb: 0 });
      Object.assign(me, { swim: m.swims ? 1 : 0, lie: m.lie, turn: m.turn, vy: m.vy, v: [m.vx, m.vz] });
      Object.assign(me, { still: 0, look: [0, 0], hit: 0, fresh: true });
    },

    /*
      m        what the body does, see walk.js
      ground   the height of the ground at a spot: x, z, and not above
      gaze     where you look: the yaw and the pitch of the view
      rain     whether it rains on him
      light    what he points at with the torch: { yaw, pitch, on }, on from 0 to 1
    */
    step(dt, { m, time, ground, gaze, rain = false, light = null }) {
      const long = max(dt, 1e-3);
      const pace = hypot(m.vx, m.vz);
      const onFeet = m.floor && !m.swims && !m.climb;

      /* ---- which of it, and how much ---- */
      const spin = me.turn === null ? 0 : short(m.turn - me.turn) / long; // radians per second
      me.turn = m.turn;
      const gain = (-(m.vx - me.v[0]) * sin(m.turn) - (m.vz - me.v[1]) * cos(m.turn)) / long; // forward, every second
      me.v = [m.vx, m.vz];
      me.lean = ease(me.lean, onFeet ? clamp(gain * 0.011, -0.2, 0.2) : 0, 9, dt);
      me.bank = ease(me.bank, clamp(spin * pace * 0.011, -0.3, 0.3), 8, dt);
      if (me.run < 0.05 && pace > 0.3 && onFeet) me.phase = me.shift > 0 ? 0.86 : 0.36; // the free foot goes first
      me.pace = ease(me.pace, pace, 14, dt);
      me.run = ease(me.run, onFeet ? smooth(0.12, 0.9, pace) : 0, pace > 0.5 ? 16 : 11, dt);
      me.still = onFeet && pace < 0.1 ? me.still + dt : 0;
      const landed = onFeet && m.hit > me.hit + 0.5;
      me.hit = m.hit;
      me.air = ease(me.air, onFeet || m.swims || m.climb ? 0 : 1, onFeet ? 17 : 15, dt);
      me.climb = ease(me.climb, m.climb ? 1 : 0, m.climb ? 20 : 9, dt);
      me.swim = ease(me.swim, m.swims ? 1 : 0, 7, dt);
      me.lie = ease(me.lie, m.lie, 10, dt);
      me.skid = ease(me.skid, onFeet ? m.skid : 0, 18, dt);

      /* a landing: the legs give way and push back */
      if (landed) me.dipping = -min(3.4, 0.7 + m.hit * 0.28) * (1 - 0.35 * clamp(pace / PACE));
      const parts = Math.ceil(dt / 0.008);
      for (let i = 0; i < parts; i++) {
        me.dipping += ((-150 * me.dip - 19 * me.dipping) * dt) / parts;
        me.dip = clamp(me.dip + (me.dipping * dt) / parts, -0.23, 0.03);
      }
      /* the ground under each foot: on a step one of them stands higher */
      const [s, c] = [sin(m.turn), cos(m.turn)];
      for (const [i, side] of [
        [0, 1],
        [1, -1],
      ]) {
        const under = onFeet
          ? ground(m.x - side * 0.12 * c, m.z + side * 0.12 * s, m.base + 0.32) - m.feet
          : 0;
        me.lift[i] = ease(me.lift[i], clamp(under, -0.3, 0.32), 20, dt);
      }

      /* the foot on the ground pushes, and the other knee comes up */
      if ((m.leaps && m.air < 0.03) || (m.climb && m.climb.k < 0.1) || (onFeet && m.skid < 0.05))
        me.side = me.phase > 0.46 && me.phase < 0.96 ? 1 : 0;
      me.lead = ease(me.lead, me.side, 24, dt);

      /* ---- on the ground ---- */
      if (onFeet && pace > 0.05) {
        const before = me.phase;
        me.phase = loop(before + (pace * dt) / gait(max(me.pace, 0.6)).long);
        for (const [p, side] of [
          [0, 1],
          [0.5, -1],
        ])
          if (me.run > 0.5 && loop(before - p) > 0.5 && loop(me.phase - p) < 0.5)
            tell('step', clamp(pace / RUN), side);
      }
      stand(pose, time, dt);
      if (me.run > 0.002) {
        stride(other, max(me.pace, 0.6));
        blend(pose, other, me.run);
        step(me.run);
      }
      if (me.skid > 0.002) {
        blend(pose, sided(SKIDS), me.skid);
        braces();
        step(me.skid);
      }
      const k = clamp(-me.dip / 0.2);
      /* the lower foot decides how high the hips can be */
      pose[AT + 1] += me.dip + min(0, me.lift[0], me.lift[1]) * 0.9;
      add(pose, 'root', me.lean + 0.34 * k, 0, -me.bank);
      add(pose, 'chest', 0.2 * k);
      add(pose, 'head', -0.4 * k - me.lean * 0.7, 0, me.bank * 0.6);
      add(pose, 'armL', 0.35 * k, 0, 0.5 * k);
      add(pose, 'armR', 0.35 * k, 0, -0.5 * k);
      add(pose, 'foreL', -0.35 * k);
      add(pose, 'foreR', -0.35 * k);
      if (me.air < 0.99 && me.swim < 0.99) for (const i of [0, 1]) plant(pose, i ? -1 : 1, ...feet.now[i]);

      /* ---- and everything else, one over the other ---- */
      if (me.air > 0.002) {
        fly(other, m, m.base - ground(m.x, m.z, m.base + 0.05));
        /* from one jump right into the next one */
        blend(flies, other, me.air < 0.1 ? 1 : 1 - Math.exp(-26 * dt));
        blend(pose, flies, me.air);
      }
      if (m.climb) climb(climbs, m.climb, m.feet);
      blend(pose, climbs, me.climb);
      if (me.swim > 0.002) {
        const speed = hypot(pace, m.vy);
        me.under = ease(me.under, m.sunk < 0.45 || m.hurry ? 0 : 1, 3, dt);
        const [arms, legs] = [me.crawl, me.frog];
        me.crawl = loop(arms + dt * (0.25 + speed / 2.4));
        me.frog = loop(legs + dt * (0.3 + speed / 3.6));
        if (me.lie * me.swim > 0.6 && speed > 0.6) {
          const k = clamp(speed / 3.5);
          if (me.under > 0.5) {
            if (legs < 0.8 && me.frog >= 0.8) tell('stroke', k, -1);
          } else if (me.crawl < arms || (arms < 0.5 && me.crawl >= 0.5)) tell('stroke', k, 1);
        }
        me.slope = ease(me.slope, atan2(m.vy, max(pace, 0.4)) * smooth(0.2, 0.8, speed), 5, dt);
        swim(other, time);
        turnInto(pose, other, me.swim);
      }

      /* ---- the head goes where you look, and the eyes blink ---- */
      let yaw = short(gaze.yaw - m.turn);
      let up = gaze.pitch;
      if (abs(yaw) > 2.1) {
        /* you see him from the front: he looks at you, as far as he can turn */
        yaw = short(yaw + PI);
        up = -up;
      } else yaw *= smooth(2.1, 1.4, abs(yaw));
      const free = (1 - me.climb) * (1 - 0.65 * me.run) * (1 - 0.8 * me.swim * me.lie) * (1 - 0.6 * me.air);
      me.look[0] = ease(me.look[0], clamp(yaw, -0.95, 0.95) * free, 7, dt);
      me.look[1] = ease(me.look[1], clamp(up, -0.6, 0.6) * free, 7, dt);
      add(pose, 'chest', 0, me.look[0] * 0.28, 0);
      add(pose, 'head', -me.look[1] * 0.7, me.look[0] * 0.68, 0);
      if ((me.blink -= dt) < -0.13) me.blink = random() < 0.16 ? 0.12 : 1.6 + 3.6 * random();

      me.torch = light?.on ?? 0;
      if (me.torch > 0.002) point(light, m);

      /* ---- the hood goes up when it rains. He needs his hands for it ---- */
      const moving = me.hood !== (rain ? 1 : 0) && (onFeet || m.swims || me.hooding > 0.1);
      if (moving) me.hood = clamp(me.hood + (rain ? dt : -dt) / 0.5);
      me.hooding = ease(me.hooding, moving ? 1 : 0, moving ? 11 : 8, dt);
      if (me.hooding > 0.002) {
        for (const name of ['armL', 'foreL', 'handL', 'armR', 'foreR', 'handR'])
          for (let i = SLOT[name]; i < SLOT[name] + 3; i++) pose[i] += (HOOD[i] - pose[i]) * me.hooding;
        add(pose, 'head', 0.16 * me.hooding);
      }
      swing(dt, m, pace);
      me.dt = dt;
      return pose;
    },

    /* puts the numbers into the joints. No joint is faster than muscles are */
    wear() {
      for (const name of NAMES) {
        q.want.setFromEuler(euler(pose, name));
        joints[name].quaternion.rotateTowards(q.want, me.fresh ? PI : FAST * me.dt);
      }
      me.fresh = false;
      joints.root.position.set(pose[AT], HIPS + pose[AT + 1], pose[AT + 2]);
      /* pressed together a little when he lands, and stretched when he gets up again */
      const flat = clamp(me.dipping * 0.022, -0.05, 0.03);
      joints.root.scale.set(1 - flat * 0.5, 1 + flat, 1 - flat * 0.5);
      joints.eyes.scale.y = me.blink < 0 ? 0.12 : 1;
      joints.cordL.rotation.set(me.cord[0], 0, me.cord[1]);
      joints.cordR.rotation.set(me.cord[0] * 0.9, 0, me.cord[1] * 0.9);
      /* one hood on his back, and one over his head: one shrinks while the other one grows */
      const { hood } = me;
      const size = (a, b) => max(0.001, smooth(a, b, hood));
      joints.hood.rotation.set(me.flap[0], 0, me.flap[1]);
      joints.hood.scale.setScalar(size(0.55, 0.1));
      joints.cowl.rotation.set(lerp(-2.1, 0, smooth(0.15, 0.95, hood)), 0, 0);
      joints.cowl.scale.setScalar(size(0.08, 0.7));
      joints.phones.scale.setScalar(size(0.62, 0.3));
      joints.torch.scale.setScalar(max(0.001, smooth(0.1, 0.6, me.torch)));
      joints.mop.scale.setScalar(lerp(1, 0.86, smooth(0.25, 0.6, hood))); // it presses his hair down
    },
  };
  return moves;
}

export const slotOf = SLOT;
export const HIPS_AT = AT;
export const FOOT = { ANKLE, BALL, HEEL };
