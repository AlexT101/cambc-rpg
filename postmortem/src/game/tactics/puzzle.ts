import type { Puzzle } from './rules';

/**
 * The Tactics Table's puzzle, checked with `node scripts/tactics-solve.ts`. Rows from the top: `.` floor, `#` wall,
 * `O` hole. Ours are team 0. Vendetta and Prism, wounded, against Cassi & Issac and Varg, with three rounds to win.
 * Issac is a wall of health that dies with Cassi; Varg shields on his first turn unless he dies before it; Cassi waits
 * over the chasm. Our health is set where it is barely winnable (325 for Vendetta: 300 leaves 2 of 105 first moves
 * winning, 350 leaves 14).
 */
export const PUZZLE: Puzzle = {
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
};
