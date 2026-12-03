import type { Puzzle } from './rules';

/**
 * The Tactics Table's puzzles, one a level, each checked with `node scripts/minigames/tactics-solve.ts [level]`. Rows from the
 * top: `.` floor, `#` wall, `O` hole. Ours are team 0; within a team, champions act in the order listed.
 */
export const PUZZLES: Puzzle[] = [
  /**
   * The Twins. Vendetta and Prism, wounded, against Cassi & Issac and Varg, with three rounds to win. Issac is a wall
   * of health that dies with Cassi; Varg shields on his first turn unless he dies before it; Cassi waits over the
   * chasm.
   */
  {
    name: 'The Twins',
    rows: [
      '.......',
      '.......',
      'OOO.OOO',
      '.......',
      '.......',
      '.......',
    ],
    units: [
      { k: 'vendetta', team: 0, x: 2, y: 4, hp: 325 },
      { k: 'prism', team: 0, x: 4, y: 5, hp: 250 },
      { k: 'cassi', team: 1, x: 3, y: 0, hp: 200 },
      { k: 'issac', team: 1, x: 2, y: 3, hp: 500 },
      { k: 'varg', team: 1, x: 4, y: 3, hp: 250 },
    ],
    first: 0,
    rounds: 3,
  },
  /**
   * The Quake. Tavi, Stellar and Willow, all ranged and wounded, against Marcella, Ren and Ryth across a broken
   * chasm; they move first. Ryth's quake takes two of ours if it lands, so it has to be stunned before its turn;
   * Stellar's burst catches all three while they stand together. Marcella can't be stunned, and Ren, the weakest, is
   * the wrong first target.
   */
  {
    name: 'The Quake',
    rows: [
      '.......',
      '.......',
      'OO.O.OO',
      '.......',
      '.......',
      '.......',
    ],
    units: [
      { k: 'tavi', team: 0, x: 1, y: 4, hp: 300 },
      { k: 'stellar', team: 0, x: 3, y: 5, hp: 250 },
      { k: 'willow', team: 0, x: 5, y: 4, hp: 250 },
      { k: 'marcella', team: 1, x: 2, y: 1, hp: 350 },
      { k: 'ren', team: 1, x: 4, y: 1, hp: 250 },
      { k: 'ryth', team: 1, x: 3, y: 0, hp: 400 },
    ],
    first: 1,
    rounds: 3,
  },
  /**
   * The Hunt. Vendetta alone against Varg, Willow and Prism, among pillars. A kill readies Vendetta's Reset and Dash:
   * Varg's death pays for the dash to Willow before she can heal Prism, and Willow's for the dash to Prism.
   */
  {
    name: 'The Hunt',
    rows: [
      '.......',
      '...#...',
      '.#...#.',
      '...#...',
      '.......',
    ],
    units: [
      { k: 'vendetta', team: 0, x: 0, y: 3, hp: 250 },
      { k: 'prism', team: 1, x: 6, y: 0, hp: 65 },
      { k: 'varg', team: 1, x: 0, y: 2, hp: 65 },
      { k: 'willow', team: 1, x: 0, y: 1, hp: 130 },
    ],
    first: 0,
    rounds: 3,
  },
  /**
   * The Cleave. Varg and Willow against four. Varg's attacks also hit every foe next to the target, and three of
   * theirs stand together: Varg shields and holds back, and one turn with Reset at Tavi takes all three.
   */
  {
    name: 'The Cleave',
    rows: [
      '#.....#',
      '.......',
      'OO...OO',
      '.......',
      '.......',
    ],
    units: [
      { k: 'varg', team: 0, x: 1, y: 4, hp: 300 },
      { k: 'willow', team: 0, x: 4, y: 4, hp: 200 },
      { k: 'stellar', team: 1, x: 0, y: 1, hp: 50 },
      { k: 'tavi', team: 1, x: 3, y: 1, hp: 100 },
      { k: 'vesper', team: 1, x: 3, y: 0, hp: 50 },
      { k: 'ryth', team: 1, x: 4, y: 0, hp: 50 },
    ],
    first: 0,
    rounds: 3,
  },
  /**
   * Ruin. Heart of Ruin, Marcella and Prism against Varg, Tavi and Ren; they move first. Heart of Ruin hits harder the
   * more it is hurt: it shields and waits, and its Slam, landing between two foes once it is nearly dead, finishes
   * the fight. Slamming early loses it.
   */
  {
    name: 'Ruin',
    rows: [
      '.......',
      'OO.O.OO',
      '.......',
      'OO.O.OO',
      '.......',
    ],
    units: [
      { k: 'heart', team: 0, x: 1, y: 4, hp: 150 },
      { k: 'marcella', team: 0, x: 5, y: 4, hp: 200 },
      { k: 'prism', team: 0, x: 0, y: 4, hp: 150 },
      { k: 'varg', team: 1, x: 4, y: 0, hp: 300 },
      { k: 'tavi', team: 1, x: 5, y: 0, hp: 150 },
      { k: 'ren', team: 1, x: 6, y: 0, hp: 150 },
    ],
    first: 1,
    rounds: 3,
  },
];
