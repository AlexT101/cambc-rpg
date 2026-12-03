// Checks src/game/arena/moments.json against the pit's format and, where the replay cache is at hand, against the
// extractor's raw events and per-round state.
//   node scripts/arena/check.mjs [--replays DIR] [--shallow]
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, ourGames, loadGame, stateAt } from './lib.mjs';
import { PIT, MAX_ROUNDS, MIN_ROUNDS, FINALE, MIN_SHOWN } from './fights.mjs';

const moments = JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'moments.json'), 'utf8'));
const errors = [];
const err = (m, msg) => errors.push(`${m.id ?? '?'}: ${msg}`);
const isTile = t => Array.isArray(t) && t.length === 2 && t.every(Number.isInteger);
const KINDS = new Set(['move', 'attack', 'cast', 'camp_attack', 'death', 'recall_start', 'recall_end', 'tribute_start', 'tribute_end',
  'recall_cancel', 'tribute_cancel', 'teleport_start', 'teleport_end', 'camp_death']);

let games = null;
if (!process.argv.includes('--shallow')) {
  try { games = new Map(ourGames().map(r => [`${r.match}/${r.game}`, r])); } catch (e) { console.log(`no replay cache (${e.message}); format checks only`); }
}

const ids = new Set();
for (const m of moments) {
  if (ids.has(m.id)) err(m, 'duplicate id');
  ids.add(m.id);
  for (const k of ['opponent', 'stage', 'map', 'theme', 'summary']) if (typeof m[k] !== 'string') err(m, `${k} not a string`);
  if (!m.summary) err(m, 'empty summary');
  if (/prism best fih|charybdis|ocean|astraeus|scylla|hyperion/i.test(m.summary + m.opponent + m.stage)) err(m, 'internal name in public text');
  if (!['blue', 'red'].includes(m.winner)) err(m, 'bad winner');
  const W = m.window, inW = (x, y) => x >= W.x0 && x < W.x0 + W.w && y >= W.y0 && y < W.y0 + W.h;
  if (W.w > PIT.w || W.h > PIT.h || W.w < 1 || W.h < 1) err(m, `window ${W.w}x${W.h}`);
  for (const k of ['walls', 'holes', 'bushes', 'altars']) for (const t of m[k]) if (!isTile(t) || !inW(...t)) err(m, `${k} tile ${t} outside window`);
  for (const s of m.spawns) for (const t of s.tiles) if (!inW(...t)) err(m, `spawn tile ${t} outside window`);
  for (const c of m.camps) if (!inW(c.x, c.y)) err(m, `camp ${c.id} outside window`);
  const fighters = new Map(m.fighters.map(f => [f.id, f])), camps = new Set(m.camps.map(c => c.id));
  for (const f of m.fighters) {
    if (!['blue', 'red'].includes(f.side)) err(m, `fighter ${f.id} side`);
    if (!Array.isArray(f.cooldowns) || f.cooldowns.length !== 2) err(m, `fighter ${f.id} cooldowns`);
  }
  if (!m.fighters.some(f => f.side === 'blue') || !m.fighters.some(f => f.side === 'red')) err(m, 'one side has no fighters');
  const [r0, r1] = m.source.rounds;
  if (m.rounds.length !== r1 - r0 + 1) err(m, 'rounds do not span source.rounds');
  if (m.rounds.length < MIN_ROUNDS || m.rounds.length > MAX_ROUNDS + FINALE) err(m, `${m.rounds.length} rounds`);
  const dead = new Set();
  m.rounds.forEach((fr, i) => {
    if (fr.round !== r0 + i) err(m, `frame ${i} is round ${fr.round}`);
    for (const e of fr.events) {
      if (!KINDS.has(e.k)) err(m, `r${fr.round} unknown kind ${e.k}`);
      const needF = id => { if (id !== undefined && !fighters.has(id)) err(m, `r${fr.round} ${e.k}: ${id} not a fighter`); };
      const needC = id => { if (id !== undefined && !camps.has(id)) err(m, `r${fr.round} ${e.k}: camp ${id} not in camps`); };
      needF(e.a); needF(e.v); needF(e.by); needC(e.camp);
      if (e.k === 'camp_attack') needF(e.tgt); else needF(e.tgt);
      for (const k of ['dmg', 'heal', 'shield', 'xdmg']) if (Array.isArray(e[k])) for (const [id] of e[k]) needF(id);
      for (const [id] of e.cdmg ?? []) needC(id);
      for (const id of e.stun ?? []) needF(id);
      // Fighters may walk off the set and back, but every blow between them is on it.
      const blow = (e.k === 'attack' || e.k === 'cast') && (e.dmg?.some(([id, d]) => d > 0 && fighters.get(id)?.side !== fighters.get(e.a)?.side) || e.stun?.length);
      if (blow && (!inW(...e.f) || !inW(...e.to) || (e.moved && !inW(...e.moved)))) err(m, `r${fr.round} ${e.k} by ${e.a} off the set`);
      if ((e.k === 'attack' || e.k === 'cast') && !Array.isArray(e.dmg)) err(m, `r${fr.round} ${e.k} without dmg`);
      if (e.k === 'death') dead.add(e.v);
    }
    const keys = Object.keys(fr.end).map(Number).sort((a, b) => a - b), want = [...fighters.keys()].sort((a, b) => a - b);
    if (keys.join() !== want.join()) err(m, `r${fr.round} end keys ${keys} != fighters ${want}`);
    for (const [id, s] of Object.entries(fr.end)) {
      if (s.alive === dead.has(Number(id))) err(m, `r${fr.round} fighter ${id} alive=${s.alive} but death seen=${dead.has(Number(id))}`);
    }
  });
  // Winner: every loser down, someone of the winner's standing at the end.
  const last = m.rounds[m.rounds.length - 1].end;
  const l = m.winner === 'blue' ? 'red' : 'blue';
  if (m.fighters.some(f => f.side === l && last[f.id].alive)) err(m, `winner ${m.winner} but ${l} not wiped out`);
  if (!m.fighters.some(f => f.side === m.winner && last[f.id].alive)) err(m, 'winner has nobody standing');
  // On the set: every fighter starts on it, and they spend nearly all their time there.
  for (const f of m.fighters) if (!inW(f.x, f.y)) err(m, `fighter ${f.id} starts off the set`);
  const alive = [...m.fighters, ...m.rounds.flatMap(fr => Object.values(fr.end).filter(s => s.alive))];
  const shown = alive.filter(s => inW(s.x, s.y)).length / alive.length;
  if (shown < MIN_SHOWN) err(m, `fighters on the set ${Math.round(100 * shown)}% of the time`);

  // Against the extractor: sides, positions and every fighter's walks, blows and deaths.
  const row = games?.get(`${m.source.match}/${m.source.game}`);
  if (games && !row) err(m, 'source game not found');
  if (row) {
    const g = loadGame(row);
    for (const f of m.fighters) {
      const team = g.rounds.champions.find(c => c.id === f.id).team;
      if ((team === row.ours) !== (f.side === 'blue')) err(m, `fighter ${f.id} on the wrong side`);
      const s0 = stateAt(g, f.id, r0 - 1);
      if (s0.x !== f.x || s0.y !== f.y || Math.abs(s0.hp - f.hp) > 0.1 || s0.gems !== f.gems) err(m, `fighter ${f.id} start differs from the replay`);
    }
    for (const fr of m.rounds) for (const f of m.fighters) {
      const s = stateAt(g, f.id, fr.round), e = fr.end[f.id];
      if (s.alive !== e.alive || (s.alive && (s.x !== e.x || s.y !== e.y || Math.abs(s.hp - e.hp) > 0.1 || s.gems !== e.gems))) err(m, `r${fr.round} fighter ${f.id} end state differs from the replay`);
    }
    const count = (k, pred) => g.events.filter(e => e.r >= r0 && e.r <= r1 && e.k === k && pred(e)).length;
    const mine = k => m.rounds.reduce((a, fr) => a + fr.events.filter(e => e.k === k).length, 0);
    for (const k of ['move', 'attack', 'cast']) if (count(k, e => fighters.has(e.a)) !== mine(k)) err(m, `${k} count differs from the replay`);
    if (count('death', e => fighters.has(e.v)) !== mine('death')) err(m, 'death count differs from the replay');
    if (g.row.map !== m.map) err(m, 'map differs');
    if (W.x0 < 0 || W.y0 < 0 || W.x0 + W.w > g.map.width || W.y0 + W.h > g.map.height) err(m, 'window off the map');
  }
}

const red = moments.filter(m => m.winner === 'red').length;
console.log(`${moments.length} moments (${moments.length - red} blue, ${red} red): ${errors.length ? `${errors.length} problems` : 'all checks pass'}`);
for (const e of errors.slice(0, 50)) console.log('  ' + e);
process.exit(errors.length ? 1 : 0);
