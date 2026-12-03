// The Mirror Hall's solver. `node scripts/minigames/mirror-solve.ts [N]` checks the room's levels (or level N, from 1): fewest
// steps, the keys for them and the wall-bumps along them, fewest wall-bumps over any win, how many fewest-step wins
// there are, and what a careless walk does. `node scripts/minigames/mirror-solve.ts file PATH` checks a layout in a text file
// (rows as in `mirror-level.ts`), for designing one. `node scripts/minigames/mirror-solve.ts climb N SEED [LEVEL]` climbs from a
// level, a tile at a time, toward the shape the score below asks for.
import { readFileSync } from 'node:fs';
import { DIRS, isHole, mirrorStep, offset, parseLevel, solid, solve, won, type MirrorLevel, type Pt } from '../../src/game/rooms/mirror-rules.ts';
import { MIRROR_LEVELS } from '../../src/game/rooms/mirror-level.ts';

type Move = [number, number];
const keys = ([dx, dy]: Move) => [dy < 0 ? 'w' : dy > 0 ? 's' : '', dx < 0 ? 'a' : dx > 0 ? 'd' : ''].filter(Boolean).join('+');
const stateKey = (l: MirrorLevel, a: Pt, b: Pt) => ((a.y * l.w + a.x) * l.h + b.y) * l.w + b.x;

/** Fewest steps over any win that change the offset (a wall-bump), by 0-1 BFS. */
function minBumps(l: MirrorLevel): number {
  const dist = new Map<number, number>();
  let now: { a: Pt; b: Pt; c: number }[] = [{ a: l.a, b: l.b, c: 0 }], next: typeof now = [];
  dist.set(stateKey(l, l.a, l.b), 0);
  // A frontier per cost: those it costs nothing to reach join the one being walked.
  for (;;) {
    if (!now.length) { if (!next.length) break; now = next; next = []; }
    const { a, b, c } = now.pop()!;
    if (c > dist.get(stateKey(l, a, b))!) continue;
    if (won(l, a, b)) return c;
    const o = offset(l, a, b);
    for (const [dx, dy] of DIRS) {
      const n = mirrorStep(l, a, b, dx, dy);
      if (!n || isHole(l, n.a) || isHole(l, n.b)) continue;
      const no = offset(l, n.a, n.b), nc = c + (no.x !== o.x || no.y !== o.y ? 1 : 0), k = stateKey(l, n.a, n.b);
      if (dist.has(k) && dist.get(k)! <= nc) continue;
      dist.set(k, nc);
      (nc === c ? now : next).push({ a: n.a, b: n.b, c: nc });
    }
  }
  return -1;
}

/** How many distinct fewest-step wins there are (counted by BFS layers), capped. */
function countPar(l: MirrorLevel): number {
  const dist = new Map<number, number>(), ways = new Map<number, number>();
  const s = stateKey(l, l.a, l.b);
  dist.set(s, 0); ways.set(s, 1);
  const q: { a: Pt; b: Pt; k: number }[] = [{ a: l.a, b: l.b, k: s }];
  let total = 0, best = Infinity;
  for (let i = 0; i < q.length; i++) {
    const { a, b, k } = q[i], d = dist.get(k)!;
    if (d > best) break;
    if (won(l, a, b)) { best = d; total += ways.get(k)!; continue; }
    for (const [dx, dy] of DIRS) {
      const n = mirrorStep(l, a, b, dx, dy);
      if (!n || isHole(l, n.a) || isHole(l, n.b)) continue;
      const nk = stateKey(l, n.a, n.b);
      if (!dist.has(nk)) { dist.set(nk, d + 1); ways.set(nk, 0); q.push({ a: n.a, b: n.b, k: nk }); }
      if (dist.get(nk) === d + 1) ways.set(nk, Math.min(1e9, ways.get(nk)! + ways.get(k)!));
    }
  }
  return total;
}

/** One body's own shortest walk to its pad, ignoring the other. */
function soloPath(l: MirrorLevel, from: Pt, to: Pt): Move[] | null {
  const prev = new Map<number, { from: number; d: Move } | null>(), k = (p: Pt) => p.y * l.w + p.x;
  prev.set(k(from), null);
  const q = [from];
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    if (p.x === to.x && p.y === to.y) {
      const path: Move[] = [];
      for (let c = prev.get(k(p)); c; c = prev.get(c.from)) path.unshift(c.d);
      return path;
    }
    for (const d of DIRS) {
      const n = { x: p.x + d[0], y: p.y + d[1] };
      if (solid(l, n.x, n.y) || isHole(l, n) || prev.has(k(n))) continue;
      prev.set(k(n), { from: k(p), d });
      q.push(n);
    }
  }
  return null;
}

/** Plays moves: how it ends. */
function play(l: MirrorLevel, moves: Move[]): string {
  let a = l.a, b = l.b;
  for (let i = 0; i < moves.length; i++) {
    const n = mirrorStep(l, a, b, moves[i][0], moves[i][1]);
    if (!n) continue;
    ({ a, b } = n);
    if (isHole(l, a) || isHole(l, b)) return `fell at step ${i + 1} (${isHole(l, a) ? 'Cassi' : 'Issac'})`;
    if (won(l, a, b)) return `won in ${i + 1}`;
  }
  return `ends with Cassi ${a.x},${a.y} Issac ${b.x},${b.y}`;
}

/** The wall-bumps along a win: at which step, which body stayed (or slid), and where it stood. */
function bumpsAlong(l: MirrorLevel, moves: Move[]): string[] {
  let a = l.a, b = l.b;
  const out: string[] = [];
  moves.forEach(([dx, dy], i) => {
    const n = mirrorStep(l, a, b, dx, dy)!;
    const short = (p: Pt, q: Pt, ex: number) => (q.x - p.x !== ex || q.y - p.y !== dy ? `${q.x - p.x === 0 && q.y - p.y === 0 ? 'stays' : 'slides'} at ${p.x},${p.y}` : '');
    const ca = short(a, n.a, dx), cb = short(b, n.b, -dx);
    if (ca) out.push(`${i + 1} ${keys([dx, dy])}: Cassi ${ca}`);
    if (cb) out.push(`${i + 1} ${keys([dx, dy])}: Issac ${cb}`);
    ({ a, b } = n);
  });
  return out;
}

function report(l: MirrorLevel) {
  const s = solve(l);
  const cassi = soloPath(l, l.a, l.padA), issac = soloPath(l, l.b, l.padB);
  return {
    par: s?.length ?? -1, bumps: minBumps(l), solution: s?.map(keys).join(' '), parBumps: s ? bumpsAlong(l, s) : [],
    parWays: s ? countPar(l) : 0,
    // Steering Cassi straight to her pad, or Issac straight to his (Cassi's keys mirrored).
    cassiFirst: cassi ? play(l, cassi) : 'no path', issacFirst: issac ? play(l, issac.map(([dx, dy]) => [-dx, dy] as Move)) : 'no path',
    start: offset(l, l.a, l.b), goal: offset(l, l.padA, l.padB),
  };
}

/** How far a layout is from what a level wants (0 is there): par 17 to 24, 3 to 5 bumps, a careless walk falling in. */
function score(l: MirrorLevel): number {
  const sol = solve(l);
  if (!sol) return 1000;
  let v = Math.max(0, 17 - sol.length) * 5 + Math.max(0, sol.length - 24) * 5;
  const r = report(l), count = (c: string) => l.rows.join('').split(c).length - 1;
  v += Math.max(0, 3 - r.bumps) * 10 + Math.max(0, r.bumps - 5) * 3;
  if (!r.cassiFirst.startsWith('fell') && !r.issacFirst.startsWith('fell')) v += 8;
  if (!r.cassiFirst.startsWith('fell') || !r.issacFirst.startsWith('fell')) v += 2;
  v += Math.max(0, count('#') - 36 - 22) + Math.max(0, 2 - count('O')) * 5 + Math.max(0, count('O') - 5) * 2;
  return v;
}

/** Climbs from a level, a tile at a time: walls and holes toggled, starts and pads kept. */
function climb(n: number, seed: number, from: string[]) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32), int = (k: number) => Math.floor(rnd() * k);
  const base = parseLevel(from);
  let rows = base.rows.map(r => r.split('')), cur = score(base);
  const seen = new Set<string>();
  for (let t = 0; t < n; t++) {
    const next = rows.map(r => [...r]), x = 1 + int(base.w - 2), y = 1 + int(base.h - 2);
    if ('aAbB'.includes(next[y][x])) continue;
    next[y][x] = ['.', '.', '#', 'O'][int(4)];
    const l = parseLevel(next.map(r => r.join(''))), v = score(l);
    if (v > cur) continue;
    rows = next; cur = v;
    const key = l.rows.join('');
    if (v === 0 && !seen.has(key) && t % 50 === 0) {
      seen.add(key);
      console.log(JSON.stringify(report(l)));
      console.log(l.rows.join('\n') + '\n');
      if (seen.size >= 6) return;
    }
  }
  console.log('ended at', cur);
}

const show = (title: string, rows: string[]) => {
  const l = parseLevel(rows);
  console.log(`${title}\n${l.rows.join('\n')}`);
  console.log(report(l));
};
const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'climb') climb(+(args[0] ?? 20000), +(args[1] ?? 1), MIRROR_LEVELS[+(args[2] ?? 1) - 1]);
else if (cmd === 'file') show(args[0], readFileSync(args[0], 'utf8').split(/\r?\n/).map(r => r.trim()).filter(Boolean));
else MIRROR_LEVELS.forEach((rows, i) => { if (!cmd || +cmd === i + 1) show(`Level ${i + 1}`, rows); });
