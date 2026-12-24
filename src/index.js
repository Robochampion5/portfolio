// Entry point. The opening screen draws itself first, and the 3D page loads behind it.
import './opening/gate.js';
import { showPlainPage } from './ui/plain.js';

import('./main.js').catch((error) => {
  /* still gated means nobody has explained the problem yet */
  if (document.documentElement.classList.contains('gated')) {
    showPlainPage('The 3D room did not load. Refresh to try again, or read on below.');
  }
  console.error(error);
});
