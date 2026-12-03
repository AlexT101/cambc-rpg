/**
 * The map table's map area, in the room's art pixels (25 a tile), and the blank sheets it offers: squares at 9, 8,
 * 7, 6 and 5 art pixels a tile, each as large as fills the area at it (within 8 pixels). A narrower map is a square
 * with rows of holes.
 */
export const AREA = 288;
export const SIZES: [number, number][] = [[32, 32], [36, 36], [40, 40], [48, 48], [56, 56]];
/** The largest map side the table shows (4 art pixels a tile). */
export const MAX_SIDE = AREA / 4;
/** Art pixels a map tile: the most that fits the area, at most 10. */
export const cellSize = (w: number, h: number) => Math.min(10, Math.floor(AREA / Math.max(w, h)));
