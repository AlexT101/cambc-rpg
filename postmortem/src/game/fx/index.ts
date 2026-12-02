import type { Application, Container, GraphicsContext } from 'pixi.js';
import type { Atlases } from '../atlas';
import type { Body } from '../breath';
import type { FogOfWar } from '../fog';
import type { Foliage } from '../foliage';
import type { LandMask } from '../landmask';
import type { LandTexture } from '../landsheet';
import type { Entity, World } from '../world';

/**
 * Effects layered over the visualiser's look, each its own module and `?fx=` flag. A plain URL runs them all;
 * `?fx=-grade,-birds` drops some, `?fx=glow,impact` picks some, `?fx=none` turns them all off. The title card, though
 * on, shows only once per browser and never under automation, unless the URL names it (`fxNamed`).
 */
export const FX_NAMES = [
  'debris', 'ambient', 'birds', 'dust', 'rustle', 'glow', 'glints', 'impact', 'idle', 'shafts',
  'fogedge', 'grade',
  // DOM effects, read by App.tsx.
  'title', 'frames',
] as const;
export type FxName = (typeof FX_NAMES)[number];
function fxWords(search: string): string[] {
  return (new URLSearchParams(search).get('fx') ?? 'all').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

export function parseFx(search = location.search): Set<FxName> {
  const raw = fxWords(search);
  if (raw.includes('none')) return new Set();
  if (raw.includes('all') || raw.every(s => s.startsWith('-'))) return new Set(FX_NAMES.filter(n => !raw.includes(`-${n}`)));
  return new Set(FX_NAMES.filter(n => raw.includes(n)));
}

/** Whether the URL's `?fx=` names this effect itself, rather than only through `all` or the default. */
export function fxNamed(name: FxName, search = location.search): boolean {
  return fxWords(search).includes(name);
}

export interface Point { x: number; y: number }
export interface Rect { x0: number; y0: number; x1: number; y1: number }

/** A creature or prop on the map, as the game holds it. */
export interface FxUnit { name: string; x: number; y: number; body: Body; entity?: Entity }

/** Layers the effects draw into, back to front. */
export interface FxLayers {
  /** World space, on the ground: over its shadows and clouds, under walls and sprites. */
  ground: Container;
  /** The world's depth-sorted sprites (zIndex is the feet's y). */
  sorted: Container;
  /** World space, over every sprite but under the fog. */
  over: Container;
  /** World space, over the fog. */
  top: Container;
  /** Screen space, over everything. */
  screen: Container;
}

export interface FxHost {
  app: Application;
  world: World;
  atlases: Atlases;
  land: LandMask;
  /** The land's outline on the art-pixel grid, for masks. */
  coast: GraphicsContext;
  /** The land on the art-pixel grid as a texture, for `LandSheet`s, which clip to it without a mask. */
  landTexture: LandTexture;
  foliage: Foliage;
  fog: FogOfWar;
  layers: FxLayers;
  /** The world container: position and scale are the camera's. */
  camera: Container;
  units(): readonly FxUnit[];
  /** Whether a tile is in the player's sight (always, with the fog off). */
  visible(tx: number, ty: number): boolean;
  /** Shakes the view by whole world pixels; the game adds it to the camera. */
  shake: Point;
  /** The baked ground's colours over a rect in art pixels (from art pixel x0, y0), one per art pixel. */
  ground(x0: number, y0: number, w: number, h: number): ImageData;
}

export interface FxFrame {
  dt: number;
  time: number;
  /** The world rect on screen, a tile larger each way. */
  view: Rect;
  scale: number;
  player: Point;
}

export type MoveKind = 'step' | 'dash';

export interface FxModule {
  /** Its flag, set by `createFx`. */
  name?: FxName;
  update(f: FxFrame): void;
  /** The player leaves `from` for `to` (the feet, in world pixels). */
  move?(from: Point, to: Point, kind: MoveKind): void;
  /** The player's move ends at `at`. */
  land?(at: Point, kind: MoveKind): void;
  /** A ground spell's hits land on these tiles. */
  impact?(tiles: Point[]): void;
  resize?(): void;
}

type Factory = (host: FxHost) => FxModule;

/** Builds the enabled in-canvas effects, in a fixed order so layers stack the same way whatever the flag order. */
export async function createFx(names: Set<FxName>, host: FxHost): Promise<FxModule[]> {
  const loaders: Partial<Record<FxName, () => Promise<Factory>>> = {
    debris: async () => (await import('./debris')).debris,
    ambient: async () => (await import('./ambient')).ambient,
    birds: async () => (await import('./birds')).birds,
    dust: async () => (await import('./dust')).dust,
    rustle: async () => (await import('./rustle')).rustle,
    glow: async () => (await import('./glow')).glow,
    glints: async () => (await import('./glints')).glints,
    impact: async () => (await import('./impact')).impact,
    idle: async () => (await import('./idle')).idle,
    shafts: async () => (await import('./shafts')).shafts,
    fogedge: async () => (await import('./fogedge')).fogEdge,
    grade: async () => (await import('./grade')).grade,
  };
  const out: FxModule[] = [];
  for (const name of FX_NAMES) {
    const load = loaders[name];
    if (!names.has(name) || !load) continue;
    // An effect that fails to load (its chunk not fetched) or to build (a GPU feature it needs missing) is left out:
    // the game runs without it, rather than failing to start.
    try { out.push(Object.assign((await load())(host), { name })); }
    catch (e) { console.error(`effect ${name} left out:`, e); }
  }
  return out;
}
