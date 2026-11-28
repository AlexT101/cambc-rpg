/**
 * Map themes as the visualiser applies them (its `setTheme`): the ground baker's palette and the bush blades'
 * tint range and root colour. Each map file stores its own; these are read from the Grand Finals maps.
 */
export interface Theme {
  palette: {
    grass: number; highlight: number; shade: number; wall: number;
    dirt: number; dirtDark: number; dirtDusty: number; dirtMoss: number;
    pebble: number; slab: number; flowerA: number; flowerB: number; flowers: boolean;
  };
  bushTintMin: number;
  bushTintMax: number;
  bushBase: number;
}

/** The map editor's default, and most finals maps' (e.g. 06bonsai, 06oxbow). */
export const MEADOW: Theme = {
  palette: {
    grass: 0x5e6f25, highlight: 0x8d9e25, shade: 0x395125, wall: 0x4b6927,
    dirt: 0x504e26, dirtDark: 0x454521, dirtDusty: 0x58562c, dirtMoss: 0x444c23,
    pebble: 0x545447, slab: 0x545242, flowerA: 0xd9cc8c, flowerB: 0xb89ed9, flowers: true,
  },
  bushTintMin: 0x789065,
  bushTintMax: 0xc0d6a0,
  bushBase: 0x05332a,
};

/** Dry grass and dusty dirt: 06barren, 06plains, 06coastal-cliff, 06market-square and six more. */
export const BARREN: Theme = {
  palette: {
    grass: 0xb9a34f, highlight: 0xdbc773, shade: 0x776c3c, wall: 0x9d8a48,
    dirt: 0x9b8058, dirtDark: 0x6e5c40, dirtDusty: 0xbaa077, dirtMoss: 0x827344,
    pebble: 0x8d8675, slab: 0x9c9180, flowerA: 0xe7d295, flowerB: 0xc89d72, flowers: true,
  },
  bushTintMin: 0xac9b5b,
  bushTintMax: 0xd7c787,
  bushBase: 0x4a4226,
};
