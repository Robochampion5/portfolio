// Draws the floor plan for the readme.
//   npm run plan
import { readFileSync, writeFileSync } from 'node:fs';
import { rooms } from '../src/rooms.js';
import { drawPlan, names } from '../src/ui/plan.js';

const { loop } = JSON.parse(readFileSync(new URL('../src/assets/floor/floor.json', import.meta.url)));
const inks = Object.fromEntries(rooms.map(({ id, ink }) => [id, ink]));

writeFileSync(
  new URL('../docs/floor-plan.svg', import.meta.url),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-36.4 -24.35 72.8 52.1" width="1092" height="782">
<style>
.mass{fill:#11151d}.way,.space{fill:#04060a}.space{stroke:var(--ink);stroke-width:.06;stroke-opacity:.4}
.line,.fine,.bold{fill:none;stroke:var(--ink);stroke-width:.09;opacity:.75}.fine{opacity:.4}.bold{stroke-width:.16}
.solid{fill:var(--ink);opacity:.75}.loop{fill:none;stroke:#fff;stroke-opacity:.6;stroke-width:.11;stroke-dasharray:.1 .45;stroke-linecap:round}
text{fill:#e8ecef;font:500 .78px ui-monospace,Menlo,monospace;letter-spacing:.06px;text-transform:uppercase}
</style>
${drawPlan({ inks, loop, extra: names })}
</svg>
`,
);
