// What the character is made of: blocks with round edges, discs and ropes, all in metres. y is up, z is the front.
import * as THREE from 'three';

const { PI, sin, cos, tan, min, max, abs, hypot, round } = Math;
const clamp = (v, a, b) => max(a, min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;

/* corners on the same spot share a normal, so edges look round and faces stay flat */
function smoothNormals(g) {
  const p = g.attributes.position.array;
  const at = new Map();
  const sum = [];
  const ids = new Int32Array(p.length / 3);
  for (let i = 0; i < ids.length; i++) {
    const key = [0, 1, 2].map((k) => round(p[i * 3 + k] * 2e4)).join();
    if (!at.has(key)) {
      at.set(key, sum.length);
      sum.push([0, 0, 0]);
    }
    ids[i] = at.get(key);
  }
  const index = g.index.array;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const k of [index[i], index[i + 1], index[i + 2]])
      for (let d = 0; d < 3; d++) sum[ids[k]][d] += n[d];
  }
  const out = new Float32Array(p.length);
  for (let i = 0; i < ids.length; i++) {
    const [x, y, z] = sum[ids[i]];
    const long = hypot(x, y, z) || 1;
    out.set([x / long, y / long, z / long], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

/*
  A block with round edges.
    r         radius of the edges, and n: how many facets make them round
    cell      metres between two points on its faces, for soft shadows and for bulging
    top, low  how much narrower it is above and below: [x, z]
    puff      how much it bulges, as if it were filled
    lean      how far its top is moved to the side: [x, z]
*/
export function block(
  w,
  h,
  d,
  { r = 0.03, n = 2, cell = 0.05, most = 6, top = [1, 1], low = [1, 1], puff = 0, lean = [0, 0] } = {},
) {
  const size = [w, h, d];
  r = min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const inner = size.map((s) => s / 2 - r);
  const steps = (axis) => {
    const out = [];
    const cells = round(clamp(size[axis] / cell, 1, most));
    for (let k = n; k > 0; k--) out.push(-inner[axis] - r * tan((k / n) * (PI / 4)));
    for (let k = 0; k <= cells; k++) out.push(lerp(-inner[axis], inner[axis], k / cells));
    for (let k = 1; k <= n; k++) out.push(inner[axis] + r * tan((k / n) * (PI / 4)));
    return out;
  };
  const position = [];
  const index = [];
  for (let axis = 0; axis < 3; axis++) {
    for (const side of [1, -1]) {
      const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
      const [across, up] = [steps(a), steps(b)];
      const first = position.length / 3;
      for (const q of up) {
        for (const p of across) {
          const at = [0, 0, 0];
          at[axis] = (side * size[axis]) / 2;
          at[a] = p;
          at[b] = q;
          /* the nearest point of the inner box, and from there out by the radius */
          const near = at.map((v, i) => clamp(v, -inner[i], inner[i]));
          const out = at.map((v, i) => v - near[i]);
          const long = hypot(...out) || 1;
          const o = near.map((v, i) => v + (out[i] / long) * r);
          if (puff) {
            const s = o.map((v, i) => (2 * v) / size[i]);
            const f = (i, j) => 1 + puff * (1 - s[i] ** 2) * (1 - s[j] ** 2);
            const grow = [f(1, 2), f(0, 2), f(0, 1)];
            grow.forEach((k, i) => (o[i] *= k));
          }
          const k = o[1] / h + 0.5;
          o[0] = o[0] * lerp(low[0], top[0], k) + lean[0] * k;
          o[2] = o[2] * lerp(low[1], top[1], k) + lean[1] * k;
          position.push(...o);
        }
      }
      const wide = across.length;
      for (let j = 0; j < up.length - 1; j++) {
        for (let i = 0; i < wide - 1; i++) {
          const p = first + j * wide + i;
          const [q, s, t] = [p + 1, p + wide, p + wide + 1];
          if (side > 0) index.push(p, q, t, p, t, s);
          else index.push(p, t, q, p, s, t);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.userData.box = true;
  return smoothNormals(g);
}

/* a round thing with soft edges: a disc, a can, a button. It stands on y */
export function disc(radius, h, { r = 0.01, around = 28, hole = 0, turns = 3 } = {}) {
  const points = [];
  r = min(r, h / 2 - 1e-4, radius - hole - 1e-4);
  const inside = hole || 1e-4;
  const flat = inside + (radius - r - inside) * 0.97;
  points.push([inside, -h / 2], [flat, -h / 2]);
  for (let k = 0; k <= turns; k++) {
    const a = (k / turns) * (PI / 2);
    points.push([radius - r + r * sin(a), -h / 2 + r - r * cos(a)]);
  }
  for (let k = 0; k <= turns; k++) {
    const a = (k / turns) * (PI / 2);
    points.push([radius - r + r * cos(a), h / 2 - r + r * sin(a)]);
  }
  points.push([flat, h / 2], [inside, h / 2]);
  if (hole) points.push([inside, -h / 2]);
  const g = new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(x, y)),
    around,
  );
  g.userData.box = true;
  g.userData.round = true;
  return g;
}

/* a rope through these points */
export const rope = (points, r, { n = 32, around = 8, closed = false } = {}) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
      closed,
      'catmullrom',
      0.5,
    ),
    n,
    r,
    around,
    closed,
  );

/*
  Cloth around rounded rectangles that stand one behind the other.
    rings   for each of them: z, the height of its middle, half its width, half its height, and the radius of its corners
    inside  whether it is the side that you see from inside. Otherwise it is closed at the back
*/
export function shell(rings, { inside = false, n = 5, cells = 4 } = {}) {
  const position = [];
  for (const [z, middle, wide, high, r] of rings) {
    const corners = [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ].map(([x, y], k) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const a = (k + i / n) * (PI / 2);
        return [x * (wide - r) + cos(a) * r, middle + y * (high - r) + sin(a) * r, z];
      }),
    );
    corners.forEach((corner, k) => {
      const [a, b] = [corner[n], corners[(k + 1) % 4][0]];
      position.push(...corner);
      for (let i = 1; i < cells; i++) position.push(a.map((v, d) => lerp(v, b[d], i / cells)));
    });
  }
  const around = position.length / rings.length;
  const index = [];
  const face = (a, b, c) => index.push(...(inside ? [a, c, b] : [a, b, c]));
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < around; i++) {
      const [a, b] = [k * around + i, k * around + ((i + 1) % around)];
      face(a, a + around, b);
      face(b, a + around, b + around);
    }
  }
  if (!inside) {
    const [z, middle] = rings.at(-1);
    const first = position.length - around;
    position.push([0, middle, z - 0.004]);
    for (let i = 0; i < around; i++) face(first + around, first + ((i + 1) % around), first + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position.flat(), 3));
  g.setIndex(index);
  return smoothNormals(g);
}

/*
  The soft dark places between the parts: light from all sides, stopped by the blocks around.
    parts  meshes, with their matrixWorld up to date
    reach  metres after which nothing is in the way any more
  Returns a list of how much light gets to every point, from 0 to 1, for each part.
*/
export function softShadows(parts, { reach = 0.2, rays = 64, power = 1.15 } = {}) {
  const boxes = parts
    .filter((m) => m.geometry.userData.box && !m.userData.thin)
    .map((m) => {
      m.geometry.computeBoundingBox();
      const { min: a, max: b } = m.geometry.boundingBox;
      const middle = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
      const half = new THREE.Vector3()
        .subVectors(b, a)
        .multiplyScalar(0.47 * (m.geometry.userData.round ? 0.8 : 1));
      return {
        m,
        inverse: m.matrixWorld.clone().invert().elements,
        middle: middle.toArray(),
        half: half.toArray(),
        at: middle.clone().applyMatrix4(m.matrixWorld),
        radius: half.length() * m.matrixWorld.getMaxScaleOnAxis(),
      };
    });
  const ways = Array.from({ length: rays }, (_, i) => {
    const k = (i + 0.5) / rays;
    const angle = i * 2.39996;
    return [Math.sqrt(k) * cos(angle), Math.sqrt(k) * sin(angle), Math.sqrt(1 - k)];
  });
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const turn = new THREE.Matrix3();

  function open(near) {
    const t = abs(n.y) < 0.9 ? [n.z, 0, -n.x] : [0, -n.z, n.y];
    const long = hypot(...t);
    const [tx, ty, tz] = t.map((q) => q / long);
    const [bx, by, bz] = [n.y * tz - n.z * ty, n.z * tx - n.x * tz, n.x * ty - n.y * tx];
    const o = [v.x + n.x * 0.002, v.y + n.y * 0.002, v.z + n.z * 0.002];
    let dark = 0;
    for (const [a, b, c] of ways) {
      const d = [tx * a + bx * b + n.x * c, ty * a + by * b + n.y * c, tz * a + bz * b + n.z * c];
      let first = reach;
      for (const { inverse: e, middle, half } of near) {
        let [from, to] = [0, first];
        for (let k = 0; k < 3 && from <= to; k++) {
          const start = e[k] * o[0] + e[4 + k] * o[1] + e[8 + k] * o[2] + e[12 + k] - middle[k];
          const go = e[k] * d[0] + e[4 + k] * d[1] + e[8 + k] * d[2] || 1e-9;
          const [p, q] = [(-half[k] - start) / go, (half[k] - start) / go];
          from = max(from, min(p, q));
          to = min(to, max(p, q));
        }
        if (from <= to && from < first) first = from;
      }
      dark += 1 - (first / reach) ** 0.8;
    }
    return max(0.16, 1 - dark / rays) ** power;
  }

  return parts.map((m) => {
    const { position, normal } = m.geometry.attributes;
    const out = new Float32Array(position.count).fill(1);
    if (m.userData.bare) return out;
    turn.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(m.matrixWorld);
      n.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      const near = boxes.filter((b) => b.m !== m && b.at.distanceTo(v) < b.radius + reach);
      if (near.length) out[i] = open(near);
    }
    return out;
  });
}
