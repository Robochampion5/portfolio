// The light that comes in through the windows follows the clock in Bangalore. Days stay soft, because this is a dark place.
import * as THREE from 'three';
import { smooth } from './shared.js';

const LATITUDE = 12.97;
const NIGHT = new THREE.Color(0.62, 0.92, 1.5);
const DUSK = new THREE.Color(1.02, 0.66, 0.86);
const LOW_SUN = new THREE.Color(1.45, 0.84, 0.52);
const DAY = new THREE.Color(0.96, 1.14, 1.36);

/* hours since midnight in Bangalore. ?time=18:20 shows another hour */
const asked = new URLSearchParams(location.search).get('time')?.match(/^(\d{1,2})(?::(\d\d))?$/);
export function hours(now = Date.now()) {
  if (asked) return (Number(asked[1]) + Number(asked[2] ?? 0) / 60) % 24;
  return (now / 3.6e6 + 5.5) % 24;
}

/* how high the sun stands, in degrees */
export function sunHeight(now = Date.now()) {
  const day = Math.floor((now / 3.6e6 + 5.5) / 24) % 365.2422; // days since 1 January 1970, within the year
  const tilt = (-23.44 * Math.PI * Math.cos((2 * Math.PI * (day + 10)) / 365.2422)) / 180;
  const turn = ((hours(now) - 12.33) * 15 * Math.PI) / 180; // noon by the sun is at about 12:20
  const across = (LATITUDE * Math.PI) / 180;
  return (
    (Math.asin(Math.sin(across) * Math.sin(tilt) + Math.cos(across) * Math.cos(tilt) * Math.cos(turn)) *
      180) /
    Math.PI
  );
}

/* the colour of the light, brightness included */
export function skyLight(target, now) {
  const height = sunHeight(now);
  target.copy(NIGHT).lerp(DUSK, smooth(-14, -4, height));
  target.lerp(LOW_SUN, smooth(-4, 5, height));
  return target.lerp(DAY, smooth(7, 26, height));
}
