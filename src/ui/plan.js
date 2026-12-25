// The floor plan as a drawing. It is a B2 press sheet at 1:100: one unit is a metre, x runs east and y runs south.
// The index, the mini map and the readme all use it.

/* the space you can walk in, room by room, and where its name goes */
export const ROOMS = [
  { id: 'start', name: 'Start', label: [-10.7, -8.5], shape: 'M-11.5-9.7H11.5V14.1H-6.9L-11.5 9.5Z' },
  {
    id: 'about',
    name: 'About',
    label: [-34.6, 12.4],
    shape: 'M-15.05 2.2A8.55 8.55 0 1 1-32.15 2.2A8.55 8.55 0 1 1-15.05 2.2Z',
  },
  { id: 'nyaya-setu', name: 'Nyaya Setu', label: [-34.6, -22.1], shape: 'M-35.35-23.3H-12.1V-10.3H-35.35Z' },
  { id: 'munimji', name: 'Munimji', label: [-10.8, -22.1], shape: 'M-11.5-23.3H11.5V-10.3H-11.5Z' },
  { id: 'will-it-sink', name: 'Will It Sink', label: [20.4, -20.6], shape: 'M12.1-23.3H35.35V-10.3H12.1Z' },
  {
    id: 'line',
    name: 'Drying line',
    label: [12.9, -8.6],
    shape: 'M12.1-9.7H30.6L29.85-7.5A23 23 0 0 1 29.85 11.9L35.35 14.4H12.1Z',
  },
  { id: 'parknear', name: 'ParkNear', label: [12.9, 15.7], shape: 'M12.1 14.4H35.35V26.7H12.1Z' },
  { id: 'open-source', name: 'Open source', label: [-10.7, 26], shape: 'M-11.5 14.7H11.5V26.7H-11.5Z' },
  {
    id: 'contact',
    name: 'Contact',
    label: [-20.2, 26],
    shape: 'M-12.1 14.7V26.7H-24.6A5.55 5.8 0 0 1-24.6 14.9V14.7Z',
  },
];

/* doorways and passages between them */
const WAYS =
  'M-15.6.2H-11.2V4.2H-15.6Z M-35.35-9.7H-25.9V-5.9L-29.4-3.6-31.6-2.9H-35.35Z M-32.4-10.6H-28.6V-9.4H-32.4Z ' +
  'M-12.4-18.6H-11.2V-13H-12.4Z M11.2-20.2H12.4V-13.4H11.2Z M25.8-10.6H30.4V-9.4H25.8Z M11.2-4.4H12.4V9.6H11.2Z ' +
  'M11.2 17.1H12.4V24.3H11.2Z M-12.4 17.4H-11.2V24H-12.4Z M-17.75 13.9H-13.35V15H-17.75Z ' +
  'M-19.3 10.2H-11.8L-11 10.4-7.8 13.6-7.4 14.1H-19.3Z';

/* what makes each room its own: lines and solids */
const fan = Array.from(
  { length: 8 },
  (_, i) => `M${(-10.95 + i * 2.9).toFixed(2)}-23.3L${(-8.6 + i * 2.15).toFixed(2)}-10.3`,
).join('');
const dots = [];
for (let i = -4; i < 5; i++) {
  for (let j = -4; j < 5; j++) {
    const [c, s] = [Math.cos(0.2967), Math.sin(0.2967)];
    const [u, v] = [i * 3.9, j * 3.9];
    const [x, y] = [24.4 + u * c + v * s, 20.3 - u * s + v * c];
    const ring = Math.max(Math.abs(i), Math.abs(j));
    if (ring && !(ring === 1 && Math.abs(i) !== Math.abs(j)) && x > 12.9 && x < 34.6 && y > 15.2 && y < 26)
      dots.push([x, y]);
  }
}
const posters = Array.from({ length: 5 }, (_, i) => {
  const a = ((i - 2) * 8.6 * Math.PI) / 180;
  return `<rect x="-.09" y="-1.25" width=".18" height="2.5" transform="translate(${(9 + 22.1 * Math.cos(a)).toFixed(2)} ${(2.2 + 22.1 * Math.sin(a)).toFixed(2)}) rotate(${((a * 180) / Math.PI).toFixed(1)})"/>`;
}).join('');
const city = Array.from({ length: 53 }, (_, i) => {
  const a = ((16 + (i * 328) / 52) * Math.PI) / 180;
  return `M${(-23.6 + 3.9 * Math.cos(a)).toFixed(2)} ${(2.2 + 3.9 * Math.sin(a)).toFixed(2)}L${(-23.6 + 6.5 * Math.cos(a)).toFixed(2)} ${(2.2 + 6.5 * Math.sin(a)).toFixed(2)}`;
}).join('');

const MARKS = {
  start: `<path class="line" d="M-3.45-3.45H3.45V3.45H-3.45Z"/><circle class="solid" cx="5" cy="-2.9" r=".75"/><path class="line" d="M5-2.9L3.3-1.2 1.9-1.7"/>`,
  about: `<path class="fine" d="${city}"/><circle class="line" cx="-23.6" cy="2.2" r="3.45"/>`,
  'nyaya-setu': `<g class="solid" transform="rotate(-8.72 -23.5 -14.75)"><path d="M-33.74-17.45h5.4v5.4h-5.4ZM-18.66-17.45h5.4v5.4h-5.4ZM-28.4-15.9h9.8v2.3h-9.8Z"/></g><path class="fine" d="M-26-18.7h4.2M-23.9-20.8v4.2"/>`,
  munimji: `<path class="bold" d="${fan}"/><path class="line" d="M-2.85-20.05H4.05V-13.15H-2.85Z"/>`,
  'will-it-sink':
    '<path class="line" d="M14.3-22.9H34.7V-12.2H14.3ZM16.1-22.5H34.1V-13.1H16.1ZM17.9-22.1H33.5V-14H17.9ZM19.7-21.7H32.9V-14.9H19.7Z"/>',
  line: `<g class="solid">${posters}</g><path class="fine" d="M29.2-6.79A22.1 22.1 0 0 1 29.2 11.19"/>`,
  parknear: `<g class="solid">${dots.map(([x, y]) => `<rect x="-.4" y="-.4" width=".8" height=".8" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(-17)"/>`).join('')}</g><path class="line" transform="translate(24.4 20.3) rotate(-17)" d="M-3.45-3.45H3.45V3.45H-3.45Z"/>`,
  'open-source':
    '<path class="bold" d="M4.3 18.2L8.6 20.7 4.3 23.2M-4.3 18.2L-8.6 20.7-4.3 23.2"/><path class="line" d="M-3.45 17.25H3.45V24.15H-3.45Z"/>',
  contact: '<path class="line" d="M-27.45 17.25H-20.55V24.15H-27.45Z"/>',
};

/* a closed curve through points, as cubic Beziers */
export function curve(points) {
  const n = points.length;
  let d = `M${points[0].join(' ')}`;
  for (let i = 0; i < n; i++) {
    const [p, a, b, q] = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n]);
    const one = a.map((v, k) => (v + (b[k] - p[k]) / 6).toFixed(2));
    const two = b.map((v, k) => (v - (q[k] - a[k]) / 6).toFixed(2));
    d += `C${one.join(' ')} ${two.join(' ')} ${b.join(' ')}`;
  }
  return d;
}

export const names = ROOMS.map(
  ({ label: [x, y], name }, i) => `<text x="${x}" y="${y}">0${i + 1} ${name}</text>`,
).join('');

/* inks: colour of each room by id. loop: points of the way through all rooms */
export function drawPlan({ inks, loop, extra = '' }) {
  const rooms = ROOMS.map(
    ({ id, shape }) =>
      `<g class="room" data-room="${id}" style="--ink:${inks[id]}"><path class="space" d="${shape}"/>${MARKS[id]}</g>`,
  ).join('');
  return (
    `<path class="mass" d="M-35.95-23.9H35.95V27.3H-35.95Z"/><path class="way" d="${WAYS}"/>${rooms}` +
    `<path class="loop" d="${curve(loop)}"/>${extra}`
  );
}
