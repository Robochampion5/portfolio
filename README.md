# Portfolio

**[adarshsingh-portfolio.vercel.app](https://adarshsingh-portfolio.vercel.app)**

My portfolio: a dark concrete print room that you enter by holding a drop of ink until it falls. More than
120,000 particles print a new sculpture for every project as you scroll.

![A pearly ribbon sculpture over a pool of ink in a dark concrete room](public/share.jpg)

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev      # local server with live reload
npm run build    # production build in dist/
npm run preview  # serve that build
npm test         # the speed control against made-up machines
npm run check    # lint, formatting, tests and build
```

## Where things are

```
index.html               all the words on the page
404.html                 page not found
src/
  index.js               entry: the opening screen first, then the 3D page
  main.js                scroll, camera, light and the frame loop
  sections.js            one entry per section: sculpture, colours, camera
  quality.js             trades sharpness for speed to hold the screen's frame rate
  opening/               the ink drop, holding it, and the clock that starts when it lands
  scene/
    room.js              walls, wet floor, moving lights, mist, reflection
    shapes.js            the sculptures, as clouds of points
    particles.js         the particle simulation and how each bead is drawn
    fluid.js             air that the pointer stirs
    post.js              bloom and colour grade
  ui/                    scroll wheel, labels, small readouts
tests/                   plays made-up machines against quality.js
tools/bake/              path tracer that computes the light in the room
```

### Add a project

1. Write a `<section id="my-project">` in `index.html`, and a link to it in the header.
2. Write a function in `src/scene/shapes.js` that returns the sculpture's points, and add it to `makers`.
3. Add an entry with the same `id` to `src/sections.js`, in page order.

### Change the room

Edit `tools/bake/scene.py`, then run `npm run bake` (needs a C compiler, numpy and opencv-python). It takes a
few minutes.

## How it works

- **Particles.** Each bead keeps its position, speed and heat in floating point textures, and a fragment
  shader moves all of them every frame. Beads are drawn as points shaded to look like little balls.
- **Sculptures.** Points are sampled evenly over simple meshes. The two ribbons are pure maths instead: a torus
  turning in four dimensions, and a band tied in a trefoil knot.
- **Fluid.** The pointer pushes a small 2D fluid simulation, and the beads are carried by it. An invisible box
  holds them in.
- **Light.** The room's light is path traced ahead of time into two small images, so it costs nothing while the
  page runs. The floor reflection, moving edge lights and mist are live.
- **Speed.** The page measures the screen's refresh rate. If frames run late it tries a lower resolution, and
  keeps it only if that helps, because a battery saver can be the reason too. Press <kbd>F</kbd> to see the numbers.
- **Without 3D.** If WebGL or JavaScript is missing, the same content shows as a normal page. With reduced
  motion turned on, the opening is skipped and nothing drifts.

## Deploy

Every push to `main` goes live on Vercel. If the address ever changes, update `SITE_URL` in `vite.config.js`.

## Credits

- The opening and the particle room are inspired by [Brice Deguigne's site](https://www.bricelab.dev).
- [Three.js](https://threejs.org) (MIT).
- Fonts: [Geist Mono](https://github.com/vercel/geist-font) and [Iosevka](https://github.com/be5invis/Iosevka),
  cut down to the characters used here, under the SIL Open Font License. The licences are next to the fonts.
