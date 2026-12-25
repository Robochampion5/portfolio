// The floor plan. There is one model of the floor, and three ways to see it: a small picture in the header,
// a mini map while you walk, and the whole of it as the index, where you can point at a room and go there.
import * as THREE from 'three';
import { still } from '../device.js';
import { roomAt, rooms } from '../rooms.js';
import { CUT } from '../scene/model.js';
import { clamp, ease, lerp, vec3 } from '../scene/shared.js';
import { ROOMS } from './plan.js';

const $ = (query) => document.querySelector(query);
const rad = Math.PI / 180;
const LENS = 24; // degrees
const TILT = 55 * rad; // how steep the index looks down
const SIZE = [36.4, 26]; // half the width and depth of the model, with a little air
const CENTRE = vec3(0, 0, 1.7);
const ZOOM = 1.25; // seconds from above your head to the whole floor
const DIVE = 0.2; // seconds of falling before the picture goes black

export function createMap({ model, view, travel, canOpen, blink }) {
  const dialog = $('#index');
  const stage = dialog.querySelector('.model');
  const name = $('#map b');
  const camera = new THREE.PerspectiveCamera(LENS, 1, 4, 260);
  const portrait = new THREE.PerspectiveCamera(LENS, 1.4, 4, 260); // the one for the header
  const items = new Map([...dialog.querySelectorAll('li a')].map((a) => [a.hash.slice(1), a]));
  const lit = model.own.uHere.value;
  const me = { x: 0, z: 0, yaw: 0, room: 0 };
  const pointer = { x: 0, y: 0, slowX: 0, slowY: 0 };
  const from = { x: 0, z: 0, turn: 0 };
  const to = { x: 0, z: 0 };
  const at = vec3();
  const ray = new THREE.Raycaster();
  const spot = new THREE.Vector2();
  const ground = new THREE.Plane(vec3(0, 1, 0), -1);
  let showing = false; // whether the model is drawn instead of the building
  let leaving = false;
  let time = 0; // seconds since it was opened
  let fall = 0; // seconds since a room was picked
  let hot = null; // the room that is pointed at
  let far = 100; // metres from the camera to the model, so that it just fits
  let rect = null; // where it goes on the page

  /* ---------- signs ---------- */

  const sign = (parent, { id, name: label }, i) => {
    const a = document.createElement(parent === stage ? 'a' : 'span');
    a.className = 'sign';
    a.innerHTML = parent === stage ? `<small>0${i + 1}</small> ${label}` : `<b>${label}</b>`;
    if (a.href !== undefined) {
      a.href = `#${id}`;
      a.tabIndex = -1; // the list has the same links
    }
    parent.append(a);
    return a;
  };
  const marker = (parent) => {
    const i = document.createElement('i');
    i.className = 'you';
    parent.append(i);
    return i;
  };
  const signs = ROOMS.map((room, i) => sign(stage, room, i));
  const you = marker(stage);
  const window_ = $('#map .plan');
  const small = ROOMS.map((room, i) => sign(window_, room, i));
  const youSmall = marker(window_);
  const cover = $('#open-plan .plan');
  const picture = document.createElement('canvas');
  cover.append(picture);
  const youTiny = marker(cover);

  /* where a point of the model is on a picture of it, as a share from 0 to 1 */
  const spotOn = (eye, x, y, z) => {
    at.set(x, y, z).project(eye);
    return [(at.x + 1) / 2, (1 - at.y) / 2, at.z];
  };
  /* the marker stands where you are, and points where you look */
  const mark = (el, eye, width, height) => {
    const [x, y] = spotOn(eye, me.x, 0.1, me.z);
    const [ax, ay] = spotOn(eye, me.x - Math.sin(me.yaw) * 2, 0.1, me.z - Math.cos(me.yaw) * 2);
    const turn = Math.atan2((ay - y) * height, (ax - x) * width) + Math.PI / 2;
    el.style.transform = `translate(${(x * width).toFixed(1)}px, ${(y * height).toFixed(1)}px) rotate(${turn.toFixed(3)}rad)`;
    return [x * width, y * height];
  };

  /* ---------- the whole floor ---------- */

  function fit() {
    rect = stage.getBoundingClientRect();
    /* step back until every corner of the model is in the picture */
    const half = Math.tan((LENS * rad) / 2);
    const wide = (half * rect.width) / rect.height;
    const [c, d] = [Math.cos(TILT), Math.sin(TILT)];
    far = 40;
    for (const y of [-3, CUT]) {
      for (const z of [-SIZE[1], SIZE[1]]) {
        /* how high and how near a corner is, seen from the camera */
        const [up, near] = [y * c - z * d, y * d + z * c];
        far = Math.max(far, near + Math.abs(up) / half, near + SIZE[0] / wide);
      }
    }
    /* the picture fills the whole page, but the model goes into its own part of it */
    camera.fov = (Math.atan((half * view.height) / rect.height) * 2) / rad;
    camera.aspect = view.width / view.height;
    camera.setViewOffset(
      view.width,
      view.height,
      view.width / 2 - (rect.left + rect.width / 2),
      view.height / 2 - (rect.top + rect.height / 2),
      view.width,
      view.height,
    );
  }
  new ResizeObserver(() => {
    if (dialog.open) fit();
  }).observe(stage);

  function aim(dt) {
    const s = still ? 1 : clamp(time / ZOOM);
    const k = 1 - (1 - s) ** 3.2; // quick at first, then it settles
    const down = clamp(fall / 0.5) ** 2;
    pointer.slowX = ease(pointer.slowX, pointer.x, 4, dt);
    pointer.slowY = ease(pointer.slowY, pointer.y, 4, dt);
    const turn = from.turn * (1 - k) + pointer.slowX * 0.075 * k;
    const tilt = lerp(66 * rad, TILT + pointer.slowY * 0.05, k);
    let away = Math.exp(lerp(Math.log(26), Math.log(far), k));
    at.copy(CENTRE);
    at.x = lerp(from.x, CENTRE.x, k);
    at.z = lerp(from.z, CENTRE.z, k);
    if (down > 0) {
      at.x = lerp(at.x, to.x, down);
      at.z = lerp(at.z, to.z, down);
      away *= lerp(1, 0.32, down);
    }
    camera.position
      .set(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt))
      .multiplyScalar(away)
      .add(at);
    camera.lookAt(at);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  function open() {
    if (dialog.open || !canOpen()) return;
    Object.assign(from, { x: me.x, z: me.z, turn: Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw)) * 0.3 });
    [time, fall, leaving] = [0, 0, false];
    [pointer.x, pointer.y] = [0, 0];
    document.documentElement.classList.add('reading');
    dialog.showModal();
    dialog.focus(); // not the first button, or it looks as if it were pressed
    point(null);
    fit();
    blink(() => {
      showing = dialog.open;
    });
  }
  /* room: where to go, or null to stay where you are */
  function close(room = null) {
    if (!dialog.open || leaving) return;
    leaving = true;
    const { x, z } = room === null ? me : { x: rooms[room].stage[0], z: rooms[room].stage[2] };
    Object.assign(to, { x, z });
    dialog.classList.add('leaving');
    fall = 1e-6;
    const done = () => {
      dialog.close();
      showing = false;
      document.documentElement.classList.remove('reading'); // now, or the page cannot scroll yet
      if (room !== null) travel(room);
    };
    if (still) done();
    else setTimeout(() => blink(done), DIVE * 1000);
  }

  /* ---------- pointing and choosing ---------- */

  const point = (id) => {
    if (id === hot) return;
    for (const [key, on] of [
      [hot, false],
      [id, true],
    ]) {
      items.get(key)?.classList.toggle('hot', on);
      signs[rooms.findIndex((room) => room.id === key)]?.classList.toggle('hot', on);
    }
    hot = id;
    stage.classList.toggle('pointing', id !== null);
  };
  /* the room under the pointer, or null */
  const under = (e) => {
    spot.set((e.clientX / view.width) * 2 - 1, 1 - (e.clientY / view.height) * 2);
    ray.setFromCamera(spot, camera);
    if (!ray.ray.intersectPlane(ground, at)) return null;
    const inside = Math.abs(at.x) < 35.9 && at.z > -23.9 && at.z < 27.3;
    return inside ? rooms[roomAt(at.x, at.z)].id : null;
  };
  dialog.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / view.width) * 2 - 1;
    pointer.y = (e.clientY / view.height) * 2 - 1;
    if (e.target === stage) point(under(e));
    else if (!e.target.closest('.sign, li a')) point(null);
  });
  for (const [id, item] of [...items, ...ROOMS.map((room, i) => [room.id, signs[i]])]) {
    item.addEventListener('pointerenter', () => point(id));
    item.addEventListener('focus', () => point(id));
  }
  dialog.addEventListener('click', (e) => {
    const link = e.target.closest('a');
    const id = link ? link.hash.slice(1) : e.target === stage ? under(e) : null;
    if (link) e.preventDefault();
    if (id) close(rooms.findIndex((room) => room.id === id));
  });
  /* however it was closed */
  dialog.addEventListener('close', () => {
    showing = leaving = false;
    dialog.classList.remove('leaving');
    document.documentElement.classList.remove('reading');
  });
  dialog.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault(); // Escape
    close();
  });
  $('#open-plan').addEventListener('click', open);
  $('#map').addEventListener('click', open);
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'm' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (dialog.open) close();
    else open();
  });

  /* ---------- every frame ---------- */

  let before = '';
  const put = (el, x, y) => {
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  };
  const widths = new Map();
  const widthOf = (el) => {
    if (!widths.get(el)) widths.set(el, el.offsetWidth);
    return widths.get(el);
  };

  /* the names on the index. One that would be under the marker steps aside and stands next to it */
  const aside = signs.map(() => 0);
  function nameRooms(dt, w, h) {
    const [mx, my] = mark(you, camera, w, h);
    ROOMS.forEach(({ sign: [x, z, y = 0.1] }, i) => {
      const [u, v] = spotOn(camera, x, y, z);
      const [left, top] = [u * w, v * h];
      const under = mx > left - 14 && mx < left + widthOf(signs[i]) && my > top - 16 && my < top + 24;
      aside[i] = ease(aside[i], under ? mx + 16 - left : 0, 9, dt);
      put(signs[i], left + aside[i], top);
    });
  }

  /* the names on the mini map, below the sculptures. They go when they would be cut off, or under the marker */
  const middles = rooms.map(({ id, stage: [x, , z] }) => (id === 'line' ? [21.5, 2.2] : [x, z]));
  function nameNearby(eye, w, h) {
    const [mx, my] = mark(youSmall, eye, w, h);
    small.forEach((el, i) => {
      const [u, v] = spotOn(eye, middles[i][0], 0.1, middles[i][1]);
      const [x, y] = [u * w, v * h];
      const cut = Math.abs(x - w / 2) > w / 2 - 44 || Math.abs(y - h / 2) > h / 2 - 26;
      const under = Math.abs(x - mx) < widthOf(el.firstChild) / 2 + 10 && my > y + 4 && my < y + 40;
      put(el, x, y);
      el.style.opacity = cut || under ? 0 : 1;
      el.classList.toggle('hot', i === me.room);
    });
  }

  return {
    camera,
    get open() {
      return dialog.open;
    },
    get showing() {
      return showing;
    },
    /* where the mini map goes on the page */
    window: () => window_.getBoundingClientRect(),
    /* you: x, z, yaw and room. mini: the camera of the mini map, while it is on */
    step(dt, now, mini) {
      Object.assign(me, now);
      const target = hot === null ? me.room : rooms.findIndex(({ id }) => id === hot);
      lit.forEach((k, i) => {
        lit[i] = ease(k, i === target ? (hot === null ? 0.45 : 1) : 0, 9, dt);
      });
      if (dialog.open) {
        if (showing) time += dt;
        if (leaving) fall += dt;
        aim(dt);
        const [w, h] = [view.width, view.height];
        const { left, top } = rect;
        stage.style.setProperty('--x', `${-left}px`);
        stage.style.setProperty('--y', `${-top}px`);
        stage.classList.toggle('ready', showing && time > ZOOM * 0.45 && !leaving);
        nameRooms(dt, w, h);
        return;
      }
      const here = `${me.x.toFixed(2)} ${me.z.toFixed(2)} ${me.yaw.toFixed(2)}`;
      if (here !== before) {
        before = here;
        mark(youTiny, portrait, cover.clientWidth, cover.clientHeight);
      }
      if (!mini) return;
      const [w, h] = [window_.clientWidth, window_.clientHeight];
      nameNearby(mini, w, h);
      if (name.textContent !== rooms[me.room].name) name.textContent = rooms[me.room].name;
    },
    /* takes the picture for the header */
    paint(renderer, options) {
      const [w, h] = [cover.clientWidth * 3, cover.clientHeight * 3];
      if (!w || !h) return;
      const away = (SIZE[0] * h) / (Math.tan((LENS * rad) / 2) * w) + SIZE[1] * Math.cos(TILT);
      portrait.aspect = w / h;
      portrait.position.set(0, Math.sin(TILT) * away, Math.cos(TILT) * away).add(CENTRE);
      portrait.lookAt(CENTRE);
      portrait.updateProjectionMatrix();
      portrait.updateMatrixWorld();
      [picture.width, picture.height] = [w, h];
      picture.getContext('2d').putImageData(model.photograph(renderer, portrait, w, h, options), 0, 0);
      before = '';
    },
  };
}
