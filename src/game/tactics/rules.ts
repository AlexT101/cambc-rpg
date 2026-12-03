/**
 * The Tactics Table's rules: a pure engine (no Pixi, no imports) for a tabletop skirmish under the game's own rules
 * (`cambc-rules.yaml`), with a deterministic enemy AI. `scripts/minigames/tactics-solve.ts` runs it in Node to check a puzzle.
 *
 * - Chebyshev distance; a walk is one king step. Melee walks and attacks independently; for ranged, a walk or a basic
 *   attack spends both. Melee range 1, ranged 3, abilities 4.
 * - One cast a turn; a slot cast in round t is ready in round t + 8. Exclusive spells: no walking before or after, but a
 *   ranged champion may attack and cast one in the same turn (tools/probes/probe-exclusive-attack, cambc 5.0.1).
 * - Stun removes the target's next turn; stuns don't stack. Dash: at most 2 king steps, crossing holes and allies,
 *   not walls or enemies. Ground spells hit the 3x3 round their tile. Attack Reset restores a spent attack only.
 * - Rounds: team A starts odd rounds, team B even ones; teams alternate one champion at a time, dead ones keeping
 *   their slot; once one team is out of turns, the other's act in a row.
 * - Simplified: everything is visible (no sight lines, no bushes); within a team, champions act in the puzzle's order.
 */

export type Kind = 'prism' | 'vendetta' | 'varg' | 'cassi' | 'issac' | 'ren' | 'ryth' | 'tavi' | 'heart' | 'marcella' | 'stellar' | 'willow' | 'vesper';

export type Ability =
  | { t: 'reset'; stun?: boolean }
  | { t: 'dash'; land?: number }
  | { t: 'unit'; dmg?: number; stun?: boolean; excl: boolean }
  | { t: 'ground'; dmg: number; stun?: boolean; excl: boolean }
  | { t: 'shield'; amt: number; dur: number }
  | { t: 'heal'; amt: number };

export interface Spec {
  name: string;
  /** The visualiser's `characters` sprite. */
  sprite: string;
  ranged: boolean;
  health: number;
  strength: number;
  focus: number;
  abilities: [Ability, Ability];
  /** The abilities' button labels. */
  labels: [string, string];
  passive?: string;
}

/** Base stats and kits, from the yaml's `champions`. */
export const SPECS: Record<Kind, Spec> = {
  prism: { name: 'Prism', sprite: 'prism', ranged: true, health: 700, strength: 35, focus: 90, abilities: [{ t: 'unit', dmg: 1.5, stun: true, excl: true }, { t: 'ground', dmg: 1, excl: true }], labels: ['Stun Bolt', 'Nova'] },
  vendetta: { name: 'Vendetta', sprite: 'vendetta', ranged: false, health: 900, strength: 65, focus: 100, abilities: [{ t: 'reset' }, { t: 'dash' }], labels: ['Reset', 'Dash'], passive: 'A kill readies both abilities' },
  varg: { name: 'Varg', sprite: 'varg', ranged: false, health: 1000, strength: 50, focus: 100, abilities: [{ t: 'reset' }, { t: 'shield', amt: 2.5, dur: 5 }], labels: ['Reset', 'Shield'], passive: 'Attacks also hit foes next to the target' },
  cassi: { name: 'Cassi', sprite: 'cassi', ranged: true, health: 600, strength: 30, focus: 100, abilities: [{ t: 'unit', dmg: 2, excl: true }, { t: 'unit', stun: true, excl: false }], labels: ['Blast', 'Stun'], passive: 'Dies with Issac' },
  issac: { name: 'Issac', sprite: 'issac', ranged: false, health: 900, strength: 45, focus: 100, abilities: [{ t: 'reset' }, { t: 'dash' }], labels: ['Reset', 'Dash'], passive: 'Dies with Cassi' },
  ren: { name: 'Ren', sprite: 'ren', ranged: false, health: 900, strength: 35, focus: 100, abilities: [{ t: 'unit', dmg: 1.1, stun: true, excl: true }, { t: 'dash' }], labels: ['Stun', 'Dash'], passive: 'Hits back 20 when damaged' },
  ryth: { name: 'Ryth', sprite: 'ryth', ranged: false, health: 1200, strength: 45, focus: 100, abilities: [{ t: 'ground', dmg: 1, stun: true, excl: true }, { t: 'reset' }], labels: ['Quake', 'Reset'] },
  tavi: { name: 'Tavi', sprite: 'tavi', ranged: true, health: 900, strength: 45, focus: 110, abilities: [{ t: 'reset' }, { t: 'unit', dmg: 1.6, stun: true, excl: true }], labels: ['Reset', 'Stun Shot'] },
  heart: { name: 'Heart of Ruin', sprite: 'heart-of-ruin-sprite', ranged: false, health: 1000, strength: 30, focus: 80, abilities: [{ t: 'shield', amt: 1.5, dur: 5 }, { t: 'dash', land: 1.5 }], labels: ['Shield', 'Slam'], passive: 'Hits harder the more it is hurt' },
  marcella: { name: 'Marcella', sprite: 'marcella', ranged: false, health: 1200, strength: 40, focus: 60, abilities: [{ t: 'reset', stun: true }, { t: 'unit', dmg: 2, excl: true }], labels: ['Reset', 'Strike'], passive: 'Immune to stuns' },
  stellar: { name: 'Stellar', sprite: 'stella', ranged: true, health: 650, strength: 30, focus: 85, abilities: [{ t: 'unit', dmg: 2, excl: true }, { t: 'ground', dmg: 1.4, excl: true }], labels: ['Bolt', 'Burst'] },
  willow: { name: 'Willow', sprite: 'willow', ranged: true, health: 700, strength: 55, focus: 140, abilities: [{ t: 'heal', amt: 3 }, { t: 'reset' }], labels: ['Heal', 'Reset'] },
  vesper: { name: 'Vesper Vale', sprite: 'xayah', ranged: true, health: 1000, strength: 35, focus: 100, abilities: [{ t: 'reset' }, { t: 'dash' }], labels: ['Reset', 'Dash'] },
};

export const MELEE_RANGE = 1, RANGED_RANGE = 3, ABILITY_RANGE = 4, COOLDOWN = 8;
/** Ren's thorns: this times its Focus back at whatever damages it. */
const THORNS = 0.2;

/** A puzzle: rows of `.` floor, `#` wall and `O` hole, row 0 at the top; the units in id order, ours team 0. */
export interface Puzzle {
  name: string;
  rows: string[];
  units: { k: Kind; team: 0 | 1; x: number; y: number; hp?: number }[];
  /** Which team is the game's team A, starting odd rounds. */
  first: 0 | 1;
  /** Win by the end of this round. */
  rounds: number;
}

export interface Unit {
  k: Kind;
  team: 0 | 1;
  x: number;
  y: number;
  hp: number;
  max: number;
  /** Shield left, and turn ends until it lapses. */
  sh: number;
  shT: number;
  /** Its next turn is lost. */
  stun: boolean;
  cd: [number, number];
  dead: boolean;
  /** Marcella's Reset: her next basic attack this turn stuns. */
  enh: boolean;
}

export interface Flags { walk: boolean; atk: boolean; cast: boolean; walked: boolean; noWalk: boolean }

export type Action =
  | { t: 'walk'; x: number; y: number }
  | { t: 'atk'; u: number }
  | { t: 'cast'; slot: 0 | 1; x?: number; y?: number; u?: number };

/** What happened, for the board to show. */
export type Ev =
  | { t: 'move'; u: number; x: number; y: number; dash?: boolean }
  | { t: 'hit'; u: number; by: number; dmg: number; absorbed: number; spell?: boolean }
  | { t: 'stun'; u: number }
  | { t: 'die'; u: number }
  | { t: 'shield'; u: number; amt: number }
  | { t: 'heal'; u: number; amt: number }
  | { t: 'lost'; u: number }
  | { t: 'cast'; u: number; slot: 0 | 1; x: number; y: number };

export interface State {
  units: Unit[];
  round: number;
  /** Index into the round's turn order. */
  slot: number;
  /** The acting champion's allowances, or null between turns. */
  f: Flags | null;
  /** Set once decided. */
  over: 'win' | 'lose' | null;
  ev: Ev[];
}

export interface Board { w: number; h: number; rows: string[]; puzzle: Puzzle; order: number[][] }

const cheb = (ax: number, ay: number, bx: number, by: number) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => cheb(a.x, a.y, b.x, b.y);
const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export function makeBoard(p: Puzzle): Board {
  const w = p.rows[0].length, h = p.rows.length;
  // Each team in id order; the turn order of a round depends only on who starts it.
  const team = (t: 0 | 1) => p.units.map((u, i) => (u.team === t ? i : -1)).filter(i => i >= 0);
  const interleave = (a: number[], b: number[]) => {
    const out: number[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) { if (i < a.length) out.push(a[i]); if (i < b.length) out.push(b[i]); }
    return out;
  };
  const A = team(p.first), Bt = team((1 - p.first) as 0 | 1);
  return { w, h, rows: p.rows, puzzle: p, order: [interleave(Bt, A), interleave(A, Bt)] };
}

/** The round's turn order: team A starts odd rounds. */
export const orderOf = (b: Board, round: number) => b.order[round % 2];
export const tile = (b: Board, x: number, y: number) => (x < 0 || y < 0 || x >= b.w || y >= b.h ? '#' : b.rows[y][x]);
export const spec = (u: Unit) => SPECS[u.k];
export const range = (u: Unit) => (spec(u).ranged ? RANGED_RANGE : MELEE_RANGE);

const occupant = (s: State, x: number, y: number) => s.units.findIndex(u => !u.dead && u.x === x && u.y === y);
export const free = (b: Board, s: State, x: number, y: number) => tile(b, x, y) === '.' && occupant(s, x, y) < 0;

function clone(s: State): State {
  return { units: s.units.map(u => ({ ...u, cd: [u.cd[0], u.cd[1]] })), round: s.round, slot: s.slot, f: s.f && { ...s.f }, over: s.over, ev: [] };
}

export function start(b: Board): State {
  const s: State = {
    units: b.puzzle.units.map(u => {
      const max = SPECS[u.k].health;
      return { k: u.k, team: u.team, x: u.x, y: u.y, hp: u.hp ?? max, max, sh: 0, shT: 0, stun: false, cd: [0, 0], dead: false, enh: false };
    }),
    round: 1, slot: 0, f: null, over: null, ev: [],
  };
  return begin(b, s);
}

/** The champion whose turn it is. */
export const actor = (b: Board, s: State) => orderOf(b, s.round)[s.slot];

// ------------------------------------------------------------------ damage

/** All its damage x (1 + 0.5 x missing health fraction), for Heart of Ruin. */
const scale = (u: Unit) => (u.k === 'heart' ? 1 + 0.5 * Math.max(0, (u.max - u.hp) / u.max) : 1);

function kill(s: State, i: number) {
  const u = s.units[i];
  if (u.dead) return;
  u.dead = true;
  u.hp = 0;
  s.ev.push({ t: 'die', u: i });
  // Cassi and Issac: if either dies, both die.
  const twin = u.k === 'cassi' ? 'issac' : u.k === 'issac' ? 'cassi' : null;
  if (twin) {
    const j = s.units.findIndex(v => v.k === twin && v.team === u.team && !v.dead);
    if (j >= 0) kill(s, j);
  }
}

/** `reflected`: thorns' own damage, which no Ren's thorns answer (two Rens would trade them without end). */
function damage(s: State, by: number, i: number, raw: number, spell: boolean, reflected = false) {
  const t = s.units[i], src = s.units[by];
  if (t.dead || raw <= 0) return;
  const amt = raw * scale(src);
  const absorbed = Math.min(t.sh, amt);
  t.sh -= absorbed;
  t.hp -= amt - absorbed;
  s.ev.push({ t: 'hit', u: i, by, dmg: amt - absorbed, absorbed, spell });
  if (t.hp <= 1e-9) {
    kill(s, i);
    // Vendetta: killing a champion readies both abilities.
    if (src.k === 'vendetta' && !src.dead) src.cd = [0, 0];
  }
  // Ren's thorns, even while dying.
  if (t.k === 'ren' && !src.dead && !reflected) damage(s, i, by, THORNS * SPECS.ren.focus, true, true);
}

function stun(s: State, i: number) {
  const t = s.units[i];
  if (t.dead || t.k === 'marcella') return;
  t.stun = true;
  s.ev.push({ t: 'stun', u: i });
}

function settle(s: State) {
  const alive = (team: number) => s.units.some(u => u.team === team && !u.dead);
  if (!alive(1)) s.over = 'win';
  else if (!alive(0)) s.over = 'lose';
}

// ------------------------------------------------------------------ actions

/** Tiles a dash can land on: a path of at most 2 king steps over holes and allies, not walls or enemies. */
export function dashTiles(b: Board, s: State, i: number): { x: number; y: number }[] {
  const u = s.units[i], out: { x: number; y: number }[] = [], seen = new Set<number>();
  const passable = (x: number, y: number) => {
    const t = tile(b, x, y);
    if (t === '#') return false;
    const o = occupant(s, x, y);
    return o < 0 || s.units[o].team === u.team;
  };
  const add = (x: number, y: number) => { const k = y * b.w + x; if (!seen.has(k) && free(b, s, x, y)) { seen.add(k); out.push({ x, y }); } };
  for (const [dx, dy] of DIRS) {
    const x1 = u.x + dx, y1 = u.y + dy;
    if (!passable(x1, y1)) continue;
    add(x1, y1);
    for (const [ex, ey] of DIRS) add(x1 + ex, y1 + ey);
  }
  return out.sort((p, q) => p.y - q.y || p.x - q.x);
}

const enemiesOf = (s: State, i: number) => s.units.map((_, j) => j).filter(j => !s.units[j].dead && s.units[j].team !== s.units[i].team);

/** Every action the acting champion may take now (ending the turn aside): none once it is dead (Ren's thorns can kill it on its own turn). */
export function legal(b: Board, s: State): Action[] {
  if (s.over || !s.f) return [];
  const i = actor(b, s), u = s.units[i], f = s.f, sp = spec(u), out: Action[] = [];
  if (u.dead) return [];
  if (f.walk && !f.noWalk) for (const [dx, dy] of DIRS) if (free(b, s, u.x + dx, u.y + dy)) out.push({ t: 'walk', x: u.x + dx, y: u.y + dy });
  if (f.atk) for (const j of enemiesOf(s, i)) if (dist(u, s.units[j]) <= range(u)) out.push({ t: 'atk', u: j });
  if (!f.cast) for (const slot of [0, 1] as const) {
    if (u.cd[slot] > 0) continue;
    const a = sp.abilities[slot];
    if ('excl' in a && a.excl && f.walked) continue;
    switch (a.t) {
      case 'reset': if (!f.atk) out.push({ t: 'cast', slot }); break;
      case 'shield': out.push({ t: 'cast', slot }); break;
      case 'dash': for (const p of dashTiles(b, s, i)) out.push({ t: 'cast', slot, x: p.x, y: p.y }); break;
      case 'unit': for (const j of enemiesOf(s, i)) if (dist(u, s.units[j]) <= ABILITY_RANGE) out.push({ t: 'cast', slot, u: j }); break;
      case 'heal': s.units.forEach((v, j) => { if (j !== i && !v.dead && v.team === u.team && dist(u, v) <= ABILITY_RANGE) out.push({ t: 'cast', slot, u: j }); }); break;
      case 'ground': {
        // Any tile in range; only the distinct sets of enemies hit are worth offering, at the first tile hitting each.
        const sets = new Set<string>();
        for (let y = u.y - ABILITY_RANGE; y <= u.y + ABILITY_RANGE; y++) for (let x = u.x - ABILITY_RANGE; x <= u.x + ABILITY_RANGE; x++) {
          if (x < 0 || y < 0 || x >= b.w || y >= b.h) continue;
          const hit = enemiesOf(s, i).filter(j => cheb(x, y, s.units[j].x, s.units[j].y) <= 1);
          if (!hit.length) continue;
          const key = hit.join(',');
          if (sets.has(key)) continue;
          sets.add(key);
          out.push({ t: 'cast', slot, x, y });
        }
        break;
      }
    }
  }
  return out;
}

/** The state after an action (assumed legal). */
export function apply(b: Board, s0: State, a: Action): State {
  const s = clone(s0), i = actor(b, s), u = s.units[i], f = s.f!, sp = spec(u);
  if (a.t === 'walk') {
    u.x = a.x; u.y = a.y;
    f.walk = false; f.walked = true;
    if (sp.ranged) f.atk = false;
    s.ev.push({ t: 'move', u: i, x: a.x, y: a.y });
  } else if (a.t === 'atk') {
    f.atk = false;
    if (sp.ranged) f.walk = false;
    const t = s.units[a.u], tx = t.x, ty = t.y, stuns = u.enh;
    u.enh = false;
    damage(s, i, a.u, sp.strength, false);
    if (stuns) stun(s, a.u);
    // Varg: basic attacks also hit the target's neighbours.
    if (u.k === 'varg' && !u.dead) for (const j of enemiesOf(s, i)) if (j !== a.u && cheb(tx, ty, s.units[j].x, s.units[j].y) <= 1) damage(s, i, j, sp.strength, false);
  } else {
    const ab = sp.abilities[a.slot];
    f.cast = true;
    u.cd[a.slot] = COOLDOWN;
    if ('excl' in ab && ab.excl) f.noWalk = true;
    const at = a.u !== undefined ? s.units[a.u] : a.x !== undefined ? { x: a.x, y: a.y! } : u;
    s.ev.push({ t: 'cast', u: i, slot: a.slot, x: at.x, y: at.y });
    switch (ab.t) {
      case 'reset': f.atk = true; if (ab.stun) u.enh = true; break;
      case 'shield': u.sh = ab.amt * sp.focus; u.shT = ab.dur; s.ev.push({ t: 'shield', u: i, amt: u.sh }); break;
      case 'heal': { const t = s.units[a.u!], amt = Math.min(t.max - t.hp, ab.amt * sp.focus); t.hp += amt; s.ev.push({ t: 'heal', u: a.u!, amt }); break; }
      case 'dash': {
        u.x = a.x!; u.y = a.y!;
        s.ev.push({ t: 'move', u: i, x: u.x, y: u.y, dash: true });
        if (ab.land) for (const j of enemiesOf(s, i)) if (dist(u, s.units[j]) <= 1) { damage(s, i, j, ab.land * sp.focus, true); stun(s, j); }
        break;
      }
      case 'unit': if (ab.dmg) damage(s, i, a.u!, ab.dmg * sp.focus, true); if (ab.stun) stun(s, a.u!); break;
      case 'ground': {
        const hit = enemiesOf(s, i).filter(j => cheb(a.x!, a.y!, s.units[j].x, s.units[j].y) <= 1);
        for (const j of hit) { damage(s, i, j, ab.dmg * sp.focus, true); if (ab.stun) stun(s, j); }
        break;
      }
    }
  }
  settle(s);
  return s;
}

/** Ends the acting champion's turn and starts the next one that can act (or decides the game). */
export function endTurn(b: Board, s0: State): State {
  const s = clone(s0);
  finish(b, s);
  return advance(b, s);
}

/** Turn end: cooldowns and buffs tick, the cast turn's included. */
function finish(b: Board, s: State) {
  const u = s.units[actor(b, s)];
  s.f = null;
  u.enh = false;
  if (u.dead) return;
  u.cd = [Math.max(0, u.cd[0] - 1), Math.max(0, u.cd[1] - 1)];
  if (u.shT > 0) u.shT--;
}

function advance(b: Board, s: State): State {
  if (s.over) return s;
  s.slot++;
  if (s.slot >= orderOf(b, s.round).length) {
    s.slot = 0;
    s.round++;
    if (s.round > b.puzzle.rounds) { s.over = 'lose'; return s; }
  }
  return begin(b, s);
}

/** A turn starts: a shield past its time lapses; the dead and the stunned lose theirs. */
function begin(b: Board, s: State): State {
  for (;;) {
    const i = actor(b, s), u = s.units[i];
    if (!u.dead && u.shT === 0) u.sh = 0;
    if (!u.dead && !u.stun) { s.f = { walk: true, atk: true, cast: false, walked: false, noWalk: false }; return s; }
    if (!u.dead) { u.stun = false; s.ev.push({ t: 'lost', u: i }); }
    s.f = { walk: false, atk: false, cast: false, walked: false, noWalk: false };
    finish(b, s);
    s.slot++;
    if (s.slot >= orderOf(b, s.round).length) {
      s.slot = 0;
      s.round++;
      if (s.round > b.puzzle.rounds) { s.over = 'lose'; return s; }
    }
  }
}

// ------------------------------------------------------------------ enumerating turns

/** A 53-bit hash of the state (and `extra`), for telling states apart: two 32-bit lanes. */
export function key(s: State, extra = 0): number {
  let h1 = 0x811c9dc5 ^ extra, h2 = 0x9e3779b9 ^ (extra * 31);
  const mix = (v: number) => {
    h1 = Math.imul(h1 ^ v, 0x01000193);
    h2 = Math.imul(h2 ^ v, 0x5bd1e995) ^ (h2 >>> 15);
  };
  mix(s.round); mix(s.slot);
  for (const u of s.units) {
    if (u.dead) { mix(-1); continue; }
    mix(u.x | (u.y << 8) | (u.shT << 16) | (+u.stun << 20) | (+u.enh << 21) | (u.cd[0] << 22) | (u.cd[1] << 26));
    mix(Math.round(u.hp * 100)); mix(Math.round(u.sh * 100));
  }
  return (h1 >>> 0) * 2097152 + (h2 >>> 11);
}
const flagKey = (f: Flags | null) => (f ? 1 + (+f.walk | (+f.atk << 1) | (+f.cast << 2) | (+f.walked << 3) | (+f.noWalk << 4)) : 0);

/** Every distinct way the acting champion's turn can end: its actions and the state before the turn ends. */
export function turns(b: Board, s: State): { acts: Action[]; s: State }[] {
  const out: { acts: Action[]; s: State }[] = [], ends = new Set<number>(), seen = new Set<number>();
  const walk = (st: State, acts: Action[]) => {
    const nk = key(st, flagKey(st.f));
    if (seen.has(nk)) return;
    seen.add(nk);
    const ek = key(st);
    if (!ends.has(ek)) { ends.add(ek); out.push({ acts, s: st }); }
    if (st.over) return;
    for (const a of legal(b, st)) walk(apply(b, st, a), [...acts, a]);
  };
  walk(s, []);
  return out;
}

// ------------------------------------------------------------------ the AI

/** How much a champion can deal in a turn, roughly: a basic attack (two with a ready Reset), or its best ready spell. */
function threat(u: Unit): number {
  const sp = spec(u);
  let best = sp.strength;
  sp.abilities.forEach((a, slot) => {
    if (u.cd[slot] > 0) return;
    if (a.t === 'reset') best = Math.max(best, 2 * sp.strength);
    if ((a.t === 'unit' || a.t === 'ground') && a.dmg) best = Math.max(best, a.dmg * sp.focus + (a.excl ? sp.strength : 0) + (a.stun ? 60 : 0));
    if (a.t === 'dash' && a.land) best = Math.max(best, a.land * sp.focus + sp.strength);
  });
  return best * scale(u);
}

/** The tiles it can threaten from next turn: its reach in king steps (a walk, a dash) plus its range. */
function reach(u: Unit): number {
  const sp = spec(u), dash = sp.abilities.some((a, slot) => a.t === 'dash' && u.cd[slot] === 0) ? 2 : 0;
  return 1 + dash + Math.max(range(u), sp.abilities.some(a => a.t === 'unit' || a.t === 'ground') ? ABILITY_RANGE : 0);
}

/**
 * A turn's worth to the side `team`, from `a` (before) to `z` (after): damage dealt and taken, kills, stuns on
 * champions that would still act, and position (closing on the weakest foe it can reach; out of the foes' reach).
 */
export function worth(b: Board, a: State, z: State, team: 0 | 1, me: number): number {
  let v = 0;
  z.units.forEach((u, i) => {
    const was = a.units[i], sign = u.team === team ? -1 : 1, lost = was.hp + was.sh - (u.hp + u.sh);
    v += sign * lost;
    if (u.dead && !was.dead) v += sign * (400 + threat(was));
    if (u.stun && !was.stun && !u.dead) v += sign * 0.8 * threat(u);
    if (u.sh > was.sh) v -= sign * 0.5 * (u.sh - was.sh);
    // Focus: a wounded foe is worth more per point.
    if (u.team !== team && !u.dead && lost > 0) v += 0.3 * lost * (1 - u.hp / u.max);
  });
  const m = z.units[me];
  if (m.dead) return v - 1000;
  const foes = z.units.filter(u => u.team !== team && !u.dead);
  if (!foes.length) return v + 10000;
  // Approach: the nearest foe, by walking distance; nothing in the last round, when no turn of its own follows.
  const d = Math.min(...foes.map(f => dist(m, f)));
  if (z.round < b.puzzle.rounds) v -= 6 * Math.max(0, d - range(m));
  // Danger: foes that could hit it next turn, each by its threat (lightly: a fight is won by hitting).
  for (const f of foes) if (!f.stun && dist(m, f) <= reach(f)) v -= 0.15 * threat(f);
  return v;
}

/** The AI's turn for the acting champion: the end state worth most to its side; ties to the first found. */
export function aiTurn(b: Board, s: State): { acts: Action[]; s: State } {
  const me = actor(b, s), team = s.units[me].team;
  let best: { acts: Action[]; s: State } | null = null, bv = -Infinity;
  for (const t of turns(b, s)) {
    const v = worth(b, s, t.s, team, me);
    if (v > bv + 1e-9) { bv = v; best = t; }
  }
  return best!;
}

/** Plays on until it is a team-0 champion's turn (or the game is decided); `step` sees each enemy turn's states. */
export function runEnemies(b: Board, s: State, step?: (t: { acts: Action[]; s: State; from: State }) => void): State {
  while (!s.over && s.units[actor(b, s)].team === 1) {
    const t = aiTurn(b, s);
    step?.({ ...t, from: s });
    s = t.s.over ? t.s : endTurn(b, t.s);
  }
  return s;
}

// ------------------------------------------------------------------ words

/** An ability's effect, tersely: for the board's hover and the solver's lines. */
export function abilityText(k: Kind, slot: 0 | 1): string {
  const sp = SPECS[k], a = sp.abilities[slot], n = (m: number) => Math.round(m * sp.focus);
  const excl = 'excl' in a && a.excl ? '; no walking this turn' : '';
  switch (a.t) {
    case 'reset': return `another basic attack this turn${a.stun ? ', and it stuns' : ''}`;
    case 'dash': return `jump up to 2 steps, over holes and allies${a.land ? `; ${n(a.land)} and a stun to foes next to the landing` : ''}`;
    case 'unit': return `${a.dmg ? `${n(a.dmg)} damage` : ''}${a.dmg && a.stun ? ' and ' : ''}${a.stun ? 'a stun' : ''} to a foe in range 4${excl}`;
    case 'ground': return `${n(a.dmg)} damage${a.stun ? ' and a stun' : ''} to each foe in a 3x3, range 4${excl}`;
    case 'shield': return `a ${n(a.amt)} shield for ${a.dur} turns`;
    case 'heal': return `heal an ally ${n(a.amt)}`;
  }
}

/** A turn's actions in words. */
export function describe(b: Board, s: State, acts: Action[]): string {
  const me = actor(b, s), name = (i: number) => SPECS[s.units[i].k].name;
  if (!acts.length) return `${name(me)}: pass`;
  return `${name(me)}: ` + acts.map(a => {
    if (a.t === 'walk') return `walk (${a.x},${a.y})`;
    if (a.t === 'atk') return `attack ${name(a.u)}`;
    const ab = SPECS[s.units[me].k].labels[a.slot];
    return a.u !== undefined ? `${ab} ${name(a.u)}` : a.x !== undefined ? `${ab} (${a.x},${a.y})` : ab;
  }).join(', ');
}
