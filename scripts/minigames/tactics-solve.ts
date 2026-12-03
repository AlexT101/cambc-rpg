// The Tactics Table's solver: `node scripts/minigames/tactics-solve.ts [level | puzzle.json]` checks a level's puzzle (from 0;
// the first by default) or one in a file: whether it can be won, in how few rounds, how many first moves and first rounds win, one winning line, and
// how the natural lines (hit the nearest, hit the weakest, play our side with the enemy's AI) fare.
import { readFileSync, writeFileSync } from 'node:fs';
import { actor, aiTurn, dist, endTurn, key, makeBoard, runEnemies, spec, start, turns, worth, SPECS, ABILITY_RANGE, type Action, type Board, type Puzzle, type State } from '../../src/game/tactics/rules.ts';
import { PUZZLES } from '../../src/game/tactics/puzzle.ts';

const arg = process.argv[2];
const P: Puzzle = arg === undefined ? PUZZLES[0] : /^\d+$/.test(arg) ? PUZZLES[+arg] : JSON.parse(readFileSync(arg, 'utf8'));
let nodes = 0;

/** After our turn's end state: the turn ends and the enemy plays until our next turn. */
const replies = new Map<Board, Map<number, State>>();
function after(b: Board, s: State): State {
  if (s.over) return s;
  const e = endTurn(b, s), k = key(e);
  let m = replies.get(b);
  if (!m) replies.set(b, (m = new Map()));
  let r = m.get(k);
  if (!r) { r = runEnemies(b, e); if (m.size < 2e6) m.set(k, r); }
  return r;
}

/** An upper bound on the damage our side can still deal, against the enemy health that must go. */
function hopeless(b: Board, s: State, skip = 0): boolean {
  const foes = s.units.filter(u => u.team === 1 && !u.dead);
  let need = 0;
  const twins = foes.filter(u => u.k === 'cassi' || u.k === 'issac');
  for (const u of foes) if (u.k !== 'cassi' && u.k !== 'issac') need += u.hp + u.sh;
  if (twins.length) need += Math.min(...twins.map(u => u.hp + u.sh));
  // Our turns left, by champion.
  const left = new Map<number, number>();
  for (let r = s.round, slot = s.slot + skip; r <= b.puzzle.rounds; r++, slot = 0) {
    const order = b.order[r % 2];
    for (let k = slot; k < order.length; k++) { const i = order[k]; if (s.units[i].team === 0 && !s.units[i].dead) left.set(i, (left.get(i) ?? 0) + 1); }
  }
  let can = 0;
  for (const [i, n] of left) {
    const u = s.units[i], sp = spec(u), hit = sp.strength * (u.k === 'varg' ? foes.length : 1);
    // One cast a turn: its turns' casts, each slot once in the puzzle (Vendetta's every turn, as kills ready hers).
    const casts: number[] = [];
    sp.abilities.forEach((a, slot) => {
      const uses = u.k === 'vendetta' ? n : u.cd[slot] < n ? 1 : 0;
      const v = a.t === 'reset' ? hit : a.t === 'unit' ? (a.dmg ?? 0) * sp.focus : a.t === 'ground' ? a.dmg * sp.focus * foes.length : a.t === 'dash' && a.land ? a.land * sp.focus * foes.length : 0;
      for (let k = 0; k < uses; k++) casts.push(v);
    });
    const extra = casts.sort((x, y) => y - x).slice(0, n).reduce((t, v) => t + v, 0);
    can += (n * hit + extra) * (u.k === 'heart' ? 1.5 : 1);
  }
  return can + 1e-6 < need;
}

function solver(b: Board) {
  const memo = new Map<number, boolean>();
  const win = (s: State): boolean => {
    if (s.over) return s.over === 'win';
    if (hopeless(b, s)) return false;
    const k = key(s);
    const m = memo.get(k);
    if (m !== undefined) return m;
    nodes++;
    let ok = false;
    // Enemy turns never lower the health we still need to take: a turn that leaves too little can go untried.
    for (const t of turns(b, s)) if ((t.s.over || !hopeless(b, t.s, 1)) && win(after(b, t.s))) { ok = true; break; }
    memo.set(k, ok);
    return ok;
  };
  return win;
}

const name = (_b: Board, s: State, i: number) => SPECS[s.units[i].k].name;
function describe(b: Board, s: State, acts: Action[]): string {
  const me = actor(b, s);
  if (!acts.length) return `${name(b, s, me)}: pass`;
  return `${name(b, s, me)}: ` + acts.map(a => {
    if (a.t === 'walk') return `walk (${a.x},${a.y})`;
    if (a.t === 'atk') return `attack ${name(b, s, a.u)}`;
    const ab = SPECS[s.units[me].k].labels[a.slot];
    return a.u !== undefined ? `${ab} ${name(b, s, a.u)}` : a.x !== undefined ? `${ab} (${a.x},${a.y})` : ab;
  }).join(', ');
}
const hp = (s: State) => s.units.map(u => `${SPECS[u.k].name} ${u.dead ? 'dead' : Math.ceil(u.hp) + (u.sh ? `+${Math.round(u.sh)}` : '')}`).join(', ');

/** Plays a line with a policy for our side, printing it; returns the result. */
function play(b: Board, policy: (s: State) => { acts: Action[]; s: State }, print: boolean, rec?: Action[][]): string {
  let s = runEnemies(b, start(b), t => print && console.log(`  r${t.from.round} ${describe(b, t.from, t.acts)}`));
  while (!s.over) {
    const t = policy(s);
    rec?.push(t.acts);
    if (print) console.log(`  r${s.round} ${describe(b, s, t.acts)}`);
    s = t.s.over ? t.s : runEnemies(b, endTurn(b, t.s), e => print && console.log(`  r${e.from.round} ${describe(b, e.from, e.acts)}   [${hp(e.s)}]`));
  }
  if (print) console.log(`  => ${s.over} (round ${Math.min(s.round, b.puzzle.rounds)}) [${hp(s)}]`);
  return s.over!;
}

/** Hit a chosen foe as hard as possible this turn, else close on it. */
const hitting = (b: Board, pick: (s: State, me: number) => number) => (s: State) => {
  const me = actor(b, s), target = pick(s, me);
  let best = null as null | { acts: Action[]; s: State }, bv = -Infinity;
  for (const t of turns(b, s)) {
    const u = t.s.units[target], was = s.units[target];
    const dmg = was.hp + was.sh - (u.dead ? 0 : u.hp + u.sh) + (u.dead ? 1000 : 0);
    const v = dmg * 100 - dist(t.s.units[me], u) - (t.s.units[me].dead ? 1e6 : 0);
    if (v > bv) { bv = v; best = t; }
  }
  return best!;
};
const foes = (s: State) => s.units.map((_, i) => i).filter(i => s.units[i].team === 1 && !s.units[i].dead);
const nearest = (s: State, me: number) => foes(s).sort((a, c) => dist(s.units[me], s.units[a]) - dist(s.units[me], s.units[c]) || s.units[a].hp - s.units[c].hp)[0];
const weakest = (s: State, me: number) => foes(s).sort((a, c) => s.units[a].hp + s.units[a].sh - s.units[c].hp - s.units[c].sh || dist(s.units[me], s.units[a]) - dist(s.units[me], s.units[c]))[0];
void ABILITY_RANGE;

export interface Stats { ok: boolean; shortest: number; w1: number; n1: number; w2: number; n2: number; nearest: string; weakest: string; ai: string; twins: string; line: Action[][]; greedy: Action[][]; ms: number }

/** Checks a puzzle; `print` writes the board, the numbers and the lines. */
export function analyze(P: Puzzle, print: boolean): Stats {
  replies.clear();
  const t0 = performance.now(), log = (...a: unknown[]) => print && console.log(...a);
  const b = makeBoard(P);
  log(`${P.name}: ${P.rounds} rounds, ${P.units.filter(u => u.team === 0).length}v${P.units.filter(u => u.team === 1).length}, ${P.first === 0 ? 'we' : 'they'} start`);
  for (const row of P.rows.map((r, y) => [...r].map((c, x) => { const i = P.units.findIndex(u => u.x === x && u.y === y); return i < 0 ? c : SPECS[P.units[i].k].name[0][P.units[i].team ? 'toLowerCase' : 'toUpperCase'](); }).join(' '))) log('  ' + row);
  log('  ' + P.units.map(u => `${SPECS[u.k].name} ${u.hp ?? SPECS[u.k].health}/${SPECS[u.k].health}`).join(', '));

  const s0 = runEnemies(b, start(b));
  let shortest = 0;
  for (let r = 1; r <= P.rounds && !shortest; r++) { const br = makeBoard({ ...P, rounds: r }); if (solver(br)(runEnemies(br, start(br)))) shortest = r; }
  const win = solver(b);
  const ok = win(s0);
  log(`winnable: ${ok}${ok ? `, fewest rounds ${shortest}` : ''} (${Math.round(performance.now() - t0)} ms)`);

  // First moves, and first two moves (our first two turns: the first round, with two of ours).
  const first = turns(b, s0);
  let w1 = 0, n2 = 0, w2 = 0;
  const winners: { acts: Action[]; s: State }[] = [];
  for (const t of first) if (win(after(b, t.s))) { w1++; winners.push(t); }
  for (const t of first) {
    const n = after(b, t.s);
    if (n.over) { n2++; if (n.over === 'win') w2++; continue; }
    for (const u of turns(b, n)) { n2++; if (win(after(b, u.s))) w2++; }
  }
  log(`first moves: ${w1} of ${first.length} win; first two moves: ${w2} of ${n2} win (${(100 * w2 / n2).toFixed(2)}%)`);
  log('winning first moves:'); for (const t of winners.slice(0, 16)) log(`  ${describe(b, s0, t.acts)}`);

  const line: Action[][] = [];
  if (ok) {
    log('a winning line:');
    // The most natural-looking winner at each turn: the one our side's AI would rate highest.
    play(b, s => {
      const me = actor(b, s);
      return turns(b, s).filter(t => win(after(b, t.s))).sort((x, y) => worth(b, s, y.s, 0, me) - worth(b, s, x.s, 0, me))[0];
    }, print, line);
  }
  const greedy: Action[][] = [];
  log('hit the nearest:'); const nearestR = play(b, hitting(b, nearest), print, greedy);
  log('hit the weakest:'); const weakestR = play(b, hitting(b, weakest), print);
  // A puzzle with Cassi: rush her, else the nearest (Issac dies with her).
  const cassi = P.units.some(u => u.k === 'cassi' && u.team === 1);
  if (cassi) log('rush the twins (Cassi, else the nearest):');
  const twinsR = cassi ? play(b, hitting(b, (s, me) => { const c = s.units.findIndex(u => u.k === 'cassi' && !u.dead); return c >= 0 ? c : nearest(s, me); }), print) : '';
  log('our side as the AI:'); const aiR = play(b, s => aiTurn(b, s), print);
  const ms = Math.round(performance.now() - t0);
  log(`${ms} ms`);
  return { ok, shortest, w1, n1: first.length, w2, n2, nearest: nearestR, weakest: weakestR, ai: aiR, twins: twinsR, line, greedy, ms };
}

if (import.meta.main) {
  const st = analyze(P, true);
  // LINE=file saves the winning line and the greedy one, each our turns' actions in order, for replaying on the board.
  if (process.env.LINE) writeFileSync(process.env.LINE, JSON.stringify({ win: st.line, greedy: st.greedy }));
}
