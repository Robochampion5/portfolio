// Keeps the picture as smooth as the screen allows: measures the refresh rate, then trades sharpness for speed.
const RATES = [60, 75, 90, 100, 120, 144, 165, 240];
const FLOOR = 0.55; // never go below this share of the full resolution
const WINDOW = 60; // frames per measurement

const nearestRate = (ms) =>
  RATES.reduce((best, rate) => (Math.abs(1000 / ms - rate) < Math.abs(1000 / ms - best) ? rate : best));

/* watch the first frames while things load, to learn the refresh rate */
const beats = [];
requestAnimationFrame(function beat(t) {
  beats.push(t);
  if (beats.length < 48) requestAnimationFrame(beat);
});

function measuredRate() {
  const gaps = beats
    .slice(1)
    .map((t, i) => t - beats[i])
    .filter((gap) => gap > 3 && gap < 40)
    .sort((a, b) => a - b);
  return gaps.length < 8 ? 60 : nearestRate(gaps[Math.floor(gaps.length * 0.3)]);
}

export function createQuality({ touch, onChange, onReading }) {
  let scale = 1; // current share of the full resolution
  let ceiling = 1; // the highest share that is still worth trying
  let halved = false; // true once a fast screen has been told to run at half its rate
  let calm = 0; // measurements in a row with time to spare
  let ignore = 90; // frames to leave out of the next measurement
  let started = 0;
  let gaps = [];

  const quality = {
    rate: measuredRate(),
    get halved() {
      return halved;
    },

    /* device pixels per CSS pixel, from a pixel budget that suits the refresh rate */
    pixelRatio(width, height) {
      const budget = touch ? 1.1e6 : quality.rate > 90 ? 2.3e6 : 3.6e6;
      const full = Math.min(devicePixelRatio || 1, touch ? 1.5 : 2, Math.sqrt(budget / (width * height)));
      return Math.max(0.5, full * scale);
    },

    ignoreFrames(n) {
      ignore = n;
    },
    restart() {
      started = 0;
    },

    /* call once per frame with the time and the gap since the previous frame */
    sample(now, gap) {
      if (ignore) {
        ignore--;
        return;
      }
      if (!started) {
        started = now;
        gaps = [];
        return;
      }
      gaps.push(gap);
      if (gaps.length < WINDOW) return;

      const ms = (now - started) / gaps.length;
      const load = (ms * quality.rate) / 1000; // 1 = exactly on time
      const fastest = nearestRate(Math.max(4, gaps.sort((a, b) => a - b)[12]));
      started = now;
      gaps = [];

      if (!halved && fastest > quality.rate * 1.1) {
        quality.rate = fastest; // the screen turned out to be faster than it first seemed
        onChange();
        return;
      }
      onReading(Math.round(1000 / ms), quality.rate * (halved ? 2 : 1), Math.round(scale * 100));

      if (load > 1.12 && scale > FLOOR) {
        ceiling = scale * 0.97;
        scale = Math.max(FLOOR, scale * Math.min(0.94, Math.max(0.75, Math.sqrt(1 / load))));
        calm = 0;
        onChange();
      } else if (!halved && quality.rate > 90 && load > 1.25) {
        halved = true; // cannot hold 120: a steady 60 looks better than an uneven 85
        quality.rate /= 2;
        scale = ceiling = 1;
        calm = 0;
        ignore = 20;
        onChange();
      } else if (load < 1.04 && ++calm > 10 && scale < ceiling * 0.95) {
        scale = Math.min(ceiling * 0.97, scale * 1.06);
        calm = 0;
        onChange();
      }
    },
  };
  return quality;
}
