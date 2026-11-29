// Finds the fight pit's moments in our tournament replays and writes src/game/arena/moments.json and MOMENTS.md.
//   node scripts/arena/build.mjs [--repo DIR] [--count N] [--list]
// --repo: the checkout with replays/ (default: this one, else the main checkout of this worktree).
// --list: print every candidate with its score instead of writing.
// Replays must be extracted first: node tools/replay/extract.mjs replays/finals (in the checkout with replays/).
import fs from 'node:fs';
import path from 'node:path';
import { ourGames, loadGame, stateAt, itemsOf, campTracker, themes, cheb, OUT_DIR } from './lib.mjs';
import { blows, cluster, fights, judge, windowFor } from './fights.mjs';
import { summarise } from './summary.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const COUNT = parseInt(arg('--count', '28'));
const MIN_SHOWN = 0.6;   // a fight whose fighters spend more of it than this off the set isn't one to watch there
const QUIET = 5;         // rounds without action a fight may hold before each further one counts against it
const MIN_SCORE = 15;   // a fight under this is a stomp or a scuffle: the deck goes short rather than deal it
const MIN_RED = 1 / 3;   // of the moments, at least this share won by the rival, so a bet on them is never a sure loss
const BIG_BAG = 50;   // gems: a bag worth a mention

const r1 = x => Math.round(x * 10) / 10;
const tile = p => [p[0], p[1]];

/** Real recalls and tributes only: a start cancelled by the next round is our bots' (and others') feint. */
function channelFilter(g) {
  const keep = new Set(), cancels = new Set();
  const open = new Map();
  for (const e of g.events) {
    if (e.k === 'recall_start' || e.k === 'tribute_start') open.set(`${e.k[0]}${e.a}`, e);
    else if (['recall_end', 'tribute_end', 'recall_cancel', 'tribute_cancel'].includes(e.k)) {
      const key = `${e.k[0]}${e.a}`, st = open.get(key);
      open.delete(key);
      if (!st) continue;
      const real = e.k.endsWith('_end') || e.r - st.r >= 2;
      if (real) { keep.add(st); if (e.k.endsWith('cancel')) cancels.add(e); }
    }
  }
  for (const st of open.values()) keep.add(st);   // still channelling at the game's end
  return { keep, cancels };
}

/**
 * A side's strength: its health times its damage rate (Strength, plus Focus spent every 8 rounds), Lanchester's
 * square law with each side's damage pooled. `states` are {hp, shield, str, foc}.
 */
function power(states) {
  const hp = states.reduce((a, s) => a + s.hp + s.shield, 0), dps = states.reduce((a, s) => a + s.str + 0.2 * s.foc, 0);
  return hp * dps;
}
const ADV_CAP = 3;   // ln of a 20x power ratio: a side wiped out is this far behind, not infinitely

/** ln(blue power / red power) at each round's end, from the moment's frames; Prism's Focus follows its bag. */
function advantage(m, startStates) {
  const at = frame => {
    const p = { blue: [], red: [] };
    for (const f of m.fighters) {
      const s = frame ? frame[f.id] : { hp: f.hp, shield: 0, gems: f.gems, alive: true };
      if (!s.alive) continue;
      const st = startStates[f.id], foc = st.foc + (f.type === 'Prism' ? 1.5 * (s.gems - f.gems) : 0);
      p[f.side].push({ hp: s.hp, shield: s.shield ?? 0, str: st.str, foc });
    }
    const b = power(p.blue), r = power(p.red);
    return !b && !r ? 0 : !r ? ADV_CAP : !b ? -ADV_CAP : Math.max(-ADV_CAP, Math.min(ADV_CAP, Math.log(b / r)));
  };
  return [at(null), ...m.rounds.map(r => at(r.end))];
}

function build(g, res, win, campsAt, theme, channels) {
  const { row } = g, fighters = new Set(res.ids), side = res.side;
  const W = win.window, inWin = (x, y) => x >= W.x0 && x < W.x0 + W.w && y >= W.y0 && y < W.y0 + W.h;
  const name = id => g.row.meta.champions.find(c => c.id === id).name;
  const start = res.start, end = res.end;
  const startCamps = campsAt(start - 1);
  const camps = g.map.camps.filter(c => inWin(c.x, c.y)).map(c => {
    const s = startCamps.get(c.id);
    return { id: c.id, type: c.type, x: c.x, y: c.y, hp: r1(s.hp), maxHp: c.hp, alive: s.alive };
  });
  const campIds = new Set(camps.map(c => c.id));
  const fighterList = res.ids.map(id => {
    const s = stateAt(g, id, start - 1), it = itemsOf(g.enums, s.items);
    return {
      id, side: side(id), type: name(id), x: s.x, y: s.y, hp: r1(s.hp), maxHp: r1(s.maxHp), strength: r1(s.str), focus: r1(s.foc), gems: s.gems,
      emblems: it.emblems, shards: it.shards, cooldowns: [s.cd0, s.cd1],
    };
  });
  // Frames: end-of-round state; a dead fighter stays on the tile it fell on.
  const lastPos = new Map(res.ids.map(id => { const s = stateAt(g, id, start - 1); return [id, [s.x, s.y]]; }));
  const deathAt = new Map();
  for (const e of g.events) if (e.k === 'death' && fighters.has(e.v) && e.r >= start && e.r <= end) deathAt.set(e.v, e.at);
  const rounds = [];
  let ei = g.events.findIndex(e => e.r >= start);
  for (let r = start; r <= end; r++) {
    const events = [];
    for (; ei < g.events.length && g.events[ei].r === r; ei++) {
      const ev = convert(g, g.events[ei], fighters, campIds, channels);
      if (ev) events.push(ev);
    }
    const endState = {};
    for (const id of res.ids) {
      const s = stateAt(g, id, r);
      if (s.alive && s.x !== null) lastPos.set(id, [s.x, s.y]);
      else if (deathAt.has(id)) lastPos.set(id, deathAt.get(id));
      const [x, y] = lastPos.get(id);
      endState[id] = { x, y, hp: s.alive ? r1(s.hp) : 0, shield: r1(s.shield), gems: s.alive ? s.gems : 0, alive: s.alive, stunned: s.alive && s.stun > 0 };
    }
    rounds.push({ round: r, end: endState, events });
  }
  const terrain = key => g.map[key].filter(([x, y]) => inWin(x, y)).map(tile);
  const spawns = g.map.spawn.map((sp, team) => {
    const tiles = [];
    for (let y = sp.minY; y <= sp.maxY; y++) for (let x = sp.minX; x <= sp.maxX; x++) if (inWin(x, y)) tiles.push([x, y]);
    return { side: team === row.ours ? 'blue' : 'red', tiles };
  }).filter(s => s.tiles.length);
  return {
    id: `${row.slug}-${row.stageId}-g${String(row.gameNo).padStart(2, '0')}-r${start}`,
    source: { match: row.match, game: row.game, rounds: [start, end] },
    opponent: row.opponent, stage: row.stage, map: row.map, theme,
    window: W, walls: terrain('walls'), holes: terrain('holes'), bushes: terrain('bushes'), altars: terrain('altars'),
    spawns, camps, fighters: fighterList, rounds, winner: res.winner, tags: [], summary: '',
  };
}

/** An extractor event as the pit's format has it, or null if it involves none of the moment's fighters or camps. */
function convert(g, e, fighters, camps, channels) {
  const dmgOf = list => (list ?? []).filter(([id]) => fighters.has(id)).map(([id, d]) => [id, r1(d)]);
  const cdmgOf = list => (list ?? []).filter(([id]) => camps.has(id)).map(([id, d]) => [id, r1(d)]);
  const stunOf = list => (list ?? []).filter(id => fighters.has(id));
  switch (e.k) {
    case 'move': return fighters.has(e.a) ? { k: 'move', a: e.a, f: tile(e.f), to: tile(e.to) } : null;
    case 'attack': case 'cast': {
      if (!fighters.has(e.a)) return null;
      const o = { k: e.k, a: e.a };
      if (e.k === 'cast') Object.assign(o, { slot: e.slot, ab: e.ab });
      o.f = tile(e.f); o.to = tile(e.to);
      if (e.tgt !== undefined && fighters.has(e.tgt)) o.tgt = e.tgt;
      if (e.camp !== undefined && camps.has(e.camp)) o.camp = e.camp;
      if (e.moved) o.moved = tile(e.moved);
      o.dmg = dmgOf(e.dmg);
      const cd = cdmgOf(e.cdmg); if (cd.length) o.cdmg = cd;
      if (e.heal) { const h = dmgOf(e.heal); if (h.length) o.heal = h; }
      if (e.shield) { const s = dmgOf(e.shield); if (s.length) o.shield = s; }
      const st = stunOf(e.stun); if (st.length) o.stun = st;
      if (e.refl && fighters.has(e.reflBy)) { o.refl = r1(e.refl); o.reflBy = e.reflBy; }
      return o;
    }
    case 'camp_attack': {
      if (!camps.has(e.camp) || !fighters.has(e.tgt)) return null;
      const o = { k: 'camp_attack', camp: e.camp, tgt: e.tgt, dmg: r1(e.dmg) };
      const x = dmgOf(e.xdmg); if (x.length) o.xdmg = x;
      return o;
    }
    case 'death': {
      if (!fighters.has(e.v)) return null;
      const o = { k: 'death', v: e.v };
      if (e.by !== undefined && fighters.has(e.by)) o.by = e.by;
      if (e.camp !== undefined && camps.has(e.camp)) o.camp = e.camp;
      o.gems = e.gems;
      return o;
    }
    case 'camp_death': return camps.has(e.camp) ? { k: 'camp_death', camp: e.camp, ...(fighters.has(e.by) ? { by: e.by } : {}) } : null;
    case 'recall_start': case 'tribute_start':
      return fighters.has(e.a) && channels.keep.has(e) ? { k: e.k, a: e.a, at: tile(e.at) } : null;
    case 'recall_end': return fighters.has(e.a) ? { k: 'recall_end', a: e.a, at: tile(e.to), f: tile(e.f) } : null;
    case 'tribute_end': return fighters.has(e.a) ? { k: 'tribute_end', a: e.a, at: (s => [s.x, s.y])(stateAt(g, e.a, e.r)) } : null;
    case 'recall_cancel': case 'tribute_cancel':
      return fighters.has(e.a) && channels.cancels.has(e) ? { k: e.k, a: e.a, cause: e.cause } : null;
    case 'teleport_start': return fighters.has(e.a) ? { k: 'teleport_start', a: e.a, at: tile(e.to) } : null;
    case 'teleport_end': return fighters.has(e.a) ? { k: 'teleport_end', a: e.a, at: tile(e.to) } : null;
    default: return null;
  }
}

/** Facts the score, tags and summary read off a moment. */
function features(g, res, m) {
  const f = { blue: m.fighters.filter(x => x.side === 'blue'), red: m.fighters.filter(x => x.side === 'red') };
  const evs = m.rounds.flatMap(r => r.events.map(e => ({ ...e, r: r.round })));
  const deaths = evs.filter(e => e.k === 'death');
  const winner = m.winner, loser = winner === 'blue' ? 'red' : 'blue';
  const sideOf = id => m.fighters.find(x => x.id === id).side;
  const startStates = Object.fromEntries(m.fighters.map(x => [x.id, stateAt(g, x.id, res.start - 1)]));
  const pw = s => power(f[s].map(x => startStates[x.id]));
  const stuns = evs.filter(e => e.stun?.length);
  const stunned = new Set(stuns.flatMap(e => e.stun));
  const lostIds = new Set(deaths.map(d => d.v));
  const firstBlow = evs.find(e => (e.k === 'attack' || e.k === 'cast') && (e.dmg.length || e.stun));
  const prisms = m.fighters.filter(x => x.type === 'Prism');
  const swing = deaths.filter(d => d.by !== undefined).reduce((a, d) => a + d.gems, 0);
  // Gems each kill paid its killer (both bags for Cassi and Issac); a step killing two repeats it, so once per step.
  const killGems = new Map(), steps = new Set();
  for (const e of g.events) if (e.k === 'death' && e.r >= res.start && e.r <= res.end && e.gemsTo !== undefined && !steps.has(e.s) && res.ids.includes(e.v)) {
    steps.add(e.s); killGems.set(e.v, e.gemsTo);
  }
  for (const e of g.events) if (e.k === 'death' && e.linked !== undefined && res.ids.includes(e.v) && killGems.has(e.linked)) killGems.set(e.v, killGems.get(e.linked));
  // Killing blows that took 90% of the victim's health or more in one hit.
  const oneShot = new Set();
  for (const r of m.rounds) r.events.forEach((e, i) => {
    if (e.k !== 'death' || e.by === undefined) return;
    const blow = r.events.slice(0, i).reverse().find(b => (b.k === 'attack' || b.k === 'cast') && b.dmg.some(([id]) => id === e.v));
    const v = m.fighters.find(x => x.id === e.v);
    if (blow && blow.dmg.find(([id]) => id === e.v)[1] >= 0.9 * v.maxHp) oneShot.add(e.v);
  });
  // The winner's edge over the fight, and how much each side hurt the other.
  const sign = winner === 'blue' ? 1 : -1, adv = advantage(m, startStates).map(a => sign * a);
  const dealt = { blue: 0, red: 0 };
  for (const e of evs) if (e.dmg && m.fighters.some(x => x.id === e.a)) for (const [id, d] of e.dmg) if (sideOf(id) !== sideOf(e.a)) dealt[sideOf(e.a)] += d;
  // Picks each side lost, a victim already under 40% health at the start counting half (it was half dead already).
  const pickOf = x => (x.type === 'Issac' && m.fighters.some(y => y.id === x.id - 1 && y.type === 'Cassi') ? x.id - 1 : x.id);
  const lostValue = s => {
    const byPick = new Map();
    for (const x of f[s]) if (lostIds.has(x.id)) byPick.set(pickOf(x), Math.max(byPick.get(pickOf(x)) ?? 0, x.hp >= 0.4 * x.maxHp ? 1 : 0.5));
    return [...byPick.values()].reduce((a, v) => a + v, 0);
  };
  // Stretches with nothing to watch: rounds without a blow, a death or gems scored.
  const busy = new Set([...res.blows.map(b => b.r), ...evs.filter(e => e.k === 'death' || e.k === 'tribute_end').map(e => e.r)]);
  const lulls = [];
  for (let r = res.start, run = 0; r <= res.end + 1; r++) {
    if (r <= res.end && !busy.has(r)) run++;
    else { if (run) lulls.push(run); run = 0; }
  }
  // How hard the winners were pressed: the damage they took (champions' and camps') over their health at the start.
  const taken = evs.reduce((a, e) => a + (e.k === 'attack' || e.k === 'cast' ? e.dmg : []).filter(([id]) => sideOf(id) === winner).reduce((b, [, d]) => b + d, 0)
    + (e.k === 'camp_attack' && sideOf(e.tgt) === winner ? e.dmg + (e.xdmg ?? []).filter(([id]) => sideOf(id) === winner).reduce((b, [, d]) => b + d, 0) : 0), 0);
  const strain = taken / f[winner].reduce((a, x) => a + x.hp, 0);
  return {
    adv, dealt, strain, lostValue: { blue: lostValue('blue'), red: lostValue('red') }, finale: !!res.finale, shown: res.shown,
    lulls,
    f, evs, deaths, winner, loser, sideOf, stunned, lostIds, killGems, oneShot,
    picks: { blue: res.tally.blue.picks, red: res.tally.red.picks }, bodies: { blue: f.blue.length, red: f.red.length },
    dead: { blue: res.tally.blue.dead, red: res.tally.red.dead },
    power: { blue: pw('blue'), red: pw('red') }, initiator: firstBlow ? sideOf(firstBlow.a) : null,
    prismBag: Math.max(0, ...prisms.filter(x => x.side === 'blue').map(x => x.gems)),
    redPrismBag: Math.max(0, ...prisms.filter(x => x.side === 'red').map(x => x.gems)),
    swing, bigDeath: Math.max(0, ...deaths.filter(d => d.by !== undefined).map(d => d.gems)),
    campKill: deaths.some(d => d.camp !== undefined),
    decisiveStun: [...stunned].some(id => lostIds.has(id)),
    wiped: f[loser].every(x => lostIds.has(x.id)),
    length: res.end - res.start + 1,
  };
}

/**
 * How worth watching a fight is: many fighters, many kills (both sides' count: a trade is a fight), a result the card
 * doesn't give away (the sides' strength close at the start, or the weaker winning), the lead swinging, the losers
 * hitting back. A stomp (the stronger side winning by a mile) scores little however many it kills.
 */
function tagsAndScore(row, ft) {
  const tags = [], w = ft.winner, l = ft.loser, parts = {};
  const clamp01 = x => Math.max(0, Math.min(1, x));
  tags.push(`${ft.bodies.blue}v${ft.bodies.red}`);
  const a0 = ft.adv[0], low = Math.min(...ft.adv);
  parts.crowd = 2 * (ft.picks.blue + ft.picks.red - 2);
  parts.kills = 3 * ft.lostValue[l] + 3 * ft.lostValue[w];
  if (ft.dead[w] > 0) tags.push('trade');
  if (ft.picks[w] < ft.picks[l]) { tags.push('outnumbered'); parts.outnumbered = 2 * (ft.picks[l] - ft.picks[w]); }
  // Strength at the start: the winner behind (an upset), level, or far ahead (a stomp).
  // The strength model (power) misses burst like a big-bag Prism's, so what happened weighs more: the winners
  // pressed (taking much of their health in damage) or barely scratched.
  parts.underdog = 3 * clamp01(-a0 / Math.log(3));
  if (a0 < 0) tags.push('upset');
  parts.favourite = -3 * clamp01((a0 - Math.log(2)) / Math.log(4));
  parts.pressed = 6 * clamp01(ft.strain / 0.6);
  if (ft.dead[w] === 0 && ft.strain < 0.15) { tags.push('stomp'); parts.stomp = -5 * (1 - ft.strain / 0.15); }
  // The winner's edge dropping on the way (hit hard, or a kill against them) before it won.
  parts.swing = 3 * clamp01((a0 - low) / Math.log(4));
  if (low < 0 && a0 >= 0) tags.push('comeback');
  if (ft.wiped && ft.picks[l] >= 2) tags.push('wipe');
  if (ft.bigDeath >= 100) { tags.push('bag-swing'); parts.bag = 1; }
  if (ft.finale) { tags.push('finale'); parts.finale = 2; }
  if (row.stageId === 'gf1' || row.stageId === 'gf2') { tags.push('grand-final'); parts.final = row.stageId === 'gf2' ? 2.5 : 1.5; }
  // Lulls, and fighters off the set, drag: each round of a lull past QUIET, and each share of the fighters' time away.
  parts.lull = -0.5 * ft.lulls.reduce((a, n) => a + Math.max(0, n - QUIET), 0);
  parts.pace = -0.06 * Math.max(0, ft.length - 20 * (ft.dead.blue + ft.dead.red));
  parts.offset = -25 * (1 - ft.shown);
  tags.push(`${w}-win`);
  const score = Object.values(parts).reduce((a, v) => a + v, 0);
  return { tags, score, parts };
}

// --- main ---
const rows = ourGames();
const themeOf = await themes([...new Set(rows.map(r => r.map))]);
const cands = [];
let found = 0, failed = [];
for (const row of rows) {
  if (!row.ok) { failed.push(row.game); continue; }
  const g = loadGame(row), all = blows(g), campsAt = campTracker(g), channels = channelFilter(g);
  const clusters = cluster(all);
  found += clusters.length;
  // Every fight a run of skirmishes makes; of those overlapping in one game, the best.
  const mine = [];
  for (const c of fights(clusters)) {
    const res = judge(g, c, all);
    if (res.reason) continue;
    const win = windowFor(g, res);
    if (!win.fit || win.shown < MIN_SHOWN) continue;
    res.shown = win.shown;
    const m = build(g, res, win, campsAt, themeOf.get(row.map), channels);
    const ft = features(g, res, m), { tags, score, parts } = tagsAndScore(row, ft);
    m.tags = tags.filter(t => !t.endsWith('-win'));
    mine.push({ m, ft, score, parts, row, res });
  }
  mine.sort((a, b) => b.score - a.score);
  const taken = [];
  for (const c of mine) if (!taken.some(t => c.res.start <= t.res.end && t.res.start <= c.res.end)) taken.push(c);
  for (const c of taken) c.m.summary = summarise(c.m, c.ft);
  cands.push(...taken);
}
cands.sort((a, b) => b.score - a.score);

if (process.argv.includes('--list')) {
  const n = parseInt(arg('--list', '0')) || cands.length;
  for (const c of cands.slice(0, n)) console.log(c.score.toFixed(1).padStart(5), c.m.id.padEnd(28), c.m.winner.padEnd(4), String(c.m.rounds.length).padStart(3), c.m.tags.join(','),
    '|', Object.entries(c.parts).filter(([, v]) => v).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' '), '|', c.m.summary);
  console.log(`${found} fights, ${cands.length} candidates`);
  process.exit(0);
}

// Pick the best, keeping sides balanced and opponents, games, maps and sizes varied.
const chosen = [], perOpp = {}, perGame = {}, perMap = {}, perSize = {}, perStage = {};
const CAP_OPP = { Mite: 11 }, CAP_DEFAULT = 5;
const wantBlue = COUNT - Math.ceil(COUNT * MIN_RED);
// Each opponent's cap shared out between the sides as the deck is, so our wins don't use up a rival's places.
const capFor = (opp, side) => { const cap = CAP_OPP[opp] ?? CAP_DEFAULT, blue = Math.round(cap * wantBlue / COUNT); return side === 'blue' ? blue : cap - blue; };
const perOppSide = {};
function adjusted(c) {
  let s = c.score;
  s -= 2.5 * (perMap[c.m.map] ?? 0) + 1.5 * (perSize[c.m.tags[0]] ?? 0) + 0.4 * (perOpp[c.m.opponent] ?? 0) + 0.75 * (perStage[c.m.stage] ?? 0);
  return s;
}
while (chosen.length < COUNT) {
  const sideCount = s => chosen.filter(c => c.m.winner === s).length;
  const open = cands.filter(c => !chosen.includes(c) && c.score >= MIN_SCORE
    && (perGame[c.row.source] ?? 0) < 1
    && (perOppSide[`${c.m.opponent}|${c.m.winner}`] ?? 0) < capFor(c.m.opponent, c.m.winner)
    && (c.m.winner === 'red' || sideCount('blue') < wantBlue));
  if (!open.length) break;
  open.sort((a, b) => adjusted(b) - adjusted(a));
  const c = open[0];
  chosen.push(c);
  perOpp[c.m.opponent] = (perOpp[c.m.opponent] ?? 0) + 1;
  perOppSide[`${c.m.opponent}|${c.m.winner}`] = (perOppSide[`${c.m.opponent}|${c.m.winner}`] ?? 0) + 1;
  perGame[c.row.source] = (perGame[c.row.source] ?? 0) + 1;
  perMap[c.m.map] = (perMap[c.m.map] ?? 0) + 1;
  perSize[c.m.tags[0]] = (perSize[c.m.tags[0]] ?? 0) + 1;
  perStage[c.m.stage] = (perStage[c.m.stage] ?? 0) + 1;
}
// Play order: the bracket's order, then the game's.
const order = c => `${c.m.source.match}|${String(c.row.gameNo).padStart(2, '0')}|${String(c.m.source.rounds[0]).padStart(5, '0')}`;
chosen.sort((a, b) => order(a).localeCompare(order(b)));

fs.mkdirSync(OUT_DIR, { recursive: true });
const moments = chosen.map(c => c.m);
fs.writeFileSync(path.join(OUT_DIR, 'moments.json'), JSON.stringify(moments) + '\n');
fs.writeFileSync(path.join(OUT_DIR, 'MOMENTS.md'), markdown(chosen, found));
const red = moments.filter(m => m.winner === 'red').length;
console.log(`${found} fights, ${cands.length} clear-cut and fitting, ${moments.length} kept (${moments.length - red} blue, ${red} red)${failed.length ? `; failed: ${failed.join(', ')}` : ''}`);

function sketch(m) {
  const W = m.window, grid = Array.from({ length: W.h }, () => Array(W.w).fill('.'));
  const put = (x, y, ch) => { const gx = x - W.x0, gy = W.y0 + W.h - 1 - y; if (gx >= 0 && gx < W.w && gy >= 0 && gy < W.h) grid[gy][gx] = ch; };
  for (const [x, y] of m.bushes) put(x, y, '"');
  for (const [x, y] of m.holes) put(x, y, 'o');
  for (const [x, y] of m.walls) put(x, y, '#');
  for (const [x, y] of m.altars) put(x, y, '&');
  for (const s of m.spawns) for (const [x, y] of s.tiles) put(x, y, s.side === 'blue' ? '+' : '-');
  for (const c of m.camps) put(c.x, c.y, c.alive ? 'c' : 'x');
  const first = m.rounds[0].round, legend = [];
  let bi = 0, ri = 0;
  for (const f of m.fighters) {
    const ch = f.side === 'blue' ? String.fromCharCode(65 + bi++) : String.fromCharCode(97 + ri++);
    put(f.x, f.y, ch);
    legend.push(`${ch}=${f.type}${f.gems ? ` (${f.gems} gems)` : ''} ${Math.round(f.hp)}/${Math.round(f.maxHp)}`);
  }
  return `\`\`\`\n${grid.map(r => r.join('')).join('\n')}\n\`\`\`\n${legend.join(', ')}  \n(window x ${W.x0}-${W.x0 + W.w - 1}, y ${W.y0}-${W.y0 + W.h - 1}; round ${first})`;
}

function markdown(list, total) {
  const red = list.filter(c => c.m.winner === 'red').length;
  const out = [`# Fight pit moments\n`,
    `Generated by \`node scripts/arena/build.mjs\` (checked by \`node scripts/arena/check.mjs\`): ${list.length} moments from ${total} fights in our tournament games, ${list.length - red} won by us (blue), ${red} by the rival (red).\n`,
    `Sketch key: capitals are blue fighters, lower case red, at their start tiles (north up); \`#\` wall, \`o\` hole, \`"\` bush, \`&\` altar, \`c\` live camp, \`x\` dead camp, \`+\`/\`-\` blue/red spawn.\n`];
  for (const c of list) {
    const m = c.m;
    out.push(`## ${m.id}\n`, `- ${m.opponent}, ${m.stage}; ${m.map} (${m.theme}); game ${m.source.game}, rounds ${m.source.rounds[0]}-${m.source.rounds[1]} (${m.rounds.length})`,
      `- ${m.tags.join(', ')}; score ${c.score.toFixed(1)} (${Object.entries(c.parts).filter(([, v]) => v).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')})`, `- winner: **${m.winner}**`, `- ${m.summary}\n`, sketch(m), '');
  }
  return out.join('\n') + '\n';
}
