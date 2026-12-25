// One entry per room, in the order you pass through them: which sculpture it shows, its colours, and where you stand.
import * as THREE from 'three';

const STEEL = '#8fa6cf';
const PEARL = '#b4c4e6';

/*
  shape   index into the list of sculptures in scene/shapes.js. The drying line has none: the beads fly past
  stage   where the sculpture stands: x, floor height, z. The same numbers as in tools/bake/floor.py
  front   the way the sculpture faces, in degrees: 0 is south, 90 is east
  ink     the room's colour, which also lights it
  paper   colour of the plain beads
  bead    bead size
  camera  where the ride stops
  look    what it looks at, and the angle of view
  via     a spot on the way through the building that belongs to this stop, if that is not the nearest one
  stay    how much of the section you stand still, from 0 to 1. The default is 0.2
*/
export const rooms = [
  {
    id: 'start',
    name: 'Start',
    shape: 0,
    stage: [0, 0, 0],
    front: 0,
    ink: '#6f97ff',
    paper: PEARL,
    bead: 1.02,
    camera: [0, 1.7, 12.4],
    look: [0, 3.15, 0],
    fov: 41,
  },
  {
    id: 'about',
    name: 'About',
    shape: 7,
    stage: [-23.6, 0, 2.2],
    front: 100,
    ink: '#12b9ea',
    paper: PEARL,
    bead: 1.02,
    camera: [-15.7, 2.3, 3.0],
    look: [-23.6, 2.75, 2.2],
    fov: 52,
    stay: 0.4,
  },
  {
    id: 'nyaya-setu',
    name: 'Nyaya Setu',
    shape: 1,
    stage: [-23.9, 0, -18.7],
    front: -33,
    ink: '#ffb41f',
    paper: STEEL,
    bead: 1,
    camera: [-33.0, 1.9, -11.9],
    look: [-23.9, 2.9, -18.7],
    fov: 42,
  },
  {
    id: 'munimji',
    name: 'Munimji',
    shape: 2,
    stage: [0.6, 0, -16.6],
    front: -91,
    ink: '#16c86c',
    paper: STEEL,
    bead: 0.92,
    camera: [-9.9, 2.7, -13.3],
    look: [0.6, 2.75, -16.6],
    fov: 42,
  },
  {
    id: 'will-it-sink',
    name: 'Will It Sink',
    shape: 3,
    stage: [26, -2, -18.2],
    front: -45,
    ink: '#1f6cff',
    paper: STEEL,
    bead: 1.05,
    camera: [15.3, 1.9, -12.7],
    look: [26, 0.4, -18.2],
    fov: 42,
    stay: 0.6,
  },
  {
    id: 'line',
    name: 'Drying line',
    shape: null,
    stage: [27.5, 0, 2.2],
    front: -90,
    ink: '#c9d2e6',
    paper: STEEL,
    bead: 1,
    camera: [20.3, 1.75, -4.6],
    via: [25.6, -4],
    look: [30.2, 2.15, 3.6],
    fov: 46,
  },
  {
    id: 'parknear',
    name: 'ParkNear',
    shape: 4,
    stage: [24.4, 0, 20.3],
    front: 176,
    ink: '#ff2f8b',
    paper: STEEL,
    bead: 0.98,
    camera: [20.4, 3.9, 10.3],
    look: [24.4, 2.3, 20.3],
    fov: 42,
  },
  {
    id: 'open-source',
    name: 'Open source',
    shape: 5,
    stage: [0, 0, 20.7],
    front: 121,
    ink: '#8a55ff',
    paper: STEEL,
    bead: 0.95,
    camera: [10.9, 2.2, 17.3],
    look: [0, 3, 20.7],
    fov: 42,
  },
  {
    id: 'contact',
    name: 'Contact',
    shape: 6,
    stage: [-24, 0, 20.7],
    front: 90,
    ink: '#6f97ff',
    paper: '#a9b9dc',
    bead: 0.84,
    camera: [-12.9, 1.45, 20.7],
    look: [-24, 3, 20.7],
    fov: 42,
  },
];

export const indexOf = (id) => rooms.findIndex((room) => room.id === id);

/* the same colours, ready for the graphics card */
export const looks = rooms.map(({ ink, paper, bead }) => ({
  ink: new THREE.Color(ink),
  paper: new THREE.Color(paper),
  bead,
}));

/* which room a point on the floor belongs to */
const GRID = [
  'nyaya-setu',
  'munimji',
  'will-it-sink',
  'about',
  'start',
  'line',
  'contact',
  'open-source',
  'parknear',
].map(indexOf);
export function roomAt(x, z) {
  const across = x < -11.8 ? 0 : x < 11.8 ? 1 : 2;
  const down = z < -10 ? 0 : z < 14.4 ? 1 : 2;
  return GRID[down * 3 + across];
}
