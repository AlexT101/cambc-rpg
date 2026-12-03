// Symmetric shadowcasting (Albert Ford's formulation), limited to a Chebyshev radius, so the
// visible area is the game's square sight shape.
//
// Allocation-free, as it runs every frame in a room with sight and for every guard's look: each quadrant's transform is
// four numbers (a tile is ox + col * cx + row * rx, oy + col * cy + row * ry), and a slope is its numerator and
// denominator passed as two numbers, the same arithmetic as the formulation's fractions.

type Opaque = (x: number, y: number) => boolean;
type Reveal = (x: number, y: number) => void;

const roundUp = (n: number) => Math.floor(n + 0.5);
const roundDown = (n: number) => Math.ceil(n - 0.5);

// The cast under way (saved and restored round each call, so a callback may cast too).
let ox = 0, oy = 0, radius = 0, cx = 0, rx = 0, cy = 0, ry = 0;
let opaque: Opaque = () => true, reveal: Reveal = () => {};

/** One row of the quadrant at `depth`, between the slopes sn/sd and en/ed, and the rows past it. */
function scan(depth: number, sn: number, sd: number, en: number, ed: number): void {
  if (depth > radius) return;
  const minCol = roundUp((depth * sn) / sd);
  const maxCol = roundDown((depth * en) / ed);
  // -1 none yet, 0 open, 1 a wall.
  let prevWall = -1;
  for (let col = minCol; col <= maxCol; col++) {
    const x = ox + col * cx + depth * rx, y = oy + col * cy + depth * ry;
    const wall = opaque(x, y);
    if (wall || (col * sd >= depth * sn && col * ed <= depth * en)) {
      if (Math.abs(col) <= radius) reveal(x, y);
    }
    if (prevWall === 1 && !wall) { sn = 2 * col - 1; sd = 2 * depth; }
    if (prevWall === 0 && wall) scan(depth + 1, sn, sd, 2 * col - 1, 2 * depth);
    prevWall = wall ? 1 : 0;
  }
  if (prevWall === 0) scan(depth + 1, sn, sd, en, ed);
}

export function computeFov(x: number, y: number, r: number, isOpaque: Opaque, onReveal: Reveal): void {
  const o0 = ox, o1 = oy, r0 = radius, c0 = cx, c1 = cy, r1 = rx, r2 = ry, wasOpaque = opaque, wasReveal = reveal;
  ox = x; oy = y; radius = r; opaque = isOpaque; reveal = onReveal;
  try {
    reveal(ox, oy);
    // North, south, east, west.
    cx = 1; rx = 0; cy = 0; ry = -1; scan(1, -1, 1, 1, 1);
    cx = 1; rx = 0; cy = 0; ry = 1; scan(1, -1, 1, 1, 1);
    cx = 0; rx = 1; cy = 1; ry = 0; scan(1, -1, 1, 1, 1);
    cx = 0; rx = -1; cy = 1; ry = 0; scan(1, -1, 1, 1, 1);
  } finally {
    ox = o0; oy = o1; radius = r0; cx = c0; cy = c1; rx = r1; ry = r2;
    opaque = wasOpaque; reveal = wasReveal;
  }
}
