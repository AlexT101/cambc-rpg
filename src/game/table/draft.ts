import { allCamps, mirror, spawnTeam, SYMMETRIES, T, type TableMap } from './map';

/**
 * Our bot's draft, run in the browser: draft.wasm is the bot's own feature measurement and fitted model
 * (bots' draft/map_features.cc and draft_model.h, scripts/draft/build-draft.mjs), so the team is the one it drafts on the
 * map. Its model has no counter terms, so the opponent's picks never change it, and the features are measured from
 * team A's side of a symmetric map, so both sides draft the same team.
 */

/** champion_draft order, as the model names them, and the game's names for them. */
export const CHAMPIONS = ['ryth', 'vesper_vale', 'vendetta', 'cassi_and_issac', 'stellar', 'prism', 'marcella', 'willow', 'ren', 'varg', 'tavi', 'heart_of_ruin'] as const;
export const CHAMPION_NAMES: Record<string, string> = {
  ryth: 'Ryth', vesper_vale: 'Vesper Vale', vendetta: 'Vendetta', cassi_and_issac: 'Cassi & Issac', stellar: 'Stellar', prism: 'Prism',
  marcella: 'Marcella', willow: 'Willow', ren: 'Ren', varg: 'Varg', tavi: 'Tavi', heart_of_ruin: 'Heart of Ruin',
};

/**
 * A team and the model's reasons: a team scores the sum of its members' bias and linear terms (weight × the
 * feature's z on this map) and of its pairs' synergies, and the bot drafts the best-scoring team.
 */
export interface DraftResult {
  /** CHAMPIONS ids in pick order. */
  team: number[];
  /** The map's measured features, by name (NaN where unmeasured). */
  raw: Record<string, number>;
  /** The model's features, and their z on this map. */
  features: string[];
  z: number[];
  /** By champion (CHAMPIONS order): its linear term on each feature, its bias, its synergy with each other champion. */
  terms: number[][];
  bias: number[];
  syn: number[][];
  /** The model could not measure the map (nothing joins the spawns): the team is the bot's fixed fallback table. */
  fallback?: boolean;
}

interface Exports {
  memory: WebAssembly.Memory;
  _initialize(): void;
  draft_input(): number;
  draft_team(): number;
  draft_raw(): number;
  draft_z(): number;
  draft_contrib(): number;
  draft_base(): number;
  draft_syn(): number;
  draft_features(): number;
  draft_raw_count(): number;
  draft_names(): number;
  draft_run(): number;
}

/** The base features' names, in compute()'s order, for the raw values (map_features.h `names`). */
const RAW_NAMES = [
  'area', 'reach_frac', 'spawn_dist', 'detour', 'choke_rel', 'openness', 'bushes', 'holes', 'altars', 'altar_ratio',
  'altar_centre', 'gems_side', 'gold_side', 'big_share', 'cluster_share', 'contested_share', 'big_camp_share',
  'dash_short', 'camp_near', 'dash_gain', 'narrow', 'spawn_ring', 'max_group', 'camp_altar', 'sight_gap',
  'monoliths', 'golems', 'camps_side', 'walls', 'shared_groups', 'one_altar',
];

export class Drafter {
  private x!: Exports;
  private features: string[] = [];
  private module: WebAssembly.Module;

  private constructor(module: WebAssembly.Module) { this.module = module; }

  static async load(bytes: BufferSource | Promise<BufferSource>): Promise<Drafter> {
    const d = new Drafter(await WebAssembly.compile(await bytes));
    await d.instantiate();
    return d;
  }

  private async instantiate() {
    const nosys = () => 52;
    const wasi = {
      environ_get: () => 0, environ_sizes_get: (count: number, size: number) => { const v = new DataView(this.x.memory.buffer); v.setUint32(count, 0, true); v.setUint32(size, 0, true); return 0; },
      fd_close: nosys, fd_seek: nosys, fd_write: nosys, proc_exit: (code: number) => { throw new Error(`draft exited ${code}`); },
    };
    const instance = await WebAssembly.instantiate(this.module, { wasi_snapshot_preview1: wasi });
    this.x = instance.exports as unknown as Exports;
    this.x._initialize();
    const n = this.x.draft_features(), bytes = new Uint8Array(this.x.memory.buffer, this.x.draft_names(), 8192), names: string[] = [];
    for (let i = 0, start = 0; names.length < n; i++) if (!bytes[i]) { names.push(new TextDecoder().decode(bytes.subarray(start, i))); start = i + 1; }
    this.features = names;
  }

  /** The team for a map, or null where the bot's measure fails (its spawns not joined by walking, dash or crystal). */
  run(m: TableMap): DraftResult | null {
    const x = this.x, camps = allCamps(m), at = x.draft_input();
    const head = new Int32Array(x.memory.buffer, at, 9);
    head.set([m.width, m.height, SYMMETRIES.indexOf(m.symmetry), m.spawn.x, m.spawn.y, m.spawn.w, m.spawn.h, m.picks, camps.length]);
    new Uint8Array(x.memory.buffer, at + 36, m.tiles.length).set(m.tiles);
    const tail = at + 36 + m.tiles.length, dv = new DataView(x.memory.buffer);
    camps.forEach(([k, cx, cy], i) => { dv.setInt32(tail + 12 * i, k, true); dv.setInt32(tail + 12 * i + 4, cx, true); dv.setInt32(tail + 12 * i + 8, cy, true); });
    const picks = x.draft_run();
    if (picks === -2) return fallback(m);
    if (picks <= 0) return null;
    const mem = x.memory.buffer, team = Array.from(new Int32Array(mem, x.draft_team(), picks));
    const rawValues = new Float64Array(mem, x.draft_raw(), x.draft_raw_count()), raw: Record<string, number> = {};
    RAW_NAMES.forEach((name, i) => { raw[name] = rawValues[i]; });
    const n = this.features.length, NC = CHAMPIONS.length, contrib = new Float64Array(mem, x.draft_contrib(), NC * n);
    const syn = new Float64Array(mem, x.draft_syn(), NC * NC), rows = (a: Float64Array, w: number) => Array.from({ length: a.length / w }, (_, i) => Array.from(a.subarray(i * w, (i + 1) * w)));
    return {
      team, raw, features: this.features, z: Array.from(new Float64Array(mem, x.draft_z(), n)),
      terms: rows(contrib, n), bias: Array.from(new Float64Array(mem, x.draft_base(), NC)), syn: rows(syn, NC),
    };
  }
}

const id = (name: (typeof CHAMPIONS)[number]) => CHAMPIONS.indexOf(name);

/**
 * Where the model fails, the bot drafts from its tables (params.h draft_three/four/five, draft.cc
 * choose_table_draft): on 3 picks Tavi instead where our side's gold lies in two or more pure gold-cluster groups
 * holding 120 gold or more, 12 steps or more from our spawn on average (map_economy.h tavi_map).
 */
function fallback(m: TableMap): DraftResult {
  const names: (typeof CHAMPIONS)[number][] = m.picks === 4 ? ['prism', 'vendetta', 'marcella', 'heart_of_ruin']
    : m.picks === 5 ? ['prism', 'vendetta', 'marcella', 'willow', 'heart_of_ruin'] : ['marcella', 'vendetta', 'heart_of_ruin'];
  if (m.picks === 3) {
    const e = economy(m);
    if (e.pureGoldGroups >= 2 && e.pureGold >= 120 && e.goldSteps >= 12 * e.pureGoldGroups) names.splice(0, 3, ...(e.totalGems ? ['marcella', 'vendetta', 'tavi'] as const : ['tavi', 'vendetta', 'heart_of_ruin'] as const));
  }
  return { team: names.map(id), raw: {}, features: [], z: [], terms: [], bias: [], syn: [], fallback: true };
}

const GEMS = [4, 15, 7, 0, 200, 36], GOLD = [40, 90, 0, 20, 300, 160], MONSTER = [true, true, false, false, true, true];

/** map_economy.h measure_economy's terms for tavi_map: steps by king moves from our spawn, walls, holes, altars and their spawn blocked. */
function economy(m: TableMap) {
  const { width: W, height: H } = m, n = W * H, steps = new Int32Array(n).fill(-1), queue: number[] = [];
  const blocked = (i: number) => m.tiles[i] === T.wall || m.tiles[i] === T.hole || m.tiles[i] === T.altar || spawnTeam(m, i % W, Math.floor(i / W)) === 1;
  for (let i = 0; i < n; i++) if (spawnTeam(m, i % W, Math.floor(i / W)) === 0) { steps[i] = 0; queue.push(i); }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], x = i % W, y = Math.floor(i / W);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, j = ny * W + nx;
      if ((dx || dy) && nx >= 0 && ny >= 0 && nx < W && ny < H && steps[j] < 0 && !blocked(j)) { steps[j] = steps[i] + 1; queue.push(j); }
    }
  }
  const at = (x: number, y: number) => { const s = steps[y * W + x]; return s < 0 ? Infinity : s; };
  const seen = new Uint8Array(n);
  let pureGoldGroups = 0, pureGold = 0, goldSteps = 0, totalGems = 0;
  for (let start = 0; start < n; start++) {
    if (m.camps[start] < 0 || seen[start]) continue;
    // A group: camps joined by their sides.
    const members = [start];
    seen[start] = 1;
    for (let q = 0; q < members.length; q++) {
      const i = members[q], x = i % W, y = Math.floor(i / W);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, j = ny * W + nx;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && m.camps[j] >= 0 && !seen[j]) { seen[j] = 1; members.push(j); }
      }
    }
    let gems = 0, gold = 0, monsters = false, own = Infinity, enemy = Infinity;
    for (const i of members) {
      const k = m.camps[i], x = i % W, y = Math.floor(i / W), [mx, my] = mirror(m, x, y);
      gems += GEMS[k]; gold += GOLD[k]; monsters ||= MONSTER[k];
      own = Math.min(own, at(x, y));
      enemy = Math.min(enemy, at(mx, my));
    }
    totalGems += gems;
    if (own === Infinity) continue;
    if ((enemy === Infinity || own <= enemy) && gold > 0 && gems === 0 && !monsters) { pureGoldGroups++; pureGold += gold; goldSteps += own; }
  }
  return { pureGoldGroups, pureGold, goldSteps, totalGems };
}
