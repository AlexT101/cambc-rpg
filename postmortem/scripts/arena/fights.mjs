// Fight detection and judging for the arena: champion-on-champion blows clustered into fights, each judged for a
// clear-cut outcome and a window that fits the pit.
import { stateAt, cheb } from './lib.mjs';

export const PIT = { w: 16, h: 11, margin: 2 };
export const GAP = 4;          // rounds without a blow between fighters that end a fight
export const LEAD = 2;         // rounds shown before the first blow
export const TAIL = 1;         // rounds shown after the last blow
export const MAX_ROUNDS = 25, MIN_ROUNDS = 3;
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
 * Judges one cluster: its fighters, rounds, outcome and window, or a reason it is dropped.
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
  const start = Math.max(1, first - LEAD), end = last + TAIL;
  const ids = [...fighters].sort((a, b) => a - b);
  const res = { first, last, start, end, ids, side, reason: null };
  const length = end - start + 1;
  if (length > MAX_ROUNDS) return { ...res, reason: `long ${length}` };
  if (length < MIN_ROUNDS) return { ...res, reason: `short ${length}` };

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
  return res;
}

/**
 * The tiles a fight needs on screen: every fighter's position over the moment (end-of-round states and every walk,
 * dash, recall or teleport tile between), the camps that hit a fighter or that a fighter hits, and the blows' target
 * tiles. Returns the pit window (16x11, clamped into the map) or null if they don't fit with the margin.
 */
export function windowFor(g, res) {
  const fighters = new Set(res.ids), pts = [], targets = [], camps = new Set();
  for (let r = res.start - 1; r <= res.end; r++) for (const id of res.ids) {
    const s = stateAt(g, id, r);
    if (s && s.alive && s.x !== null) pts.push([s.x, s.y]);
  }
  for (const e of g.events) {
    if (e.r < res.start || e.r > res.end) continue;
    if (fighters.has(e.a)) {
      for (const k of ['f', 'moved', 'at']) if (Array.isArray(e[k])) pts.push(e[k]);
      if (['move', 'recall_end', 'teleport_end'].includes(e.k)) pts.push(e.to);
      if (e.k === 'attack' || e.k === 'cast') {
        targets.push(e.to);
        if (e.camp !== undefined) camps.add(e.camp);
        for (const [id] of e.cdmg ?? []) camps.add(id);
      }
    }
    if (e.k === 'camp_attack' && (fighters.has(e.tgt) || (e.xdmg ?? []).some(([id]) => fighters.has(id)))) camps.add(e.camp);
    if (e.k === 'death' && fighters.has(e.v)) { pts.push(e.at); if (e.camp !== undefined) camps.add(e.camp); }
  }
  for (const id of camps) { const c = g.map.camps.find(c => c.id === id); pts.push([c.x, c.y]); }
  const m = PIT.margin;
  let x0 = Math.min(...pts.map(p => p[0])) - m, x1 = Math.max(...pts.map(p => p[0])) + m;
  let y0 = Math.min(...pts.map(p => p[1])) - m, y1 = Math.max(...pts.map(p => p[1])) + m;
  for (const t of targets) { x0 = Math.min(x0, t[0]); x1 = Math.max(x1, t[0]); y0 = Math.min(y0, t[1]); y1 = Math.max(y1, t[1]); }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  if (bw > PIT.w || bh > PIT.h) return { fit: false, bw, bh, camps };
  // Centre the box in the pit, then keep the pit on the map.
  const W = Math.min(PIT.w, g.map.width), H = Math.min(PIT.h, g.map.height);
  let wx = x0 - Math.floor((W - bw) / 2), wy = y0 - Math.floor((H - bh) / 2);
  wx = Math.max(0, Math.min(g.map.width - W, wx)); wy = Math.max(0, Math.min(g.map.height - H, wy));
  return { fit: true, bw, bh, camps, window: { x0: wx, y0: wy, w: W, h: H } };
}
