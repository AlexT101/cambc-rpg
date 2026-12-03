/**
 * The game's pixel cursors, in the UI's gold: a dart (the default cursor), a hand (over buttons) and a sword (over
 * a camp or a boss that a click would attack). Each sprite is drawn by hand as rows of characters, one per art
 * pixel: '.' is clear, 'o' the outline, any other letter a colour from its palette.
 *
 * Crisp at any zoom: the browser stretches a cursor image by devicePixelRatio, which smears pixel art at 125% or
 * 150%, and a fixed 2x image would still be resampled there. So each cursor is painted at run time at a whole
 * number of device pixels per art pixel and handed over in an `image-set()` at exactly the screen's ratio, which
 * the browser shows unscaled; it is painted again when the ratio changes (zoom, or another screen). The hotspot
 * is given in CSS pixels, which Chrome rounds to whole ones; the image is padded at its top left until the
 * hotspot falls on one, so the click lands on the pixel the art points with.
 *
 * Within 32 CSS pixels: Chrome and Firefox drop a custom cursor larger than that wherever it would cross the
 * window's edge, so sprites are at most 13 art pixels a side (13 x 3 device pixels is 31.2 CSS pixels at 125%).
 *
 * CSS reads `--cursor-default`, `--cursor-pointer` and `--cursor-attack` (on `.stage.attack`, set by Game.ts).
 * `?cursor=none` keeps the system's cursors; `/docs/cursors.html` (dev server) shows the sprites zoomed and checked.
 */

export interface Sprite {
  rows: string[];
  /** The click point, in art pixels from the sprite's top-left corner (a corner of a pixel, not its middle). */
  hot: [number, number];
  /** A line the art must match across: the main diagonal (x = y). */
  mirror?: 'diagonal';
}

export type Palette = Record<string, string>;
export interface Look { sprite: Sprite; colors: Palette }

/** CSS pixels per art pixel at 100% zoom. */
export const ART_SCALE = 2;
/** The largest cursor, in CSS pixels, browsers show at the window's edge. */
const MAX_CSS = 32;

/** The UI's gold (styles.css's --gold) as a ramp, over a dark brown outline. */
export const GOLD: Palette = { o: '#1b140b', a: '#f6e3a8', b: '#c9a86a', c: '#8a6a3a' };

// ---------------------------------------------------------------------------------------------------------------
// Shapes

/**
 * The dart: an arrowhead pointing up-left, its two edges 2:1 and 1:2 lines meeting at the tip, the back cut by a
 * square notch. Mirrored across the diagonal. A bright spine runs down the middle; the back faces are shaded.
 */
export const DART: Sprite = {
  hot: [0, 0],
  mirror: 'diagonal',
  rows: [
    'oo...........',
    'oaoo.........',
    '.oaboo.......',
    '.obabboo.....',
    '..obabbboo...',
    '..obbabbbboo.',
    '...obbaccccco',
    '...obbcooooo.',
    '....obco.....',
    '....obco.....',
    '.....oco.....',
    '.....oco.....',
    '......o......',
  ],
};

/**
 * The hand: the index finger up (the click point at its tip), three knuckles stepping down to the right, the
 * thumb out to the left, its outline running on from the finger's. Lit from the left: each finger's left column
 * is light, the right edge and the heel shaded.
 */
export const HAND: Sprite = {
  hot: [5, 0],
  rows: [
    '....oo.......',
    '...oabo......',
    '...oabo......',
    '...oabooo....',
    '...oaboabooo.',
    '...oaboaboabo',
    'ooooabbabbabo',
    'oaaobbbbbbbco',
    'oaabbbbbbbbco',
    '.oabbbbbbbbco',
    '..oabbbbbbbco',
    '..oaccccccco.',
    '...oooooooo..',
  ],
};

/**
 * The sword, point first along the diagonal: the blade three pixels across, its edge bright down the middle; a
 * broad guard across it, two diagonals thick, its ends shaded; a grip as wide as the blade and darker than the
 * guard, lit a step down its middle as the blade is; a small pommel. Mirrored across the diagonal, so nothing leans;
 * the hilt is in GOLD.
 */
export const SWORD: Sprite = {
  hot: [0, 0],
  mirror: 'diagonal',
  rows: [
    'ooo..........',
    'oabo.........',
    'obabo........',
    '.obabo...o...',
    '..obabo.oco..',
    '...obabogco..',
    '....obaggo...',
    '.....oggho...',
    '....ogghiho..',
    '...occoohigo.',
    '....oo..ogco.',
    '.........oo..',
    '.............',
  ],
};

/** Steel for the blade ('a' its edge, 'b' its flats); the hilt in GOLD ('g' guard and pommel, 'c' their shade, 'h' the grip, 'i' its lit middle, a step between 'c' and 'g'). */
export const SWORD_COLORS: Palette = { o: GOLD.o, a: '#f4f6fa', b: '#a9b3c1', g: GOLD.b, h: GOLD.c, i: '#a5844e', c: GOLD.c };

export const CURSORS = {
  default: { sprite: DART, colors: GOLD },
  pointer: { sprite: HAND, colors: GOLD },
  attack: { sprite: SWORD, colors: SWORD_COLORS },
} satisfies Record<string, Look>;

const FALLBACK: Record<keyof typeof CURSORS, string> = { default: 'default', pointer: 'pointer', attack: 'crosshair' };

// ---------------------------------------------------------------------------------------------------------------
// Rendering

export const spriteSize = (s: Sprite) => ({ w: s.rows[0].length, h: s.rows.length });

/** Device pixels per art pixel at this ratio: about ART_SCALE CSS pixels, whole, and within MAX_CSS. */
export function deviceScale(sprite: Sprite, dpr: number) {
  const { w, h } = spriteSize(sprite);
  const fit = Math.floor((MAX_CSS * dpr) / Math.max(w, h));
  return Math.max(1, Math.min(Math.round(ART_SCALE * dpr), fit));
}

/** Paints the sprite at k device pixels per art pixel, offset by pad device pixels from the top left. */
export function paint({ sprite, colors }: Look, k: number, pad: [number, number] = [0, 0]) {
  const { w, h } = spriteSize(sprite);
  const canvas = document.createElement('canvas');
  canvas.width = w * k + pad[0];
  canvas.height = h * k + pad[1];
  const g = canvas.getContext('2d')!;
  sprite.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    g.fillStyle = colors[ch] ?? '#ff00ff';
    g.fillRect(pad[0] + x * k, pad[1] + y * k, k, k);
  }));
  return canvas;
}

/** Padding (device pixels) that puts a hotspot at d device pixels on a whole CSS pixel, and that CSS pixel. */
function snapHot(d: number, dpr: number, room: number) {
  for (let p = 0; p <= room; p++) {
    const css = (d + p) / dpr;
    if (Math.abs(css - Math.round(css)) < 1e-6) return { pad: p, css: Math.round(css) };
  }
  return { pad: 0, css: Math.round(d / dpr) };
}

/** A CSS `cursor` value for the look on a screen of this ratio, falling back to a system cursor. */
export function cursorValue(look: Look, dpr: number, fallback: string) {
  const k = deviceScale(look.sprite, dpr);
  const { w, h } = spriteSize(look.sprite);
  const room = (side: number) => Math.max(0, Math.floor(MAX_CSS * dpr) - side * k);
  const hx = snapHot(look.sprite.hot[0] * k, dpr, room(w)), hy = snapHot(look.sprite.hot[1] * k, dpr, room(h));
  const url = paint(look, k, [hx.pad, hy.pad]).toDataURL('image/png');
  return `image-set(url("${url}") ${dpr}x) ${hx.css} ${hy.css}, ${fallback}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Applying

/**
 * Calls back now and whenever devicePixelRatio changes (zoom, or the window moved to another screen); returns its
 * removal.
 */
export function onRatio(cb: (dpr: number) => void): () => void {
  let query: MediaQueryList | null = null;
  const run = () => {
    const dpr = window.devicePixelRatio || 1;
    cb(dpr);
    query = matchMedia(`(resolution: ${dpr}dppx)`);
    query.addEventListener('change', run, { once: true });
  };
  run();
  return () => query?.removeEventListener('change', run);
}

/** Sets the page's cursors, unless `?cursor=none`. */
export function installCursor() {
  if (new URLSearchParams(location.search).get('cursor') === 'none') return;
  const root = document.documentElement.style;
  onRatio(dpr => {
    for (const [name, look] of Object.entries(CURSORS) as [keyof typeof CURSORS, Look][])
      root.setProperty(`--cursor-${name}`, cursorValue(look, dpr, FALLBACK[name]));
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Checks

export interface Audit {
  /** Pixels that differ from their mirror image (each pair counted once). */
  asymmetry: number;
  /** Filled pixels touching clear ones edge to edge: holes in the outline. */
  gaps: number;
  /** 2x2 blocks of outline: a doubled line. */
  doubled: number;
  /** Outline pixels with nothing filled around them (edge or corner) and no outline beside them: strays. */
  strays: number;
  /** Filled pixels with no neighbour of the same colour, edge or corner. */
  specks: number;
  /** Rows of differing lengths, or letters missing from the palette. */
  malformed: string[];
}

export function audit({ sprite, colors }: Look): Audit {
  const { w, h } = spriteSize(sprite);
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? sprite.rows[y][x] ?? '.' : '.');
  const filled = (ch: string) => ch !== '.' && ch !== 'o';
  const malformed: string[] = [];
  sprite.rows.forEach((r, y) => { if (r.length !== w) malformed.push(`row ${y} is ${r.length} wide, not ${w}`); });
  if (sprite.mirror && w !== h) malformed.push('mirrored across the diagonal but not square');
  const missing = new Set([...sprite.rows.join('')].filter(ch => ch !== '.' && !(ch in colors)));
  if (missing.size) malformed.push(`no colour for ${[...missing].join(', ')}`);
  const side = [[1, 0], [-1, 0], [0, 1], [0, -1]], around = [...side, [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let asymmetry = 0, gaps = 0, doubled = 0, strays = 0, specks = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = at(x, y);
    if (sprite.mirror && x > y && ch !== at(y, x)) asymmetry++;
    if (ch === 'o' && at(x + 1, y) === 'o' && at(x, y + 1) === 'o' && at(x + 1, y + 1) === 'o') doubled++;
    if (filled(ch) && side.some(([dx, dy]) => at(x + dx, y + dy) === '.')) gaps++;
    if (ch === 'o' && !around.some(([dx, dy]) => filled(at(x + dx, y + dy))) && !side.some(([dx, dy]) => at(x + dx, y + dy) === 'o')) strays++;
    if (filled(ch) && !around.some(([dx, dy]) => filled(at(x + dx, y + dy)) && colors[at(x + dx, y + dy)] === colors[ch])) specks++;
  }
  return { asymmetry, gaps, doubled, strays, specks, malformed };
}
