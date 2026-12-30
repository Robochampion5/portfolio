# Portfolio

**[adarshsingh-portfolio.vercel.app](https://adarshsingh-portfolio.vercel.app)**

My portfolio is a building: nine dark concrete rooms on one floor, with a project in each. Scroll and you ride
through all of them, or press <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> and walk. More than 120,000 beads
fly ahead of you through the doors and become a new sculpture in every room. The way out of the last room leads back
into the first.

![A robot arm printing a pearly ribbon sculpture in a dark concrete hall](public/share.jpg)

![The builder in mid-air: a student in a blue hoodie, with headphones and soles in three colours](docs/builder.jpg)

On foot you are the builder. He runs, jumps, climbs, swims and dives, he puts his hood up when it rains, and he brings
his own torch for the dark room.

## The floor

![The floor as a model: nine rooms, each lit in its own colour](docs/floor.jpg)

It is a B2 press sheet at 1:100, so 70.7 by 50 metres. The dotted line is the ride. This picture is the index of the
site: press <kbd>M</kbd> and the building opens up, with everything in it still moving.

| Room         | What happens there                                                                             |
| ------------ | ---------------------------------------------------------------------------------------------- |
| Start        | A robot arm prints the first sculpture, touches it up, and follows your pointer                |
| About        | The lights go out and your pointer is a torch. The towers are my year on GitHub, one per day   |
| Nyaya Setu   | Two squares held level by a bridge over black water                                            |
| Munimji      | Eight ribs that fan out like the awning of a shop                                              |
| Will It Sink | Glass doors close and the room floods over your head, and the car hangs in the middle of it    |
| Drying line  | Five cloth prints that sway and lead to their rooms. On the table lies my resume, to pick up   |
| ParkNear     | A car park whose columns slipped off the grid                                                  |
| Open source  | Two branches that leave the main line and are merged again                                     |
| Contact      | An echo wall. Behind it the beads fly home, turn back into a drop, and everything starts again |

Every sculpture faces you. Walk around it and it turns along, so you never see its back.

Every door has a frame of light in the colour of the room behind it, with the name of that room above. The frames are
soft from far away and get brighter as you come closer.

The daylight follows the clock in Bangalore. Add `?time=18:10` to the address to see another hour.

### Getting around

| Key                          |                                                                         |
| ---------------------------- | ----------------------------------------------------------------------- |
| Scroll                       | Ride through the floor, in either direction                             |
| <kbd>W A S D</kbd> or arrows | Walk. Scroll again to carry on with the ride                            |
| <kbd>Shift</kbd>             | Run                                                                     |
| <kbd>Space</kbd>             | Jump. The longer you hold it, the higher. In front of an edge he climbs |
| <kbd>C</kbd>                 | In the water: dive. <kbd>Space</kbd> brings him up, and then out of it  |
| Look up or down under water  | Swim that way                                                           |
| Click, while you walk        | Look around with the mouse, like in a game                              |
| Drag                         | Look around while you walk                                              |
| <kbd>M</kbd>                 | Floor plan. Click a room to go there                                    |
| <kbd>E</kbd>                 | At the table: read my resume                                            |
| <kbd>F</kbd>                 | Frames per second, and how sharp the picture is                         |

After that click the cursor is a dot in the middle of the screen, and moving the mouse turns you. <kbd>A</kbd> and
<kbd>D</kbd> then step sideways, a click goes where the dot is, and <kbd>E</kbd> presses the first button of the room
you are in. <kbd>Esc</kbd> brings the cursor back. The floor plan and the resume do that as well, for as long as they are
open.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev      # local server with live reload
npm run build    # production build in dist/
npm run preview  # serve that build
npm test         # runs, jumps and swims through the building, floods it, and tests the speed control
npm run check    # lint, formatting, tests and build
```

## Where things are

```
index.html               all the words on the page
404.html                 page not found
src/
  index.js               entry: the opening screen first, then the 3D page
  main.js                loads everything, connects it, and runs the frame loop
  rooms.js               one entry per room: sculpture, colours, where you stand
  director.js            which room is on: words, flying beads, light, the second drop
  ride.js                the camera's way through all rooms, worked out from the plan
  flight.js              the beads' way to any room: the shortest one through the doors
  walk.js                the body on foot: running, jumping, climbing, swimming, and everything that stops it
  gaps.js, glass.js      cracks nobody fits through, and the glass in the windows: he bumps into both
  moves.js               how his joints move while he does that
  look.js                looking around with the mouse, and when the cursor has to come back
  sight.js               whether you can see something, or a wall is in between
  facing.js              how a sculpture turns to follow you
  flood.js               the stepwell as a tank: when it fills, when its doors open
  exits.js               the ways out of every room: where they are, and where they lead
  table.js               the resume on its table: how it lies, rises and gets into your hands
  camera.js              rides along, or follows him from behind, and moves smoothly from one to the other
  arm.js                 what it hangs on behind him: shorter where there are walls, and in time
  scroll.js, quality.js  scroll position; sharpness traded for speed
  opening/               the drop, holding it, and the clock that starts when it lands
  scene/
    building.js          walls, wet floors, lamps, running lights, reflection
    frames.js            the frames of light around the doors, and the names above them
    air.js, sky.js       mist, light shafts, dust; daylight by the clock
    particles.js         the particle simulation and how each bead is drawn
    shapes.js            the sculptures, as clouds of points
    robot.js             the arm: joints, behaviour, materials
    character.js         the builder: his clothes, his light, his shadow
    bits.js              what flies when he moves: pixels from his soles, drops, bubbles, rings on the wet floor
    torch.js, city.js    the torch and its shadows; the GitHub year
    water.js, waves.js   the water: its surface from above and below, natural waves, the light they focus
    spouts.js, gates.js  what fills the stepwell; the glass doors that keep the water in
    model.js, mini.js    the floor as a model, cut open and seen from above; the mini map
    posters.js           cloth prints on the line. poster-art.js draws them
    resume.js            the sheet on the table, its shadow, and the sign above the lamp
    fluid.js, post.js    air that the pointer stirs; bloom and colour grade
  ui/                    index and mini map, reading the resume, scroll wheel, labels, readouts, the dot
tests/                   rides, runs, jumps and swims through the building; made-up slow machines
tools/
  bake/                  the building itself, and the path tracer that computes its light
  robot/                 the model of the robot arm, as a Blender script
  character/             the model of the builder
  resume.py              turns the PDF of the resume into the sheet on the table
```

### Add or change a room

1. Write its words as a `<section>` in `index.html`, and add an entry with the same `id` to `src/rooms.js`.
2. Write a function in `src/scene/shapes.js` that returns the sculpture's points, and add it to `makers`.
3. Change the walls in `tools/bake/floor.py`, the outlines in `src/ui/plan.js` and the doors in `src/exits.js`, then
   run `npm run bake`. It needs a C compiler, numpy, scipy and opencv-python, and takes about a quarter of an hour.
   `npm test` tells you if a wall is in the way, or if a door leads somewhere else than it says.

`npm run robot` rebuilds the arm (needs `pip install bpy`), `npm run character` rebuilds the builder, and `npm run year`
reads the past year from GitHub.

### Update the resume

Replace `public/Adarsh_Singh_Resume.pdf` with the new one (a single A4 page) and run `npm run resume`. It needs
`pip install pymupdf pillow`. If you forget the second step, `npm test` tells you.

## How it works

- **Beads.** Each bead keeps its position, speed and heat in floating point textures, and a fragment shader moves all
  of them every frame. Between two rooms they follow a curve through the doors in five twisting strands. A sculpture
  that turns towards you carries its beads along like a turntable, so it stays sharp while it moves.
- **Keeping up with you.** The beads take the shortest way through the doors, from wherever they are, so they can turn
  round in the middle of a flight. On foot they set off as soon as you head for a door. If you jump to another room
  they come in from just around the corner, and the sculpture stands after about a second and a half.
- **The body.** Movement is worked out in steps of a hundredth of a second, so a jump is the same on every screen. He is
  at full speed after a sixth of a second. You can still jump a moment after you ran off an edge, a jump you ask for a
  moment too early counts as well, and he falls faster than he rises. Low ledges he takes in his stride, and he pulls
  himself up on anything up to 1.4 metres above his feet. In the water he drifts, floats and sinks like a body does.
- **The builder.** 176 small parts on 24 joints, modelled in one script without any 3D program. There are no recorded
  animations: his feet are put on the ground first and his legs follow, so they never slide, and every pose is mixed from
  what the body does at that moment. The folds in his hoodie are drawn by the graphics card. He takes a tiny picture of
  his surroundings, one side in every frame, and that is what lights him.
- **Camera.** It hangs on an arm behind his right shoulder. The arm gets shorter before it touches a wall, also when you
  only turn towards one, and it stays on his side of the surface when he swims.
- **Building.** The plan is a list of boxes in one Python file. The same file feeds the path tracer, the ride, the
  walls you bump into and the lines of light along the edges.
- **Light.** Daylight, lamps and the glow of the sculptures are traced separately into three small images and mixed
  live. That is how the time of day can change and a room can go dark without tracing anything again. Reflections, the
  torch and the robot's shadow are live.
- **Doors.** The light that a frame throws on the concrete and the wet floor is worked out exactly for every pixel, with
  the formula for a thin straight lamp. The light itself is drawn as a flat ribbon that always faces you, shaded as if
  it were a round tube, so its edges stay smooth from any distance.
- **Robot.** Modelled in Blender by a script. The page works out its joints for every frame from where the nozzle has
  to be, and gives them weight, so they speed up and slow down like the real thing.
- **Water.** Thirty waves that travel at their true speed, on top of a simulation that rain, spouts, your pointer and
  your feet push around. A sheet of light rays goes through those waves, so the bright net on the floor is the real
  one. Seen from below, the surface is a round window with a mirror around it, as it is in nature. Water swallows red
  before blue, and it is measured along every line of sight, so half of the picture can be under water.
- **Resume.** The sheet on the table is part of the 3D scene. When you pick it up, the real page takes its place: a CSS
  transform puts it exactly where the camera sees the sheet, and then carries it to the middle of the screen. So the
  letters are sharp all the way, and at the end it is text you can select, with links that work.
- **Map.** The index and the mini map draw the building itself, with its real light, cut off at 2.7 metres. The beads in
  it are the real ones too, so you can watch them fly from room to room.
- **Speed.** The page measures the screen's refresh rate. If frames run late it tries a lower resolution, and keeps it
  only if that helps, because a battery saver can be the reason too.
- **Without 3D.** If WebGL or JavaScript is missing, the same content shows as a normal page. With reduced motion
  turned on, the opening is skipped, nothing drifts, and the camera cuts from room to room.

## Deploy

Every push to `main` goes live on Vercel. If the address ever changes, update `SITE_URL` in `vite.config.js`.

## Credits

- The opening and the particle room are inspired by [Brice Deguigne's site](https://www.bricelab.dev).
- [Three.js](https://threejs.org) (MIT).
- Fonts: [Geist Mono](https://github.com/vercel/geist-font) and [Iosevka](https://github.com/be5invis/Iosevka),
  cut down to the characters used here, under the SIL Open Font License. The licences are next to the fonts.
