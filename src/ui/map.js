// The floor plan: a small one in the header, a mini map while you walk, and a large one that is the index.
import { rooms } from '../rooms.js';
import { drawPlan, names } from './plan.js';

const BOX = [-36.4, -24.35, 72.8, 52.1]; // the drawing, in metres
const $ = (query) => document.querySelector(query);

/* where a spot on the floor is on the drawing, as a share from 0 to 1 */
const across = (x) => (x - BOX[0]) / BOX[2];
const down = (z) => (z - BOX[1]) / BOX[3];

function sheet(loop, extra) {
  const inks = Object.fromEntries(rooms.map(({ id, ink }) => [id, ink]));
  return `<svg viewBox="${BOX.join(' ')}" aria-hidden="true">${drawPlan({ inks, loop, extra })}</svg>`;
}

/* a drawing with a marker on top. The marker is its own layer, so moving it costs nothing */
function plan(el, drawing) {
  el.insertAdjacentHTML('afterbegin', drawing);
  const you = document.createElement('i');
  you.className = 'you';
  el.append(you);
  const spaces = new Map([...el.querySelectorAll('.room')].map((room) => [room.dataset.room, room]));
  let size = null;
  let lit = null;
  new ResizeObserver(() => (size = null)).observe(el);
  return {
    spaces,
    mark(x, z, yaw, id) {
      size ??= [el.clientWidth, el.clientHeight];
      you.style.transform = `translate(${(across(x) * size[0]).toFixed(1)}px, ${(down(z) * size[1]).toFixed(1)}px) rotate(${(-yaw).toFixed(3)}rad)`;
      if (id === lit) return;
      spaces.get(lit)?.classList.remove('here');
      spaces.get((lit = id))?.classList.add('here');
    },
  };
}

export function createMap({ floor, goTo, canOpen }) {
  const drawing = sheet(floor.loop);
  const small = plan($('#open-plan .plan'), drawing);
  const mini = plan($('#map .plan'), drawing);
  const large = plan($('#index .plan'), sheet(floor.loop, names));
  const dialog = $('#index');
  const name = $('#map b');
  const items = new Map([...dialog.querySelectorAll('li a')].map((a) => [a.hash.slice(1), a]));
  let before = '';

  const travel = (id) => {
    dialog.close();
    goTo(rooms.findIndex((room) => room.id === id));
  };
  function open() {
    if (dialog.open || !canOpen()) return;
    dialog.showModal();
    document.documentElement.classList.add('reading');
  }
  dialog.addEventListener('close', () => document.documentElement.classList.remove('reading'));
  $('#open-plan').addEventListener('click', open);
  $('#map').addEventListener('click', open);
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'm' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (dialog.open) dialog.close();
    else open();
  });
  dialog.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    const room = e.target.closest('.room');
    if (link || room) {
      e.preventDefault();
      travel(link ? link.hash.slice(1) : room.dataset.room);
    } else if (e.target === dialog) dialog.close();
  });

  /* the list and the drawing point at each other */
  const point = (id, on) => {
    large.spaces.get(id)?.classList.toggle('hot', on);
    items.get(id)?.classList.toggle('hot', on);
  };
  for (const [id, item] of items) {
    for (const [type, on] of [
      ['pointerenter', true],
      ['focus', true],
      ['pointerleave', false],
      ['blur', false],
    ]) {
      item.addEventListener(type, () => point(id, on));
    }
  }
  for (const [id, space] of large.spaces) {
    space.addEventListener('pointerenter', () => point(id, true));
    space.addEventListener('pointerleave', () => point(id, false));
  }

  return {
    get open() {
      return dialog.open;
    },
    step({ camera, yaw, walking, room }) {
      const { x, z } = camera.position;
      const now = `${x.toFixed(2)} ${z.toFixed(2)} ${yaw.toFixed(2)} ${walking} ${dialog.open}`;
      if (now === before) return;
      before = now;
      const { id } = rooms[room];
      small.mark(x, z, yaw, id);
      if (walking) {
        mini.mark(x, z, yaw, id);
        if (name.textContent !== rooms[room].name) name.textContent = rooms[room].name;
      }
      if (dialog.open) large.mark(x, z, yaw, id);
    },
  };
}
