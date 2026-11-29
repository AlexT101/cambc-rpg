// Fight detection and judging for the arena: champion-on-champion blows clustered into skirmishes, runs of nearby
// skirmishes joined into fights, each judged for a clear-cut outcome and a window that holds its blows.
import { stateAt, cheb } from './lib.mjs';

export const PIT = { w: 16, h: 12, margin: 2 };   // rooms/pit.ts STAGE
{ const i = process.argv.indexOf('--pit'); if (i > 0) [PIT.w, PIT.h] = process.argv[i + 1].split('x').map(Number); }   // to try a bigger pit
export const GAP = 4;          // rounds without a blow between fighters that end a skirmish
export const MERGE_GAP = 10;   // a lull this long (an ability cooldown and a little) still joins two skirmishes into one fight
export const LEAD = 2;         // rounds shown before the first blow
export const TAIL = 1;         // rounds shown after the last blow
export const FINALE = 20;      // a fight its winners' team wins the game within this many rounds of runs to the game's end
export const MAX_ROUNDS = 75, MIN_ROUNDS = 3;
const QUIET_AFTER = 10;        // the losers' survivors must not trade blows with the winners again this soon
const FLED = 5;                // a survivor this far (Chebyshev) from every surviving winner is out of every reach (spells reach 4)

/** Blows between champions: attacks and casts that damage or stun an enemy champion, and Ren's reflection. */
export function blows(g) {
  const team = new Map(g.rounds.champions.map(c => [c.id, c.team]));
  const out = [];
  for (const e of g.events) {
    if (e.k !== 'attack' && e.k !== 'cast') continue;
    const victims = new Set();
    for (const [id, d] of e.dmg ?? []) if (d > 0 && team.get(id) !== team.get(e.a)) victims.add(id);
    for (const id of e.stun ?? []) if (team.has(id) && team.get(id) !== team.get(e.a)) victims.add(id);
    if (!victims.size) continue;
    out.push({ r: e.r, s: e.s, a: e.a, victims: [...victims], at: e.f, to: e.to, e });
  }
  return out;
}

/** Union-find clusters of blows: linked when they share a champion within GAP rounds. */
export function cluster(list) {
  const parent = list.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const lastBy = new Map();   // champion -> index of its latest blow
  list.forEach((b, i) => {
    for (const id of [b.a, ...b.victims]) {
      const j = lastBy.get(id);
      if (j !== undefined && b.r - list[j].r <= GAP) parent[find(i)] = find(j);
      lastBy.set(id, i);
    }
  });
  const groups = new Map();
  list.forEach((b, i) => { const k = find(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); });
  return [...groups.values()];
}

/** Blow tiles a fight's window must hold: each blow's attacker, target and dash landing. */
const blowTiles = b => [b.at, b.to, b.e.moved].filter(Array.isArray);
const fitsPit = (pts, m) => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return Math.max(...xs) - Math.min(...xs) + 1 + 2 * m <= PIT.w && Math.max(...ys) - Math.min(...ys) + 1 + 2 * m <= PIT.h;
};

/**
 * Fights: every run of skirmishes, in order of their first blow, each starting within MERGE_GAP rounds of the run's
 * latest blow and with all their blows fitting the pit together. A skirmish elsewhere at the same time is passed over,
 * unless it shares a champion with the run, which ends it. Returns each run's blows, short runs and long.
 */
export function fights(clusters) {
  const cs = clusters.map(c => ({ blows: c, first: c[0].r, last: c[c.length - 1].r, ids: new Set(c.flatMap(b => [b.a, ...b.victims])), pts: c.flatMap(blowTiles) }))
    .sort((a, b) => a.first - b.first);
  const out = [];
  for (let i = 0; i < cs.length; i++) {
    let blows = [...cs[i].blows], last = cs[i].last, pts = [...cs[i].pts];
    const ids = new Set(cs[i].ids);
    out.push(blows);
    for (let j = i + 1; j < cs.length && cs[j].first - last <= MERGE_GAP; j++) {
      const c = cs[j], shares = [...c.ids].some(id => ids.has(id));
      if (!fitsPit([...pts, ...c.pts], 1)) { if (shares) break; continue; }
      if (!shares && c.first > last) continue;   // a separate fight that only follows this one
      blows = [...blows, ...c.blows].sort((a, b) => a.s - b.s);
      pts.push(...c.pts); c.ids.forEach(id => ids.add(id)); last = Math.max(last, c.last);
      if (blows[blows.length - 1].r - blows[0].r + 1 + LEAD + TAIL > MAX_ROUNDS) break;
      out.push(blows);
    }
  }
  return out;
}

/** Every death event by victim, for quick lookups. */
function deathsOf(g) {
  const out = new Map();
  for (const e of g.events) if (e.k === 'death') { if (!out.has(e.v)) out.set(e.v, []); out.get(e.v).push(e); }
  return out;
}

/** The pick a body belongs to (Cassi and Issac are one pick): the lower id of a linked pair. */
function pickOf(g, id) {
  const c = g.row.meta.champions.find(c => c.id === id);
  if (c.name === 'Issac') return id - 1;
  return id;
}

/**
 * Judges one fight: its fighters, rounds, outcome and window, or a reason it is dropped.
 * `all` is every blow in the game (to check the quiet after the fight).
 */
export function judge(g, blowsIn, all, deaths = (g._deaths ??= deathsOf(g))) {
  const team = new Map(g.rounds.champions.map(c => [c.id, c.team]));
  const ours = g.row.ours, side = id => (team.get(id) === ours ? 'blue' : 'red');
  const first = blowsIn[0].r, lastBlow = blowsIn[blowsIn.length - 1].r;
  const fighters = new Set();
  for (const b of blowsIn) { fighters.add(b.a); b.victims.forEach(v => fighters.add(v)); }
  // Allies who heal or shield a fighter mid-fight act on it from the window too.
  for (const e of g.events) {
    if (e.r < first || e.r > lastBlow || e.k !== 'cast') continue;
    for (const [id] of [...(e.heal ?? []), ...(e.shield ?? [])]) if (fighters.has(id) && id !== e.a) fighters.add(e.a);
  }
  // A fighter's death a round or two after the last blow (a camp finishing it) is part of the fight.
  let last = lastBlow;
  for (const id of fighters) for (const d of deaths.get(id) ?? []) if (d.r > lastBlow && d.r <= lastBlow + 2 && !d.linked) last = Math.max(last, d.r);
  const start = Math.max(1, first - LEAD);
  let end = last + TAIL;
  const ids = [...fighters].sort((a, b) => a - b);
  const res = { first, last, start, end, ids, side, blows: blowsIn, reason: null };
  const length = end - start + 1;
  if (length > MAX_ROUNDS) return { ...res, reason: `long ${length}` };
  if (length < MIN_ROUNDS) return { ...res, reason: `short ${length}` };
  // The pit plays a death as final: every fighter is up at the start and stays down once it falls.
  if (ids.some(id => !stateAt(g, id, start - 1)?.alive)) return { ...res, reason: 'dead at start' };
  const respawns = g._respawns ??= g.events.filter(e => e.k === 'respawn');
  const respawnIn = (a, b) => respawns.some(e => fighters.has(e.a) && e.r > a && e.r <= b);
  if (respawnIn(start - 1, end)) return { ...res, reason: 'respawn' };

  // Outcome, by pick (Cassi & Issac count once).
  const died = new Set();
  for (const id of ids) for (const d of deaths.get(id) ?? []) if (d.r >= start && d.r <= end) died.add(id);
  const endState = new Map(ids.map(id => [id, stateAt(g, id, end)]));
  const picks = s => new Set(ids.filter(id => side(id) === s).map(id => pickOf(g, id)));
  const deadPicks = s => new Set(ids.filter(id => side(id) === s && died.has(id)).map(id => pickOf(g, id)));
  const tally = {};
  for (const s of ['blue', 'red']) tally[s] = { picks: picks(s).size, dead: deadPicks(s).size, bodies: ids.filter(id => side(id) === s).length };
  res.tally = tally;
  if (!tally.blue.picks || !tally.red.picks) return { ...res, reason: 'one-sided' };
  const survivors = s => ids.filter(id => side(id) === s && !died.has(id) && endState.get(id)?.alive);
  let winner = null;
  for (const [w, l] of [['blue', 'red'], ['red', 'blue']]) {
    const ws = survivors(w), ls = survivors(l);
    if (!ws.length || tally[l].dead < 1 || tally[w].dead >= tally[l].dead) continue;
    // Every loser left standing must be out of the winners' reach at the end, and stay out of a fight with them.
    const fled = ls.every(id => {
      const p = endState.get(id), far = ws.every(w2 => cheb([p.x, p.y], [endState.get(w2).x, endState.get(w2).y]) >= FLED);
      const again = all.some(b => b.r > end && b.r <= end + QUIET_AFTER && (
        (b.a === id && b.victims.some(v => ws.includes(v))) || (ws.includes(b.a) && b.victims.includes(id))));
      return far && !again;
    });
    if (fled) winner = w;
  }
  if (!winner) return { ...res, reason: 'unclear' };
  res.winner = winner;
  res.died = died;
  // A fight that wins the game plays on to its last round: the winning tribute.
  const result = g.row.meta.result, gameEnd = g.rounds.round[g.rounds.round.length - 1];
  const wonGame = (result.winner === ours) === (winner === 'blue');
  if (wonGame && gameEnd - end <= FINALE && gameEnd - start + 1 <= MAX_ROUNDS + FINALE && !respawnIn(end, gameEnd)
    && !all.some(b => b.r > end && ids.includes(b.a))) { res.end = gameEnd; res.finale = true; }
  return res;
}

/**
 * The pit window for a fight (16x12, clamped into the map), or null if its blows don't fit. Every blow's tiles and
 * every death must be inside with a margin; within that, the window sits where it shows the most of the fighters
 * (their tiles round by round, and every walk, dash, recall or teleport tile) and of the camps that hit them or that
 * they hit. Fighters may walk out of it and back: `shown` is the share of their rounds they spend in it.
 */
export function windowFor(g, res) {
  const fighters = new Set(res.ids), must = res.blows.flatMap(blowTiles), soft = [], stays = [];
  for (let r = res.start - 1; r <= res.end; r++) for (const id of res.ids) {
    const s = stateAt(g, id, r);
    if (s && s.alive && s.x !== null) stays.push([s.x, s.y]);
  }
  // Fighters' tiles round by round count twice: the window is for them first.
  soft.push(...stays, ...stays);
  const camps = new Set();
  for (const e of g.events) {
    if (e.r < res.start || e.r > res.end) continue;
    if (fighters.has(e.a)) {
      for (const k of ['f', 'moved', 'at']) if (Array.isArray(e[k])) soft.push(e[k]);
      if (['move', 'recall_end', 'teleport_end'].includes(e.k)) soft.push(e.to);
      if (e.k === 'attack' || e.k === 'cast') {
        if (e.camp !== undefined) camps.add(e.camp);
        for (const [id] of e.cdmg ?? []) camps.add(id);
      }
    }
    if (e.k === 'camp_attack' && (fighters.has(e.tgt) || (e.xdmg ?? []).some(([id]) => fighters.has(id)))) camps.add(e.camp);
    if (e.k === 'death' && fighters.has(e.v)) { must.push(e.at); if (e.camp !== undefined) camps.add(e.camp); }
  }
  // A camp counts as a fighter's whole stay beside it.
  for (const id of camps) { const c = g.map.camps.find(c => c.id === id); for (let k = 0; k < 4; k++) soft.push([c.x, c.y]); }
  const W = Math.min(PIT.w, g.map.width), H = Math.min(PIT.h, g.map.height);
  const x0 = Math.min(...must.map(p => p[0])), x1 = Math.max(...must.map(p => p[0]));
  const y0 = Math.min(...must.map(p => p[1])), y1 = Math.max(...must.map(p => p[1]));
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  // As wide a margin as fits, up to PIT.margin, on each axis.
  const mx = Math.min(PIT.margin, Math.floor((W - bw) / 2)), my = Math.min(PIT.margin, Math.floor((H - bh) / 2));
  if (mx < 1 || my < 1) return { fit: false, bw, bh, camps };
  let best = null;
  for (let wx = Math.max(0, x1 + mx - W + 1); wx <= Math.min(g.map.width - W, x0 - mx); wx++)
    for (let wy = Math.max(0, y1 + my - H + 1); wy <= Math.min(g.map.height - H, y0 - my); wy++) {
      const n = soft.filter(([x, y]) => x >= wx && x < wx + W && y >= wy && y < wy + H).length;
      // Ties go to the window most nearly centred on the blows.
      const off = Math.abs(wx + W / 2 - (x0 + x1 + 1) / 2) + Math.abs(wy + H / 2 - (y0 + y1 + 1) / 2);
      if (!best || n > best.n || (n === best.n && off < best.off)) best = { n, off, wx, wy };
    }
  if (!best) return { fit: false, bw, bh, camps };
  const inside = stays.filter(([x, y]) => x >= best.wx && x < best.wx + W && y >= best.wy && y < best.wy + H).length / stays.length;
  return { fit: true, bw, bh, camps, shown: inside, window: { x0: best.wx, y0: best.wy, w: W, h: H } };
}
