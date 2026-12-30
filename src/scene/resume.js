// My resume as a sheet of paper on the table, with its shadow and a sign above the lamp. Reading it is in src/ui/resume.js.
import * as THREE from 'three';
import largeUrl from '../assets/resume/page-1760.webp';
import smallUrl from '../assets/resume/page-880.webp';
import { still, touch } from '../device.js';
import { brightness } from '../exits.js';
import { towards, turnBy } from '../facing.js';
import { LAMP, pose, SHEET, SPOT, TABLE } from '../table.js';
import { EDGE } from './frames.js';
import { clamp, ease, GLSL, LAMP_LINE, smooth, uniforms, vec3 } from './shared.js';

const [NX, NY] = [10, 14]; // so that it can bend
const SIGN = 'RESUME';
const LETTER = 0.34; // metres
const v = (n) => n.toFixed(3);

function writeSign() {
  const size = touch ? 96 : 192;
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  const font = `600 ${size}px "Geist Mono", monospace`;
  pen.font = font;
  const wide = pen.measureText(SIGN).width * 1.1;
  canvas.width = Math.ceil(wide + size * 0.2);
  canvas.height = Math.round(size * 1.3);
  pen.fillRect(0, 0, canvas.width, canvas.height);
  Object.assign(pen, { font, fillStyle: '#fff', textBaseline: 'middle', textAlign: 'center' });
  pen.letterSpacing = `${size * 0.06}px`;
  pen.fillText(SIGN, canvas.width / 2 + size * 0.03, canvas.height * 0.53);
  const t = new THREE.CanvasTexture(canvas);
  t.format = THREE.RedFormat;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return { t, wide: (canvas.width / size) * LETTER, high: (canvas.height / size) * LETTER };
}

export function buildResume(scene, renderer) {
  const own = {
    tPage: { value: null },
    uPrinted: { value: 0 }, // 1 once the picture of the page has arrived
    uAir: { value: 0 }, // 0 flat on the table, 1 up in the air
    uHover: { value: 0 },
    uSheet: { value: new THREE.Vector3() }, // the way it faces, how high it is, and how much of its shadow there is
    uLevel: { value: 0 }, // how bright the sign is
  };

  /* ---------- the sheet ---------- */
  const paper = new THREE.PlaneGeometry(SHEET.wide, SHEET.high, NX, NY);
  const sheet = new THREE.Mesh(
    paper,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uT, uAir;
        varying vec3 w, n;
        varying vec2 at;
        // on the table its corners curl up a little. In the air it is never quite still
        float bend(vec2 q) {
          float corner = q.x * q.x * q.y * q.y;
          return mix(.030 * corner * corner, -.020 * q.y * q.y + .010 * sin(q.y * 2.3 + uT * 1.6)
            + .006 * q.x * sin(q.y * 1.7 - uT * 1.1) - .012 * q.x * q.x, uAir);
        }
        void main() {
          vec2 half_ = vec2(${v(SHEET.wide / 2)}, ${v(SHEET.high / 2)}), q = position.xy / half_;
          const float e = .02;
          float z = bend(q), dx = (bend(q + vec2(e, 0.)) - z) / (e * half_.x), dy = (bend(q + vec2(0., e)) - z) / (e * half_.y);
          at = uv;
          n = normalize(mat3(modelMatrix) * vec3(-dx, -dy, 1.));
          w = (modelMatrix * vec4(position.xy, z, 1.)).xyz;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
        }
      `,
      fragmentShader:
        GLSL +
        LAMP_LINE +
        /* glsl */ `
        uniform sampler2D tPage;
        uniform float uPrinted, uHover, uAir;
        varying vec3 w, n;
        varying vec2 at;
        void main() {
          bool front = gl_FrontFacing;
          vec3 m = normalize(front ? n : -n), a = vec3(${v(LAMP.x)}, ${v(LAMP.y)}, ${v(LAMP.from)}) - w, b = vec3(${v(LAMP.x)}, ${v(LAMP.y)}, ${v(LAMP.to)}) - w;
          // the lamp above the table. Some of its light comes through the paper
          float lamp = lampLine(a, b, m) + .30 * lampLine(a, b, -m);
          vec3 E = vec3(1., .74, .46) * lamp * 1.05 + vec3(1., .84, .66) * .075 + uSky * .03 * (.5 + .5 * m.y) + swarmOn(w, m) + torchOn(w, m);
          E *= 1. + .22 * uHover;
          // from further away thin letters blur into the paper, so they get a little darker
          float ink = min((1. - texture2D(tPage, at, -.6).r * 1.045) * 1.5, 1.) * (front ? 1. : .10) * uPrinted;
          vec3 c = mix(vec3(.86, .85, .82), vec3(.030, .031, .036), ink) * E;
          c /= 1. + .45 * max(c.r - .30, 0.); // close to the lamp it must not glow
          gl_FragColor = vec4(mix(c * lit(w) * uLight, fogCol(w), fogAmt(w)), 1.);
        }
      `,
    }),
  );
  sheet.frustumCulled = false;

  /* ---------- its shadow on the table: small and dark while it lies there, wide and soft once it is up ---------- */
  const top = new THREE.PlaneGeometry(TABLE.wide, 1.68);
  const shadow = new THREE.Mesh(
    top,
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      vertexShader:
        'varying vec3 w; void main() { w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }',
      fragmentShader: /* glsl */ `
        uniform vec3 uSheet;
        uniform float uAir;
        varying vec3 w;
        void main() {
          vec2 d = w.xz - vec2(${v(SPOT.x)}, ${v(SPOT.z)});
          float c = cos(uSheet.x), s = sin(uSheet.x);
          d = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
          vec2 half_ = vec2(${v(SHEET.wide / 2)}, ${v(SHEET.high / 2)} * mix(1., .62, uAir)), out_ = max(abs(d) - half_, 0.), in_ = half_ - abs(d);
          float soft = .035 + uSheet.y * .55, k = smoothstep(soft, -soft * .8, length(out_) - max(min(in_.x, in_.y), 0.));
          gl_FragColor = vec4(vec3(1. - k * mix(.55, .42, uAir) * uSheet.z), 1.);
        }
      `,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(TABLE.x, TABLE.high + 0.002, SPOT.z);
  shadow.renderOrder = 1;

  /* ---------- the sign: like the names of the rooms, but in the light of the lamp it stands on ---------- */
  const { t, wide, high } = writeSign();
  const letters = new THREE.Mesh(
    new THREE.PlaneGeometry(wide, high),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...own, tSign: { value: t } },
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader:
        'varying vec3 w; varying vec2 at; void main() { at = uv; w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }',
      fragmentShader:
        GLSL +
        EDGE +
        /* glsl */ `
        uniform sampler2D tSign;
        uniform float uLevel;
        varying vec3 w;
        varying vec2 at;
        void main() {
          vec2 grain = fwidth(at) * vec2(textureSize(tSign, 0));
          float soft = min(max(grain.x, grain.y), 1.) * .5, mask = smoothstep(.5 - soft, .5 + soft, texture2D(tSign, at).r);
          if (mask < .004) discard;
          vec3 col = (vec3(1., .56, .22) * 1.5 + .62) * uLevel;
          gl_FragColor = vec4(edge(col, mask) * lit(w) * uLight * (1. - fogAmt(w) * .55), mask);
        }
      `,
    }),
  );
  const middle = (LAMP.from + LAMP.to) / 2;
  letters.position.set(LAMP.x, LAMP.y + 0.11 + high / 2, middle);
  letters.frustumCulled = false;

  const group = [sheet, shadow, letters];
  scene.add(...group);

  /* ---------- every frame ---------- */
  const back = new THREE.Matrix4();
  const point = vec3();
  let angle = -Math.PI / 2;
  let rise = 0;

  const resume = {
    sheet,
    near: false, // whether someone stands at the table
    under: false, // whether the pointer is on the sheet
    held: false, // it is not on the table, because someone is reading it
    called: false, // someone asked for it from somewhere else, so it rises although nobody walked up to it
    /* they are at the table all of a sudden, so it is already on its way up, and turned to them */
    call() {
      resume.called = true;
      angle = null;
      rise = 0.3;
    },
    /* the picture of the page can come later: until then the paper is blank */
    async load() {
      const answer = await fetch(devicePixelRatio > 1 && !touch ? largeUrl : smallUrl);
      const picture = await createImageBitmap(await answer.blob(), { imageOrientation: 'flipY' });
      const page = new THREE.Texture(picture);
      Object.assign(page, {
        format: THREE.RedFormat,
        colorSpace: THREE.NoColorSpace,
        flipY: false,
        anisotropy: Math.min(16, renderer.capabilities.getMaxAnisotropy()),
        minFilter: THREE.LinearMipmapLinearFilter,
        generateMipmaps: true,
        needsUpdate: true,
      });
      own.tPage.value = page;
      renderer.initTexture(page);
      own.uPrinted.value = 1;
    },
    /*
      eye      where the visitor is
      viewer   where the picture is taken from. On foot that is behind him
      walking  whether they are on foot
      visible  whether they could see the table at all
      sees     whether nothing stands between two places
    */
    step(dt, { time, eye, viewer, ray, walking, active, visible, sees }) {
      for (const mesh of group) mesh.visible = visible;
      const [east, south] = [viewer.x - SPOT.x, viewer.z - SPOT.z];
      const far = Math.hypot(eye.x - SPOT.x, eye.z - SPOT.z);
      const here = walking && eye.x > 12.2; // not on the other side of the wall
      resume.near = visible && here && far < 4.4;
      resume.under = false;
      if (!visible) return;

      /* it lies so that you can read it, wherever you stand */
      if (still || angle === null) angle = towards(east, south);
      else angle += turnBy(angle, east, south, dt);
      const up = resume.called ? 1 : here ? smooth(5.4, 3.9, far) : 0;
      rise = still ? up : ease(rise, up, 3.2, dt);
      const lift = own.uHover.value + (still ? 0 : 0.14 * rise * Math.sin(time * 1.3));
      pose(sheet, { angle, rise, lift });
      sheet.updateMatrixWorld();

      if (active && far < 9) {
        const local = point.copy(ray.ray.origin).applyMatrix4(back.copy(sheet.matrixWorld).invert());
        const { x, y, z } = local;
        const way = point.copy(ray.ray.direction).transformDirection(back);
        const s = -z / way.z;
        resume.under =
          s > 0 &&
          Math.abs(x + way.x * s) < SHEET.wide / 2 + 0.03 &&
          Math.abs(y + way.y * s) < SHEET.high / 2 + 0.03 &&
          sees(eye, sheet.position);
      }
      own.uHover.value = ease(own.uHover.value, resume.under && !resume.held ? 1 : 0, 8, dt);
      own.uAir.value = clamp(rise);
      sheet.visible = !resume.held;
      own.uSheet.value.set(
        angle,
        sheet.position.y - TABLE.high,
        ease(own.uSheet.value.z, resume.held ? 0 : 1, 9, dt),
      );
      /* it comes to your end of the lamp, or the lamp would be in front of it */
      letters.position.z = middle + clamp((viewer.z - middle) * 0.6, -1.5, 1.5);
      letters.rotation.y = towards(viewer.x - letters.position.x, viewer.z - letters.position.z);
      own.uLevel.value = ease(own.uLevel.value, brightness(far), 4, dt);
    },
  };
  return resume;
}
