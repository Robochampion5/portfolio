// Whether you can see one place from another, or whether something of the building is in between.

/* boxes: as in floor.json, so the middle, half the width and depth, bottom, top, and turn */
export function createSight(boxes) {
  const all = boxes.map(([x, z, wide, deep, y0, y1, yaw]) => ({
    ...{ x, z, wide, deep, y0, y1 },
    c: Math.cos(yaw),
    s: Math.sin(yaw),
  }));

  /* the part of the line, from 0 to 1, that lies between two parallel planes */
  const part = (from, way, low, high) => {
    if (Math.abs(way) < 1e-9) return from > low && from < high ? [-Infinity, Infinity] : [1, 0];
    const [a, b] = [(low - from) / way, (high - from) / way];
    return a < b ? [a, b] : [b, a];
  };

  return (from, to) =>
    all.every(({ x, z, wide, deep, y0, y1, c, s }) => {
      const [dx, dz, ex, ez] = [from.x - x, from.z - z, to.x - from.x, to.z - from.z];
      const [a, b, d] = [
        part(dx * c - dz * s, ex * c - ez * s, -wide, wide),
        part(dx * s + dz * c, ex * s + ez * c, -deep, deep),
        part(from.y, to.y - from.y, y0, y1),
      ];
      return Math.max(a[0], b[0], d[0], 0) >= Math.min(a[1], b[1], d[1], 1);
    });
}
