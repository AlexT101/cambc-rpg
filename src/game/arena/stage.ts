import { Container, Graphics, Sprite, Texture, type TextureSource } from 'pixi.js';
import type { Atlases } from '../atlas';
import { Body } from '../breath';
import { FOOT_OFFSET, footSize, footTexture } from '../fx/pixel';
import { B, Foliage } from '../foliage';
import { bakeGround } from '../ground';
import { LandMask } from '../landmask';
import { canvasTexture } from '../pixelart';
import { STAGE } from '../rooms/pit';
import { buildCliffs, buildWalls, buildWallShadows } from '../terrain';
import { MEADOW, THEMES, type Theme } from '../themes';
import { Tile, World } from '../world';
import type { Moment, Side } from './types';
import { sheetUrl } from '../../visualiser';

/**
 * A fight's set on the pit's floor: the map window it was fought in, built as the islands are (the visualiser's ground
 * baker, its walls, bushes and cliffs into the holes), in the map's theme drained of most of its colour, so it reads
 * as staged, not as the world outside. Its altars, spawns and camps stand where they stood.
 */

/** Tiles of plain ground round the window, so the coast's smoothing never rounds the set's edges; cut off by a mask. */
const PAD = 2;
/** How much colour the set keeps, and how bright it is. */
const KEEP = 0.3, BRIGHT = 0.9;
const TEAM = { blue: 0x6fa8ff, red: 0xff8a85 };

const luma = (c: number) => 0.3 * ((c >> 16) & 255) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255);
/** A colour drained toward its grey. */
export function drain(c: number, keep = KEEP, bright = BRIGHT): number {
  const l = luma(c), ch = (s: number) => Math.max(0, Math.min(255, Math.round((l + (((c >> s) & 255) - l) * keep) * bright)));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function drainTheme(t: Theme): Theme {
  const p = t.palette;
  const palette = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === 'number' ? drain(v) : v])) as Theme['palette'];
  return { palette, bushTintMin: drain(t.bushTintMin), bushTintMax: drain(t.bushTintMax), bushBase: drain(t.bushBase) };
}

function drainCanvas(c: HTMLCanvasElement, keep = KEEP, bright = BRIGHT) {
  const g = c.getContext('2d', { willReadFrequently: true })!, img = g.getImageData(0, 0, c.width, c.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, Math.round((l + (d[i + k] - l) * keep) * bright)));
  }
  g.putImageData(img, 0, 0);
}

/** Atlas sources drained once, for the walls' sprites. */
const drained = new Map<TextureSource, TextureSource>();
function drainSource(src: TextureSource): TextureSource {
  let out = drained.get(src);
  if (out) return out;
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d')!.drawImage(src.resource as CanvasImageSource, 0, 0, c.width, c.height);
  drainCanvas(c, 0.4, 0.95);
  out = canvasTexture(c).source;
  drained.set(src, out);
  return out;
}
function drainSprites(c: Container) {
  for (const ch of c.children) {
    if (ch instanceof Sprite && ch.texture.source.resource) {
      const w = ch.width, h = ch.height;
      ch.texture = new Texture({ source: drainSource(ch.texture.source), frame: ch.texture.frame.clone() });
      ch.width = w; ch.height = h;
    } else if (ch instanceof Container) drainSprites(ch);
  }
}

/** A camp's sprite, by the extract's name for it. */
export const CAMP_SPRITE: Record<string, string> = {
  wolf: 'wolf', elk: 'elk', golem: 'golem-sprite', monolith: 'monolith', 'gem cluster': 'gem-cluster', 'gold cluster': 'gold-cluster',
};
export const campSprite = (type: string) => CAMP_SPRITE[type.toLowerCase()] ?? CAMP_SPRITE[type.toLowerCase().split(' ')[0]] ?? 'wolf';

export interface StagedCamp { id: number; sprite: string; tile: { x: number; y: number }; hp: number; maxHp: number; body: Body; shadow: Sprite }

export interface StageSet {
  moment: Moment;
  /** Under the shadows: the ground, its cliffs into the holes, the walls' shade, the spawns. */
  ground: Container;
  /** Sorted with the room's bodies: walls, bush blades, altars, camps; positioned in the room already. */
  sorted: Container[];
  /** Foot shadows of what stands on the set. */
  shadows: Container;
  foliage: Foliage;
  camps: StagedCamp[];
  /** A map tile's room tile, or null outside the window. */
  tile(t: [number, number]): { x: number; y: number } | null;
  /** Whether a room point (tiles, as effects place themselves) is over the window. */
  onSet(p: { x: number; y: number }): boolean;
  destroy(): void;
}

let shrubs: Promise<ImageBitmap> | null = null;

/** Builds a moment's set; the ground's bake runs in a worker, so it resolves a frame or two later. */
export async function buildStage(moment: Moment, atlases: Atlases): Promise<StageSet> {
  shrubs ??= fetch(sheetUrl('shrubs')).then(r => r.blob()).then(b => createImageBitmap(b));
  const { x0, y0, w: mw, h: mh } = moment.window;
  const ww = STAGE.w + 2 * PAD, wh = STAGE.h + 2 * PAD;
  // A window smaller than the frame sits in its middle.
  const cx = PAD + Math.floor((STAGE.w - Math.min(STAGE.w, mw)) / 2), cy = PAD + Math.floor((STAGE.h - Math.min(STAGE.h, mh)) / 2);
  const local = ([mx, my]: [number, number]) => ({ x: cx + mx - x0, y: cy + (mh - 1) - (my - y0) });
  const inWindow = (p: { x: number; y: number }) => p.x >= cx && p.y >= cy && p.x < cx + Math.min(STAGE.w, mw) && p.y < cy + Math.min(STAGE.h, mh);
  // The set's world, in its own tiles, and where its corner lands in the room's.
  const OX = STAGE.x - PAD, OY = STAGE.y - PAD;
  // Its noise from the map's own coordinates, so a window's ground is the same wherever it comes up.
  const world = new World(ww, wh, { x: cx - x0, y: cy - y0 });
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) world.set(x, y, Tile.Ground);
  // Inside the frame but outside a small window: nothing.
  for (let y = PAD; y < PAD + STAGE.h; y++) for (let x = PAD; x < PAD + STAGE.w; x++) if (!inWindow({ x, y })) world.set(x, y, Tile.Void);
  const put = (ts: [number, number][], t: Tile) => { for (const p of ts ?? []) { const l = local(p); if (inWindow(l)) world.set(l.x, l.y, t); } };
  put(moment.holes, Tile.Void);
  put(moment.walls, Tile.Wall);
  put(moment.bushes, Tile.Bush);
  const theme = drainTheme(THEMES[moment.theme?.toLowerCase()] ?? MEADOW);
  world.islands.push({ name: 'stage', theme, x0: 0, y0: 0, width: ww, height: wh, area: { x0: 0, y0: 0, width: ww, height: wh } });

  const land = new LandMask(world);
  const [baked, shrubImage] = await Promise.all([bakeGround(world, land, world.islands[0], 100), shrubs]);
  const canvas = baked.image as HTMLCanvasElement;
  drainCanvas(canvas, 0.75, 0.96);

  const ground = new Container(), shadows = new Container();
  ground.position.set(OX * B, OY * B);
  shadows.position.set(OX * B, OY * B);
  const g = new Sprite(canvasTexture(canvas));
  g.scale.set(B / baked.texelsPerTile);
  // The window only: the padding and the coast round it are cut off.
  const win = { x: cx * B, y: cy * B, w: Math.min(STAGE.w, mw) * B, h: Math.min(STAGE.h, mh) * B };
  const mask = new Graphics().rect(win.x, win.y, win.w, win.h).fill(0xffffff);
  const inner = new Container(), cliffs = buildCliffs(world, land), wallShadows = buildWallShadows(world);
  inner.addChild(cliffs, g, wallShadows);
  // The textures the set painted for itself, given back with it (not the atlases' its decals, walls and camps draw
  // from, nor the foot shadows' shared ones). The wall shadows give theirs back as they are destroyed with the ground.
  const owned: Texture[] = [g.texture];
  const own = (c: Container) => { if (c instanceof Sprite) owned.push(c.texture); for (const ch of c.children) own(ch); };
  own(cliffs);
  // The spawns' decals, in their team's colour.
  const decal = atlases.sprite('tiles', 'decal-spawntile');
  for (const s of moment.spawns ?? []) for (const p of s.tiles) {
    const l = local(p);
    if (!inWindow(l)) continue;
    const d = new Sprite(decal.texture);
    d.anchor.set(decal.anchorX / decal.width, decal.anchorY / decal.height);
    d.scale.set(B / 25);
    d.tint = TEAM[s.side as Side] ?? 0xffffff;
    d.alpha = 0.8;
    d.position.set((l.x + 0.5) * B, (l.y + 0.5) * B);
    inner.addChild(d);
  }
  inner.mask = mask;
  ground.addChild(mask, inner);

  // Walls and bushes, built into holders and handed to the room's sorted layer, moved into its tiles.
  const walls = new Container(), blades = new Container();
  buildWalls(world, atlases, w => walls.addChild(w));
  drainSprites(walls);
  const foliage = new Foliage(world, atlases, shrubImage, blades, 3 + (x0 * 31 + y0) % 97);
  // Its blades' sheet is the set's own too.
  const sheets = new Set(foliage.blades.map(b => b.sprite.texture.source));
  const sorted: Container[] = [];
  const adopt = (c: Container) => {
    for (const ch of [...c.children]) {
      const p = ch.position, wx = p.x / B, wy = p.y / B;
      // Only what stands in the window.
      if (wx < cx || wy < cy - 0.01 || wx > cx + win.w / B || wy > cy + win.h / B + 0.01) { ch.destroy(); continue; }
      ch.position.set(p.x + OX * B, p.y + OY * B);
      ch.zIndex += OY * B;
      c.removeChild(ch);
      sorted.push(ch as Container);
    }
    c.destroy();
  };
  adopt(walls);
  for (const b of foliage.blades) { b.x += OX * B; b.y += OY * B; }
  adopt(blades);
  foliage.blades.splice(0, foliage.blades.length, ...foliage.blades.filter(b => !b.sprite.destroyed));

  const scale = B / 40;
  const stand = (sprite: string, at: { x: number; y: number }, anim = 0) => {
    const f = atlases.sprite('characters', sprite, anim), s = new Sprite(f.texture);
    s.anchor.set(f.anchorX / f.width, f.anchorY / f.height);
    s.scale.set(scale);
    s.position.set((at.x + OX + 0.5) * B, (at.y + OY + 0.72) * B);
    s.zIndex = s.position.y;
    sorted.push(s);
    return s;
  };
  // Altars: the floating top over the fixed base, as outdoors.
  for (const a of moment.altars ?? []) {
    const l = local(a);
    if (!inWindow(l)) continue;
    stand('altar', l, 1).zIndex -= 0.5;
    const top = stand('altar', l, 0);
    top.position.y -= B * 0.1;
  }
  // Camps alive when the fight starts.
  const camps: StagedCamp[] = [];
  for (const c of moment.camps ?? []) {
    const l = local([c.x, c.y]);
    if (!c.alive || c.hp <= 0 || !inWindow(l)) continue;
    const sprite = campSprite(c.type), frame = atlases.sprite('characters', sprite, 0), body = new Body(sprite, frame);
    body.scale.set(scale);
    body.position.set((l.x + OX + 0.5) * B, (l.y + OY + 0.72) * B);
    body.zIndex = body.position.y;
    sorted.push(body);
    const ft = footSize(frame.width), sh = new Sprite(footTexture(ft.rx, ft.ry, 1));
    sh.anchor.set(0.5);
    sh.scale.set(B / 25);
    sh.tint = 0x000000;
    sh.alpha = 0.5;
    sh.position.set((l.x + 0.5 + FOOT_OFFSET.x) * B, (l.y + 0.72 + FOOT_OFFSET.y) * B);
    shadows.addChild(sh);
    camps.push({ id: c.id, sprite, tile: { x: l.x + OX, y: l.y + OY }, hp: c.hp, maxHp: c.maxHp, body, shadow: sh });
  }

  return {
    moment, ground, sorted, shadows, foliage, camps,
    tile(t) { const l = local(t); return inWindow(l) ? { x: l.x + OX, y: l.y + OY } : null; },
    onSet: p => inWindow({ x: Math.round(p.x) - OX, y: Math.round(p.y) - OY }),
    destroy() {
      ground.destroy({ children: true });
      shadows.destroy({ children: true });
      for (const s of sorted) if (!s.destroyed) s.destroy({ children: true });
      for (const t of owned) t.destroy(true);
      for (const s of sheets) s.destroy();
    },
  };
}
