// Decides which room is on: it changes the words, sends the beads from stage to stage, and lights the rooms.
import { still } from './device.js';
import { rooms, looks } from './rooms.js';
import { STOPS } from './scene/particles.js';
import { clamp, ease, smooth, uniforms, vec3 } from './scene/shared.js';
import { pacing, ready } from './scene/shapes.js';

const LAST = rooms.length - 1;
const PRINT = 4.8; // seconds the robot needs for the first sculpture
const HIGH = 4.5; // metres: where the beads gather into a drop
const radians = Math.PI / 180;

export const placeOf = ({ id, stage, front }) => ({
  stage,
  front: id === 'about' ? 0 : front * radians, // that one always turns towards you by itself
  turn: id === 'parknear' ? 17 * radians : 0,
  light: front * radians,
});

export function createDirector({ particles, ride, opening, onRoom }) {
  const { sim } = particles;
  const lights = rooms.map(() => 0); // how much light each sculpture gives
  const swarm = vec3();
  let wanted = 0; // the room asked for
  let labelled = 0; // the room whose words are on show, or -1
  let shown = 0; // the room the beads are in, or on their way to
  let left = 0; // the room they come from
  let way = null; // their route
  let since = 99; // seconds since they set off
  let pulse = 99; // radius of the ring of light they send out when they arrive
  let form = 0; // how much of the first sculpture has been printed
  let again = -1; // seconds into a second drop, after the last room. -1 when there is none
  let goalBefore = 0;
  let before = 0;
  let speed = 0; // rooms per second
  let passing = false; // too fast to stop in every room

  function label(index) {
    if (index === labelled) return;
    labelled = index;
    onRoom(index);
  }

  function send(to) {
    const next = rooms[to].shape;
    if (next === null || to === shown || !opening.arrived || !ready(next)) return;
    if (particles.busy || (again >= 0 && again < 6)) return; // let them arrive first
    way = ride.flight(shown, to, STOPS);
    particles.show(next, looks[to], placeOf(rooms[to]), way);
    const home = to === 0 && shown === LAST && !still;
    left = shown;
    shown = to;
    since = 0;
    pulse = 99;
    again = home ? 0 : -1;
    sim.uGather.value = home ? 1 : 0;
    if (home) {
      uniforms.uDropY.value = HIGH;
      uniforms.uHit.value = -1;
    } else if (to === 0 || left === 0) form = 1;
    pacing.slice = 2.5;
  }

  /* the end is the start: the last beads become the drop again, and it falls */
  function replay(dt) {
    if (again < 0) return;
    again += dt;
    const fall = again - (way.seconds + 1.15);
    if (fall < 0) {
      form = 0;
      return;
    }
    const land = Math.sqrt((2 * (HIGH - 0.1)) / 9.8);
    if (fall < land) {
      uniforms.uDropY.value = HIGH - 4.9 * fall * fall;
      sim.uDropV.value = -9.8 * fall;
      return;
    }
    sim.uGather.value = 0;
    sim.uDropV.value = 0;
    const t = fall - land;
    uniforms.uHit.value = t;
    form = clamp((t - 1.7) / PRINT);
    uniforms.uPrint.value = 1 - smooth(1.7 + PRINT, 3.5 + PRINT, t);
    if (form >= 1 && t > 4 + PRINT) again = -1;
  }

  return {
    get shown() {
      return shown;
    },
    get wanted() {
      return wanted;
    },
    get labelled() {
      return labelled;
    },
    get form() {
      return form;
    },
    get speed() {
      return speed;
    },
    get replaying() {
      return again >= 0;
    },
    get waitingFor() {
      return ready(rooms[wanted].shape ?? 0) ? null : wanted;
    },
    /* the page went round: the last position and the first are the same place */
    wrap(by) {
      goalBefore -= by;
      before -= by;
      wanted = 0;
    },

    /* riding. now: the scroll position. goal: the same, but resting in the rooms */
    ride(dt, now, goal) {
      const from = Math.min(Math.floor(goal), LAST);
      const part = goal - from;
      speed += (Math.abs(now - before) / Math.max(dt, 0.004) - speed) * Math.min(1, dt * 9);
      before = now;
      const backwards = goal < goalBefore - 1e-5;
      const forwards = goal > goalBefore + 1e-5;
      const whole = (i) => (i > LAST ? 0 : i);

      const resting = speed < 0.05 && Math.abs(goal - Math.round(goal)) < 0.02;
      let next = wanted;
      if (speed > 2.6) passing = true;
      else if (passing || resting) {
        passing = false; // a long jump settles where it ends
        next = whole(Math.round(goal));
      } else if (forwards && part > 0.035) next = whole(from + 1);
      else if (backwards && part < 0.965) next = from;
      else if (wanted !== from && wanted !== whole(from + 1)) next = whole(Math.round(goal));
      goalBefore = goal;
      wanted = next;
      /* the words change halfway: you read about a room when you are in it */
      if (!passing) label(whole(Math.round(goal)));
      send(wanted);
    },
    /* walking: the room you are in is the room that is on */
    walk(room, near) {
      speed = 0;
      wanted = room;
      label(near ? room : -1);
      send(room);
    },

    step(dt, time) {
      since += dt;
      if (opening.time < 0) form = 0;
      else if (again < 0 && opening.time < 60) form = clamp((opening.time - 1.7) / PRINT);
      else if (again < 0) form = 1;
      replay(dt);
      sim.uForm.value = still ? 1 : form;

      /* the beads carry light with them */
      const flying = way && since < way.seconds + 0.7 && since > 0 && !still;
      const { uSwarm, uSwarmInk, uPulse, uPulseAt } = uniforms;
      if (flying) {
        const x = clamp((since - 0.42) / way.seconds);
        const s = x * x * (3 - 2 * x) * (STOPS - 1);
        const i = Math.min(STOPS - 2, Math.floor(s));
        swarm.lerpVectors(way.points[i], way.points[i + 1], s - i);
        uSwarm.value.set(swarm.x, swarm.y, swarm.z, smooth(0, 0.12, x) * (1 - smooth(0.86, 1, x)) * 1.9);
        uSwarmInk.value.copy(looks[left].ink).lerp(looks[shown].ink, smooth(0.2, 0.8, x));
      } else uSwarm.value.w = 0;
      const landed = !way || since > way.seconds * 0.82 + 0.35;
      if (landed && pulse > 98 && since < 9 && way) {
        pulse = 1;
        uPulseAt.value.set(rooms[shown].stage[0], rooms[shown].stage[1] + 3, rooms[shown].stage[2]);
      }
      pulse += dt * (5 + pulse * 0.7);
      uPulse.value = pulse;

      /* every room keeps a little of its own colour; the one with the beads in it gets much more */
      const firm = smooth(1.5, 2.8, Math.max(opening.time, 0));
      rooms.forEach((room, i) => {
        const here = i === shown && landed ? (i === 0 ? form : 1) : 0;
        lights[i] = ease(lights[i], here, here > lights[i] ? 2.6 : 1.7, dt);
        const breath = 1 + 0.12 * Math.sin(time * 1.7 + i);
        uniforms.uInks.value[i]
          .copy(looks[i].ink)
          .multiplyScalar((room.shape === null ? 0.02 : 0.042 + 0.15 * lights[i]) * firm * breath);
      });
    },
  };
}
