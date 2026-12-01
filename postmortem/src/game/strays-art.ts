import { edgeOf, Raster } from './pixelart';
import { cat, catInk, GINGER_COAT, LINEN, type Coat } from './rooms/studio-props';

/**
 * The strays by the cave mouth: the workshop's sleeping cat in three coats, and two frames of a bound for when they
 * bolt, seen from the side, facing east. At the characters' 40 art pixels a tile, so their pixels match the sprites
 * beside them.
 */

/** Wide awake and bolting: the sleeping cat's green. */
const EYE = 0xb4d45c;
/** A grey tabby, cool against the mesa's straw. */
const GREY: Coat = { ramp: [0xeeebe6, 0xc8c5c2, 0xa19ea0, 0x7c7a80, 0x5c5a62, 0x37353e], stripe: 0x6a6870, white: LINEN[0], pink: 0xe2a2a4 };
/** A black cat, no stripes and no white: BattleCats' stone cat come to life. */
const BLACK: Coat = { ramp: [0x6c6680, 0x524c66, 0x3c374d, 0x2e2a3c, 0x2e2a3c, 0x16131d], stripe: 0x3c374d, white: 0x3c374d, pink: 0xb87a8e };
export const COATS: Record<string, Coat> = { ginger: GINGER_COAT, grey: GREY, black: BLACK };

type Shape =
  | { k: 'ell'; x: number; y: number; rx: number; ry: number; part?: Part }
  | { k: 'seg'; ax: number; ay: number; bx: number; by: number; w: number; part?: Part };
/** `far` limbs are a step darker, as the side turned from the light; `muzzle` and `paw` are the coat's white. */
type Part = 'far' | 'muzzle' | 'paw' | 'chest';

const inShape = (s: Shape, x: number, y: number) => {
  if (s.k === 'ell') return ((x - s.x) / s.rx) ** 2 + ((y - s.y) / s.ry) ** 2 < 1;
  const dx = s.bx - s.ax, dy = s.by - s.ay, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - s.ax - t * dx, y - s.ay - t * dy) < s.w / 2;
};

/** A leg: a thigh or shoulder narrowing to a paw at its foot. */
const leg = (ax: number, ay: number, bx: number, by: number, w: number, far: boolean): Shape[] => [
  { k: 'seg', ax, ay, bx, by, w, part: far ? 'far' : undefined },
  { k: 'seg', ax: bx - 0.3, ay: by - 0.6, bx: bx + 0.2, by, w: w * 0.9, part: far ? 'far' : 'paw' },
];

/** The bound's two frames: `gather`, legs bunched under an arched back; `stretch`, long in the air, reaching. */
const POSES: Record<'gather' | 'stretch', { w: number; h: number; head: { x: number; y: number }; shapes: Shape[]; stripes: [number, number] }> = {
  stretch: {
    w: 32, h: 17, head: { x: 25.5, y: 5.6 }, stripes: [8, 20],
    shapes: [
      // The tail streaming back and up.
      { k: 'seg', ax: 7, ay: 7.4, bx: 3.2, by: 5.2, w: 2.6 }, { k: 'seg', ax: 3.2, ay: 5.2, bx: 1.2, by: 2.4, w: 2.3 },
      // Far legs, behind: a foreleg reaching, a hind leg kicked back.
      ...leg(22, 10, 28.6, 14.8, 2.6, true), ...leg(10, 10.4, 4.6, 14.8, 2.6, true),
      { k: 'ell', x: 15, y: 7.9, rx: 9, ry: 3.8 },
      { k: 'ell', x: 9.2, y: 8.1, rx: 3.9, ry: 3.7 },
      { k: 'ell', x: 21, y: 8.3, rx: 3.4, ry: 3.4, part: 'chest' },
      // Near legs, in front.
      ...leg(20, 10.6, 25.6, 15.8, 3.2, false), ...leg(8.6, 10.6, 2.8, 15.8, 3.4, false),
    ],
  },
  gather: {
    w: 28, h: 17, head: { x: 22, y: 6.6 }, stripes: [8, 18],
    shapes: [
      // The tail curling up behind.
      { k: 'seg', ax: 6.4, ay: 7.6, bx: 3.6, by: 5.6, w: 2.6 }, { k: 'seg', ax: 3.6, ay: 5.6, bx: 2.9, by: 2.6, w: 2.4 },
      { k: 'seg', ax: 2.9, ay: 2.6, bx: 4.6, by: 1.1, w: 2.1 },
      ...leg(18, 11, 15.8, 15.6, 2.6, true), ...leg(9.2, 11, 11.8, 15.6, 2.6, true),
      { k: 'ell', x: 9.6, y: 8.4, rx: 4.2, ry: 4 },
      { k: 'ell', x: 13.6, y: 6.9, rx: 5.6, ry: 4 },
      { k: 'ell', x: 18, y: 8.7, rx: 3.4, ry: 3.3, part: 'chest' },
      ...leg(17, 11.4, 14, 16, 3.2, false), ...leg(10, 11.4, 13.2, 16, 3.4, false),
    ],
  },
};

/** Head, ears and muzzle round `head`, facing east. */
function headShapes(h: { x: number; y: number }): Shape[] {
  return [
    { k: 'ell', x: h.x, y: h.y, rx: 4.3, ry: 3.8 },
    { k: 'ell', x: h.x + 3.4, y: h.y + 1.3, rx: 2, ry: 1.8, part: 'muzzle' },
    // Ears: the far one behind the crown, the near one forward.
    { k: 'seg', ax: h.x - 2.4, ay: h.y - 2, bx: h.x - 2.7, by: h.y - 5, w: 2.3 },
    { k: 'seg', ax: h.x + 1, ay: h.y - 2.1, bx: h.x + 1.4, by: h.y - 5.2, w: 2.5 },
  ];
}

/** One frame of the bound, facing east. */
export function bound(pose: 'gather' | 'stretch', coat: Coat): Raster {
  const P = POSES[pose], shapes = [...P.shapes, ...headShapes(P.head)], ink = catInk(coat), fur = coat.ramp;
  const r = new Raster(P.w, P.h);
  const partAt = (x: number, y: number): Part | null | undefined => {
    // The last shape holding a pixel is the one in front.
    let found: Shape | undefined;
    for (const s of shapes) if (inShape(s, x + 0.5, y + 0.5)) found = s;
    return found ? found.part ?? null : undefined;
  };
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < P.w && y < P.h && partAt(x, y) !== undefined;
  for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
    const part = partAt(x, y);
    if (part === undefined) continue;
    if (edgeOf(inside, x, y)) { r.set(x, y, fur[5]); continue; }
    const top = !inside(x, y - 2), under = !inside(x, y + 2);
    let c = top ? ink.l : under ? ink.s : ink.m;
    if (part === 'far') c = under || !top ? fur[4] : fur[3];
    else if (part === 'paw' || part === 'muzzle' && y >= P.head.y + 1) c = coat.white;
    else if (part === 'chest' && y >= P.head.y + 3) c = coat.white;
    // Tabby bands across the back.
    else if (!top && x >= P.stripes[0] && x <= P.stripes[1] && x % 3 === 0 && !under) c = coat.stripe;
    r.set(x, y, c);
  }
  // The eye, the nose and the near ear's pink.
  const hx = Math.round(P.head.x), hy = Math.round(P.head.y);
  r.set(hx + 1, hy, EYE); r.set(hx + 2, hy, fur[5]);
  r.set(hx + 5, hy + 1, coat.pink);
  r.set(hx + 1, hy - 4, coat.pink);
  return r;
}

/** Every frame of a coat: curled asleep `[awake][breath][tail]`, and the bound's gather and stretch. */
export function strayFrames(coat: Coat) {
  return {
    curled: [false, true].map(awake => [0, 1].map(b => [0, 1, 2].map(t => cat(b, t, awake, coat)))),
    bound: [bound('gather', coat), bound('stretch', coat)],
  };
}

