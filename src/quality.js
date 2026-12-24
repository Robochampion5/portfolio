// Keeps the picture as smooth as the screen allows: measures the refresh rate, then trades sharpness for speed.
// Frames can also be late for reasons other than the picture: a battery saver, a busy processor, a page that was
// asleep. So every change is a trial. It stays only if it helped, and a better picture is always tried again later.
const RATES = [60, 75, 90, 100, 120, 144, 165, 240];
const FLOOR = 0.55; // never go below this share of the full resolution
const FIXED = 0.15; // roughly the part of a frame's work that does not depend on resolution
const WINDOW = 60; // frames per measurement
const TRIAL = 24; // frames for a quick verdict after a change
const ASLEEP = 500; // a gap of this many milliseconds is a page that was asleep, not a slow frame
const LATE = 1.07; // frames may take this much longer than they should before anything changes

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
  let halved = false; // true while a fast screen runs at half its rate
  let trial = null; // how things were before the last change, until that change has been judged
  let calm = 0; // measurements in a row that were on time
  let failures = 0; // tries for a better picture that were too much. Each makes the next one later and smaller
  let limit = 0; // a pace, in ms between calls, that turned out to have nothing to do with the picture
  let ignore = 90; // frames to leave out of the next measurement
  let started = 0;
  let gaps = [];

  const quality = {
    rate: measuredRate(), // frames per second to aim for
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
      if (gap > ASLEEP) {
        quality.restart();
        return;
      }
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
      if (gaps.length < (trial ? TRIAL : WINDOW)) return;

      const average = (now - started) / gaps.length;
      const rate = Math.round(quality.rate * (halved ? 2 : 1));
      onReading(Math.round(1000 / average), rate, Math.round(scale * 100));

      /* the pace of the last few frames, if it was even. That is how a limit set by the browser looks */
      const recent = gaps.slice(-10).sort((a, b) => a - b);
      const beat = recent[8] - recent[1] < recent[5] * 0.2 ? recent[5] : 0;

      /* a few stray slow frames say nothing about the picture, so leave the slowest ones out */
      gaps.sort((a, b) => a - b);
      const quick = gaps[Math.floor(gaps.length / 5)];
      const most = gaps.slice(0, Math.ceil(gaps.length * 0.94));
      const ms = most.reduce((sum, one) => sum + one, 0) / most.length;
      started = now;
      gaps = [];
      judge({ average, ms, quick, beat });
    },
  };

  function judge({ average, ms, quick, beat }) {
    const load = (ms * quality.rate) / 1000; // 1 = exactly on time
    const calls = halved ? 2 : 1; // from the browser per frame: at half rate every other one is skipped
    const before = trial;
    trial = null;

    const dropped = average * quality.rate - 1000; // 42 for one late frame in a trial, 83 for two
    if (before?.better && dropped > 30 && dropped < 60 && !before.doubt) {
      trial = { ...before, doubt: true }; // a single late frame can be a coincidence, so look again
    } else if (before?.better && dropped > 30) {
      failures++;
      change(before); // too much after all
    } else if (before && !before.better && load > LATE && ms > before.ms * 0.85) {
      /* softer, but hardly any faster: the picture is not the problem. Take the pace that is on offer */
      limit = ms / calls;
      change({ scale: before.scale, halved: false, rate: 1000 / limit });
    } else if (!halved && load < 0.95 && quick > 3 && nearestRate(quick) > quality.rate * 1.05) {
      /* the screen is faster than it seemed, or nothing is holding it back any more */
      change({ rate: nearestRate(quick) });
    } else if (load > LATE) {
      calm = 0;
      if (Math.abs(beat / calls / limit - 1) < 0.05) {
        change({ halved: false, rate: 1000 / limit }); // that limit again, so there is no need for another trial
      } else if (scale > FLOOR) {
        const needed = Math.sqrt(Math.max(0, 0.92 / load - FIXED) / (1 - FIXED));
        attempt({ scale: Math.max(FLOOR, scale * Math.min(0.85, needed)) }, { better: false, ms });
      } else if (!halved && quality.rate > 90 && load > 1.15) {
        /* cannot hold 120: a steady 60 looks better than an uneven 100 */
        change({ scale: 1, halved: true, rate: quality.rate / 2 });
      }
    } else if ((scale < 1 || halved) && ++calm >= 2 ** Math.min(failures + 1, 7)) {
      const sharper = scale + (1 - scale) / 2 ** Math.min(failures, 2);
      if (scale < 1) attempt({ scale: sharper > 0.94 ? 1 : sharper }, { better: true });
      else attempt({ halved: false, rate: quality.rate * 2 }, { better: true });
    } else if (before?.better) {
      failures = Math.max(0, failures - 1);
    }
  }

  function attempt(next, facts) {
    trial = { ...facts, scale, halved, rate: quality.rate };
    change(next);
  }

  function change(next) {
    scale = next.scale ?? scale;
    halved = next.halved ?? halved;
    quality.rate = next.rate ?? quality.rate;
    calm = 0;
    ignore = 8; // let the new size settle
    onChange();
  }

  return quality;
}
