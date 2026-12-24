// Without 3D the page is still a page: the opening goes away and the text flows normally.
import { gate } from '../opening/gate.js';

export function showPlainPage(message) {
  gate.end();
  document.documentElement.classList.remove('gated');
  document.body.classList.remove('live');
  document.body.classList.add('flat');
  if (message) document.querySelector('#say').textContent = message;
}
