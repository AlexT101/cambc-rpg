import { Container, RenderTexture, Sprite, Texture } from 'pixi.js';
import { glowTexture } from '../fx/pixel';
import { hash, valueNoise } from '../noise';
import { Raster } from '../pixelart';
import { BLUE, GOLD, TERRA } from './amphitheatre';
import { GEM, IRON } from './apparatus';
import type { RoomContext } from './index';
import { fireTexture, FIRE_DEEP, FIRE_HOT, flicker, type FireLight } from './night';
import { CH, CW, EASEL, HEARTH, hearthFire, NORTH, OAK, pane, SNOW, SUN, WINDOW, type StudioArt } from './studio';
import { bake, castShadow, lightPiece, ROOF, roofLit, roofShafts, shafts, sunlit, surfaces, type Light, type Placed } from './studio-light';
import {
  armchair, books, candle, candleFlames, canvasBack, canvasFront, canvasStack, cat, CURTAINS, curtains, dressWorktable, fern, flatPiece, heart, hungPlant,
  LINEN, logBasket, monstera, plantStand, pot, pothosVines, readingLamp, shelf, sideTable, snakePlant, succulent, taboret, worktable,
  type Piece,
} from './studio-props';
import { packTextures } from '../sheet';

/**
 * The workshop's furnishings, plants and light (`studio.ts` paints the room, `studio-props.ts` the pieces,
 * `studio-light.ts` bakes the light). Laid out as a room lived in rather than a plan: the paint table under the
 * window with a monstera leaning into the light beside it, canvases stacked against the west wall, a fern on a stand
 * in the south-west corner; the cat asleep in the sun on the boards; a taboret by the easel; a shelf of books and
 * trailing pothos over the easel's sign, sketches pegged on a line beside it; a wing chair by the fire on a braided
 * rug, a lamp, books and tea on a side table at its elbow; candles and ivy on the mantel, logs and irons by the
 * hearth; a snake plant in the south-east corner; a spider plant and a fern hung from the beams at different heights.
 * Through the window the sun is low, snow drifts past, and the light comes in as a shaft from each pane.
 *
 * Alive in small ways, all eased or whole-pixel: hanging plants sway in the window's draught and their shadows sway
 * with them on the floor; dust turns where the sun catches it; the fire flickers and spits embers up the flue; the
 * candles and the lamp breathe; steam curls off the tea; the cat breathes and now and then flicks its tail, and
 * petted, wakes a moment and purrs; the loose curtain's hem stirs.
 */

/** The ambient at full share: a cool dusk, its blue near its green, so the warm lights read warm against it. */
const AMBIENT = [0.36, 0.35, 0.45];
const WARM = FIRE_DEEP.map((v, k) => (v + FIRE_HOT[k]) / 2), LAMP = [1, 0.84, 0.58], SKY_LIGHT = [0.96, 0.84, 0.86], BOUNCE = [1, 0.78, 0.5];
/** The north light's daylight from overhead: pale, a little warm with the sunset. */
const NORTH_LIGHT = [0.98, 0.93, 0.86];

/** The fire's place: the middle of its opening on the hearth. */
const FIRE = { x: (HEARTH.open[0] + HEARTH.open[1]) / 2, gy: NORTH.face + 3 };
/** The reading lamp's shade, where the light comes from. */
const LAMP_AT = { x: 361, gy: 205, z: 40 };
/** The candles on the mantel: their middles, their wax's height. */
const CANDLES = [{ x: 428, tall: 11 }, { x: 437, tall: 7 }];
const MANTEL_TOP = HEARTH.mantelZ[1] + 1;
/** Ease 0 to 1, held at either end. */
const smooth = (t: number) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

export interface Dressing {
  /** Moves the room's own pieces: the plants, the sun, the fire, the motes, the cat. */
  update(dt: number, time: number): void;
  /**
   * Light these over the dark, in art pixels: a rect, or a shape's silhouette (`tex`, white where lit), `a` how strongly
   * it lights itself; `cover` how much of the north light's shafts behind it it hides (the sign's, the canvases').
   */
  light(rects: { x: number; y: number; w: number; h: number; a: number; cover?: number; tex?: Texture }[]): void;
  /** Pet the cat: it wakes a moment, blinks, purrs, swishes its tail, and dozes off again. */
  pet(time: number): void;
}

/** Where the cat lies, in tiles: the entity to pet it by. */
export const CAT_TILES = { x: 6, y: 8, w: 2 };

interface Swaying { strips: { s: Sprite; light?: Sprite[]; shadow?: Sprite; x: number; y: number; k: number; sx?: number; sy?: number }[]; phase: number; amp: number; rate: number }

export function dressStudio(ctx: RoomContext, room: StudioArt, px: number): Dressing {
  const { ground, sorted, shadows, over } = ctx;
  const wall = new Container();
  ground.addChild(wall);
  const placed: Placed[] = [];

  /** A sprite of art pixels at art pixel (x, y). */
  const sprite = (t: Texture, x: number, y: number) => {
    const s = new Sprite(t);
    s.scale.set(px);
    s.position.set(x * px, y * px);
    return s;
  };
  /**
   * A piece standing on the ground row `gy`, its last row at screen row `foot` (so its foot is `gy - foot` high),
   * left edge `x0`; sorted there, lit where it stands unless `unlit`.
   */
  const put = (piece: Piece, x0: number, foot: number, gy: number, o: { unlit?: boolean; layer?: Container; shade?: [number, number, number] } = {}) => {
    const y0 = foot - (piece.r.h - 1), s = sprite(piece.r.texture(), x0, y0);
    s.zIndex = (gy + 0.01) * px;
    (o.layer ?? sorted).addChild(s);
    if (!o.unlit) placed.push({ piece, x0, y0, gy, rise: gy - foot });
    if (o.shade) {
      const [rx, ry, a] = o.shade, sh = new Sprite(glowTexture(rx, ry, 3, 1.1));
      sh.anchor.set(0.5); sh.scale.set(px); sh.tint = 0x2a1a10; sh.alpha = a;
      sh.position.set((x0 + piece.r.w / 2) * px, (gy - 1) * px);
      shadows.addChild(sh);
    }
    return s;
  };
  const flat = (r: Raster, round = true) => flatPiece(r, round);
  const hang = (r: Raster, x0: number, y0: number) => { const s = sprite(r.texture(), x0, y0); wall.addChild(s); return s; };

  // ------------------------------------------------ the west bay: the window, its table, the monstera, canvases
  const curtainFrames = packTextures([0, 1, 2].map(k => curtains(k).texture()));
  const curtainY = NORTH.face - (WINDOW.z1 + WINDOW.frame) - 4;
  const curtainSprite = sprite(curtainFrames[1], WINDOW.x0 - 12, curtainY);
  wall.addChild(curtainSprite);
  placed.push({ piece: flat(curtains(1), false), x0: WINDOW.x0 - 12, y0: curtainY, gy: NORTH.face + 2, rise: NORTH.face + 2 - (curtainY + CURTAINS.h - 1) });
  // Succulents on the sill, against the light.
  for (const [k, cx] of [[0, 117], [2, 134], [1, 186]] as const) put(flat(succulent(k)), cx - 6, NORTH.face + 5 - (40 + 1), NORTH.face + 5);
  const table = worktable();
  dressWorktable(table);
  put(table, 104, 169, 169, { shade: [50, 6, 0.3] });
  put(flat(monstera(3, 0.6)), 78, 178, 178, { shade: [14, 4, 0.35] });
  // A snake plant tucked into the south-east corner.
  put(flat(snakePlant(8)), 457, 286, 286, { shade: [9, 3, 0.35] });
  put(flat(canvasStack([
    { r: canvasBack(26, 36), x: 0, fwd: 0 },
    { r: canvasFront(20, 24, 31), x: 9, fwd: 3 },
    { r: canvasBack(14, 18), x: 21, fwd: 5 },
  ]), false), 87, 224, 224, { shade: [20, 4, 0.28] });
  // The fern on its stand in the south-west corner.
  const stand = plantStand(24);
  put(stand, 98, 286, 286, { shade: [12, 4, 0.3] });
  put(flat(fern(2, TERRA, 58)), 79, 286 - 24 - 5, 280);

  // ------------------------------------------------ the middle: the cat in the sun, the taboret, canvases, a snake plant
  const catFrames = packTextures([false, true].map(awake => [0, 1].map(b => [0, 1, 2].map(t => cat(b, t, awake).texture()))));
  const catPiece = flat(cat(0, 0));
  const catSprite = put(catPiece, 160, 226, 226, { shade: [16, 3, 0.22] });
  put(taboret(), 200, 197, 197, { shade: [12, 4, 0.25] });
  put(flat(snakePlant(4)), 308, 166, 166, { shade: [9, 3, 0.3] });
  put(flat(canvasStack([
    { r: canvasBack(30, 40), x: 6, fwd: 0 },
    { r: canvasFront(24, 30, 57), x: 0, fwd: 2 },
    { r: canvasBack(16, 20), x: 22, fwd: 5 },
  ]), false), 332, 160, 160, { shade: [22, 3, 0.25] });

  // ------------------------------------------------ the wall over the easel: a shelf, books, pothos, a line of sketches
  const SHELF = { x0: 208, w: 92, y: 35 };
  hang(shelf(SHELF.w), SHELF.x0, SHELF.y);
  {
    const shelfTop = SHELF.y - 1, row = new Raster(64, 18);
    books(row, 2, 17, 40, 5);
    hang(row, SHELF.x0 + 22, shelfTop - 17);
    const cactus = succulent(2);
    hang(cactus, SHELF.x0 + SHELF.w - 16, shelfTop - 15);
    const p = new Raster(14, 9);
    pot(p, 7, 8, 12, 8, TERRA, 2, { taper: 2 });
    hang(p, SHELF.x0 + 3, shelfTop - 8);
  }
  // Sketches pegged on a sagging line from the shelf's end to the post.
  {
    const x0 = SHELF.x0 + SHELF.w + 4, x1 = 386, w = x1 - x0 + 1, r = new Raster(w, 26), sag = 6, y0 = 2;
    const at = (x: number) => y0 + Math.round(sag * 4 * (x / (w - 1)) * (1 - x / (w - 1)));
    for (let x = 0; x < w; x++) r.set(x, at(x), LINEN[4]);
    const SKETCH = [[TERRA, BLUE], [GEM, GOLD], [BLUE, [0x5d6470]], [GOLD, TERRA]] as const;
    [0.16, 0.38, 0.62, 0.86].forEach((t, k) => {
      const cx = Math.round(t * (w - 1)), top = at(cx) + 1, sw = 10 + (k % 2), sh = 12 + ((k * 3) % 3);
      for (let v = 0; v < sh; v++) for (let u = 0; u < sw; u++) {
        const e = u === sw - 1 || v === sh - 1;
        const ink = !e && u > 1 && v > 2 && u < sw - 2 && v < sh - 2 && valueNoise(u / 2.5, v / 2.5, 40 + k * 7) > 0.6;
        r.set(cx - 4 + u, top + v, e ? LINEN[3] : ink ? SKETCH[k][(u + v) % 2 && SKETCH[k].length > 1 ? 1 : 0][2] : LINEN[0]);
      }
      // The peg.
      r.set(cx, top - 1, OAK[2]); r.set(cx, top, OAK[3]); r.set(cx + 1, top - 1, OAK[3]);
    });
    hang(r, x0, 26);
  }

  // ------------------------------------------------ the east bay: armchair, side table, lamp, the mantel, logs
  put(armchair(), 377, 205, 205, { shade: [26, 6, 0.36] });
  put(sideTable(), 346, 214, 214, { shade: [12, 4, 0.3] });
  const lampArt = readingLamp();
  put(flat(lampArt.r, false), LAMP_AT.x - 8, LAMP_AT.gy - 28, 214.5, { unlit: true });
  put(logBasket(), 466, 196, 196, { shade: [12, 4, 0.3] });
  // A stand of fire irons on the hearth's east side.
  {
    const r = new Raster(9, 24);
    for (let y = 2; y < 22; y++) r.set(4, y, IRON[2]);
    for (let x = 1; x < 8; x++) { r.set(x, 22, IRON[2]); r.set(x, 23, IRON[3]); }
    for (let x = 2; x < 7; x++) r.set(x, 3, IRON[1]);
    for (const [x, len, head] of [[2, 15, 0], [6, 13, 1]] as const) {
      for (let y = 4; y < 4 + len; y++) r.set(x, y, IRON[1]);
      if (head) for (let y = 4 + len; y < 8 + len; y++) { r.set(x - 1, y, IRON[3]); r.set(x, y, IRON[2]); r.set(x + 1, y, IRON[3]); }
      else { r.set(x, 4 + len, IRON[3]); r.set(x + 1, 3 + len, IRON[3]); }
    }
    put(flat(r, false), 480, 158, 158);
  }
  // On the mantel: two candles, ivy trailing from a pot over the edge.
  const candleSprites = CANDLES.map(c => {
    const art = candle(c.tall);
    for (let y = 0; y < 3; y++) art.r.set(3, y, -1, 0);
    const s = put(flat(art.r, false), c.x - 3, NORTH.face + 3 - MANTEL_TOP, NORTH.face + 3);
    return { c, top: NORTH.face + 3 - MANTEL_TOP - (art.r.h - 1), s };
  });
  {
    const p = new Raster(12, 9);
    pot(p, 6, 8, 11, 8, OAK, 1, { taper: 2 });
    put(flat(p, false), 446, NORTH.face + 3 - MANTEL_TOP, NORTH.face + 3);
  }

  // ------------------------------------------------ hanging plants: in the window's sun, over the post, and trailing
  const swaying: Swaying[] = [];
  /** A swaying piece cut into rows, each moved a whole pixel at a time, more the further from where it hangs. */
  const sway = (r: Raster, x0: number, y0: number, gy: number, layer: Container, amp: number, phase: number, lit: boolean) => {
    const rows = 2, sw: Swaying = { strips: [], phase, amp, rate: 0.55 + hash(phase, 1, 3) * 0.2 };
    for (let sy = 0; sy < r.h; sy += rows) {
      const strip = new Raster(r.w, Math.min(rows, r.h - sy));
      let any = false;
      for (let v = 0; v < strip.h; v++) for (let u = 0; u < r.w; u++) {
        const k = (sy + v) * r.w + u;
        if (r.alpha[k]) { strip.set(u, v, r.rgb[k], r.alpha[k]); any = true; }
      }
      if (!any) continue;
      const s = sprite(strip.texture(), x0, y0 + sy);
      s.zIndex = gy * px;
      layer.addChild(s);
      sw.strips.push({ s, x: x0, y: y0 + sy, k: (sy / r.h) ** 1.3 });
      if (lit) (sw.strips[sw.strips.length - 1] as Swaying['strips'][number] & { raster: Raster }).raster = strip;
    }
    swaying.push(sw);
    return sw;
  };
  const hungAt = (kind: 'spider' | 'fern' | 'pothos', seed: number, drop: number, ringX: number, rim: number, gy: number, amp: number) => {
    const h = hungPlant(kind, seed, drop), x0 = ringX - h.ring, y0 = rim - drop - 1;
    // The cord up out of sight, to a hook in the ceiling we don't see.
    const cord = new Raster(1, y0 + 1);
    for (let y = 0; y <= y0; y++) cord.set(0, y, y % 4 === 3 ? IRON[3] : IRON[2]);
    const c = sprite(cord.texture(), ringX, 0);
    c.zIndex = gy * px;
    sorted.addChild(c);
    return { sw: sway(h.r, x0, y0, gy, sorted, amp, seed * 1.7, true), x0, y0, gy, r: h.r };
  };
  const hungPlants = [
    hungAt('spider', 3, 22, 170, 112, 192, 1.6),
    hungAt('fern', 5, 26, 392, 104, 240, 1.2),
  ];
  // Pothos trailing from the shelf's pot over the wall, and ivy over the mantel's edge.
  sway(pothosVines(7, 5, 40, 7), SHELF.x0 + 1, SHELF.y - 6, NORTH.face, wall, 1, 2.2, false);
  sway(pothosVines(9, 3, 18, 4), 440, NORTH.face + 3 - MANTEL_TOP - 4, NORTH.face + 3, sorted, 0.8, 4.1, false);

  // ------------------------------------------------ the fire and the lamp's and candles' flames
  const fireFrames = hearthFire(8), fireTex = packTextures(fireFrames.map(f => f.texture()));
  const fireX = HEARTH.open[0], fireY = NORTH.face - fireFrames[0].h;
  const fireSprite = sprite(fireTex[0], fireX, fireY);
  ground.addChild(fireSprite);
  const flameTex = packTextures(candleFlames().map(r => r.texture()));
  const flames = candleSprites.map(({ c, top }) => {
    const s = sprite(flameTex[0], c.x - 1, top - 1);
    s.zIndex = (NORTH.face + 3.02) * px;
    sorted.addChild(s);
    return s;
  });

  // ------------------------------------------------ light
  const lights: Light[] = [
    { x: FIRE.x, gy: FIRE.gy, z: 8, power: 1.3, half: 42, reach: 240, color: WARM },
    { ...LAMP_AT, power: 0.9, half: 30, reach: 160, color: LAMP },
    ...CANDLES.map(c => ({ x: c.x, gy: NORTH.face + 3, z: MANTEL_TOP + c.tall + 2, power: 0.3, half: 12, reach: 60, color: WARM })),
    ...[122, 148, 174].map(x => ({ x, gy: NORTH.face + 4, z: 80, power: 0.24, half: 34, reach: 150, color: SKY_LIGHT })),
    // The sun's patch on the floor throws warm light back up round it.
    { x: 190, gy: 236, z: 4, power: 0.45, half: 46, reach: 190, color: BOUNCE },
    // The north light: daylight from the glazing overhead, soft over the whole room, and the bounce off its patch.
    ...[170, 290, 410].map(x => ({ x, gy: 225, z: 160, power: 0.1, half: 130, reach: 380, color: NORTH_LIGHT })),
    { x: 352, gy: 271, z: 4, power: 0.16, half: 50, reach: 170, color: NORTH_LIGHT },
  ];
  const surf = surfaces(room, placed), baked = bake(surf, lights);
  // Lit at their feet: the player walks right up to the worktable, the easel and the shelves, and is lit as the floor
  // it stands on, not as their faces behind it. Drawn after the room's update, once every piece stands where it's
  // drawn and `light` has its rects: the light map lights the easel's canvases where they are and cuts what stands in
  // front of the player out of its light, as they stand now.
  const night = ctx.light({
    ambient: baked.ambient, wash: baked.wash, px, color: AMBIENT,
    frame: () => {
      // The north light's shafts behind the easel, cut where its sign and canvases stand now.
      ctx.renderer.render({ container: behindScene, target: behindRT, clear: true });
      // The player's shadow runs from the fire and the lamp, and from the sun where it stands in it.
      const bodies = ctx.fighters();
      const sources: FireLight[] = [
        { gx: FIRE.x * px, gy: FIRE.gy * px, power: 0.9 * fl, flick: fl },
        { gx: LAMP_AT.x * px, gy: LAMP_AT.gy * px, power: 0.5, flick: 1 },
      ];
      for (const b of bodies) {
        const bx = b.x / px, by = b.y / px;
        if (sunlit(bx, by, 2)) sources.push({ gx: (bx - SUN.sx * 40) * px, gy: (by - SUN.sy * 40) * px, power: 2.2, flick: 1 });
      }
      return { bodies, fires: sources };
    },
  });

  // A swaying plant takes its own light with it: its rows' light replaces what was under them in the light map. No
  // two rows overlap (a plant's are a row pair each, the plants far apart), so every row's cut goes in before any
  // row's light, and they draw in a batch or two rather than two a row.
  const white = (r: Raster) => { const o = new Raster(r.w, r.h); for (let i = 0; i < r.w * r.h; i++) if (r.alpha[i]) o.rgb[i] = 0xffffff, o.alpha[i] = 255; return o; };
  const rowLight: { st: Swaying['strips'][number]; tex: Texture }[] = [];
  for (const p of hungPlants) {
    const lit = lightPiece({ piece: flat(p.r), x0: p.x0, y0: p.y0, gy: p.gy, rise: p.gy - (p.y0 + p.r.h - 1) }, lights, AMBIENT);
    for (const st of p.sw.strips) {
      const raster = (st as typeof st & { raster: Raster }).raster, sy = st.y - p.y0, lr = new Raster(raster.w, raster.h);
      for (let v = 0; v < raster.h; v++) for (let u = 0; u < raster.w; u++) { const k = (sy + v) * lit.w + u; if (lit.alpha[k]) lr.set(u, v, lit.rgb[k]); }
      const erase = night.lamp(white(raster).texture()).pool;
      erase.blendMode = 'erase';
      erase.anchor.set(0); erase.position.set(st.x, st.y);
      st.light = [erase];
      rowLight.push({ st, tex: lr.texture() });
    }
  }
  for (const { st, tex } of rowLight) {
    const add = night.lamp(tex).pool;
    add.anchor.set(0); add.position.set(st.x, st.y);
    st.light!.push(add);
  }

  // The sun: its pool, less wherever a hanging plant's leaves cast a shadow into it.
  const sunRT = RenderTexture.create({ width: CW, height: CH, scaleMode: 'nearest' }), sunScene = new Container();
  const sunTex = Texture.from(baked.sun);
  sunTex.source.scaleMode = 'nearest';
  sunScene.addChild(new Sprite(sunTex));
  for (const p of hungPlants) for (const st of p.sw.strips) {
    const raster = (st as typeof st & { raster: Raster }).raster;
    const cast = castShadow({ piece: flat(raster), x0: st.x, y0: st.y, gy: p.gy, rise: p.gy - (st.y + raster.h - 1) });
    if (!cast) continue;
    const sh = new Sprite(cast.r.texture());
    sh.blendMode = 'erase';
    sh.alpha = 0.7;
    sh.position.set(cast.x0, cast.y0);
    sunScene.addChild(sh);
    st.shadow = sh; st.sx = cast.x0; st.sy = cast.y0;
  }
  const sunLight = night.lamp(sunRT);
  sunLight.pool.anchor.set(0);
  sunLight.pool.position.set(0, 0);
  // The north light's patch.
  const roofTex = Texture.from(baked.roof);
  roofTex.source.scaleMode = 'nearest';
  const roofLight = night.lamp(roofTex);
  roofLight.pool.anchor.set(0);
  roofLight.pool.position.set(0, 0);

  // The fire, the lamp and the candles light themselves over the dark and pool light that flickers.
  const fireLamp = night.lamp(fireTexture(64, 34), fireTex[0]);
  fireLamp.pool.position.set(FIRE.x, FIRE.gy + 14);
  fireLamp.core!.anchor.set(0); fireLamp.core!.position.set(fireX, fireY);
  const shade = new Raster(lampArt.r.w, lampArt.r.h);
  for (const g of lampArt.glow) shade.set(g.x, g.y, 0xffffff);
  const lampLamp = night.lamp(fireTexture(40, 26), shade.texture());
  lampLamp.pool.position.set(LAMP_AT.x, LAMP_AT.gy + 6);
  lampLamp.core!.anchor.set(0); lampLamp.core!.position.set(LAMP_AT.x - 8, LAMP_AT.gy - 28 - (lampArt.r.h - 1));
  const candleLamps = candleSprites.map(({ c, top }) => {
    const l = night.lamp(fireTexture(16, 10), flameTex[0]);
    l.pool.position.set(c.x, top + 2);
    l.core!.anchor.set(0); l.core!.position.set(c.x - 1, top - 1);
    return l;
  });
  // What the easel shows lights itself: rectangles of white laid into the light map each frame.
  const rects: Sprite[] = [];

  // The sun in the air: the shafts, a warm bloom where it lands, motes turning in it.
  const texOf = (c: HTMLCanvasElement) => { const t = Texture.from(c); t.source.scaleMode = 'nearest'; return t; };
  const beams = shafts().map(c => {
    const s = sprite(texOf(c.canvas), c.x, c.y);
    s.blendMode = 'add';
    return s;
  });
  const bloom = new Sprite(sunRT);
  bloom.scale.set(px);
  bloom.blendMode = 'add';
  bloom.alpha = 0.16;
  // The north light's shafts: what passes behind the easel is cut where its sign and canvases stand, each frame.
  const roofBeams = roofShafts(surf, EASEL.feet).map(({ back, front }) => {
    const b = new Sprite(texOf(back.canvas)), f = sprite(texOf(front.canvas), front.x, front.y);
    b.position.set(back.x, back.y);
    f.blendMode = 'add';
    return { back: b, front: f };
  });
  const behindRT = RenderTexture.create({ width: CW, height: CH, scaleMode: 'nearest' }), behindScene = new Container(), covers = new Container();
  behindScene.addChild(...roofBeams.map(r => r.back), covers);
  const behind = new Sprite(behindRT);
  behind.scale.set(px);
  behind.blendMode = 'add';
  // Render groups, the dust and the steam off the tea, last in `over` as each puff of steam is when it's added: they
  // come and go, rebuilding only their own draw order, not the room's.
  const air = new Container({ isRenderGroup: true }), steamLayer = new Container({ isRenderGroup: true });
  // Over the dark, under the spells: the sun's bloom and shafts and the dust in them; the steam over the spells.
  for (const c of [bloom, ...beams, behind, ...roofBeams.map(r => r.front), air]) over.addChildAt(c, over.getChildIndex(night.effects));
  over.addChild(steamLayer);

  const dot = (c: number) => { const r = new Raster(1, 1); r.set(0, 0, c); return r.texture(); };
  const moteTex = dot(0xfff1d0);
  /** Dust in the air: where the sun is, it shows. */
  const motes = Array.from({ length: 34 }, () => {
    const s = new Sprite(moteTex);
    s.scale.set(px); s.blendMode = 'add'; s.alpha = 0;
    air.addChild(s);
    return { s, x: 0, gy: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0, a: 0 };
  });
  /** How brightly the sun shows a mote at a point: in full in the window's light, less in the north light's. */
  const moteLit = (x: number, gy: number, z: number) => (z <= 1 ? 0 : sunlit(x, gy, z) ? 1 : roofLit(x, gy, z) ? 0.6 : 0);
  const spawnMote = (m: (typeof motes)[number], age = 0) => {
    // A few turn in the north light's shafts: up the sun's line from somewhere in its patch.
    if (Math.random() < 0.3) {
      const [a, b] = ROOF.bays[Math.floor(Math.random() * ROOF.bays.length)];
      const z = 6 + Math.random() * 90, x = a + Math.random() * (b - a) - SUN.sx * z, gy = ROOF.y0 + Math.random() * (ROOF.y1 - ROOF.y0) - SUN.sy * z;
      if (roofLit(x, gy, z)) {
        Object.assign(m, { x, gy, z, vx: (Math.random() - 0.5) * 2.4, vy: (Math.random() - 0.5) * 1.6, vz: (Math.random() - 0.4) * 1.6, age, life: 7 + Math.random() * 8 });
        return;
      }
    }
    for (let tries = 0; tries < 20; tries++) {
      const u = WINDOW.x0 + Math.random() * (WINDOW.x1 - WINDOW.x0), v = WINDOW.z0 + Math.random() * (WINDOW.z1 - WINDOW.z0), s = 4 + Math.random() * 100;
      const x = u + SUN.sx * s, gy = NORTH.face + SUN.sy * s, z = v - s;
      if (z < 3 || !sunlit(x, gy, z)) continue;
      Object.assign(m, { x, gy, z, vx: (Math.random() - 0.5) * 2.4, vy: (Math.random() - 0.5) * 1.6, vz: (Math.random() - 0.4) * 1.6, age, life: 7 + Math.random() * 8 });
      return;
    }
  };
  for (const m of motes) spawnMote(m, Math.random() * 6);

  /** Snow drifting past the window, outside: only seen through the glass. */
  const snowTex = [dot(SNOW[0]), dot(0xffffff)];
  const snow = Array.from({ length: 30 }, (_, k) => {
    const s = sprite(snowTex[k % 2], 0, 0), a = k % 3 ? 0.75 : 0.95;
    s.alpha = a;
    ground.addChildAt(s, ground.getChildIndex(wall));
    return { s, a, x: WINDOW.x0 + Math.random() * (WINDOW.x1 - WINDOW.x0), y: NORTH.face - WINDOW.z1 + Math.random() * (WINDOW.z1 - WINDOW.z0), v: 5 + Math.random() * 7 + (k % 5 === 0 ? 6 : 0), ph: Math.random() * 6 };
  });

  /** Embers up the flue, wisps off the tea. */
  const emberTex = [dot(0xffd27a), dot(0xff9a3c)];
  const embers: { s: Sprite; x: number; y: number; vx: number; vy: number; age: number; life: number }[] = [];
  const steamTex = dot(0xfff6e6);
  const steam: { s: Sprite; x: number; y: number; age: number; life: number; ph: number }[] = [];
  const CUP = { x: 346 + 19, y: 214 - 27 - 9 };
  let nextEmber = 0, nextSteam = 0;

  /** The cat: breathing slow, and now and then a flick of its tail; when petted, awake a moment. */
  let flickAt = 6 + Math.random() * 6, pettedAt = -1e9;
  const PET = 4.2;
  const heartTex = heart().texture();
  const hearts: { s: Sprite; x: number; y: number; at: number; sway: number }[] = [];
  const CAT_HEAD = { x: 160 + 8, y: 226 - 17 };
  /** The fire's flicker this frame, for the shadows it throws. */
  let fl = 1;

  return {
    pet(time) {
      // Petted again while awake, it keeps purring without the hearts starting over all at once.
      const fresh = time - pettedAt > PET - 1;
      pettedAt = fresh ? time : time - 0.4;
      if (!fresh) return;
      for (let k = 0; k < 3; k++) {
        const s = sprite(heartTex, 0, 0);
        s.alpha = 0;
        night.effects.addChild(s);
        hearts.push({ s, x: CAT_HEAD.x - 3 + (k - 1) * 6, y: CAT_HEAD.y - 3 - (k % 2) * 2, at: time + 0.35 + k * 0.45, sway: k * 2.1 });
      }
    },
    light(list) {
      while (rects.length < list.length) {
        // Faces, not floor: the player standing north of the easel isn't lit as the canvas.
        rects.push(night.face(Texture.WHITE));
      }
      while (covers.children.length < list.length) {
        const c = new Sprite(Texture.WHITE);
        c.blendMode = 'erase';
        covers.addChild(c);
      }
      rects.forEach((s, i) => {
        const r = list[i], c = covers.children[i] as Sprite;
        s.visible = c.visible = !!r;
        if (!r) return;
        const t = r.tex ?? Texture.WHITE;
        s.texture = c.texture = t;
        s.position.set(r.x, r.y); c.position.set(r.x, r.y);
        s.scale.set(r.w / t.width, r.h / t.height); c.scale.copyFrom(s.scale);
        s.alpha = r.a;
        c.alpha = r.cover ?? 1;
      });
    },
    update(dt, time) {
      // The draught through the window: a slow swell, never the same twice.
      const draught = 0.6 + 0.4 * valueNoise(time * 0.23, 3, 11);
      for (const sw of swaying) {
        for (const st of sw.strips) {
          const off = Math.round(st.k * sw.amp * draught * (Math.sin(time * sw.rate + sw.phase + st.k * 0.8) + 0.35 * Math.sin(time * sw.rate * 2.3 + sw.phase * 2)));
          st.s.position.x = (st.x + off) * px;
          if (st.light) for (const l of st.light) l.position.x = st.x + off;
          if (st.shadow) st.shadow.position.x = st.sx! + off;
        }
      }
      // The sun, its shadows, and how strongly it shines: thin cloud passing far off.
      ctx.renderer.render({ container: sunScene, target: sunRT, clear: true });
      const sky = 0.86 + 0.14 * valueNoise(time * 0.11, 7, 12);
      sunLight.pool.alpha = sky;
      bloom.alpha = 0.16 * sky;
      // Each shaft brightens and dims on its own, as haze drifts through it.
      beams.forEach((b, k) => { b.alpha = 0.3 * sky * (0.7 + 0.45 * valueNoise(time * 0.19, k * 5.3, 14)); });
      roofLight.pool.alpha = sky;
      roofBeams.forEach((r, k) => { r.back.alpha = r.front.alpha = ROOF.shaft * sky * (0.7 + 0.45 * valueNoise(time * 0.17, k * 4.1 + 30, 14)); });
      for (const m of motes) {
        m.age += dt;
        if (m.age >= m.life) { spawnMote(m); continue; }
        const w = valueNoise(time * 0.3, m.life * 13, 13) - 0.5;
        m.x += (m.vx + w * 1.5) * dt; m.gy += m.vy * dt; m.z += (m.vz + Math.sin(time * 0.7 + m.life) * 0.6) * dt;
        const lit = moteLit(m.x, m.gy, m.z);
        m.a += (lit - m.a) * Math.min(1, dt * 3);
        const fade = Math.min(1, m.age / 1.2, (m.life - m.age) / 1.2);
        m.s.position.set(Math.round(m.x) * px, Math.round(m.gy - m.z) * px);
        m.s.alpha = m.a * fade * (0.35 + 0.3 * (0.5 + 0.5 * Math.sin(time * 1.9 + m.life * 7)));
      }
      for (const f of snow) {
        f.y += f.v * dt;
        if (f.y >= NORTH.face - WINDOW.z0) { f.y = NORTH.face - WINDOW.z1 - Math.random() * 6; f.x = WINDOW.x0 + Math.random() * (WINDOW.x1 - WINDOW.x0); }
        const x = Math.round(f.x + Math.sin(time * 0.8 + f.ph) * 2), y = Math.round(f.y);
        // Hidden by its alpha off the glass, as toggling `visible` rebuilds the room's draw order.
        f.s.alpha = pane(x, NORTH.face - y) ? f.a : 0;
        f.s.position.set(x * px, y * px);
      }

      // The fire and its light.
      fl = flicker(time, 1);
      fireSprite.texture = fireLamp.core!.texture = fireTex[Math.floor(time * 9) % fireTex.length];
      fireLamp.pool.alpha = 0.42 * fl;
      lampLamp.pool.alpha = 0.34 * (0.97 + 0.03 * Math.sin(time * 1.3));
      candleLamps.forEach((l, k) => {
        const f = flicker(time * 1.4, 7 + k);
        l.pool.alpha = 0.4 * f;
        const tex = flameTex[f > 1.06 ? 1 : f < 0.94 ? 2 : 0];
        flames[k].texture = l.core!.texture = tex;
      });
      if (time >= nextEmber) {
        nextEmber = time + 0.18 + Math.random() * 0.7;
        const s = sprite(emberTex[Math.random() < 0.5 ? 0 : 1], 0, 0);
        s.blendMode = 'add';
        night.effects.addChild(s);
        embers.push({ s, x: HEARTH.open[0] + 6 + Math.random() * 20, y: NORTH.face - 4, vx: (Math.random() - 0.5) * 6, vy: -12 - Math.random() * 14, age: 0, life: 0.7 + Math.random() * 0.9 });
      }
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.age += dt;
        e.x += (e.vx + Math.sin(time * 6 + i) * 4) * dt; e.y += e.vy * dt;
        // Up the flue: gone into the dark under the arch's crown.
        if (e.age >= e.life || e.y < NORTH.face - HEARTH.openZ + 3) { e.s.destroy(); embers.splice(i, 1); continue; }
        e.s.position.set(Math.round(e.x) * px, Math.round(e.y) * px);
        e.s.alpha = 1 - (e.age / e.life) ** 2;
      }
      if (time >= nextSteam) {
        nextSteam = time + 0.35 + Math.random() * 0.4;
        const s = sprite(steamTex, 0, 0);
        steamLayer.addChild(s);
        steam.push({ s, x: CUP.x + Math.random() * 3, y: CUP.y, age: 0, life: 2.4 + Math.random(), ph: Math.random() * 6 });
      }
      for (let i = steam.length - 1; i >= 0; i--) {
        const p = steam[i];
        p.age += dt;
        if (p.age >= p.life) { p.s.destroy(); steam.splice(i, 1); continue; }
        const t = p.age / p.life;
        p.s.position.set(Math.round(p.x + Math.sin(p.age * 2.2 + p.ph) * (1 + t * 3)) * px, Math.round(p.y - p.age * 6) * px);
        p.s.alpha = 0.32 * Math.sin(Math.PI * t);
      }

      // The cat: a breath every three and a half seconds; a tail flick now and then. Petted, it opens its eyes,
      // blinks slow once, purrs (its flank fluttering a pixel), swishes its tail twice and dozes off again.
      const pet = time - pettedAt, petting = pet < PET;
      let breath = Math.sin((time / 3.4) * Math.PI * 2) > 0.1 ? 1 : 0;
      let tail = 0;
      const since = time - flickAt;
      if (since > 0) {
        tail = since < 0.12 ? 1 : since < 0.42 ? 2 : since < 0.56 ? 1 : 0;
        if (since > 0.6) flickAt = time + 5 + Math.random() * 9;
      }
      let awake = false;
      if (petting) {
        awake = pet > 0.18 && !(pet > 1.5 && pet < 1.85) && pet < 3.1;
        if (pet > 0.3 && pet < 3.6) breath = Math.floor(pet / 0.16) % 2;
        const swish = pet - 0.5;
        if (swish > 0 && swish < 1.6) { const u = swish % 0.8; tail = u < 0.15 ? 1 : u < 0.5 ? 2 : u < 0.65 ? 1 : 0; }
      }
      catSprite.texture = catFrames[awake ? 1 : 0][breath][tail];
      for (let i = hearts.length - 1; i >= 0; i--) {
        const h = hearts[i], u = (time - h.at) / 1.8;
        if (u < 0) { h.s.alpha = 0; continue; }
        if (u >= 1) { h.s.destroy(); hearts.splice(i, 1); continue; }
        h.s.position.set(Math.round(h.x + Math.sin(u * 5 + h.sway) * 1.5) * px, Math.round(h.y - 18 * smooth(u)) * px);
        h.s.alpha = smooth(u / 0.15) * (1 - smooth((u - 0.6) / 0.4));
      }
      // The loose curtain's hem in the draught.
      curtainSprite.texture = curtainFrames[Math.max(0, Math.min(2, Math.round(1 + (draught - 0.6) * 4 * Math.sin(time * 0.5))))];
    },
  };
}

