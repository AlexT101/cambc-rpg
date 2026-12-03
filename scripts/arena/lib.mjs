// Shared loaders for the arena scripts: our tournament games from the replay extractor's cache, per-round state,
// per-camp health (rebuilt from events; the cache only keeps group totals) and map themes.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OUT_DIR = path.join(ROOT, 'src', 'game', 'arena');

/**
 * The replays: references/replays/, or --replays DIR. It holds what these scripts read of our tournament replays as the
 * competition repo's extractor (tools/replay/extract.mjs, in commit f6f5e91) left them: its cache's index, enums and
 * maps, every game's meta.json and our games' events and rounds in .analysis/, and each tournament's tournament.json.
 */
export function replaysDir() {
  const i = process.argv.indexOf('--replays');
  return i > 0 ? path.resolve(process.argv[i + 1]) : path.join(ROOT, 'references', 'replays');
}

export const OUR_TEAM = '547efb5b-57e5-4355-8501-3b331f506d62';   // named "newer team" in the qualifiers

/**
 * The tournaments we source fights from, each a directory of the replays holding tournament.json (fetched with each
 * match's replays by the competition repo's tools/fetch_tournament.py, in commit f6f5e91): its public name, id prefix and bracket code -> [stage, id] (a code not listed
 * gets "Upper/Lower bracket round N").
 */
const TOURNAMENTS = {
  finals: {
    name: 'Finals', prefix: '', stages: {
      w1: ['Upper bracket round 1', 'ub1'], w2: ['Upper bracket quarterfinal', 'ub2'], w3: ['Upper bracket semifinal', 'ub3'],
      l4: ['Lower bracket quarterfinal', 'lb4'], l5: ['Lower bracket semifinal', 'lb5'], l6: ['Lower bracket final', 'lb6'],
      final: ['Grand final', 'gf1'], reset: ['Grand final reset', 'gf2'],
    },
  },
  qualifiers: {
    name: 'International qualifiers', prefix: 'q', stages: {
      w6: ['Upper bracket quarterfinal', 'ub6'], w7: ['Upper bracket semifinal', 'ub7'], w8: ['Upper bracket final', 'ub8'],
      l14: ['Lower bracket quarterfinal', 'lb14'], l15: ['Lower bracket semifinal', 'lb15'], l16: ['Lower bracket final', 'lb16'],
      final: ['Grand final', 'gf1'], reset: ['Grand final reset', 'gf2'],
    },
  },
};
const SLUGS = { 'Intercontinental Fish': 'fish', 'Claudus Maximus': 'claudus', VeryGood: 'verygood', test4: 'test4', Mite: 'mite' };

export function gz(p) { return zlib.gunzipSync(fs.readFileSync(p)); }

/** Our games: one row per replay of ours in each tournament's directory, with the match's stage. */
export function ourGames(replays = replaysDir()) {
  const ana = path.join(replays, '.analysis');
  const index = JSON.parse(fs.readFileSync(path.join(ana, 'index.json'), 'utf8'));
  const brackets = new Map();
  for (const dir of Object.keys(TOURNAMENTS)) {
    const p = path.join(replays, dir, 'tournament.json');
    if (fs.existsSync(p)) brackets.set(dir, new Map(JSON.parse(fs.readFileSync(p, 'utf8')).bracket.map(m => [m.groupId, m])));
  }
  const rows = [];
  for (const g of index.games) {
    const parts = g.source.replace(/\\/g, '/').split('/'), tour = TOURNAMENTS[parts[1]], byGroup = brackets.get(parts[1]);
    if (!tour || !byGroup) continue;
    const meta = JSON.parse(fs.readFileSync(path.join(ana, g.dir, 'meta.json'), 'utf8'));
    const match = byGroup.get(meta.group?.id);
    if (!match || ![match.a, match.b].some(s => s?.teamId === OUR_TEAM)) continue;
    const ours = meta.teams.findIndex(t => t.id === OUR_TEAM);
    if (ours < 0) throw new Error(`${g.source}: we are neither team`);
    const code = match.code.split('-')[0], [, ub, n] = code.match(/^([wl])(\d+)$/) ?? [];
    const [stageName, stageId] = tour.stages[code] ?? (ub ? [`${ub === 'w' ? 'Upper' : 'Lower'} bracket round ${n}`, `${ub === 'w' ? 'ub' : 'lb'}${n}`] : ['', 'x']);
    const opponent = meta.teams[1 - ours].name;
    rows.push({
      ana, dir: g.dir, source: g.source, tournament: parts[1], match: parts[2], game: parts[3], gameNo: parseInt(parts[3]), map: meta.map.name,
      ours, opponent, stage: tour.prefix ? `${tour.name}, ${stageName.toLowerCase()}` : stageName, stageId: tour.prefix + stageId,
      slug: SLUGS[opponent] ?? opponent.toLowerCase().replace(/[^a-z0-9]+/g, ''), meta, ok: g.ok,
    });
  }
  rows.sort((a, b) => a.tournament.localeCompare(b.tournament) || a.match.localeCompare(b.match) || a.gameNo - b.gameNo);
  return rows;
}

/** A game's events, per-round state and static map. */
export function loadGame(row) {
  const d = path.join(row.ana, row.dir);
  const events = gz(path.join(d, 'events.jsonl.gz')).toString('utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  events.sort((a, b) => a.s - b.s || a.t - b.t);
  const rounds = JSON.parse(gz(path.join(d, 'rounds.json.gz')).toString('utf8'));
  const map = JSON.parse(fs.readFileSync(path.join(d, row.meta.mapFile), 'utf8'));
  const enums = JSON.parse(fs.readFileSync(path.join(row.ana, 'enums.json'), 'utf8'));
  const idx = new Map(rounds.round.map((r, i) => [r, i]));
  const champ = new Map(rounds.champions.map(c => [c.id, c]));
  return { row, events, rounds, map, enums, idx, champ };
}

/** A champion's state at the end of round r (the extractor's rows are end-of-round). */
export function stateAt(g, id, r) {
  const c = g.champ.get(id), i = g.idx.get(Math.max(1, r));
  if (i === undefined) return null;
  const pick = k => c[k][i];
  return {
    x: pick('x'), y: pick('y'), hp: pick('hp'), maxHp: pick('maxHp'), alive: !!pick('alive'), gems: pick('gems'),
    shield: pick('shield'), stun: pick('stun'), str: pick('str'), foc: pick('foc'), cd0: pick('cd0'), cd1: pick('cd1'),
    items: pick('items'), chan: pick('chan'),
  };
}

/** Emblem families owned (one entry per emblem) and loose shards, from an item list [id, count, ...]. */
export function itemsOf(enums, items) {
  const emblems = [];
  let shards = 0;
  for (let i = 0; i < items.length; i += 2) {
    const name = enums.items[items[i]], n = items[i + 1];
    if (/ Emblem of /.test(name)) for (let k = 0; k < n; k++) emblems.push(name.split(' ')[0]);
    else if (/ Shard of /.test(name)) shards += n;
  }
  return { emblems, shards };
}

/**
 * Every camp's health and liveness at the end of each round, rebuilt from damage, deaths and group respawns.
 * Returns campsAt(r) -> Map(campId -> {hp, alive}). Checked against the cache's group totals (checkCamps).
 */
export function campTracker(g) {
  const hp = new Map(g.map.camps.map(c => [c.id, c.hp])), alive = new Map(g.map.camps.map(c => [c.id, true]));
  const byGroup = new Map(g.map.groups.map(gr => [gr.id, gr.camps]));
  const maxHp = new Map(g.map.camps.map(c => [c.id, c.hp]));
  const snaps = new Map();
  let ei = 0;
  const last = g.rounds.round[g.rounds.round.length - 1];
  const hit = (id, d) => { if (hp.has(id)) hp.set(id, Math.max(0, hp.get(id) - d)); };
  for (let r = 1; r <= last; r++) {
    for (; ei < g.events.length && g.events[ei].r <= r; ei++) {
      const e = g.events[ei];
      if (e.cdmg) for (const [id, d] of e.cdmg) hit(id, d);
      if (e.k === 'camp_attack' && e.refl) for (const [id, d] of e.refl) hit(id, d);
      if (e.k === 'camp_death') { hp.set(e.camp, 0); alive.set(e.camp, false); }
      if (e.k === 'group_respawn') for (const id of byGroup.get(e.g) ?? []) { hp.set(id, maxHp.get(id)); alive.set(id, true); }
    }
    snaps.set(r, new Map([...hp].map(([id, h]) => [id, { hp: h, alive: alive.get(id) }])));
  }
  return r => snaps.get(Math.max(1, r));
}

/** Rebuilt group health against the cache's group rows: returns the worst absolute mismatch. */
export function checkCamps(g, campsAt) {
  const cols = g.rounds.groupCols, iR = cols.indexOf('round'), iG = cols.indexOf('group'), iH = cols.indexOf('hp');
  const byGroup = new Map(g.map.groups.map(gr => [gr.id, gr.camps]));
  let worst = 0;
  for (const row of g.rounds.groups) {
    const r = row[iR], snap = campsAt(r);
    if (!snap) continue;
    let sum = 0;
    for (const id of byGroup.get(row[iG]) ?? []) { const c = snap.get(id); if (c && c.alive) sum += c.hp; }
    worst = Math.max(worst, Math.abs(sum - row[iH]));
  }
  return worst;
}

/** Map name in a replay ("06crystal_cave") to its file under references/maps/ ("06crystal-cave.map26a"). */
export function mapFile(name) { return path.join(ROOT, 'references', 'maps', `${name.replace(/_/g, '-')}.map26a`); }

/** Each map's theme, by the grass colour its file paints, as scripts/extract/extract-maps.mjs reads it. */
export async function themes(names) {
  const { createEngine } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'engine', 'wasm.mjs')).href);
  const src = fs.readFileSync(path.join(ROOT, 'src', 'game', 'themes.ts'), 'utf8'), byGrass = new Map();
  for (const m of src.matchAll(/export const (\w+): Theme = \{\s*palette: \{\s*grass: (0x[0-9a-f]+)/g)) byGrass.set(parseInt(m[2], 16), m[1].toLowerCase());
  const engine = await createEngine(), out = new Map();
  for (const name of names) {
    const bytes = fs.readFileSync(mapFile(name)), x = engine.x, o = engine.out;
    engine.withBytes(bytes, (p, n) => engine.ck(x.MapBuilder_FromFileBytes(p, n, o), 'decode map'));
    const h = engine.dv.getBigUint64(o, true);
    try {
      engine.ck(x.MapBuilder_GetGroundGrassColor(h, o), 'grass');
      out.set(name, byGrass.get(engine.dv.getUint32(o, true)) ?? 'meadow');
    } finally { x.MapBuilder_Destroy(h); }
  }
  return out;
}

export const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
