/**
 * The Mirror Hall's rules, pure, for the room and its solver (`scripts/minigames/mirror-solve.ts`) alike. A level is rows of:
 * `#` wall, `.` floor, `O` hole, `a`/`b` where Cassi/Issac start, `A`/`B` their pads. Cassi steps (dx, dy) and Issac
 * (-dx, dy) at once; walls stop each body on its own (a blocked diagonal slides along the wall, as outdoors, trying
 * across first); two bodies that would share a tile or swap both stay; a body on a hole kills both.
 */
export interface Pt { x: number; y: number }
export interface MirrorLevel { w: number; h: number; rows: string[]; a: Pt; b: Pt; padA: Pt; padB: Pt }

export function parseLevel(rows: string[]): MirrorLevel {
  const find = (c: string): Pt => {
    for (let y = 0; y < rows.length; y++) { const x = rows[y].indexOf(c); if (x >= 0) return { x, y }; }
    throw new Error(`no ${c}`);
  };
  return { w: rows[0].length, h: rows.length, rows, a: find('a'), b: find('b'), padA: find('A'), padB: find('B') };
}

/** The eight ways the walking keys go: W, S, A, D and the diagonals. */
export const DIRS: [number, number][] = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];

export const tileAt = (l: MirrorLevel, x: number, y: number) => (x < 0 || y < 0 || x >= l.w || y >= l.h ? '#' : l.rows[y][x]);
export const solid = (l: MirrorLevel, x: number, y: number) => tileAt(l, x, y) === '#';
export const isHole = (l: MirrorLevel, p: Pt) => tileAt(l, p.x, p.y) === 'O';

/** Where one body's step lands: its tile, or along the wall for a blocked diagonal, or where it stands. */
function land(l: MirrorLevel, p: Pt, dx: number, dy: number): Pt {
  if (!solid(l, p.x + dx, p.y + dy)) return { x: p.x + dx, y: p.y + dy };
  if (dx && dy && !solid(l, p.x + dx, p.y)) return { x: p.x + dx, y: p.y };
  if (dx && dy && !solid(l, p.x, p.y + dy)) return { x: p.x, y: p.y + dy };
  return p;
}

const same = (p: Pt, q: Pt) => p.x === q.x && p.y === q.y;

/** Cassi's step (dx, dy), Issac's mirrored: where both land, or null if neither moves. */
export function mirrorStep(l: MirrorLevel, a: Pt, b: Pt, dx: number, dy: number): { a: Pt; b: Pt } | null {
  const na = land(l, a, dx, dy), nb = land(l, b, -dx, dy);
  if (same(na, nb) || (same(na, b) && same(nb, a))) return null;
  if (same(na, a) && same(nb, b)) return null;
  return { a: na, b: nb };
}

export const won = (l: MirrorLevel, a: Pt, b: Pt) => same(a, l.padA) && same(b, l.padB);
/** How far the two stand from mirroring each other: unchanged by any step that neither body's wall stops. */
export const offset = (l: MirrorLevel, a: Pt, b: Pt): Pt => ({ x: a.x + b.x - (l.w - 1), y: a.y - b.y });

/** Fewest steps to win, by breadth-first search over both bodies' tiles: the moves as (dx, dy), or null. */
export function solve(l: MirrorLevel): [number, number][] | null {
  const key = (a: Pt, b: Pt) => ((a.y * l.w + a.x) * l.h + b.y) * l.w + b.x;
  const prev = new Map<number, { from: number; d: [number, number]; a: Pt; b: Pt } | null>();
  const start = key(l.a, l.b);
  prev.set(start, null);
  const queue: { a: Pt; b: Pt; k: number }[] = [{ a: l.a, b: l.b, k: start }];
  for (let i = 0; i < queue.length; i++) {
    const { a, b, k } = queue[i];
    if (won(l, a, b)) {
      const path: [number, number][] = [];
      for (let c = prev.get(k); c; c = prev.get(c.from)) path.unshift(c.d);
      return path;
    }
    for (const d of DIRS) {
      const n = mirrorStep(l, a, b, d[0], d[1]);
      if (!n || isHole(l, n.a) || isHole(l, n.b)) continue;
      const nk = key(n.a, n.b);
      if (prev.has(nk)) continue;
      prev.set(nk, { from: k, d, a: n.a, b: n.b });
      queue.push({ a: n.a, b: n.b, k: nk });
    }
  }
  return null;
}
