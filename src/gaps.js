// A gap that is too narrow for him is closed, up to the lower one of the two things beside it. Nobody fits in there, and
// whoever comes from above would get stuck between them, or be pushed into the wall.

const HIGH = 4; // metres. Nobody gets up there

/* boxes: as in floor.json. wide: metres that he needs. Only between things that stand parallel to the outer walls */
export function withoutGaps(boxes, wide) {
  const straight = [];
  for (const [x, z, a, b, low, high, turn, , , , , , solid] of boxes) {
    const across = Math.abs(Math.sin(turn));
    if (solid !== 1 || low > HIGH || (across > 0.02 && across < 0.98)) continue;
    const [hx, hz] = across > 0.5 ? [b, a] : [a, b];
    straight.push({ x: [x - hx, x + hx], z: [z - hz, z + hz], y: [low, high] });
  }
  straight.sort((p, q) => p.x[0] - q.x[0]);

  /* what two ranges have in common. The wrong way round it is the gap between them */
  const both = (p, q) => [Math.max(p[0], q[0]), Math.min(p[1], q[1])];
  const long = ([from, to]) => to - from;
  const filled = [];
  straight.forEach((p, i) => {
    for (let k = i + 1; k < straight.length && straight[k].x[0] < p.x[1] + wide; k++) {
      const q = straight[k];
      const [x, z, y] = [both(p.x, q.x), both(p.z, q.z), both(p.y, q.y)];
      if (long(y) < 0.1) continue;
      for (const [gap, along] of [
        [x, z],
        [z, x],
      ]) {
        if (long(along) < 0.05 || long(gap) > -0.01 || long(gap) <= -wide) continue;
        const middle = ([from, to]) => (from + to) / 2;
        const half = (range) => Math.abs(long(range)) / 2;
        filled.push([middle(x), middle(z), half(x), half(z), ...y, 0, 0, 0, 0, 0, 0, 1]);
      }
    }
  });
  return [...boxes, ...filled];
}
