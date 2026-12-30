// Whether you can see one place from another, or whether something of the building is in between, and how far you get.

/* boxes: as in floor.json, so the middle, half the width and depth, bottom, top, and turn */
export function createSight(boxes) {
  const all = boxes.map(([x, z, wide, deep, y0, y1, yaw]) => ({
    ...{ x, z, wide, deep, y0, y1 },
    c: Math.cos(yaw),
    s: Math.sin(yaw),
  }));
  let near = all;

  /* the part of a line that lies between two parallel planes, cut down further and further. From 0 to 1 */
  let [first, last] = [0, 1];
  function cut(from, way, low, high) {
    if (Math.abs(way) < 1e-9) {
      if (from <= low || from >= high) last = -1;
      return;
    }
    const [a, b] = [(low - from) / way, (high - from) / way];
    first = Math.max(first, a < b ? a : b);
    last = Math.min(last, a < b ? b : a);
  }

  /* how much of the way from one place to another is free: 1 for all of it */
  function reach(from, to) {
    let free = 1;
    for (let i = 0; i < near.length; i++) {
      const b = near[i];
      const [dx, dz, ex, ez] = [from.x - b.x, from.z - b.z, to.x - from.x, to.z - from.z];
      first = 0;
      last = free;
      cut(dx * b.c - dz * b.s, ex * b.c - ez * b.s, -b.wide, b.wide);
      if (first >= last) continue;
      cut(dx * b.s + dz * b.c, ex * b.s + ez * b.c, -b.deep, b.deep);
      if (first >= last) continue;
      cut(from.y, to.y - from.y, b.y0, b.y1);
      if (first < last) free = first;
    }
    return free;
  }

  const sees = (from, to) => reach(from, to) === 1;
  sees.reach = reach;
  /* move a place away from whatever is closer to it than some gap, in metres */
  sees.clear = (at, gap) => {
    for (let round = 0; round < 3; round++) {
      let free = true;
      for (const b of near) {
        const [dx, dz] = [at.x - b.x, at.z - b.z];
        const here = [dx * b.c - dz * b.s, at.y - (b.y0 + b.y1) / 2, dx * b.s + dz * b.c];
        const half = [b.wide, (b.y1 - b.y0) / 2, b.deep];
        let out = here.map((v, i) => Math.sign(v) * Math.max(0, Math.abs(v) - half[i]));
        let far = Math.hypot(...out);
        if (far >= gap) continue;
        let push = gap - far;
        if (far < 1e-6) {
          /* in it: leave by the nearest side */
          const deep = here.map((v, i) => half[i] - Math.abs(v));
          const side = deep.indexOf(Math.min(...deep));
          out = here.map((v, i) => (i === side ? Math.sign(v) || 1 : 0));
          far = 1;
          push = deep[side] + gap;
        }
        const [u, y, w] = out.map((v) => (v / far) * push);
        at.x += u * b.c + w * b.s;
        at.y += y;
        at.z += -u * b.s + w * b.c;
        free = false;
      }
      if (free) return;
    }
  };
  /* from now on only count what is this close to a place. It saves a lot of time */
  sees.only = (x, z, metres) => {
    near = all.filter((b) => Math.hypot(b.x - x, b.z - z) < metres + Math.hypot(b.wide, b.deep));
  };
  return sees;
}
