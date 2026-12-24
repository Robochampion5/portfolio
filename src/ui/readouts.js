// The small print in the corner: pointer position, the time in Bangalore, and the frame rate (press F).
const $ = (query) => document.querySelector(query);

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function startClock() {
  const tick = () => {
    $('#clock').textContent = `${clock.format(new Date())} Bangalore`;
  };
  tick();
  setInterval(tick, 1000);
}

export function showPointer(x, y) {
  $('#xy').textContent = `X ${x.toFixed(3)} \u00B7 Y ${y.toFixed(3)}`;
}

export function showSpeed(fps, rate, percent) {
  $('#fps').textContent = `${fps} fps / ${rate} Hz / ${percent}%`;
}

export function toggleSpeed() {
  $('#fps').hidden = !$('#fps').hidden;
}
