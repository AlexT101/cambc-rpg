/**
 * Map themes as the visualiser applies them (its `setTheme`): the ground baker's palette and the bush blades'
 * tint range and root colour. Each map file stores its own; these are every theme in the repository's maps/,
 * read with the engine's `MapBuilder_GetGround*` getters. The 63 Grand Finals maps use all seven; the visualiser
 * itself holds only MEADOW, as its default.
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

/** The map editor's and visualiser's default: 06bonsai, 06oxbow and seven more finals maps, the 00 maps. */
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

/** Dry grass and dusty dirt: 06barren, 06plains, 06coastal-cliff, 06market-square and six more, the 01 maps. */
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

/**
 * Burnt-orange grass over dark brown dirt: 00happy-halloween, the 02 maps, and 14 finals maps (06bonfire,
 * 06dragons-lair, 06hay-bales, 06siege, 06valleys, ...). Its dirt and shade are the only dark browns in any map.
 */
export const AUTUMN: Theme = {
  palette: {
    grass: 0xca5c20, highlight: 0xf49237, shade: 0x8b3516, wall: 0xa7491c,
    dirt: 0x684125, dirtDark: 0x5a361f, dirtDusty: 0x724b2c, dirtMoss: 0x583e21,
    pebble: 0x625542, slab: 0x62533e, flowerA: 0xffb43a, flowerB: 0xffe050, flowers: true,
  },
  bushTintMin: 0xca412a,
  bushTintMax: 0xf27148,
  bushBase: 0x4c1812,
};

/** Snow over pale grey dirt: the 03 maps and 11 finals maps (06winter, 06glacier, 06igloo-village, 06rift, ...). */
export const SNOW: Theme = {
  palette: {
    grass: 0xe6edf3, highlight: 0xffffff, shade: 0xb4c6d6, wall: 0x6f9a52,
    dirt: 0xdad8d5, dirtDark: 0xc8c5c2, dirtDusty: 0xe4e3e1, dirtMoss: 0xafb9a5,
    pebble: 0x8f949b, slab: 0x9ca3ab, flowerA: 0xffffff, flowerB: 0xcfe4ff, flowers: true,
  },
  bushTintMin: 0xa9c98f,
  bushTintMax: 0xffffff,
  bushBase: 0x4f7a35,
};

/** Lilac grass over pale stone: the 04 maps and 7 finals maps (06earthquake, 06gears, 06swamp, 06the-alpha, ...). */
export const LAVENDER: Theme = {
  palette: {
    grass: 0xdab7de, highlight: 0xecd3ef, shade: 0xb88dbe, wall: 0xa97ead,
    dirt: 0xd3cac0, dirtDark: 0xc2b6ab, dirtDusty: 0xdfd8d0, dirtMoss: 0xc9bdca,
    pebble: 0xa29588, slab: 0xaa9c8d, flowerA: 0xa8d0f5, flowerB: 0xf7e98e, flowers: true,
  },
  bushTintMin: 0x7e66b9,
  bushTintMax: 0xb7a3e5,
  bushBase: 0x1a132b,
};

/** Slate-blue grass over grey dirt: the 05 maps and 11 finals maps (06lighthouse, 06marshland, 06tears, ...). */
export const SLATE: Theme = {
  palette: {
    grass: 0x97b5cf, highlight: 0xb2cce3, shade: 0x7191ae, wall: 0x62809a,
    dirt: 0xc1c0be, dirtDark: 0xaeacab, dirtDusty: 0xcececd, dirtMoss: 0xb2b9c1,
    pebble: 0x8d8b89, slab: 0x939290, flowerA: 0xf5b8d0, flowerB: 0xf7e98e, flowers: true,
  },
  bushTintMin: 0x6677b9,
  bushTintMax: 0xa3b0e5,
  bushBase: 0x13182b,
};

/** Sage grass over sandy dirt, without flowers: 06summoners-rift alone. */
export const RIFT: Theme = {
  palette: {
    grass: 0x829265, highlight: 0x9daa76, shade: 0x566b49, wall: 0x294437,
    dirt: 0xa3a07a, dirtDark: 0x777957, dirtDusty: 0xb1af87, dirtMoss: 0x768557,
    pebble: 0x788079, slab: 0x87938b, flowerA: 0x000000, flowerB: 0x000000, flowers: false,
  },
  bushTintMin: 0x47783b,
  bushTintMax: 0x7e9b50,
  bushBase: 0x386b3a,
};

/** By name, for the `?theme=` preview option. */
export const THEMES: Record<string, Theme> = { meadow: MEADOW, barren: BARREN, autumn: AUTUMN, snow: SNOW, lavender: LAVENDER, slate: SLATE, rift: RIFT };
