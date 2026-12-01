// The Rec Deck's cabinets, in the order they stand on the deck.
// To add a game: write ship/cabinets/<id>.js and add an entry here with a `load` that imports it.
// Entries without `load` show an "installing" screen; `broken: true` makes an OUT OF ORDER cabinet.

export const CABINETS = [
  {
    id: 'pinball',
    title: 'SOLAR PINBALL',
    tag: '1P · 3 BALLS',
    color: '#ffc857',
    credit: 'BUILT WITH CANVAS 2D + HAND-ROLLED PHYSICS',
    load: () => import('./cabinets/pinball.js'),
  },
  {
    id: 'pong',
    title: 'ORBIT PONG',
    tag: '1P VS CPU · FIRST TO 7',
    color: '#4cf0ff',
    credit: 'BUILT WITH CANVAS 2D + A LITTLE GRAVITY',
    load: () => import('./cabinets/pong.js'),
  },
  {
    id: 'broken',
    title: '▒▒▒▒▒▒',
    tag: 'OUT OF ORDER',
    color: '#ff5d73',
    credit: 'MAINTENANCE TICKET #0042 · PARTS ON BACKORDER',
    broken: true,
  },
];
