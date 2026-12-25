// The five prints on the drying line, one per project, drawn with a pen on a canvas like a job for a four-ink press.
const WIDE = 900;
const HIGH = 1270;
const PAPER = '#ebe5d8';
const INK = '#14151a';
const CIRCLE = Math.PI * 2;

/* a halftone: dots that grow and shrink with a tone from 0 to 1 */
function halftone(pen, x, y, w, h, step, tone, colour) {
  pen.fillStyle = colour;
  for (let j = 0; j * step < h; j++) {
    for (let i = 0; i * step < w; i++) {
      const [px, py] = [x + i * step + (j % 2 ? step / 2 : 0), y + j * step];
      const r = tone((px - x) / w, (py - y) / h) * step * 0.72;
      if (r < 0.3) continue;
      pen.beginPath();
      pen.arc(px, py, r, 0, CIRCLE);
      pen.fill();
    }
  }
}

function disc(pen, x, y, r, from = 0, to = CIRCLE) {
  pen.beginPath();
  pen.arc(x, y, r, from, to);
  pen.fill();
}

function path(pen, points, close = false) {
  pen.beginPath();
  points.forEach(([x, y], i) => (i ? pen.lineTo(x, y) : pen.moveTo(x, y)));
  if (close) pen.closePath();
}

/* the title at the bottom, a line about it at the top left, and the number of the print */
function words(pen, title, line, number, colour, top = colour) {
  pen.fillStyle = colour;
  pen.font = '200 148px "Iosevka Light"';
  pen.letterSpacing = '-3px';
  title.forEach((row, i) => pen.fillText(row, 48, HIGH - 62 - (title.length - 1 - i) * 132));
  pen.letterSpacing = '1px';
  pen.font = '500 21px "Geist Mono"';
  pen.fillStyle = top;
  pen.fillText(line, 52, 66);
  pen.textAlign = 'right';
  pen.fillText(number, WIDE - 52, 66);
  pen.textAlign = 'left';
}

const prints = [
  {
    id: 'nyaya-setu',
    ground: '#ffb41f',
    draw(pen) {
      halftone(
        pen,
        0,
        90,
        WIDE,
        700,
        17,
        (u, v) => Math.max(0, 1 - Math.hypot(u - 0.5, (v - 0.55) * 0.8) * 1.9) * 0.9,
        '#e8175f',
      );
      pen.strokeStyle = pen.fillStyle = INK;
      pen.lineWidth = 16;
      path(pen, [
        [130, 330],
        [770, 230],
      ]);
      pen.stroke();
      path(pen, [
        [450, 280],
        [450, 900],
      ]);
      pen.stroke();
      pen.lineWidth = 6;
      for (const [x, y] of [
        [130, 330],
        [770, 230],
      ]) {
        path(pen, [
          [x - 118, y + 270],
          [x, y],
          [x + 118, y + 270],
        ]);
        pen.stroke();
        disc(pen, x, y + 270, 124, 0, Math.PI);
      }
      disc(pen, 450, 280, 40);
      pen.fillRect(320, 890, 260, 22);
      words(pen, ['NYAYA', 'SETU'], 'COURT CASES, SCREENED', '01', INK);
    },
  },
  {
    id: 'munimji',
    ground: PAPER,
    draw(pen) {
      for (let i = 0; i < 9; i++) {
        pen.fillStyle = i % 2 ? PAPER : '#12a85c';
        pen.fillRect(i * 100, 110, 100, 250);
        disc(pen, i * 100 + 50, 360, 50, 0, Math.PI);
      }
      pen.fillStyle = '#12a85c';
      pen.fillRect(0, 104, WIDE, 10);
      halftone(pen, 90, 440, 720, 520, 15, (u, v) => (1 - v) * 0.5, '#ffbf1f');
      pen.fillStyle = INK;
      pen.font = '900 560px "Geist Mono"';
      pen.textAlign = 'center';
      pen.fillText('\u20B9', 450, 920);
      pen.textAlign = 'left';
      words(pen, ['MUNIMJI'], 'REMEMBERS EVERY PROMISE', '02', INK);
    },
  },
  {
    id: 'will-it-sink',
    ground: '#cfe4ee',
    draw(pen) {
      halftone(pen, 0, 0, WIDE, 560, 18, (u, v) => 0.42 * (1 - v), '#12a5e0');
      pen.fillStyle = INK;
      pen.beginPath();
      pen.moveTo(130, 640);
      pen.lineTo(135, 560);
      pen.quadraticCurveTo(150, 520, 260, 510);
      pen.lineTo(345, 420);
      pen.quadraticCurveTo(370, 395, 420, 393);
      pen.lineTo(590, 393);
      pen.quadraticCurveTo(640, 397, 670, 430);
      pen.lineTo(735, 508);
      pen.quadraticCurveTo(800, 520, 805, 570);
      pen.lineTo(805, 640);
      pen.fill();
      pen.fillStyle = '#cfe4ee';
      path(pen, [
        [300, 508],
        [370, 432],
        [478, 432],
        [478, 508],
      ]);
      pen.fill();
      path(pen, [
        [500, 508],
        [500, 432],
        [600, 432],
        [670, 508],
      ]);
      pen.fill();
      for (let k = 0; k < 9; k++) {
        const y = 590 + k * 80;
        pen.fillStyle = ['#1f6cff', '#1557d8', '#0f45b4'][k % 3];
        pen.beginPath();
        pen.moveTo(0, HIGH);
        for (let x = 0; x <= WIDE; x += 10) pen.lineTo(x, y + Math.sin(x / 62 + k * 1.7) * 17);
        pen.lineTo(WIDE, HIGH);
        pen.fill();
      }
      words(pen, ['WILL IT', 'SINK'], 'IS THE CAR SAFE THERE?', '03', '#fff', INK);
    },
  },
  {
    id: 'parknear',
    ground: '#ff2f8b',
    draw(pen) {
      pen.save();
      pen.translate(450, 560);
      pen.rotate(-0.32);
      pen.strokeStyle = PAPER;
      pen.lineWidth = 15;
      for (let i = -3; i <= 3; i++) {
        path(pen, [
          [i * 165, -330],
          [i * 165, 330],
        ]);
        pen.stroke();
      }
      path(pen, [
        [-520, 0],
        [520, 0],
      ]);
      pen.stroke();
      for (const [i, j] of [
        [-3, -1],
        [-2, 0],
        [-1, -1],
        [1, 0],
        [2, -1],
        [0, 0],
      ]) {
        const [x, y] = [i * 165, j * 330];
        pen.fillStyle = INK;
        pen.beginPath();
        pen.roundRect(x + 34, y + 46, 97, 238, 34);
        pen.fill();
        pen.fillStyle = '#ff2f8b';
        pen.fillRect(x + 48, y + 108, 69, 34);
        pen.fillRect(x + 48, y + 214, 69, 24);
      }
      pen.fillStyle = '#ffbf1f';
      pen.fillRect(8, -322, 149, 314); // the free one
      pen.restore();
      pen.fillStyle = PAPER;
      pen.beginPath();
      pen.arc(470, 290, 104, 2.55, 6.87);
      pen.quadraticCurveTo(530, 420, 470, 500);
      pen.quadraticCurveTo(410, 420, 384, 349);
      pen.fill();
      pen.fillStyle = INK;
      disc(pen, 470, 290, 38);
      words(pen, ['PARK', 'NEAR'], 'A BAY BEFORE YOU ARRIVE', '04', INK);
    },
  },
  {
    id: 'open-source',
    ground: '#221640',
    draw(pen) {
      halftone(pen, 0, 90, WIDE, 800, 17, (u) => 0.34 * Math.max(0, 1 - Math.abs(u - 0.5) * 2.2), '#8a55ff');
      const branch = (colour, start, ...curves) => {
        pen.strokeStyle = colour;
        pen.lineWidth = 34;
        pen.lineCap = 'round';
        pen.beginPath();
        pen.moveTo(...start);
        curves.forEach((c) => (c.length > 2 ? pen.bezierCurveTo(...c) : pen.lineTo(...c)));
        pen.stroke();
      };
      branch(PAPER, [450, 180], [450, 940]);
      branch('#a47bff', [450, 820], [450, 700, 700, 740, 700, 600], [700, 480, 450, 520, 450, 400]);
      branch('#ffbf1f', [450, 620], [450, 500, 200, 540, 200, 420], [200, 300, 450, 340, 450, 230]);
      for (const [x, y, colour] of [
        [450, 820, PAPER],
        [700, 600, '#a47bff'],
        [450, 400, PAPER],
        [450, 620, PAPER],
        [200, 420, '#ffbf1f'],
        [450, 230, PAPER],
      ]) {
        pen.fillStyle = '#221640';
        pen.beginPath();
        pen.arc(x, y, 38, 0, CIRCLE);
        pen.fill();
        pen.lineWidth = 14;
        pen.strokeStyle = colour;
        pen.stroke();
      }
      pen.font = '900 44px "Geist Mono"';
      pen.fillStyle = '#a47bff';
      pen.fillText('#114', 758, 614);
      pen.fillStyle = '#ffbf1f';
      pen.fillText('#115', 44, 436);
      words(pen, ['MERGED'], 'PLUGINOS, OPEN SOURCE', '05', PAPER);
    },
  },
];
export const printIds = prints.map(({ id }) => id);
export const RATIO = HIGH / WIDE;

/* all of them side by side on one sheet, so that they take a single texture */
export function drawPrints(width) {
  const canvas = document.createElement('canvas');
  const scale = width / WIDE;
  canvas.width = width * prints.length;
  canvas.height = Math.round(HIGH * scale);
  const pen = canvas.getContext('2d');
  prints.forEach(({ ground, draw }, i) => {
    pen.save();
    pen.scale(scale, scale);
    pen.translate(i * WIDE, 0);
    pen.beginPath();
    pen.rect(0, 0, WIDE, HIGH);
    pen.clip();
    pen.fillStyle = ground;
    pen.fillRect(0, 0, WIDE, HIGH);
    draw(pen);
    /* the tooth of the paper */
    pen.globalAlpha = 0.05;
    for (let k = 0; k < 9000; k++) {
      pen.fillStyle = k % 2 ? '#000' : '#fff';
      pen.fillRect(Math.random() * WIDE, Math.random() * HIGH, 3, 3);
    }
    pen.restore();
  });
  return canvas;
}
