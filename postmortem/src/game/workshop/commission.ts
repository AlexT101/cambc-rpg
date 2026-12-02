import PainterWorker from './painter.worker.js?worker';
import { EASEL_BOX } from './sketch';

/**
 * A commission for the workshop's easel: a map family drawn the way our suites draw it, run through the real
 * generator (`tools/mapgen/generate.mjs`) in a worker (`painter.worker.js`), which sends back every attempt's grid
 * stage by stage. What the sign says of each stage and of each failure is here.
 */

/** The generator's tile kinds (`grid.mjs`). */
export const T = { Ground: 0, Wall: 1, Hole: 2, Bush: 3, Altar: 4 } as const;

export type Family = 'ladder' | 'paradigms' | 'designed';

/** A plan entry: a preset, its weight in the family, and the overrides our suites give it. */
type Entry = [preset: string, weight: number, overrides: Record<string, unknown>];

/**
 * The families, as our suites draw them (tools/mapgen/mapgen.mjs):
 * - ladder: `LADDER_V4_PLAN`'s generated entries at their counts: calibration 3's ladder-like presets under the
 *   full-pool fit (`fit: 'pool'`), and calibration 4's `ladder05` (`fit: 'pool05'`). The plan's mutated ladder maps are
 *   left out: they edit the ladder's own map files, which the browser doesn't have.
 * - paradigms: `PARADIGM_PLAN`'s twelve layouts (paradigms.mjs), in equal shares, under calibration 3.
 * - designed: the stress plan's (`PLAN`) designed scenarios (design.mjs) at their counts, under calibration 2, as
 *   `--mix varied` makes them.
 */
const POOL = { calib: 3, fit: 'pool' };
export const FAMILIES: Record<Family, Entry[]> = {
  ladder: [
    ['ladder', 112, POOL], ['classic', 30, POOL], ['small-brawl', 4, POOL], ['maze', 3, POOL], ['caves', 2, POOL], ['lanes', 2, POOL], ['lakes', 4, POOL],
    ['jungle', 2, POOL], ['monolith', 5, POOL], ['rows', 3, POOL], ['contested-centre', 4, POOL], ['tiny', 6, POOL], ['huge', 4, POOL],
    ['monolith-only', 3, POOL], ['shared-gems', 3, POOL], ['vaults', 3, POOL], ['altar-poor', 2, POOL], ['ladder05', 63, { calib: 4, fit: 'pool05' }],
  ],
  paradigms: ['ring-road', 'colosseum', 'isles', 'choke-web', 'corridors', 'stones', 'mesa-field', 'contours', 'compartments', 'braided-lanes', 'home-keeps', 'meander-river']
    .map(p => [p, 1, { calib: 3 }] as Entry),
  designed: ([['atoll', 7], ['archipelago', 6], ['rivers', 7], ['fortress', 6], ['gatekeeper', 6], ['dungeon', 6], ['three-lane', 5], ['arena', 7], ['farmland', 5], ['continent', 6], ['hedges', 5]] as const)
    .map(([p, n]) => [p, n, { calib: 2 }] as Entry),
};

/** Seeds are drawn from here, as large as a suite's candidate seeds (seed × 100000 + entry × 1000 + candidate). */
const SEEDS = 1e6;

export interface Spec {
  width: number; height: number; symmetry: 'rotational' | 'horizontal' | 'vertical'; picks: number;
  terrain?: string; holes?: string; bushes?: string; design?: string; post_spawn?: string; winding?: boolean; shape?: string;
  altar_mode?: string; need_access?: string; min_reach?: number;
}

/** The grid as a stage left it: tiles (`T`), every camp [type, x, y], both spawns [x, y, w, h] (team A's first). */
export interface Frame { stage: string; t: Uint8Array; camps: [string, number, number][]; spawns: [number, number, number, number][] | null }

export interface Attempt {
  attempt: number;
  spec: Spec;
  frames: Frame[];
  /** Where it failed, and the generator's reason; `reach` the early reach check's measure, which its message lacks. */
  fail?: { stage: string; message: string; reach?: number };
  done?: { picks: number; gems: number; altars: number; spawnDist: number };
}

export interface Painting {
  family: Family; preset: string; seed: number;
  /** The attempts the generator made on this seed that the easel shows (`easelFits`), in order: all failed but the last, unless the seed was abandoned. */
  tries: Attempt[];
  /** Seeds passed over before this one (their kept map a size the easel doesn't show well, or none of their attempts shown); failed attempts not shown (a size it doesn't show well, or set aside: `painter.worker.js`'s `setAside`). */
  passed: number; hidden: number;
  result: 'accepted' | 'abandoned';
}

/**
 * The painter in its worker: one commission at a time, answered in order. At most one waits behind the one painting:
 * a newer one takes its place, and the one it replaces fails (as superseded) without ever being painted.
 */
export class Painter {
  private worker = new PainterWorker();
  private next = 0;
  private waiting = new Map<number, { family: Family; resolve(p: Painting): void; reject(e: Error): void }>();
  /** The commission waiting its turn, not yet sent to the worker. */
  private queued: { id: number; family: Family; resolve(p: Painting): void; reject(e: Error): void; message: unknown } | null = null;
  /**
   * The worker catches its own errors. One it couldn't fails what is waiting; before it has ever answered, it is
   * taken as the worker failing to load, which leaves it answering nothing, ever, so what is asked after fails too.
   */
  private broken: Error | null = null;
  private answered = false;

  constructor() {
    this.worker.onerror = (e: ErrorEvent) => {
      const err = new Error(`the painter's worker failed: ${e.message || 'it did not load'}`);
      if (!this.answered) this.broken = err;
      for (const w of this.waiting.values()) w.reject(err);
      this.waiting.clear();
      this.queued?.reject(err);
      this.queued = null;
    };
    this.worker.onmessage = (e: MessageEvent) => {
      this.answered = true;
      const d = e.data, w = this.waiting.get(d.id);
      if (!w) return;
      this.waiting.delete(d.id);
      this.send();
      if (d.error) { w.reject(new Error(d.error)); return; }
      w.resolve({ family: w.family, preset: d.preset, seed: d.seed, tries: d.tries, result: d.result, passed: d.passed, hidden: d.hidden });
    };
  }

  /** The queued commission to the worker, once it is free. */
  private send() {
    const q = this.queued;
    if (!q || this.waiting.size) return;
    this.queued = null;
    this.waiting.set(q.id, q);
    this.worker.postMessage(q.message);
  }

  /** A map of the family: a preset drawn by the plan's weights and a fresh seed. */
  commission(family: Family): Promise<Painting> {
    const plan = FAMILIES[family], total = plan.reduce((s, e) => s + e[1], 0);
    let r = Math.random() * total, entry = plan[plan.length - 1];
    for (const e of plan) if ((r -= e[1]) < 0) { entry = e; break; }
    const seed = 1 + Math.floor(Math.random() * (SEEDS - 1)), id = this.next++;
    if (this.broken) return Promise.reject(this.broken);
    return new Promise((resolve, reject) => {
      this.queued?.reject(new Error('superseded by a newer commission'));
      this.queued = { id, family, resolve, reject, message: { id, preset: entry[0], seed, overrides: entry[2], box: EASEL_BOX } };
      this.send();
    });
  }
}

// ---------------------------------------------------------------- what the sign says

/** A board's two lines. */
export type Lines = [string, string];

const up = (s: string) => s.replace(/[-_]/g, ' ').toUpperCase();
const SYM: Record<string, string> = { rotational: 'HALF TURN', horizontal: 'LEFT TO RIGHT', vertical: 'TOP TO BOTTOM' };
const SYM_NAME: Record<string, string> = { rotational: 'ROTATIONAL', horizontal: 'MIRRORED', vertical: 'MIRRORED' };
const POST: Record<string, string> = { lanes: 'LANES', keeps: 'KEEPS', river: 'RIVER' };

const count = (f: Frame, kind: number) => f.t.reduce((n, k) => n + (k === kind ? 1 : 0), 0);

/** A stage's lines on the sign while it paints: what it is, and the spec's word for it where it has one. */
export function stageLines(stage: string, spec: Spec, f: Frame): Lines {
  switch (stage) {
    case 'spec': return ['CHOOSING SPEC…', `${spec.width}×${spec.height} ${SYM_NAME[spec.symmetry]}`];
    case 'shape': return ['SHAPING…', up(spec.shape ?? '')];
    case 'mask': return ['SHAPING…', up(spec.shape ?? '')];
    case 'terrain': return ['TERRAIN…', spec.terrain && spec.terrain !== 'open' ? up(spec.terrain) : ''];
    case 'barriers': return ['BARRIERS…', 'WINDING'];
    case 'holes': return ['HOLES…', spec.holes && spec.holes !== 'none' ? up(spec.holes) : ''];
    case 'despeckle': return ['DESPECKLING…', ''];
    case 'border': return ['CLEARING EDGES…', ''];
    case 'bushes': return ['BUSHES…', spec.bushes && spec.bushes !== 'none' ? up(spec.bushes) : ''];
    case 'mirror': return ['MIRRORING…', SYM[spec.symmetry]];
    case 'tidy': case 'unleak': return ['TIDYING…', ''];
    case 'reserve': return ['CLEARING AXIS…', 'FOR SHARED CAMPS'];
    case 'prune': return ['PRUNING BUSHES…', ''];
    case 'spawn': { const s = f.spawns?.[0]; return ['SPAWNS…', s ? `${s[2]}×${s[3]}` : '']; }
    case 'post_spawn': return [`${POST[spec.post_spawn ?? ''] ?? 'BUILDING'}…`, ''];
    case 'connect': return ['CONNECTING…', ''];
    case 'vaults': return ['VAULTS…', ''];
    case 'altars': { const n = count(f, T.Altar); return ['ALTARS…', n ? `${n} ALTAR${n > 1 ? 'S' : ''}` : '']; }
    case 'camps': return ['CAMPS…', `${f.camps.length} CAMPS`];
    case 'dash_cuts': return ['DASH CUTS…', ''];
    case 'seal': return ['SEALING POCKETS…', ''];
    case 'design': return ['DESIGNING…', up(spec.design ?? '')];
    case 'reach': return ['MEASURING REACH…', ''];
    case 'sites': return ['OBJECTIVES…', ''];
    case 'evaluate': return ['EVALUATING…', ''];
    default: return [`${up(stage)}…`, ''];
  }
}

const HOW: Record<string, string> = { 'on foot': 'ON FOOT', 'by dash': 'BY DASH', 'by teleport crystal': 'BY CRYSTAL' };
const LEVEL: Record<string, string> = { walk: 'ON FOOT', dash: 'BY DASH', teleport: 'BY CRYSTAL' };
const ZONE: Record<string, string> = { mid: 'MIDDLE', own: 'OWN SIDE', enemy: 'FAR SIDE' };
const WANT_ZONE: Record<string, string> = { central: 'mid', single: 'mid', own: 'own', hub: 'mid' };
const pct = (v: number) => `${Math.round(100 * v)}%`;

/**
 * A failure in plain words, keeping its numbers: each of the generator's `GenFail` messages (generate.mjs's gate and
 * validate, and the placement and design steps) matched to two short lines. The ones the worker sets aside (spawns too
 * close, the camp density and the gem counts) never reach the sign; `spawns N apart` reaches it only when too far.
 */
export function failLines(a: Attempt): Lines {
  const f = a.fail!, m = f.message, spec = a.spec;
  let g: RegExpMatchArray | null;
  if (f.reach !== undefined) return ['TOO LITTLE GROUND', `${pct(f.reach)} REACHED, NEEDS ${pct(spec.min_reach ?? 0)}`];
  if ((g = m.match(/^spawns (\d+) apart( on foot)?$/))) return ['SPAWNS TOO FAR', `${g[1]} STEPS ON FOOT`];
  if ((g = m.match(/^only (\d+)% walkable and reachable$/))) return ['TOO LITTLE GROUND', `${g[1]}% REACHED, NEEDS ${pct(spec.min_reach ?? 0)}`];
  if ((g = m.match(/^shape leaves (\d+)% playable$/))) return ['SHAPE TOO TIGHT', `${g[1]}% PLAYABLE`];
  if ((g = m.match(/^nearest altar in zone (\w+)$/))) {
    const want = WANT_ZONE[spec.altar_mode ?? ''];
    return ['NEAREST ALTAR', want ? `${ZONE[g[1]] ?? up(g[1])}, NOT ${ZONE[want]}` : `IN ${ZONE[g[1]] ?? up(g[1])}`];
  }
  if ((g = m.match(/^intent: (\w+) area reachable (.+)$/))) return [`${g[1] === 'teleport' ? 'CRYSTAL' : 'DASH'}-ONLY AREA`, `REACHED ${HOW[g[2]] ?? up(g[2])}`];
  if ((g = m.match(/^access (\w+), wanted (\w+)$/))) return g[2] === 'off' ? ['ALL ON FOOT', 'WANTED DASH OR CRYSTAL'] : [`REACHED ${LEVEL[g[1]] ?? up(g[1])}`, `WANTED ${LEVEL[g[2]] ?? up(g[2])}`];
  if (m === 'playable area leaves an empty band') return ['EMPTY BAND', 'ALONG AN EDGE'];
  if ((g = m.match(/^(.+) site does not fit/))) return ['NO ROOM FOR', g[1] === 'altar' ? 'AN ALTAR SITE' : g[1] === 'gate' ? 'A GATE' : `${up(g[1])} ${g[1] === 'shared treasure' ? '' : 'CAMP'}`.trim()];
  if (m === 'no altar placement' || m === 'no altar spot') return ['NO ROOM', 'FOR AN ALTAR'];
  if (m === 'no altars') return ['NO ALTARS', ''];
  if (m === 'no camps') return ['NO CAMPS', ''];
  if (m === 'no camp placement') return ['NO ROOM', 'FOR CAMPS'];
  if (m === 'cannot connect map' || m === 'connectivity repair did not converge') return ['CANNOT CONNECT', 'THE MAP'];
  if (m === 'shared camp did not fit') return ['NO ROOM FOR', 'A SHARED CAMP'];
  if (m === 'no shared altar') return ['NO SHARED ALTAR', ''];
  if (m === 'spawn too close to the shared group') return ['SPAWN TOO CLOSE', 'TO SHARED CAMPS'];
  if (m === 'dash cuts sealed an objective') return ['DASH CUT SEALED', 'AN OBJECTIVE'];
  if (m === 'islands do not fit') return ['ISLANDS', 'DO NOT FIT'];
  if (/^no (\w+ )?spawn site$/.test(m)) return ['NO ROOM', 'FOR A SPAWN'];
  if (m.startsWith('no early gold on foot')) return ['NO EARLY GOLD', 'ON FOOT'];
  if (m === 'spawns not connected past the camps') return ['CAMPS BLOCK', 'THE SPAWNS'];
  if ((g = m.match(/^spawns not connected(?: \(only (.+)\))?$/))) return ['SPAWNS JOINED', g[1] ? `ONLY ${HOW[g[1]] ?? up(g[1])}` : 'BY NOTHING'];
  if ((g = m.match(/^(altar|camp group) at? ?\(?\d+, \d+\)? unreachable$/))) return [g[1] === 'altar' ? 'ALTAR' : 'CAMP GROUP', 'UNREACHABLE'];
  if ((g = m.match(/^(altar|camp group)(?: at)? \(\d+, \d+\) reachable only (.+)$/))) return [`${g[1] === 'altar' ? 'ALTAR' : 'CAMPS'} REACHED`, `ONLY ${HOW[g[2]] ?? up(g[2])}`];
  if ((g = m.match(/^(altar|camp group)(?: at)? \(\d+, \d+\) enclosed by (other )?camps$/))) return [g[1] === 'altar' ? 'ALTAR' : 'CAMP GROUP', 'WALLED IN BY CAMPS'];
  // Anything else: the generator's own words.
  const words = up(m).split(' ');
  let a1 = '';
  while (words.length && (a1 + ' ' + words[0]).trim().length <= 18) a1 = (a1 + ' ' + words.shift()).trim();
  return [a1, words.join(' ')];
}

/** The accepted map's lines. */
export const acceptLines = (a: Attempt): Lines => ['ACCEPTED', `${a.spec.width}×${a.spec.height}, ${a.done?.picks ?? a.spec.picks} PICKS`];
/** A seed all of whose 40 attempts failed: as a suite does, it goes and the next seed is drawn. */
export const abandonLines = (n: number): Lines => [`ALL ${n} TRIES FAILED`, 'NEW SEED'];
