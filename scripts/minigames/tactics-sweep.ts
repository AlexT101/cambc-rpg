// The Tactics Table's difficulty dial: `node scripts/minigames/tactics-sweep.ts [level | puzzle.json] '{"0":[200,250,300]}'`
// re-solves a puzzle with each combination of health values, given by unit index (as listed in the puzzle, from 0),
// and prints for each whether it can be won, its winning first moves and first two turns, and how the obvious lines
// fare. Lowering our health until it's only just winnable is the usual way to tune a level.
import { readFileSync } from 'node:fs';
import { analyze } from './tactics-solve.ts';
import { PUZZLES } from '../../src/game/tactics/puzzle.ts';
import type { Puzzle } from '../../src/game/tactics/rules.ts';

const arg = process.argv[2];
const base: Puzzle = /^\d+$/.test(arg) ? PUZZLES[+arg] : JSON.parse(readFileSync(arg, 'utf8'));
const grid: Record<string, number[]> = JSON.parse(process.argv[3]);
const keys = Object.keys(grid);
let combos: number[][] = [[]];
for (const k of keys) combos = combos.flatMap(c => grid[k].map(v => [...c, v]));
for (const c of combos) {
  const p: Puzzle = structuredClone(base);
  keys.forEach((k, i) => (p.units[+k].hp = c[i]));
  const s = analyze(p, false);
  const lines = `nearest ${s.nearest}, weakest ${s.weakest}, AI ${s.ai}${s.twins ? `, rush Cassi ${s.twins}` : ''}`;
  console.log(keys.map((k, i) => `${p.units[+k].k}=${c[i]}`).join(' ').padEnd(28),
    s.ok ? `winnable in ${s.shortest}; first moves ${s.w1}/${s.n1}, first two turns ${s.w2}/${s.n2}; ${lines}` : 'unwinnable', `(${s.ms} ms)`);
}
