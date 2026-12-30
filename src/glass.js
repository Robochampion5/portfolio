// There is glass in the windows: you can look through them, but nobody gets out that way, and neither does the camera.

const OPEN = 0.3; // metres: smaller gaps are joints, not windows
const WALL = 0.2; // half of the thickness, at least

/* boxes: as in floor.json. A window is a gap between two of them that stand on the same spot, one above the other */
export function withGlass(boxes) {
  const spots = new Map();
  for (const box of boxes) {
    const [x, z, wide, deep, , , turn] = box;
    if (Math.min(wide, deep) < WALL) continue;
    const spot = [x, z, wide, deep, turn].join();
    if (!spots.has(spot)) spots.set(spot, []);
    spots.get(spot).push(box);
  }
  const panes = [];
  for (const walls of spots.values()) {
    walls.sort((a, b) => a[4] - b[4]);
    walls.slice(1).forEach((above, i) => {
      const [bottom, top] = [walls[i][5], above[4]];
      if (top - bottom > OPEN) panes.push([...above.slice(0, 4), bottom, top, ...above.slice(6)]);
    });
  }
  return [...boxes, ...panes];
}
