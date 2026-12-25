// Paint: lines on the floor, and the words on the round wall that only the torch finds.
import * as THREE from 'three';

const SHEET = { x: -35.35, z: -23.3, w: 70.7, d: 50 }; // the floor, in metres

function toTexture(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.format = THREE.RedFormat;
  t.colorSpace = THREE.NoColorSpace;
  t.flipY = false;
  t.anisotropy = 8;
  return t;
}

function sheet(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#000';
  pen.fillRect(0, 0, width, height);
  pen.fillStyle = pen.strokeStyle = '#fff';
  return [canvas, pen];
}

/* the whole floor from above: parking bays, stripes under the ribs, a branch that leaves and comes back */
export function floorMarks() {
  const scale = 4096 / SHEET.w; // pixels per metre
  const [canvas, pen] = sheet(4096, Math.round(SHEET.d * scale));
  pen.scale(scale, scale);
  pen.translate(-SHEET.x, -SHEET.z);
  const line = (width, ...points) => {
    pen.lineWidth = width;
    pen.beginPath();
    points.forEach(([x, z], i) => (i ? pen.lineTo(x, z) : pen.moveTo(x, z)));
    pen.stroke();
  };

  /* ParkNear: bays on a grid that is turned by 17 degrees */
  pen.save();
  pen.beginPath();
  pen.rect(12.3, 11.4, 22.9, 15.1);
  pen.clip();
  pen.translate(24.4, 20.3);
  pen.rotate((-17 * Math.PI) / 180);
  pen.font = '700 1.05px "Geist Mono", monospace';
  pen.textAlign = 'center';
  let bay = 1;
  for (let j = -4; j <= 4; j++) {
    for (let i = -4; i <= 4; i++) {
      const [x, z] = [i * 3.9, j * 3.9];
      if (Math.abs(i) < 1 && Math.abs(j) < 1) continue;
      line(0.1, [x - 1.95, z - 1.5], [x - 1.95, z + 1.5]);
      line(0.1, [x + 1.95, z - 1.5], [x + 1.95, z + 1.5]);
      if ((i + j) % 2) {
        pen.fillText(String(bay++).padStart(2, '0'), x, z + 0.36);
      }
    }
  }
  pen.restore();

  /* Munimji: awning stripes between the ribs */
  for (let i = 0; i < 7; i += 2) {
    const [n0, n1, s0, s1] = [
      -10.95 + i * 2.9,
      -10.95 + (i + 1) * 2.9,
      -8.6 + i * 2.15,
      -8.6 + (i + 1) * 2.15,
    ];
    pen.globalAlpha = 0.34;
    pen.beginPath();
    pen.moveTo(n0, -22.2);
    pen.lineTo(n1, -22.2);
    pen.lineTo(s1, -10.5);
    pen.lineTo(s0, -10.5);
    pen.fill();
    pen.globalAlpha = 1;
  }

  /* Open source: the main line goes straight on, a branch leaves it and is merged again */
  const dot = (x, z, r = 0.24) => {
    pen.beginPath();
    pen.arc(x, z, r, 0, 7);
    pen.fill();
  };
  line(0.12, [11.2, 25.4], [-11.2, 25.4]);
  pen.lineWidth = 0.12;
  pen.beginPath();
  pen.moveTo(10.4, 25.4);
  pen.bezierCurveTo(8.4, 25.4, 9.4, 16, 6.4, 16);
  pen.lineTo(-6.4, 16);
  pen.bezierCurveTo(-9.4, 16, -8.4, 25.4, -10.4, 25.4);
  pen.stroke();
  for (const x of [10.4, 5.2, 1.7, -1.8, -5.3, -10.4]) dot(x, 25.4);
  for (const x of [4.6, 0, -4.6]) dot(x, 16);

  /* the sheet itself: crop marks in the corners of the building */
  for (const [x, z, a, b] of [
    [-34.4, -22.4, 1, 1],
    [34.4, -22.4, -1, 1],
    [34.4, 25.8, -1, -1],
    [-34.4, 25.8, 1, -1],
  ]) {
    line(0.05, [x, z + b * 0.3], [x, z + b * 1.5]);
    line(0.05, [x + a * 0.3, z], [x + a * 1.5, z]);
  }
  return toTexture(canvas);
}

/* the round wall, unrolled: 360 degrees across, five metres up */
export function wallWords() {
  const [canvas, pen] = sheet(8192, 760);
  const metre = 760 / 5;
  const say = (degrees, bottom, size, text, spacing = 0) => {
    pen.save();
    /* you read it from the inside, so it is mirrored on the unrolled wall */
    pen.translate((degrees / 360) * 8192, bottom * metre);
    pen.scale(8192 / (2 * Math.PI * 8.55) / metre, -1);
    pen.font = `900 ${size * metre}px "Geist Mono", monospace`;
    pen.letterSpacing = `${spacing * metre}px`;
    pen.textAlign = 'center';
    pen.fillText(text, 0, 0);
    /* a stencil has bridges that hold the insides of its letters */
    const width = pen.measureText(text).width;
    pen.globalCompositeOperation = 'destination-out';
    pen.fillStyle = '#000';
    for (let i = 0; i < text.length; i++) {
      const x = -width / 2 + ((i + 0.5) * width) / text.length;
      pen.fillRect(x - size * metre * 0.028, -size * metre, size * metre * 0.056, size * metre * 1.2);
    }
    pen.restore();
  };
  say(180, 2.85, 1.35, '5 APPS');
  say(180, 1.75, 0.92, '1 PERSON');
  say(180, 0.65, 0.92, '24 HOURS');
  say(98, 2.5, 0.8, 'GIT PUSH');
  say(98, 1.5, 0.8, 'AND PRAY');
  say(273, 2.5, 0.72, 'BUILD IT.');
  say(273, 1.55, 0.72, 'BREAK IT.');
  say(273, 0.6, 0.72, 'FIX IT.');
  pen.globalCompositeOperation = 'destination-over';
  pen.fillStyle = '#000';
  pen.fillRect(0, 0, 8192, 760);
  return toTexture(canvas);
}
