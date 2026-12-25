// The floor plan in numbers, for the model in scene/model.js: the outline of every room, and the doors.
// It is a B2 press sheet at 1:100: one unit is a metre, the first number runs east and the second runs south.

/* the space you can walk in, room by room, and where its name goes: x, z and height */
export const ROOMS = [
  {
    id: 'start',
    name: 'Start',
    sign: [-10.9, 8.2],
    shape: 'M-11.5-9.7H11.5V14.1H-6.9L-11.5 9.5Z',
  },
  {
    id: 'about',
    name: 'About',
    sign: [-34.9, 12.4, 2.7],
    shape: 'M-15.05 2.2A8.55 8.55 0 1 1-32.15 2.2A8.55 8.55 0 1 1-15.05 2.2Z',
  },
  {
    id: 'nyaya-setu',
    name: 'Nyaya Setu',
    sign: [-34.6, -14.6],
    shape: 'M-35.35-23.3H-12.1V-10.3H-35.35Z',
  },
  {
    id: 'munimji',
    name: 'Munimji',
    sign: [-10.9, -14.4],
    shape: 'M-11.5-23.3H11.5V-10.3H-11.5Z',
  },
  {
    id: 'will-it-sink',
    name: 'Will It Sink',
    sign: [12.6, -14.4],
    shape: 'M12.1-23.3H35.35V-10.3H12.1Z',
  },
  {
    id: 'line',
    name: 'Drying line',
    sign: [13.2, 6.2],
    shape: 'M12.1-9.7H30.6L29.85-7.5A23 23 0 0 1 29.85 11.9L35.35 14.4H12.1Z',
  },
  {
    id: 'parknear',
    name: 'ParkNear',
    sign: [13.2, 22.6],
    shape: 'M12.1 14.4H35.35V26.7H12.1Z',
  },
  {
    id: 'open-source',
    name: 'Open source',
    sign: [-10.9, 22.9],
    shape: 'M-11.5 14.7H11.5V26.7H-11.5Z',
  },
  {
    id: 'contact',
    name: 'Contact',
    sign: [-19.6, 22.9],
    shape: 'M-12.1 14.7V26.7H-24.6A5.55 5.8 0 0 1-24.6 14.9V14.7Z',
  },
];

/* doorways and passages between them */
export const WAYS =
  'M-15.6.2H-11.2V4.2H-15.6Z M-35.35-9.7H-25.9V-5.9L-29.4-3.6-31.6-2.9H-35.35Z M-32.4-10.6H-28.6V-9.4H-32.4Z ' +
  'M-12.4-18.6H-11.2V-13H-12.4Z M11.2-20.2H12.4V-13.4H11.2Z M25.8-10.6H30.4V-9.4H25.8Z M11.2-4.4H12.4V9.6H11.2Z ' +
  'M11.2 17.1H12.4V24.3H11.2Z M-12.4 17.4H-11.2V24H-12.4Z M-17.75 13.9H-13.35V15H-17.75Z ' +
  'M-19.3 10.2H-11.8L-11 10.4-7.8 13.6-7.4 14.1H-19.3Z';

/* every door: its two ends on the floor, x and z, and the rooms on either side */
export const DOORS = [
  [-32.4, -10, -28.6, -10, 'about', 'nyaya-setu'],
  [-11.8, -18.6, -11.8, -13, 'nyaya-setu', 'munimji'],
  [11.8, -20.2, 11.8, -13.4, 'munimji', 'will-it-sink'],
  [25.8, -10, 30.4, -10, 'will-it-sink', 'line'],
  [11.8, -4.4, 11.8, -0.55, 'start', 'line'],
  [11.8, 0.35, 11.8, 4.25, 'start', 'line'],
  [11.8, 5.15, 11.8, 9.6, 'start', 'line'],
  [11.8, 17.1, 11.8, 24.3, 'parknear', 'open-source'],
  [-11.8, 17.4, -11.8, 24, 'open-source', 'contact'],
  [-17.75, 14.4, -13.35, 14.4, 'contact', 'start'],
  [-10.85, 10.55, -7.95, 13.45, 'contact', 'start'],
  [-11.8, 0.2, -11.8, 4.2, 'start', 'about'],
];
