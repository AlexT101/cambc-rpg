// Symmetric shadowcasting (Albert Ford's formulation), limited to a Chebyshev radius, so the
// visible area is the game's square sight shape.

type Opaque = (x: number, y: number) => boolean;
type Reveal = (x: number, y: number) => void;

interface Fraction { n: number; d: number }
const slope = (depth: number, col: number): Fraction => ({ n: 2 * col - 1, d: 2 * depth });
const roundUp = (n: number) => Math.floor(n + 0.5);
const roundDown = (n: number) => Math.ceil(n - 0.5);

export function computeFov(ox: number, oy: number, radius: number, opaque: Opaque, reveal: Reveal): void {
  reveal(ox, oy);
  for (let q = 0; q < 4; q++) {
    const transform = (row: number, col: number): [number, number] => {
      switch (q) {
        case 0: return [ox + col, oy - row]; // north
        case 1: return [ox + col, oy + row]; // south
        case 2: return [ox + row, oy + col]; // east
        default: return [ox - row, oy + col]; // west
      }
    };
    const isOpaque = (row: number, col: number) => opaque(...transform(row, col));
    const symmetric = (depth: number, col: number, start: Fraction, end: Fraction) =>
      col * start.d >= depth * start.n && col * end.d <= depth * end.n;

    const scan = (depth: number, start: Fraction, end: Fraction): void => {
      if (depth > radius) return;
      const minCol = roundUp((depth * start.n) / start.d);
      const maxCol = roundDown((depth * end.n) / end.d);
      let prevWall: boolean | null = null;
      for (let col = minCol; col <= maxCol; col++) {
        const wall = isOpaque(depth, col);
        if (wall || symmetric(depth, col, start, end)) {
          if (Math.abs(col) <= radius) reveal(...transform(depth, col));
        }
        if (prevWall === true && !wall) start = slope(depth, col);
        if (prevWall === false && wall) scan(depth + 1, start, slope(depth, col));
        prevWall = wall;
      }
      if (prevWall === false) scan(depth + 1, start, end);
    };
    scan(1, { n: -1, d: 1 }, { n: 1, d: 1 });
  }
}
