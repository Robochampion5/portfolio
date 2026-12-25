// The way through the building. The camera rides along one closed line, with a stop in every room, so the end is the start.
import * as THREE from 'three';
import { clamp, lerp, smooth, vec3 } from './scene/shared.js';

const STEPS = 180; // samples from one stop to the next
const EYE = 1.7;
const REACH = 46; // metres the beads can fly. From further away they only show up at the last door

/* distance along a closed line of floor points, and the way back */
function measure(points) {
  const total = [0];
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]];
    total.push(total[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = total.at(-1);
  const at = (d) => {
    d = ((d % length) + length) % length;
    let i = 0;
    while (total[i + 1] < d) i++;
    const k = (d - total[i]) / (total[i + 1] - total[i]);
    const [a, b] = [points[i], points[(i + 1) % points.length]];
    return [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
  };
  /* where on the line you are nearest to a point */
  const nearest = (x, z) => {
    let best = Infinity;
    let where = 0;
    for (let i = 0; i < points.length; i++) {
      const [a, b] = [points[i], points[(i + 1) % points.length]];
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const k = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz));
      const far = Math.hypot(a[0] + dx * k - x, a[1] + dz * k - z);
      if (far < best) [best, where] = [far, total[i] + k * (total[i + 1] - total[i])];
    }
    return where;
  };
  return { length, at, nearest };
}

/* a smooth curve through the points, walked at an even pace */
function curveThrough(points) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  curve.arcLengthDivisions = 400;
  return curve;
}

const turnTo = (from, to) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)); // the short way round
const yawPitch = (from, to) => {
  const [x, y, z] = [to.x - from.x, to.y - from.y, to.z - from.z];
  return [Math.atan2(-x, -z), Math.atan2(y, Math.hypot(x, z))];
};

export function createRide(loop, rooms) {
  const line = measure(loop);
  const count = rooms.length;
  const stops = rooms.map((room) => {
    const eye = vec3(...room.camera);
    const [yaw, pitch] = yawPitch(eye, vec3(...room.look));
    return { eye, yaw, pitch, fov: room.fov, on: line.nearest(...(room.via ?? [eye.x, eye.z])) };
  });

  /* one table per leg: x, y, z, yaw, pitch, angle of view. The last leg leads back to the first room */
  const legs = stops.map((a, i) => {
    const b = stops[(i + 1) % count];
    const long = (b.on - a.on + line.length) % line.length;
    const points = [a.eye.clone()];
    const free = rooms[i].leave ?? 3; // metres before the camera joins the line
    const join = rooms[(i + 1) % count].arrive ?? 3; // and before it leaves it again
    const n = Math.max(1, Math.round((long - free - join) / 1.6));
    for (let k = 0; k <= n; k++) {
      const [x, z] = line.at(a.on + free + ((long - free - join) * k) / n);
      points.push(vec3(x, EYE, z));
    }
    points.push(b.eye.clone());
    const curve = curveThrough(points);
    const spots = Array.from({ length: STEPS + 1 }, (_, k) => curve.getPointAt(k / STEPS));

    /* look at the sculpture you leave, then where you are going, then at the next one */
    const total = curve.getLength();
    const ahead = 3.4 / total;
    const yaws = [];
    const pitches = [];
    let last = a.yaw;
    spots.forEach((spot, k) => {
      const s = k / STEPS;
      const [way, dip] = yawPitch(
        spot,
        s + ahead < 1 ? curve.getPointAt(s + ahead) : spot.clone().add(curve.getTangentAt(1)),
      );
      const [toA, upA] = yawPitch(spot, vec3(...rooms[i].look));
      const [toB, upB] = yawPitch(spot, vec3(...rooms[(i + 1) % count].look));
      const leaving = smooth(0.03, rooms[i].let ?? 0.26, s);
      const coming = smooth(rooms[(i + 1) % count].see ?? 0.66, 0.97, s);
      const forward = lerp(turnTo(last, toA), turnTo(turnTo(last, toA), way), leaving);
      const yaw = lerp(forward, turnTo(forward, toB), coming);
      yaws.push((last = turnTo(last, yaw)));
      pitches.push(lerp(lerp(upA, dip * 0.4, leaving), upB, coming));
    });
    yaws[0] = a.yaw;
    yaws[STEPS] = turnTo(yaws[STEPS], b.yaw);
    pitches[0] = a.pitch;
    pitches[STEPS] = b.pitch;
    /* round off every quick turn of the head. The two ends stay where they are */
    for (const row of [yaws, pitches]) {
      for (let pass = 0; pass < 700; pass++) {
        let before = row[0];
        for (let k = 1; k < STEPS; k++) {
          const now = row[k];
          row[k] = (before + row[k + 1] + now * 2) / 4;
          before = now;
        }
      }
    }
    return {
      length: total,
      table: spots.map((p, k) => [
        p.x,
        p.y,
        p.z,
        yaws[k],
        pitches[k],
        lerp(a.fov, b.fov, smooth(0, 1, k / STEPS)),
      ]),
    };
  });

  const out = { eye: vec3(), yaw: 0, pitch: 0, fov: 42 };
  return {
    line,
    legs,
    /* position: 2.5 is halfway from the third to the fourth stop, and the last leg ends where the first begins */
    at(position) {
      const p = clamp(position, 0, count - 1e-6);
      const { table } = legs[Math.floor(p)];
      const x = smooth(0, 1, p % 1) * STEPS;
      const i = Math.min(STEPS - 1, Math.floor(x));
      const [a, b, k] = [table[i], table[i + 1], x - i];
      out.eye.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
      out.yaw = lerp(a[3], b[3], k);
      out.pitch = lerp(a[4], b[4], k);
      out.fov = lerp(a[5], b[5], k);
      return out;
    },
    /* the position on a leg from which on something is true of the spot on the floor */
    crossing(leg, test) {
      const { table } = legs[leg];
      const k = table.findIndex(([x, , z]) => test(x, z)) / STEPS;
      return leg + 0.5 - Math.sin(Math.asin(clamp(1 - 2 * k, -1, 1)) / 3);
    },
    /* the position on the ride that is nearest to a spot on the floor */
    nearest(x, z) {
      let best = Infinity;
      let where = 0;
      legs.forEach(({ table }, leg) =>
        table.forEach(([px, , pz], k) => {
          const far = Math.hypot(px - x, pz - z);
          if (far < best) [best, where] = [far, [leg, k / STEPS]];
        }),
      );
      /* undo the easing: smooth(0, 1, t) = k */
      const [leg, k] = where;
      const t = 0.5 - Math.sin(Math.asin(clamp(1 - 2 * k, -1, 1)) / 3);
      return leg + t;
    },

    /* the way of the beads from one stage to another, along the same line. stops: number of points to describe it with */
    flight(from, to, stops) {
      const [a, b] = [rooms[from].stage, rooms[to].stage];
      const [ua, ub] = [line.nearest(a[0], a[2]), line.nearest(b[0], b[2])];
      const ahead = (ub - ua + line.length) % line.length;
      const sign = ahead < line.length / 2 ? 1 : -1; // the shorter way round
      const way = sign > 0 ? ahead : line.length - ahead;
      const jump = way > REACH;
      const first = jump ? ub - sign * 17 : ua + sign * 3.4;
      const long = jump ? 17 - 3.4 : Math.max(1, way - 6.8);
      const points = jump ? [] : [vec3(a[0], a[1] + 3.2, a[2])];
      const n = Math.max(2, Math.round(long / 1.5));
      for (let k = 0; k <= n; k++) {
        const [x, z] = line.at(first + (sign * long * k) / n);
        points.push(vec3(x, 2.15, z));
      }
      points.push(vec3(b[0], b[1] + 3.2, b[2]));
      const curve = curveThrough(points);
      const total = curve.getLength();
      return {
        points: Array.from({ length: stops }, (_, k) => curve.getPointAt(k / (stops - 1))),
        seconds: clamp(0.75 + total / 17, 1.2, 3.2),
        length: total,
        jump,
      };
    },
  };
}
