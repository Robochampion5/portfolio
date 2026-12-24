// One entry per <section>, in page order: which sculpture it shows, its colours, and where the camera stands.
import * as THREE from 'three';

const STEEL = '#8fa6cf';
const PEARL = '#b4c4e6';

/*
  shape   index into the list of sculptures in scene/shapes.js
  ink     the project's colour, which also lights the room
  paper   colour of the plain beads
  bead    bead size
  camera  angle around the room in degrees, distance, height
  lookAt  height the camera looks at
*/
export const sections = [
  {
    id: 'top',
    name: 'Start',
    shape: 0,
    ink: '#6f97ff',
    paper: PEARL,
    bead: 1.02,
    camera: [0, 13.2, 1.7],
    lookAt: 3.15,
  },
  {
    id: 'about',
    name: 'About',
    shape: 7,
    ink: '#12b9ea',
    paper: PEARL,
    bead: 1.02,
    camera: [-17, 11.5, 1.8],
    lookAt: 3.1,
  },
  {
    id: 'nyaya-setu',
    name: 'Nyaya Setu',
    shape: 1,
    ink: '#ffb41f',
    paper: STEEL,
    bead: 1,
    camera: [-21, 11.6, 1.5],
    lookAt: 2.9,
  },
  {
    id: 'munimji',
    name: 'Munimji',
    shape: 2,
    ink: '#16c86c',
    paper: STEEL,
    bead: 0.92,
    camera: [19, 11.6, 2.9],
    lookAt: 2.75,
  },
  {
    id: 'will-it-sink',
    name: 'Will It Sink',
    shape: 3,
    ink: '#1f6cff',
    paper: STEEL,
    bead: 1.05,
    camera: [-19, 10.9, 2.3],
    lookAt: 2.1,
  },
  {
    id: 'parknear',
    name: 'ParkNear',
    shape: 4,
    ink: '#ff2f8b',
    paper: STEEL,
    bead: 0.98,
    camera: [25, 10.4, 4.2],
    lookAt: 2.3,
  },
  {
    id: 'open-source',
    name: 'Open source',
    shape: 5,
    ink: '#8a55ff',
    paper: STEEL,
    bead: 0.95,
    camera: [-14, 11.8, 2.1],
    lookAt: 3,
  },
  {
    id: 'contact',
    name: 'Contact',
    shape: 6,
    ink: '#6f97ff',
    paper: '#a9b9dc',
    bead: 0.84,
    camera: [0, 12.2, 1.35],
    lookAt: 3,
  },
];

/* the same colours, ready for the graphics card */
export const looks = sections.map(({ ink, paper, bead }) => ({
  ink: new THREE.Color(ink),
  paper: new THREE.Color(paper),
  bead,
}));
