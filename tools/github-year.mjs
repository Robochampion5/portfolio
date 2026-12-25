// Reads the past year of public contributions from GitHub and saves it for the city in the round room.
//   npm run year
import { writeFileSync } from 'node:fs';

const user = 'Robochampion5';
const page = await fetch(`https://github.com/users/${user}/contributions`, { headers: { 'x-requested-with': 'XMLHttpRequest' } });
if (!page.ok) throw new Error(`GitHub answered ${page.status}`);
const html = await page.text();

/* every day is a table cell with a date, and a tooltip that belongs to it says how many there were */
const tips = new Map([...html.matchAll(/<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([^<]*)/g)].map(([, id, text]) => [id, parseInt(text, 10) || 0]));
const days = [...html.matchAll(/<td[^>]*data-date[^>]*>/g)]
  .map(([cell]) => [cell.match(/data-date="([^"]+)"/)[1], tips.get(cell.match(/\bid="([^"]+)"/)[1]) ?? 0])
  .sort(([a], [b]) => (a < b ? -1 : 1));
if (days.length < 350) throw new Error(`Only ${days.length} days found. Has the page changed?`);

const counts = days.map(([, count]) => count);
writeFileSync(new URL('../src/assets/github-year.json', import.meta.url), `${JSON.stringify({ user, start: days[0][0], counts })}\n`);
console.log(`${counts.reduce((a, b) => a + b, 0)} contributions in ${days.length} days, from ${days[0][0]}`);
