// Reading the resume. The sheet on the table flies into your hands, and on the way it becomes a real page: sharp, with text and links.
import page1 from '../assets/resume/page-880.webp';
import page2 from '../assets/resume/page-1760.webp';
import page3 from '../assets/resume/page-2640.webp';
import { still } from '../device.js';
import { clamp, vec3 } from '../scene/shared.js';
import { asTransform, between, inHand, SHEET } from '../table.js';

const PDF = '/Adarsh_Singh_Resume.pdf';
const UP = 0.95; // seconds to pick it up
const DOWN = 0.7; // and to put it back
const LONGEST = 0.8; // seconds to wait for the page, if the connection is slow
const WIDE = 880; // pixels, at most. The same as in src/styles/resume.css

/*
  paper   the sheet in the room, from scene/resume.js
  come    brings the visitor to the table, and leave takes them back to where they were
*/
export function createResume({ paper, camera, view, blink, canOpen, come, leave }) {
  const root = document.documentElement;
  const dialog = document.querySelector('#resume');
  const page = dialog.querySelector('.page');
  const zoom = dialog.querySelector('.zoom');
  const picture = new Image();
  const hint = document.querySelector('#pick');
  const hand = { position: vec3(), quaternion: camera.quaternion.clone() };
  let state = 'table'; // then up, here and down
  let k = 0; // 0 on the table, 1 in your hands
  let waited = 0;
  let filled = null; // a promise
  let ready = false;
  let brought = false; // the visitor was somewhere else when they asked for it
  let added = false; // to the history, so that the back button closes it
  let expected = false; // our own step back in the history

  /* a picture of the page, and its text on top: nobody sees that, but you can select it, search it and have it read out */
  async function fill() {
    const { default: text } = await import('../assets/resume/text.svg?raw');
    Object.assign(picture, {
      alt: '',
      draggable: false,
      sizes: `min(${WIDE}px, 100vw - 32px)`,
      srcset: `${page1} 880w, ${page2} 1760w, ${page3} 2640w`,
    });
    page.append(picture);
    page.insertAdjacentHTML('beforeend', text);
    await picture.decode().catch(() => {});
    ready = true;
  }
  const load = () => (filled ??= fill());

  /* where the page is on the screen */
  const box = () => ({
    left: page.offsetLeft - dialog.scrollLeft,
    top: page.offsetTop - dialog.scrollTop,
    width: page.offsetWidth,
  });

  function draw() {
    const where = { camera, view, box: box() };
    const air = between(paper.sheet, inHand(hand, where), k);
    page.style.transform = `matrix3d(${asTransform(air, where).map((v) => v.toFixed(7))})`;
    page.style.setProperty('--warm', ((1 - k) ** 1.4).toFixed(3)); // the light of the lamp
  }

  function read() {
    state = 'here';
    k = 1;
    page.style.transform = '';
    page.style.setProperty('--warm', 0);
    dialog.classList.add('on', 'here');
  }

  function open(add = true) {
    if (dialog.open || !canOpen()) return false;
    load();
    added = add;
    if (add) history.pushState(null, '', '#resume');
    root.classList.add('reading');
    dialog.showModal();
    dialog.focus(); // not the first button, or it looks as if it were pressed
    dialog.scrollTo(0, 0);
    waited = k = 0;
    brought = !still && !paper.near;
    if (still) read();
    else if (brought) {
      blink(() => {
        if (!dialog.open) return;
        come();
        state = 'up';
        dialog.classList.add('on');
      });
    } else {
      state = 'up';
      dialog.classList.add('on');
    }
    return true;
  }

  function putDown() {
    state = 'table';
    k = 0;
    paper.held = paper.called = false;
    page.style.transform = '';
    if (dialog.open) dialog.close();
  }

  /* back: whether to leave the history as it was */
  function close(back = true) {
    if (!dialog.open || state === 'down') return;
    if (back && added) {
      expected = true;
      history.back();
    } else if (location.hash === '#resume') history.replaceState(null, '', '#line');
    enlarge(false);
    dialog.classList.remove('on', 'here');
    root.classList.remove('reading');
    const early = state === 'table'; // still on the way to the table
    state = 'down';
    if (still) putDown();
    else if (brought) {
      blink(() => {
        if (!early) leave();
        putDown();
      });
    }
  }

  /* on a small screen the whole page is too small to read. x, y: the point to look at, as a share of the page */
  function enlarge(on, x = 0.5, y = 0) {
    dialog.classList.toggle('large', on);
    zoom.textContent = on ? 'Zoom out' : 'Zoom in';
    if (!on) return;
    picture.sizes = `${WIDE}px`; // it needs a sharper picture now
    dialog.scrollTo({
      left: page.offsetLeft + x * page.offsetWidth - dialog.clientWidth / 2,
      top: page.offsetTop + y * page.offsetHeight - dialog.clientHeight / 2,
      behavior: 'instant',
    });
  }
  const small = () => getComputedStyle(zoom).display !== 'none';
  zoom.addEventListener('click', () => enlarge(!dialog.classList.contains('large')));
  page.addEventListener('click', (e) => {
    if (state !== 'here' || !small() || e.target.closest('a') || !getSelection().isCollapsed) return;
    const { left, top, width, height } = page.getBoundingClientRect();
    enlarge(!dialog.classList.contains('large'), (e.clientX - left) / width, (e.clientY - top) / height);
  });

  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close(); // next to the page
  });
  dialog.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault(); // Escape
    close();
  });
  /* the browser can insist on closing it */
  dialog.addEventListener('close', () => {
    if (state === 'table') return;
    if (brought && state !== 'down') leave();
    dialog.classList.remove('on', 'here', 'large');
    root.classList.remove('reading');
    putDown();
  });

  /* every link to the PDF opens the page here. With a key held down it is an ordinary link, and without 3D too */
  document.addEventListener('click', (e) => {
    const link = e.target.closest?.(`a[href="${PDF}"]:not([download])`);
    if (!link || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (open()) e.preventDefault();
  });
  document.addEventListener('pointerover', (e) => {
    if (e.target.closest?.(`a[href="${PDF}"]`)) load(); // it will be needed in a moment
  });
  hint.addEventListener('click', () => open());

  return {
    get open() {
      return dialog.open;
    },
    toggle() {
      if (dialog.open) close();
      else if (paper.near) open();
    },
    show: open,
    load,
    /* the visitor went back or forward in the history. Returns whether that was about the resume */
    travelled() {
      if (expected) {
        expected = false;
        return true;
      }
      if (location.hash === '#resume') {
        if (open(false)) added = true; // there is a step to go back
        return dialog.open;
      }
      if (!dialog.open) return false;
      close(false);
      return true;
    },
    step(dt, free) {
      if (paper.near) load();
      if (state === 'up') {
        waited += dt;
        if (ready || waited > LONGEST) k = clamp(k + dt / UP);
        paper.held = k > 0;
        page.style.visibility = k > 0 ? '' : 'hidden';
        draw();
        if (k === 1) read();
      } else if (state === 'down') {
        k = clamp(k - dt / DOWN);
        draw();
        if (k === 0 && !brought) putDown();
      }
      /* what to press, right below the sheet */
      const shown = free && paper.near && state === 'table';
      hint.classList.toggle('on', shown);
      if (!shown) return;
      const { matrixWorld } = paper.sheet;
      hand.position
        .set(0, -SHEET.high / 2 - 0.05, 0)
        .applyMatrix4(matrixWorld)
        .project(camera);
      const [x, y] = [((hand.position.x + 1) / 2) * view.width, ((1 - hand.position.y) / 2) * view.height];
      hint.style.transform = `translate(${x.toFixed(1)}px, ${Math.min(y, view.height - 60).toFixed(1)}px) translateX(-50%)`;
    },
  };
}
