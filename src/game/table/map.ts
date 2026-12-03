/**
 * A game map as the map table edits it, in the game's own terms (cambc-rules.yaml `map`): (x, y) from the
 * bottom-left, tiles and camps over the whole map, kept symmetric: every edit lands on a tile and its mirror.
 * Team A (ours on the table) holds `spawn`; team B the mirror of it.
 */

export const SYMMETRIES = ['horizontal', 'vertical', 'rotational'] as const;
export type Symmetry = (typeof SYMMETRIES)[number];
/** cambc::camp_type order. */
export const CAMP_TYPES = ['wolf', 'elk', 'gem_cluster', 'gold_cluster', 'monolith', 'golem'] as const;
export type CampType = (typeof CAMP_TYPES)[number];
/** The draft's tile codes (map_features.h `Tile`). */
export const T = { ground: 0, wall: 1, hole: 2, bush: 3, altar: 4 } as const;
export type TileKind = keyof typeof T;

export interface Spawn { x: number; y: number; w: number; h: number }

export interface TableMap {
  width: number;
  height: number;
  symmetry: Symmetry;
  /** Picks per team, 3 to 5. */
  picks: number;
  /** Team A's spawn region. */
  spawn: Spawn;
  /** Row-major from y = 0, a `T` code a tile. */
  tiles: Uint8Array;
  /** A `CAMP_TYPES` index a tile, -1 for none. */
  camps: Int8Array;
}

/** A map as stored in presets.json: the tiles as one digit a tile, and team A's half of the camps (mirrored on load). */
export interface StoredMap {
  name: string;
  width: number;
  height: number;
  symmetry: Symmetry;
  picks: number;
  spawn: Spawn;
  tiles: string;
  camps: [CampType, number, number][];
}

export function mirror(m: { width: number; height: number; symmetry: Symmetry }, x: number, y: number): [number, number] {
  if (m.symmetry === 'horizontal') return [m.width - 1 - x, y];
  if (m.symmetry === 'vertical') return [x, m.height - 1 - y];
  return [m.width - 1 - x, m.height - 1 - y];
}

export function blankMap(width: number, height: number, symmetry: Symmetry, picks = 4): TableMap {
  const m: TableMap = {
    width, height, symmetry, picks, spawn: { x: 0, y: 0, w: 3, h: 3 },
    tiles: new Uint8Array(width * height), camps: new Int8Array(width * height).fill(-1),
  };
  // Team A's spawn a little in from its corner of the map, team B's mirrored into the opposite one.
  const inset = Math.max(2, Math.round(Math.min(width, height) / 8));
  m.spawn = symmetry === 'vertical' ? { x: Math.floor(width / 2) - 1, y: inset, w: 3, h: 3 } : symmetry === 'horizontal'
    ? { x: inset, y: Math.floor(height / 2) - 1, w: 3, h: 3 } : { x: inset, y: inset, w: 3, h: 3 };
  return m;
}

export function loadMap(s: StoredMap): TableMap {
  const m: TableMap = {
    width: s.width, height: s.height, symmetry: s.symmetry, picks: s.picks, spawn: { ...s.spawn },
    tiles: Uint8Array.from(s.tiles, c => c.charCodeAt(0) - 48), camps: new Int8Array(s.width * s.height).fill(-1),
  };
  for (const [type, x, y] of s.camps) {
    const k = CAMP_TYPES.indexOf(type), [mx, my] = mirror(m, x, y);
    m.camps[y * m.width + x] = k;
    m.camps[my * m.width + mx] = k;
  }
  return m;
}

export function cloneMap(m: TableMap): TableMap {
  return { ...m, spawn: { ...m.spawn }, tiles: m.tiles.slice(), camps: m.camps.slice() };
}

/** Which team's spawn holds a tile: 0 (A), 1 (B), or -1. */
export function spawnTeam(m: TableMap, x: number, y: number): number {
  const s = m.spawn, inA = (px: number, py: number) => px >= s.x && px < s.x + s.w && py >= s.y && py < s.y + s.h;
  if (inA(x, y)) return 0;
  const [mx, my] = mirror(m, x, y);
  return inA(mx, my) ? 1 : -1;
}

/** Whether two maps differ in anything the draft reads. */
export function sameMap(a: TableMap, b: TableMap): boolean {
  if (a.width !== b.width || a.height !== b.height || a.symmetry !== b.symmetry || a.picks !== b.picks) return false;
  if (a.spawn.x !== b.spawn.x || a.spawn.y !== b.spawn.y || a.spawn.w !== b.spawn.w || a.spawn.h !== b.spawn.h) return false;
  for (let i = 0; i < a.tiles.length; i++) if (a.tiles[i] !== b.tiles[i] || a.camps[i] !== b.camps[i]) return false;
  return true;
}

/** The pieces the table paints with. */
export type Piece = TileKind | CampType | 'spawn' | 'erase';

/**
 * Paints a piece on a tile and its mirror, as the rules' symmetry requires. Terrain replaces a camp; a camp lands on
 * ground (a bush or altar under it goes); nothing paints a spawn's tiles but the spawn, which moves team A's region
 * (and so team B's) to centre on the tile. Returns whether anything changed.
 */
export function paint(m: TableMap, x: number, y: number, piece: Piece): boolean {
  if (x < 0 || y < 0 || x >= m.width || y >= m.height) return false;
  if (piece === 'spawn') return moveSpawn(m, x, y);
  if (spawnTeam(m, x, y) >= 0) return false;
  let changed = false;
  const [mx, my] = mirror(m, x, y);
  for (const [px, py] of [[x, y], [mx, my]]) {
    const i = py * m.width + px;
    let tile = m.tiles[i], camp = m.camps[i];
    if (piece === 'erase') { tile = T.ground; camp = -1; }
    else if (piece in T) { tile = T[piece as TileKind]; camp = -1; }
    else { tile = T.ground; camp = CAMP_TYPES.indexOf(piece as CampType); }
    if (tile !== m.tiles[i] || camp !== m.camps[i]) changed = true;
    m.tiles[i] = tile;
    m.camps[i] = camp;
  }
  return changed;
}

/** Moves team A's spawn to centre on (x, y), if both regions fit apart; the tiles under them are cleared to ground. */
function moveSpawn(m: TableMap, x: number, y: number): boolean {
  const { w, h } = m.spawn, sx = Math.max(0, Math.min(m.width - w, x - Math.floor(w / 2))), sy = Math.max(0, Math.min(m.height - h, y - Math.floor(h / 2)));
  if (sx === m.spawn.x && sy === m.spawn.y) return false;
  const next = { x: sx, y: sy, w, h };
  if (!spawnsApart(m, next)) return false;
  m.spawn = next;
  for (let ty = sy; ty < sy + h; ty++) for (let tx = sx; tx < sx + w; tx++) {
    const [px, py] = mirror(m, tx, ty);
    for (const i of [ty * m.width + tx, py * m.width + px]) { m.tiles[i] = T.ground; m.camps[i] = -1; }
  }
  return true;
}

/** Whether team A's spawn region and its mirror (team B's) are apart, not touching. */
export function spawnsApart(m: { width: number; height: number; symmetry: Symmetry }, s: Spawn): boolean {
  const [ax, ay] = mirror(m, s.x, s.y), [bx, by] = mirror(m, s.x + s.w - 1, s.y + s.h - 1);
  const b = { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
  return !(s.x <= b.x1 + 1 && s.x + s.w - 1 >= b.x0 - 1 && s.y <= b.y1 + 1 && s.y + s.h - 1 >= b.y0 - 1);
}

/** Every camp of both teams, each tile once (a camp on its own mirror tile once): the draft's input. */
export function allCamps(m: TableMap): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < m.camps.length; i++) if (m.camps[i] >= 0) out.push([m.camps[i], i % m.width, Math.floor(i / m.width)]);
  return out;
}

/** Team A's half of the camps: each mirror pair once, as a map file stores them. */
export function campsA(m: TableMap): [CampType, number, number][] {
  const out: [CampType, number, number][] = [];
  for (let i = 0; i < m.camps.length; i++) {
    if (m.camps[i] < 0) continue;
    const x = i % m.width, y = Math.floor(i / m.width), [mx, my] = mirror(m, x, y), j = my * m.width + mx;
    if (i <= j) out.push([CAMP_TYPES[m.camps[i]], x, y]);
  }
  return out;
}

export function storeMap(m: TableMap, name: string): StoredMap {
  return {
    name, width: m.width, height: m.height, symmetry: m.symmetry, picks: m.picks, spawn: { ...m.spawn },
    tiles: Array.from(m.tiles, k => String.fromCharCode(48 + k)).join(''), camps: campsA(m),
  };
}

/** Converts to or from a new size and symmetry, keeping what still fits and re-mirroring team A's half. */
export function resized(m: TableMap, width: number, height: number, symmetry: Symmetry): TableMap {
  const out = blankMap(width, height, symmetry, m.picks);
  const s = m.spawn, kept = { ...s, x: Math.min(s.x, width - s.w), y: Math.min(s.y, height - s.h) };
  if (spawnsApart(out, kept)) out.spawn = kept;
  // Team A's half under the new symmetry: the tiles nearer A's spawn than their mirror.
  const cx = out.spawn.x + out.spawn.w / 2, cy = out.spawn.y + out.spawn.h / 2;
  for (let y = 0; y < Math.min(height, m.height); y++) for (let x = 0; x < Math.min(width, m.width); x++) {
    const [mx, my] = mirror(out, x, y);
    if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > Math.hypot(mx + 0.5 - cx, my + 0.5 - cy)) continue;
    const i = y * m.width + x, k = m.camps[i];
    if (k >= 0) paint(out, x, y, CAMP_TYPES[k]);
    else if (m.tiles[i] !== T.ground) paint(out, x, y, (Object.keys(T) as TileKind[])[m.tiles[i]]);
  }
  return out;
}
