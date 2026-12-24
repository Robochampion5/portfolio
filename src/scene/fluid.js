// Fluid simulation: a 2D velocity field that the pointer pushes around ("stable fluids").
import * as THREE from 'three';
import { touch } from '../device.js';
import { clamp } from './shared.js';
export const GRID = touch ? [176, 110] : [320, 200];
export const HALF = [5.6, 3.5]; // half the size, in metres, of the sheet it lives on
const [W, H] = GRID,
  STEPS = touch ? 8 : 14,
  SIZE = `vec2(${(HALF[0] * 2).toFixed(2)}, ${(HALF[1] * 2).toFixed(2)})`;

export function buildFluid(renderer) {
  const rt = () => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
  let v0 = rt(),
    v1 = rt(),
    p0 = rt(),
    p1 = rt();
  const tmp = rt();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)),
    world = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  quad.frustumCulled = false;
  world.add(quad);
  const mat = (body, extra = {}) =>
    new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { a: { value: null }, b: { value: null }, ...extra },
      vertexShader: /* glsl */ `
      varying vec2 u;
      void main() {
        u = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
      fragmentShader:
        /* glsl */ `
      uniform sampler2D a, b;
      varying vec2 u;
      const vec2 X = vec2(1. / ${W}., 0.), Y = vec2(0., 1. / ${H}.);
      \n
    ` + body,
    });
  const drive = { m: { value: new THREE.Vector4() }, dt: { value: 0.016 }, k: { value: 0 }, t: { value: 0 } };
  /* three slow wanderers keep the air moving when nobody touches it */
  const stir = /* glsl */ `
    uniform vec4 m;
    uniform float dt, k, t;
    vec2 spot(float i) {
      float q = t * (.23 + .05 * i) + i * 2.1;
      return vec2(.5 + .17 * sin(q * 1.3 + i), .46 + .25 * sin(q + i * 1.7));
    }
    vec2 stir(vec2 u, float i) {
      float q = t * (.23 + .05 * i) + i * 2.1;
      vec2 d = (u - spot(i)) * ${SIZE},
        dir = normalize(vec2(cos(q * 1.3 + i) * 2.5, cos(q + i * 1.7) * 1.75) + 1e-4);
      return (dir + 1.5 * vec2(-d.y, d.x) * (mod(i, 2.) * 2. - 1.)) * exp(-dot(d, d) * 3.4);
    }
  `;
  const advect = mat(
    stir +
      /* glsl */ `
    void main() {
      vec2 v = texture2D(a, u - texture2D(a, u).xy * dt / ${SIZE}).xy * exp(-dt * .95),
        d = (u - m.xy) * ${SIZE};
      v += m.zw * exp(-dot(d, d) * 5.) * k + (stir(u, 0.) + stir(u, 1.) + stir(u, 2.)) * dt * 1.7;
      vec2 e = smoothstep(vec2(0.), vec2(.05), u) * smoothstep(vec2(1.), vec2(.95), u);
      gl_FragColor = vec4(v * e.x * e.y, 0., 1.);
    }
  `,
    drive,
  );
  const spin = mat(/* glsl */ `
    void main() {
      gl_FragColor = vec4(.5
        * (texture2D(a, u + X).y - texture2D(a, u - X).y - texture2D(a, u + Y).x
        + texture2D(a, u - Y).x), 0., 0., 1.);
    }
  `);
  const confine = mat(
    /* glsl */ `
    // vorticity confinement: keeps the small curls alive
    uniform float dt;
    void main() {
      float c = texture2D(b, u).x;
      vec2 g = vec2(abs(texture2D(b, u + X).x) - abs(texture2D(b, u - X).x),
        abs(texture2D(b, u + Y).x) - abs(texture2D(b, u - Y).x));
      g /= length(g) + 1e-4;
      gl_FragColor = vec4(texture2D(a, u).xy + vec2(g.y, -g.x) * c * 13. * dt, 0., 1.);
    }
  `,
    { dt: drive.dt },
  );
  const divergence = mat(/* glsl */ `
    void main() {
      gl_FragColor = vec4(.5
        * (texture2D(a, u + X).x - texture2D(a, u - X).x + texture2D(a, u + Y).y
        - texture2D(a, u - Y).y), 0., 0., 1.);
    }
  `);
  const pressure = mat(/* glsl */ `
    void main() {
      gl_FragColor = vec4((texture2D(a, u + X).x + texture2D(a, u - X).x + texture2D(a, u + Y).x
        + texture2D(a, u - Y).x - texture2D(b, u).x) * .25, 0., 0., 1.);
    }
  `);
  const project = mat(/* glsl */ `
    void main() {
      gl_FragColor = vec4(texture2D(a, u).xy - .5
        * vec2(texture2D(b, u + X).x - texture2D(b, u - X).x,
        texture2D(b, u + Y).x - texture2D(b, u - Y).x), 0., 1.);
    }
  `);
  const run = (m, a, b, to) => {
    m.uniforms.a.value = a.texture;
    m.uniforms.b.value = b && b.texture;
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(world, cam);
  };
  const pointer = { x: 0.5, y: 0.5, vx: 0, vy: 0 };

  return {
    pointer,
    get field() {
      return v0.texture;
    },
    get target() {
      return v0;
    },
    step(dt, t) {
      drive.dt.value = dt;
      drive.t.value = t;
      drive.m.value.set(pointer.x, pointer.y, clamp(pointer.vx, -18, 18), clamp(pointer.vy, -18, 18));
      drive.k.value = Math.min(1, dt * 10);
      run(advect, v0, null, v1);
      run(spin, v1, null, tmp);
      run(confine, v1, tmp, v0);
      run(divergence, v0, null, tmp);
      for (let i = 0; i < STEPS; i++) {
        run(pressure, p0, tmp, p1);
        [p0, p1] = [p1, p0];
      }
      run(project, v0, p0, v1);
      [v0, v1] = [v1, v0];
      renderer.setRenderTarget(null);
      const fade = Math.exp(-dt * 14);
      pointer.vx *= fade;
      pointer.vy *= fade;
    },
  };
}
