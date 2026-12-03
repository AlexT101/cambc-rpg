// The Tactics Table's layout search: `node scripts/minigames/tactics-gen.ts spec.json [tries] [seed]` places a spec's champions
// at random (a board from its list, each champion on a free tile in its allowed rows, a health from its list), runs
// the solver on each layout (`scripts/minigames/tactics-solve.ts`) and keeps those that can be won while the obvious lines
// (hit the nearest, hit the weakest, rush Cassi, our side as the AI) all lose. Each kept layout is printed with its
// numbers and written as a puzzle file to OUT (`.tmp/gen` by default), ready for the solver, the sweep and the replay;
// at the end, the kept ones hardest first (fewest winning first moves) and a tally of what was rejected.
//
// A spec (see scripts/minigames/tactics-gen.example.json):
//   { "name": "The Cleave", "rounds": 3, "first": 0,          // first: 0 we start, 1 they do
//     "boards": [["#.....#", ".......", "OO...OO", ".......", "......."], ...],   // . floor, # wall, O hole
//     "units": [{ "k": "varg", "team": 0, "hp": [250, 400], "rows": [3, 4] }, ...] }   // in acting order per team
//
// Then pick one by hand for a clear idea (read its winning line with the solver), tune its health with
// `scripts/minigames/tactics-sweep.ts`, and copy it into `src/game/tactics/puzzle.ts`. Most specs reject most layouts:
// a few hundred tries, a few seconds to minutes, is the usual run; a big side (3v3) is slower per try.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { analyze } from './tactics-solve.ts';
import type { Kind, Puzzle } from '../../src/game/tactics/rules.ts';

interface Spec { name: string; rounds: number; first?: 0 | 1; boards: string[][]; units: { k: Kind; team: 0 | 1; hp: number[]; rows: number[] }[] }
const spec: Spec = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const tries = Number(process.argv[3] ?? 200);
let seed = Number(process.argv[4] ?? 1);
const out = process.env.OUT ?? '.tmp/gen';
mkdirSync(out, { recursive: true });

// A small seeded generator, so a run can be repeated.
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

const tally = { unwinnable: 0, 'an obvious line wins': 0, kept: 0 };
const kept: { file: string; text: string; hard: number }[] = [];
for (let n = 0; n < tries; n++) {
  const rows = pick(spec.boards), taken = new Set<string>();
  const units = spec.units.map(u => {
    const free = u.rows.flatMap(y => [...rows[y]].map((c, x) => ({ x, y, c }))).filter(t => t.c === '.' && !taken.has(`${t.x},${t.y}`));
    if (!free.length) throw new Error(`no free tile for ${u.k} in rows ${u.rows}`);
    const t = pick(free);
    taken.add(`${t.x},${t.y}`);
    return { k: u.k, team: u.team, x: t.x, y: t.y, hp: pick(u.hp) };
  });
  const p: Puzzle = { name: spec.name, rows, units, first: spec.first ?? 0, rounds: spec.rounds };
  const s = analyze(p, false);
  const easy = [s.nearest, s.weakest, s.ai, s.twins].includes('win');
  if (!s.ok) { tally.unwinnable++; continue; }
  if (easy) { tally['an obvious line wins']++; continue; }
  tally.kept++;
  const file = `${out}/${seed}.json`;
  writeFileSync(file, JSON.stringify(p, null, 2));
  const text = `${file}  first moves ${s.w1}/${s.n1}, first two turns ${s.w2}/${s.n2}  ` +
    `${units.map(u => `${u.k}@${u.x},${u.y}:${u.hp}`).join(' ')}  ${rows.join('|')}`;
  console.log(text);
  kept.push({ file, text, hard: s.w1 / s.n1 });
}
console.log(`\n${tries} tries:`, tally);
if (kept.length) {
  console.log('kept, hardest first:');
  for (const k of kept.sort((a, b) => a.hard - b.hard)) console.log(`  ${k.text}`);
}
