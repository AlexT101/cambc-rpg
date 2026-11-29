/**
 * The map table's map area, in the room's art pixels (25 a tile), and the blank sheets it offers: from the rules'
 * smallest published map to the largest it shows at 5 art pixels a map tile.
 */
export const AREA = 288;
export const SIZES: [number, number][] = [[28, 28], [35, 33], [41, 41], [48, 44], [57, 55]];
/** The largest map side the table shows (4 art pixels a tile). */
export const MAX_SIDE = AREA / 4;
/** Art pixels a map tile: the most that fits the area, at most 10. */
export const cellSize = (w: number, h: number) => Math.min(10, Math.floor(AREA / Math.max(w, h)));
