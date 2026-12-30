// The ways of the beads: from wherever they are to any room, always the shortest one through the doors.
import * as THREE from 'three';
import { exits } from './exits.js';
import { clamp, lerp, smooth, vec3 } from './scene/shared.js';
import { createSight } from './sight.js';

export const STOPS = 16; // points that describe a way. The simulation draws the same curve through them
export const MIDDLE = 3.2; // metres: the middle of a sculpture above its stage
const HIGH = 2.15; // metres above the floor: how high they fly
const WIDE = 0.55; // and how much room they need on either side
const NEAR = 24; // metres between two spots that can be neighbours
const REACH = 45; // metres they fly at the most. From further away they join on the way
const LAST = 11; // metres before the sculpture: the stretch that you always see

export function createFlights({ loop, boxes }, rooms) {
  /* only what stands in their way at that height */
  const sees = createSight(boxes.filter(([, , , , low, high]) => low < HIGH + 0.8 && high > HIGH - 1));
  const free = ([ax, az], [bx, bz]) => {
    const long = Math.hypot(bx - ax, bz - az) || 1;
    const [sx, sz] = [(-(bz - az) / long) * WIDE, ((bx - ax) / long) * WIDE];
    return [0, 1, -1].every((k) =>
      sees({ x: ax + sx * k, y: HIGH, z: az + sz * k }, { x: bx + sx * k, y: HIGH, z: bz + sz * k }),
    );
  };

  /* spots all over the floor: along the ride, and in front of every door. links: which ones are a straight line apart */
  const spots = [
    ...loop,
    ...exits.map(({ at, wide }) => {
      const [x, , z] = at(wide / 2, 0, 1);
      return [x, z];
    }),
  ];
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const around = (place) =>
    spots.map((spot, i) => [i, far(place, spot)]).filter(([i, d]) => d < NEAR && free(place, spots[i]));
  const links = spots.map(() => []);
  spots.forEach((spot, i) => {
    for (let k = 0; k < i; k++) {
      const metres = far(spot, spots[k]);
      if (metres > NEAR || !free(spot, spots[k])) continue;
      links[i].push([k, metres]);
      links[k].push([i, metres]);
    }
  });

  /* the corners of the shortest way from one place to another */
  function shortest(from, to) {
    if (far(from, to) < NEAR && free(from, to)) return [from, to];
    const metres = spots.map(() => Infinity);
    const before = spots.map(() => -1);
    const end = new Map(around(to));
    const open = new Map(around(from));
    open.forEach((d, i) => (metres[i] = d));
    let [least, last] = [Infinity, -1];
    while (open.size) {
      const [i, d] = [...open].reduce((a, b) => (b[1] < a[1] ? b : a));
      open.delete(i);
      if (d >= least) break;
      if (end.has(i) && d + end.get(i) < least) [least, last] = [d + end.get(i), i];
      for (const [k, step] of links[i]) {
        if (d + step >= metres[k]) continue;
        metres[k] = d + step;
        before[k] = i;
        open.set(k, metres[k]);
      }
    }
    const way = [to];
    for (let i = last; i >= 0; i = before[i]) way.unshift(spots[i]);
    return [from, ...way];
  }

  /* the same way without sharp corners */
  function curve(from, to) {
    const corners = shortest([from.x, from.z], [to.x, to.z]);
    const points = [from.clone()];
    corners.slice(1).forEach(([x, z], i) => {
      const [x0, z0] = corners[i];
      const n = Math.max(1, Math.round(Math.hypot(x - x0, z - z0) / 1.5));
      for (let k = 1; k <= n; k++) points.push(vec3(lerp(x0, x, k / n), HIGH, lerp(z0, z, k / n)));
    });
    points[points.length - 1] = to.clone();
    for (let pass = 0; pass < 3; pass++) {
      const old = points.map((p) => p.clone());
      for (let i = 1; i < points.length - 1; i++)
        points[i]
          .multiplyScalar(2)
          .add(old[i - 1])
          .add(old[i + 1])
          .multiplyScalar(1 / 4);
    }
    const line = new THREE.CatmullRomCurve3(points, false, 'centripetal');
    line.arcLengthDivisions = 200;
    return line;
  }

  /*
    from   where they are now
    to     the room they are wanted in
    hurry  0: at leisure, ahead of someone who rides. 1: you are there already
    seen   whether you can see something: its middle, and metres to its edge
    dark   nobody sees them leave, because the picture is black
    Beads that nobody sees leave come in from just around the corner.
  */
  return function flight(from, to, { hurry = 0, seen = () => true, dark = false } = {}) {
    const [x, y, z] = rooms[to].stage;
    const line = curve(from, vec3(x, y + MIDDLE, z));
    const whole = line.getLength();
    let start = Math.max(0, whole - REACH);
    if (whole > LAST + 3 && (dark || !seen(from, 2.5))) {
      for (let d = whole - LAST; d > start; d -= 1) {
        if (seen(line.getPointAt(d / whole), 1)) continue;
        start = d;
        break;
      }
    }
    const length = whole - start;
    return {
      points: Array.from({ length: STOPS }, (_, k) =>
        line.getPointAt(clamp((start + (length * k) / (STOPS - 1)) / whole)),
      ),
      length,
      jump: start > 0,
      hurry,
      seconds: lerp(clamp(0.75 + length / 17, 1.2, 3.2), clamp(0.3 + length / 32, 0.55, 1.5), hurry),
      spread: lerp(1, 0.4, hurry), // how long it takes until the last one sets off
    };
  };
}

/* where on the way they are. x: from 0 to 1 */
export function along(points, x, target) {
  const s = smooth(0, 1, x) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(s));
  return target.lerpVectors(points[i], points[i + 1], s - i);
}
